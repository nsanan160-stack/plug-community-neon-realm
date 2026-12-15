import express from 'express';
import { createServer } from 'node:http';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Server } from 'socket.io';

const app = express();
const httpServer = createServer(app);
const players = new Map(); // Internal socket ID -> public, short-lived avatar state.
const consumedTickets = new Map(); // One-time nonces; expires automatically.
const MAX_PLAYERS = 24;
const MAX_CONNECTIONS = 32;
const MAX_UPDATES_PER_SECOND = 20;
const MIN_UPDATE_INTERVAL_MS = 55;
const MAX_MOVE_STEP = 3.5;
const TICKET_MAX_AGE_SECONDS = 180;

const allowedOrigins = (process.env.ALLOWED_ORIGIN || 'https://plug-community-neon-realm.vercel.app')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const ticketSecret = process.env.MULTIPLAYER_TICKET_SECRET || '';

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function clamp(value, min = -90, max = 90) {
  return finite(value) ? Math.max(min, Math.min(max, value)) : 0;
}

function validPosition(position) {
  return position && typeof position === 'object' &&
    finite(position.x) && finite(position.y) && finite(position.z);
}

function sanitizePosition(position) {
  return {
    x: clamp(position.x),
    y: clamp(position.y, 0, 10),
    z: clamp(position.z)
  };
}

function validHero(heroId) {
  return ['natalisko', 'nostalgia', 'soha'].includes(heroId);
}

function originAllowed(origin) {
  // A missing Origin is rejected: browser clients must originate from the real game site.
  return Boolean(origin) && allowedOrigins.includes(origin);
}

function consumeTicket(ticket) {
  if (!ticketSecret || typeof ticket !== 'string' || ticket.length > 1024) return false;

  const parts = ticket.split('.');
  if (parts.length !== 2) return false;

  const [payload, signature] = parts;
  const expected = createHmac('sha256', ticketSecret).update(payload).digest();
  let supplied;
  try {
    supplied = Buffer.from(signature, 'base64url');
  } catch {
    return false;
  }
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return false;

  let claims;
  try {
    claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return false;
  }

  const now = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(claims.exp) || claims.exp <= now ||
      claims.exp > now + TICKET_MAX_AGE_SECONDS ||
      typeof claims.nonce !== 'string' || !/^[0-9a-f-]{36}$/i.test(claims.nonce)) {
    return false;
  }

  for (const [nonce, expiry] of consumedTickets) {
    if (expiry <= now) consumedTickets.delete(nonce);
  }
  if (consumedTickets.has(claims.nonce)) return false;
  consumedTickets.set(claims.nonce, claims.exp);
  return true;
}

const io = new Server(httpServer, {
  cors: { origin: allowedOrigins, methods: ['GET', 'POST'] },
  transports: ['websocket'],
  pingInterval: 15000,
  pingTimeout: 12000,
  maxHttpBufferSize: 4096,
  allowRequest: (request, callback) => {
    const allowed = originAllowed(request.headers.origin) &&
      io.engine.clientsCount < MAX_CONNECTIONS;
    callback(null, allowed);
  }
});

io.use((socket, next) => {
  if (!originAllowed(socket.handshake.headers.origin)) {
    next(new Error('origin_not_allowed'));
    return;
  }
  if (!consumeTicket(socket.handshake.auth?.ticket)) {
    next(new Error('invalid_or_expired_ticket'));
    return;
  }
  // This ID is random and temporary. Raw socket IDs and network addresses are never broadcast.
  socket.data.publicPlayerId = randomUUID();
  next();
});

app.disable('x-powered-by');
app.get('/health', (_req, res) => {
  // Health checks intentionally reveal no player count, positions, or identity information.
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, service: 'plug-neon-realm-realtime' });
});

io.on('connection', (socket) => {
  socket.emit('players:current', [...players.values()]);
  socket.data.joined = false;
  socket.data.lastUpdateAt = 0;
  socket.data.updateWindowStart = Date.now();
  socket.data.updateCount = 0;
  socket.data.rateStrikes = 0;

  socket.on('player:join', (payload = {}, acknowledge = () => {}) => {
    if (socket.data.joined) {
      acknowledge({ ok: false, reason: 'This connection has already joined.' });
      return;
    }
    if (!validHero(payload.heroId) || !validPosition(payload.position)) {
      acknowledge({ ok: false, reason: 'Invalid player data.' });
      socket.disconnect(true);
      return;
    }
    if (players.size >= MAX_PLAYERS) {
      acknowledge({ ok: false, reason: 'The community lobby is full.' });
      socket.disconnect(true);
      return;
    }

    const player = {
      id: socket.data.publicPlayerId,
      heroId: payload.heroId,
      position: sanitizePosition(payload.position),
      rotation: finite(payload.rotation) ? clamp(payload.rotation, -Math.PI * 8, Math.PI * 8) : 0
    };

    socket.data.joined = true;
    socket.data.lastPosition = player.position;
    socket.data.lastPositionAt = Date.now();
    players.set(socket.id, player);
    socket.broadcast.emit('player:joined', player);
    io.emit('players:count', players.size);
    acknowledge({ ok: true, playerCount: players.size });
  });

  socket.on('player:update', (payload = {}) => {
    const player = players.get(socket.id);
    if (!player || !socket.data.joined || !validPosition(payload.position)) return;
    if (payload.heroId !== undefined && !validHero(payload.heroId)) return;

    const now = Date.now();
    if (now - socket.data.updateWindowStart >= 1000) {
      socket.data.updateWindowStart = now;
      socket.data.updateCount = 0;
    }
    socket.data.updateCount += 1;
    if (socket.data.updateCount > MAX_UPDATES_PER_SECOND) {
      socket.disconnect(true);
      return;
    }
    if (now - socket.data.lastUpdateAt < MIN_UPDATE_INTERVAL_MS) {
      socket.data.rateStrikes += 1;
      if (socket.data.rateStrikes >= 8) socket.disconnect(true);
      return;
    }
    socket.data.lastUpdateAt = now;
    socket.data.rateStrikes = Math.max(0, socket.data.rateStrikes - 1);

    const nextPosition = sanitizePosition(payload.position);
    const elapsed = Math.min(0.5, Math.max(0.05, (now - socket.data.lastPositionAt) / 1000));
    const moved = Math.hypot(
      nextPosition.x - socket.data.lastPosition.x,
      nextPosition.y - socket.data.lastPosition.y,
      nextPosition.z - socket.data.lastPosition.z
    );
    // Ignore impossible teleports while allowing short lag spikes and character abilities.
    if (moved > MAX_MOVE_STEP + elapsed * 10) return;

    player.position = nextPosition;
    if (payload.heroId) player.heroId = payload.heroId;
    if (finite(payload.rotation)) {
      player.rotation = clamp(payload.rotation, -Math.PI * 8, Math.PI * 8);
    }
    socket.data.lastPosition = nextPosition;
    socket.data.lastPositionAt = now;
    socket.broadcast.volatile.emit('player:moved', player);
  });

  socket.on('disconnect', () => {
    const player = players.get(socket.id);
    if (!player) return;
    players.delete(socket.id);
    io.emit('player:left', { id: player.id });
    io.emit('players:count', players.size);
  });
});

const port = Number(process.env.PORT || 3001);
httpServer.listen(port, '0.0.0.0', () => {
  console.log(`Plug Community multiplayer server listening on port ${port}`);
});
