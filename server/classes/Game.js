const Player = require("./CharacterHandler");
const {
  registerUser,
  loginUser,
  getUserProfile,
  getUserKeybinds,
  saveUserKeybinds,
  recordDamageDealt,
  recordPlayerLoss,
  recordPlayerWin,
} = require("../db/database");

const ROOM = "game";

const RECONNECT_WINDOW_MS = 60000;
const DISCONNECT_PHASE_MS = 2000;

const ALLOWED_KEYBIND_KEYS = new Set([
  "attack",
  "kick",
  "special",
  "left",
  "right",
  "up",
  "down",
]);

function sanitizeKeybindsPayload(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }

  const clean = {};
  for (const key of Object.keys(raw)) {
    if (!ALLOWED_KEYBIND_KEYS.has(key)) continue;
    const entry = raw[key];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;

    const cleanAxis =
      entry.gamepadAxis &&
      typeof entry.gamepadAxis === "object" &&
      typeof entry.gamepadAxis.index === "number" &&
      (entry.gamepadAxis.dir === 1 || entry.gamepadAxis.dir === -1)
        ? { index: entry.gamepadAxis.index, dir: entry.gamepadAxis.dir }
        : null;

    clean[key] = {
      code: typeof entry.code === "string" ? entry.code : null,
      keyCode: typeof entry.keyCode === "number" ? entry.keyCode : null,
      label: typeof entry.label === "string" ? entry.label : "",
      gamepadBtn:
        typeof entry.gamepadBtn === "number" ? entry.gamepadBtn : null,
      gamepadAxis: cleanAxis,
      gamepadLabel:
        typeof entry.gamepadLabel === "string" ? entry.gamepadLabel : "",
    };
  }

  return Object.keys(clean).length > 0 ? clean : null;
}

const DEFAULT_ARENA = {
  width: 800,
  height: 600,
  minX: 36,
  maxX: 764,
  minY: 96,
  maxY: 584,
};

class Game {
  constructor(server, arena = DEFAULT_ARENA) {
    this.server = server;
    this.arena = arena;
    this.players = {};
    this.clients = new Map();
    this.pendingCombatEvents = [];
    this.suspendedSessions = new Map();
    this.activeGuestNumbers = new Set();
  }

  allocateGuestUsername() {
    let n = 1;
    while (this.activeGuestNumbers.has(n)) {
      n++;
    }
    this.activeGuestNumbers.add(n);
    return { guestNumber: n, username: `guest${n}` };
  }

  releaseGuestUsernameForPlayer(player) {
    if (!player) return;
    if (typeof player.guestNumber === "number") {
      this.activeGuestNumbers.delete(player.guestNumber);
      player.guestNumber = null;
    } else if (typeof player.username === "string") {
      const match = /^guest(\d+)$/.exec(player.username);
      if (match) {
        this.activeGuestNumbers.delete(Number(match[1]));
      }
    }
  }

  cleanupGuestPlayer(player) {
    if (!player || !player.isGuest) return;
    this.releaseGuestUsernameForPlayer(player);
    player.isGuest = false;
    if (typeof player.clearAccount === "function") {
      player.clearAccount();
    }
    this.removePlayerEntity(player);
  }

  broadcast(event, data) {
    this.server.publish(ROOM, JSON.stringify({ event, data }));
  }

  sendTo(ws, event, data) {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ event, data }));
    }
  }

  syncProfile(ws, userId) {
    if (!ws || !userId) return;
    const profile = getUserProfile(userId);
    if (profile) {
      this.sendTo(ws, "profileUpdate", { user: profile });
    }
  }

  pushHealEvent(player, amount) {
    if (!player || !amount || amount <= 0) return;
    this.pendingCombatEvents.push({
      type: "heal",
      targetId: player.id,
      amount,
      text: `+${amount}`,
      color: "#22c55e",
      x: Number(player.position.x.toFixed(1)),
      y: Number((player.position.y - 54).toFixed(1)),
    });
  }

  evictOtherAccountSessions(accountId, activeSocketId) {
    if (!accountId) return;

    this.suspendedSessions.delete(accountId);

    for (const [otherId, otherPlayer] of Object.entries(this.players)) {
      if (otherId === activeSocketId || !otherPlayer) continue;
      if (otherPlayer.accountId === accountId) {
        const otherWs = this.clients.get(otherId);
        otherPlayer.clearAccount();
        this.sendTo(otherWs, "forceLogout", {
          message:
            "Akun ini masuk di perangkat lain. Silakan login kembali atau gunakan akun lain.",
        });
        this.sendTo(otherWs, "selfStatus", otherPlayer.getSelfStatus());
      }
    }
  }

  removePlayerEntity(player) {
    if (!player) return;
    this.releaseGuestUsernameForPlayer(player);
    const accountId = player.accountId;

    if (this.players[player.id] === player) {
      delete this.players[player.id];
    }
    for (const [pid, p] of Object.entries(this.players)) {
      if (p === player) {
        delete this.players[pid];
      }
    }
    if (accountId && this.suspendedSessions.has(accountId)) {
      this.suspendedSessions.delete(accountId);
    }
  }

  expireDisconnectedSession(accountId, session) {
    if (session?.player) {
      session.player.clearAccount();
      this.removePlayerEntity(session.player);
    }
    if (accountId) {
      this.suspendedSessions.delete(accountId);
    }
  }

  handleConnect(ws) {
    const id = ws.data.id;
    this.clients.set(id, ws);
    ws.subscribe(ROOM);

    const player = new Player(this, id, this.arena);
    this.players[id] = player;

    this.sendTo(ws, "welcome", {
      id,
      roster: Object.values(Player.CHARACTER_ROSTER),
      self: player.getSelfStatus(),
    });

    this.broadcast("message", `Player at socket ${id} has connected.`);
  }

  handleDisconnect(ws, code, reason) {
    const id = ws.data.id;
    ws.unsubscribe(ROOM);
    this.clients.delete(id);

    const player = this.players[id];
    if (!player) return;

    // Guest tidak memiliki reconnect / resume: langsung hapus bersih
    if (player.isGuest) {
      this.cleanupGuestPlayer(player);
      return;
    }

    if (player.accountId && player.resumeToken) {
      const now = Date.now();
      const disconnectAt =
        now + Math.max(0, RECONNECT_WINDOW_MS - DISCONNECT_PHASE_MS);
      const expiresAt = now + RECONNECT_WINDOW_MS;

      player.beginReconnectGrace();
      this.suspendedSessions.set(player.accountId, {
        player,
        socketId: id,
        disconnectedAt: now,
        disconnectAt,
        expiresAt,
      });
      return;
    }

    delete this.players[id];
    const reasonText = reason ? reason.toString() : `code ${code}`;
    this.broadcast(
      "message",
      `Player at socket ${id} has disconnected. Reason: ${reasonText}`
    );
  }

  resumeSuspendedSession(ws, newSocketId, accountId, resumeToken) {
    const entry = this.suspendedSessions.get(accountId);
    if (!entry) return null;

    const now = Date.now();
    if (now >= entry.expiresAt) {
      this.expireDisconnectedSession(accountId, entry);
      return null;
    }

    if (
      !resumeToken ||
      entry.player.resumeToken !== resumeToken ||
      entry.player.accountId !== accountId
    ) {
      return null;
    }

    const oldSocketId = entry.socketId;
    if (oldSocketId && this.players[oldSocketId] === entry.player) {
      delete this.players[oldSocketId];
    }

    this.players[newSocketId] = entry.player;
    entry.player.resumeFromReconnect(newSocketId);
    this.suspendedSessions.delete(accountId);

    const profile = getUserProfile(accountId);
    const keybinds = getUserKeybinds(accountId);
    const selfStatusPayload = entry.player.getSelfStatus();

    this.sendTo(ws, "sessionResumed", {
      user: profile || {
        id: entry.player.accountId,
        username: entry.player.username,
      },
      keybinds,
      self: selfStatusPayload,
    });
    this.sendTo(ws, "selfStatus", selfStatusPayload);
    if (profile) {
      this.syncProfile(ws, accountId);
    }

    return entry.player;
  }

  async handleMessage(ws, rawMessage) {
    let msg;
    try {
      msg = JSON.parse(rawMessage);
    } catch {
      return;
    }

    if (!msg || typeof msg.event !== "string") return;

    const id = ws.data.id;

    switch (msg.event) {
      case "ping": {
        if (typeof msg.data?.t === "number") {
          this.sendTo(ws, "pong", { t: msg.data.t });
        }
        break;
      }
      case "quickLogin": {
        const player = this.players[id];
        if (!player) return;

        // Bersihkan jika socket ini sebelumnya sudah memegang guest lain
        if (player.isGuest) {
          this.releaseGuestUsernameForPlayer(player);
        } else if (typeof player.clearAccount === "function") {
          player.clearAccount();
        }

        const { guestNumber, username } = this.allocateGuestUsername();
        player.isGuest = true;
        player.guestNumber = guestNumber;
        player.username = username;
        player.accountId = null;
        player.resumeToken = null;
        player.unlimitedSession = false;

        // Jika Player punya helper setGuestAccount, pakai bila ada
        if (typeof player.setGuestAccount === "function") {
          player.setGuestAccount(username);
        }

        const guestUser = {
          id: `guest:${id}`,
          username,
          isGuest: true,
          wins: 0,
          losses: 0,
          totalDamage: 0,
        };

        const selfPayload = {
          ...player.getSelfStatus(),
          id,
          username,
          authenticated: true,
          isGuest: true,
          resumeToken: null,
        };

        this.sendTo(ws, "authSuccess", {
          user: guestUser,
          keybinds: null,
          isGuest: true,
        });
        this.sendTo(ws, "selfStatus", selfPayload);
        break;
      }
      case "resumeSession": {
        const accountId = msg.data?.accountId;
        const resumeToken = msg.data?.resumeToken;
        // Guest tidak pernah punya resumeToken
        if (!accountId || !resumeToken || String(accountId).startsWith("guest:")) {
          this.sendTo(ws, "resumeFailed", {
            message: "Sesi tidak dapat dilanjutkan atau sudah berakhir.",
          });
          break;
        }
        const resumed = this.resumeSuspendedSession(
          ws,
          id,
          accountId,
          resumeToken
        );
        if (!resumed) {
          this.sendTo(ws, "resumeFailed", {
            message: "Sesi tidak dapat dilanjutkan atau sudah melewati batas waktu.",
          });
        }
        break;
      }
      case "register": {
        const player = this.players[id];
        if (player?.isGuest) {
          this.sendTo(ws, "authError", {
            message: "Akun Quick Login (Guest) tidak dapat melakukan registrasi.",
          });
          return;
        }
        const { username, password } = msg.data || {};
        const res = await registerUser(username, password);
        if (!res.ok) {
          this.sendTo(ws, "authError", { message: res.error });
          return;
        }
        this.evictOtherAccountSessions(res.user.id, id);
        player.setAccount(res.user);
        const keybinds = getUserKeybinds(res.user.id);
        this.sendTo(ws, "authSuccess", { user: res.user, keybinds });
        this.sendTo(ws, "selfStatus", player.getSelfStatus());
        break;
      }
      case "login": {
        const player = this.players[id];
        if (player?.isGuest) {
          this.cleanupGuestPlayer(player);
          const freshPlayer = new Player(this, id, this.arena);
          this.players[id] = freshPlayer;
        }
        const activePlayer = this.players[id];
        const { username, password } = msg.data || {};
        const res = await loginUser(username, password);
        if (!res.ok) {
          this.sendTo(ws, "authError", { message: res.error });
          return;
        }

        const suspended = this.suspendedSessions.get(res.user.id);
        if (suspended) {
          if (Date.now() < suspended.expiresAt) {
            const resumed = this.resumeSuspendedSession(
              ws,
              id,
              res.user.id,
              suspended.player.resumeToken
            );
            if (resumed) {
              return;
            }
          } else {
            this.expireDisconnectedSession(res.user.id, suspended);
          }
        }

        this.evictOtherAccountSessions(res.user.id, id);

        activePlayer.setAccount(res.user);
        const keybinds = getUserKeybinds(res.user.id);
        this.sendTo(ws, "authSuccess", { user: res.user, keybinds });
        this.sendTo(ws, "selfStatus", activePlayer.getSelfStatus());
        break;
      }
      case "updateKeybinds": {
        const player = this.players[id];
        if (!player || player.isGuest || !player.accountId) return;
        const sanitized = sanitizeKeybindsPayload(msg.data?.keybinds);
        if (!sanitized) return;
        saveUserKeybinds(player.accountId, sanitized);
        break;
      }
      case "logout": {
        const player = this.players[id];
        if (player) {
          if (player.isGuest) {
            this.cleanupGuestPlayer(player);
            const replacement = new Player(this, id, this.arena);
            this.players[id] = replacement;
            this.sendTo(ws, "loggedOut", {});
            this.sendTo(ws, "selfStatus", replacement.getSelfStatus());
            break;
          }
          if (player.accountId) {
            this.suspendedSessions.delete(player.accountId);
          }
          player.clearAccount();
          this.sendTo(ws, "loggedOut", {});
          this.sendTo(ws, "selfStatus", player.getSelfStatus());
        }
        break;
      }
      case "setButton": {
        const player = this.players[id];
        const { button, value } = msg.data || {};
        if (player && typeof button === "string") {
          player.setButton(button, Boolean(value));
        }
        break;
      }
      case "selectCharacter": {
        const player = this.players[id];
        const characterId = msg.data?.characterId;
        if (player && typeof characterId === "string") {
          const accepted = player.selectAndSpawn(characterId);
          if (accepted) {
            if (!player.isGuest && player.accountId) {
              this.evictOtherAccountSessions(player.accountId, id);
            }
            const statusPayload = player.isGuest
              ? {
                  ...player.getSelfStatus(),
                  id,
                  username: player.username,
                  authenticated: true,
                  isGuest: true,
                  resumeToken: null,
                }
              : player.getSelfStatus();
            this.sendTo(ws, "selfStatus", statusPayload);
            if (!player.isGuest && player.accountId) {
              this.syncProfile(ws, player.accountId);
            }
          }
        }
        break;
      }
    }
  }

  update() {
    const now = Date.now();

    for (const [accountId, session] of this.suspendedSessions.entries()) {
      if (!session || !session.player) {
        this.suspendedSessions.delete(accountId);
        continue;
      }

      if (session.player.isGuest) {
        this.cleanupGuestPlayer(session.player);
        continue;
      }

      if (now >= session.expiresAt) {
        this.expireDisconnectedSession(accountId, session);
        continue;
      }

      if (
        now >= session.disconnectAt &&
        session.player.networkState !== Player.NETWORK_STATE.DISCONNECTED
      ) {
        session.player.markDisconnectedPhase();
      }
    }

    for (const [id, player] of Object.entries(this.players)) {
      if (!player) continue;
      const prevStatus = player.status;
      player.update();

      if (player.status !== prevStatus) {
        const ws = this.clients.get(id);
        const statusPayload = player.isGuest
          ? {
              ...player.getSelfStatus(),
              id,
              username: player.username,
              authenticated: true,
              isGuest: true,
              resumeToken: null,
            }
          : player.getSelfStatus();
        this.sendTo(ws, "selfStatus", statusPayload);
      }
    }
  }

  sendState() {
    const visiblePlayers = [];

    for (const player of Object.values(this.players)) {
      if (!player) continue;
      const isVisible =
        player.status === Player.PLAYER_STATUS.ALIVE ||
        player.isCorpseVisible();
      if (!isVisible) continue;

      const info = player.getDrawInfo();
      visiblePlayers.push({
        ...info,
        username: player.isGuest ? player.username : info.username,
        position: {
          x: Number(info.position.x.toFixed(1)),
          y: Number(info.position.y.toFixed(1)),
        },
      });
    }

    const combatEvents =
      this.pendingCombatEvents.length > 0
        ? this.pendingCombatEvents.splice(0)
        : [];

    this.broadcast("sendState", {
      players: visiblePlayers,
      combatEvents,
    });

    for (const [id, player] of Object.entries(this.players)) {
      if (player && player.status === Player.PLAYER_STATUS.DEAD) {
        const ws = this.clients.get(id);
        const statusPayload = player.isGuest
          ? {
              ...player.getSelfStatus(),
              id,
              username: player.username,
              authenticated: true,
              isGuest: true,
              resumeToken: null,
            }
          : player.getSelfStatus();
        this.sendTo(ws, "selfStatus", statusPayload);
      }
    }
  }

  doContactHit(attack, attacker, player) {
    if (
      !attack ||
      !attacker ||
      !player ||
      attacker.status !== Player.PLAYER_STATUS.ALIVE ||
      player.status !== Player.PLAYER_STATUS.ALIVE ||
      attacker.isInvulnerableFromNetwork() ||
      player.isInvulnerableFromNetwork() ||
      player.id === attacker.id
    ) {
      return;
    }

    if (player.isEarthShieldActive(Date.now())) {
      this.pendingCombatEvents.push({
        type: "guard",
        targetId: player.id,
        attackerId: attacker.id,
        amount: 0,
        text: "0",
        x: player.position.x,
        y: player.position.y - 54,
      });
      return;
    }

    const dodgeChance = player.dodgeChance ?? 0;
    if (Math.random() * 100 < dodgeChance) {
      this.pendingCombatEvents.push({
        type: "dodge",
        targetId: player.id,
        attackerId: attacker.id,
        text: "MISS",
        x: player.position.x,
        y: player.position.y - 52,
      });
      return;
    }

    const baseDamage = typeof attack.damage === "number" ? attack.damage : 8;
    const defense = Math.max(0, player.defense ?? player.guard ?? 0);
    const defenseFactor = 100 / (100 + defense);
    const finalDamage = Math.max(1, Math.round(baseDamage * defenseFactor));

    player.takeDamage(finalDamage, attack.knockback || null);

    // Guest tidak menyimpan statistik damage/win/loss ke database
    if (!attacker.isGuest && attacker.accountId) {
      recordDamageDealt(attacker.accountId, finalDamage);
    }

    this.pendingCombatEvents.push({
      type: "deal",
      targetId: player.id,
      attackerId: attacker.id,
      amount: finalDamage,
      isCrit: false,
      text: `${finalDamage}`,
      x: player.position.x + 14,
      y: player.position.y - 58,
    });

    this.pendingCombatEvents.push({
      type: "take",
      targetId: player.id,
      attackerId: attacker.id,
      amount: finalDamage,
      isCrit: false,
      text: `-${finalDamage}`,
      x: player.position.x - 14,
      y: player.position.y - 44,
    });

    player.animation?.pause?.(4);

    if (player.status === Player.PLAYER_STATUS.DEAD) {
      if (!player.isGuest && player.accountId) {
        recordPlayerLoss(player.accountId);
        this.syncProfile(this.clients.get(player.id), player.accountId);
      }
      if (!attacker.isGuest && attacker.accountId) {
        recordPlayerWin(attacker.accountId);
        this.syncProfile(this.clients.get(attacker.id), attacker.accountId);
      }

      const ws = this.clients.get(player.id);
      const statusPayload = player.isGuest
        ? {
            ...player.getSelfStatus(),
            id: player.id,
            username: player.username,
            authenticated: true,
            isGuest: true,
            resumeToken: null,
          }
        : player.getSelfStatus();
      this.sendTo(ws, "selfStatus", statusPayload);
    }
  }

  doAttack(attack, attacker) {
    if (
      !attacker ||
      attacker.status !== Player.PLAYER_STATUS.ALIVE ||
      attacker.isInvulnerableFromNetwork() ||
      attack.type === "guard"
    ) {
      return;
    }

    const baseDamage = typeof attack.damage === "number" ? attack.damage : 20;
    const critChance =
      typeof attack.critChance === "number"
        ? attack.critChance
        : attacker.critChance ?? 10;

    for (const [id, player] of Object.entries(this.players)) {
      if (
        player &&
        player.status === Player.PLAYER_STATUS.ALIVE &&
        !player.isInvulnerableFromNetwork() &&
        player.id !== attacker.id &&
        this.checkCollision(
          attack.hitbox,
          attacker.position,
          player.hurtbox,
          player.position
        )
      ) {
        if (player.isEarthShieldActive(Date.now())) {
          this.pendingCombatEvents.push({
            type: "guard",
            targetId: player.id,
            attackerId: attacker.id,
            amount: 0,
            text: "0",
            x: player.position.x,
            y: player.position.y - 54,
          });
          continue;
        }

        const dodgeChance = player.dodgeChance ?? 0;
        if (Math.random() * 100 < dodgeChance) {
          this.pendingCombatEvents.push({
            type: "dodge",
            targetId: player.id,
            attackerId: attacker.id,
            text: "MISS",
            x: player.position.x,
            y: player.position.y - 52,
          });
          continue;
        }

        const isCrit = Math.random() * 100 < critChance;
        const critMultiplier = isCrit ? 1.5 : 1;
        const defense = Math.max(0, player.defense ?? player.guard ?? 0);
        const defenseFactor = 100 / (100 + defense);
        const finalDamage = Math.max(
          1,
          Math.round(baseDamage * critMultiplier * defenseFactor)
        );

        player.takeDamage(finalDamage, attack.knockback || null);

        if (!attacker.isGuest && attacker.accountId) {
          recordDamageDealt(attacker.accountId, finalDamage);
        }

        this.pendingCombatEvents.push({
          type: "deal",
          targetId: player.id,
          attackerId: attacker.id,
          amount: finalDamage,
          isCrit,
          text: isCrit ? `${finalDamage}!` : `${finalDamage}`,
          x: player.position.x + 14,
          y: player.position.y - 58,
        });

        this.pendingCombatEvents.push({
          type: "take",
          targetId: player.id,
          attackerId: attacker.id,
          amount: finalDamage,
          isCrit,
          text: isCrit ? `-${finalDamage}!` : `-${finalDamage}`,
          x: player.position.x - 14,
          y: player.position.y - 44,
        });

        attacker.animation.pause(5);
        player.animation.pause(5);

        if (player.status === Player.PLAYER_STATUS.DEAD) {
          if (!player.isGuest && player.accountId) {
            recordPlayerLoss(player.accountId);
            this.syncProfile(this.clients.get(id), player.accountId);
          }
          if (!attacker.isGuest && attacker.accountId) {
            recordPlayerWin(attacker.accountId);
            this.syncProfile(this.clients.get(attacker.id), attacker.accountId);
          }

          const ws = this.clients.get(id);
          const statusPayload = player.isGuest
            ? {
                ...player.getSelfStatus(),
                id,
                username: player.username,
                authenticated: true,
                isGuest: true,
                resumeToken: null,
              }
            : player.getSelfStatus();
          this.sendTo(ws, "selfStatus", statusPayload);
        }
      }
    }
  }

  checkCollision(box1, box1Pos, box2, box2Pos) {
    return (
      box1Pos.x + box1.offset.x < box2Pos.x + box2.offset.x + box2.size.x &&
      box1Pos.x + box1.offset.x + box1.size.x > box2Pos.x + box2.offset.x &&
      box1Pos.y + box1.offset.y < box2Pos.y + box2.offset.y + box2.size.y &&
      box1Pos.y + box1.offset.y + box1.size.y > box2Pos.y + box2.offset.y
    );
  }
}

module.exports = Game;