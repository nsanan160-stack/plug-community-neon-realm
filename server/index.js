import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';

const app = express();
const httpServer = createServer(app);
const players = new Map();
const MAX_PLAYERS = 24;

const allowedOrigins = (process.env.ALLOWED_ORIGIN || 'https://plug-community-neon-realm.vercel.app,http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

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
  return ['natalisko', 'nostalgia', 'soha'].includes(heroId) ? heroId : 'natalisko';
}

function originAllowed(origin) {
  if (!origin) return true; // Non-browser health checks and local diagnostics.
  return allowedOrigins.includes(origin);
}

const io = new Server(httpServer, {
  cors: { origin: allowedOrigins, methods: ['GET', 'POST'] },
  transports: ['websocket'],
  pingInterval: 15000,
  pingTimeout: 12000,
  maxHttpBufferSize: 12000,
  allowRequest: (request, callback) => callback(null, originAllowed(request.headers.origin))
});

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'plug-neon-realm-realtime',
    players: players.size,
    maxPlayers: MAX_PLAYERS
  });
});

io.on('connection', (socket) => {
  // Send the current lobby roster; the joining player is added after player:join.
  socket.emit('players:current', [...players.values()]);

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
    socket.broadcast.emit('player:joined', player);
    io.emit('players:count', players.size);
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

    socket.broadcast.volatile.emit('player:moved', player);
  });

  socket.on('disconnect', () => {
    if (!players.delete(socket.id)) return;
    io.emit('player:left', { id: socket.id });
    io.emit('players:count', players.size);
  });
});

const port = Number(process.env.PORT || 3001);
httpServer.listen(port, '0.0.0.0', () => {
  console.log(`Plug Community multiplayer server listening on port ${port}`);
});
