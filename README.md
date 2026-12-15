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

Collected token IDs and mission progress are stored in this browser with `localStorage`. Returning to the title screen does not erase progress. Clear the site's local storage to start a fresh save.

## Sound

The ambience and effects are synthesized with the Web Audio API at runtime. No copyrighted soundtrack or third-party audio files are bundled. Audio begins after the player presses Enter the Realm, as required by browser autoplay policies.

## Multiplayer (persistent shared lobby)

The game uses a Socket.IO server in `server/` to maintain one shared player lobby. It relays selected heroes, avatar positions and facing direction, sends the current roster and player count, and removes disconnected players. Remote avatars are smoothly interpolated and animated.

The multiplayer server must run as one persistent Node.js service. Do not host this in-memory player registry as a stateless/serverless function: separate function instances do not share their connected-player maps.

### Production hosting

Deploy the `server/` directory as a persistent Node service (Railway is the current deployment target):

- Root directory: `server`
- Install/build command: `npm install`
- Start command: `npm start`
- Health check: `/health`
- Environment variable: `ALLOWED_ORIGIN=https://plug-community-neon-realm.vercel.app`

After the service is deployed, copy its public HTTPS URL. In Vercel, add this environment variable to the frontend project:

```bash
VITE_MULTIPLAYER_URL=https://YOUR-REALTIME-SERVICE
```

Redeploy the frontend after setting the variable. The browser will connect to the service over Socket.IO WebSockets. The client retries automatically after network interruptions.

Keep the multiplayer service at one replica for this in-memory lobby. Horizontal scaling requires a shared Redis adapter/store before increasing the replica count. The lobby is limited to 24 simultaneous players per server process.

### Local multiplayer development

In one terminal, start the realtime server:

```bash
cd server
npm install
npm start
```

In the project root, create `.env.local`:

```bash
VITE_MULTIPLAYER_URL=http://localhost:3001
```

Then run the Vite frontend with `npm run dev`.

This is avatar-presence multiplayer, not a competitive authoritative game: it does not yet include accounts, private rooms, in-game chat, anti-cheat, server-side movement physics, or shared mission/token progress. Mission progress remains local to each browser.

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
  multiplayer.js   Optional Socket.IO player synchronization
  style.css        Responsive title screen, HUD, menus and mobile UI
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
