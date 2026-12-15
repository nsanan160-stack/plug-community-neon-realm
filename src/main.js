import * as THREE from 'three';
import { HEROES, createHero, animateHero, disposeHero } from './characters.js';
import { buildWorld } from './world.js';
import { Controls } from './controls.js';
import { AudioWorld } from './audio.js';
import { Multiplayer } from './multiplayer.js';
import './style.css';

const $ = (id) => document.getElementById(id);
const canvas = $('game-canvas');
const isMobileDevice = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 700 || (navigator.hardwareConcurrency || 8) <= 4;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isMobileDevice, alpha: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
renderer.shadowMap.enabled = false;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobileDevice ? 0.9 : 1.15));
renderer.setSize(window.innerWidth, window.innerHeight);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.1, 260);
camera.position.set(0, 4.2, 8);
const world = buildWorld(scene);
const controls = new Controls(canvas, $('mobile-controls'));
const audio = new AudioWorld();

const storageKey = 'plug-neon-realm-save-v1';
let saved = {};
try { saved = JSON.parse(localStorage.getItem(storageKey) || '{}'); } catch { saved = {}; }
let selectedHero = HEROES[saved.heroId] ? saved.heroId : 'natalisko';
let selectedMode = ['story', 'roam', 'rush'].includes(saved.mode) ? saved.mode : 'story';
let selectedRoom = { type: 'public' };
let activeInviteUrl = '';
let rushSecondsLeft = 120;
let rushCollected = 0;
let rushFinished = false;
let player = null;
let missionStage = Math.max(0, Math.min(4, Number(saved.missionStage) || 0));
let collectedIds = new Set(Array.isArray(saved.collectedIds) ? saved.collectedIds : []);
let tokenCount = collectedIds.size;
let isPlaying = false;
let isPaused = false;
let toastTimer = 0;
let abilityTime = 0;
let abilityCooldown = 0;
let jumpVelocity = 0;
let verticalVelocity = 0;
let grounded = true;
let lastFrame = performance.now();
let quality = 'medium';
function applyQuality(nextQuality = quality) {
  quality = nextQuality;
  const dprLimit = quality === 'high'
    ? (isMobileDevice ? 1.1 : 1.45)
    : quality === 'low'
      ? (isMobileDevice ? 0.72 : 0.85)
      : (isMobileDevice ? 0.9 : 1.15);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprLimit));
  // Keep shadows off in Balanced and Performance modes; they are expensive on phones.
  renderer.shadowMap.enabled = false;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  if (world.moon) world.moon.castShadow = renderer.shadowMap.enabled;
  renderer.setSize(window.innerWidth, window.innerHeight);
}
applyQuality(quality);
let soundOn = true;
let ambientOn = true;
let musicOn = true;
let abilityRing = null;
let lastSentRotation = 0;

const multiplayer = new Multiplayer(scene, $('network-status'), () => ({
  position: { x: player?.position.x || 0, y: player?.position.y || 0, z: player?.position.z || 0 },
  rotation: player?.rotation.y || 0
}));

// Restore previously collected tokens without leaving invisible collision targets.
for (const token of world.tokens) {
  if (collectedIds.has(token.userData.id)) { token.visible = false; token.userData.collected = true; }
}

function persist() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      heroId: selectedHero,
      mode: selectedMode,
      missionStage,
      collectedIds: [...collectedIds]
    }));
  } catch { /* private browsing may disable storage */ }
}

function setMode(mode) {
  if (!['story', 'roam', 'rush'].includes(mode)) return;
  selectedMode = mode;
  document.querySelectorAll('.mode-option').forEach((el) => {
    const active = el.dataset.mode === selectedMode;
    el.classList.toggle('selected', active);
    el.setAttribute('aria-pressed', String(active));
  });
  const pauseSelector = $('pause-mode-select');
  if (pauseSelector) pauseSelector.value = selectedMode;
  persist();
}

document.querySelectorAll('.mode-option').forEach((button) => {
  button.addEventListener('click', () => setMode(button.dataset.mode));
});
setMode(selectedMode);

function setRoomSelection(type, inviteCode = '') {
  const safeType = ['public', 'create', 'join'].includes(type) ? type : 'public';
  selectedRoom = {
    type: safeType,
    inviteCode: safeType === 'join' ? String(inviteCode).toUpperCase() : ''
  };

  $('public-room-button').classList.toggle('selected', safeType === 'public');
  $('create-private-room-button').classList.toggle('selected', safeType === 'create');
  $('public-room-button').setAttribute('aria-pressed', String(safeType === 'public'));
  $('create-private-room-button').setAttribute('aria-pressed', String(safeType === 'create'));
  $('invite-code-input').value = safeType === 'join' ? selectedRoom.inviteCode : '';

  const messages = {
    public: 'Anyone can enter the public lobby.',
    create: 'A private invite code will be created when you enter. Share the link or code with friends.',
    join: `Ready to join private room ${selectedRoom.inviteCode}.`
  };
  $('room-selection-status').textContent = messages[safeType];
}

$('public-room-button').addEventListener('click', () => setRoomSelection('public'));
$('create-private-room-button').addEventListener('click', () => setRoomSelection('create'));
$('join-private-room-button').addEventListener('click', () => {
  const code = $('invite-code-input').value.replace(/\\s+/g, '').toUpperCase();
  if (!/^[A-F0-9]{10}$/.test(code)) {
    $('room-selection-status').textContent = 'Enter the 10-character invite code from your friend.';
    return;
  }
  setRoomSelection('join', code);
});

// An invite link opens the public game and pre-fills the private-room code.
const inviteFromUrl = new URLSearchParams(window.location.search).get('room');
if (inviteFromUrl) {
  const code = inviteFromUrl.replace(/\\s+/g, '').toUpperCase();
  if (/^[A-F0-9]{10}$/.test(code)) setRoomSelection('join', code);
  else setRoomSelection('public');
} else {
  setRoomSelection('public');
}

function updateActiveRoom(room) {
  if (!room || room.type !== 'private' || !/^[A-F0-9]{10}$/.test(room.inviteCode || '')) {
    $('active-room-panel').classList.add('hidden');
    activeInviteUrl = '';
    return;
  }
  const inviteCode = room.inviteCode;
  activeInviteUrl = `${window.location.origin}/?room=${inviteCode}`;
  $('active-room-code').textContent = inviteCode;
  $('active-room-panel').classList.remove('hidden');
}

$('copy-active-invite').addEventListener('click', async () => {
  if (!activeInviteUrl) return;
  try {
    await navigator.clipboard.writeText(activeInviteUrl);
    showToast('PRIVATE ROOM INVITE LINK COPIED');
  } catch {
    showToast(activeInviteUrl);
  }
});

function setHero(id) {
  selectedHero = id;
  document.querySelectorAll('.character-option').forEach((el) => el.classList.toggle('selected', el.dataset.character === id));
  $('selected-bio').textContent = HEROES[id].bio;
  persist();
}

document.querySelectorAll('.character-option').forEach((button) => button.addEventListener('click', () => setHero(button.dataset.character)));
setHero(selectedHero);

let lastHudSignature = '';
function updateHeroHud() {
  const spec = HEROES[selectedHero];
  const abilityState = abilityCooldown <= 0 ? `READY · ${spec.key}` : `COOLDOWN ${Math.ceil(abilityCooldown)}s`;
  const signature = `${selectedHero}|${abilityState}`;
  if (signature === lastHudSignature) return;
  lastHudSignature = signature;
  $('hero-name').textContent = spec.name;
  $('hero-role').textContent = spec.role;
  $('hero-mark').textContent = spec.mark;
  $('ability-name').textContent = spec.ability;
  $('ability-state').textContent = abilityState;
}

function formatTimer(seconds) {
  const total = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function setMissionUI() {
  let modeLabel = '';
  let title = '';
  let hint = '';
  let progress = 0;
  let pauseState = 'IN PROGRESS';

  if (selectedMode === 'story') {
    const steps = [
      ['Find Nostalgia at the Memory Archive', 'Follow the cyan beacon to the west side of the plaza.'],
      ['Meet Soha at the Volt Garage', 'The pink beacon marks the garage on the east side.'],
      ['Collect 5 Plug tokens', `You have ${tokenCount} of 5. Look for golden sparks around the city.`],
      ['Activate the Sky Relay', 'Return to the glowing crystal in the central plaza.'],
      ['Meet Natalisko at the Royal Palace', 'The Queen is waiting at the palace in the north.']
    ];
    const step = missionStage >= 4
      ? ['The Neon Realm is awake', 'Explore the city and collect the remaining Plug tokens.']
      : steps[missionStage];
    modeLabel = 'STORY QUEST · THE THREE SPARKS';
    title = step[0];
    hint = step[1];
    progress = missionStage === 2 ? Math.min(1, tokenCount / 5) : missionStage / 4;
    pauseState = missionStage === 4 ? 'COMPLETE' : 'IN PROGRESS';
  } else if (selectedMode === 'roam') {
    modeLabel = 'FREE ROAM · OPEN CITY';
    title = 'The Neon Realm is yours';
    hint = 'Explore the city, meet all three characters and collect glowing Plug tokens. No timer, no mission pressure.';
    progress = Math.min(1, tokenCount / world.tokens.length);
    pauseState = 'OPEN WORLD';
  } else {
    modeLabel = 'TOKEN RUSH · 2 MINUTES';
    title = `Collect as many Plug tokens as possible`;
    hint = `${rushCollected} of ${world.tokens.length} gathered. Keep moving before the timer reaches zero.`;
    progress = Math.min(1, rushCollected / world.tokens.length);
    pauseState = rushFinished ? 'ROUND COMPLETE' : 'TIMED CHALLENGE';
  }

  $('quest-mode-label').textContent = modeLabel;
  $('quest-title').textContent = title;
  $('quest-hint').textContent = hint;
  $('quest-progress-fill').style.width = `${Math.max(0, Math.min(1, progress)) * 100}%`;
  $('token-count').textContent = tokenCount;
  $('pause-token-count').textContent = tokenCount;
  $('pause-mission-state').textContent = pauseState;
  $('mode-timer').classList.toggle('hidden', selectedMode !== 'rush');
  $('mode-timer').textContent = formatTimer(rushSecondsLeft);
}

function spawnPlayer() {
  if (player) {
    scene.remove(player);
    disposeHero(player);
  }
  if (abilityRing) {
    scene.remove(abilityRing);
    abilityRing.geometry.dispose();
    abilityRing.material.dispose();
    abilityRing = null;
  }
  abilityTime = 0;
  abilityCooldown = 0;
  player = createHero(selectedHero);
  player.position.set(0, 0, 9.5);
  horizontalVelocity.set(0, 0, 0);
  verticalVelocity = 0;
  grounded = true;
  controls.cameraYaw = 0;
  controls.cameraPitch = 0.2;
  controls.resetInput();
  scene.add(player);
  camera.position.set(0, 3.8, 17);
  cameraFocus.set(0, 1.18, 9.5);
  camera.lookAt(cameraFocus);
  updateHeroHud();
}

function startGameRun() {
  multiplayer.disconnect();
  controls.resetInput();
  rushFinished = false;

  if (selectedMode === 'rush') {
    rushSecondsLeft = 120;
    rushCollected = 0;
    tokenCount = 0;
    world.tokens.forEach((token) => {
      token.userData.collected = false;
      token.visible = true;
    });
  } else {
    tokenCount = collectedIds.size;
    world.tokens.forEach((token) => {
      const alreadyCollected = collectedIds.has(token.userData.id);
      token.userData.collected = alreadyCollected;
      token.visible = !alreadyCollected;
    });
  }

  spawnPlayer();
  isPlaying = true;
  isPaused = false;
  $('start-screen').classList.add('hidden');
  $('loading-screen').classList.add('hidden');
  $('hud').classList.remove('hidden');
  $('pause-screen').classList.add('hidden');
  $('settings-screen').classList.add('hidden');
  $('mission-complete').classList.add('hidden');
  $('mode-complete').classList.add('hidden');
  setMissionUI();
  updateActiveRoom(null);
  multiplayer.connect(selectedHero, selectedRoom, {
    onRoomReady: (room) => {
      if (room.type === 'private' && room.inviteCode) {
        selectedRoom = { type: 'join', inviteCode: room.inviteCode };
        updateActiveRoom(room);
        $('room-selection-status').textContent = `Private room ${room.inviteCode} is ready. Share your invite link with friends.`;
        if (room.created) showToast(`PRIVATE ROOM CREATED · ${room.inviteCode}`);
      } else {
        updateActiveRoom(null);
      }
    },
    onRoomError: (message) => {
      showToast(message);
      isPaused = true;
      $('pause-screen').classList.remove('hidden');
    }
  });
  const modeWelcome = selectedMode === 'story'
    ? 'Your story starts now.'
    : selectedMode === 'roam'
      ? 'Explore without limits.'
      : 'Two minutes. Ten tokens. Go!';
  showToast(`Welcome, ${HEROES[selectedHero].name}. ${modeWelcome}`);
}

function enterGame() {
  if (selectedRoom.type === 'join' && !/^[A-F0-9]{10}$/.test(selectedRoom.inviteCode || '')) {
    $('room-selection-status').textContent = 'Enter a valid 10-character private invite code first.';
    return;
  }
  audio.start();
  audio.setMusicEnabled(musicOn);
  startGameRun();
}

$('start-button').addEventListener('click', enterGame);
$('pause-button').addEventListener('click', pauseGame);
$('apply-mode-button').addEventListener('click', () => {
  const nextMode = $('pause-mode-select').value;
  if (!['story', 'roam', 'rush'].includes(nextMode)) return;
  if (nextMode === selectedMode) {
    resumeGame();
    return;
  }
  setMode(nextMode);
  startGameRun();
});
$('mode-retry-button').addEventListener('click', startGameRun);
$('mode-title-button').addEventListener('click', () => $('restart-button').click());
$('resume-button').addEventListener('click', resumeGame);
$('settings-button').addEventListener('click', () => { $('pause-screen').classList.add('hidden'); $('settings-screen').classList.remove('hidden'); });
$('settings-back').addEventListener('click', () => { $('settings-screen').classList.add('hidden'); $('pause-screen').classList.remove('hidden'); });
$('restart-button').addEventListener('click', () => {
  isPlaying = false;
  isPaused = false;
  controls.resetInput();
  multiplayer.disconnect();
  if (player) {
    scene.remove(player);
    disposeHero(player);
    player = null;
  }
  horizontalVelocity.set(0, 0, 0);
  verticalVelocity = 0;
  abilityTime = 0;
  abilityCooldown = 0;
  if (abilityRing) {
    scene.remove(abilityRing);
    abilityRing.geometry.dispose();
    abilityRing.material.dispose();
    abilityRing = null;
  }
  $('hud').classList.add('hidden');
  $('pause-screen').classList.add('hidden');
  $('settings-screen').classList.add('hidden');
  $('mission-complete').classList.add('hidden');
  $('mode-complete').classList.add('hidden');
  $('mode-timer').classList.add('hidden');
  $('start-screen').classList.remove('hidden');
});
$('continue-button').addEventListener('click', () => { $('mission-complete').classList.add('hidden'); isPaused = false; });
window.addEventListener('plug-pause', () => { if (isPlaying && !isPaused) pauseGame(); else if (isPlaying && isPaused) resumeGame(); });

function pauseGame() {
  if (!isPlaying || isPaused) return;
  isPaused = true;
  controls.resetInput();
  $('pause-screen').classList.remove('hidden');
  $('pause-token-count').textContent = tokenCount;
  $('pause-mode-select').value = selectedMode;
}
function resumeGame() { isPaused = false; $('pause-screen').classList.add('hidden'); $('settings-screen').classList.add('hidden'); }

$('sound-toggle').addEventListener('change', (e) => { soundOn = e.target.checked; audio.setEnabled(soundOn); });
$('ambient-toggle').addEventListener('change', (e) => { ambientOn = e.target.checked; audio.setAmbient(ambientOn); });
$('music-toggle').addEventListener('change', (e) => { musicOn = e.target.checked; audio.setMusicEnabled(musicOn); });
$('quality-select').addEventListener('change', (e) => {
  quality = e.target.value;
  applyQuality(quality);
});
$('sensitivity-range').addEventListener('input', (e) => { controls.sensitivity = Number(e.target.value); });

function showToast(message) {
  const node = $('toast'); node.textContent = message; node.classList.remove('hidden'); toastTimer = 3.5;
}
function setInteraction(label) {
  $('interaction-label').textContent = label;
  $('interaction-prompt').classList.remove('hidden');
}
function hideInteraction() { $('interaction-prompt').classList.add('hidden'); }

function getTarget() {
  if (!player || selectedMode === 'rush') return null;
  const pos = player.position;
  if (selectedMode === 'roam') {
    const nearest = world.npcs
      .map((npc) => ({ npc, d: pos.distanceTo(npc.avatar.position) }))
      .sort((a, b) => a.d - b.d)[0];
    if (nearest && nearest.d < 3.8) {
      return { kind: 'free', npc: nearest.npc, label: `TALK TO ${nearest.npc.name.toUpperCase()}` };
    }
    return null;
  }
  if (missionStage === 0) {
    const npc = world.npcs.find((n) => n.id === 'nostalgia');
    if (pos.distanceTo(npc.avatar.position) < 4.1) return { kind: 'npc', npc, label: 'TALK TO NOSTALGIA' };
  } else if (missionStage === 1) {
    const npc = world.npcs.find((n) => n.id === 'soha');
    if (pos.distanceTo(npc.avatar.position) < 4.1) return { kind: 'npc', npc, label: 'TALK TO SOHA' };
  } else if (missionStage === 2) {
    if (pos.lengthSq() < 4.5 * 4.5 && tokenCount >= 5) return { kind: 'relay', label: 'ACTIVATE SKY RELAY' };
    const soha = world.npcs.find((n) => n.id === 'soha');
    if (pos.distanceTo(soha.avatar.position) < 4.1) return { kind: 'hint', npc: soha, label: `TOKENS ${tokenCount}/5` };
  } else if (missionStage === 3) {
    const npc = world.npcs.find((n) => n.id === 'natalisko');
    if (pos.distanceTo(npc.avatar.position) < 4.5) return { kind: 'npc', npc, label: 'MEET THE QUEEN' };
  } else {
    const nearest = world.npcs.map((npc) => ({ npc, d: pos.distanceTo(npc.avatar.position) })).sort((a, b) => a.d - b.d)[0];
    if (nearest && nearest.d < 3.8) return { kind: 'free', npc: nearest.npc, label: `TALK TO ${nearest.npc.name.toUpperCase()}` };
  }
  return null;
}

function interact(target) {
  if (!target) return;
  audio.interact();
  if (target.kind === 'hint') { showToast(`Soha: ${target.npc.line}`); return; }
  if (target.kind === 'relay') {
    missionStage = 3; persist(); setMissionUI();
    showToast('SKY RELAY ONLINE. A royal signal is coming from the palace.');
    audio.ability();
    const burst = new THREE.PointLight(0x7be9ff, 7, 45); burst.position.set(0, 5, 0); scene.add(burst);
    setTimeout(() => scene.remove(burst), 900);
    return;
  }
  if (target.kind === 'free') { showToast(`${target.npc.name}: ${target.npc.line}`); return; }
  if (missionStage === 0 && target.npc.id === 'nostalgia') {
    showToast(`Nostalgia: ${target.npc.line}`); missionStage = 1;
  } else if (missionStage === 1 && target.npc.id === 'soha') {
    showToast(`Soha: ${target.npc.line}`); missionStage = 2;
  } else if (missionStage === 3 && target.npc.id === 'natalisko') {
    showToast(`Natalisko: The realm shines because you stood together. Welcome home, Plug Community.`);
    missionStage = 4;
    setTimeout(() => { $('mission-complete').classList.remove('hidden'); isPaused = true; }, 950);
  }
  persist(); setMissionUI();
}

function collectToken(token) {
  if (token.userData.collected || (selectedMode === 'rush' && rushFinished)) return;
  token.userData.collected = true;
  token.visible = false;

  if (selectedMode === 'rush') {
    rushCollected += 1;
    tokenCount = rushCollected;
  } else {
    collectedIds.add(token.userData.id);
    tokenCount = collectedIds.size;
    persist();
  }

  audio.collect();
  setMissionUI();
  const total = selectedMode === 'rush' ? world.tokens.length : 10;
  showToast(`+1 PLUG TOKEN  ·  ${tokenCount}/${total}`);

  if (selectedMode === 'rush' && rushCollected >= world.tokens.length) {
    finishTokenRush(true);
  } else if (selectedMode === 'story' && missionStage === 2 && tokenCount >= 5) {
    showToast('Five tokens gathered. Return to the central Sky Relay.');
  }
}

function finishTokenRush(allTokensFound) {
  if (rushFinished) return;
  rushFinished = true;
  isPaused = true;
  controls.resetInput();
  const score = `${rushCollected} / ${world.tokens.length} Plug tokens`;
  $('mode-complete-title').textContent = allTokensFound ? 'PERFECT RUN' : "TIME'S UP";
  $('mode-complete-detail').textContent = allTokensFound
    ? `Every token collected. You cleared the city with ${formatTimer(rushSecondsLeft)} remaining.`
    : `You collected ${score}. Try again and beat your score.`;
  $('mode-complete').classList.remove('hidden');
  setMissionUI();
}

function useAbility() {
  if (abilityCooldown > 0) return;
  abilityTime = 1.35; abilityCooldown = 8;
  audio.ability();
  const ringMaterial = new THREE.MeshBasicMaterial({ color: HEROES[selectedHero].colors.glow, transparent: true, opacity: 0.9, side: THREE.DoubleSide });
  abilityRing = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.045, 7, 48), ringMaterial);
  abilityRing.rotation.x = Math.PI / 2; abilityRing.position.set(player.position.x, 0.12, player.position.z); scene.add(abilityRing);
  const names = { natalisko: 'ROYAL PULSE', nostalgia: 'ECHO DASH', soha: 'VOLT BREAK' };
  showToast(`${names[selectedHero]} ACTIVATED`);
  if (selectedHero === 'natalisko') {
    world.tokens.forEach((token) => { if (!token.userData.collected && token.position.distanceTo(player.position) < 7.5) collectToken(token); });
  }
  if (selectedHero === 'soha') { verticalVelocity = 11; grounded = false; }
}

function collisionMove(x, z) {
  // Soft building boundaries keep the player out of solid city blocks.
  const r = 0.56;
  for (const b of world.blockers) {
    if (x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r) return false;
  }
  return true;
}

const moveDirection = new THREE.Vector3();
const horizontalVelocity = new THREE.Vector3();
const desiredCamera = new THREE.Vector3();
const cameraFocus = new THREE.Vector3();
const desiredFocus = new THREE.Vector3();
let previousFrameTime = 0;
let elapsed = 0;
function tick(now = performance.now()) {
  requestAnimationFrame(tick);
  if (document.hidden) { previousFrameTime = now; return; }
  if (now - previousFrameTime < (1000 / 60) - 1) return;
  const delta = Math.min((now - previousFrameTime) / 1000, 0.04);
  previousFrameTime = now;
  elapsed += delta;

  if (isPlaying && !isPaused && selectedMode === 'rush' && !rushFinished) {
    rushSecondsLeft = Math.max(0, rushSecondsLeft - delta);
    $('mode-timer').textContent = formatTimer(rushSecondsLeft);
    if (rushSecondsLeft <= 0) finishTokenRush(false);
  }

  // The title and pause screens use a still world. Only animate scene objects during play.
  if (isPlaying && !isPaused) {
    world.central.rotation.y += delta * 0.18;
    world.central.position.y = 2 + Math.sin(elapsed * 1.25) * 0.16;
    world.centralRing.rotation.z += delta * 0.22;
    [world.relayBeacon, world.archiveBeacon, world.garageBeacon, ...world.npcs.map((n) => n.beacon)].forEach((b) => {
      b.userData.ring.rotation.z += delta * 0.55;
      b.children[2].rotation.y += delta * 0.65;
      b.children[2].position.y = 1.6 + Math.sin(elapsed * 2 + b.userData.phase) * 0.12;
    });
    world.tokens.forEach((token) => {
      if (token.userData.collected) return;
      token.userData.core.rotation.y += delta * 1.4;
      token.position.y = 0.8 + Math.sin(elapsed * 2.2 + token.userData.phase) * 0.12;
      token.rotation.y += delta * 0.35;
    });
    world.npcs.forEach((npc) => animateHero(npc.avatar, delta, false, false));
  }

  if (isPlaying && !isPaused && player) {
    const move = controls.movement();
    const sinYaw = Math.sin(controls.cameraYaw);
    const cosYaw = Math.cos(controls.cameraYaw);
    moveDirection.set(cosYaw * move.x + sinYaw * move.y, 0, -sinYaw * move.x + cosYaw * move.y);
    const directionLengthSq = moveDirection.lengthSq();
    if (directionLengthSq > 0.0001) moveDirection.multiplyScalar(1 / Math.sqrt(directionLengthSq));
    const speedBoost = selectedHero === 'nostalgia' && abilityTime > 0 ? 1.65 : selectedHero === 'soha' && abilityTime > 0 ? 1.32 : 1;
    const speed = 5.25 * speedBoost;
    const magnitude = move.magnitude ?? (move.moving ? 1 : 0);
    const response = 1 - Math.exp(-(move.moving ? 12.5 : 16.5) * delta);
    horizontalVelocity.x += (moveDirection.x * speed * magnitude - horizontalVelocity.x) * response;
    horizontalVelocity.z += (moveDirection.z * speed * magnitude - horizontalVelocity.z) * response;
    if (move.moving && moveDirection.lengthSq() > 0.001) {
      const facing = Math.atan2(-moveDirection.x, -moveDirection.z);
      const difference = Math.atan2(Math.sin(facing - player.rotation.y), Math.cos(facing - player.rotation.y));
      player.rotation.y += difference * (1 - Math.exp(-10.5 * delta));
    }
    const nextX = player.position.x + horizontalVelocity.x * delta;
    if (collisionMove(nextX, player.position.z)) player.position.x = nextX;
    else horizontalVelocity.x = 0;
    const nextZ = player.position.z + horizontalVelocity.z * delta;
    if (collisionMove(player.position.x, nextZ)) player.position.z = nextZ;
    else horizontalVelocity.z = 0;
    if (controls.consume('jump') && grounded) { verticalVelocity = 8.5; grounded = false; audio.jump(); }
    if (controls.consume('ability')) useAbility();
    const target = getTarget();
    if (target) setInteraction(target.label); else hideInteraction();
    if (controls.consume('interact')) interact(target);

    if (!grounded) {
      verticalVelocity -= 20 * delta;
      player.position.y += verticalVelocity * delta;
      if (player.position.y <= 0) { player.position.y = 0; verticalVelocity = 0; grounded = true; }
    }
    player.position.x = THREE.MathUtils.clamp(player.position.x, -86, 86);
    player.position.z = THREE.MathUtils.clamp(player.position.z, -86, 86);
    animateHero(player, delta, Math.hypot(horizontalVelocity.x, horizontalVelocity.z), abilityTime > 0);

    world.tokens.forEach((token) => {
      if (!token.userData.collected && Math.hypot(token.position.x - player.position.x, token.position.z - player.position.z) < 1.18 && Math.abs(token.position.y - player.position.y) < 1.8) collectToken(token);
    });
    if (abilityTime > 0) abilityTime = Math.max(0, abilityTime - delta);
    if (abilityCooldown > 0) abilityCooldown = Math.max(0, abilityCooldown - delta);
    if (abilityRing) {
      const progress = 1 - abilityTime / 1.35;
      abilityRing.position.set(player.position.x, 0.13, player.position.z);
      abilityRing.scale.setScalar(1 + progress * 5.5);
      abilityRing.material.opacity = Math.max(0, 0.9 * (1 - progress));
      if (abilityTime <= 0) { scene.remove(abilityRing); abilityRing.geometry.dispose(); abilityRing.material.dispose(); abilityRing = null; }
    }
    if (toastTimer > 0) { toastTimer -= delta; if (toastTimer <= 0) $('toast').classList.add('hidden'); }
    updateHeroHud();
    multiplayer.update(delta, selectedHero);
  }

  if (player && !isPaused) {
    const distance = controls.cameraDistance;
    const pitch = controls.cameraPitch;
    const horizontal = Math.cos(pitch) * distance;
    desiredCamera.set(
      player.position.x + Math.sin(controls.cameraYaw) * horizontal,
      player.position.y + 2.1 + Math.sin(pitch) * distance,
      player.position.z + Math.cos(controls.cameraYaw) * horizontal
    );
    camera.position.lerp(desiredCamera, 1 - Math.exp(-7.5 * delta));
    desiredFocus.set(player.position.x, player.position.y + 1.18, player.position.z);
    cameraFocus.lerp(desiredFocus, 1 - Math.exp(-11.5 * delta));
    camera.lookAt(cameraFocus);
  }
  if (!isPaused) renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// A brief boot screen makes initialisation visible instead of presenting a frozen canvas.
let boot = 0;
const bootTimer = setInterval(() => {
  boot = Math.min(100, boot + 25); $('loading-bar').style.width = `${boot}%`;
  $('loading-status').textContent = ['Waking the city…', 'Forging the heroes…', 'Lighting the plaza…', 'Realm ready.'][Math.min(3, boot / 25 - 1)];
  if (boot >= 100) {
    clearInterval(bootTimer);
    $('loading-screen').classList.add('hidden');
    $('start-screen').classList.remove('hidden');
  }
}, 90);

setMissionUI();
updateHeroHud();
tick();
