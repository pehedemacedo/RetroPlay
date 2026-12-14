import { useEffect, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";
import {
  ArrowRight, Gamepad2, Users, Wifi, Plus, Link2, Upload, X,
  Crown, MonitorPlay, ChevronDown, Sparkles, ShieldCheck, FileText, ArrowLeft, Trash2
} from "lucide-react";

const SERVER_URL = import.meta.env.VITE_SERVER_URL || "http://localhost:3001";

type Player = { id: string; name: string; isHost: boolean };
type RoomInfo = { code: string; hostId: string; players: Player[]; gameName?: string; gameSize?: number; hasGame?: boolean; console?: string };
type CreatedRoom = RoomInfo & { hostToken?: string };
type ControlButton = "up" | "down" | "left" | "right" | "a" | "b" | "start" | "l" | "r" | "cUp" | "cDown" | "cLeft" | "cRight";
type PlayerControls = Record<string, ControlButton[]>;
type GameLog = { id: number; timestamp: string; level: string; message: string };
const CONTROL_KEYS: Record<ControlButton, string> = {
  up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight",
  a: "x", b: "z", start: "Enter", l: "a", r: "s",
  cUp: "i", cDown: "k", cLeft: "j", cRight: "l"
};
function dispatchEmulatorKey(frame: HTMLIFrameElement | null, key: string, pressed: boolean) {
  if (!frame?.contentWindow) return;
  frame.contentWindow.postMessage({ type: "retroplay:key", key, pressed }, new URL(SERVER_URL).origin);
}

export default function App() {
  const socketRef = useRef<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [screen, setScreen] = useState<"home" | "room">("home");
  const [name, setName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [error, setError] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [hostToken, setHostToken] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [consoleName, setConsoleName] = useState("Nintendo 64");
  const [creating, setCreating] = useState(false);
  const [playerControls, setPlayerControls] = useState<PlayerControls>({});
  const [emulatorError, setEmulatorError] = useState("");
  const [emulatorLoading, setEmulatorLoading] = useState(false);
  const [gameLogs, setGameLogs] = useState<GameLog[]>([]);
  const [logsOpen, setLogsOpen] = useState(false);
  const emulatorFrameRef = useRef<HTMLIFrameElement | null>(null);
  const activeKeysRef = useRef<Set<string>>(new Set());
  const roomHostRef = useRef(false);

  useEffect(() => {
    const receiveGameLog = (event: MessageEvent) => {
      if (!roomHostRef.current || !emulatorFrameRef.current?.contentWindow) return;
      if (event.source !== emulatorFrameRef.current.contentWindow || event.data?.type !== "retroplay:log") return;
      const entry: GameLog = {
        id: Date.now() + Math.random(),
        timestamp: typeof event.data.timestamp === "string" ? event.data.timestamp : new Date().toISOString(),
        level: String(event.data.level || "info"),
        message: String(event.data.message || "").slice(0, 3000)
      };
      setGameLogs(previous => [...previous, entry].slice(-2000));
    };
    window.addEventListener("message", receiveGameLog);
    return () => window.removeEventListener("message", receiveGameLog);
  }, []);

  useEffect(() => {
    const socket = io(SERVER_URL, { transports: ["websocket", "polling"] });
    socketRef.current = socket;
    socket.on("connect", () => setConnected(true));
    socket.on("disconnect", () => setConnected(false));
    socket.on("room:update", (nextRoom: RoomInfo) => setRoom(nextRoom));
    socket.on("room:error", (message: string) => setError(message));
    socket.on("game:log", (payload: { level?: string; message?: string; timestamp?: string }) => {
      if (!roomHostRef.current) return;
      setGameLogs(previous => [...previous, {
        id: Date.now() + Math.random(),
        timestamp: payload.timestamp || new Date().toISOString(),
        level: payload.level || "info",
        message: String(payload.message || "").slice(0, 3000)
      }].slice(-2000));
    });
    socket.on("room:input", (payload: { playerId: string; button: ControlButton; pressed: boolean }) => {
      setPlayerControls(previous => {
        const current = new Set(previous[payload.playerId] || []);
        if (payload.pressed) current.add(payload.button); else current.delete(payload.button);
        return { ...previous, [payload.playerId]: [...current] };
      });
      // O anfitrião aplica os comandos recebidos ao teclado virtual do emulador.
      if (roomHostRef.current) {
        dispatchEmulatorKey(emulatorFrameRef.current, CONTROL_KEYS[payload.button], payload.pressed);
      }
    });
    socket.on("room:created", (nextRoom: CreatedRoom) => {
      setHostToken(nextRoom.hostToken || "");
      setRoom(nextRoom); setScreen("room"); setError(""); setGameLogs([]); setLogsOpen(false);
    });
    socket.on("room:joined", (nextRoom: RoomInfo) => {
      setHostToken("");
      setRoom(nextRoom); setScreen("room"); setError(""); setGameLogs([]); setLogsOpen(false);
    });
    socket.on("room:closed", () => {
      setRoom(null); setHostToken(""); setSelectedFile(null); setPlayerControls({}); setGameLogs([]); setLogsOpen(false); setScreen("home"); setError("A sala foi encerrada pelo anfitrião.");
    });
    return () => { socket.disconnect(); };
  }, []);

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("sala");
    if (code) setJoinCode(code.toUpperCase());
  }, []);


  function createRoom() {
    if (!name.trim()) { setError("Digite seu nome para continuar."); return; }
    setCreating(true); setError("");
    socketRef.current?.emit("room:create", { name: name.trim(), console: consoleName }, () => setCreating(false));
    window.setTimeout(() => setCreating(false), 2500);
  }

  function joinRoom() {
    if (!name.trim()) { setError("Digite seu nome para continuar."); return; }
    if (!joinCode.trim()) { setError("Digite o código da sala."); return; }
    setError("");
    socketRef.current?.emit("room:join", { code: joinCode.trim().toUpperCase(), name: name.trim() });
  }

  function leaveRoom() {
    socketRef.current?.emit("room:leave");
    setRoom(null); setHostToken(""); setScreen("home"); setSelectedFile(null); setGameLogs([]); setLogsOpen(false);
    window.history.replaceState({}, "", "/");
  }



  function chooseFile(file?: File) {
    if (!file) return;
    const ext = file.name.split(".").pop()?.toLowerCase();
    if (!ext || !["z64", "n64", "v64"].includes(ext)) {
      setError("Formato não reconhecido. Nesta etapa, envie uma ROM de Nintendo 64 (.z64, .n64 ou .v64).");
      return;
    }
    if (file.size === 0) { setError("O arquivo selecionado está vazio."); return; }
    if (file.size > 128 * 1024 * 1024) { setError("O limite de envio nesta versão é 128 MB."); return; }
    setSelectedFile(file);
    setError("");
    uploadGame(file);
  }

  function uploadGame(file: File) {
    if (!room || !hostToken) {
      setError("Não foi possível validar o anfitrião desta sala. Saia e crie uma nova sala.");
      return;
    }
    setUploading(true);
    setUploadProgress(0);
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", `${SERVER_URL}/api/rooms/${room.code}/game`);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.setRequestHeader("X-Room-Token", hostToken);
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(file.name));
    xhr.upload.onprogress = event => {
      if (event.lengthComputable) setUploadProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      setUploading(false);
      let result: { error?: string } = {};
      try { result = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status >= 200 && xhr.status < 300) {
        setUploadProgress(100);
        setError("");
      } else {
        setSelectedFile(null);
        setError(result.error || "Falha ao enviar o jogo. Tente novamente.");
      }
    };
    xhr.onerror = () => { setUploading(false); setError("Não foi possível conectar ao servidor para enviar o jogo."); };
    xhr.onabort = () => { setUploading(false); setError("Envio cancelado."); };
    xhr.send(file);
  }

  function formatBytes(bytes?: number) {
    if (!bytes) return "";
    return bytes >= 1024 * 1024
      ? `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`
      : `${Math.ceil(bytes / 1024)} KB`;
  }

  const isHost = !!room && room.players.some(p => p.id === socketRef.current?.id && p.isHost);
  roomHostRef.current = isHost;

  useEffect(() => {
    if (!room?.hasGame || !isHost) return;
    setEmulatorLoading(true);
    setEmulatorError("");
    const timer = window.setTimeout(() => setEmulatorLoading(false), 1200);
    return () => window.clearTimeout(timer);
  }, [room?.code, room?.gameName, room?.hasGame, isHost]);

  useEffect(() => {
    const keyToButton = new Map<string, ControlButton>([
      ["ArrowUp", "up"], ["ArrowDown", "down"], ["ArrowLeft", "left"], ["ArrowRight", "right"],
      ["x", "a"], ["X", "a"], ["z", "b"], ["Z", "b"], ["Enter", "start"]
    ]);
    const onKey = (event: KeyboardEvent, pressed: boolean) => {
      const target = event.target as HTMLElement | null;
      if (!event.isTrusted) return;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      const button = keyToButton.get(event.key);
      if (!button || !room) return;
      event.preventDefault();
      const key = CONTROL_KEYS[button];
      if (pressed && activeKeysRef.current.has(key)) return;
      if (pressed) activeKeysRef.current.add(key); else activeKeysRef.current.delete(key);
      if (roomHostRef.current) {
        dispatchEmulatorKey(emulatorFrameRef.current, CONTROL_KEYS[button], pressed);
        setPlayerControls(previous => {
          const current = new Set(previous[socketRef.current?.id || ""] || []);
          if (pressed) current.add(button); else current.delete(button);
          return { ...previous, [socketRef.current?.id || ""]: [...current] };
        });
      } else {
        socketRef.current?.emit("control:input", { button, pressed });
      }
    };
    const down = (event: KeyboardEvent) => onKey(event, true);
    const up = (event: KeyboardEvent) => onKey(event, false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", releaseAllControls);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", releaseAllControls);
    };
  }, [room?.code]);

  function sendControl(button: ControlButton, pressed: boolean) {
    socketRef.current?.emit("control:input", { button, pressed });
  }
  function releaseAllControls() {
    activeKeysRef.current.forEach(key => {
      const button = (Object.keys(CONTROL_KEYS) as ControlButton[]).find(item => CONTROL_KEYS[item] === key);
      if (button) sendControl(button, false);
    });
    activeKeysRef.current.clear();
  }

  return (
    <div className={`app-shell ${screen === "room" && room ? "room-mode" : ""}`}>
      <header className="topbar">
        <a className="brand" href="/" onClick={e => { e.preventDefault(); if (screen === "room") leaveRoom(); }}>
          <span className="brand-mark"><Gamepad2 size={22}/></span>
          <span>retro<span className="brand-accent">play</span></span>
        </a>
        <div className="topbar-right">
          <span className={`connection ${connected ? "online" : "offline"}`}><i />{connected ? "Serviço conectado" : "Conectando..."}</span>
          <span className="avatar">{name.trim().charAt(0).toUpperCase() || "?"}</span>
        </div>
      </header>

      {screen === "home" || !room ? (
        <main className="home">
          <section className="hero">
            <div className="eyebrow"><Sparkles size={14}/> JOGUE JUNTO, DE QUALQUER LUGAR</div>
            <h1>Seus jogos favoritos.<br/><span>Seus amigos junto.</span></h1>
            <p className="hero-copy">Reviva os clássicos e compartilhe a partida. Uma sala, um link e todo mundo no jogo — direto do navegador.</p>
            <div className="hero-pills">
              <span><MonitorPlay size={15}/> Sem instalar</span>
              <span><Users size={15}/> Salas por convite</span>
              <span><Wifi size={15}/> Multiplayer online</span>
            </div>
          </section>

          <section className="setup-grid">
            <div className="panel create-panel">
              <div className="panel-heading">
                <div className="panel-icon purple"><Plus size={20}/></div>
                <div><h2>Criar uma sala</h2><p>Você será o anfitrião da partida.</p></div>
              </div>
              <label className="field-label" htmlFor="player-name">Seu nome</label>
              <input id="player-name" className="input" maxLength={20} placeholder="Como seus amigos te chamam?" value={name} onChange={e => setName(e.target.value)}/>
              <label className="field-label" htmlFor="console">Console</label>
              <div className="select-wrap">
                <select id="console" className="input" value={consoleName} onChange={e => setConsoleName(e.target.value)}>
                  <option>Nintendo 64</option><option>Super Nintendo</option><option>Mega Drive</option><option>PlayStation Portable (em breve)</option>
                </select><ChevronDown size={17}/>
              </div>
              <button className="button primary full" onClick={createRoom} disabled={!connected || creating}>
                {creating ? "Criando..." : "Criar sala"} <ArrowRight size={17}/>
              </button>
              <p className="microcopy"><ShieldCheck size={13}/> O anfitrião envia uma ROM de N64 para o servidor da sala.</p>
            </div>

            <div className="panel join-panel">
              <div className="panel-heading">
                <div className="panel-icon blue"><Link2 size={20}/></div>
                <div><h2>Entrar em uma sala</h2><p>Recebeu um convite? Entre na partida.</p></div>
              </div>
              <label className="field-label" htmlFor="join-name">Seu nome</label>
              <input id="join-name" className="input" maxLength={20} placeholder="Como devemos te chamar?" value={name} onChange={e => setName(e.target.value)}/>
              <label className="field-label" htmlFor="room-code">Código da sala</label>
              <input id="room-code" className="input code-input" maxLength={6} placeholder="EX: A7K2QX" value={joinCode} onChange={e => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}/>
              <button className="button secondary full" onClick={joinRoom} disabled={!connected}>
                Entrar na sala <ArrowRight size={17}/>
              </button>
              <p className="microcopy"><Users size={13}/> Você não precisa criar uma conta para entrar.</p>
            </div>
          </section>
          {error && <div className="error-banner" role="alert"><X size={16}/>{error}<button onClick={() => setError("")} aria-label="Fechar"><X size={15}/></button></div>}
          <section className="bottom-note"><span className="note-line"/><p>UMA NOVA FORMA DE JOGAR OS CLÁSSICOS</p><span className="note-line"/></section>
        </main>
      ) : (
        <main className="room-page">
          {isHost && logsOpen && (
            <section className="game-logs-page">
              <div className="logs-toolbar">
                <button className="back-link" onClick={() => setLogsOpen(false)}><ArrowLeft size={15}/> Voltar à sala</button>
                <div className="logs-actions"><span>{gameLogs.length} registro(s)</span><button type="button" className="logs-clear" onClick={() => setGameLogs([])}><Trash2 size={14}/> Limpar logs</button></div>
              </div>
              <div className="logs-title"><div><div className="eyebrow">DIAGNÓSTICO DO EMULADOR</div><h1>Logs do jogo</h1><p>{room.gameName || "Nenhum jogo carregado"} · Visível somente para o anfitrião neste navegador</p></div><span className="logs-live"><i/> CAPTURANDO</span></div>
              <div className="logs-console" role="log" aria-live="polite">
                {gameLogs.length === 0 ? <div className="logs-empty">Aguardando mensagens do emulador. Abra ou recarregue o jogo para capturar os eventos.</div> : gameLogs.map(log => <div className={`log-line log-${log.level}`} key={log.id}><time>{new Date(log.timestamp).toLocaleTimeString("pt-BR", { hour12: false })}</time><strong>{log.level.toUpperCase()}</strong><span>{log.message}</span></div>)}
              </div>
              <p className="logs-footnote">Os logs incluem eventos do servidor, erros JavaScript, console, falhas de rede, respostas HTTP e carregamento dos arquivos. Só o anfitrião recebe esses registros.</p>
            </section>
          )}
          <div className={logsOpen ? "room-content-hidden" : "room-content"} aria-hidden={logsOpen}>
          <div className="room-topline">
            <button className="back-link" onClick={leaveRoom}>← Voltar</button>
            <span className="room-status"><i/> SALA ATIVA</span>
          </div>
          <div className="room-heading">
            <div className="room-game-title"><div className="eyebrow">SUA SALA DE JOGO</div><h1>{room.gameName || "Aguardando jogo"}</h1><p>{room.console || "Nintendo 64"} · {room.players.length} jogador(es) conectado(s)</p></div>
            <div className="room-heading-actions">
              <div className="room-code-box"><span>CÓDIGO DA SALA</span><strong>{room.code}</strong></div>
              {isHost && room.hasGame && <button type="button" className="logs-open-button" onClick={() => setLogsOpen(true)}><FileText size={15}/> Logs do jogo <span>{gameLogs.length}</span></button>}
            </div>
          </div>
          <section className="room-layout">
            <div className="panel game-panel">
              <div className={`game-screen ${room.hasGame && isHost ? "game-screen-running" : ""}`}>
                {room.hasGame && isHost ? (
                  <>
                    <iframe
                      ref={emulatorFrameRef}
                      className="emulator-frame"
                      title={`Emulador ${room.gameName || "Nintendo 64"}`}
                      src={`${SERVER_URL}/play/${room.code}`}
                      allow="autoplay; fullscreen; gamepad"
                      onLoad={() => setEmulatorLoading(false)}
                    />
                    {emulatorLoading && <div className="emulator-loading">Preparando o emulador...</div>}
                    {emulatorError && <div className="emulator-message">{emulatorError}</div>}
                  </>
                ) : (
                  <div className="screen-content">
                    <div className="screen-logo"><Gamepad2 size={34}/></div>
                    <h2>{room.gameName || "Sua próxima partida começa aqui"}</h2>
                    <p>{room.hasGame ? "O anfitrião está preparando o jogo. A transmissão para convidados chegará na próxima etapa." : "O anfitrião escolhe e envia um jogo para iniciar a sessão."}</p>
                    {isHost && <label className="button primary upload-button"><Upload size={17}/> {uploading ? `Enviando ${uploadProgress}%` : "Enviar jogo"}<input type="file" accept=".z64,.n64,.v64" onChange={e => { chooseFile(e.target.files?.[0]); e.currentTarget.value = ""; }} disabled={uploading} hidden/></label>}
                  </div>
                )}
                <div className="screen-corner">{room.hasGame && isHost ? "NINTENDO 64 · ANFITRIÃO" : "PREVIEW DA SALA"}</div>
                {room.hasGame && isHost && <label className="button primary replace-game-button"><Upload size={14}/> Trocar jogo<input type="file" accept=".z64,.n64,.v64" onChange={e => { chooseFile(e.target.files?.[0]); e.currentTarget.value = ""; }} disabled={uploading} hidden/></label>}
              </div>
              <div className="game-footer"><span><span className="live-dot"/> {room.gameName || room.console || consoleName}</span><span>{room.hasGame ? "Arquivo disponível na sala" : "Aguardando envio do anfitrião"}</span></div>
              {uploading && <div className="upload-progress" aria-live="polite"><div className="upload-progress-track"><span style={{ width: `${uploadProgress}%` }}/></div><small>Enviando jogo para a sala: {uploadProgress}%</small></div>}
              <div className="controls-panel">
                <div className="controls-heading"><div><strong>Controles da partida</strong><span>Os comandos dos convidados chegam ao anfitrião.</span></div><span className="controls-live">● AO VIVO</span></div>
                <div className="controls-grid">
                  <div className="control-player-list">
                    {room.players.map((player, index) => <div className="control-player" key={player.id}>
                      <div className={`player-avatar color-${index % 4}`}>{player.name.charAt(0).toUpperCase()}</div>
                      <div className="control-player-info"><strong>{player.name}</strong><small>{(playerControls[player.id] || []).length ? (playerControls[player.id] || []).map(key => key.toUpperCase()).join(" · ") : "Aguardando comandos"}</small></div>
                      <span className={`control-dot ${(playerControls[player.id] || []).length ? "active" : ""}`}/>
                    </div>)}
                  </div>
                  <div className="virtual-pad" onPointerLeave={releaseAllControls}>
                    <div className="dpad">
                      {(["up", "left", "down", "right"] as ControlButton[]).map(button => <button key={button} type="button" className={`pad-key ${button} ${(playerControls[socketRef.current?.id || ""] || []).includes(button) ? "pressed" : ""}`} aria-label={button} onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); activeKeysRef.current.add(CONTROL_KEYS[button]); sendControl(button, true); }} onPointerUp={() => { activeKeysRef.current.delete(CONTROL_KEYS[button]); sendControl(button, false); }} onPointerCancel={() => { activeKeysRef.current.delete(CONTROL_KEYS[button]); sendControl(button, false); }}>{button === "up" ? "▲" : button === "down" ? "▼" : button === "left" ? "◀" : "▶"}</button>)}
                    </div>
                    <div className="action-pad"><button type="button" className="action-key b" onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); activeKeysRef.current.add("z"); sendControl("b", true); }} onPointerUp={() => { activeKeysRef.current.delete("z"); sendControl("b", false); }} onPointerCancel={() => sendControl("b", false)}>B</button><button type="button" className="action-key a" onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); activeKeysRef.current.add("x"); sendControl("a", true); }} onPointerUp={() => { activeKeysRef.current.delete("x"); sendControl("a", false); }} onPointerCancel={() => sendControl("a", false)}>A</button></div>
                    <div className="center-pad"><button type="button" onPointerDown={() => sendControl("start", true)} onPointerUp={() => sendControl("start", false)}>START</button><span>N64</span></div>
                  </div>
                </div>
                <p className="controls-note">Use também as teclas direcionais, X, Z e Enter no teclado. L/R e C-buttons ficam disponíveis na próxima revisão.</p>
              </div>
            </div>

          </section>
          {error && <div className="error-banner" role="alert">{error}<button onClick={() => setError("")}><X size={15}/></button></div>}
          </div>
        </main>
      )}
      <footer className="footer"><span>RETROPLAY <b>•</b> 2026</span><span>Feito para jogar junto.</span></footer>
    </div>
  );
}
