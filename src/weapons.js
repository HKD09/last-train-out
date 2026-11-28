// The four weapons: first-person models with articulated hands, firing, staged reloads, rockets.
import * as THREE from 'three';
import { Builder } from './builder.js';
import { flat, std } from './materials.js';
import * as T from './textures.js';
import * as SG from './signs.js';
import { clamp, damp } from './util.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skClone } from 'three/addons/utils/SkeletonUtils.js';

// Blender-made models: the rigged arm and the four guns. Any that are missing fall back to simple built-in shapes.
const ASSET_FILES = { arm: 'assets/hands/arm_R.glb', pistol: 'assets/weapons/pistol.glb', shotgun: 'assets/weapons/shotgun.glb', rifle: 'assets/weapons/rifle.glb', rpg: 'assets/weapons/rpg.glb' };
export async function loadWeaponAssets(skip = []) {
  const loader = new GLTFLoader(), out = {};
  await Promise.all(Object.entries(ASSET_FILES).map(async ([k, url]) => { if (skip.includes(k)) return; try { const head = await fetch(url, { method: 'HEAD' }); if (!head.ok) return; out[k] = await loader.loadAsync(url); } catch (e) { /* use the fallback */ } }));
  return out;
}
const FINGERS = ['index', 'middle', 'ring', 'pinky'];
// A hand made from the rigged arm model. Same handling as the fallback hand: wrist at the origin, fingers along -Z, palm down.
function makeRiggedHand(src, side) {
  if (!src.rest) {
    src.scene.updateMatrixWorld(true); src.rest = {};
    const down = new THREE.Vector3(0, -1, 0);
    src.scene.traverse((b) => {
      if (!b.isBone) return; const head = b.getWorldPosition(new THREE.Vector3()); const child = b.children.find((c) => c.isBone);
      const dir = child ? child.getWorldPosition(new THREE.Vector3()).sub(head).normalize() : new THREE.Vector3(0, 1, 0).applyQuaternion(b.getWorldQuaternion(new THREE.Quaternion())).normalize();
      const pW = b.parent.getWorldQuaternion(new THREE.Quaternion());
      src.rest[b.name] = { restLocal: b.quaternion.clone(), pW, pWinv: pW.clone().invert(), dir, axis: new THREE.Vector3().crossVectors(dir, down).normalize() };
    });
    src.scene.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; o.receiveShadow = false; o.material.envMapIntensity = 0.6; o.material.color.setScalar(0.72); } });
    const TA = { thumb_1: [0.506, 0, -0.863], thumb_2: [-0.213, -0.716, 0.665], thumb_3: [-0.237, -0.766, 0.597] }; // measured on the model: these fold the thumb across the palm
    for (const [k, v] of Object.entries(TA)) if (src.rest[k]) src.rest[k].axis.set(v[0], v[1], v[2]).normalize();
  }
  const g = new THREE.Group(), inner = skClone(src.scene); if (side < 0) inner.scale.x = -1; g.add(inner);
  const bones = {}; inner.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  const q = new THREE.Quaternion();
  const flex = (name, angle) => { const b = bones[name], r = src.rest[name]; if (!b) return; q.setFromAxisAngle(r.axis, angle); b.quaternion.copy(r.pWinv).multiply(q).multiply(r.pW).multiply(r.restLocal); };
  const hand = {
    g, side, rigged: true,
    fingers(curl, index = curl, thumb = 0.3) {
      FINGERS.forEach((f, i) => { const c = i === 0 ? index : curl * (1 + i * 0.03); flex(f + '_1', c * 1.3); flex(f + '_2', c * 1.6); flex(f + '_3', c * 1.0); });
      const T3 = [0.7, 0.87, 0.87]; flex('thumb_1', thumb * T3[0]); flex('thumb_2', thumb * T3[1]); flex('thumb_3', thumb * T3[2]);
    },
    pose(p) { g.position.set(p[0], p[1], p[2]); g.rotation.set(p[3], p[4], p[5], 'YXZ'); this.fingers(p[6], p[7] ?? p[6], p[8] ?? 0.3); },
  };
  hand.fingers(0.3);
  return hand;
}
// Swap the built-in shapes of a gun for the Blender model's parts (named nodes in gun space).
function applyGltf(m, gltf, id) {
  const sc = gltf.scene, part = (n) => sc.getObjectByName(n); if (!part('body')) return false;
  sc.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; o.receiveShadow = false; o.material.envMapIntensity = 0.9; } });
  m.g.clear(); m.g.add(part('body')); m.gltf = true;
  for (const n of ['slide', 'mag', 'pump', 'charge', 'rocket']) { const o = part(n); if (o) { m.g.add(o); m[n] = o; } }
  if (m.mag) { // a copy for the left hand, re-centred on the top of the magazine and stood upright
    const top = id === 'pistol' ? [0, -0.006, 0.047] : [0, -0.045, 0.02], rake = id === 'pistol' ? 0.2 : -0.07;
    const outer = new THREE.Group(), un = new THREE.Group(), inner = m.mag.clone(); inner.position.set(-top[0], -top[1], -top[2]); un.rotation.x = rake; un.add(inner); outer.add(un); m.magCopy = outer;
  }
  const sh = part('shell'); if (sh) m.shell = sh;
  if (id === 'pistol' && m.slide) { // night-sight dots on the flat faces left for them
    const tm = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 2.4, 0.7) }), tg = new THREE.SphereGeometry(0.0012, 6, 4);
    for (const [x, y, z] of [[0, 0.0497, -0.1043], [-0.0068, 0.0497, 0.0664], [0.0068, 0.0497, 0.0664]]) { const d = new THREE.Mesh(tg, tm); d.position.set(x, y, z); d.scale.z = 0.3; m.slide.add(d); }
  }
  if (id === 'rifle') { const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0011, 6, 4), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.3, 0.12) })); dot.position.set(0, 0.08, 0.07); m.g.add(dot); }
  return true;
}

export const WEAPONS = [
  { id: 'pistol', name: 'M9 Pistol', key: '1', auto: false, rpm: 400, mag: 12, reserve: Infinity, maxReserve: Infinity, dmg: 34, head: 2.7, pellets: 1, spread: 0.008, bloom: 0.012, reload: 1.45, reloadEmpty: 1.95, kick: [0.035, 0.012], vmKick: 0.05, sound: 'pistol', tracer: 0xffe0a0, flash: 0.8, range: 120 },
  { id: 'shotgun', name: 'Pump Shotgun', key: '2', auto: false, rpm: 62, mag: 6, reserve: 24, maxReserve: 36, dmg: 15, head: 1.6, pellets: 9, spread: 0.055, bloom: 0, reload: 0.58, shellReload: true, kick: [0.09, 0.03], vmKick: 0.13, sound: 'shotgun', tracer: 0xffd090, flash: 1.5, range: 60 },
  { id: 'rifle', name: 'AR Carbine', key: '3', auto: true, rpm: 640, mag: 30, reserve: 120, maxReserve: 210, dmg: 23, head: 2.4, pellets: 1, spread: 0.01, bloom: 0.006, reload: 2.0, reloadEmpty: 2.5, kick: [0.016, 0.012], vmKick: 0.035, sound: 'rifle', tracer: 0xfff0b0, flash: 1.0, range: 160 },
  { id: 'rpg', name: 'RPG Launcher', key: '4', auto: false, rpm: 30, mag: 1, reserve: 4, maxReserve: 6, dmg: 0, pellets: 0, spread: 0.004, bloom: 0, reload: 2.9, kick: [0.11, 0.02], vmKick: 0.2, sound: 'rpg', flash: 1.8, range: 200 },
];

const PI = Math.PI, H = PI / 2;
function mats(lib) {
  const s = (key, fn, o) => lib.get(key, () => lib.fromL3(fn(), o), true);
  const M = {};
  M.blued = std(s('g:blued', () => T.drawMetal({ size: 256, color: 0x33363b, rough: 105, seed: 21 }), { nStrength: 0.6 }), { metalness: 0.8 }, [0.1, 0.1]);
  M.steel = std(s('g:steel', () => T.drawMetal({ size: 256, color: 0x8b9096, rough: 80, seed: 22 }), { nStrength: 0.6 }), { metalness: 0.9 }, [0.1, 0.1]);
  M.park = std(s('g:park', () => T.drawConcrete({ size: 256, color: 0x3a3d42, stain: 0.12, pores: 2, seed: 23 }), { nStrength: 1.2 }), { metalness: 0.45 }, [0.08, 0.08]);
  M.poly = std(s('g:poly', () => T.drawConcrete({ size: 256, color: 0x1d1e21, stain: 0.1, pores: 5, seed: 24 }), { nStrength: 2 }), {}, [0.05, 0.05]);
  M.wood = std(s('g:wood', () => T.drawWood({ size: 256, color: 0x6e4424, planks: 1, worn: 0.25, seed: 25 }), { nStrength: 1.2 }), { roughness: 0.75 }, [0.3, 0.1]);
  M.olive = std(s('g:olive', () => T.drawMetal({ size: 256, color: 0x4f5c36, brushed: false, paint: true, rough: 150, rust: 0.5, seed: 26 }), { nStrength: 1 }), { metalness: 0.3 }, [0.25, 0.25]);
  M.glove = std(s('g:glove', () => T.drawFabric({ size: 128, base: 0x25282c, a: 0x25282c, b: 0x25282c, seed: 27 }), { nStrength: 2 }), {}, [0.03, 0.03]);
  M.pad = flat(0x3b4046, { roughness: 0.7 }); M.sleeve = std(s('g:sleeve', () => T.drawFabric({ size: 128, base: 0x3c4a33, a: 0x3c4a33, b: 0x39462f, seed: 28 }), { nStrength: 2.5 }), {}, [0.04, 0.04]);
  M.brass = flat(0xc09a40, { metalness: 0.9, roughness: 0.35 }); M.red = flat(0x9a1a16, { roughness: 0.55 }); M.black = flat(0x0a0a0b, { roughness: 0.8 });
  M.lens = new THREE.MeshStandardMaterial({ color: 0x0c1418, roughness: 0.05, metalness: 0.6 }); M.lens.userData.ts = [1, 1];
  M.dot = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.25, 0.1) }); M.dot.userData.ts = [1, 1];
  M.trit = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 2.2, 0.6) }); M.trit.userData.ts = [1, 1];
  return M;
}

// keyframes: [[time, [values...]], ...] with smooth easing between keys
const _kf = new Float32Array(12);
function kf(keys, t) {
  const n = keys.length; if (t <= keys[0][0]) return keys[0][1]; if (t >= keys[n - 1][0]) return keys[n - 1][1];
  for (let i = 0; i < n - 1; i++) { const a = keys[i], b = keys[i + 1]; if (t <= b[0]) { let k = (t - a[0]) / (b[0] - a[0]); k = k * k * (3 - 2 * k); for (let j = 0; j < a[1].length; j++) _kf[j] = a[1][j] + (b[1][j] - a[1][j]) * k; return _kf; } }
  return keys[n - 1][1];
}
const win = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
const ease = (k) => k * k * (3 - 2 * k);

// A gloved hand with jointed fingers. Canonical pose: wrist at the origin, fingers along -Z, palm down, forearm along +Z.
function makeHand(M, side) {
  const g = new THREE.Group(), sx = -side, B = new Builder();
  B.box(M.glove, 0.08, 0.028, 0.092, 0, 0, -0.05);
  B.add(new THREE.SphereGeometry(1, 10, 8), M.glove, { m: new THREE.Matrix4().makeScale(0.04, 0.017, 0.046).setPosition(0, 0.008, -0.05) });
  B.box(M.pad, 0.074, 0.01, 0.024, 0, 0.019, -0.086); B.box(M.pad, 0.05, 0.006, 0.03, 0, 0.021, -0.046);
  B.cyl(M.pad, 0.036, 0.033, 0.036, 0, 0, 0.012, { rx: H, seg: 10 }); B.cyl(M.sleeve, 0.05, 0.037, 0.4, 0, -0.004, 0.225, { rx: H, seg: 10 });
  B.box(M.pad, 0.03, 0.004, 0.018, 0, 0.034, 0.014);
  if (side < 0) { B.cyl(M.black, 0.0385, 0.0385, 0.02, 0, 0, 0.048, { rx: H, seg: 10 }); B.box(M.steel, 0.034, 0.012, 0.034, 0, 0.036, 0.048); B.box(M.lens, 0.027, 0.002, 0.027, 0, 0.0425, 0.048); }
  B.finish(g);
  const cap = (r, len) => { const geo = new THREE.CapsuleGeometry(r, Math.max(0.004, len - r), 3, 7); geo.rotateX(H); return geo; };
  const F = [[0.03, [0.042, 0.026, 0.021], 0.0098], [0.01, [0.046, 0.029, 0.022], 0.0102], [-0.01, [0.042, 0.027, 0.021], 0.0098], [-0.03, [0.033, 0.021, 0.018], 0.0088]];
  const fingers = F.map(([x, L, r]) => {
    const joints = []; let parent = g;
    for (let k = 0; k < 3; k++) { const j = new THREE.Group(); if (k === 0) j.position.set(sx * x, -0.003, -0.094); else j.position.set(0, 0, -L[k - 1]); parent.add(j); const m = new THREE.Mesh(cap(r * (1 - k * 0.06), L[k]), M.glove); m.position.z = -L[k] / 2; j.add(m); joints.push(j); parent = j; }
    return joints;
  });
  const t0 = new THREE.Group(); t0.position.set(sx * 0.036, -0.006, -0.03); g.add(t0); const tm0 = new THREE.Mesh(cap(0.0112, 0.038), M.glove); tm0.position.z = -0.019; t0.add(tm0);
  const t1 = new THREE.Group(); t1.position.z = -0.038; t0.add(t1); const tm1 = new THREE.Mesh(cap(0.0102, 0.03), M.glove); tm1.position.z = -0.015; t1.add(tm1);
  g.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; } });
  const hand = {
    g, side,
    // curl: 0 open .. 1 fist; index separately; thumb 0 out .. 1 folded in
    fingers(curl, index = curl, thumb = 0.3) {
      fingers.forEach((J, i) => { const c = i === 0 ? index : curl * (1 + i * 0.04); J[0].rotation.x = -c * 1.25; J[1].rotation.x = -c * 1.5; J[2].rotation.x = -c * 0.95; });
      t0.rotation.set(-0.2 - thumb * 0.45, -sx * (0.95 - thumb * 0.6), sx * thumb * 0.4, 'YXZ'); t1.rotation.x = -thumb * 0.8;
    },
    pose(p) { g.position.set(p[0], p[1], p[2]); g.rotation.set(p[3], p[4], p[5], 'YXZ'); this.fingers(p[6], p[7] ?? p[6], p[8] ?? 0.3); },
  };
  hand.fingers(0.3);
  return hand;
}
const AWAY = [-0.3, -0.55, 0.25, 0.6, -0.6, 1.2, 0.4, 0.4, 0.3];

function addRocket(B, M) { // warhead pointing along -Z, origin where the warhead meets the booster
  B.cyl(M.olive, 0.004, 0.046, 0.14, 0, 0, -0.215, { rx: -H, seg: 14 }); B.cyl(M.olive, 0.046, 0.046, 0.075, 0, 0, -0.108, { rx: H, seg: 14 }); B.cyl(M.olive, 0.046, 0.022, 0.07, 0, 0, -0.035, { rx: -H, seg: 14 });
  B.cyl(M.steel, 0.006, 0.006, 0.035, 0, 0, -0.295, { rx: H, seg: 6 }); B.cyl(M.black, 0.0465, 0.0465, 0.008, 0, 0, -0.14, { rx: H, seg: 14 });
  B.cyl(M.park, 0.021, 0.021, 0.36, 0, 0, 0.18, { rx: H, seg: 10 }); B.cyl(M.brass, 0.022, 0.022, 0.02, 0, 0, 0.05, { rx: H, seg: 10 });
  for (let k = 0; k < 4; k++) B.box(M.park, 0.002, 0.03, 0.09, Math.cos(k * H) * 0.025, Math.sin(k * H) * 0.025, 0.3, { rz: k * H + H });
}

function buildModels(M) {
  const out = {};
  const grp = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
  const fin = (B, g) => { B.finish(g); return g; };
  // ---------------------------------------------------------------- pistol
  {
    const g = new THREE.Group(), B = new Builder();
    // frame, dust cover, grip (raked back), trigger guard
    B.box(M.poly, 0.027, 0.02, 0.175, 0, 0.004, -0.018); B.box(M.poly, 0.026, 0.008, 0.06, 0, -0.008, -0.075);
    for (let i = 0; i < 3; i++) B.box(M.black, 0.027, 0.003, 0.004, 0, -0.0125, -0.095 + i * 0.012);
    B.box(M.poly, 0.03, 0.105, 0.046, 0, -0.055, 0.055, { rx: -0.2 }); B.box(M.poly, 0.032, 0.03, 0.02, 0, -0.012, 0.074); B.box(M.black, 0.031, 0.07, 0.03, 0, -0.058, 0.057, { rx: -0.2 });
    B.box(M.poly, 0.012, 0.005, 0.05, 0, -0.04, 0.0); B.box(M.poly, 0.012, 0.034, 0.005, 0, -0.024, -0.026, { rx: 0.25 });
    B.box(M.steel, 0.006, 0.02, 0.006, 0, -0.02, 0.008, { rx: 0.3 });
    B.box(M.blued, 0.005, 0.006, 0.02, -0.0155, 0.008, 0.02); B.cyl(M.blued, 0.004, 0.004, 0.004, -0.0155, -0.008, 0.028, { rz: H, seg: 8 });
    B.cyl(M.steel, 0.0075, 0.0075, 0.02, 0, 0.028, -0.112, { rx: H, seg: 10 }); B.cyl(M.black, 0.0048, 0.0048, 0.021, 0, 0.028, -0.113, { rx: H, seg: 8 });
    fin(B, g);
    const slide = grp(g), SB = new Builder();
    SB.box(M.blued, 0.028, 0.027, 0.186, 0, 0.0285, -0.022); SB.box(M.blued, 0.022, 0.004, 0.186, 0, 0.044, -0.022);
    for (let i = 0; i < 7; i++) SB.box(M.black, 0.0288, 0.02, 0.0025, 0, 0.03, 0.035 + i * 0.0055);
    SB.box(M.black, 0.012, 0.012, 0.036, 0.0085, 0.036, -0.012); SB.box(M.steel, 0.004, 0.009, 0.03, 0.0125, 0.034, -0.012);
    SB.box(M.blued, 0.004, 0.007, 0.007, 0, 0.0495, -0.108); SB.box(M.trit, 0.0022, 0.0022, 0.001, 0, 0.0505, -0.1042);
    for (const x of [-0.007, 0.007]) { SB.box(M.blued, 0.005, 0.007, 0.008, x, 0.0495, 0.062); SB.box(M.trit, 0.0022, 0.0022, 0.001, x, 0.0505, 0.0662); }
    SB.box(M.black, 0.02, 0.018, 0.002, 0, 0.028, 0.0715);
    fin(SB, slide);
    const mag = grp(g, 0, -0.006, 0.047); mag.rotation.x = -0.2; const MB = new Builder(); MB.box(M.steel, 0.021, 0.112, 0.03, 0, -0.056, 0); MB.box(M.poly, 0.027, 0.012, 0.042, 0, -0.116, 0.002); MB.box(M.brass, 0.011, 0.01, 0.022, 0, 0.003, -0.002); fin(MB, mag);
    out.pistol = { ads: [0, -0.0535, -0.31], adsFov: 60, g, slide, mag, magDir: new THREE.Vector3(0, -Math.cos(0.2), Math.sin(0.2)), pos: [0.085, -0.098, -0.34], rot: [0, 0.03, 0], muzzle: [0, 0.028, -0.125], eject: [0.02, 0.04, -0.01],
      rh: [0.045, -0.058, 0.118, 0.38, 0.22, -H, 0.92, 0.42, 0.75], lh: null };
  }
  // ---------------------------------------------------------------- shotgun
  {
    const g = new THREE.Group(), B = new Builder();
    B.box(M.blued, 0.042, 0.062, 0.21, 0, 0, 0.085); B.box(M.blued, 0.036, 0.012, 0.2, 0, 0.034, 0.085);
    B.cyl(M.blued, 0.0115, 0.0115, 0.56, 0, 0.018, -0.3, { rx: H, seg: 12 }); B.cyl(M.black, 0.0085, 0.0085, 0.01, 0, 0.018, -0.577, { rx: H, seg: 10 });
    B.cyl(M.park, 0.0125, 0.0125, 0.4, 0, -0.013, -0.22, { rx: H, seg: 12 }); B.cyl(M.steel, 0.0135, 0.0135, 0.022, 0, -0.013, -0.425, { rx: H, seg: 12 });
    B.box(M.blued, 0.012, 0.05, 0.016, 0, 0.004, -0.4); B.cyl(M.brass, 0.003, 0.003, 0.006, 0, 0.033, -0.565, { seg: 6 });
    B.box(M.black, 0.03, 0.004, 0.085, 0, -0.0325, 0.06); B.box(M.black, 0.004, 0.022, 0.06, 0.0215, 0.012, 0.06); B.box(M.steel, 0.003, 0.016, 0.05, 0.0215, 0.012, 0.062);
    B.box(M.park, 0.012, 0.005, 0.07, 0, -0.058, 0.15); B.box(M.park, 0.012, 0.03, 0.005, 0, -0.045, 0.116, { rx: 0.3 }); B.box(M.steel, 0.006, 0.02, 0.006, 0, -0.04, 0.15, { rx: 0.3 });
    B.box(M.wood, 0.038, 0.058, 0.13, 0, -0.03, 0.245, { rx: -0.33 }); B.box(M.wood, 0.04, 0.1, 0.26, 0, -0.06, 0.42, { rx: -0.1 }); B.box(M.black, 0.042, 0.108, 0.02, 0, -0.075, 0.555, { rx: -0.1 });
    B.cyl(M.steel, 0.004, 0.004, 0.046, 0, 0.012, 0.19, { rz: H, seg: 6 });
    fin(B, g);
    const pump = grp(g), PB = new Builder();
    PB.cyl(M.wood, 0.027, 0.027, 0.19, 0, -0.012, -0.24, { rx: H, seg: 12 }); for (let i = 0; i < 7; i++) PB.cyl(M.black, 0.0277, 0.0277, 0.004, 0, -0.012, -0.31 + i * 0.023, { rx: H, seg: 12 });
    PB.box(M.steel, 0.004, 0.01, 0.2, 0.017, -0.004, -0.08); fin(PB, pump);
    const shell = new THREE.Group(), SB = new Builder(); SB.cyl(M.red, 0.0098, 0.0098, 0.046, 0, 0, -0.012, { rx: H, seg: 10 }); SB.cyl(M.brass, 0.0102, 0.0102, 0.014, 0, 0, 0.018, { rx: H, seg: 10 }); fin(SB, shell);
    out.shotgun = { ads: [0, -0.046, -0.45], adsFov: 60, g, pump, shell, pos: [0.105, -0.13, -0.36], rot: [0, 0.035, 0], muzzle: [0, 0.018, -0.59], eject: [0.035, 0.02, 0.06],
      rh: [0.05, -0.1, 0.325, 0.5, 0.2, -H, 0.9, 0.4, 0.7], lh: [-0.05, -0.075, -0.175, 0.62, -0.85, PI - 0.25, 0.72, 0.72, 0.55] };
  }
  // ---------------------------------------------------------------- rifle
  {
    const g = new THREE.Group(), B = new Builder();
    B.box(M.park, 0.04, 0.046, 0.2, 0, 0.014, 0.08); B.box(M.park, 0.036, 0.04, 0.17, 0, -0.027, 0.085); B.box(M.park, 0.038, 0.055, 0.062, 0, -0.04, 0.02);
    B.box(M.black, 0.004, 0.02, 0.06, 0.021, 0.014, 0.05); B.box(M.steel, 0.003, 0.014, 0.05, 0.0212, 0.014, 0.05); B.cyl(M.park, 0.007, 0.007, 0.02, 0.024, 0.006, 0.105, { rx: H - 0.5, seg: 8 });
    B.box(M.poly, 0.03, 0.095, 0.042, 0, -0.088, 0.15, { rx: -0.3 }); B.box(M.park, 0.012, 0.005, 0.06, 0, -0.052, 0.095); B.box(M.steel, 0.006, 0.02, 0.006, 0, -0.04, 0.1, { rx: 0.3 });
    B.cyl(M.park, 0.015, 0.015, 0.2, 0, 0.012, 0.28, { rx: H, seg: 10 });
    B.box(M.poly, 0.042, 0.06, 0.15, 0, 0.004, 0.36); B.box(M.poly, 0.04, 0.115, 0.03, 0, -0.03, 0.43); B.box(M.black, 0.042, 0.12, 0.012, 0, -0.03, 0.449);
    B.cyl(M.park, 0.0245, 0.0245, 0.3, 0, 0.012, -0.17, { rx: H, seg: 8 }); for (let i = 0; i < 5; i++) for (const a of [0, PI]) B.box(M.black, 0.002, 0.012, 0.036, Math.cos(a) * 0.0235, 0.012, -0.06 - i * 0.052);
    B.cyl(M.blued, 0.0085, 0.0085, 0.13, 0, 0.012, -0.385, { rx: H, seg: 10 }); B.cyl(M.blued, 0.0115, 0.0115, 0.05, 0, 0.012, -0.47, { rx: H, seg: 10 }); for (let i = 0; i < 3; i++) B.box(M.black, 0.024, 0.004, 0.006, 0, 0.012, -0.455 - i * 0.012);
    B.box(M.park, 0.022, 0.008, 0.5, 0, 0.041, -0.07); for (let i = 0; i < 24; i++) B.box(M.black, 0.0225, 0.004, 0.006, 0, 0.0445, 0.17 - i * 0.02);
    // red-dot sight
    B.box(M.park, 0.03, 0.012, 0.05, 0, 0.052, 0.07); B.cyl(M.park, 0.02, 0.02, 0.062, 0, 0.08, 0.07, { rx: H, seg: 12, open: true }); B.cyl(M.park, 0.0185, 0.0185, 0.062, 0, 0.08, 0.07, { rx: H, seg: 12, open: true });
    B.cyl(M.black, 0.021, 0.021, 0.006, 0, 0.08, 0.04, { rx: H, seg: 12, open: true }); B.cyl(M.black, 0.021, 0.021, 0.006, 0, 0.08, 0.1, { rx: H, seg: 12, open: true }); B.box(M.dot, 0.0016, 0.0016, 0.0016, 0, 0.08, 0.07); B.cyl(M.park, 0.005, 0.005, 0.012, 0.014, 0.094, 0.07, { seg: 6 });
    B.box(M.park, 0.008, 0.022, 0.012, 0, 0.056, -0.3); B.box(M.steel, 0.012, 0.003, 0.012, -0.022, -0.012, 0.045);
    fin(B, g);
    const mag = grp(g, 0, -0.045, 0.02), MB = new Builder(); MB.box(M.blued, 0.024, 0.09, 0.056, 0, -0.045, -0.003, { rx: 0.06 }); MB.box(M.blued, 0.024, 0.085, 0.056, 0, -0.125, -0.016, { rx: 0.24 }); MB.box(M.poly, 0.027, 0.01, 0.06, 0, -0.169, -0.028, { rx: 0.24 }); for (let i = 0; i < 4; i++) MB.box(M.black, 0.0245, 0.004, 0.05, 0, -0.03 - i * 0.035, -0.003 - i * 0.006, { rx: 0.06 + i * 0.05 }); MB.box(M.brass, 0.011, 0.012, 0.04, 0, 0.004, -0.002); fin(MB, mag);
    const charge = grp(g), CB = new Builder(); CB.box(M.blued, 0.05, 0.008, 0.016, 0, 0.034, 0.183); CB.box(M.blued, 0.012, 0.008, 0.05, 0, 0.034, 0.16); fin(CB, charge);
    out.rifle = { ads: [0, -0.08, -0.2], adsFov: 46, g, mag, charge, magDir: new THREE.Vector3(0, -1, -0.1).normalize(), pos: [0.095, -0.135, -0.33], rot: [0, 0.03, 0], muzzle: [0, 0.012, -0.5], eject: [0.03, 0.02, 0.05],
      rh: [0.047, -0.092, 0.218, 0.5, 0.2, -H, 0.9, 0.38, 0.7], lh: [-0.052, -0.045, -0.13, 0.62, -0.85, PI - 0.25, 0.72, 0.72, 0.55] };
  }
  // ---------------------------------------------------------------- rocket launcher
  {
    const g = new THREE.Group(), B = new Builder();
    B.cyl(M.olive, 0.041, 0.041, 0.92, 0, 0, 0.01, { rx: H, seg: 16, open: true }); B.cyl(M.black, 0.0385, 0.0385, 0.92, 0, 0, 0.01, { rx: H, seg: 16, open: true });
    B.cyl(M.park, 0.045, 0.045, 0.03, 0, 0, -0.44, { rx: H, seg: 16, open: true }); B.cyl(M.olive, 0.075, 0.041, 0.16, 0, 0, 0.55, { rx: H, seg: 16, open: true }); B.cyl(M.park, 0.078, 0.078, 0.02, 0, 0, 0.635, { rx: H, seg: 16, open: true });
    B.cyl(M.wood, 0.049, 0.049, 0.3, 0, 0, 0.19, { rx: H, seg: 16 }); for (const z of [0.045, 0.19, 0.335]) B.cyl(M.park, 0.051, 0.051, 0.014, 0, 0, z, { rx: H, seg: 16 });
    B.box(M.park, 0.03, 0.05, 0.11, 0, -0.06, -0.14); B.box(M.wood, 0.03, 0.1, 0.04, 0, -0.115, -0.11, { rx: -0.2 }); B.box(M.park, 0.012, 0.005, 0.06, 0, -0.092, -0.165); B.box(M.steel, 0.006, 0.02, 0.006, 0, -0.08, -0.155, { rx: 0.3 });
    B.box(M.wood, 0.03, 0.1, 0.04, 0, -0.09, 0.05, { rx: -0.15 });
    B.box(M.park, 0.008, 0.045, 0.008, 0, 0.06, -0.4); B.box(M.park, 0.02, 0.04, 0.006, 0, 0.058, -0.18);
    B.box(M.park, 0.03, 0.04, 0.02, -0.055, 0.03, -0.1); B.box(M.park, 0.034, 0.046, 0.11, -0.085, 0.07, -0.08); B.cyl(M.park, 0.02, 0.02, 0.05, -0.085, 0.072, -0.155, { rx: H, seg: 12 }); B.cyl(M.lens, 0.017, 0.017, 0.004, -0.085, 0.072, -0.181, { rx: H, seg: 12 }); B.cyl(M.black, 0.014, 0.02, 0.04, -0.085, 0.072, -0.005, { rx: H, seg: 12 });
    fin(B, g);
    const rocket = grp(g, 0, 0, -0.45), RB = new Builder(); addRocket(RB, M); fin(RB, rocket);
    out.rpg = { ads: [0.03, -0.095, -0.2], adsFov: 58, g, rocket, pos: [0.19, -0.15, -0.22], rot: [0, 0.045, 0], muzzle: [0, 0, -0.78], eject: [0, 0, 0],
      rh: [0.047, -0.118, -0.045, 0.45, 0.2, -H, 0.9, 0.4, 0.7], lh: [-0.047, -0.1, 0.115, 0.4, -0.25, H, 0.9, 0.9, 0.7] };
  }
  return out;
}

const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _o = new THREE.Vector3(), _q = new THREE.Quaternion();
const VM_SCALE = 0.22, _cw = new THREE.Vector3();
const LH_MAG = [-0.03, -0.3, 0.1, -0.15, -0.75, H, 0.95, 0.95, 0.8]; // left fist holding a magazine upright, low and out of view

export class Weapons {
  constructor(game, assets = {}) {
    this.game = game; const cam = game.gfx.camera;
    this.M = mats(game.lib); this.models = buildModels(this.M); this.assets = assets;
    for (const [id, m] of Object.entries(this.models)) if (assets[id]) applyGltf(m, assets[id], id);
    const mkHand = (side) => (assets.arm ? makeRiggedHand(assets.arm, side) : makeHand(this.M, side));
    this.root = new THREE.Group(); cam.add(this.root);
    this.state = WEAPONS.map((w) => ({ mag: w.mag, reserve: w.reserve }));
    this.cur = 0; this.cool = 0; this.reloadT = 0; this.reloadDur = 1; this.reloading = false; this.reloadEmpty = false; this.reloadStage = 0; this.switchT = 0; this.next = -1; this.prevFire = false; this.kick = 0; this.kickRot = 0; this.bloom = 0; this.pumpT = 0; this.dryT = 0; this.slideT = 0; this.sprintK = 0; this.trigger = 0; this.debugT = null;
    this.rockets = []; this.shots = 0; this.hits = 0; this.tilt = [0, 0, 0, 0, 0, 0]; this.adsK = 0; this.aimToggle = false;
    const ft = game.lib.get('fx:muzzle', () => game.lib.tex(SG.muzzleTex(), { repeat: false }), true);
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: ft, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false })); this.flash.visible = false; this.flash.renderOrder = 20; this.flashT = 0;
    for (const m of Object.values(this.models)) {
      m.holder = new THREE.Group(); m.holder.add(m.g); m.holder.scale.setScalar(VM_SCALE); m.holder.visible = false; this.root.add(m.holder);
      m.right = mkHand(1); m.g.add(m.right.g); m.right.pose(m.rh);
      m.left = mkHand(-1); m.g.add(m.left.g); m.left.pose(m.lh || AWAY);
      m.muzzleObj = new THREE.Object3D(); m.muzzleObj.position.set(...m.muzzle); m.g.add(m.muzzleObj);
      m.ejectObj = new THREE.Object3D(); m.ejectObj.position.set(...m.eject); m.g.add(m.ejectObj);
      if (m.mag) { m.magBase = m.mag.position.clone(); m.magHand = m.magCopy || m.mag.clone(); m.magHand.position.set(-0.03, -0.03, -0.07); m.magHand.rotation.set(0, 0, -H); m.magHand.visible = false; m.left.g.add(m.magHand); }
      if (m.shell) { m.shell.position.set(0.0, -0.024, -0.12); m.shell.rotation.set(0, H, 0); m.shell.visible = false; m.left.g.add(m.shell); }
      if (m.rocket) { m.rocketHand = m.rocket.clone(); m.rocketHand.visible = false; m.g.add(m.rocketHand); }
      m.g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false; } });
    }
    this.models.pistol.holder.visible = true;
    this.rocketGeo = (() => { if (this.models.rpg.gltf && this.models.rpg.rocket) { const g = new THREE.Group(), r = this.models.rpg.rocket.clone(); r.position.set(0, 0, 0); r.visible = true; g.add(r); return g; } const g = new THREE.Group(), B = new Builder(); addRocket(B, this.M); B.finish(g); return g; })();
  }
  get def() { return WEAPONS[this.cur]; }
  get st() { return this.state[this.cur]; }
  reset() { this.aimToggle = false; this.state = WEAPONS.map((w) => ({ mag: w.mag, reserve: w.reserve })); this.select(0, true); this.shots = 0; this.hits = 0; for (const r of this.rockets) { this.game.gfx.scene.remove(r.mesh); if (r.snd) r.snd.stop(); } this.rockets.length = 0; }
  resupply() { let got = false; WEAPONS.forEach((w, i) => { const s = this.state[i]; if (s.reserve < w.maxReserve) { s.reserve = w.maxReserve; got = true; } if (s.mag < w.mag && i !== this.cur) { s.mag = w.mag; } }); return got; }
  addAmmo(i, n) { const s = this.state[i], w = WEAPONS[i]; if (s.reserve >= w.maxReserve) return false; s.reserve = Math.min(w.maxReserve, s.reserve + n); return true; }
  select(i, instant = false) {
    if (i === this.cur && !instant) return; if (i < 0 || i >= WEAPONS.length) return;
    if (this.reloading || this.tilt.some((v) => v !== 0)) { this.tilt = [0, 0, 0, 0, 0, 0]; this.resetParts(this.models[this.def.id]); }
    this.reloading = false; this.reloadT = 0;
    if (instant) { this.models[this.def.id].holder.visible = false; this.cur = i; this.models[this.def.id].holder.visible = true; this.switchT = 0; this.next = -1; return; }
    this.next = i; this.switchT = 0.0001; this.game.audio.play('switch', { vol: 0.5 });
  }
  startReload() {
    const w = this.def, s = this.st; if (this.reloading || s.mag >= w.mag || s.reserve <= 0 || this.switchT > 0) return;
    this.reloading = true; this.reloadT = 0; this.reloadStage = 0; this.reloadEmpty = s.mag === 0;
    this.reloadDur = w.shellReload ? 0.4 : (this.reloadEmpty && w.reloadEmpty) || w.reload; this.shellPhase = 'in';
    if (w.id === 'rpg') this.game.audio.play('switch', { vol: 0.5 });
  }
  muzzleWorld(out) { return this.models[this.def.id].muzzleObj.getWorldPosition(out); }
  dropMag(m) { const g = this.game; const p = m.mag.getWorldPosition(new THREE.Vector3()); g.gfx.camera.getWorldDirection(_d); p.addScaledVector(_d, 0.25); p.y -= 0.12; g.fx.dropMag(p, new THREE.Vector3(g.player.vel.x, -0.5, g.player.vel.z), this.def.id === 'rifle' ? 1.5 : 1); }

  // ---- staged reloads. u runs 0..1 over the reload; each stage plays its sound once and moves the parts.
  stage(n, at, u, fn) { if (this.reloadStage === n && u >= at) { this.reloadStage = n + 1; if (this.debugT === null) fn(); } }
  animPistol(m, u, e) {
    const g = this.game, k = e ? 0.78 : 1; const v = u / k; // the slide release only happens after an empty magazine
    this.tilt = Array.from(kf([[0, [0, 0, 0, 0, 0, 0]], [0.12, [0.38, 0.2, 0.55, -0.03, 0.06, 0.03]], [0.8, [0.36, 0.18, 0.5, -0.03, 0.06, 0.03]], [1, [0, 0, 0, 0, 0, 0]]], Math.min(1, v)));
    if (e && u > k) this.tilt = Array.from(kf([[k, [0.08, 0.05, 0.2, 0, 0.02, 0]], [0.9, [0.1, 0.08, 0.3, -0.01, 0.03, 0.02]], [1, [0, 0, 0, 0, 0, 0]]], u));
    this.stage(0, 0.1 * k, u, () => { g.audio.play('mag_out', { vol: 0.75 }); this.dropMag(m); });
    this.stage(1, 0.62 * k, u, () => { g.audio.play('mag_in', { vol: 0.8 }); const s = this.st, w = this.def, take = Math.min(w.mag - s.mag, s.reserve); s.mag += take; if (s.reserve !== Infinity) s.reserve -= take; });
    if (e) this.stage(2, 0.87, u, () => g.audio.play('slide', { vol: 0.75 }));
    // old magazine slides out and falls away; the new one arrives in the left hand
    const drop = win(v, 0.1, 0.2), inK = ease(win(v, 0.5, 0.62));
    m.mag.visible = v < 0.2 || v >= 0.62; m.mag.position.copy(m.magBase).addScaledVector(m.magDir, v < 0.2 ? drop * 0.13 : 0);
    m.magHand.visible = v > 0.24 && v < 0.62;
    const top = [0.004, -0.165, 0.118, -0.2, -0.3, H, 0.95, 0.95, 0.8], seat = [0.004, -0.062, 0.097, -0.2, -0.3, H, 0.95, 0.95, 0.8];
    let lp;
    if (!e || u <= k) lp = kf([[0.2, AWAY], [0.3, LH_MAG], [0.5, top], [0.62, seat], [0.7, [0.004, -0.085, 0.1, -0.2, -0.3, H, 0.5, 0.5, 0.4]], [0.86, AWAY]], v);
    else lp = kf([[k, [-0.1, -0.1, 0.12, 0, -0.8, 0.6, 0.4, 0.4, 0.3]], [0.84, [-0.062, 0.062, 0.048, 0.1, -H, 0.25, 0.75, 0.75, 0.9]], [0.9, [-0.062, 0.062, 0.078, 0.1, -H, 0.25, 0.8, 0.8, 0.9]], [1, AWAY]], u);
    m.left.pose(lp);
    this.slideBack = e ? (u < 0.84 ? 1 : u < 0.9 ? 1 + (u - 0.84) / 0.06 * 0.25 : 0) : 0;
  }
  animRifle(m, u, e) {
    const g = this.game, k = e ? 0.8 : 1, v = u / k;
    this.tilt = Array.from(kf([[0, [0, 0, 0, 0, 0, 0]], [0.12, [0.26, 0.2, -0.5, 0.0, 0.06, 0.0]], [0.82, [0.25, 0.18, -0.48, 0.0, 0.06, 0.0]], [1, [0, 0, 0, 0, 0, 0]]], Math.min(1, v)));
    if (e && u > k) this.tilt = Array.from(kf([[k, [0.05, 0.06, -0.12, 0.01, 0.01, 0]], [0.9, [0.07, 0.05, -0.15, 0.01, 0.02, 0.03]], [1, [0, 0, 0, 0, 0, 0]]], u));
    this.stage(0, 0.2 * k, u, () => { g.audio.play('mag_out', { vol: 0.8 }); });
    this.stage(1, 0.66 * k, u, () => { g.audio.play('mag_in', { vol: 0.85 }); const s = this.st, w = this.def, take = Math.min(w.mag - s.mag, s.reserve); s.mag += take; s.reserve -= take; });
    if (e) this.stage(2, 0.9, u, () => g.audio.play('slide', { vol: 0.8 }));
    const grab = [-0.004, -0.2, 0.075, -0.1, -0.35, H, 0.92, 0.92, 0.8], low = [-0.03, -0.42, 0.14, -0.1, -0.6, H, 0.92, 0.92, 0.8], under = [-0.004, -0.3, 0.085, -0.1, -0.35, H, 0.92, 0.92, 0.8];
    let lp;
    if (!e || u <= k) lp = kf([[0, m.lh], [0.1, m.lh], [0.2, grab], [0.32, low], [0.46, low], [0.58, under], [0.66, grab], [0.74, [-0.004, -0.23, 0.08, -0.1, -0.35, H, 0.5, 0.5, 0.4]], [1, m.lh]], v);
    else lp = kf([[k, m.lh], [0.86, [-0.07, 0.035, 0.2, 0.15, -H, 0.3, 0.8, 0.8, 0.9]], [0.9, [-0.07, 0.035, 0.26, 0.15, -H, 0.3, 0.85, 0.85, 0.9]], [0.94, [-0.07, 0.035, 0.2, 0.15, -H, 0.3, 0.6, 0.6, 0.6]], [1, m.lh]], u);
    m.left.pose(lp);
    // the magazine rides with the left hand between leaving and re-entering the gun
    const out = v >= 0.2 && v < 0.66; m.mag.visible = !out; m.magHand.visible = out && !(v > 0.34 && v < 0.44);
    m.magHand.position.set(-0.03, -0.03, -0.07); m.mag.position.copy(m.magBase);
    if (v >= 0.2 && v < 0.34 && this.reloadStage === 1 && !this.droppedMag && v > 0.33 && this.debugT === null) { this.droppedMag = true; this.dropMag(m); }
    if (v < 0.2) this.droppedMag = false;
    m.charge.position.z = e && u > 0.86 && u < 0.94 ? (u < 0.9 ? (u - 0.86) / 0.04 : 1 - (u - 0.9) / 0.04) * 0.055 : 0;
  }
  animShotgun(m, dt) {
    const g = this.game, s = this.st, w = this.def; let done = false;
    const load = [0.02, -0.105, 0.11, 0.9, -H + 0.2, PI + 0.5, 0.45, 0.45, 0.7], fetch = [-0.1, -0.3, 0.2, 0.9, -H + 0.3, PI + 0.5, 0.45, 0.45, 0.7], push = [0.02, -0.075, 0.07, 0.9, -H + 0.2, PI + 0.5, 0.55, 0.55, 0.85];
    const T2 = [0.22, 0.16, -0.95, 0.0, 0.07, 0.02];
    const u = this.reloadT / this.reloadDur;
    if (this.shellPhase === 'in') { this.tilt = Array.from(kf([[0, [0, 0, 0, 0, 0, 0]], [1, T2]], u)); m.left.pose(kf([[0, m.lh], [1, fetch]], u)); m.shell.visible = false; if (u >= 1) { this.shellPhase = 'shell'; this.reloadT = 0; this.reloadDur = w.reload; this.reloadStage = 0; } }
    else if (this.shellPhase === 'shell') {
      this.tilt = T2.slice(); m.shell.visible = u > 0.08 && u < 0.72;
      m.left.pose(kf([[0, fetch], [0.12, fetch], [0.5, load], [0.7, push], [0.82, load], [1, fetch]], u));
      this.stage(0, 0.66, u, () => { g.audio.play('shell_in', { vol: 0.75 }); s.mag++; s.reserve--; });
      if (u >= 1) { this.reloadT = 0; this.reloadStage = 0; if (s.mag >= w.mag || s.reserve <= 0 || this.stopShells) { this.shellPhase = 'out'; this.reloadDur = this.reloadEmpty ? 0.8 : 0.4; this.stopShells = false; } }
    } else {
      m.shell.visible = false; const k = this.reloadEmpty ? 0.5 : 1; this.tilt = Array.from(kf([[0, T2], [k, [0, 0, 0, 0, 0, 0]]], u)); m.left.pose(kf([[0, fetch], [k, m.lh]], u));
      if (this.reloadEmpty) { this.stage(0, 0.55, u, () => g.audio.play('pump', { vol: 0.8 })); this.pumpK = u > 0.5 ? Math.sin(win(u, 0.5, 1) * PI) : 0; }
      if (u >= 1) done = true;
    }
    return done;
  }
  animRpg(m, u) {
    const g = this.game;
    this.tilt = Array.from(kf([[0, [0, 0, 0, 0, 0, 0]], [0.15, [0.3, 0.35, 0.25, -0.05, -0.02, 0.06]], [0.8, [0.28, 0.33, 0.25, -0.05, -0.02, 0.06]], [1, [0, 0, 0, 0, 0, 0]]], u));
    this.stage(0, 0.5, u, () => g.audio.play('rpg_load', { vol: 0.8 }));
    this.stage(1, 0.74, u, () => { g.audio.play('rpg_lock', { vol: 0.8 }); const s = this.st; s.mag = 1; s.reserve--; });
    // the left hand carries a fresh rocket up to the muzzle, slides it home and twists it to lock
    const rp = kf([[0.15, [-0.2, -0.5, -0.3, 0.6, 0, 0]], [0.45, [0, -0.01, -0.86, 0.02, 0, 0]], [0.5, [0, 0, -0.82, 0, 0, 0]], [0.7, [0, 0, -0.45, 0, 0, 0]], [0.78, [0, 0, -0.45, 0, 0, 0.6]]], u);
    const show = u > 0.15 && u < 0.78; m.rocketHand.visible = show; m.rocket.visible = u >= 0.78 || (this.st.mag > 0 && u < 0.05);
    m.rocketHand.position.set(rp[0], rp[1], rp[2]); m.rocketHand.rotation.set(rp[3], rp[4], rp[5]);
    const hz = rp[2] + 0.13;
    let lp;
    if (u < 0.15) lp = kf([[0, m.lh], [0.15, AWAY]], u);
    else if (u < 0.78) lp = [rp[0] - 0.055, rp[1] - 0.05 + rp[3] * 0.1, hz, 0.35 + rp[3], -H + 0.3, PI + rp[5], 0.75, 0.75, 0.6];
    else lp = kf([[0.78, [-0.055, -0.05, -0.32, 0.35, -H + 0.3, PI + 0.6, 0.5, 0.5, 0.4]], [1, m.lh]], u);
    m.left.pose(lp);
  }

  update(dt, input, player) {
    const g = this.game, w = this.def, s = this.st, m = this.models[w.id];
    this.cool -= dt; this.bloom = Math.max(0, this.bloom - dt * 0.09); this.dryT -= dt;
    if (player.alive) { // switching: number keys, Q, or the scroll wheel / two-finger scroll
      for (let i = 0; i < WEAPONS.length; i++) if (input.hit('Digit' + (i + 1))) this.select(i);
      if (input.hit('KeyQ')) this.select((this.cur + 1) % WEAPONS.length);
      this.wheelLock = (this.wheelLock || 0) - dt; if (this.wheelLock > 0) input.wheel = 0; // one swipe = one step, however long the trackpad keeps coasting
      if (Math.abs(input.wheel) > 60 && this.switchT === 0) { this.select((this.cur + (input.wheel > 0 ? 1 : WEAPONS.length - 1)) % WEAPONS.length); input.wheel = 0; this.wheelLock = 0.7; }
      input.wheel *= Math.pow(0.001, dt);
      if (input.hit('KeyR')) this.startReload();
    }
    if (this.switchT > 0) {
      this.switchT += dt;
      if (this.next >= 0 && this.switchT > 0.16) { m.holder.visible = false; this.cur = this.next; this.next = -1; this.models[this.def.id].holder.visible = true; this.cool = 0.15; this.resetParts(this.models[this.def.id]); }
      if (this.switchT > 0.34) this.switchT = 0;
    }
    // reloading
    this.pumpK = 0;
    if (this.debugT !== null) { this.reloading = true; this.reloadT = this.debugT * this.reloadDur; this.reloadStage = 99; }
    if (this.reloading) {
      if (this.debugT === null) this.reloadT += dt;
      const cm = this.models[this.def.id], u = clamp(this.reloadT / this.reloadDur, 0, 1); let done = u >= 1;
      if (w.id === 'pistol') this.animPistol(cm, u, this.reloadEmpty);
      else if (w.id === 'rifle') this.animRifle(cm, u, this.reloadEmpty);
      else if (w.id === 'rpg') this.animRpg(cm, u);
      else { if (input.fire && !this.prevFire && s.mag > 0) this.stopShells = true; done = this.animShotgun(cm, dt); }
      if (done && this.debugT === null) { this.reloading = false; this.tilt = [0, 0, 0, 0, 0, 0]; this.resetParts(cm); this.cool = Math.max(this.cool, 0.12); }
    }
    // firing
    const fire = input.fire && player.alive && g.canShoot();
    this.trigger = damp(this.trigger, fire && !this.reloading ? 1 : 0, 30, dt);
    if (fire && !this.reloading && this.switchT === 0 && this.cool <= 0 && (w.auto || !this.prevFire)) {
      if (s.mag > 0) this.fire(player);
      else if (s.reserve > 0) this.startReload();
      else if (this.dryT <= 0) { g.audio.play('dry', { vol: 0.6 }); this.dryT = 0.3; g.hud.flashAmmo(); }
    }
    this.prevFire = input.fire;
    if (!this.reloading && s.mag === 0 && s.reserve > 0 && this.cool <= 0 && this.switchT === 0 && player.alive) this.startReload();
    // rockets in flight
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i]; r.t += dt;
      _o.copy(r.p); const step = r.v.length() * dt; _d.copy(r.v).normalize();
      const hit = g.raycast(_o, _d, step + 0.3, true);
      if (hit || r.t > 5) { const p = hit ? hit.point : r.p; g.scene.remove(r.mesh); if (r.snd) r.snd.stop(); this.rockets.splice(i, 1); g.explode(p, hit ? hit.normal : _d.clone().negate(), hit); continue; }
      r.p.addScaledVector(r.v, dt); r.mesh.position.copy(r.p); r.mesh.rotateZ(dt * 9); g.fx.rocketTrail(r.p, r.v); if (r.snd) r.snd.setPos(r.p);
      const L = g.gfx.lights.fx[0]; if (g.fx.muzzleT <= 0) { L.position.copy(r.p); L.color.setRGB(1, 0.6, 0.25); L.intensity = 30; L.distance = 12; }
    }
    // viewmodel motion
    this.kick = damp(this.kick, 0, 14, dt); this.kickRot = damp(this.kickRot, 0, 12, dt);
    if (this.pumpT > 0) this.pumpT -= dt; if (this.slideT > 0) this.slideT -= dt;
    const sprinting = player.speedNow > 5.3 && !input.fire && !this.reloading; this.sprintK = damp(this.sprintK, sprinting ? 1 : 0, 9, dt);
    // aiming down the sights: hold the right mouse button, or press E to switch it on and off
    if (input.hit('KeyE')) this.aimToggle = !this.aimToggle;
    if (this.reloading || this.switchT > 0 || !player.alive) this.aimToggle = this.aimToggle && player.alive && this.switchT === 0;
    const wantAim = (input.mouseAim || this.aimToggle || input.virtual.aim) && !this.reloading && this.switchT === 0 && !sprinting && player.alive;
    this.adsK = damp(this.adsK, wantAim ? 1 : 0, 16, dt); if (this.adsK < 0.002) this.adsK = 0; player.aimK = this.adsK;
    { const cam = g.gfx.camera, fov = 72 - (72 - (this.models[this.def.id].adsFov || 60)) * this.adsK; if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); } }
    const cm = this.models[this.def.id], cw = this.def, tl = this.tilt, sk = this.sprintK;
    const ak = this.adsK * this.adsK * (3 - 2 * this.adsK), hip = 1 - ak, A = cm.ads || cm.pos;
    let px = cm.pos[0] * hip + A[0] * ak, py = cm.pos[1] * hip + A[1] * ak, pz = cm.pos[2] * hip + A[2] * ak, rx = cm.rot[0] * hip, ry = cm.rot[1] * hip, rz = cm.rot[2] * hip;
    const bob = Math.min(1, player.speedNow / 4.3) * (1 - 0.85 * ak);
    px += Math.cos(player.bobT * 0.5) * 0.009 * bob + player.sway.x * 0.35; py += Math.abs(Math.sin(player.bobT * 0.5)) * -0.012 * bob + player.sway.y * 0.3 + Math.sin(g.time * 1.4) * 0.0018;
    ry += player.sway.x * 1.4 * (1 - 0.7 * ak); rx += (-player.sway.y * 1.2 + Math.sin(g.time * 0.9) * 0.004) * (1 - 0.7 * ak); rz += player.sway.x * -1.2 * (1 - 0.7 * ak);
    pz += this.kick * (1 - 0.4 * ak); rx += this.kickRot * (1 - 0.6 * ak); py += this.kickRot * 0.03 * (1 - 0.6 * ak);
    rx += tl[0]; ry += tl[1]; rz += tl[2]; px += tl[3]; py += tl[4]; pz += tl[5];
    px -= sk * 0.05; py -= sk * 0.03; ry += sk * 0.75; rx -= sk * 0.25; rz += sk * 0.15;
    if (this.switchT > 0) { const k = this.switchT < 0.16 ? this.switchT / 0.16 : 1 - (this.switchT - 0.16) / 0.18; py -= k * 0.25; rx -= k * 0.8; }
    if (!player.alive) { py -= Math.min(0.4, player.deathT * 0.6); rx -= Math.min(1, player.deathT); }
    cm.holder.position.set(px * VM_SCALE, py * VM_SCALE, pz * VM_SCALE); cm.holder.rotation.set(rx, ry, rz);
    // moving parts
    if (cm.slide) { const lock = !this.reloading && this.state[0].mag === 0 ? 1 : 0; const rec = this.slideT > 0 ? Math.sin((this.slideT / 0.09) * PI) : 0; cm.slide.position.z = Math.max(rec, this.reloading ? this.slideBack || 0 : lock) * 0.034; }
    if (cm.pump) { const k = Math.max(this.pumpT > 0 ? Math.sin((1 - this.pumpT / 0.42) * PI) : 0, this.pumpK || 0); cm.pump.position.z = k * 0.085; if (!this.reloading) { const p = cm.lh; cm.left.pose([p[0], p[1], p[2] + k * 0.085, p[3], p[4], p[5], p[6], p[7], p[8]]); } }
    if (cm.rocket && !this.reloading) { cm.rocket.visible = this.state[3].mag > 0; cm.rocketHand.visible = false; }
    if (!this.reloading) { const r = cm.rh; cm.right.fingers(r[6], r[7] + this.trigger * 0.22, r[8]); }
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flash.visible = false; }
  }
  resetParts(m) {
    if (m.mag) { m.mag.visible = true; m.mag.position.copy(m.magBase); m.magHand.visible = false; }
    if (m.shell) m.shell.visible = false; if (m.charge) m.charge.position.z = 0; if (m.rocketHand) m.rocketHand.visible = false;
    m.left.pose(m.lh || AWAY); m.right.pose(m.rh); this.slideBack = 0;
  }

  fire(player) {
    const g = this.game, w = this.def, s = this.st, m = this.models[w.id], cam = g.gfx.camera;
    s.mag--; this.cool = 60 / w.rpm; this.shots++;
    cam.getWorldPosition(_o); cam.getWorldDirection(_d);
    _r.crossVectors(_d, _u.set(0, 1, 0)).normalize(); _u.crossVectors(_r, _d);
    const mz = this.muzzleWorld(new THREE.Vector3());
    const moveSpread = Math.min(0.02, player.speedNow * 0.003);
    if (w.id === 'rpg') {
      const dir = _d.clone();
      const mesh = this.rocketGeo.clone(); mesh.position.copy(_o).addScaledVector(dir, 0.7).addScaledVector(_r, 0.1).addScaledVector(_u, -0.06);
      _q.setFromUnitVectors(_v.set(0, 0, -1), dir); mesh.quaternion.copy(_q); g.scene.add(mesh);
      this.rockets.push({ p: mesh.position.clone(), v: dir.multiplyScalar(38), mesh, t: 0, snd: g.audio.loop('rocket_fly', { pos: mesh.position, vol: 0.7 }) });
      g.fx.backblast(_o, _d);
    } else {
      let anyHit = false;
      for (let i = 0; i < w.pellets; i++) {
        const sp = (w.spread + this.bloom + moveSpread) * (1 - (w.pellets > 1 ? 0.25 : 0.65) * this.adsK) * (1 - 0.3 * (g.player.crouchK || 0)) * (g.player.air ? 1.8 : 1); const a = Math.random() * 6.283, rr = Math.sqrt(Math.random()) * sp;
        const dir = _v.copy(_d).addScaledVector(_r, Math.cos(a) * rr).addScaledVector(_u, Math.sin(a) * rr).normalize();
        const hit = g.shoot(_o, dir, w);
        const end = hit ? hit.point : new THREE.Vector3().copy(_o).addScaledVector(dir, w.range);
        if (i % 2 === 0 || w.pellets === 1) g.fx.tracer(mz, end, w.tracer, w.pellets > 1 ? 0.02 : 0.03, w.pellets > 1 ? 0.09 : 0.12);
        if (hit && hit.zombie) anyHit = true;
      }
      if (anyHit) this.hits++;
      this.bloom = Math.min(0.045, this.bloom + w.bloom);
      // the gun is drawn as a miniature close to the eye (VM_SCALE); a full-size casing thrown from its miniature port showed
      // as a big block beside the gun for a frame. On the Aqua Line it leaves from where the port appears to be at full size
      const full = (v) => (g.aquaPatch ? v.sub(_cw.setFromMatrixPosition(cam.matrixWorld)).multiplyScalar(1 / VM_SCALE).add(_cw) : v);
      const ep = full(m.ejectObj.getWorldPosition(new THREE.Vector3()));
      if (w.id !== 'shotgun') { this.slideT = 0.09; g.fx.shell(ep, new THREE.Vector3().copy(_r).multiplyScalar(1.4 + Math.random()).addScaledVector(_u, 1.5 + Math.random()).addScaledVector(_d, Math.random() - 0.6).add(player.vel), w.id === 'rifle' ? 1.2 : 1, 0); }
      else if (s.mag > 0 || s.reserve > 0) { this.pumpT = 0.42; this.cool = Math.max(this.cool, 0.55); setTimeout(() => { if (g.running) { g.audio.play('pump', { vol: 0.7 }); g.fx.shell(full(m.ejectObj.getWorldPosition(new THREE.Vector3())), new THREE.Vector3(1.6, 1.4, 0).applyQuaternion(cam.quaternion).add(player.vel), 1.9, 1); } }, 210); }
      // a wisp of smoke from the barrel
      g.fx.alpha.add(mz.x, mz.y, mz.z, _d.x * 0.5, 0.35, _d.z * 0.5, 0.9, 0.03, 0.22, 0.7, 0.7, 0.7, 0.18, -0.2, 1.2);
    }
    m.muzzleObj.add(this.flash); this.flash.position.set(0, 0, -0.04); const fs = (0.16 + Math.random() * 0.07) * w.flash; this.flash.scale.set(fs, fs, fs); this.flash.rotation.z = Math.random() * 6.28; this.flash.visible = true; this.flashT = 0.045;
    g.fx.muzzle(mz, _d, w.flash);
    this.kick = Math.min(0.3, this.kick + w.vmKick); this.kickRot = Math.min(0.5, this.kickRot + w.vmKick * 1.6);
    player.addRecoil(w.kick[0] * (0.8 + Math.random() * 0.4) * (1 - 0.25 * this.adsK), (Math.random() - 0.5) * 2 * w.kick[1] * (1 - 0.3 * this.adsK)); player.addShake(w.id === 'rpg' ? 0.4 : w.id === 'shotgun' ? 0.28 : 0.1);
    g.audio.play(w.sound, { vol: 1 }); g.onShot(w);
  }
}
