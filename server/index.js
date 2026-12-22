import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import express from 'express';
import { Server } from 'socket.io';
import { MODES, isLang } from './content.js';
import { safeHandler } from './safeHandler.js';
import * as game from './game.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const httpServer = createServer(app);
// In production the server serves the client same-origin, so CORS isn't needed.
// For a split dev setup (client :5173), allow that origin, overridable via env.
const io = new Server(httpServer, {
  cors: { origin: process.env.CORS_ORIGIN || 'http://localhost:5173' },
});

app.get('/health', (_req, res) => res.json({ ok: true }));

// In production, serve the built client from here so it's a single deploy.
const clientDist = join(__dirname, '..', 'client', 'dist');
app.use(express.static(clientDist));
app.get('*', (_req, res) => res.sendFile(join(clientDist, 'index.html')));

// Send the fresh public state to everyone in a room.
function broadcast(room) {
  io.to(room.code).emit('state', game.snapshot(room));
}

// Tell each player, privately, whether they're the Traitor this round.
function sendSecrets(room) {
  const tId = game.traitorId(room);
  for (const p of room.players.values()) {
    if (p.connected && p.socketId) io.to(p.socketId).emit('secret', { role: p.id === tId ? 'traitor' : 'crew' });
  }
}

io.on('connection', (socket) => {
  // Track what this socket is bound to, so disconnect can clean up.
  let bound = null; // { code, playerId }

  // Register a payload handler safely (see safeHandler): a null/garbage payload or
  // any throw is contained, so one malformed packet can't crash the single process.
  const on = (event, fn) => socket.on(event, safeHandler(event, fn));

  const join = (room, player) => {
    bound = { code: room.code, playerId: player.id };
    player.socketId = socket.id;
    socket.join(room.code);
    // token is the private reconnect credential — sent only to this socket.
    socket.emit('joined', { code: room.code, playerId: player.id, you: player.id, token: player.token });
    broadcast(room);
  };

  // Leave whatever room this socket currently holds. Prevents one socket from
  // accumulating rooms (each createRoom/joinRoom releases the previous one),
  // so abandoned rooms can't leak and exhaust the global room cap.
  const releaseCurrent = () => {
    if (!bound) return;
    const room = game.getRoom(bound.code);
    if (room) { game.removePlayer(room, bound.playerId); socket.leave(room.code); afterLeave(room); }
    bound = null;
  };

  on('createRoom', ({ name, mode, lang }, ack) => {
    if (!MODES.includes(mode)) mode = 'chill';
    if (!isLang(lang)) lang = 'en';
    releaseCurrent();
    const room = game.createRoom(mode, lang);
    if (!room) return ack?.({ ok: false, error: 'busy' });
    const player = game.addPlayer(room, name, { host: true });
    ack?.({ ok: true, code: room.code, playerId: player.id, token: player.token });
    join(room, player);
  });

  on('joinRoom', ({ code, name }, ack) => {
    const room = game.getRoom(code);
    if (!room) return ack?.({ ok: false, error: 'no_room' });
    if (room.phase !== 'lobby') return ack?.({ ok: false, error: 'started' });
    if (game.roomFull(room)) return ack?.({ ok: false, error: 'full' });
    releaseCurrent();
    const player = game.addPlayer(room, name);
    ack?.({ ok: true, code: room.code, playerId: player.id, token: player.token });
    join(room, player);
  });

  // Reconnect / rejoin after a refresh. Requires the private token (F1).
  on('resume', ({ code, playerId, token }, ack) => {
    const room = game.getRoom(code);
    const player = room?.players.get(playerId);
    if (!room || !player || !game.resumeOk(room, playerId, token)) return ack?.({ ok: false });
    player.connected = true;
    game.reclaimHost(room, playerId); // a host that only blipped gets its room back
    if (room.emptyTimer) { clearTimeout(room.emptyTimer); room.emptyTimer = null; }
    ack?.({ ok: true });
    join(room, player);
    // Restore the Traitor secret if a round is live.
    if (room.phase === 'prompt') io.to(socket.id).emit('secret', { role: player.id === game.traitorId(room) ? 'traitor' : 'crew' });
  });

  const hostAction = (fn) => () => {
    if (!bound) return;
    const room = game.getRoom(bound.code);
    if (!room || room.hostId !== bound.playerId) return;
    fn(room);
    broadcast(room);
  };

  socket.on('consent', () => {
    if (!bound) return;
    const room = game.getRoom(bound.code);
    const p = room?.players.get(bound.playerId);
    if (p) { p.consented = true; broadcast(room); }
  });

  socket.on('start', hostAction((room) => {
    if (!game.allConsented(room) || !game.enoughPlayers(room)) return;
    game.buildDeck(room); // fold in any unlocked + enabled packs
    game.dealPrompt(room);
    sendSecrets(room);
  }));

  // Host picks packs in the lobby. unlockPack is a stubbed purchase — see game.js.
  const packAction = (name, fn) => on(name, ({ packId }) => {
    if (!bound) return;
    const room = game.getRoom(bound.code);
    if (!room || room.hostId !== bound.playerId || room.phase !== 'lobby') return;
    if (fn(room, packId)) broadcast(room);
  });
  packAction('togglePack', game.togglePack);

  on('setMax', ({ max }) => {
    if (!bound) return;
    const room = game.getRoom(bound.code);
    if (!room || room.hostId !== bound.playerId || room.phase !== 'lobby') return;
    game.setMax(room, max); broadcast(room);
  });

  // A player writes their one custom question in the lobby.
  on('addPrompt', ({ text }, ack) => {
    if (!bound) return ack?.({ ok: false });
    const room = game.getRoom(bound.code);
    if (!room) return ack?.({ ok: false, error: 'no_room' });
    const res = game.setCustomPrompt(room, bound.playerId, text);
    if (res.ok) broadcast(room);
    ack?.(res.ok ? { ok: true } : { ok: false, error: res.error });
  });

  on('setRounds', ({ rounds }) => {
    if (!bound) return;
    const room = game.getRoom(bound.code);
    if (!room || room.hostId !== bound.playerId || room.phase !== 'lobby') return;
    game.setRounds(room, rounds); broadcast(room);
  });

  on('submit', ({ voteFor, predict }) => {
    if (!bound) return;
    const room = game.getRoom(bound.code);
    if (!room || room.phase !== 'prompt') return;
    game.submit(room, bound.playerId, voteFor, predict);
    if (game.everyoneSubmitted(room)) game.reveal(room);
    broadcast(room);
  });

  socket.on('revealNow', hostAction((room) => { if (room.phase === 'prompt') game.reveal(room); }));
  socket.on('next', hostAction((room) => { game.dealPrompt(room); sendSecrets(room); }));
  socket.on('end', hostAction((room) => io.to(room.code).emit('recap', game.recap(room))));

  on('spendToken', ({ targetId }) => {
    if (!bound) return;
    const room = game.getRoom(bound.code);
    if (!room) return;
    const res = game.spendToken(room, bound.playerId, targetId);
    if (res) { io.to(room.code).emit('revenge', res); broadcast(room); }
  });

  // Personal "not drinking? swap for a dare" — returns a non-drinking dare.
  socket.on('swapDare', (_data, ack) => ack?.(game.randomDare(bound && game.getRoom(bound.code))));

  // After a player leaves: if the rest are all in, don't stall — reveal.
  const afterLeave = (room) => {
    if (room.phase === 'prompt' && game.everyoneSubmitted(room)) game.reveal(room);
    broadcast(room);
  };

  // Explicit leave — remove the player and free their slot.
  socket.on('leaveRoom', (_data, ack) => {
    if (bound) {
      const room = game.getRoom(bound.code);
      if (room) { game.removePlayer(room, bound.playerId); socket.leave(room.code); afterLeave(room); }
      bound = null;
    }
    ack?.({ ok: true });
  });

  socket.on('disconnect', () => {
    if (!bound) return;
    const room = game.getRoom(bound.code);
    if (room) { game.removePlayer(room, bound.playerId); afterLeave(room); }
  });
});

const PORT = process.env.PORT || 3001;
httpServer.listen(PORT, () => console.log(`HOT SEAT server on :${PORT}`));
