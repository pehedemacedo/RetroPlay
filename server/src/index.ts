import express from "express";
import cors from "cors";
import { createServer } from "node:http";
import { Server, Socket } from "socket.io";
import { randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

type Player = { id: string; name: string; isHost: boolean };
type Room = {
  code: string; hostId: string; hostToken: string; console: string;
  gameName?: string; gameSize?: number; gamePath?: string; players: Player[];
};
const app = express();
const allowedOrigins = process.env.CLIENT_ORIGIN?.split(",") || "*";
app.use(cors({ origin: allowedOrigins }));
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: allowedOrigins, methods: ["GET", "POST", "PUT"] },
  maxHttpBufferSize: 1e6
});
const rooms = new Map<string, Room>();
const socketRoom = new Map<string, string>();
const MAX_PLAYERS = 4;
const MAX_ROM_BYTES = 128 * 1024 * 1024;
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || "./uploads");
const ALLOWED_EXTENSIONS = new Set([".z64", ".n64", ".v64"]);
await mkdir(UPLOAD_DIR, { recursive: true });
function logForHost(code: string, level: string, message: string) {
  const room = rooms.get(code);
  if (!room) return;
  io.to(room.hostId).emit("game:log", { level, message, timestamp: new Date().toISOString() });
}
app.get("/play/:code", (req, res) => {
  const code = String(req.params.code || "").toUpperCase();
  const room = rooms.get(code);
  if (!room || !room.gamePath || !room.gameName) {
    return res.status(404).type("html").send("<!doctype html><html lang=\"pt-BR\"><meta charset=\"utf-8\"><title>Jogo indisponível</title><body style=\"margin:0;background:#0b0d12;color:#eee;font:16px sans-serif;display:grid;place-items:center;height:100vh\">Jogo não encontrado nesta sala.</body></html>");
  }
  const gameUrl = `/api/rooms/${encodeURIComponent(code)}/game`;
  console.log(`[${code}] Abrindo emulador para ${room.gameName}`);
  logForHost(code, "info", `Servidor abriu a página do emulador para ${room.gameName}.`);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.type("html").send(`<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RetroPlay Emulator</title>
<style>html,body,#game{width:100%;height:100%;margin:0;padding:0;overflow:hidden;background:#080910}body{min-width:0}#game{position:absolute;inset:0}canvas{max-width:100%;max-height:100%}</style></head>
<body><div id="game"></div><script>
(function(){
  const startedAt = Date.now();
  function stringify(value){ try { return typeof value === 'string' ? value : JSON.stringify(value); } catch { return String(value); } }
  function report(level, message){
    const entry = { type:'retroplay:log', level, message:String(message).slice(0,3000), timestamp:new Date().toISOString() };
    try { if (window.parent && window.parent !== window) window.parent.postMessage(entry, '*'); } catch {}
  }
  window.addEventListener('error', function(event){
    const target = event.target;
    if (target && target !== window) report('error', 'Falha ao carregar recurso: ' + (target.src || target.href || target.tagName));
    else report('error', (event.message || 'Erro JavaScript') + ' (' + (event.filename || 'script') + ':' + (event.lineno || 0) + ')');
  }, true);
  window.addEventListener('unhandledrejection', function(event){ report('error', 'Promise rejeitada: ' + stringify(event.reason)); });
  ['log','info','warn','error','debug'].forEach(function(level){
    const original = console[level].bind(console);
    console[level] = function(){ const message = Array.from(arguments).map(stringify).join(' '); report(level, message); original.apply(console, arguments); };
  });
  const originalFetch = window.fetch.bind(window);
  window.fetch = function(input, init){
    const url = typeof input === 'string' ? input : (input && input.url) || String(input);
    return originalFetch(input, init).then(function(response){
      if (!response.ok) report('error', 'HTTP ' + response.status + ' em ' + url);
      else if (/\.(wasm|data|zip|z64|n64|v64)(\?|$)/i.test(url)) report('info', 'Download concluído: ' + url + ' (' + response.status + ')');
      return response;
    }).catch(function(error){ report('error', 'Falha de rede em ' + url + ': ' + (error.message || error)); throw error; });
  };
  const originalXhrOpen = XMLHttpRequest.prototype.open;
  const originalXhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function(method, url){ this.__retroplayUrl = String(url); return originalXhrOpen.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function(){
    const xhr = this; const url = xhr.__retroplayUrl || 'URL desconhecida';
    xhr.addEventListener('load', function(){ if (xhr.status < 200 || xhr.status >= 300) report('error','XHR HTTP ' + xhr.status + ' em ' + url); });
    xhr.addEventListener('error', function(){ report('error','XHR falhou ao acessar ' + url + ' (erro de rede/CORS).'); });
    return originalXhrSend.apply(this, arguments);
  };
  report('info', 'Página do emulador iniciada. Sala ' + ${JSON.stringify(code)} + '.');
  report('info', 'ROM: ' + ${JSON.stringify(room.gameName)} + '.');
  window.EJS_player = '#game';
  window.EJS_gameUrl = window.location.origin + ${JSON.stringify(gameUrl)};
  window.EJS_core = 'mupen64plus_next';
  window.EJS_pathtodata = 'https://cdn.emulatorjs.org/stable/data/';
  window.EJS_gameName = ${JSON.stringify(room.gameName)};
  window.EJS_threads = false;
  window.EJS_color = '#9274ff';
  window.EJS_startOnLoaded = true;
  window.EJS_DEBUG_XX = true;
  const keyCodes = {ArrowUp:38,ArrowDown:40,ArrowLeft:37,ArrowRight:39,x:88,z:90,Enter:13,a:65,s:83,i:73,k:75,j:74,l:76};
  window.addEventListener('message', function(event){
    if (event.source !== window.parent || event.data?.type !== 'retroplay:key') return;
    const key = String(event.data.key || ''); if (!(key in keyCodes)) return;
    const keyboardEvent = new KeyboardEvent(event.data.pressed ? 'keydown' : 'keyup', {key:key,code:key === ' ' ? 'Space' : key,bubbles:true,cancelable:true});
    Object.defineProperty(keyboardEvent,'keyCode',{get:function(){return keyCodes[key];}});
    Object.defineProperty(keyboardEvent,'which',{get:function(){return keyCodes[key];}});
    document.dispatchEvent(keyboardEvent);
  });
  window.addEventListener('load', function(){ report('info','Documento do emulador carregado em ' + (Date.now()-startedAt) + ' ms.'); });
})();
</script><script src="https://cdn.emulatorjs.org/stable/data/loader.js" onload="console.info('EmulatorJS loader.js carregado.')" onerror="console.error('Não foi possível baixar loader.js de cdn.emulatorjs.org.')"></script></body></html>`);
});
app.get("/health", (_req, res) => res.json({ ok: true, service: "retroplay-signaling", rooms: rooms.size }));
// A ROM só é servida para participantes de uma sala ativa.
app.get("/api/rooms/:code/game", async (req, res) => {
  const code = String(req.params.code || "").toUpperCase();
  const room = rooms.get(code);
  if (!room || !room.gamePath || !room.gameName) {
    console.warn(`[${code}] Solicitação de ROM recusada: jogo/sala indisponível.`);
    logForHost(code, "error", "O servidor recebeu uma solicitação de ROM, mas o arquivo/sala não está disponível.");
    return res.status(404).json({ error: "Jogo não encontrado nesta sala." });
  }
  try {
    const fileInfo = await stat(room.gamePath);
    const range = req.headers.range;
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Disposition", `inline; filename="${room.gameName.replace(/[\"\r\n]/g, "_")}"`);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Accept-Ranges", "bytes");
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match) return res.status(416).setHeader("Content-Range", `bytes */${fileInfo.size}`).end();
      let start = match[1] ? Number(match[1]) : Math.max(0, fileInfo.size - Number(match[2] || 0));
      let end = match[2] && match[1] ? Number(match[2]) : fileInfo.size - 1;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= fileInfo.size) {
        return res.status(416).setHeader("Content-Range", `bytes */${fileInfo.size}`).end();
      }
      end = Math.min(end, fileInfo.size - 1);
      res.status(206);
      res.setHeader("Content-Range", `bytes ${start}-${end}/${fileInfo.size}`);
      res.setHeader("Content-Length", String(end - start + 1));
      console.log(`[${code}] ROM solicitada (Range): bytes ${start}-${end}/${fileInfo.size}`);
      logForHost(code, "info", `Servidor entregando ROM por intervalo: bytes ${start}-${end}/${fileInfo.size}.`);
      createReadStream(room.gamePath, { start, end }).pipe(res);
    } else {
      res.setHeader("Content-Length", String(fileInfo.size));
      console.log(`[${code}] ROM solicitada: ${room.gameName} (${fileInfo.size} bytes)`);
      logForHost(code, "info", `Servidor iniciou o envio da ROM: ${room.gameName} (${fileInfo.size} bytes).`);
      createReadStream(room.gamePath).pipe(res);
    }
  } catch (error) {
    console.error(`[${code}] Erro ao ler ROM:`, error);
    logForHost(code, "error", `Erro no servidor ao ler a ROM: ${error instanceof Error ? error.message : String(error)}`);
    if (!res.headersSent) res.status(500).json({ error: "Não foi possível ler a ROM armazenada." });
    else res.destroy();
  }
});

function makeCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  do {
    code = Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  } while (rooms.has(code));
  return code;
}
function publicRoom(room: Room) {
  return {
    code: room.code, hostId: room.hostId, console: room.console,
    gameName: room.gameName, gameSize: room.gameSize,
    hasGame: Boolean(room.gameName), players: room.players
  };
}
function emitRoom(room: Room) {
  io.to(room.code).emit("room:update", publicRoom(room));
}
async function deleteRoomFiles(room: Room) {
  if (room.gamePath) await rm(room.gamePath, { force: true }).catch(() => {});
}
function removeFromRoom(socket: Socket) {
  const code = socketRoom.get(socket.id);
  if (!code) return;
  const room = rooms.get(code);
  socketRoom.delete(socket.id);
  socket.leave(code);
  if (!room) return;
  room.players = room.players.filter(p => p.id !== socket.id);
  if (room.hostId === socket.id) {
    io.to(code).emit("room:closed");
    for (const player of room.players) socketRoom.delete(player.id);
    rooms.delete(code);
    void deleteRoomFiles(room);
    return;
  }
  if (room.players.length === 0) {
    rooms.delete(code);
    void deleteRoomFiles(room);
  }
  else emitRoom(room);
}
// Recebe a ROM por HTTP em streaming, sem carregar o arquivo inteiro na RAM.
// O token aleatório é entregue somente ao anfitrião quando a sala é criada.
app.put("/api/rooms/:code/game", async (req, res) => {
  const code = String(req.params.code || "").toUpperCase();
  const room = rooms.get(code);
  if (!room) return res.status(404).json({ error: "Sala não encontrada ou encerrada." });
  const token = req.header("x-room-token");
  if (!token || token !== room.hostToken) return res.status(403).json({ error: "Somente o anfitrião pode enviar o jogo." });

  let fileName = String(req.header("x-file-name") || "jogo.z64");
  try { fileName = decodeURIComponent(fileName); } catch {}
  const safeName = path.basename(fileName).replace(/[\r\n"]/g, "_").slice(0, 120);
  const extension = path.extname(safeName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(extension)) {
    return res.status(415).json({ error: "Formato inválido. Envie uma ROM de Nintendo 64 (.z64, .n64 ou .v64)." });
  }
  const declaredLength = Number(req.header("content-length") || 0);
  if (declaredLength > MAX_ROM_BYTES) return res.status(413).json({ error: "Arquivo maior que o limite de 128 MB." });

  const tempPath = path.join(UPLOAD_DIR, `${code}-${randomBytes(8).toString("hex")}.part`);
  const finalPath = path.join(UPLOAD_DIR, `${code}-${randomBytes(8).toString("hex")}${extension}`);
  let total = 0;
  const limiter = new Transform({
    transform(chunk, _encoding, callback) {
      total += chunk.length;
      if (total > MAX_ROM_BYTES) callback(new Error("FILE_TOO_LARGE"));
      else callback(null, chunk);
    }
  });
  try {
    await pipeline(req, limiter, createWriteStream(tempPath, { flags: "wx" }));
    if (!total) throw new Error("EMPTY_FILE");
    const activeRoom = rooms.get(code);
    if (!activeRoom || activeRoom.hostToken !== token) throw new Error("ROOM_CLOSED");
    await rename(tempPath, finalPath);
    if (activeRoom.gamePath) await rm(activeRoom.gamePath, { force: true }).catch(() => {});
    activeRoom.gamePath = finalPath;
    activeRoom.gameName = safeName;
    activeRoom.gameSize = total;
    emitRoom(activeRoom);
    logForHost(code, "info", `Upload concluído: ${safeName} (${total} bytes).`);
    return res.json({ ok: true, gameName: safeName, size: total });
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => {});
    if (res.headersSent || req.destroyed) return;
    const message = error instanceof Error ? error.message : "";
    if (message === "FILE_TOO_LARGE") return res.status(413).json({ error: "Arquivo maior que o limite de 128 MB." });
    if (message === "EMPTY_FILE") return res.status(400).json({ error: "O arquivo está vazio." });
    if (message === "ROOM_CLOSED") return res.status(410).json({ error: "A sala foi encerrada durante o envio." });
    return res.status(500).json({ error: "Não foi possível salvar o arquivo no servidor." });
  }
});

io.on("connection", socket => {
  socket.on("room:create", (payload: { name?: string; console?: string }) => {
    const name = String(payload?.name || "").trim().slice(0, 20);
    if (!name) return socket.emit("room:error", "Digite um nome válido.");
    removeFromRoom(socket);
    const code = makeCode();
    const room: Room = {
      code, hostId: socket.id, hostToken: randomBytes(24).toString("hex"), console: String(payload.console || "Nintendo 64"),
      players: [{ id: socket.id, name, isHost: true }]
    };
    rooms.set(code, room);
    socket.join(code); socketRoom.set(socket.id, code);
    socket.emit("room:created", { ...publicRoom(room), hostToken: room.hostToken });
  });
  socket.on("room:join", (payload: { code?: string; name?: string }) => {
    const code = String(payload?.code || "").trim().toUpperCase();
    const name = String(payload?.name || "").trim().slice(0, 20);
    const room = rooms.get(code);
    if (!name) return socket.emit("room:error", "Digite um nome válido.");
    if (!room) return socket.emit("room:error", "Não encontramos essa sala. Confira o código.");
    if (room.players.length >= MAX_PLAYERS) return socket.emit("room:error", "Essa sala já está cheia.");
    removeFromRoom(socket);
    room.players.push({ id: socket.id, name, isHost: false });
    socket.join(code); socketRoom.set(socket.id, code);
    socket.emit("room:joined", publicRoom(room));
    emitRoom(room);
  });
  socket.on("control:input", (payload: { button?: string; pressed?: boolean }) => {
    const code = socketRoom.get(socket.id);
    const room = code ? rooms.get(code) : undefined;
    const button = String(payload?.button || "");
    const allowed = new Set(["up", "down", "left", "right", "a", "b", "start", "l", "r", "cUp", "cDown", "cLeft", "cRight"]);
    if (!room || !allowed.has(button) || typeof payload?.pressed !== "boolean") return;
    io.to(room.code).emit("room:input", { playerId: socket.id, button, pressed: payload.pressed });
  });
  socket.on("room:leave", () => removeFromRoom(socket));
  socket.on("disconnect", () => removeFromRoom(socket));
  // Os comandos dos controles são retransmitidos pelo Socket.IO para o navegador anfitrião.
});
const port = Number(process.env.PORT || 3001);
httpServer.listen(port, () => console.log(`RetroPlay signaling server: http://localhost:${port}`));
