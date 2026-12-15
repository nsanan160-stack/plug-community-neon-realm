import * as THREE from 'three';
import { createHero, makeToken } from './characters.js';

const basic = (color, emissive = 0x000000, intensity = 0, metalness = 0.2, roughness = 0.65) =>
  new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: intensity, metalness, roughness });

const windowGeometry = new THREE.BoxGeometry(0.12, 0.55, 0.035);
const windowColors = [0x6d62ff, 0x40d9ff, 0xe65bca];
const windowMaterials = windowColors.map((color) => new THREE.MeshBasicMaterial({ color }));
const buildingPalette = [0x15182e, 0x20213c, 0x161c34, 0x24203c];
const wallGeometry = new THREE.BoxGeometry(1, 1, 1);
const antennaGeometry = new THREE.CylinderGeometry(0.045, 0.08, 1.7, 6);
const wallMaterials = buildingPalette.map((color) => basic(color, 0x090d22, 0.28, 0.48, 0.32));
const frameMaterial = basic(0x101429, 0x20244c, 0.35, 0.65, 0.28);
const neonMaterials = windowColors.map((color) => new THREE.MeshBasicMaterial({ color }));
const instanceDummy = new THREE.Object3D();

function queueTransform(instances, x, y, z, sx, sy, sz) {
  instanceDummy.position.set(x, y, z);
  instanceDummy.scale.set(sx, sy, sz);
  instanceDummy.rotation.set(0, 0, 0);
  instanceDummy.updateMatrix();
  instances.push(instanceDummy.matrix.clone());
}

function queueWindow(instances, colorIndex, x, y, z) {
  queueTransform(instances[colorIndex], x, y, z, 1, 1, 1);
}

function addInstanceBatch(scene, geometry, material, matrices) {
  if (!matrices.length) return;
  const batch = new THREE.InstancedMesh(geometry, material, matrices.length);
  matrices.forEach((matrix, index) => batch.setMatrixAt(index, matrix));
  batch.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  batch.castShadow = false;
  batch.receiveShadow = true;
  scene.add(batch);
}

function addMesh(scene, geo, material, position, scale, cast = true) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(...position);
  if (scale) m.scale.set(...scale);
  m.castShadow = cast; m.receiveShadow = true;
  scene.add(m);
  return m;
}

function addLamp(scene, position, color, intensity = 1.3, distance = 8) {
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshBasicMaterial({ color }));
  orb.position.set(...position); scene.add(orb);
  return orb;
}

function makeBuilding(scene, x, z, w, d, h, seed = 0, detailed = true, windowInstances, buildingInstances) {
  const neonIndex = seed % 3;
  const neon = windowColors[neonIndex];
  queueTransform(buildingInstances.walls[seed % buildingPalette.length], x, h / 2, z, w, h, d);
  queueTransform(buildingInstances.frames, x, h, z, w + 0.35, 0.18, d + 0.35);
  queueTransform(buildingInstances.baseStrips[neonIndex], x, 0.18, z, w + 0.18, 0.18, d + 0.18);
  // Narrow luminous window strips create an anime-city skyline without heavy textures.
  const rows = Math.max(2, Math.floor(h / (detailed ? 2.3 : 4.6)));
  const cols = Math.max(2, Math.floor(w / (detailed ? 1.5 : 4.2)));
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if ((row * 7 + col * 3 + seed) % 5 === 0) continue;
      const wx = x - w / 2 + (col + 0.5) * w / cols;
      const wy = 0.9 + row * (h - 1.5) / rows;
      queueWindow(windowInstances, neonIndex, wx, wy, z + d / 2 + 0.025);
      if (detailed && col % 3 === 0) queueWindow(windowInstances, neonIndex, wx, wy, z - d / 2 - 0.025);
    }
  }
  if (seed % 2 === 0) {
    queueTransform(buildingInstances.stripes[neonIndex], x + w / 2 + 0.07, h * 0.55, z, 0.08, h * 0.75, 0.08);
  }
  // Rooftop antenna.
  queueTransform(buildingInstances.antennas, x, h + 0.9, z, 1, 1, 1);
  if (detailed) addLamp(scene, [x, h + 1.8, z], neon, 0.55, 9);
  return { minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 };
}

function makeBeacon(scene, position, color, label) {
  const group = new THREE.Group();
  group.position.set(...position);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.035, 8, 36), new THREE.MeshBasicMaterial({ color }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.08; group.add(ring);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.14, 2.3, 9, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, side: THREE.DoubleSide }));
  beam.position.y = 1.25; group.add(beam);
  const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), new THREE.MeshBasicMaterial({ color })); orb.position.y = 1.6; group.add(orb);
  group.userData.label = label; group.userData.ring = ring; group.userData.phase = Math.random() * 6;
  scene.add(group);
  return group;
}

function makeTree(scene, x, z, hue = 0x3f9dba) {
  const trunk = basic(0x25213a, 0, 0, 0, 0.9);
  addMesh(scene, new THREE.CylinderGeometry(0.12, 0.17, 1.4, 7), trunk, [x, 0.7, z]);
  const leaf = basic(hue, hue, 0.35, 0.08, 0.85);
  const crown = addMesh(scene, new THREE.IcosahedronGeometry(0.72, 1), leaf, [x, 1.8, z], [0.8, 1.1, 0.8]);
  crown.castShadow = false;
}

export function buildWorld(scene) {
  scene.background = new THREE.Color(0x08091d);
  scene.fog = new THREE.FogExp2(0x10102d, 0.0088);
  scene.add(new THREE.HemisphereLight(0x8795ff, 0x100d25, 1.15));
  const moon = new THREE.DirectionalLight(0xc7c8ff, 2.0);
  moon.position.set(-28, 48, 24); moon.castShadow = true;
  moon.shadow.mapSize.set(1024, 1024); moon.shadow.camera.left = -65; moon.shadow.camera.right = 65; moon.shadow.camera.top = 65; moon.shadow.camera.bottom = -65;
  scene.add(moon);

  const groundMat = basic(0x111326, 0x090d20, 0.22, 0.36, 0.82);
  addMesh(scene, new THREE.PlaneGeometry(250, 250), groundMat, [0, -0.08, 0]).rotation.x = -Math.PI / 2;
  const grid = new THREE.GridHelper(220, 88, 0x45409b, 0x252b59); grid.position.y = -0.045;
  grid.material.transparent = true; grid.material.opacity = 0.22; scene.add(grid);

  // Roads and the central Plug plaza.
  const roadMat = basic(0x11152d, 0x191d4b, 0.3, 0.6, 0.36);
  addMesh(scene, new THREE.BoxGeometry(10, 0.1, 190), roadMat, [0, -0.01, 0]);
  addMesh(scene, new THREE.BoxGeometry(190, 0.1, 10), roadMat, [0, -0.005, 0]);
  for (let k = -8; k <= 8; k++) {
    const dashMat = new THREE.MeshBasicMaterial({ color: 0x3f5eaa });
    addMesh(scene, new THREE.BoxGeometry(0.12, 0.018, 2.2), dashMat, [0, 0.06, k * 10], null, false);
    addMesh(scene, new THREE.BoxGeometry(2.2, 0.018, 0.12), dashMat, [k * 10, 0.06, 0], null, false);
  }

  const plaza = new THREE.Group(); plaza.position.set(0, 0.02, 0); scene.add(plaza);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(12, 72), basic(0x202044, 0x181a46, 0.45, 0.52, 0.4));
  disc.rotation.x = -Math.PI / 2; disc.position.y = 0.02; plaza.add(disc);
  for (let r = 4.2; r <= 11.3; r += 2.35) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.035, 6, 100), new THREE.MeshBasicMaterial({ color: r < 7 ? 0x55d8ed : 0x9b63ff }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.08; plaza.add(ring);
  }
  const central = new THREE.Mesh(new THREE.OctahedronGeometry(1.55, 1), new THREE.MeshStandardMaterial({ color: 0x7555ca, emissive: 0x6a3dff, emissiveIntensity: 1.65, metalness: 0.65, roughness: 0.2 }));
  central.position.y = 2.0; plaza.add(central);
  const centralRing = new THREE.Mesh(new THREE.TorusGeometry(2.5, 0.07, 8, 64), new THREE.MeshBasicMaterial({ color: 0x5bdff2 }));
  centralRing.rotation.x = Math.PI / 2; centralRing.position.y = 0.25; plaza.add(centralRing);
  const heartLight = new THREE.PointLight(0x8d6dff, 4.2, 24); heartLight.position.y = 3; plaza.add(heartLight);
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    const p = [Math.cos(angle) * 9.4, 0.65, Math.sin(angle) * 9.4];
    addMesh(scene, new THREE.CylinderGeometry(0.12, 0.16, 1.25, 7), basic(0x25254c), p);
    addLamp(scene, [p[0], 1.35, p[2]], i % 2 ? 0xe46bd6 : 0x5de4ff, 1.05, 8);
  }

  // Palace in the northern quarter.
  const palaceX = 0, palaceZ = -36;
  addMesh(scene, new THREE.BoxGeometry(25, 0.5, 18), basic(0x292143, 0x20103f, 0.4), [palaceX, 0.2, palaceZ]);
  addMesh(scene, new THREE.BoxGeometry(19, 8, 11), basic(0x30264e, 0x26134d, 0.55, 0.44, 0.33), [0, 4.2, palaceZ]);
  addMesh(scene, new THREE.BoxGeometry(21, 0.45, 12.8), basic(0xd39aef, 0x994fff, 1.4, 0.38), [0, 8.2, palaceZ]);
  for (const x of [-8, -4, 0, 4, 8]) {
    addMesh(scene, new THREE.CylinderGeometry(0.28, 0.38, 7.5, 12), basic(0xbfa8e2, 0x6f4f9f, 0.35), [x, 4.0, palaceZ + 5.7]);
    addLamp(scene, [x, 7.9, palaceZ + 5.7], 0xc58cff, 0.6, 5);
  }
  for (const x of [-6, 0, 6]) {
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.4, 5, 4), basic(0x573e88, 0x6a37b4, 0.65, 0.45, 0.3));
    roof.position.set(x, 10.5, palaceZ); roof.rotation.y = Math.PI / 4; scene.add(roof);
    addLamp(scene, [x, 13.2, palaceZ], 0xffd98e, 1.1, 7);
  }
  const throne = new THREE.Mesh(new THREE.BoxGeometry(2.5, 3.2, 1.4), basic(0x7a55b1, 0x6c2dca, 0.8, 0.65));
  throne.position.set(0, 1.8, palaceZ - 2.7); scene.add(throne);
  addMesh(scene, new THREE.BoxGeometry(3.6, 0.28, 2.2), basic(0xeac5a0, 0xb36ee4, 0.45), [0, 0.28, palaceZ - 3.1]);

  // City skyline around the walkable center.
  const blockers = [];
  const specs = [
    [-28, -15, 12, 10, 24], [-29, 10, 13, 12, 34], [-25, 34, 11, 10, 23],
    [28, -15, 13, 12, 32], [30, 12, 12, 10, 25], [26, 35, 14, 12, 37],
    [-49, -5, 14, 13, 42], [-48, 25, 13, 12, 30], [48, -12, 16, 12, 40], [49, 22, 14, 12, 33],
    [-13, 42, 12, 10, 25], [12, 43, 14, 12, 29], [-37, -42, 15, 13, 31], [38, -43, 16, 13, 38]
  ];
  const windowInstances = [[], [], []];
  const buildingInstances = {
    walls: [[], [], [], []],
    frames: [],
    baseStrips: [[], [], []],
    stripes: [[], [], []],
    antennas: []
  };
  specs.forEach((b, i) => blockers.push(makeBuilding(scene, ...b, i, true, windowInstances, buildingInstances)));
  // Smaller distant silhouettes extend the skyline.
  for (let i = 0; i < 28; i++) {
    const angle = i / 28 * Math.PI * 2;
    const radius = 72 + (i % 4) * 6;
    const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius;
    makeBuilding(scene, x, z, 9 + (i % 3) * 2, 10 + (i % 2) * 2, 18 + (i % 7) * 5, i + 3, false, windowInstances, buildingInstances);
  }

  // City blocks and facade details are static; batch repeated geometry into a few draw calls.
  buildingInstances.walls.forEach((matrices, index) => addInstanceBatch(scene, wallGeometry, wallMaterials[index], matrices));
  addInstanceBatch(scene, wallGeometry, frameMaterial, buildingInstances.frames);
  buildingInstances.baseStrips.forEach((matrices, index) => addInstanceBatch(scene, wallGeometry, neonMaterials[index], matrices));
  buildingInstances.stripes.forEach((matrices, index) => addInstanceBatch(scene, wallGeometry, neonMaterials[index], matrices));
  addInstanceBatch(scene, antennaGeometry, frameMaterial, buildingInstances.antennas);

  // Draw all city windows in three instanced batches instead of hundreds of individual meshes.
  windowInstances.forEach((matrices, index) => addInstanceBatch(scene, windowGeometry, windowMaterials[index], matrices));

  // Luminous garden trees.
  for (const [x, z] of [[-15, -22], [-19, 1], [17, -22], [19, 1], [-16, 25], [17, 27], [-6, -25], [7, -25], [-13, 16], [13, 18]]) {
    makeTree(scene, x, z, x < 0 ? 0x397fae : 0x7252b9);
  }

  // Floating star field.
  const starCount = 650;
  const starPositions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    starPositions[i * 3] = (Math.random() - 0.5) * 220;
    starPositions[i * 3 + 1] = 25 + Math.random() * 65;
    starPositions[i * 3 + 2] = (Math.random() - 0.5) * 220;
  }
  const starGeo = new THREE.BufferGeometry(); starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xb9c9ff, size: 0.28, transparent: true, opacity: 0.8 })));

  // NPCs are real in-world characters; the currently selected hero is the player.
  const npcs = [
    { id: 'nostalgia', name: 'Nostalgia', position: [-11, 0, -12], role: 'Memory Archive', line: 'The city used to glow like this in our oldest memories. Find five Plug tokens, then wake the relay.' },
    { id: 'soha', name: 'Soha', position: [15, 0, 8], role: 'Volt Garage', line: 'I tuned the relay, but it needs a full charge. Bring those tokens to the plaza and I will handle the spark.' },
    { id: 'natalisko', name: 'Natalisko', position: [0, 0, -29], role: 'Royal Palace', line: 'The realm is yours to protect. Unite the three sparks, and let this city shine again.' }
  ];
  npcs.forEach((npc, i) => {
    const avatar = createHero(npc.id, true); avatar.position.set(...npc.position); avatar.scale.setScalar(0.91); scene.add(avatar); npc.avatar = avatar;
    npc.beacon = makeBeacon(scene, [npc.position[0], 0.05, npc.position[2]], [0x67ddec, 0xff75b8, 0xd29aff][i], npc.name.toUpperCase());
  });

  const tokenSpots = [[-7, 0, -5], [8, 0, -8], [-14, 0, 8], [13, 0, 16], [-3, 0, 22], [20, 0, -8], [-21, 0, -17], [4, 0, -24], [25, 0, 7], [-8, 0, 30]];
  const tokens = tokenSpots.map((position, i) => {
    const token = makeToken(); token.position.set(...position); token.userData.id = i; scene.add(token); return token;
  });

  const relayBeacon = makeBeacon(scene, [0, 0.08, 0], 0x75e8fb, 'SKY RELAY');
  const archiveBeacon = makeBeacon(scene, [-14, 0.05, -13], 0x69d9eb, 'MEMORY ARCHIVE');
  const garageBeacon = makeBeacon(scene, [17, 0.05, 9], 0xff7dbb, 'VOLT GARAGE');

  const props = [
    { name: 'Memory Archive', position: new THREE.Vector3(-11, 0, -12), radius: 3.2, type: 'nostalgia' },
    { name: 'Volt Garage', position: new THREE.Vector3(15, 0, 8), radius: 3.2, type: 'soha' },
    { name: 'Sky Relay', position: new THREE.Vector3(0, 0, 0), radius: 3.5, type: 'relay' },
    { name: 'Royal Palace', position: new THREE.Vector3(0, 0, -29), radius: 4.0, type: 'queen' }
  ];

  return { blockers, npcs, tokens, props, relayBeacon, archiveBeacon, garageBeacon, central, centralRing, plaza, moon };
}
