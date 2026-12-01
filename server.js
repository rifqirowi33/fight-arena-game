const path = require("path");
const Game = require("./server/classes/Game");

const PORT = Number(process.env.PORT) || 5000;
const SIM_TICK_MS = 1000 / 60; // 60 Hz simulasi game
const BROADCAST_TICK_MS = 1000 / 25; // 25 Hz broadcast state ke klien
const ROOT_DIR = path.resolve(__dirname);

let game = null;

function resolveSafePath(baseDir, requestedSubpath) {
  const cleanSub = requestedSubpath.replace(/^\/+/, "");
  const fullPath = path.resolve(baseDir, cleanSub);
  if (fullPath !== baseDir && !fullPath.startsWith(baseDir + path.sep)) {
    return null;
  }
  return fullPath;
}

const server = Bun.serve({
  port: PORT,
  fetch(req, srv) {
    const url = new URL(req.url);

    if (url.pathname === "/ws") {
      const id = crypto.randomUUID().slice(0, 8);
      const upgraded = srv.upgrade(req, { data: { id } });
      if (upgraded) return undefined;
      return new Response("WebSocket upgrade failed", { status: 400 });
    }

    if (url.pathname === "/") {
      const indexPath = path.join(ROOT_DIR, "views", "index.html");
      return new Response(Bun.file(indexPath));
    }

    if (url.pathname.startsWith("/img/") || url.pathname.startsWith("/build/")) {
      const filePath = resolveSafePath(ROOT_DIR, url.pathname);
      if (!filePath) {
        return new Response("Forbidden", { status: 403 });
      }
      return new Response(Bun.file(filePath));
    }

    return new Response("Not Found", { status: 404 });
  },
  websocket: {
    // Nonaktifkan per-message deflate agar paket kecil 25 Hz tidak menambah CPU latency
    perMessageDeflate: false,
    idleTimeout: 120,
    open(ws) {
      game?.handleConnect(ws);
    },
    message(ws, message) {
      game?.handleMessage(ws, message);
    },
    close(ws, code, reason) {
      game?.handleDisconnect(ws, code, reason);
    },
  },
});

game = new Game(server);

// Loop simulasi 60 Hz
setInterval(() => {
  if (game) {
    game.update();
  }
}, SIM_TICK_MS);

// Loop broadcast jaringan 25 Hz
setInterval(() => {
  if (game) {
    game.sendState();
  }
}, BROADCAST_TICK_MS);

console.log(`Listening on port ${server.port}`);