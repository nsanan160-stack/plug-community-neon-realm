import { createServer } from 'node:http';
import { Server } from 'socket.io';

const httpServer = createServer();
const players = new Map();
const ROOM = 'neon-realm-lobby';
const MAX_PLAYERS = 24;

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function clamp(value, min = -100, max = 100) {
  return finite(value) ? Math.max(min, Math.min(max, value)) : 0;
}

function sanitizePosition(position = {}) {
  return {
    x: clamp(position.x),
    y: clamp(position.y, 0, 8),
    z: clamp(position.z)
  };
}

function validHero(heroId) {
  return ['natalisko', 'nostalgia', 'soha'].includes(heroId)
    ? heroId
    : 'natalisko';
}

function originAllowed(origin) {
  if (!origin) return true; // Allows local command-line diagnostics.
  const configured = (process.env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  if (configured.includes(origin)) return true;

  try {
    const url = new URL(origin);
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return true;
    return url.hostname === 'plug-community-neon-realm.vercel.app'
      || (url.hostname.startsWith('plug-community-neon-realm-') && url.hostname.endsWith('.vercel.app'));
  } catch {
    return false;
  }
}

const io = new Server(httpServer, {
  path: '/api/realtime',
  addTrailingSlash: false,
  transports: ['websocket'],
  pingInterval: 15000,
  pingTimeout: 12000,
  maxHttpBufferSize: 12_000,
  allowRequest: (request, callback) => {
    callback(null, originAllowed(request.headers.origin));
  }
});

io.on('connection', (socket) => {
  socket.join(ROOM);

  socket.on('player:join', (payload = {}, acknowledge = () => {}) => {
    if (!players.has(socket.id) && players.size >= MAX_PLAYERS) {
      acknowledge({ ok: false, reason: 'The community lobby is full.' });
      socket.disconnect(true);
      return;
    }

    const player = {
      id: socket.id,
      heroId: validHero(payload.heroId),
      position: sanitizePosition(payload.position),
      rotation: finite(payload.rotation) ? clamp(payload.rotation, -Math.PI * 8, Math.PI * 8) : 0
    };

    players.set(socket.id, player);

    socket.emit(
      'players:current',
      [...players.values()].filter((existing) => existing.id !== socket.id)
    );
    socket.to(ROOM).emit('player:joined', player);
    io.to(ROOM).emit('players:count', players.size);
    acknowledge({ ok: true, playerCount: players.size });
  });

  socket.on('player:update', (payload = {}) => {
    const player = players.get(socket.id);
    if (!player) return;

    player.heroId = validHero(payload.heroId || player.heroId);
    player.position = sanitizePosition(payload.position);
    if (finite(payload.rotation)) {
      player.rotation = clamp(payload.rotation, -Math.PI * 8, Math.PI * 8);
    }

    socket.to(ROOM).volatile.emit('player:moved', player);
  });

  socket.on('disconnect', () => {
    if (!players.delete(socket.id)) return;
    io.to(ROOM).emit('player:left', { id: socket.id });
    io.to(ROOM).emit('players:count', players.size);
  });
});

// Vercel routes the HTTP Upgrade request to this function. The connection is
// pinned to this function instance until it closes or reaches maxDuration.
export const config = { maxDuration: 300 };
export default httpServer;
