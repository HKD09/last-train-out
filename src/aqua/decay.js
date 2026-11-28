// What the outbreak left behind, laid out from the DECAY row of a stop: blood (pools, drags, shoe prints,
// hand smears on the glass, spatter), the things commuters carry dropped where they fell, haze glowing round
// the lit strips, and standing water over part of the floor.
import * as THREE from 'three';
import { Builder } from '../builder.js';
import { Prop } from '../props.js';
import { patchMaterial, LAYER_NOMIRROR, U } from './shading.js';
import { KIT_LIGHTS } from './station.js';
import { bloodAtlas, BCELL } from './blood.js';
import { decalQuad } from '../props.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V3(0, 1, 0);
const ON_TOP = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }; // sheets, screens and cards a millimetre over what they lie on: drawn in front of it at any range
const lit = (m, o = {}) => { patchMaterial(m, KIT_LIGHTS, { strips: 1, spec: 1, ...o }); return m; };

// ---------------------------------------------------------------- blood
let _bloodMats = null;
function bloodMats() {
  if (_bloodMats) return _bloodMats;
  const A = bloodAtlas();
  const mk = (opacity, mirror) => { const m = new THREE.MeshStandardMaterial({ map: A.map, roughnessMap: A.rough, normalMap: A.normal, roughness: 1, metalness: 0, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }); m.userData.ts = [1, 1]; return lit(m, mirror ? { mirror: 'floor', nmap: true, extraKey: 'blood' } : { nmap: true, extraKey: 'blood2' }); };
  _bloodMats = { floor: mk(1, true), fade: [mk(0.75, true), mk(0.5, true), mk(0.28, true)], wall: mk(0.95, false) };
  return _bloodMats;
}
export function layBlood(S, rng, k) {
  if (k <= 0) return;
  const BM = bloodMats(), B = new Builder(), XN = S.XN, PW = S.PW, hl = S.HL, oldShare = Math.min(0.85, 0.3 + k * 0.5);
  const quad = (mat, p, n, w, h, rot, cell, flip) => { const c = BCELL(...cell); if (flip) [c[0], c[2]] = [c[2], c[0]]; decalQuad(B, mat, p, n, w, h, rot, c); };
  const nPools = Math.round(k * 9);
  for (let i = 0; i < nPools; i++) {
    const old = rng.r() < oldShare, x = rng.f(XN + 0.9, PW - 0.9), z = rng.f(-hl + 2, hl - 2), s = rng.f(0.55, 1.5) * (old ? 1.2 : 1), rot = rng.f(0, 6.28);
    quad(BM.floor, V3(x, 0.0016 + i * 1e-5, z), UP, s * rng.f(0.85, 1.2), s * rng.f(0.85, 1.2), rot, [rng.int(0, 3), old ? 1 : 0], rng.chance(0.5));
    if (rng.r() < 0.55) { // something was dragged out of it
      const a = rng.f(0, 6.28), len = rng.f(1.4, 3.2), cx = x + Math.cos(a) * (len / 2 + s * 0.3), cz = z + Math.sin(a) * (len / 2 + s * 0.3);
      quad(BM.floor, V3(cx, 0.0018 + i * 1e-5, cz), UP, len, rng.f(0.35, 0.6), -a, [rng.int(0, 1) + (old ? 2 : 0), 2], false);
    }
    if (!old && rng.r() < 0.5) { // somebody walked through it: prints that fade over a few steps
      const a = rng.f(0, 6.28), steps = rng.int(4, 7);
      for (let j = 1; j <= steps; j++) { const d = s * 0.4 + j * 0.62, side = j % 2 ? 1 : -1, px = x + Math.cos(a) * d - Math.sin(a) * side * 0.11, pz = z + Math.sin(a) * d + Math.cos(a) * side * 0.11; const m = j < 2 ? BM.floor : BM.fade[Math.min(2, Math.floor((j - 2) / Math.max(1, (steps - 2) / 3)))]; quad(m, V3(px, 0.002, pz), UP, 0.13, 0.3, -a + Math.PI / 2, [0, 3], side > 0); }
    }
  }
  // fine spatter, thrown one way, on the floor and the lower column faces
  for (let i = 0; i < Math.round(k * 10); i++) { const old = rng.r() < oldShare; quad(BM.floor, V3(rng.f(XN + 0.8, PW - 0.8), 0.0019, rng.f(-hl + 1, hl - 1)), UP, rng.f(0.5, 1.1), rng.f(0.35, 0.7), rng.f(0, 6.28), [old ? 3 : 2, 3], rng.chance(0.5)); }
  for (const it of S.aqua.st.columns.items) if (rng.r() < k * 0.6) { const s = rng.chance(0.5) ? -1 : 1; quad(BM.wall, V3(S.OX + s * (it.hx + 0.004), rng.f(0.5, 1.3), it.z + rng.f(-it.hz * 0.6, it.hz * 0.6)), V3(s, 0, 0), rng.f(0.5, 0.9), rng.f(0.4, 0.7), rng.f(-0.3, 0.3) + Math.PI / 2 * (rng.chance(0.5) ? 1 : 0), [rng.chance(0.5) ? 2 : 3, 3], rng.chance(0.5)); }
  // hand smears dragged down the door glass, at hand height, on the platform side
  for (const r of S.panes) if (!r.broken && rng.r() < k * 0.22) { const s = r.side, n = V3(-s, 0, 0); quad(BM.wall, V3(r.x - s * 0.02, rng.f(0.95, 1.35), r.z + rng.f(-r.w * 0.35, r.w * 0.35)), n, rng.f(0.26, 0.34), rng.f(0.34, 0.5), Math.PI + rng.f(-0.15, 0.15), [1, 3], rng.chance(0.5)); }
  const fin = B.finish(S.group); for (const m of fin.meshes) { m.layers.set(LAYER_NOMIRROR); m.renderOrder = 1; m.receiveShadow = true; }
}

// ---------------------------------------------------------------- belongings
// Each builder fills a Builder at the origin (resting on y = 0) and returns half extents for the prop's box.
function itemMats(S) {
  if (S.aqua.itemMats) return S.aqua.itemMats;
  const M = S.aqua.st.M, f = (c, r = 0.8, m = 0) => { const mt = lit(new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m })); S.disposables.push(mt); return mt; };
  const paper = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 340; const x = c.getContext('2d'); x.fillStyle = '#ece9e1'; x.fillRect(0, 0, 256, 340); x.fillStyle = '#7d7a74'; for (let i = 0; i < 26; i++) x.fillRect(22, 26 + i * 11, 120 + ((i * 37) % 90), 3); x.fillStyle = '#1f4f86'; x.fillRect(22, 8, 90, 9); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return lit(new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, side: THREE.DoubleSide, ...ON_TOP })); })();
  const screen = (() => { const c = document.createElement('canvas'); c.width = 128; c.height = 256; const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#2f6fd0'); g.addColorStop(1, '#7a3fb8'); x.fillStyle = g; x.fillRect(0, 0, 128, 256); x.fillStyle = 'rgba(255,255,255,0.9)'; x.font = '600 30px Helvetica'; x.textAlign = 'center'; x.fillText('23:41', 64, 70); x.font = '14px Helvetica'; x.fillText('14 missed calls', 64, 96); x.strokeStyle = 'rgba(255,255,255,0.75)'; x.lineWidth = 1.5; for (let i = 0; i < 14; i++) { x.beginPath(); x.moveTo(84, 170); let px = 84, py = 170; for (let k = 0; k < 4; k++) { px += Math.cos(i * 0.45) * 22 + (k % 2 ? 6 : -6); py += Math.sin(i * 0.45) * 22; x.lineTo(px, py); } x.stroke(); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(1.6, 1.6, 1.6), ...ON_TOP }); })();
  const card = (() => { const c = document.createElement('canvas'); c.width = 128; c.height = 192; const x = c.getContext('2d'); x.fillStyle = '#f4f4f2'; x.fillRect(0, 0, 128, 192); x.fillStyle = '#19a9b5'; x.fillRect(0, 0, 128, 34); x.fillStyle = '#9a9690'; x.fillRect(32, 50, 64, 76); x.fillStyle = '#333'; x.fillRect(18, 142, 92, 8); x.fillRect(30, 160, 68, 6); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return lit(new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, ...ON_TOP })); })();
  const fin = (f, ...ms) => { for (const m of ms) m.userData.finish = f; };
  S.aqua.itemMats = { M, fabric: [f(0x1e2733, 0.92), f(0x3a2a22, 0.9), f(0x2c3a2c, 0.92), f(0x4a1e24, 0.9), f(0x151617, 0.88)], leather: f(0x1c1410, 0.55), sole: f(0x1a1a1a, 0.9), canvas: f(0x7a6a50, 0.95), bottle: f(0x2a6fa8, 0.25, 0), cap: f(0x101010, 0.5), steel: M.steelFine, black: f(0x0d0d0e, 0.4, 0.2), umbrella: f(0x101114, 0.6), handle: f(0x3a2414, 0.5), strap: f(0x1f6a8a, 0.7), paper, screen, card, frame: f(0x0a0a0a, 0.3, 0.3) };
  const I = S.aqua.itemMats; fin('soft', ...I.fabric, I.leather, I.sole, I.canvas, I.umbrella, I.handle, I.strap, I.paper, I.card); fin('plastic', I.bottle, I.cap, I.black, I.frame); fin('screen', I.screen);
  return I;
}
const ITEMS = {
  backpack(B, m, rng) { const c = m.fabric[rng.int(0, 4)]; B.box(c, 0.32, 0.17, 0.44, 0, 0.085, 0); B.box(c, 0.26, 0.06, 0.24, 0, 0.19, -0.07); B.box(m.sole, 0.05, 0.02, 0.4, 0.12, 0.175, 0.02); B.box(m.sole, 0.05, 0.02, 0.4, -0.12, 0.175, 0.02); B.box(c, 0.12, 0.05, 0.05, 0, 0.12, 0.24); return V3(0.17, 0.11, 0.24); },
  laptopBag(B, m, rng) { const c = rng.chance(0.5) ? m.fabric[4] : m.leather; B.box(c, 0.4, 0.07, 0.3, 0, 0.035, 0); B.box(m.sole, 0.36, 0.005, 0.02, 0, 0.072, 0.05); B.box(m.strap, 0.03, 0.006, 0.9, 0.05, 0.004, 0.45, { ry: 0.6 }); return V3(0.2, 0.04, 0.16); },
  tiffin(B, m, rng) { const tip = rng.chance(0.5); for (let i = 0; i < 3; i++) B.cyl(m.steel, 0.075, 0.075, 0.075, tip ? 0 : 0, tip ? 0.075 : 0.04 + i * 0.078, tip ? (i - 1) * 0.085 : 0, { seg: 18, rx: tip ? Math.PI / 2 : 0 }); if (!tip) { B.box(m.steel, 0.012, 0.3, 0.012, 0.08, 0.15, 0); B.box(m.steel, 0.012, 0.3, 0.012, -0.08, 0.15, 0); B.box(m.steel, 0.17, 0.012, 0.012, 0, 0.3, 0); } return V3(0.08, tip ? 0.08 : 0.16, tip ? 0.13 : 0.08); },
  bottle(B, m) { B.cyl(m.bottle, 0.035, 0.035, 0.24, 0, 0.035, 0, { seg: 14, rz: Math.PI / 2 }); B.cyl(m.cap, 0.018, 0.018, 0.04, 0.14, 0.035, 0, { seg: 10, rz: Math.PI / 2 }); return V3(0.15, 0.035, 0.04); },
  shoe(B, m, rng) { const c = m.fabric[rng.int(0, 4)]; B.box(m.sole, 0.1, 0.025, 0.27, 0, 0.0125, 0); B.box(c, 0.09, 0.07, 0.19, 0, 0.06, -0.03); B.box(c, 0.08, 0.04, 0.08, 0, 0.045, 0.09); return V3(0.05, 0.05, 0.14); },
  sandal(B, m) { B.box(m.leather, 0.1, 0.018, 0.26, 0, 0.009, 0); B.box(m.leather, 0.1, 0.012, 0.02, 0, 0.03, 0.04); B.box(m.leather, 0.012, 0.03, 0.08, 0, 0.025, 0.07); return V3(0.05, 0.02, 0.13); },
  glasses(B, m) { for (const s of [-1, 1]) B.add(new THREE.TorusGeometry(0.024, 0.0025, 6, 18).translate(s * 0.03, 0.025, 0), m.frame, { uv: 'keep' }); B.box(m.frame, 0.014, 0.003, 0.003, 0, 0.03, 0); for (const s of [-1, 1]) B.box(m.frame, 0.003, 0.003, 0.13, s * 0.055, 0.01, -0.065, { rx: 0.2 }); return V3(0.06, 0.02, 0.07); },
  phone(B, m, rng, lit) { B.box(m.black, 0.072, 0.008, 0.15, 0, 0.004, 0); if (lit) B.add(new THREE.PlaneGeometry(0.066, 0.143).rotateX(-Math.PI / 2).translate(0, 0.0085, 0), m.screen, { uv: 'keep', cast: false }); return V3(0.036, 0.006, 0.075); },
  umbrella(B, m) { B.add(new THREE.CylinderGeometry(0.035, 0.01, 0.62, 10).rotateZ(Math.PI / 2).translate(0, 0.035, 0), m.umbrella, { uv: 'keep' }); B.cyl(m.handle, 0.012, 0.012, 0.18, -0.38, 0.03, 0, { seg: 8, rz: Math.PI / 2 }); B.add(new THREE.TorusGeometry(0.035, 0.011, 6, 12, Math.PI).rotateX(Math.PI / 2).translate(-0.47, 0.03, 0.035), m.handle, { uv: 'keep' }); return V3(0.38, 0.035, 0.05); },
  lanyard(B, m, rng) { let x = 0, z = 0, a = rng.f(0, 6.28); for (let i = 0; i < 14; i++) { const nx = x + Math.cos(a) * 0.04, nz = z + Math.sin(a) * 0.04; B.box(m.strap, 0.012, 0.004, 0.045, (x + nx) / 2, 0.002, (z + nz) / 2, { ry: -a + Math.PI / 2 }); x = nx; z = nz; a += rng.f(-0.5, 0.5); } B.add(new THREE.PlaneGeometry(0.055, 0.085).rotateX(-Math.PI / 2).translate(x, 0.005, z), m.card, { uv: 'keep', cast: false }); return V3(0.15, 0.01, 0.15); },
};
export function dropBelongings(S, rng, k) {
  if (k <= 0) return;
  const m = itemMats(S), XN = S.XN, PW = S.PW, hl = S.HL, dark = S.emergency || S.cfg.power === 'half';
  const free = (x, z, r) => S.B.colliders.every((c) => x < c.x0 - r || x > c.x1 + r || z < c.z0 - r || z > c.z1 + r);
  const kinds = ['backpack', 'laptopBag', 'tiffin', 'bottle', 'shoe', 'sandal', 'glasses', 'phone', 'umbrella', 'lanyard', 'shoe', 'bottle', 'phone', 'glasses'];
  const n = Math.round(4 + k * 14);
  for (let i = 0; i < n; i++) {
    const kind = kinds[i % kinds.length], x = rng.f(XN + 0.9, PW - 0.9), z = rng.f(-hl + 2, hl - 2); if (!free(x, z, 0.4)) continue;
    const g = new THREE.Group(), B = new Builder();
    const half = ITEMS[kind](B, m, rng, kind === 'phone' && dark && i % 2 === 0);
    B.finish(g);
    const inner = g; const outer = new THREE.Group(); outer.position.set(x, half.y, z); outer.rotation.y = rng.f(0, 6.28); inner.position.y = -half.y; outer.add(inner);
    if (kind === 'phone' && !(dark && i % 2 === 0)) inner.rotation.z = 0; // face down: only its back shows
    if (S.meshSolids) S.meshSolids(outer, 'soft'); // (as drawn: no box of air round it)
    new Prop(S, outer, { half, collider: false, mass: kind === 'backpack' || kind === 'laptopBag' ? 1.1 : 0.7, kind: 'luggage', color: 0x3a3a3a });
  }
  // scattered papers: a few sheets in a drift
  const papers = Math.round(k * 3);
  for (let j = 0; j < papers; j++) {
    const cx = rng.f(XN + 1.2, PW - 1.2), cz = rng.f(-hl + 3, hl - 3); const B = new Builder(), g = new THREE.Group();
    for (let i = 0; i < rng.int(4, 8); i++) B.add(new THREE.PlaneGeometry(0.21, 0.297).rotateX(-Math.PI / 2).rotateY(rng.f(0, 6.28)).translate(cx + rng.f(-0.7, 0.7), 0.003 + i * 0.0015, cz + rng.f(-0.7, 0.7)), m.paper, { uv: 'keep', cast: false });
    B.finish(g); for (const c of g.children) c.layers.set(LAYER_NOMIRROR); S.group.add(g);
  }
}

// ---------------------------------------------------------------- haze: soft glow under each lit strip, following its level
export function addHaze(S, k) {
  if (k <= 0) return null;
  const st = S.aqua.st, L = st.lights, A = L.across; if (!A) return null;
  const c = document.createElement('canvas'); c.width = 64; c.height = 256; const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 64, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 256);
  x.globalCompositeOperation = 'destination-in'; const g2 = x.createLinearGradient(0, 0, 0, 256); g2.addColorStop(0, 'rgba(0,0,0,0)'); g2.addColorStop(0.18, 'rgba(0,0,0,1)'); g2.addColorStop(0.82, 'rgba(0,0,0,1)'); g2.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g2; x.fillRect(0, 0, 64, 256);
  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: new THREE.Color(0.16, 0.16, 0.15).multiplyScalar(k), fog: false, side: THREE.DoubleSide });
  const recs = S.strips.filter((r) => r.row < 2), n = recs.length * 2;
  const geo = new THREE.PlaneGeometry(1, 1), im = new THREE.InstancedMesh(geo, mat, n); im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); im.frustumCulled = false; im.renderOrder = 6;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  recs.forEach((r, i) => { const len = Math.abs(r.pts[r.pts.length - 1].x - r.pts[0].x) + 0.4; for (let j = 0; j < 2; j++) { e.set(j ? 0 : Math.PI / 2, 0, Math.PI / 2); q.setFromEuler(e); m4.compose(V3(r.x, r.y - 0.28, r.z), q, V3(j ? 0.6 : 0.9, len, 1)); im.setMatrixAt(i * 2 + j, m4); } });
  im.layers.set(LAYER_NOMIRROR); S.group.add(im); S.disposables.push(mat, tex);
  return () => { // per frame: halo strength follows each strip's level
    const ic = im.instanceColor.array; recs.forEach((r, i) => { const v = r.dead ? 0 : L.get(r.row, r.i); for (let j = 0; j < 2; j++) { ic[(i * 2 + j) * 3] = ic[(i * 2 + j) * 3 + 1] = ic[(i * 2 + j) * 3 + 2] = v; } }); im.instanceColor.needsUpdate = true;
  };
}

// ---------------------------------------------------------------- standing water over a stretch of the floor
export function addWater(S, rng, k) {
  if (k <= 0) return null;
  const XN = S.XN, PW = S.PW, hl = S.HL, len = 2 * hl * Math.min(0.9, k), z0 = rng.f(-hl + 1, hl - 1 - len), z1 = z0 + len;
  // the pool's outline: overlapping ovals down the strip (ragged sides, rounded lobes at the ends), a few strays beyond the ends;
  // canvas x runs across the platform, y along it
  const W = 256, H = 1024, blobs = [], n = Math.max(12, Math.round(len / 0.9));
  for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, taper = Math.min(1, Math.min(t, 1 - t) * 9); blobs.push([W / 2 + rng.f(-26, 26), 34 + t * (H - 68) + rng.f(-8, 8), (62 + rng.f(0, 50)) * (0.55 + 0.45 * taper), 30 + rng.f(0, 26), rng.f(-0.35, 0.35)]); }
  for (let i = 0; i < 5; i++) { const end = i % 2 ? H - rng.f(4, 22) : rng.f(4, 22); blobs.push([rng.f(40, W - 40), end, rng.f(8, 22), rng.f(4, 9), rng.f(-0.6, 0.6)]); }
  const draw = (grow, blur) => {
    const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
    if (blur) x.filter = `blur(${blur}px)`; x.fillStyle = '#fff';
    for (const [u, v, rx, ry, a] of blobs) { x.beginPath(); x.ellipse(u, v, Math.max(1, rx + grow), Math.max(1, ry + grow * 0.65), a, 0, Math.PI * 2); x.fill(); }
    return c;
  };
  const wc = draw(0, 0), mc = draw(4.5, 2.2), wd = wc.getContext('2d').getImageData(0, 0, W, H).data;
  const alpha = new THREE.CanvasTexture(wc), margin = new THREE.CanvasTexture(mc); alpha.colorSpace = margin.colorSpace = THREE.NoColorSpace;
  // the water: a touch warmer and murkier than the stone (the colour step at the edge)
  const mat = lit(new THREE.MeshStandardMaterial({ color: 0x16130e, roughness: 0.02, metalness: 0, transparent: true, opacity: 0.88, alphaMap: alpha, depthWrite: false }), { mirror: 'floor', water: true, extraKey: 'water' });
  const geo = new THREE.PlaneGeometry(PW - XN - 0.2, len).rotateX(-Math.PI / 2).translate((XN + PW) / 2, 0.008, (z0 + z1) / 2);
  const mesh = new THREE.Mesh(geo, mat); mesh.layers.set(LAYER_NOMIRROR); mesh.renderOrder = 2; S.group.add(mesh);
  // and round it a thin band of wet stone, darker than the dry floor, fading out a hand's width from the water
  const wet = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.42, alphaMap: margin, depthWrite: false });
  const band = new THREE.Mesh(geo.clone().translate(0, -0.003, 0), wet); band.layers.set(LAYER_NOMIRROR); band.renderOrder = 1; S.group.add(band);
  S.disposables.push(mat, alpha, wet, margin, band.geometry);
  const rip = U.aqRip.value; let ri = 0; const last = new Map();
  S.inWater = (p) => { // inside the pool's outline
    const u = Math.floor((p.x - XN - 0.1) / (PW - XN - 0.2) * W), v = Math.floor((p.z - S.group.position.z - z0) / len * H); // (canvas row 0 is the z0 end: flipY and the plane's turn cancel)
    return u >= 0 && u < W && v >= 0 && v < H && wd[(v * W + u) * 4] > 127;
  };
  return (t, game) => { // rings where the player and zombies walk; time for the swell
    U.aqTime.value = t;
    const walkers = [game.player, ...game.horde.list.filter((z) => z.state === 'alive')];
    for (const w of walkers) {
      const p = w.pos; if (!S.inWater(p)) continue; const lp = last.get(w);
      if (!lp || Math.hypot(lp.x - p.x, lp.z - p.z) > 0.55) { last.set(w, { x: p.x, z: p.z }); const o = S.aqua.lights.origin; rip[ri].set(p.x - o.x, p.z - o.z, t, w === game.player ? 0.08 : 0.06); ri = (ri + 1) % rip.length; }
    }
  };
}
