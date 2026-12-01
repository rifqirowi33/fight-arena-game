const DrawHandler = require("./classes/DrawHandler");

const KEYBIND_ACTIONS = [
  { key: "attack", label: "Punch" },
  { key: "kick", label: "Kick" },
  { key: "special", label: "Special Skill" },
  { key: "left", label: "Arah Kiri" },
  { key: "right", label: "Arah Kanan" },
  { key: "up", label: "Arah Atas" },
  { key: "down", label: "Arah Bawah" },
];

const DEFAULT_KEYBINDS = {
  attack: {
    code: "KeyK",
    keyCode: 75,
    label: "Key K",
    gamepadBtn: 2,
    gamepadAxis: null,
    gamepadLabel: "Btn 2 (X/□)",
  },
  kick: {
    code: "KeyL",
    keyCode: 76,
    label: "Key L",
    gamepadBtn: 3,
    gamepadAxis: null,
    gamepadLabel: "Btn 3 (Y/△)",
  },
  special: {
    code: "KeyJ",
    keyCode: 74,
    label: "Key J",
    gamepadBtn: 1,
    gamepadAxis: null,
    gamepadLabel: "Btn 1 (B/○)",
  },
  left: {
    code: "KeyA",
    keyCode: 65,
    label: "Key A",
    gamepadBtn: 14,
    gamepadAxis: { index: 0, dir: -1 },
    gamepadLabel: "Left / Stick ←",
  },
  right: {
    code: "KeyD",
    keyCode: 68,
    label: "Key D",
    gamepadBtn: 15,
    gamepadAxis: { index: 0, dir: 1 },
    gamepadLabel: "Right / Stick →",
  },
  up: {
    code: "KeyW",
    keyCode: 87,
    label: "Key W",
    gamepadBtn: 12,
    gamepadAxis: { index: 1, dir: -1 },
    gamepadLabel: "Up / Stick ↑",
  },
  down: {
    code: "KeyS",
    keyCode: 83,
    label: "Key S",
    gamepadBtn: 13,
    gamepadAxis: { index: 1, dir: 1 },
    gamepadLabel: "Down / Stick ↓",
  },
};

function createDefaultKeybindsClone() {
  const copy = {};
  for (const act of KEYBIND_ACTIONS) {
    const base = DEFAULT_KEYBINDS[act.key];
    copy[act.key] = {
      ...base,
      gamepadAxis: base.gamepadAxis ? { ...base.gamepadAxis } : null,
    };
  }
  return copy;
}

function cloneKeybinds(source) {
  const merged = createDefaultKeybindsClone();
  if (!source || typeof source !== "object") return merged;

  for (const act of KEYBIND_ACTIONS) {
    if (source[act.key] && typeof source[act.key] === "object") {
      const entry = source[act.key];
      merged[act.key] = {
        ...merged[act.key],
        ...entry,
        gamepadAxis:
          entry.gamepadAxis && typeof entry.gamepadAxis === "object"
            ? { ...entry.gamepadAxis }
            : entry.gamepadAxis === null
            ? null
            : merged[act.key].gamepadAxis,
      };
    }
  }
  return merged;
}

function formatKeyDisplayName(e) {
  if (e.code && e.code.startsWith("Key")) {
    return `Key ${e.code.slice(3)}`;
  }
  if (e.code && e.code.startsWith("Digit")) {
    return `Digit ${e.code.slice(5)}`;
  }
  if (e.key && e.key !== " ") {
    return e.key.length === 1 ? e.key.toUpperCase() : e.key;
  }
  return e.code || `KeyCode ${e.keyCode}`;
}

let savedKeybinds = createDefaultKeybindsClone();
let draftKeybinds = createDefaultKeybindsClone();
let hasUnsavedKeybinds = false;
let listeningAction = null;
let externalKeyboardDetected = false;
let connectedGamepadsCount = 0;

const inputs = {};
const activePointers = new Map();
const heldKeyCodes = new Set();
const heldGamepadActions = new Set();

const canvas = document.getElementById("canvas");
const drawHandler = new DrawHandler(canvas);

const arenaOverlay = document.getElementById("arena-overlay");
const authPanel = document.getElementById("auth-panel");
const selectPanel = document.getElementById("select-panel");
const respawnPanel = document.getElementById("respawn-panel");
const networkPanel = document.getElementById("network-panel");
const networkStatusTitleEl = document.getElementById("network-status-title");
const networkStatusDescEl = document.getElementById("network-status-desc");
const networkCountdownEl = document.getElementById("network-countdown");

const settingsTriggerBtn = document.getElementById("settings-trigger");
const settingsPanel = document.getElementById("settings-panel");
const settingsUserInfoEl = document.getElementById("settings-user-info");
const settingsBtnKeybinds = document.getElementById("settings-btn-keybinds");
const settingsBtnLogout = document.getElementById("settings-btn-logout");
const settingsBtnClose = document.getElementById("settings-btn-close");

const keybindsPanel = document.getElementById("keybinds-panel");
const keybindListEl = document.getElementById("keybind-list");
const keybindDeviceStatusEl = document.getElementById("keybind-device-status");
const keybindResetBtn = document.getElementById("keybind-reset-btn");
const keybindSaveFeedbackEl = document.getElementById("keybind-save-feedback");
const keybindsBtnSave = document.getElementById("keybinds-btn-save");
const keybindsBtnBack = document.getElementById("keybinds-btn-back");

const respawnTimerEl = document.getElementById("respawn-timer");
const specialTouchBtn = document.querySelector('#touch-controls [data-button="special"]');

const authUsernameInput = document.getElementById("auth-username");
const authPasswordInput = document.getElementById("auth-password");
const authErrorEl = document.getElementById("auth-error");
const btnLogin = document.getElementById("btn-login");
const btnRegister = document.getElementById("btn-register");
const btnQuickLogin =
  document.getElementById("btn-quick-login") ||
  document.querySelector('[data-action="quick-login"], #quick-login-btn');
const btnLogout = document.getElementById("btn-logout");
const playerSummaryEl = document.getElementById("player-summary");

const SESSION_STORAGE_KEY = "stick_fighter_session_v1";

let selfId = null;
let currentUser = null;
let isGuestUser = false;
let savedSession = loadSavedSession();
let isAuthenticated = false;
let settingsView = "none";
let selfStatus = "selecting";
let respawnDeadline = 0;
let specialReadyDeadline = 0;

let rawRtt = null;
let smoothRtt = null;
let lastPongAt = 0;
let lastStatePayload = { players: [], combatEvents: [] };

const interpolatedPlayers = new Map();
const predictedSelfPos = { x: null, y: null, initialized: false };
let lastFrameTime = performance.now();

let socket = null;
let pingTimer = null;
let reconnectPollTimer = null;
let reconnectStartedAt = null;
let recoveryPhase = "none";
let isBackdropDarkOffline = false;
let forcedDisconnect = false;

const PING_INTERVAL_MS = 1000;
const PING_STALE_TIMEOUT_MS = 6000;
const RECONNECT_WINDOW_MS = 60000;
const FINAL_DISCONNECT_PHASE_MS = 2000;
const RECONNECT_RETRY_MS = 1500;
const SMOOTHING_ALPHA = 0.45;
const AXIS_DEADZONE = 0.55;

const ARENA_BOUNDS = { minX: 36, maxX: 764, minY: 96, maxY: 584 };

function clampArena(x, y) {
  return {
    x: Math.max(ARENA_BOUNDS.minX, Math.min(ARENA_BOUNDS.maxX, x)),
    y: Math.max(ARENA_BOUNDS.minY, Math.min(ARENA_BOUNDS.maxY, y)),
  };
}

function loadSavedSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.accountId && parsed.resumeToken) {
      return parsed;
    }
  } catch {
    // Abaikan
  }
  return null;
}

function persistSession(patch = {}) {
  if (isGuestUser) return;
  savedSession = {
    ...(savedSession || {}),
    ...patch,
  };
  if (!savedSession.accountId || !savedSession.resumeToken) {
    savedSession = null;
    try {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // Abaikan
    }
    return;
  }
  try {
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(savedSession));
  } catch {
    // Abaikan
  }
}

function clearPersistedSession() {
  savedSession = null;
  try {
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Abaikan
  }
}

function detectTouchDevice() {
  const ua = navigator.userAgent || "";
  const isMobileOrTabletUA =
    /Android|iPhone|iPad|iPod|Mobile|Tablet|Silk|Kindle/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  const hasTouchHardware =
    navigator.maxTouchPoints > 0 ||
    "ontouchstart" in window ||
    (typeof window.matchMedia === "function" &&
      window.matchMedia("(pointer: coarse)").matches);

  return Boolean(isMobileOrTabletUA || hasTouchHardware);
}

const isTouchDevice = detectTouchDevice();
if (isTouchDevice) {
  document.body.classList.add("is-touch-device");
}

function isGenuinePhysicalGamepad(pad) {
  if (!pad || !pad.connected) return false;
  const buttonsCount = Array.isArray(pad.buttons) ? pad.buttons.length : 0;
  if (buttonsCount < 4) return false;

  const idLower = String(pad.id || "").toLowerCase();
  if (
    idLower.includes("sensor") ||
    idLower.includes("accelerometer") ||
    idLower.includes("gyroscope") ||
    idLower.includes("virtual")
  ) {
    return false;
  }

  return true;
}

function refreshConnectedGamepads() {
  if (typeof navigator.getGamepads !== "function") {
    connectedGamepadsCount = 0;
    return [];
  }
  const pads = navigator.getGamepads() || [];
  const activePads = [];
  for (let i = 0; i < pads.length; i++) {
    const pad = pads[i];
    if (isGenuinePhysicalGamepad(pad)) {
      activePads.push(pad);
    }
  }
  connectedGamepadsCount = activePads.length;
  return activePads;
}

function canCustomizeKeybinds() {
  if (!isTouchDevice) return true;
  return connectedGamepadsCount > 0 || externalKeyboardDetected;
}

function applyAccountKeybindsFromServer(remoteKeybinds) {
  savedKeybinds = cloneKeybinds(remoteKeybinds);
  draftKeybinds = cloneKeybinds(savedKeybinds);
  hasUnsavedKeybinds = false;
  if (settingsView === "keybinds") {
    renderKeybindUI();
  }
}

function saveDraftKeybindsToDatabase() {
  if (!canCustomizeKeybinds()) return;

  savedKeybinds = cloneKeybinds(draftKeybinds);
  hasUnsavedKeybinds = false;
  listeningAction = null;

  if (isGuestUser) {
    if (keybindSaveFeedbackEl) {
      keybindSaveFeedbackEl.style.color = "#4ade80";
      keybindSaveFeedbackEl.textContent =
        "Keybinds diterapkan sementara untuk sesi Guest (tidak disimpan ke database).";
    }
  } else if (isAuthenticated && socket && socket.readyState === WebSocket.OPEN) {
    sendEvent("updateKeybinds", { keybinds: savedKeybinds });
    if (keybindSaveFeedbackEl) {
      keybindSaveFeedbackEl.style.color = "#4ade80";
      keybindSaveFeedbackEl.textContent =
        "Keybinds berhasil disimpan ke database akun!";
    }
  } else if (keybindSaveFeedbackEl) {
    keybindSaveFeedbackEl.style.color = "#f87171";
    keybindSaveFeedbackEl.textContent =
      "Gagal menyimpan: koneksi ke server terputus.";
  }

  renderKeybindUI();
}

function renderKeybindUI() {
  if (!keybindListEl || !keybindDeviceStatusEl) return;

  refreshConnectedGamepads();
  const allowed = canCustomizeKeybinds();

  if (keybindResetBtn) {
    keybindResetBtn.disabled = !allowed;
  }
  if (keybindsBtnSave) {
    keybindsBtnSave.disabled = !allowed;
  }

  if (isTouchDevice) {
    if (allowed) {
      const sources = [];
      if (connectedGamepadsCount > 0) {
        sources.push(`${connectedGamepadsCount} Controller/Joystick`);
      }
      if (externalKeyboardDetected) {
        sources.push("Keyboard Eksternal");
      }
      keybindDeviceStatusEl.className = "keybind-device-status is-ready";
      keybindDeviceStatusEl.textContent = `Perangkat: ${sources.join(" & ")}. Klik Simpan setelah remap.`;
    } else {
      keybindDeviceStatusEl.className = "keybind-device-status is-locked";
      keybindDeviceStatusEl.textContent =
        "Hubungkan controller/joystick/keyboard eksternal lalu tekan tombolnya.";
    }
  } else {
    if (connectedGamepadsCount > 0) {
      keybindDeviceStatusEl.className = "keybind-device-status is-ready";
      keybindDeviceStatusEl.textContent = `Keyboard & ${connectedGamepadsCount} Controller/Joystick aktif. Klik Simpan setelah remap.`;
    } else {
      keybindDeviceStatusEl.className = "keybind-device-status";
      keybindDeviceStatusEl.textContent =
        "Klik tombol aksi lalu tekan Keyboard atau Controller, kemudian klik Simpan.";
    }
  }

  keybindListEl.innerHTML = "";
  for (const act of KEYBIND_ACTIONS) {
    const cfg = draftKeybinds[act.key] || DEFAULT_KEYBINDS[act.key];
    const row = document.createElement("div");
    row.className = "keybind-row";

    const nameEl = document.createElement("span");
    nameEl.className = "keybind-action-name";
    nameEl.textContent = act.label;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "keybind-capture-btn";
    btn.disabled = !allowed;

    if (listeningAction === act.key) {
      btn.classList.add("is-listening");
      btn.textContent = "Tekan tombol...";
    } else {
      const padText = cfg.gamepadLabel ? ` / ${cfg.gamepadLabel}` : "";
      btn.textContent = `${cfg.label}${padText}`;
    }

    btn.addEventListener("click", () => {
      if (!allowed) return;
      if (keybindSaveFeedbackEl) keybindSaveFeedbackEl.textContent = "";
      listeningAction = listeningAction === act.key ? null : act.key;
      renderKeybindUI();
    });

    row.appendChild(nameEl);
    row.appendChild(btn);
    keybindListEl.appendChild(row);
  }
}

function syncTargetsFromServerPlayers(players) {
  const seenIds = new Set();

  for (const p of players) {
    if (!p || !p.id) continue;
    seenIds.add(p.id);

    const serverX = typeof p.position?.x === "number" ? p.position.x : 400;
    const serverY = typeof p.position?.y === "number" ? p.position.y : 300;

    if (p.id === selfId) {
      if (!predictedSelfPos.initialized || p.status !== "alive") {
        predictedSelfPos.x = serverX;
        predictedSelfPos.y = serverY;
        predictedSelfPos.initialized = true;
      } else {
        const dx = serverX - predictedSelfPos.x;
        const dy = serverY - predictedSelfPos.y;
        const dist = Math.hypot(dx, dy);

        if (dist > 70 || p.action === "hurt" || p.action === "death") {
          predictedSelfPos.x = serverX;
          predictedSelfPos.y = serverY;
        } else if (dist > 1.5) {
          const rttFactor = smoothRtt
            ? Math.min(0.45, Math.max(0.15, 22 / (smoothRtt + 40)))
            : 0.28;
          predictedSelfPos.x += dx * rttFactor;
          predictedSelfPos.y += dy * rttFactor;
        }
      }
      continue;
    }

    let entry = interpolatedPlayers.get(p.id);
    if (!entry) {
      interpolatedPlayers.set(p.id, {
        renderX: serverX,
        renderY: serverY,
        targetX: serverX,
        targetY: serverY,
      });
    } else {
      entry.targetX = serverX;
      entry.targetY = serverY;
    }
  }

  for (const id of [...interpolatedPlayers.keys()]) {
    if (!seenIds.has(id)) {
      interpolatedPlayers.delete(id);
    }
  }
}

function stepSimulationAndRender(now) {
  const rawDt = (now - lastFrameTime) / 1000;
  lastFrameTime = now;
  const dtSec = Math.min(0.05, Math.max(0.001, rawDt));
  const frameScale = dtSec * 60;

  if (isBackdropDarkOffline) {
    drawHandler.draw({
      players: [],
      combatEvents: [],
      selfId,
      latency: null,
      rawLatency: null,
      isOffline: true,
    });
    return;
  }

  const rttMs = smoothRtt ?? 60;
  const baseLerp = rttMs > 140 ? 0.24 : rttMs > 80 ? 0.34 : 0.45;
  const lerpAlpha = 1 - Math.pow(1 - baseLerp, frameScale);

  let xIn = 0;
  if (inputs.left) xIn--;
  if (inputs.right) xIn++;
  let yIn = 0;
  if (inputs.up) yIn--;
  if (inputs.down) yIn++;

  const renderedPlayers = (lastStatePayload.players || []).map((p) => {
    if (!p || !p.position) return p;

    if (p.id === selfId) {
      if (!predictedSelfPos.initialized) {
        predictedSelfPos.x = p.position.x;
        predictedSelfPos.y = p.position.y;
        predictedSelfPos.initialized = true;
      }

      const canPredictMove =
        p.status === "alive" &&
        !p.isCorpse &&
        !p.isAfk &&
        p.networkState === "online" &&
        p.action === "none" &&
        (xIn !== 0 || yIn !== 0);

      if (canPredictMove) {
        const moveX = p.stats?.swift ? 2.8 * (1 + p.stats.swift * 0.02) : 4.5;
        const moveY = p.stats?.swift ? 1.9 * (1 + p.stats.swift * 0.02) : 3.2;
        const surfMult = p.earthShieldActive ? 1.45 : 1;

        const next = clampArena(
          predictedSelfPos.x + xIn * moveX * surfMult * frameScale,
          predictedSelfPos.y + yIn * moveY * surfMult * frameScale
        );
        predictedSelfPos.x = next.x;
        predictedSelfPos.y = next.y;
      }

      return {
        ...p,
        position: {
          x: Number(predictedSelfPos.x.toFixed(2)),
          y: Number(predictedSelfPos.y.toFixed(2)),
        },
      };
    }

    const interp = interpolatedPlayers.get(p.id);
    if (!interp) {
      return p;
    }

    const dx = interp.targetX - interp.renderX;
    const dy = interp.targetY - interp.renderY;
    if (Math.hypot(dx, dy) > 120) {
      interp.renderX = interp.targetX;
      interp.renderY = interp.targetY;
    } else {
      interp.renderX += dx * lerpAlpha;
      interp.renderY += dy * lerpAlpha;
    }

    return {
      ...p,
      position: {
        x: Number(interp.renderX.toFixed(2)),
        y: Number(interp.renderY.toFixed(2)),
      },
    };
  });

  drawHandler.draw({
    players: renderedPlayers,
    combatEvents: lastStatePayload.combatEvents || [],
    selfId,
    latency: smoothRtt !== null ? Math.round(smoothRtt) : null,
    rawLatency: rawRtt,
    isOffline: false,
  });
}

function setDarkOfflineBackdrop(dark) {
  isBackdropDarkOffline = Boolean(dark);
  if (arenaOverlay) {
    arenaOverlay.classList.toggle("is-offline", isBackdropDarkOffline);
  }
}

function updateNetworkCardUI(now = performance.now()) {
  if (!networkPanel || recoveryPhase === "none" || reconnectStartedAt === null) {
    return;
  }

  const elapsed = now - reconnectStartedAt;
  const remainingMs = Math.max(0, RECONNECT_WINDOW_MS - elapsed);
  const disconnectSwitchMs = RECONNECT_WINDOW_MS - FINAL_DISCONNECT_PHASE_MS;

  if (elapsed >= disconnectSwitchMs) {
    recoveryPhase = "disconnect";
  } else {
    recoveryPhase = "reconnecting";
  }

  if (recoveryPhase === "disconnect") {
    const finalSec = Math.max(
      0,
      Math.min(FINAL_DISCONNECT_PHASE_MS, remainingMs) / 1000
    );
    if (networkStatusTitleEl) {
      networkStatusTitleEl.textContent = "DISCONNECT";
      networkStatusTitleEl.style.color = "#f87171";
    }
    if (networkStatusDescEl) {
      networkStatusDescEl.textContent =
        "2 detik terakhir: koneksi belum pulih. Sesi akan logout otomatis dan karakter dihapus dari arena.";
    }
    if (networkCountdownEl) {
      networkCountdownEl.textContent = `${finalSec.toFixed(1)}s`;
      networkCountdownEl.style.color = "#f87171";
    }
  } else {
    const totalSec = (remainingMs / 1000).toFixed(1);
    if (networkStatusTitleEl) {
      networkStatusTitleEl.textContent = "RECONNECTING";
      networkStatusTitleEl.style.color = "#fbbf24";
    }
    if (networkStatusDescEl) {
      networkStatusDescEl.textContent =
        "Koneksi terputus di tengah permainan. Karaktermu diam & aman dari serangan sambil mencoba menyambung ulang.";
    }
    if (networkCountdownEl) {
      networkCountdownEl.textContent = `${totalSec}s`;
      networkCountdownEl.style.color = "#fbbf24";
    }
  }
}

function sendEvent(event, data = {}) {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ event, data }));
  }
}

function sendPing() {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;

  if (
    lastPongAt > 0 &&
    performance.now() - lastPongAt > PING_STALE_TIMEOUT_MS
  ) {
    try {
      socket.close(4000, "Ping timeout");
    } catch {
      // Abaikan
    }
    return;
  }

  sendEvent("ping", { t: performance.now() });
}

function releaseAllInputs() {
  heldKeyCodes.clear();
  heldGamepadActions.clear();

  for (const [, entry] of activePointers.entries()) {
    entry.el.classList.remove("is-pressed");
  }
  activePointers.clear();

  for (const button of Object.keys(inputs)) {
    if (inputs[button]) {
      inputs[button] = false;
      sendEvent("setButton", { button, value: false });
    }
  }
}

function renderPlayerSummary() {
  if (!playerSummaryEl) return;
  if (!currentUser) {
    playerSummaryEl.textContent = "";
    return;
  }
  if (isGuestUser || currentUser.isGuest) {
    playerSummaryEl.textContent = `${currentUser.username} • Quick Login (Sementara)`;
    return;
  }
  playerSummaryEl.textContent = `${currentUser.username} • W:${currentUser.wins ?? 0} L:${currentUser.losses ?? 0} • DMG:${currentUser.totalDamage ?? 0}`;
}

function renderSettingsMenuInfo() {
  if (!settingsUserInfoEl) return;
  if (currentUser?.username) {
    settingsUserInfoEl.textContent = isGuestUser
      ? `Sesi Guest: ${currentUser.username} (tanpa simpan progres)`
      : `Akun aktif: ${currentUser.username}`;
  } else {
    settingsUserInfoEl.textContent = "Kelola pengaturan & sesi akun kamu";
  }
}

function closeSettingsCompletely() {
  listeningAction = null;
  if (hasUnsavedKeybinds) {
    draftKeybinds = cloneKeybinds(savedKeybinds);
    hasUnsavedKeybinds = false;
  }
  if (keybindSaveFeedbackEl) {
    keybindSaveFeedbackEl.textContent = "";
  }
  settingsView = "none";
  syncOverlayPanels();
}

function triggerLogout() {
  listeningAction = null;
  settingsView = "none";
  hasUnsavedKeybinds = false;
  forcedDisconnect = true;
  stopRecoveryLoop();
  clearPersistedSession();
  savedKeybinds = createDefaultKeybindsClone();
  draftKeybinds = createDefaultKeybindsClone();
  predictedSelfPos.initialized = false;
  interpolatedPlayers.clear();
  sendEvent("logout", {});
  currentUser = null;
  isGuestUser = false;
  isAuthenticated = false;
  selfStatus = "selecting";
  setDarkOfflineBackdrop(false);
  syncOverlayPanels();
}

function syncOverlayPanels() {
  if (!arenaOverlay || !authPanel || !selectPanel || !respawnPanel) return;

  document.body.classList.toggle("is-logged-in", Boolean(isAuthenticated));

  if (!isAuthenticated) {
    settingsView = "none";
    listeningAction = null;
  }

  if (settingsPanel) settingsPanel.style.display = "none";
  if (keybindsPanel) keybindsPanel.style.display = "none";

  if (!isGuestUser && recoveryPhase !== "none" && networkPanel) {
    settingsView = "none";
    listeningAction = null;
    releaseAllInputs();
    document.body.classList.remove("is-playing");
    arenaOverlay.classList.remove("hidden");
    authPanel.style.display = "none";
    selectPanel.style.display = "none";
    respawnPanel.style.display = "none";
    networkPanel.style.display = "block";
    updateNetworkCardUI();
    return;
  }

  if (networkPanel) {
    networkPanel.style.display = "none";
  }

  if (!isAuthenticated) {
    releaseAllInputs();
    document.body.classList.remove("is-playing");
    arenaOverlay.classList.remove("hidden");
    authPanel.style.display = "block";
    selectPanel.style.display = "none";
    respawnPanel.style.display = "none";
    return;
  }

  setDarkOfflineBackdrop(false);
  authPanel.style.display = "none";
  renderPlayerSummary();
  renderSettingsMenuInfo();

  if (settingsView === "menu" && settingsPanel) {
    listeningAction = null;
    releaseAllInputs();
    document.body.classList.remove("is-playing");
    arenaOverlay.classList.remove("hidden");
    selectPanel.style.display = "none";
    respawnPanel.style.display = "none";
    settingsPanel.style.display = "block";
    return;
  }

  if (settingsView === "keybinds" && keybindsPanel) {
    releaseAllInputs();
    document.body.classList.remove("is-playing");
    arenaOverlay.classList.remove("hidden");
    selectPanel.style.display = "none";
    respawnPanel.style.display = "none";
    keybindsPanel.style.display = "block";
    renderKeybindUI();
    return;
  }

  listeningAction = null;

  if (selfStatus === "alive") {
    arenaOverlay.classList.add("hidden");
    document.body.classList.add("is-playing");
  } else if (selfStatus === "dead") {
    releaseAllInputs();
    document.body.classList.remove("is-playing");
    arenaOverlay.classList.remove("hidden");
    selectPanel.style.display = "none";
    respawnPanel.style.display = "block";
  } else {
    releaseAllInputs();
    document.body.classList.remove("is-playing");
    arenaOverlay.classList.remove("hidden");
    respawnPanel.style.display = "none";
    selectPanel.style.display = "block";
  }
}

function applySelfStatus(statusPayload) {
  if (!statusPayload) return;

  if (typeof statusPayload.isGuest === "boolean") {
    isGuestUser = statusPayload.isGuest;
  } else if (currentUser?.isGuest) {
    isGuestUser = true;
  }

  if (typeof statusPayload.authenticated === "boolean") {
    isAuthenticated = statusPayload.authenticated;
  }

  if (isGuestUser) {
    clearPersistedSession();
  } else if (!statusPayload.authenticated) {
    clearPersistedSession();
    currentUser = null;
  } else if (statusPayload.id && statusPayload.resumeToken) {
    persistSession({
      accountId: statusPayload.id,
      username: statusPayload.username || currentUser?.username || null,
      resumeToken: statusPayload.resumeToken,
      status: statusPayload.status || "selecting",
    });
  }

  const nextStatus = statusPayload.status || "selecting";
  if (nextStatus !== selfStatus && nextStatus !== "alive") {
    predictedSelfPos.initialized = false;
  }
  selfStatus = nextStatus;

  if (nextStatus === "alive") {
    recoveryPhase = "none";
    reconnectStartedAt = null;
  }

  if (typeof statusPayload.specialRemainingMs === "number") {
    specialReadyDeadline =
      performance.now() + Math.max(0, statusPayload.specialRemainingMs);
  }

  if (nextStatus === "dead") {
    const rem = Math.max(0, statusPayload.respawnRemainingMs ?? 10000);
    respawnDeadline = performance.now() + rem;
  } else {
    respawnDeadline = 0;
  }

  syncOverlayPanels();
}

function stopRecoveryLoop() {
  recoveryPhase = "none";
  reconnectStartedAt = null;
  if (reconnectPollTimer) {
    clearInterval(reconnectPollTimer);
    reconnectPollTimer = null;
  }
}

function exitToDarkLoginScreen(errorMessage = "") {
  stopRecoveryLoop();
  clearPersistedSession();
  currentUser = null;
  isGuestUser = false;
  isAuthenticated = false;
  settingsView = "none";
  listeningAction = null;
  selfStatus = "selecting";
  predictedSelfPos.initialized = false;
  interpolatedPlayers.clear();
  lastStatePayload = { players: [], combatEvents: [] };
  setDarkOfflineBackdrop(true);
  if (authErrorEl && errorMessage) {
    authErrorEl.textContent = errorMessage;
  }
  syncOverlayPanels();
}

function attemptReconnectSocket() {
  if (forcedDisconnect || isGuestUser) return;
  if (!navigator.onLine) return;
  if (
    socket &&
    (socket.readyState === WebSocket.OPEN ||
      socket.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }
  connect();
}

function handleConnectionLost() {
  if (forcedDisconnect) {
    isGuestUser = false;
    exitToDarkLoginScreen();
    return;
  }

  if (isGuestUser) {
    isGuestUser = false;
    exitToDarkLoginScreen(
      "Sesi Quick Login (Guest) langsung berakhir karena koneksi terputus."
    );
    return;
  }

  settingsView = "none";
  listeningAction = null;
  releaseAllInputs();
  smoothRtt = null;

  const hasActiveSession = Boolean(
    isAuthenticated ||
      (savedSession && savedSession.accountId && savedSession.resumeToken)
  );

  if (!hasActiveSession) {
    if (!navigator.onLine) {
      exitToDarkLoginScreen("Tidak tersambung ke jaringan.");
    } else {
      isAuthenticated = false;
      currentUser = null;
      selfStatus = "selecting";
      setDarkOfflineBackdrop(false);
      syncOverlayPanels();
    }
    return;
  }

  if (reconnectStartedAt === null) {
    reconnectStartedAt = performance.now();
    recoveryPhase = "reconnecting";
  }

  updateNetworkCardUI(performance.now());
  syncOverlayPanels();

  if (reconnectPollTimer) {
    clearInterval(reconnectPollTimer);
  }

  reconnectPollTimer = setInterval(() => {
    const now = performance.now();
    const elapsed = now - reconnectStartedAt;

    if (elapsed >= RECONNECT_WINDOW_MS) {
      exitToDarkLoginScreen(
        "Sesi berakhir setelah fase DISCONNECT. Akun otomatis logout dan karakter dihapus dari arena."
      );
      return;
    }

    updateNetworkCardUI(now);
    syncOverlayPanels();
    attemptReconnectSocket();
  }, RECONNECT_RETRY_MS);

  attemptReconnectSocket();
}

function findActionForKeyboardEvent(e) {
  for (const act of KEYBIND_ACTIONS) {
    const cfg = savedKeybinds[act.key];
    if (!cfg) continue;
    if (e.code && cfg.code && e.code === cfg.code) {
      return act.key;
    }
    if (typeof cfg.keyCode === "number" && e.keyCode === cfg.keyCode) {
      return act.key;
    }
  }
  return null;
}

function pollGamepadInputs() {
  const prevCount = connectedGamepadsCount;
  const pads = refreshConnectedGamepads();
  if (pads.length !== prevCount && settingsView === "keybinds") {
    renderKeybindUI();
  }

  const nextActiveActions = new Set();

  for (const pad of pads) {
    for (const act of KEYBIND_ACTIONS) {
      const cfg = savedKeybinds[act.key];
      if (!cfg) continue;

      let pressed = false;
      if (
        typeof cfg.gamepadBtn === "number" &&
        pad.buttons &&
        pad.buttons[cfg.gamepadBtn] &&
        pad.buttons[cfg.gamepadBtn].pressed
      ) {
        pressed = true;
      }

      if (
        !pressed &&
        cfg.gamepadAxis &&
        pad.axes &&
        typeof pad.axes[cfg.gamepadAxis.index] === "number"
      ) {
        const val = pad.axes[cfg.gamepadAxis.index];
        if (cfg.gamepadAxis.dir < 0 && val <= -AXIS_DEADZONE) {
          pressed = true;
        } else if (cfg.gamepadAxis.dir > 0 && val >= AXIS_DEADZONE) {
          pressed = true;
        }
      }

      if (pressed) {
        nextActiveActions.add(act.key);
      }
    }
  }

  if (settingsView === "keybinds" && listeningAction) {
    for (const pad of pads) {
      if (pad.buttons) {
        for (let b = 0; b < pad.buttons.length; b++) {
          if (pad.buttons[b] && pad.buttons[b].pressed) {
            draftKeybinds[listeningAction] = {
              ...draftKeybinds[listeningAction],
              gamepadBtn: b,
              gamepadAxis: null,
              gamepadLabel: `Btn ${b}`,
            };
            hasUnsavedKeybinds = true;
            listeningAction = null;
            if (keybindSaveFeedbackEl) {
              keybindSaveFeedbackEl.style.color = "#fbbf24";
              keybindSaveFeedbackEl.textContent =
                "Belum disimpan. Klik Simpan untuk menerapkan.";
            }
            renderKeybindUI();
            return;
          }
        }
      }
      if (pad.axes) {
        for (let ax = 0; ax < pad.axes.length; ax++) {
          const val = pad.axes[ax];
          if (typeof val === "number" && Math.abs(val) >= 0.75) {
            const dir = val > 0 ? 1 : -1;
            const arrow =
              ax === 0 ? (dir < 0 ? "←" : "→") : dir < 0 ? "↑" : "↓";
            draftKeybinds[listeningAction] = {
              ...draftKeybinds[listeningAction],
              gamepadBtn: null,
              gamepadAxis: { index: ax, dir },
              gamepadLabel: `Axis ${ax} ${arrow}`,
            };
            hasUnsavedKeybinds = true;
            listeningAction = null;
            if (keybindSaveFeedbackEl) {
              keybindSaveFeedbackEl.style.color = "#fbbf24";
              keybindSaveFeedbackEl.textContent =
                "Belum disimpan. Klik Simpan untuk menerapkan.";
            }
            renderKeybindUI();
            return;
          }
        }
      }
    }
    return;
  }

  for (const actKey of nextActiveActions) {
    if (!heldGamepadActions.has(actKey)) {
      heldGamepadActions.add(actKey);
      setButton(actKey, true);
    }
  }

  for (const prevKey of [...heldGamepadActions]) {
    if (!nextActiveActions.has(prevKey)) {
      heldGamepadActions.delete(prevKey);
      setButton(prevKey, false);
    }
  }
}

function updateMainLoop(now) {
  if (
    isAuthenticated &&
    selfStatus === "dead" &&
    respawnDeadline > 0 &&
    respawnTimerEl
  ) {
    const remainingSec = Math.max(0, (respawnDeadline - now) / 1000);
    respawnTimerEl.textContent = `${remainingSec.toFixed(1)}s`;
  }

  if (specialTouchBtn) {
    const remSpecialMs = Math.max(0, specialReadyDeadline - now);
    if (remSpecialMs > 0) {
      specialTouchBtn.textContent = `${(remSpecialMs / 1000).toFixed(1)}s`;
      specialTouchBtn.style.opacity = "0.65";
    } else {
      specialTouchBtn.textContent = "SKILL";
      specialTouchBtn.style.opacity = "1";
    }
  }

  if (recoveryPhase !== "none") {
    updateNetworkCardUI(now);
  }

  pollGamepadInputs();
  stepSimulationAndRender(now);
  requestAnimationFrame(updateMainLoop);
}

requestAnimationFrame(updateMainLoop);

function setupAuthAndSelector() {
  btnQuickLogin?.addEventListener("click", (e) => {
    e.preventDefault();
    if (authErrorEl) authErrorEl.textContent = "";
    if (!navigator.onLine || !socket || socket.readyState !== WebSocket.OPEN) {
      setDarkOfflineBackdrop(true);
      if (authErrorEl) {
        authErrorEl.textContent = "Tidak tersambung ke jaringan.";
      }
      return;
    }
    forcedDisconnect = false;
    clearPersistedSession();
    sendEvent("quickLogin", {});
  });

  const submitAuth = (eventName) => {
    if (!authUsernameInput || !authPasswordInput) return;
    if (authErrorEl) authErrorEl.textContent = "";

    if (!navigator.onLine || !socket || socket.readyState !== WebSocket.OPEN) {
      setDarkOfflineBackdrop(true);
      if (authErrorEl) {
        authErrorEl.textContent = "Tidak tersambung ke jaringan.";
      }
      return;
    }

    const username = authUsernameInput.value.trim();
    const password = authPasswordInput.value;
    if (!username || !password) {
      if (authErrorEl) {
        authErrorEl.textContent = "Isi username dan password terlebih dahulu.";
      }
      return;
    }

    forcedDisconnect = false;
    sendEvent(eventName, { username, password });
  };

  btnLogin?.addEventListener("click", () => submitAuth("login"));
  btnRegister?.addEventListener("click", () => submitAuth("register"));
  authPasswordInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submitAuth("login");
    }
  });

  settingsTriggerBtn?.addEventListener("click", () => {
    if (!isAuthenticated || recoveryPhase !== "none") return;
    if (settingsView === "none") {
      settingsView = "menu";
      listeningAction = null;
      syncOverlayPanels();
    } else {
      closeSettingsCompletely();
    }
  });

  settingsBtnKeybinds?.addEventListener("click", () => {
    if (!isAuthenticated) return;
    draftKeybinds = cloneKeybinds(savedKeybinds);
    hasUnsavedKeybinds = false;
    listeningAction = null;
    if (keybindSaveFeedbackEl) keybindSaveFeedbackEl.textContent = "";
    settingsView = "keybinds";
    syncOverlayPanels();
  });

  settingsBtnClose?.addEventListener("click", () => {
    closeSettingsCompletely();
  });

  keybindResetBtn?.addEventListener("click", () => {
    if (!canCustomizeKeybinds()) return;
    draftKeybinds = createDefaultKeybindsClone();
    hasUnsavedKeybinds = true;
    listeningAction = null;
    if (keybindSaveFeedbackEl) {
      keybindSaveFeedbackEl.style.color = "#fbbf24";
      keybindSaveFeedbackEl.textContent =
        "Direset ke default. Klik Simpan untuk menerapkan.";
    }
    renderKeybindUI();
  });

  keybindsBtnSave?.addEventListener("click", () => {
    saveDraftKeybindsToDatabase();
  });

  keybindsBtnBack?.addEventListener("click", () => {
    listeningAction = null;
    if (hasUnsavedKeybinds) {
      draftKeybinds = cloneKeybinds(savedKeybinds);
      hasUnsavedKeybinds = false;
    }
    if (keybindSaveFeedbackEl) keybindSaveFeedbackEl.textContent = "";
    settingsView = "menu";
    syncOverlayPanels();
  });

  settingsBtnLogout?.addEventListener("click", triggerLogout);
  btnLogout?.addEventListener("click", triggerLogout);

  const charButtons = document.querySelectorAll("#select-panel [data-char]");
  charButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (
        !isAuthenticated ||
        selfStatus !== "selecting" ||
        settingsView !== "none"
      ) {
        return;
      }
      const charId = btn.getAttribute("data-char");
      if (!charId) return;
      sendEvent("selectCharacter", { characterId: charId });
    });
  });
}

setupAuthAndSelector();

const setButton = (button, value) => {
  if (
    !isAuthenticated ||
    selfStatus !== "alive" ||
    recoveryPhase !== "none" ||
    settingsView !== "none"
  ) {
    return;
  }
  if (button === "special" && value && performance.now() < specialReadyDeadline) {
    return;
  }
  if (button !== undefined && inputs[button] !== value) {
    inputs[button] = value;
    sendEvent("setButton", { button, value });
  }
};

function setupTouchControls() {
  if (!isTouchDevice) return;

  const buttons = document.querySelectorAll("#touch-controls [data-button]");

  buttons.forEach((btn) => {
    const buttonName = btn.getAttribute("data-button");

    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (!isAuthenticated || selfStatus !== "alive" || settingsView !== "none") {
        return;
      }

      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        // Abaikan
      }

      activePointers.set(e.pointerId, { button: buttonName, el: btn });
      btn.classList.add("is-pressed");
      setButton(buttonName, true);
    });

    const releasePointer = (e) => {
      const entry = activePointers.get(e.pointerId);
      if (!entry) return;

      activePointers.delete(e.pointerId);
      entry.el.classList.remove("is-pressed");

      let stillHeld = false;
      for (const other of activePointers.values()) {
        if (other.button === entry.button) {
          stillHeld = true;
          break;
        }
      }
      if (!stillHeld) {
        setButton(entry.button, false);
      }
    };

    btn.addEventListener("pointerup", releasePointer);
    btn.addEventListener("pointercancel", releasePointer);
    btn.addEventListener("lostpointercapture", releasePointer);
    btn.addEventListener("contextmenu", (e) => e.preventDefault());
  });

  window.addEventListener("blur", releaseAllInputs);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) releaseAllInputs();
  });
}

setupTouchControls();

function isGenuinePhysicalKeyEvent(e) {
  if (!e || e.isComposing) return false;
  if (!e.code || e.code === "Unidentified" || e.key === "Unidentified") {
    return false;
  }
  if (e.keyCode === 229 || e.keyCode === 0) {
    return false;
  }
  return true;
}

document.addEventListener("keydown", (e) => {
  if (
    document.activeElement === authUsernameInput ||
    document.activeElement === authPasswordInput
  ) {
    return;
  }

  if (isTouchDevice && isGenuinePhysicalKeyEvent(e)) {
    externalKeyboardDetected = true;
    if (settingsView === "keybinds") {
      renderKeybindUI();
    }
  }

  if (settingsView === "keybinds" && listeningAction) {
    e.preventDefault();
    if (e.key === "Escape") {
      listeningAction = null;
      renderKeybindUI();
      return;
    }
    if (!isGenuinePhysicalKeyEvent(e)) return;

    draftKeybinds[listeningAction] = {
      ...draftKeybinds[listeningAction],
      code: e.code || draftKeybinds[listeningAction].code,
      keyCode: e.keyCode || draftKeybinds[listeningAction].keyCode,
      label: formatKeyDisplayName(e),
    };
    hasUnsavedKeybinds = true;
    listeningAction = null;
    if (keybindSaveFeedbackEl) {
      keybindSaveFeedbackEl.style.color = "#fbbf24";
      keybindSaveFeedbackEl.textContent =
        "Belum disimpan. Klik Simpan untuk menerapkan.";
    }
    renderKeybindUI();
    return;
  }

  if (e.key === "Escape" && settingsView !== "none") {
    if (settingsView === "keybinds") {
      if (hasUnsavedKeybinds) {
        draftKeybinds = cloneKeybinds(savedKeybinds);
        hasUnsavedKeybinds = false;
      }
      settingsView = "menu";
      syncOverlayPanels();
    } else {
      closeSettingsCompletely();
    }
    return;
  }

  const button = findActionForKeyboardEvent(e);
  if (button) {
    const idToken = e.code || String(e.keyCode);
    if (!heldKeyCodes.has(idToken)) {
      heldKeyCodes.add(idToken);
      setButton(button, true);
    }
  }
});

document.addEventListener("keyup", (e) => {
  const button = findActionForKeyboardEvent(e);
  const idToken = e.code || String(e.keyCode);
  heldKeyCodes.delete(idToken);
  if (button) {
    setButton(button, false);
  }
});

window.addEventListener("gamepadconnected", (e) => {
  if (isGenuinePhysicalGamepad(e.gamepad)) {
    refreshConnectedGamepads();
    if (settingsView === "keybinds") renderKeybindUI();
  }
});

window.addEventListener("gamepaddisconnected", () => {
  refreshConnectedGamepads();
  heldGamepadActions.clear();
  if (settingsView === "keybinds") renderKeybindUI();
});

window.addEventListener("offline", () => {
  handleConnectionLost();
});

window.addEventListener("online", () => {
  if (forcedDisconnect || isGuestUser) return;
  if (recoveryPhase !== "none") {
    updateNetworkCardUI(performance.now());
    attemptReconnectSocket();
  } else if (!socket || socket.readyState === WebSocket.CLOSED) {
    connect();
  }
});

function connect() {
  if (
    socket &&
    (socket.readyState === WebSocket.OPEN ||
      socket.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }

  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(`${protocol}//${location.host}/ws`);
  socket = ws;

  ws.addEventListener("open", () => {
    if (socket !== ws) return;

    const wasMidRecovery = !isGuestUser && recoveryPhase !== "none";
    lastPongAt = performance.now();
    setDarkOfflineBackdrop(false);

    for (const key of Object.keys(inputs)) {
      inputs[key] = false;
    }

    if (wasMidRecovery && savedSession?.accountId && savedSession?.resumeToken) {
      sendEvent("resumeSession", {
        accountId: savedSession.accountId,
        resumeToken: savedSession.resumeToken,
      });
    } else {
      stopRecoveryLoop();
      isAuthenticated = false;
      isGuestUser = false;
      currentUser = null;
      applySelfStatus({ status: "selecting", authenticated: false });
    }

    sendPing();
    clearInterval(pingTimer);
    pingTimer = setInterval(sendPing, PING_INTERVAL_MS);
  });

  ws.addEventListener("message", (event) => {
    if (socket !== ws) return;

    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }

    if (!msg || typeof msg.event !== "string") return;

    try {
      if (msg.event === "welcome") {
        selfId = msg.data?.id || null;
        if (recoveryPhase === "none" && msg.data?.self) {
          applySelfStatus(msg.data.self);
        }
      } else if (msg.event === "sessionResumed") {
        stopRecoveryLoop();
        if (msg.data?.user) {
          currentUser = msg.data.user;
        }
        isGuestUser = Boolean(currentUser?.isGuest);
        isAuthenticated = true;
        setDarkOfflineBackdrop(false);
        applyAccountKeybindsFromServer(msg.data?.keybinds);

        const resumedSelf = msg.data?.self;
        if (resumedSelf) {
          applySelfStatus(resumedSelf);
        } else if (savedSession?.status === "alive") {
          selfStatus = "alive";
          syncOverlayPanels();
        } else {
          syncOverlayPanels();
        }
      } else if (msg.event === "resumeFailed") {
        exitToDarkLoginScreen(
          msg.data?.message || "Sesi berakhir. Silakan login kembali."
        );
      } else if (msg.event === "authSuccess") {
        stopRecoveryLoop();
        currentUser = msg.data?.user || null;
        isGuestUser = Boolean(msg.data?.isGuest || currentUser?.isGuest);
        isAuthenticated = Boolean(currentUser);
        if (isGuestUser) {
          clearPersistedSession();
        }
        setDarkOfflineBackdrop(false);
        applyAccountKeybindsFromServer(msg.data?.keybinds);
        if (authErrorEl) authErrorEl.textContent = "";
        if (authPasswordInput) authPasswordInput.value = "";
        syncOverlayPanels();
      } else if (msg.event === "authError") {
        if (authErrorEl) {
          authErrorEl.textContent = msg.data?.message || "Autentikasi gagal.";
        }
      } else if (msg.event === "loggedOut") {
        stopRecoveryLoop();
        clearPersistedSession();
        savedKeybinds = createDefaultKeybindsClone();
        draftKeybinds = createDefaultKeybindsClone();
        hasUnsavedKeybinds = false;
        currentUser = null;
        isGuestUser = false;
        isAuthenticated = false;
        settingsView = "none";
        selfStatus = "selecting";
        predictedSelfPos.initialized = false;
        interpolatedPlayers.clear();
        if (authPasswordInput) authPasswordInput.value = "";
        syncOverlayPanels();
      } else if (msg.event === "forceLogout") {
        forcedDisconnect = true;
        stopRecoveryLoop();
        clearPersistedSession();
        savedKeybinds = createDefaultKeybindsClone();
        draftKeybinds = createDefaultKeybindsClone();
        hasUnsavedKeybinds = false;
        currentUser = null;
        isGuestUser = false;
        isAuthenticated = false;
        settingsView = "none";
        selfStatus = "selecting";
        predictedSelfPos.initialized = false;
        interpolatedPlayers.clear();
        setDarkOfflineBackdrop(false);
        if (authPasswordInput) authPasswordInput.value = "";
        if (authErrorEl) {
          authErrorEl.textContent =
            msg.data?.message ||
            "Akun ini masuk di perangkat lain. Silakan login kembali atau gunakan akun lain.";
        }
        syncOverlayPanels();
      } else if (msg.event === "profileUpdate") {
        if (msg.data?.user && !isGuestUser) {
          currentUser = msg.data.user;
          renderPlayerSummary();
          renderSettingsMenuInfo();
        }
      } else if (msg.event === "selfStatus") {
        applySelfStatus(msg.data);
      } else if (msg.event === "message") {
        console.log(msg.data);
      } else if (msg.event === "sendState") {
        const state = msg.data || {};
        const players = Array.isArray(state.players) ? state.players : [];
        lastStatePayload = {
          players,
          combatEvents: Array.isArray(state.combatEvents) ? state.combatEvents : [],
        };
        syncTargetsFromServerPlayers(players);
      } else if (msg.event === "pong") {
        lastPongAt = performance.now();
        if (typeof msg.data?.t === "number") {
          const rtt = Math.max(0, performance.now() - msg.data.t);
          rawRtt = Number(rtt.toFixed(1));
          smoothRtt =
            smoothRtt === null
              ? rtt
              : smoothRtt * (1 - SMOOTHING_ALPHA) + rtt * SMOOTHING_ALPHA;
        }
      }
    } catch (err) {
      console.error("Error handling WS message:", msg.event, err);
    }
  });

  ws.addEventListener("close", () => {
    if (socket !== ws) return;
    clearInterval(pingTimer);
    pingTimer = null;
    socket = null;
    handleConnectionLost();
  });
}

if (!navigator.onLine) {
  setDarkOfflineBackdrop(true);
  syncOverlayPanels();
} else {
  connect();
}