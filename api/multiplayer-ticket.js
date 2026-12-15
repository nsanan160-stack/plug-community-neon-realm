import { createHmac, randomUUID } from 'node:crypto';

const GAME_ORIGIN = 'https://plug-community-neon-realm.vercel.app';
const LOCAL_ORIGIN = 'http://localhost:5173';
const TICKET_LIFETIME_SECONDS = 120;

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, private, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Vary', 'Origin');

  const origin = req.headers.origin || '';
  const isLocalDevelopment = process.env.VERCEL_ENV !== 'production' && origin === LOCAL_ORIGIN;
  if (origin !== GAME_ORIGIN && !isLocalDevelopment) {
    res.status(403).json({ error: 'not_allowed' });
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'method_not_allowed' });
    return;
  }

  const secret = process.env.MULTIPLAYER_TICKET_SECRET;
  if (!secret || secret.length < 32) {
    res.status(503).json({ error: 'lobby_unavailable' });
    return;
  }

  const claims = {
    exp: Math.floor(Date.now() / 1000) + TICKET_LIFETIME_SECONDS,
    nonce: randomUUID()
  };
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signature = createHmac('sha256', secret).update(payload).digest('base64url');

  res.status(200).json({ ticket: `${payload}.${signature}` });
}
