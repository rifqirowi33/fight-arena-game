const SpriteLoader = require("./SpriteLoader");

class DrawHandler {
  constructor(canvas) {
    this.canvas = canvas;
    this.context = canvas.getContext("2d");
    const spriteLoader = new SpriteLoader();
    this.sprites = spriteLoader.sprites;
    this.floatingTexts = [];
    this._lastCombatEventsRef = null;
    this._tintedFrameCache = new Map();
  }

  getTintedFrameCanvas(sprite, spriteKey, index, tint) {
    const cacheKey = `${spriteKey}:${index}:${tint}`;
    const cached = this._tintedFrameCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const frame =
      typeof sprite.getFrameData === "function"
        ? sprite.getFrameData(index)
        : {
            sx: sprite.cellSize.x * index,
            sy: 0,
            sw: sprite.cellSize.x,
            sh: sprite.cellSize.y,
            ox: sprite.offset.x,
            oy: sprite.offset.y,
          };

    const offCanvas = document.createElement("canvas");
    offCanvas.width = Math.max(1, Math.round(frame.sw));
    offCanvas.height = Math.max(1, Math.round(frame.sh));
    const offCtx = offCanvas.getContext("2d");

    offCtx.drawImage(
      sprite.image,
      frame.sx,
      frame.sy,
      frame.sw,
      frame.sh,
      0,
      0,
      offCanvas.width,
      offCanvas.height
    );
    offCtx.globalCompositeOperation = "source-atop";
    offCtx.fillStyle = tint;
    offCtx.fillRect(0, 0, offCanvas.width, offCanvas.height);

    const entry = {
      canvas: offCanvas,
      ox: frame.ox,
      oy: frame.oy,
    };

    if (this._tintedFrameCache.size > 256) {
      const oldestKey = this._tintedFrameCache.keys().next().value;
      this._tintedFrameCache.delete(oldestKey);
    }
    this._tintedFrameCache.set(cacheKey, entry);

    return entry;
  }

  pushCombatEvents(events = []) {
    if (!Array.isArray(events) || events.length === 0) return;

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      let color = "#ffffff";
      let font = "bold 13px sans-serif";

      if (ev.type === "heal") {
        color = ev.color || "#22c55e";
        font = "bold 14px sans-serif";
      } else if (ev.type === "guard") {
        color = "#d6b88c";
        font = "900 13px sans-serif";
      } else if (ev.type === "deal") {
        color = ev.isCrit ? "#facc15" : "#ffffff";
        font = ev.isCrit ? "900 15px sans-serif" : "bold 13px sans-serif";
      } else if (ev.type === "take") {
        color = ev.isCrit ? "#ff2a55" : "#ef4444";
        font = ev.isCrit ? "900 15px sans-serif" : "bold 13px sans-serif";
      } else if (ev.type === "dodge") {
        color = "#93c5fd";
        font = "bold 12px sans-serif";
      }

      this.floatingTexts.push({
        text: ev.text || (ev.type === "heal" ? `+${ev.amount}` : ""),
        x: ev.x,
        y: ev.y,
        vy: -0.9,
        color,
        font,
        alpha: 1,
        life: 0,
        maxLife: 45,
      });
    }
  }

  drawFloatingTexts() {
    if (this.floatingTexts.length === 0) return;

    const next = [];
    for (let i = 0; i < this.floatingTexts.length; i++) {
      const item = this.floatingTexts[i];
      item.life++;
      item.y += item.vy;
      item.alpha = Math.max(0, 1 - item.life / item.maxLife);

      if (item.life < item.maxLife) {
        this.context.save();
        this.context.globalAlpha = item.alpha;
        this.context.font = item.font;
        this.context.textAlign = "center";
        this.context.lineWidth = 3;
        this.context.strokeStyle = "rgba(17, 24, 39, 0.85)";
        this.context.strokeText(
          item.text,
          Math.round(item.x),
          Math.round(item.y)
        );
        this.context.fillStyle = item.color;
        this.context.fillText(
          item.text,
          Math.round(item.x),
          Math.round(item.y)
        );
        this.context.restore();
        next.push(item);
      }
    }

    this.floatingTexts = next;
  }

  drawEarthShieldAura(player) {
    if (!player.earthShieldActive) return;

    const cx = Math.round(player.position.x);
    const cy = Math.round(player.position.y - 26);

    this.context.save();
    this.context.strokeStyle = "rgba(180, 130, 70, 0.85)";
    this.context.fillStyle = "rgba(161, 118, 66, 0.16)";
    this.context.lineWidth = 2.5;
    this.context.beginPath();
    this.context.arc(cx, cy, 32, 0, Math.PI * 2);
    this.context.fill();
    this.context.stroke();
    this.context.restore();
  }

  drawSpecialCooldownLine(player, x, y, barWidth, barHeight) {
    const cooldownMs = Math.max(1, player.specialCooldownMs || 1);
    const remainingMs = Math.max(
      0,
      Math.min(cooldownMs, player.specialRemainingMs ?? 0)
    );

    const readyRatio = 1 - remainingMs / cooldownMs;
    const lineY = y + barHeight + 2;
    const lineHeight = 2;

    this.context.save();

    this.context.fillStyle = "rgba(17, 24, 39, 0.25)";
    this.context.fillRect(x, lineY, barWidth, lineHeight);

    this.context.fillStyle = remainingMs > 0 ? "#f97316" : "#fb923c";
    this.context.fillRect(
      x,
      lineY,
      Math.round(barWidth * readyRatio),
      lineHeight
    );

    this.context.restore();
  }

  drawAfkSign(player, topAnchorY) {
    if (!player.isAfk) return;

    const text = "AFK";
    const x = Math.round(player.position.x);
    const y = Math.round(topAnchorY - 8);

    this.context.save();
    this.context.font = "900 24px Impact, 'Arial Black', sans-serif";
    this.context.textAlign = "center";
    this.context.textBaseline = "bottom";
    this.context.lineJoin = "round";
    this.context.miterLimit = 2;

    this.context.lineWidth = 6;
    this.context.strokeStyle = "#000000";
    this.context.strokeText(text, x, y);

    this.context.fillStyle = "#ffffff";
    this.context.fillText(text, x, y);
    this.context.restore();
  }

  drawRemoteNetworkBadge(player, barX, barY) {
    const label = player.connectionBannerLabel;
    if (!label) return;

    let bgColor = "rgba(245, 158, 11, 0.92)";
    let textColor = "#111827";

    if (label === "DISCONNECT") {
      bgColor = "rgba(220, 38, 38, 0.94)";
      textColor = "#ffffff";
    } else if (label === "CONNECTED") {
      bgColor = "rgba(22, 163, 74, 0.94)";
      textColor = "#ffffff";
    }

    const badgeY = barY - 22;
    this.context.save();
    this.context.font = "bold 9px monospace";
    const textWidth = this.context.measureText(label).width;
    const boxW = Math.ceil(textWidth + 10);
    const boxH = 13;
    const boxX = Math.round(barX + 24 - boxW / 2);

    this.context.fillStyle = bgColor;
    this.context.fillRect(boxX, badgeY, boxW, boxH);

    this.context.strokeStyle = "rgba(17, 24, 39, 0.75)";
    this.context.lineWidth = 1;
    this.context.strokeRect(boxX + 0.5, badgeY + 0.5, boxW - 1, boxH - 1);

    this.context.fillStyle = textColor;
    this.context.textAlign = "center";
    this.context.textBaseline = "middle";
    this.context.fillText(label, boxX + boxW / 2, badgeY + boxH / 2 + 0.5);
    this.context.restore();
  }

  drawHealthBar(player, isSelf) {
    const maxHp = player.maxHp || 100;
    const hp = Math.max(0, Math.min(maxHp, player.hp ?? maxHp));
    const ratio = hp / maxHp;

    const barWidth = 48;
    const barHeight = 6;
    const x = Math.round(player.position.x - barWidth / 2);
    const y = Math.round(player.position.y - 96);

    if (!isSelf && player.connectionBannerLabel) {
      this.drawRemoteNetworkBadge(player, x, y);
    }

    const label = isSelf
      ? "YOU"
      : player.username || player.characterName || "Fighter";

    this.context.font = isSelf ? "bold 10px sans-serif" : "10px sans-serif";
    this.context.textAlign = "center";
    this.context.fillStyle = isSelf ? "#1d4ed8" : "#374151";
    this.context.fillText(label, Math.round(player.position.x), y - 3);
    this.context.textAlign = "left";

    if (player.isAfk) {
      this.drawAfkSign(player, y - 14);
    }

    this.context.fillStyle = "rgba(0, 0, 0, 0.25)";
    this.context.fillRect(x, y, barWidth, barHeight);

    if (ratio > 0.5) {
      this.context.fillStyle = "#16a34a";
    } else if (ratio > 0.25) {
      this.context.fillStyle = "#d97706";
    } else {
      this.context.fillStyle = "#dc2626";
    }
    this.context.fillRect(x, y, Math.round(barWidth * ratio), barHeight);

    this.context.strokeStyle = isSelf ? "#1d4ed8" : "#111827";
    this.context.lineWidth = 1;
    this.context.strokeRect(x + 0.5, y + 0.5, barWidth - 1, barHeight - 1);

    this.drawSpecialCooldownLine(player, x, y, barWidth, barHeight);
  }

  draw(state) {
    this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);

    if (state.isOffline) {
      this.context.save();
      this.context.fillStyle = "#030712";
      this.context.fillRect(0, 0, this.canvas.width, this.canvas.height);
      this.context.restore();
      return;
    }

    if (
      Array.isArray(state.combatEvents) &&
      state.combatEvents !== this._lastCombatEventsRef
    ) {
      this._lastCombatEventsRef = state.combatEvents;
      this.pushCombatEvents(state.combatEvents);
    }

    if (Array.isArray(state.players) && state.players.length > 0) {
      const sorted =
        state.players.length > 1
          ? [...state.players].sort((a, b) => {
              const aDead = a.isCorpse || a.status === "dead" ? 0 : 1;
              const bDead = b.isCorpse || b.status === "dead" ? 0 : 1;
              if (aDead !== bDead) return aDead - bDead;
              return a.position.y - b.position.y;
            })
          : state.players;

      for (let i = 0; i < sorted.length; i++) {
        const player = sorted[i];
        if (!player || !player.position || !player.animation) continue;

        const isDead = Boolean(player.isCorpse || player.status === "dead");
        const isSelf = Boolean(state.selfId && player.id === state.selfId);

        this.sprites["stickmanShadow"]?.draw?.(
          this.context,
          player.position.x,
          player.position.y
        );

        const { spriteKey, index } = player.animation;
        const sprite = this.sprites[spriteKey];
        if (sprite) {
          sprite.drawIndex(
            this.context,
            index,
            player.position.x,
            player.position.y
          );

          if (
            player.tint &&
            sprite.image &&
            sprite.image.complete &&
            sprite.image.naturalWidth > 0
          ) {
            const tinted = this.getTintedFrameCanvas(
              sprite,
              spriteKey,
              index,
              player.tint
            );
            this.context.drawImage(
              tinted.canvas,
              Math.round(player.position.x + tinted.ox),
              Math.round(player.position.y + tinted.oy)
            );
          }
        }

        if (!isDead) {
          this.drawEarthShieldAura(player);
          this.drawHealthBar(player, isSelf);
        } else if (!isSelf && player.connectionBannerLabel) {
          this.drawRemoteNetworkBadge(
            player,
            Math.round(player.position.x - 24),
            Math.round(player.position.y - 72)
          );
        }
      }
    }

    this.drawFloatingTexts();

    if (typeof state.latency === "number") {
      if (state.latency < 85) {
        this.context.fillStyle = "#16a34a";
      } else if (state.latency < 150) {
        this.context.fillStyle = "#d97706";
      } else {
        this.context.fillStyle = "#dc2626";
      }
      this.context.font = "bold 13px monospace";
      this.context.fillText(`Ping: ${state.latency} ms`, 12, 22);
    } else {
      this.context.fillStyle = "#6b7280";
      this.context.font = "bold 13px monospace";
      this.context.fillText("Ping: -- ms", 12, 22);
    }
  }
}

module.exports = DrawHandler;