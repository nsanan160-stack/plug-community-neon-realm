import * as THREE from 'three';

const mat = (color, roughness = 0.65, metalness = 0.08, emissive = 0x000000, intensity = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity: intensity });

const sphere = new THREE.SphereGeometry(1, 16, 12);
const cylinder = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
const capsule = (radius, length) => new THREE.CapsuleGeometry(radius, length, 4, 8);

export const HEROES = {
  natalisko: {
    name: 'NATALISKO', role: 'THE QUEEN', mark: '♛', ability: 'ROYAL PULSE', key: 'Q',
    bio: 'A sovereign of luminous will. Her presence turns darkness into a kingdom.',
    colors: { main: 0x6e3fc4, trim: 0xf1c77b, hair: 0x211a3b, skin: 0xf0c6b9, glow: 0xd69cff, cloth: 0x25143c }
  },
  nostalgia: {
    name: 'NOSTALGIA', role: 'THE MEMORY KEEPER', mark: '✧', ability: 'ECHO DASH', key: 'Q',
    bio: 'A keeper of forgotten summers. Every step leaves a soft trail of yesterday.',
    colors: { main: 0x328caa, trim: 0xb9f1e9, hair: 0x9a795f, skin: 0xf4cfb8, glow: 0x6fe6ed, cloth: 0x17384e }
  },
  soha: {
    name: 'SOHA', role: 'THE VOLT RUNNER', mark: '⚡', ability: 'VOLT BREAK', key: 'Q',
    bio: 'A fearless spark in motion. He turns momentum into electric force.',
    colors: { main: 0xd85b87, trim: 0x77e8ff, hair: 0x20253e, skin: 0xdba98f, glow: 0xff76b7, cloth: 0x25233d }
  }
};

function mesh(geometry, material, parent, position, scale) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(...position);
  if (scale) m.scale.set(...scale);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function makeEye(parent, x, z, skinTone = 0x17182b) {
  const eyeMat = mat(skinTone, 0.25, 0.0);
  mesh(sphere, eyeMat, parent, [x, 1.64, z], [0.055, 0.09, 0.035]);
  mesh(sphere, mat(0xffffff, 0.2), parent, [x - 0.012, 1.67, z + 0.029], [0.018, 0.025, 0.012]);
}

export function createHero(id, isRemote = false) {
  const spec = HEROES[id] || HEROES.natalisko;
  const c = spec.colors;
  const root = new THREE.Group();
  root.userData.heroId = id;
  root.userData.isRemote = isRemote;
  const body = new THREE.Group();
  root.add(body);

  const skin = mat(c.skin, 0.83);
  const main = mat(c.main, 0.56, 0.12);
  const dark = mat(c.cloth, 0.72, 0.08);
  const trim = mat(c.trim, 0.32, 0.55, c.trim, 0.12);
  const hair = mat(c.hair, 0.42, 0.12);
  const glow = mat(c.glow, 0.28, 0.28, c.glow, 1.6);
  const sole = mat(0x17182a, 0.55);

  // Boots and articulated legs.
  const leftLeg = new THREE.Group(); leftLeg.position.set(-0.16, 0.66, 0); body.add(leftLeg);
  const rightLeg = new THREE.Group(); rightLeg.position.set(0.16, 0.66, 0); body.add(rightLeg);
  for (const leg of [leftLeg, rightLeg]) {
    mesh(capsule(0.095, 0.42), dark, leg, [0, -0.22, 0], [1, 1, 1]);
    mesh(sphere, main, leg, [0, -0.48, 0.045], [0.12, 0.09, 0.18]);
    mesh(sphere, sole, leg, [0, -0.535, 0.07], [0.12, 0.035, 0.16]);
  }

  // Body, collar, and signature outfit.
  mesh(capsule(0.2, 0.42), main, body, [0, 1.12, 0], [1.0, 1.08, 0.8]);
  mesh(sphere, trim, body, [0, 1.32, 0.015], [0.205, 0.075, 0.17]);
  mesh(capsule(0.065, 0.16), skin, body, [0, 1.47, 0], [1, 1, 1]);

  // Arms animate independently.
  const leftArm = new THREE.Group(); leftArm.position.set(-0.24, 1.28, 0); body.add(leftArm);
  const rightArm = new THREE.Group(); rightArm.position.set(0.24, 1.28, 0); body.add(rightArm);
  for (const arm of [leftArm, rightArm]) {
    mesh(capsule(0.075, 0.34), main, arm, [0, -0.19, 0], [1, 1, 1]);
    mesh(sphere, skin, arm, [0, -0.42, 0.015], [0.075, 0.075, 0.075]);
    mesh(cylinder, trim, arm, [0, -0.34, 0], [0.082, 0.06, 0.082]);
  }

  // Head, face, and eyes.
  const head = new THREE.Group(); head.position.set(0, 1.62, 0.015); body.add(head);
  mesh(sphere, skin, head, [0, 0, 0], [0.27, 0.31, 0.24]);
  mesh(sphere, hair, head, [0, 0.19, -0.015], [0.285, 0.19, 0.25]);
  mesh(sphere, hair, head, [-0.22, 0.025, 0.025], [0.085, 0.22, 0.12]);
  mesh(sphere, hair, head, [0.22, 0.035, 0.025], [0.085, 0.21, 0.12]);
  const eyeMaterial = mat(id === 'nostalgia' ? 0x235a6c : id === 'soha' ? 0x29304c : 0x473054, 0.25);
  mesh(sphere, eyeMaterial, head, [-0.105, -0.025, -0.215], [0.045, 0.072, 0.035]);
  mesh(sphere, eyeMaterial, head, [0.105, -0.025, -0.215], [0.045, 0.072, 0.035]);
  mesh(sphere, mat(0xffffff, 0.18), head, [-0.118, 0.005, -0.24], [0.016, 0.023, 0.012]);
  mesh(sphere, mat(0xffffff, 0.18), head, [0.092, 0.005, -0.24], [0.016, 0.023, 0.012]);

  if (id === 'natalisko') {
    // Crown, long side locks, cape, and gem.
    for (let i = 0; i < 5; i++) {
      const spike = mesh(new THREE.ConeGeometry(0.045, 0.19 + (i % 2) * 0.035, 5), trim, head,
        [-0.14 + i * 0.07, 0.36 + (i % 2) * 0.015, 0.005]);
      spike.rotation.z = (i - 2) * -0.12;
    }
    mesh(new THREE.ConeGeometry(0.09, 0.12, 5), glow, head, [0, 0.29, -0.245]);
    for (const side of [-1, 1]) mesh(capsule(0.035, 0.48), hair, head, [side * 0.22, -0.24, -0.045], [1, 1, 1]);
    mesh(new THREE.ConeGeometry(0.34, 0.54, 5, 1, true), dark, body, [0, 0.85, -0.18]);
    mesh(sphere, glow, body, [0, 1.06, -0.19], [0.045, 0.055, 0.035]);
    mesh(new THREE.TorusGeometry(0.12, 0.018, 6, 18), trim, body, [0, 1.33, 0.025]);
  } else if (id === 'nostalgia') {
    // Soft twin ribbons, scarf, and small memory charms.
    for (const side of [-1, 1]) {
      const ribbon = mesh(new THREE.BoxGeometry(0.055, 0.3, 0.025), trim, head, [side * 0.25, -0.2, -0.015]);
      ribbon.rotation.z = side * -0.25;
    }
    const scarf = mesh(new THREE.TorusGeometry(0.17, 0.045, 7, 16), trim, body, [0, 1.4, 0]);
    scarf.rotation.x = Math.PI / 2.5;
    mesh(new THREE.OctahedronGeometry(0.09), glow, body, [0.22, 0.98, 0.12]);
    mesh(sphere, hair, head, [0, 0.19, -0.12], [0.3, 0.21, 0.22]);
  } else {
    // Asymmetric fringe, tech shoulder guard, and electric crest.
    const fringe = mesh(new THREE.ConeGeometry(0.13, 0.28, 5), hair, head, [-0.13, 0.06, 0.2]);
    fringe.rotation.z = 0.42;
    mesh(new THREE.BoxGeometry(0.22, 0.14, 0.25), trim, body, [0.25, 1.25, 0], [1, 1, 1]);
    mesh(new THREE.TorusGeometry(0.095, 0.022, 6, 14), glow, body, [0, 1.18, 0.2]);
    mesh(new THREE.ConeGeometry(0.06, 0.2, 4), trim, head, [0.03, 0.36, 0], [1, 1, 1]);
  }

  // A subtle personal aura ring.
  const aura = mesh(new THREE.TorusGeometry(0.39, 0.012, 5, 48), glow, root, [0, 0.055, 0]);
  aura.rotation.x = Math.PI / 2;
  aura.material = glow.clone(); aura.material.transparent = true; aura.material.opacity = 0.5;

  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24), new THREE.MeshBasicMaterial({ color: 0x050510, transparent: true, opacity: 0.32 }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.012; root.add(shadow);

  root.userData.parts = { body, leftLeg, rightLeg, leftArm, rightArm, head, aura };
  root.userData.animation = {
    time: Math.random() * 5,
    gaitPhase: Math.random() * Math.PI * 2,
    moveBlend: 0
  };
  root.userData.baseScale = isRemote ? 0.91 : 1;
  root.scale.setScalar(root.userData.baseScale);
  return root;
}

export function animateHero(hero, delta, movementSpeed = 0, abilityActive = false) {
  const p = hero.userData.parts;
  const a = hero.userData.animation;
  if (!p || !a) return;

  a.time += delta;
  // Accept the old boolean signature too, while driving the new gait from actual travel speed.
  const speed = typeof movementSpeed === 'boolean' ? (movementSpeed ? 5.25 : 0) : movementSpeed;
  const targetBlend = THREE.MathUtils.clamp(speed / 5.25, 0, 1);
  a.moveBlend = THREE.MathUtils.damp(a.moveBlend || 0, targetBlend, targetBlend > (a.moveBlend || 0) ? 14 : 18, delta);

  if (a.moveBlend > 0.015) {
    a.gaitPhase += delta * (5.2 + Math.min(speed, 7) * 1.45);
  }

  const blend = a.moveBlend;
  const gait = Math.sin(a.gaitPhase);
  const idle = Math.sin(a.time * 1.65);
  const bounce = Math.abs(Math.sin(a.gaitPhase * 2));
  p.body.position.y = idle * 0.012 * (1 - blend) + bounce * 0.038 * blend;
  p.body.rotation.z = THREE.MathUtils.damp(p.body.rotation.z, -0.045 * blend, 9, delta);
  p.leftLeg.rotation.x = gait * 0.58 * blend + Math.sin(a.time * 1.4) * 0.018 * (1 - blend);
  p.rightLeg.rotation.x = -gait * 0.58 * blend + Math.sin(a.time * 1.4 + 1) * 0.018 * (1 - blend);
  p.leftArm.rotation.x = -gait * 0.42 * blend + Math.sin(a.time * 1.25) * 0.025 * (1 - blend);
  p.rightArm.rotation.x = gait * 0.42 * blend + Math.sin(a.time * 1.25 + 1) * 0.025 * (1 - blend);
  p.head.rotation.y = Math.sin(a.time * 0.72) * 0.045;
  p.aura.rotation.z += delta * (abilityActive ? 3.8 : 0.32);
  p.aura.material.opacity = abilityActive ? 0.88 : 0.38 + Math.sin(a.time * 1.8) * 0.08;

  const baseScale = hero.userData.baseScale || 1;
  const pulse = abilityActive ? 1 + Math.sin(a.time * 18) * 0.018 : 1;
  hero.scale.setScalar(baseScale * pulse);
}


const sharedHeroGeometry = new Set([sphere, cylinder]);

export function disposeHero(hero) {
  if (!hero) return;
  hero.traverse((object) => {
    if (!object.isMesh) return;
    if (object.geometry && !sharedHeroGeometry.has(object.geometry)) object.geometry.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    materials.forEach((material) => material?.dispose?.());
  });
}

export function makeToken() {
  const group = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: 0xf7d47b, emissive: 0xe8a83b, emissiveIntensity: 1.6, metalness: 0.72, roughness: 0.22 });
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), gold);
  group.add(core);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.025, 7, 24), new THREE.MeshBasicMaterial({ color: 0xffd978 }));
  ring.rotation.x = Math.PI / 2; group.add(ring);
  group.userData.core = core;
  group.userData.phase = Math.random() * 6;
  return group;
}
