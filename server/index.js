import express from 'express';
import { createServer } from 'node:http';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { Server } from 'socket.io';

const app = express();
const httpServer = createServer(app);
const players = new Map(); // Internal socket ID -> avatar state plus an internal room key.
const consumedTickets = new Map();
const privateRooms = new Map(); // Private room key -> room state.
const privateRoomCodes = new Map(); // Invite code -> private room key.
const roomAttemptWindows = new Map(); // HMAC of network address -> short-lived attempt window.

const MAX_PLAYERS = 24;
const MAX_CONNECTIONS = 32;
const MAX_UPDATES_PER_SECOND = 20;
const MIN_UPDATE_INTERVAL_MS = 55;
const MAX_MOVE_STEP = 3.5;
const TICKET_MAX_AGE_SECONDS = 180;
const PRIVATE_ROOM_CAPACITY = 8;
const MAX_PRIVATE_ROOMS = 200;
const PRIVATE_ROOM_EMPTY_TTL_MS = 10 * 60 * 1000;
const ROOM_ATTEMPTS_PER_MINUTE = 8;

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

function roomAttemptAllowed(socket) {
  const address = socket.handshake.address || 'unknown';
  // The raw network address is never sent to clients or persisted. Only a keyed digest is used
  // for a short-lived, in-memory attempt counter.
  const key = createHmac('sha256', ticketSecret).update(`room-attempt:${address}`).digest('hex');
  const now = Date.now();
  const record = roomAttemptWindows.get(key);
  if (!record || now - record.startedAt >= 60_000) {
    roomAttemptWindows.set(key, { startedAt: now, count: 1 });
    return true;
  }
  record.count += 1;
  return record.count <= ROOM_ATTEMPTS_PER_MINUTE;
}

function expireEmptyRooms() {
  const now = Date.now();
  for (const [roomKey, room] of privateRooms) {
    if (room.members.size === 0 && room.emptyAt && now - room.emptyAt >= PRIVATE_ROOM_EMPTY_TTL_MS) {
      privateRooms.delete(roomKey);
      privateRoomCodes.delete(room.code);
    }
  }
  for (const [key, record] of roomAttemptWindows) {
    if (now - record.startedAt >= 60_000) roomAttemptWindows.delete(key);
  }
}

function playersInRoom(roomKey) {
  return [...players.values()]
    .filter((player) => player.roomKey === roomKey)
    .map(({ id, heroId, position, rotation }) => ({ id, heroId, position, rotation }));
}

function playerCountInRoom(roomKey) {
  let count = 0;
  for (const player of players.values()) {
    if (player.roomKey === roomKey) count += 1;
  }
  return count;
}

function makeInviteCode() {
  // Five random bytes provide 40 bits of entropy; uppercase hex is easy to share/type.
  return randomBytes(5).toString('hex').toUpperCase();
}

function getPrivateRoomByCode(value) {
  if (typeof value !== 'string') return null;
  const code = value.replace(/[^a-f0-9]/gi, '').toUpperCase();
  if (!/^[A-F0-9]{10}$/.test(code)) return null;
  const roomKey = privateRoomCodes.get(code);
  if (!roomKey) return null;
  return privateRooms.get(roomKey) || null;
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
  socket.data.publicPlayerId = randomUUID();
  socket.data.roomKey = null;
  socket.data.joined = false;
  next();
});

app.disable('x-powered-by');
app.get('/health', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, service: 'plug-neon-realm-realtime' });
});

io.on('connection', (socket) => {
  socket.data.lastUpdateAt = 0;
  socket.data.updateWindowStart = Date.now();
  socket.data.updateCount = 0;
  socket.data.rateStrikes = 0;
  socket.data.roomCode = null;

  socket.on('room:public', async (_payload = {}, acknowledge) => {
    const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
    if (socket.data.roomKey || socket.data.joined) {
      reply({ ok: false, reason: 'This connection already selected a room.' });
      return;
    }
    const currentSize = io.sockets.adapter.rooms.get('public')?.size || 0;
    if (currentSize >= MAX_PLAYERS) {
      reply({ ok: false, reason: 'The public lobby is full.' });
      return;
    }
    socket.data.roomKey = 'public';
    socket.data.roomType = 'public';
    await socket.join('public');
    socket.emit('players:current', playersInRoom('public'));
    reply({ ok: true, roomType: 'public', playerCount: playerCountInRoom('public') });
  });

  socket.on('room:create', async (_payload = {}, acknowledge) => {
    const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
    if (socket.data.roomKey || socket.data.joined) {
      reply({ ok: false, reason: 'This connection already selected a room.' });
      return;
    }
    expireEmptyRooms();
    if (!roomAttemptAllowed(socket)) {
      reply({ ok: false, reason: 'Too many room actions. Please try again in a minute.' });
      return;
    }
    if (privateRooms.size >= MAX_PRIVATE_ROOMS) {
      reply({ ok: false, reason: 'Private rooms are temporarily full. Try again later.' });
      return;
    }

    let code = makeInviteCode();
    while (privateRoomCodes.has(code)) code = makeInviteCode();
    const roomKey = `private:${randomUUID()}`;
    const room = {
      key: roomKey,
      code,
      ownerSocketId: socket.id,
      members: new Set([socket.id]),
      emptyAt: null,
      createdAt: Date.now()
    };
    privateRooms.set(roomKey, room);
    privateRoomCodes.set(code, roomKey);
    socket.data.roomKey = roomKey;
    socket.data.roomType = 'private';
    socket.data.roomCode = code;
    await socket.join(roomKey);
    socket.emit('players:current', playersInRoom(roomKey));
    reply({
      ok: true,
      roomType: 'private',
      roomId: roomKey,
      inviteCode: code,
      playerCount: 1,
      maxPlayers: PRIVATE_ROOM_CAPACITY
    });
  });

  socket.on('room:join', async (payload = {}, acknowledge) => {
    const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
    if (socket.data.roomKey || socket.data.joined) {
      reply({ ok: false, reason: 'This connection already selected a room.' });
      return;
    }
    expireEmptyRooms();
    if (!roomAttemptAllowed(socket)) {
      reply({ ok: false, reason: 'Too many room attempts. Please try again in a minute.' });
      return;
    }
    const room = getPrivateRoomByCode(payload.inviteCode);
    // Keep the response identical for unknown, malformed and expired codes.
    if (!room || (room.emptyAt && Date.now() - room.emptyAt >= PRIVATE_ROOM_EMPTY_TTL_MS)) {
      reply({ ok: false, reason: 'That invite code is invalid or the room has expired.' });
      return;
    }
    if (room.members.size >= PRIVATE_ROOM_CAPACITY) {
      reply({ ok: false, reason: 'This private room is full (8 players maximum).' });
      return;
    }

    room.members.add(socket.id);
    room.emptyAt = null;
    socket.data.roomKey = room.key;
    socket.data.roomType = 'private';
    socket.data.roomCode = room.code;
    await socket.join(room.key);
    socket.emit('players:current', playersInRoom(room.key));
    reply({
      ok: true,
      roomType: 'private',
      roomId: room.key,
      inviteCode: room.code,
      playerCount: room.members.size,
      maxPlayers: PRIVATE_ROOM_CAPACITY
    });
  });

  socket.on('player:join', (payload = {}, acknowledge) => {
    const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
    const roomKey = socket.data.roomKey;
    if (!roomKey || socket.data.joined) {
      reply({ ok: false, reason: 'Choose a lobby before joining.' });
      return;
    }
    if (!validHero(payload.heroId) || !validPosition(payload.position)) {
      reply({ ok: false, reason: 'Invalid player data.' });
      socket.disconnect(true);
      return;
    }
    const maxPlayers = roomKey === 'public' ? MAX_PLAYERS : PRIVATE_ROOM_CAPACITY;
    if (playerCountInRoom(roomKey) >= maxPlayers) {
      reply({ ok: false, reason: 'This room is full.' });
      socket.disconnect(true);
      return;
    }

    const player = {
      id: socket.data.publicPlayerId,
      heroId: payload.heroId,
      position: sanitizePosition(payload.position),
      rotation: finite(payload.rotation) ? clamp(payload.rotation, -Math.PI * 8, Math.PI * 8) : 0,
      roomKey
    };

    socket.data.joined = true;
    socket.data.lastPosition = player.position;
    socket.data.lastPositionAt = Date.now();
    players.set(socket.id, player);
    socket.to(roomKey).emit('player:joined', {
      id: player.id,
      heroId: player.heroId,
      position: player.position,
      rotation: player.rotation
    });
    io.to(roomKey).emit('players:count', playerCountInRoom(roomKey));
    reply({ ok: true, playerCount: playerCountInRoom(roomKey), roomType: socket.data.roomType });
  });

  socket.on('player:update', (payload = {}) => {
    const player = players.get(socket.id);
    const roomKey = socket.data.roomKey;
    if (!player || !socket.data.joined || !roomKey || !validPosition(payload.position)) return;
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
    if (moved > MAX_MOVE_STEP + elapsed * 10) return;

    player.position = nextPosition;
    if (payload.heroId) player.heroId = payload.heroId;
    if (finite(payload.rotation)) {
      player.rotation = clamp(payload.rotation, -Math.PI * 8, Math.PI * 8);
    }
    socket.data.lastPosition = nextPosition;
    socket.data.lastPositionAt = now;
    socket.to(roomKey).volatile.emit('player:moved', {
      id: player.id,
      heroId: player.heroId,
      position: player.position,
      rotation: player.rotation
    });
  });

  socket.on('disconnect', () => {
    const roomKey = socket.data.roomKey;
    const player = players.get(socket.id);
    if (player) {
      players.delete(socket.id);
      io.to(roomKey).emit('player:left', { id: player.id });
      io.to(roomKey).emit('players:count', playerCountInRoom(roomKey));
    }

    if (roomKey && roomKey.startsWith('private:')) {
      const room = privateRooms.get(roomKey);
      if (room) {
        room.members.delete(socket.id);
        if (room.members.size === 0) room.emptyAt = Date.now();
      }
    }
  });
});

const port = Number(process.env.PORT || 3001);
httpServer.listen(port, '0.0.0.0', () => {
  console.log(`Plug Community multiplayer server listening on port ${port}`);
});
