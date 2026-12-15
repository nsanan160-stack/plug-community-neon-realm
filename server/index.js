import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';

const app = express();
app.get('/health', (_req, res) => res.json({ ok: true, service: 'plug-neon-realm-realtime', players: io.engine.clientsCount }));
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: process.env.ALLOWED_ORIGIN?.split(',') || '*', methods: ['GET', 'POST'] },
  pingInterval: 25000, pingTimeout: 20000
});
const players = new Map();

io.on('connection', (socket) => {
  socket.emit('players:current', [...players.values()]);
  socket.on('player:join', (payload = {}) => {
    const player = {
      id: socket.id,
      heroId: ['natalisko', 'nostalgia', 'soha'].includes(payload.heroId) ? payload.heroId : 'natalisko',
      position: sanitizePosition(payload.position),
      rotation: finite(payload.rotation) ? payload.rotation : 0
    };
    players.set(socket.id, player);
    socket.broadcast.emit('player:joined', player);
  });
  socket.on('player:update', (payload = {}) => {
    const player = players.get(socket.id); if (!player) return;
    player.position = sanitizePosition(payload.position);
    player.rotation = finite(payload.rotation) ? payload.rotation : player.rotation;
    socket.broadcast.volatile.emit('player:moved', player);
  });
  socket.on('disconnect', () => {
    players.delete(socket.id); socket.broadcast.emit('player:left', { id: socket.id });
  });
});
function finite(n) { return typeof n === 'number' && Number.isFinite(n); }
function sanitizePosition(p = {}) {
  return { x: clamp(p.x), y: clamp(p.y, 0, 5), z: clamp(p.z) };
}
function clamp(n, min = -100, max = 100) { return finite(n) ? Math.max(min, Math.min(max, n)) : 0; }
const port = Number(process.env.PORT || 3001);
httpServer.listen(port, '0.0.0.0', () => console.log(`Plug realtime server listening on ${port}`));
