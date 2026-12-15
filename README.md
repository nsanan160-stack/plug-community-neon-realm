# PLUG COMMUNITY: THE NEON REALM

A browser-based 3D anime adventure built with Three.js and Vite. The game uses original, procedural 3D character meshes and a generated neon city, so it does not need large model or texture downloads.

## Play locally

Requirements: Node.js 20.19+ or 22.12+ and npm.

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`). For a production build:

```bash
npm run build
npm run preview
```

## Controls

**Desktop:** WASD / arrow keys to move, Space to jump, Q to use the selected character ability, E to interact. Drag the mouse over the world to rotate the camera; use the mouse wheel to zoom. Escape pauses the game.

**Touch devices:** use the on-screen joystick to move and the three action buttons to jump, use an ability, and interact. The interface and renderer scale down for phones.

## The three heroes

- **Natalisko — The Queen:** royal violet-and-gold outfit, crown, luminous aura and Royal Pulse. Her pulse gathers nearby Plug tokens.
- **Nostalgia — The Memory Keeper:** sea-glass colours, flowing ribbons and memory charm. Echo Dash gives her a brief speed burst.
- **Soha — The Volt Runner:** dark techwear, cyan shoulder guard and electric crest. Volt Break launches him into a charged leap.

The character meshes are original procedural stylized game models, not real-person likenesses or finished hand-authored anime sculpts. They can be replaced by rigged GLB models later without changing the game loop.

## Main mission

1. Meet Nostalgia at the Memory Archive.
2. Meet Soha at the Volt Garage.
3. Gather five Plug tokens around the city.
4. Return to the central plaza and activate the Sky Relay.
5. Meet Natalisko at the Royal Palace.

Collected token IDs, mission progress and the selected mode are stored in this browser with `localStorage`. Returning to the title screen does not erase progress. Clear the site's local storage to start a fresh save.

## Game modes

Choose a mode before entering the realm. You can also change modes from the pause menu; switching modes restarts the current session.

- **Story Quest:** play the original five-step community story and save your progress on this device.
- **Free Roam:** explore the city, speak with the characters and collect tokens without mission pressure or a timer.
- **Token Rush:** race a two-minute countdown to collect all ten Plug tokens. The result screen lets you retry or return to mode selection.

## Sound

The ambience and effects are synthesized with the Web Audio API at runtime. No copyrighted soundtrack or third-party audio files are bundled. Audio begins after the player presses Enter the Realm, as required by browser autoplay policies.

## Multiplayer (public lobby and private invite rooms)

The game uses a persistent Socket.IO server in `server/`. Players can enter the public community lobby, create a private room, or join an invite-only room using a code. Player rosters, avatar positions and movement updates are broadcast only to the selected room. Remote avatars are smoothly interpolated and animated.

The multiplayer server must run as one persistent Node.js service. Do not host this in-memory player registry as a stateless/serverless function: separate function instances do not share their connected-player maps.

### Production hosting

Deploy the `server/` directory as a persistent Node service (Railway is the current deployment target):

- Root directory: `server`
- Install/build command: `npm install`
- Start command: `npm start`
- Health check: `/health`
- Environment variables:
  - `ALLOWED_ORIGIN=https://plug-community-neon-realm.vercel.app`
  - `MULTIPLAYER_TICKET_SECRET` — a long random secret shared with the Vercel production function. Keep it private and never expose it as a `VITE_*` variable.

After the service is deployed, copy its public HTTPS URL. In Vercel, add this environment variable to the frontend project:

```bash
VITE_MULTIPLAYER_URL=https://YOUR-REALTIME-SERVICE
```

The Vercel API route `/api/multiplayer-ticket` issues short-lived, single-use signed tickets. The browser obtains a new ticket for each connection/reconnection; the Railway server verifies it before accepting a socket. Redeploy the frontend after setting production environment variables. The browser connects over Socket.IO WebSockets and retries after network interruptions.

Keep the multiplayer service at one replica for this in-memory room registry. Horizontal scaling requires a shared Redis adapter/store before increasing the replica count. The public lobby is limited to 24 players. Each private room is limited to 8 players; invite codes contain 40 bits of randomness, private-room creation/join attempts are rate-limited, and empty private rooms remain available for reconnects for up to 10 minutes before their invite codes expire.

### Create or join a private room

1. Open the public game link and choose a hero and game mode.
2. Under **Choose Your Lobby**, select **Create Private** and enter the realm.
3. The game creates a 10-character invite code and displays a **Copy Invite Link** button.
4. Send that invite link (or the code) to the people you want to play with. The link opens the same public game and pre-fills the code.
5. Your friends open the link, select their hero and mode, then choose **Join With Code** to enter the private room.

Choose **Public Lobby** to play with everyone instead. Anyone with a private invite link/code can join while the room is active, so share it only with the people you trust. The invite code is a bearer invitation, not a user account or identity check.

### Local multiplayer development

For local multiplayer, use Vercel's local API runtime so the signed-ticket endpoint is also available. Create a local-only `.env.local` with a separate random development secret (do not reuse the production key):

```bash
VITE_MULTIPLAYER_URL=http://localhost:3001
MULTIPLAYER_TICKET_SECRET=<your-local-random-secret>
```

Then start the Vercel development server from the project root:

```bash
vercel dev --listen 5173
```

In another terminal, start the realtime server with the same development secret and a local-only origin:

```bash
cd server
npm install
ALLOWED_ORIGIN=http://localhost:5173 MULTIPLAYER_TICKET_SECRET=<your-local-random-secret> npm start
```

Keep the development secret out of Git and never reuse the production key.

This is avatar-presence multiplayer, not a competitive authoritative game: it does not include accounts, in-game chat, full anti-cheat, server-authoritative physics, or shared mission/token progress. Mission progress remains local to each browser. The server limits lobby size, connection count, update frequency and movement steps, and it does not relay raw socket IDs or network addresses to other players.

## Privacy and security

- The game does **not** call the browser Geolocation API, ask for GPS permission, or request a real-world address. Vercel sends a Permissions-Policy that denies geolocation, camera and microphone access.
- Multiplayer shares only temporary **in-game avatar coordinates**, selected hero and facing direction with players in the same public or invite-only room. These are positions inside the fictional game map, not real-world coordinates. Different rooms receive separate player lists and movement broadcasts.
- The server uses short-lived, single-use signed connection tickets, exact origin allowlisting, a one-process lobby ceiling, bounded update rates and movement validation. Health checks intentionally reveal no player count or position.
- The lobby has no persistent player accounts, real names, chat or location history. A player's temporary avatar entry is removed when their socket disconnects.
- Hosting providers necessarily process network traffic and may retain infrastructure/security logs, including technical connection metadata such as IP addresses. That metadata is not sent to other players, but this is not a promise that the hosting provider never processes it.
- The public game URL is intended to be playable by anyone who has it. These measures make abuse and unauthorized deployment changes harder; they cannot guarantee immunity from all attacks or stop someone from visiting the public page. Keep GitHub, Vercel and Railway accounts protected with strong unique passwords and MFA, and never publish deployment secrets.

## Deploy the frontend to Vercel

1. Create a GitHub repository and push this project (excluding `node_modules` and `dist`).
2. In Vercel, import that repository.
3. Keep the build command `npm run build` and output directory `dist` (both are also in `vercel.json`).
4. Deploy. Add `VITE_MULTIPLAYER_URL` in Vercel project environment variables only after the separate realtime server is deployed.
5. Redeploy after changing environment variables.

## Project structure

```text
src/
  main.js          Game loop, controls integration, camera, missions, UI state
  world.js         Procedural city, palace, plaza, NPCs, beacons and tokens
  characters.js    Three original procedural hero rigs and animation
  controls.js      Keyboard, mouse camera and mobile touch controls
  audio.js         Synthesized ambient bed and sound effects
  multiplayer.js   Ticket-authenticated Socket.IO player synchronization
  style.css        Responsive title screen, HUD, menus and mobile UI
api/
  multiplayer-ticket.js  Short-lived, single-use signed lobby tickets
server/
  index.js         Socket.IO presence and position relay
  package.json     Realtime server dependencies
index.html
vercel.json
render.yaml
```

## Performance and known boundaries

- The world and character models are generated from Three.js primitives in code; the project has no large 3D asset packs.
- Renderer pixel ratio is capped and can be reduced with the in-game quality setting.
- WebGL is required. Performance depends on the user's GPU and browser.
- Current NPC behaviour is ambient idle animation plus mission dialogue; it is not an AI dialogue system.
- The mission and token save are local to the browser, not shared online.
- The included multiplayer server should be treated as a prototype. Add authentication, rate limits, room isolation, server-side validation and deployment monitoring before a public high-traffic launch.
