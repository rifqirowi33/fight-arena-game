const { Database } = require("bun:sqlite");
const path = require("path");
const fs = require("fs");

const DB_DIR = path.resolve(__dirname, "../../data");
if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

const DB_PATH = path.join(DB_DIR, "stick_fighter.sqlite");
const db = new Database(DB_PATH, { create: true });

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    wins INTEGER NOT NULL DEFAULT 0,
    losses INTEGER NOT NULL DEFAULT 0,
    matches_played INTEGER NOT NULL DEFAULT 0,
    total_damage INTEGER NOT NULL DEFAULT 0,
    favorite_character TEXT NOT NULL DEFAULT 'classic',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_login TEXT
  );

  CREATE TABLE IF NOT EXISTS user_keybinds (
    user_id INTEGER PRIMARY KEY,
    keybinds_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

const findUserByUsernameStmt = db.prepare(
  "SELECT * FROM users WHERE username = ? LIMIT 1"
);
const findUserByIdStmt = db.prepare(
  "SELECT id, username, wins, losses, matches_played, total_damage, favorite_character, last_login FROM users WHERE id = ? LIMIT 1"
);
const insertUserStmt = db.prepare(
  "INSERT INTO users (username, password_hash, last_login) VALUES (?, ?, datetime('now'))"
);
const updateLastLoginStmt = db.prepare(
  "UPDATE users SET last_login = datetime('now') WHERE id = ?"
);
const addDamageStmt = db.prepare(
  "UPDATE users SET total_damage = total_damage + ? WHERE id = ?"
);
const recordMatchStartStmt = db.prepare(
  "UPDATE users SET matches_played = matches_played + 1, favorite_character = ? WHERE id = ?"
);
const recordLossStmt = db.prepare(
  "UPDATE users SET losses = losses + 1 WHERE id = ?"
);
const recordWinStmt = db.prepare(
  "UPDATE users SET wins = wins + 1 WHERE id = ?"
);
const findUserKeybindsStmt = db.prepare(
  "SELECT keybinds_json FROM user_keybinds WHERE user_id = ? LIMIT 1"
);
const upsertUserKeybindsStmt = db.prepare(`
  INSERT INTO user_keybinds (user_id, keybinds_json, updated_at)
  VALUES (?, ?, ?)
  ON CONFLICT(user_id) DO UPDATE SET
    keybinds_json = excluded.keybinds_json,
    updated_at = excluded.updated_at
`);

function sanitizeProfile(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    wins: row.wins,
    losses: row.losses,
    matchesPlayed: row.matches_played,
    totalDamage: row.total_damage,
    favoriteCharacter: row.favorite_character,
    lastLogin: row.last_login,
  };
}

async function registerUser(username, password) {
  const cleanName = String(username || "").trim();
  const cleanPass = String(password || "");

  if (!/^[a-zA-Z0-9_]{3,16}$/.test(cleanName)) {
    return {
      ok: false,
      error: "Username harus 3-16 karakter (huruf, angka, atau underscore).",
    };
  }
  if (cleanPass.length < 4) {
    return { ok: false, error: "Password minimal 4 karakter." };
  }

  const existing = findUserByUsernameStmt.get(cleanName);
  if (existing) {
    return { ok: false, error: "Username sudah terdaftar." };
  }

  const passwordHash = await Bun.password.hash(cleanPass);
  const info = insertUserStmt.run(cleanName, passwordHash);
  const created = findUserByIdStmt.get(info.lastInsertRowid);
  return { ok: true, user: sanitizeProfile(created) };
}

async function loginUser(username, password) {
  const cleanName = String(username || "").trim();
  const cleanPass = String(password || "");

  const row = findUserByUsernameStmt.get(cleanName);
  if (!row) {
    return { ok: false, error: "Username atau password salah." };
  }

  const valid = await Bun.password.verify(cleanPass, row.password_hash);
  if (!valid) {
    return { ok: false, error: "Username atau password salah." };
  }

  updateLastLoginStmt.run(row.id);
  const updated = findUserByIdStmt.get(row.id);
  return { ok: true, user: sanitizeProfile(updated) };
}

function getUserProfile(userId) {
  if (!userId) return null;
  return sanitizeProfile(findUserByIdStmt.get(userId));
}

function getUserKeybinds(userId) {
  if (!userId) return null;
  const row = findUserKeybindsStmt.get(userId);
  if (!row || !row.keybinds_json) return null;

  try {
    const parsed = JSON.parse(row.keybinds_json);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function saveUserKeybinds(userId, keybindsObj) {
  if (!userId || !keybindsObj || typeof keybindsObj !== "object") {
    return false;
  }
  const payloadJson = JSON.stringify(keybindsObj);
  upsertUserKeybindsStmt.run(userId, payloadJson, Date.now());
  return true;
}

function recordMatchStart(userId, characterId) {
  if (!userId) return;
  recordMatchStartStmt.run(characterId || "classic", userId);
}

function recordDamageDealt(userId, amount) {
  if (!userId || !amount || amount <= 0) return;
  addDamageStmt.run(Math.round(amount), userId);
}

function recordPlayerLoss(userId) {
  if (!userId) return;
  recordLossStmt.run(userId);
}

function recordPlayerWin(userId) {
  if (!userId) return;
  recordWinStmt.run(userId);
}

module.exports = {
  db,
  registerUser,
  loginUser,
  getUserProfile,
  getUserKeybinds,
  saveUserKeybinds,
  recordMatchStart,
  recordDamageDealt,
  recordPlayerLoss,
  recordPlayerWin,
};