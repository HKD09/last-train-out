// Visual effects: particles, tracers, decals, debris, shell casings, lingering fires, dust motes.
import * as THREE from 'three';
import * as SG from './signs.js';
import { clamp } from './util.js';

const VERT = `
  attribute vec4 aColor; attribute float aSize; uniform float uScale; varying vec4 vColor; varying float vFog; uniform float uFog;
  uniform float uLitOn, uAmb, uTorchI, uTorchC0, uTorchC1; uniform vec3 uTorchP, uTorchD; uniform vec4 uPools[4];
  // smoke, dust and blood puffs are lit by what is around them: the hall's level, emergency pools, the torch cone
  float litAt(vec3 p){
    float l = uAmb;
    for (int i = 0; i < 4; i++) { float d = length(p - uPools[i].xyz); l += uPools[i].w * clamp(1.0 - d / 5.0, 0.0, 1.0); }
    vec3 v = p - uTorchP; float d = length(v); float c = dot(v / max(d, 1e-3), uTorchD);
    l += uTorchI * smoothstep(uTorchC0, uTorchC1, c) / (1.0 + 0.04 * d * d);
    return l;
  }
  void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = min(aSize * uScale / max(0.05, -mv.z), 900.0); vColor = aColor; if (uLitOn > 0.5) vColor.rgb *= min(litAt(position), 1.6); float d = -mv.z; vFog = exp(-uFog * uFog * d * d); }`;
const FRAG = `
  uniform sampler2D uMap; varying vec4 vColor; varying float vFog; uniform float uAdd;
  void main(){ vec4 t = texture2D(uMap, gl_PointCoord); vec4 c = vec4(vColor.rgb, vColor.a * t.a); c.a *= mix(1.0, vFog, 0.7); if (uAdd > 0.5) { c.rgb *= c.a; c.a = 1.0; } if (c.a < 0.003 && uAdd < 0.5) discard; gl_FragColor = c; }`;

// shared lighting for unlit effects (set each frame by FX.update when the game provides game.light)
const LIT = { uLitOn: { value: 0 }, uAmb: { value: 1 }, uTorchI: { value: 0 }, uTorchC0: { value: 0.9 }, uTorchC1: { value: 0.97 }, uTorchP: { value: new THREE.Vector3() }, uTorchD: { value: new THREE.Vector3(0, 0, -1) }, uPools: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) } };
class Particles {
  constructor(cap, tex, additive) {
    this.cap = cap; this.n = 0;
    this.p = new Float32Array(cap * 3); this.c = new Float32Array(cap * 4); this.s = new Float32Array(cap);
    this.d = new Float32Array(cap * 12); // vx vy vz life max s0 s1 grav drag a0 fadeIn spare
    this.col0 = new Float32Array(cap * 3);
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('aColor', new THREE.BufferAttribute(this.c, 4)); g.setAttribute('aSize', new THREE.BufferAttribute(this.s, 1));
    this.mat = new THREE.ShaderMaterial({ uniforms: { uMap: { value: tex }, uScale: { value: 600 }, uFog: { value: 0.015 }, uAdd: { value: additive ? 1 : 0 }, ...LIT }, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: additive ? THREE.CustomBlending : THREE.NormalBlending });
    if (additive) { this.mat.blendSrc = THREE.OneFactor; this.mat.blendDst = THREE.OneFactor; this.mat.blendEquation = THREE.AddEquation; }
    this.mesh = new THREE.Points(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = additive ? 6 : 5;
  }
  add(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, grav = 0, drag = 0, fadeIn = 0) {
    let i = this.n; if (i >= this.cap) i = (Math.random() * this.cap) | 0; else this.n++;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
    const d = this.d, o = i * 12; d[o] = vx; d[o + 1] = vy; d[o + 2] = vz; d[o + 3] = life; d[o + 4] = life; d[o + 5] = s0; d[o + 6] = s1; d[o + 7] = grav; d[o + 8] = drag; d[o + 9] = a; d[o + 10] = fadeIn;
    this.col0[i * 3] = r; this.col0[i * 3 + 1] = g; this.col0[i * 3 + 2] = b;
  }
  update(dt, shiftZ = 0) {
    const d = this.d, p = this.p, c = this.c, s = this.s;
    for (let i = 0; i < this.n; i++) {
      const o = i * 12; d[o + 3] -= dt;
      if (d[o + 3] <= 0) { // swap-remove
        const l = --this.n; if (i !== l) { p.copyWithin(i * 3, l * 3, l * 3 + 3); d.copyWithin(o, l * 12, l * 12 + 12); this.col0.copyWithin(i * 3, l * 3, l * 3 + 3); } i--; continue;
      }
      const k = 1 - d[o + 3] / d[o + 4];
      d[o + 1] -= d[o + 7] * dt; const dr = Math.max(0, 1 - d[o + 8] * dt); d[o] *= dr; d[o + 1] *= dr; d[o + 2] *= dr;
      p[i * 3] += d[o] * dt; p[i * 3 + 1] += d[o + 1] * dt; p[i * 3 + 2] += d[o + 2] * dt + shiftZ;
      s[i] = d[o + 5] + (d[o + 6] - d[o + 5]) * (1 - (1 - k) * (1 - k));
      let a = d[o + 9] * (1 - k); if (d[o + 10] > 0) a *= Math.min(1, k / d[o + 10]);
      c[i * 4] = this.col0[i * 3]; c[i * 4 + 1] = this.col0[i * 3 + 1]; c[i * 4 + 2] = this.col0[i * 3 + 2]; c[i * 4 + 3] = a;
    }
    this.geo.setDrawRange(0, this.n);
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.aColor.needsUpdate = true; this.geo.attributes.aSize.needsUpdate = true;
  }
}

// A growing batch of decal quads that lives under a parent (a station or a train car).
class DecalBatch {
  constructor(parent, mat, cap) {
    this.cap = cap; this.i = 0;
    this.pos = new Float32Array(cap * 12); this.nor = new Float32Array(cap * 12); this.uv = new Float32Array(cap * 8);
    const idx = new Uint16Array(cap * 6); for (let k = 0; k < cap; k++) idx.set([k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3], k * 6);
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.renderOrder = 1; parent.add(this.mesh);
  }
  add(p, n, size, rot, uvr) { const k = this.i % this.cap; this.i++; this.set(k, p, n, size, rot, uvr); return k; }
  set(k, p, n, size, rot, uvr) {
    _t.set(0, 1, 0); if (Math.abs(n.y) > 0.9) _t.set(1, 0, 0);
    _u.crossVectors(_t, n).normalize(); _v.crossVectors(n, _u);
    const c = Math.cos(rot), s = Math.sin(rot), h = size / 2;
    _a.copy(_u).multiplyScalar(c).addScaledVector(_v, s); _b.copy(_v).multiplyScalar(c).addScaledVector(_u, -s);
    const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]], uvs = [[uvr[0], uvr[1]], [uvr[2], uvr[1]], [uvr[2], uvr[3]], [uvr[0], uvr[3]]];
    for (let q = 0; q < 4; q++) {
      const o = k * 12 + q * 3;
      this.pos[o] = p.x + (_a.x * cs[q][0] + _b.x * cs[q][1]) * h + n.x * 0.006; this.pos[o + 1] = p.y + (_a.y * cs[q][0] + _b.y * cs[q][1]) * h + n.y * 0.006; this.pos[o + 2] = p.z + (_a.z * cs[q][0] + _b.z * cs[q][1]) * h + n.z * 0.006;
      this.nor[o] = n.x; this.nor[o + 1] = n.y; this.nor[o + 2] = n.z; this.uv[k * 8 + q * 2] = uvs[q][0]; this.uv[k * 8 + q * 2 + 1] = uvs[q][1];
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.normal.needsUpdate = true; this.geo.attributes.uv.needsUpdate = true;
  }
  // collapse every decal whose centre lies within r of p (the surface under it has gone)
  clearNear(p, r) {
    const n = Math.min(this.i, this.cap), a = this.pos; let any = false;
    for (let k = 0; k < n; k++) { const o = k * 12; const cx = (a[o] + a[o + 6]) / 2, cy = (a[o + 1] + a[o + 7]) / 2, cz = (a[o + 2] + a[o + 8]) / 2; if (Math.hypot(cx - p.x, cy - p.y, cz - p.z) < r) { for (let q = 0; q < 4; q++) { a[o + q * 3] = cx; a[o + q * 3 + 1] = cy; a[o + q * 3 + 2] = cz; } any = true; } }
    if (any) this.geo.attributes.position.needsUpdate = true;
  }
}
const _q2 = new THREE.Vector3(), _t = new THREE.Vector3(), _u = new THREE.Vector3(), _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
export const CELL = (i, j) => [i / 4, 1 - (j + 1) / 4, (i + 1) / 4, 1 - j / 4];

export class FX {
  constructor(game) {
    this.game = game; const lib = game.lib, scene = game.gfx.scene;
    const glow = lib.get('fx:glow', () => lib.tex(SG.glowTex(128), { repeat: false }), true);
    const smoke = lib.get('fx:smoke', () => lib.tex(SG.smokeTex(128), { repeat: false }), true);
    this.add = new Particles(1400, glow, true); this.alpha = new Particles(900, smoke, false);
    this.add.mat.uniforms = { ...this.add.mat.uniforms, uLitOn: { value: 0 } }; // sparks, fire, flashes give their own light
    scene.add(this.alpha.mesh, this.add.mesh);
    // tracers
    const tg = new THREE.BufferGeometry(); // two crossed quads along +Z, unit length
    tg.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 0, 1, -0.5, 0, 1, 0, -0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1], 3));
    tg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1], 2)); tg.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    const tt = lib.get('fx:tracer', () => { const k = document.createElement('canvas'); k.width = 32; k.height = 64; const c = k.getContext('2d'); const g = c.createLinearGradient(0, 0, 32, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 32, 64); c.globalCompositeOperation = 'destination-in'; const g2 = c.createLinearGradient(0, 0, 0, 64); g2.addColorStop(0, 'rgba(0,0,0,1)'); g2.addColorStop(1, 'rgba(0,0,0,0.15)'); c.fillStyle = g2; c.fillRect(0, 0, 32, 64); return lib.tex(k, { repeat: false }); }, true);
    this.tracers = [];
    for (let i = 0; i < 28; i++) { const m = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ map: tt, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })); m.visible = false; m.frustumCulled = false; m.renderOrder = 7; scene.add(m); this.tracers.push({ m, t: 0, life: 0, from: new THREE.Vector3(), to: new THREE.Vector3(), w: 0.03 }); }
    this.tracerI = 0;
    // shell casings
    this.shells = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.006, 0.006, 0.022, 6), new THREE.MeshStandardMaterial({ color: 0xc9a23c, metalness: 0.85, roughness: 0.35 }), 48);
    this.shells.material.color.set(0xffffff); this.shells.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(48 * 3).fill(1), 3);
    this.shells.frustumCulled = false; this.shells.count = 48; scene.add(this.shells);
    // dropped magazines
    this.mags = []; for (let i = 0; i < 6; i++) { const mm = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.11, 0.032), new THREE.MeshStandardMaterial({ color: 0x2c2f33, metalness: 0.7, roughness: 0.45 })); mm.visible = false; mm.castShadow = true; scene.add(mm); this.mags.push({ m: mm, v: new THREE.Vector3(), w: new THREE.Vector3(), t: 0, on: false }); } this.magI = 0; this.shellD = []; for (let i = 0; i < 48; i++) { this.shellD.push({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), t: 0, big: 1 }); _m.makeScale(0, 0, 0); this.shells.setMatrixAt(i, _m); } this.shellI = 0;
    // dust motes floating around the player
    const mn = 260, mp = new Float32Array(mn * 3); for (let i = 0; i < mn * 3; i++) mp[i] = (Math.random() - 0.5) * 14;
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.BufferAttribute(mp, 3));
    this.motes = new THREE.Points(mg, new THREE.PointsMaterial({ map: glow, size: 0.035, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, color: 0xcfd8dc, fog: false })); this.motes.frustumCulled = false; scene.add(this.motes);
    this.moteCol = null; // per-mote light, made on first use when the game reports light levels (game.light)
    // dust caught in the torch beam: fine pinpoints that live only inside the cone (Aqua Line, where the game reports light)
    const bn = 900, bp = new Float32Array(bn * 3).fill(-999), bc = new Float32Array(bn * 3), bgm = new THREE.BufferGeometry();
    bgm.setAttribute('position', new THREE.BufferAttribute(bp, 3)); bgm.setAttribute('color', new THREE.BufferAttribute(bc, 3));
    this.beam = new THREE.Points(bgm, new THREE.PointsMaterial({ map: glow, size: 0.008, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, vertexColors: true, fog: false }));
    this.beam.frustumCulled = false; this.beam.visible = false; scene.add(this.beam); this.beamAge = new Float32Array(bn).fill(-1); this.beamV = new Float32Array(bn * 3);
    this.fires = []; this.emitters = []; this.debris = null; this.batches = new Map(); this.muzzleT = 0; this.blastT = 0; this.blastI = 0;
    this.scorchMat = null;
  }
  // ---- station-bound things (debris, decal batches) are created per station and die with it
  setStation(S) {
    this.debris = null; this.fires.length = 0; this.emitters.length = 0;
    // decal batches on a stop that has been left go with it (kept here, they held the whole old stop in memory, its signs' canvases and all)
    for (const [k, b] of this.batches) { let o = b.mesh; while (o.parent) o = o.parent; if (o !== this.game.scene) { b.geo.dispose(); this.batches.delete(k); } }
    if (!S) return;
    const mk = (geo, cap, o = {}) => { const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, ...o }), cap); mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true; S.group.add(mesh); return { mesh, cap, n: 0, i: 0 }; }; // (drawn once there is something in it: an empty set still cost a draw in every pass)
    this.debris = { S, active: [], sets: { chunk: mk(new THREE.DodecahedronGeometry(1, 0), S.aqua ? 900 : 640), can: mk(new THREE.CylinderGeometry(0.5, 0.5, 1, 8), 48, { roughness: 0.35, metalness: 0.6 }), plank: mk(new THREE.BoxGeometry(1, 1, 1), S.aqua ? 240 : 96, { roughness: 0.8 }), bead: mk(new THREE.BoxGeometry(1, 1, 1), 420, { roughness: 0.12, metalness: 0.1 }) } };
    if (S.aqua) this.debris.sets.chip = mk(new THREE.DodecahedronGeometry(1, 0), 360); // (Aqua Line: bullet chips)
  }
  batch(parent, kind) {
    const key = parent.uuid + kind; let b = this.batches.get(key);
    if (!b || b.mesh.parent !== parent) {
      const DM = this.game.decalMats;
      if (kind === 'scorch' && !this.scorchMat) { const t = this.game.lib.get('fx:scorch', () => this.game.lib.tex(SG.scorchTex(), { repeat: false }), true); this.scorchMat = new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, roughness: 1 }); }
      b = new DecalBatch(parent, kind === 'scorch' ? this.scorchMat : DM.atlas, kind === 'scorch' ? 24 : parent.userData.prop ? 28 : this.game.aquaPatch ? 480 : 260); this.batches.set(key, b); // (the Aqua Line's marks are small: more of them)
      if (this.game.aquaPatch) { this.game.aquaPatch(b.mesh); b.mesh.layers.set(kind.startsWith('atlasW') ? 0 : 1); if (kind.endsWith('B')) b.mesh.renderOrder = 1; } // lit like the rest; floor marks not doubled in the floor mirror, wall marks shown in it; blood (…B) drawn over the bullet marks it lands on
    }
    return b;
  }
  // world-space point/normal; parent is the group the surface belongs to
  decal(parent, wp, wn, size, cell, rot = Math.random() * 6.28, blood = false) {
    const p = parent.worldToLocal(_p.copy(wp)), aq = !!this.game.aquaPatch;
    this.batch(parent, (aq && Math.abs(wn.y) < 0.7 ? 'atlasW' : 'atlas') + (aq && blood ? 'B' : '')).add(p, wn, size, rot, CELL(cell[0], cell[1]));
  }
  // the spatter cells have their strike a third of the way along +u: each is placed so the strike sits on the point hit
  spatAt(parent, wp, wn, size, cell, rot) {
    _t.set(0, 1, 0); if (Math.abs(wn.y) > 0.9) _t.set(1, 0, 0); _u.crossVectors(_t, wn).normalize(); _v.crossVectors(wn, _u);
    const c = Math.cos(rot), s = Math.sin(rot), off = size * 0.32; _q2.copy(wp).addScaledVector(_u, c * off).addScaledVector(_v, s * off);
    this.decal(parent, _q2, wn, size, cell, rot, true);
  }
  // turned the way the round went along the surface; hit head-on, the blood still goes mostly one way (down a wall, a
  // little to one side), never a ring round the strike
  decalAlong(parent, wp, wn, size, cell, dir, turn = 0) {
    _t.set(0, 1, 0); if (Math.abs(wn.y) > 0.9) _t.set(1, 0, 0); _u.crossVectors(_t, wn).normalize(); _v.crossVectors(wn, _u);
    const dn = dir.dot(wn); let px = dir.x - wn.x * dn, py = dir.y - wn.y * dn, pz = dir.z - wn.z * dn; const pl = Math.hypot(px, py, pz);
    if (pl < 0.45) { // head-on: down the surface (gravity: world down along a wall; none on the floor), plus a random side
      const k = (0.45 - pl) / 0.45, wall = Math.abs(wn.y) < 0.7 ? 0.7 : 0, a = Math.random() * 6.28, cu = Math.cos(a) * 0.4, cv = Math.sin(a) * 0.4;
      px += k * (wall * wn.x * wn.y + cu * _u.x + cv * _v.x); py += k * (wall * (wn.y * wn.y - 1) + cu * _u.y + cv * _v.y); pz += k * (wall * wn.z * wn.y + cu * _u.z + cv * _v.z);
    }
    this.spatAt(parent, wp, wn, size, cell, Math.atan2(px * _v.x + py * _v.y + pz * _v.z, px * _u.x + py * _u.y + pz * _u.z) + turn);
  }
  // blood running down a wall from a strike (row 2, cell 3): +u turned to point down the surface
  runs(parent, wp, wn, size) {
    _t.set(0, 1, 0); _u.crossVectors(_t, wn).normalize(); _v.crossVectors(wn, _u);
    this.spatAt(parent, wp, wn, size, [3, 2], Math.atan2(-_v.y, -_u.y) + (Math.random() - 0.5) * 0.12);
  }
  // a pool that spreads from a wound over a few seconds (floor decal grown in place), then stays
  pool(parent, wp, size, cell, secs = 5) {
    const p = parent.worldToLocal(_p.copy(wp)).clone(), n = new THREE.Vector3(0, 1, 0), b = this.batch(parent, this.game.aquaPatch ? 'atlasB' : 'atlas'), rot = Math.random() * 6.28, uvr = CELL(cell[0], cell[1]);
    const k = b.add(p, n, size * 0.18, rot, uvr); (this.pools ||= []).push({ b, k, i: b.i, p, n, size, rot, uvr, t: 0, secs });
  }
  updatePools(dt) {
    if (!this.pools || !this.pools.length) return;
    for (let j = this.pools.length - 1; j >= 0; j--) {
      const q = this.pools[j]; q.t += dt; const u = Math.min(1, q.t / q.secs), k = 1 - Math.pow(1 - u, 2.2);
      if (q.b.i - q.i >= q.b.cap || !q.b.mesh.parent) { this.pools.splice(j, 1); continue; } // (its slot was reused, or the stop has gone)
      q.b.set(q.k, q.p, q.n, q.size * (0.18 + 0.82 * k), q.rot, q.uvr); if (u >= 1) this.pools.splice(j, 1);
    }
  }
  clearDecals(parent, localPoint, r) { for (const k of ['atlas', 'atlasW', 'atlasB', 'atlasWB']) { const b = this.batches.get(parent.uuid + k); if (b && b.mesh.parent === parent) b.clearNear(localPoint, r); } }
  scorch(parent, wp, wn, size) { const p = parent.worldToLocal(_p.copy(wp)); this.batch(parent, 'scorch').add(p, wn, size, Math.random() * 6.28, [0, 0, 1, 1]); }

  tracer(from, to, color = 0xffd9a0, w = 0.028, life = 0.11) {
    const t = this.tracers[this.tracerI++ % this.tracers.length]; t.from.copy(from); t.to.copy(to); t.t = 0; t.life = life; t.w = w; t.m.material.color.setHex(color); t.m.visible = true;
  }
  dropMag(p, v, big = 1) { const d = this.mags[this.magI++ % this.mags.length]; d.on = true; d.rest = false; d.t = 0; d.m.visible = true; d.m.position.copy(p); d.m.scale.set(1, big, big > 1 ? 1.7 : 1); d.v.copy(v); d.w.set(rnd(4), rnd(2), rnd(4)); d.hit = false; }
  shell(p, v, big = 1, kind = 0) { const k = this.shellI % 48; const s = this.shellD[this.shellI++ % 48]; s.on = true; if (kind) this.shells.instanceColor.setXYZ(k, 0.75, 0.08, 0.06); else this.shells.instanceColor.setXYZ(k, 0.79, 0.64, 0.24); this.shells.instanceColor.needsUpdate = true; s.p.copy(p); s.v.copy(v); s.w.set(Math.random() * 20, Math.random() * 20, Math.random() * 20); s.t = 0; s.big = big; s.hit = false; }
  muzzle(p, dir, size = 1, color = [1, 0.75, 0.4]) {
    const L = this.game.gfx.lights.fx[0]; L.position.copy(p).addScaledVector(dir, 1.2); L.position.y += 0.25; L.color.setRGB(color[0], color[1], color[2]); L.intensity = 16 * size; L.distance = 16; this.muzzleT = 0.06;
    for (let i = 0; i < 5; i++) this.add.add(p.x, p.y, p.z, dir.x * 6 + rnd(2), dir.y * 6 + rnd(2), dir.z * 6 + rnd(2), 0.06 + Math.random() * 0.05, 0.12 * size, 0.02, color[0] * 2, color[1] * 2, color[2] * 2, 1, 0, 4);
    this.alpha.add(p.x + dir.x * 0.2, p.y + dir.y * 0.2, p.z + dir.z * 0.2, dir.x * 1.2, dir.y * 1.2 + 0.3, dir.z * 1.2, 0.7, 0.08, 0.5 * size, 0.6, 0.6, 0.6, 0.22, -0.3, 1.5);
  }
  impact(p, n, surf) {
    if (surf === 'metal') { for (let i = 0; i < 9; i++) this.add.add(p.x, p.y, p.z, n.x * 4 + rnd(4), n.y * 4 + rnd(4) + 1, n.z * 4 + rnd(4), 0.2 + Math.random() * 0.35, 0.05, 0.015, 3, 2.1, 0.9, 1, 9, 1); }
    else if (surf === 'glass') { for (let i = 0; i < 6; i++) this.add.add(p.x, p.y, p.z, n.x * 2 + rnd(2), n.y * 2 + rnd(2), n.z * 2 + rnd(2), 0.3, 0.035, 0.01, 1.4, 1.7, 1.9, 0.9, 9, 1); }
    else if (surf === 'soft') { this.alpha.add(p.x, p.y, p.z, n.x * 0.6, n.y * 0.6 + 0.2, n.z * 0.6, 0.5, 0.06, 0.3, 0.35, 0.33, 0.3, 0.4, 0, 2); }
    else {
      for (let i = 0; i < 3; i++) this.alpha.add(p.x, p.y, p.z, n.x * (1 + i) * 0.7 + rnd(0.4), n.y * (1 + i) * 0.7 + rnd(0.4) + 0.2, n.z * (1 + i) * 0.7 + rnd(0.4), 0.7 + Math.random() * 0.5, 0.06, 0.55, 0.62, 0.6, 0.56, 0.45, -0.1, 2.2);
      for (let i = 0; i < 4; i++) this.add.add(p.x, p.y, p.z, n.x * 3 + rnd(3), n.y * 3 + rnd(3), n.z * 3 + rnd(3), 0.12 + Math.random() * 0.15, 0.035, 0.01, 2.5, 1.8, 0.8, 1, 9, 1);
    }
  }
  blood(p, dir, amount = 1) {
    if (this.game.aquaPatch) { // Aqua Line: a quick mist that hangs a moment and heavy drops that fall, both mostly the way the round went
      const A = this.alpha, m = Math.round(14 * amount), h = Math.round(9 * amount);
      for (let i = 0; i < m; i++) { const sp = 0.9 + Math.random() * 2.4, back = i < 4 ? -0.45 : 1; A.add(p.x, p.y, p.z, dir.x * sp * back + rnd(0.9), dir.y * sp * back + rnd(0.7) + 0.15, dir.z * sp * back + rnd(0.9), 0.18 + Math.random() * 0.2, 0.04, 0.13 + Math.random() * 0.13, 0.3, 0.012, 0.015, 0.55 + Math.random() * 0.25, 1.5, 6); }
      for (let i = 0; i < h; i++) { const sp = 2.5 + Math.random() * 4; A.add(p.x, p.y, p.z, dir.x * sp + rnd(1.3), dir.y * sp + rnd(1) + 0.9, dir.z * sp + rnd(1.3), 0.35 + Math.random() * 0.3, 0.02 + Math.random() * 0.015, 0.016, 0.26, 0.004, 0.008, 1, 9.8, 0.4); }
      return;
    }
    for (let i = 0; i < 7 * amount; i++) this.alpha.add(p.x, p.y, p.z, dir.x * 2.2 + rnd(1.6), dir.y * 2.2 + rnd(1.6) + 0.8, dir.z * 2.2 + rnd(1.6), 0.35 + Math.random() * 0.4, 0.05, 0.16 + Math.random() * 0.14, 0.33, 0.01, 0.01, 0.95, 7, 1);
    this.alpha.add(p.x, p.y, p.z, dir.x * 0.8, 0.3, dir.z * 0.8, 0.5, 0.1, 0.5, 0.3, 0.02, 0.02, 0.5, 0, 2);
  }
  glassBurst(p, n, w, h) {
    for (let i = 0; i < 46; i++) { const u = rnd(w), v = rnd(h); _t.set(0, 1, 0); _u.crossVectors(_t, n).normalize(); const x = p.x + _u.x * u * 0.5, y = p.y + v * 0.5, z = p.z + _u.z * u * 0.5; const s = (Math.random() > 0.5 ? 1 : -1) * (1 + Math.random() * 3); this.add.add(x, y, z, n.x * s + rnd(1.5), rnd(2) + 1, n.z * s + rnd(1.5), 0.6 + Math.random() * 0.7, 0.05, 0.02, 1.2, 1.5, 1.6, 0.9, 11, 0.3); }
  }
  // Aqua Line: the smoke and dust of a rocket as a cloud that billows and rolls, mid grey, taking the hall's light (the alpha
  // particles are lit by it), many puffs of different sizes coming in one after another, thinning out over several seconds;
  // not a few large bright puffs that read as a flat white blob in a lit hall
  blastCloud(p) {
    const S = this.alpha;
    for (let i = 0; i < 12; i++) { const d = rdir(); const sp = 1.2 + Math.random() * 3; S.add(p.x + d.x * 0.4, p.y + d.y * 0.3, p.z + d.z * 0.4, d.x * sp, Math.abs(d.y) * sp + 0.9, d.z * sp, 1.6 + Math.random() * 1.6, 0.6, 2.2 + Math.random() * 1.2, 0.06, 0.055, 0.05, 0.6, -0.35, 1.8, 0.08); } // the charge's own black smoke, short
    for (let i = 0; i < 30; i++) { const d = rdir(), sp = 0.7 + Math.random() * 2.8, gy = 0.27 + Math.random() * 0.1; S.add(p.x + d.x * 0.45, Math.max(0.25, p.y + d.y * 0.35), p.z + d.z * 0.45, d.x * sp, Math.abs(d.y) * sp * 0.5 + 0.25, d.z * sp, 4 + Math.random() * 5, 0.3 + Math.random() * 0.45, 1.5 + Math.random() * 1.9, gy, gy * 0.96, gy * 0.9, 0.17 + Math.random() * 0.13, -0.1, 1.9, 0.1 + Math.random() * 0.35); } // the billow
    for (let i = 0; i < 10; i++) { const a = i / 10 * 6.283 + Math.random() * 0.4, sp = 2.6 + Math.random() * 2.2; S.add(p.x, 0.22, p.z, Math.cos(a) * sp, 0.12, Math.sin(a) * sp, 2.5 + Math.random() * 2, 0.45, 2.2, 0.3, 0.29, 0.27, 0.16, 0, 2.2, 0.06); } // rolling along the floor
    this.emitter('dust2', p, 2.5);
  }
  explosion(p) {
    const A = this.add, S = this.alpha, aq = !!this.game.aquaPatch; // (the old game's draws stay in their old order)
    A.add(p.x, p.y, p.z, 0, 0, 0, 0.14, 9, 2, 5, 3.6, 2, 1);
    for (let i = 0; i < 16; i++) { const d = rdir(); const sp = 3 + Math.random() * 6; A.add(p.x + d.x * 0.3, p.y + d.y * 0.3, p.z + d.z * 0.3, d.x * sp, Math.abs(d.y) * sp * 0.8 + 1.5, d.z * sp, 0.32 + Math.random() * 0.4, 1.0, 2.6 + Math.random() * 1.5, 3.2, 1.4 + Math.random() * 0.8, 0.25, 0.95, -1.5, 3.2); }
    if (!aq) for (let i = 0; i < 16; i++) { const d = rdir(); const sp = 1.5 + Math.random() * 4; S.add(p.x + d.x * 0.5, p.y + d.y * 0.4, p.z + d.z * 0.5, d.x * sp, Math.abs(d.y) * sp + 1.2, d.z * sp, 2.2 + Math.random() * 2.2, 1.2, 4 + Math.random() * 2.5, 0.09, 0.085, 0.08, 0.75, -0.5, 1.6, 0.12); }
    for (let i = 0; i < 60; i++) { const d = rdir(); const sp = 6 + Math.random() * 16; A.add(p.x, p.y, p.z, d.x * sp, Math.abs(d.y) * sp + 2, d.z * sp, 0.5 + Math.random() * 0.9, 0.07, 0.02, 3.5, 2 + Math.random(), 0.6, 1, 13, 0.6); }
    if (aq) this.blastCloud(p); else { for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; S.add(p.x, p.y + 0.2, p.z, Math.cos(a) * 7, 0.4, Math.sin(a) * 7, 1.2, 0.8, 3.2, 0.5, 0.48, 0.44, 0.4, 0, 3.4); } this.dust(p, 14, 2.6, 0.42); this.emitter('dust', p, 3.5); }
    const L = this.game.gfx.lights.fx[1]; L.position.copy(p); L.position.y += 0.6; L.color.setRGB(1, 0.62, 0.3); this.blastI = 900; L.intensity = 900; L.distance = 34; this.blastT = 0.7;
    this.fires.push({ p: p.clone(), t: 9 + Math.random() * 6, acc: 0 }); if (this.fires.length > 5) this.fires.shift();
  }
  // a bloater bursting: a yellow-green cloud and a spray of muck
  gasBurst(p) {
    for (let i = 0; i < 18; i++) { const d = rdir(); const sp = 1 + Math.random() * 3.5; this.alpha.add(p.x + d.x * 0.3, p.y + d.y * 0.3, p.z + d.z * 0.3, d.x * sp, Math.abs(d.y) * sp * 0.6 + 0.4, d.z * sp, 2.4 + Math.random() * 2, 0.7, 3 + Math.random() * 1.6, 0.45, 0.58, 0.16, 0.6, -0.05, 1.8, 0.08); }
    for (let i = 0; i < 40; i++) { const d = rdir(); const sp = 3 + Math.random() * 7; this.alpha.add(p.x, p.y, p.z, d.x * sp, Math.abs(d.y) * sp + 1, d.z * sp, 0.5 + Math.random() * 0.6, 0.07, 0.2, 0.3, 0.36, 0.05, 0.95, 9, 0.8); }
    for (let i = 0; i < 12; i++) { const d = rdir(); this.alpha.add(p.x, p.y, p.z, d.x * 3, Math.abs(d.y) * 3 + 1, d.z * 3, 0.5, 0.08, 0.22, 0.33, 0.02, 0.02, 0.9, 8, 1); }
  }
  backblast(p, dir) { for (let i = 0; i < 10; i++) this.alpha.add(p.x, p.y, p.z, -dir.x * (3 + i) + rnd(1.5), -dir.y * 3 + rnd(1.5) + 0.5, -dir.z * (3 + i) + rnd(1.5), 0.9 + Math.random() * 0.8, 0.3, 1.6, 0.75, 0.73, 0.7, 0.35, -0.2, 2.6); }
  rocketTrail(p, v) { this.alpha.add(p.x + rnd(0.05), p.y + rnd(0.05), p.z + rnd(0.05), rnd(0.4), rnd(0.4) + 0.2, rnd(0.4), 1.1 + Math.random() * 0.8, 0.14, 0.9, 0.78, 0.76, 0.72, 0.4, -0.15, 1); this.add.add(p.x, p.y, p.z, -v.x * 0.05, -v.y * 0.05, -v.z * 0.05, 0.09, 0.55, 0.1, 3.4, 2.0, 0.7, 1); }
  // rubble thrown out of a blast or chipped off by bullets; settles and stays for as long as the station does
  rubble(localPos, normal, color, count = 1, power = 5, size = 1) {
    for (let i = 0; i < count; i++) {
      const s = (0.035 + Math.random() * Math.random() * 0.13) * size;
      const face = Math.random() < 0.35; // most of what comes off a wall is the grey bed behind the glaze
      this.piece('chunk', localPos, normal, power, _s.set(s * (0.7 + Math.random()), s * (0.4 + Math.random() * 0.6), s * (0.7 + Math.random())), face ? color : _grey, face ? 0.5 + Math.random() * 0.35 : 0.6 + Math.random() * 0.6);
    }
  }
  // stone chips knocked out by a round (Aqua Line): a few grains of the surface's colour, skittering off
  chips(localPos, normal, color, count = 3) {
    if (!this.debris || !this.debris.sets.chip) return;
    for (let i = 0; i < count; i++) { const s = 0.003 + Math.random() * Math.random() * 0.011; this.piece('chip', localPos, normal, 1.6 + Math.random() * 1.8, _s.set(s * (0.7 + Math.random() * 0.6), s * (0.45 + Math.random() * 0.4), s * (0.7 + Math.random() * 0.6)), color, 0.85 + Math.random() * 0.25); } // (3 mm to 2 cm: grit, not stones)
  }
  // toughened glass crumbling into small cubes: a spray out of the frame and a heap that settles at its foot
  beads(localPos, normal, w = 1.5, h = 2) {
    const c = _col.setRGB(0.55, 0.66, 0.64);
    for (let i = 0; i < 70; i++) { _p.copy(localPos); _p.y += (Math.random() - 0.5) * h * 0.8; _p.z += (Math.random() - 0.5) * w * 0.9; const s = 0.008 + Math.random() * 0.012; this.piece('bead', _p, normal, 0.6 + Math.random() * 2.2, _s.set(s, s * 0.8, s), c, 0.8 + Math.random() * 0.5, i % 9 === 0 ? 'hit_glass' : null); }
  }
  // drink cans tumbling out of a machine
  cans(localPos, normal, count = 8) {
    const cols = [[0.75, 0.1, 0.08], [0.1, 0.35, 0.75], [0.15, 0.55, 0.25], [0.85, 0.65, 0.1], [0.8, 0.8, 0.82]];
    for (let i = 0; i < count; i++) { const c = cols[(Math.random() * cols.length) | 0]; _col.setRGB(c[0], c[1], c[2]); _p.copy(localPos); _p.y += (Math.random() - 0.5) * 0.9; this.piece('can', _p, normal, 2.6, _s.set(0.066, 0.12, 0.066), _col, 1, 'can_clatter'); }
  }
  // splintered boards
  planks(localPos, normal, color, count = 4, len = 0.6) {
    for (let i = 0; i < count; i++) { const l = len * (0.3 + Math.random() * 0.8); this.piece('plank', localPos, normal, 3.2, _s.set(l, 0.03 + Math.random() * 0.02, 0.05 + Math.random() * 0.04), color, 0.7 + Math.random() * 0.4); }
  }
  // sheets of paper / scraps
  scraps(localPos, normal, color, count = 6, size = 0.18) {
    for (let i = 0; i < count; i++) { const l = size * (0.4 + Math.random()); this.piece('plank', localPos, normal, 1.6, _s.set(l, 0.004, l * (0.5 + Math.random() * 0.6)), color, 0.8 + Math.random() * 0.3, null, 3.5); }
  }
  piece(kind, localPos, normal, power, scale, color, shade = 1, snd = null, grav = 11) {
    const D = this.debris; if (!D) return; const set = D.sets[kind];
    const k = set.i % set.cap; set.i++; set.n = Math.min(set.cap, set.n + 1); set.mesh.count = set.n; set.mesh.visible = true;
    const o = { set, k, snd, grav, p: localPos.clone().addScaledVector(normal, 0.08), v: new THREE.Vector3(normal.x * power * Math.random() + rnd(power * 0.7), normal.y * power * Math.random() + Math.random() * power * 0.8, normal.z * power * Math.random() + rnd(power * 0.7)), r: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6), w: new THREE.Vector3(rnd(12), rnd(12), rnd(12)), s: scale.clone(), t: 0 };
    set.mesh.instanceColor.setXYZ(k, color.r * shade, color.g * shade, color.b * shade); set.mesh.instanceColor.needsUpdate = true;
    D.active = D.active.filter((a) => a.set !== set || a.k !== k); D.active.push(o); if (D.resting) D.resting = D.resting.filter((r) => r.o.set !== set || r.o.k !== k);
  }
  // something that keeps giving off particles for a while: 'spark' (broken electrics), 'gas' (a punctured extinguisher), 'dust'
  emitter(kind, worldPos, secs, dir = null) { this.emitters.push({ kind, p: worldPos.clone(), t: secs, acc: 0, d: dir ? dir.clone() : new THREE.Vector3(0, 1, 0) }); if (this.emitters.length > 10) this.emitters.shift(); }
  sparks(p, n = 10, power = 3) { for (let i = 0; i < n; i++) this.add.add(p.x, p.y, p.z, rnd(power), Math.random() * power, rnd(power), 0.25 + Math.random() * 0.5, 0.045, 0.012, 2.6, 2.4, 1.6, 1, 9, 0.6); }
  dust(p, n = 6, size = 1, col = 0.6) { for (let i = 0; i < n; i++) this.alpha.add(p.x + rnd(0.2 * size), p.y + rnd(0.2 * size), p.z + rnd(0.2 * size), rnd(0.9), Math.random() * 0.8, rnd(0.9), 1.4 + Math.random() * 1.6, 0.2 * size, 1.4 * size, col, col * 0.97, col * 0.92, 0.32, -0.05, 1.6, 0.1); }
  update(dt, t, cam, shiftZ = 0) {
    const g = this.game, h = g.gfx.renderer.domElement.height; this.updatePools(dt);
    const sc = h * 0.5 / Math.tan(cam.fov * Math.PI / 360); this.add.mat.uniforms.uScale.value = sc; this.alpha.mat.uniforms.uScale.value = sc;
    const fd = g.gfx.scene.fog.density; this.add.mat.uniforms.uFog.value = fd; this.alpha.mat.uniforms.uFog.value = fd;
    // lingering fires
    for (const f of this.fires) {
      f.t -= dt; f.acc += dt; f.p.z += shiftZ; const k = clamp(f.t / 4, 0, 1);
      while (f.acc > 0.045) { f.acc -= 0.045; if (f.t <= 0) break; this.add.add(f.p.x + rnd(0.5), f.p.y + 0.05, f.p.z + rnd(0.5), rnd(0.3), 0.9 + Math.random() * 1.2, rnd(0.3), 0.35 + Math.random() * 0.35, 0.5 * k + 0.12, 0.05, 3, 1.2 + Math.random() * 0.8, 0.2, 0.7, -0.6, 0.5, 0.2); if (Math.random() < 0.35) this.alpha.add(f.p.x + rnd(0.4), f.p.y + 0.6, f.p.z + rnd(0.4), rnd(0.2), 1 + Math.random(), rnd(0.2), 2.5, 0.4, 1.8, 0.07, 0.07, 0.07, 0.32 * k, -0.2, 0.4, 0.2); if (Math.random() < 0.12) this.add.add(f.p.x + rnd(0.4), f.p.y + 0.2, f.p.z + rnd(0.4), rnd(1), 1.5 + Math.random() * 2, rnd(1), 1.2, 0.04, 0.01, 3, 1.5, 0.4, 1, -0.5, 0.8); }
    }
    while (this.fires.length && this.fires[0].t <= 0) this.fires.shift();
    this.add.update(dt, shiftZ); this.alpha.update(dt, shiftZ);
    // lights
    const L = g.gfx.lights.fx;
    if (this.muzzleT > 0) { this.muzzleT -= dt; if (this.muzzleT <= 0) L[0].intensity = 0; }
    if (this.blastT > 0) { this.blastT -= dt; L[1].intensity = this.blastI * Math.pow(Math.max(0, this.blastT / 0.7), 2.2); }
    else if (this.fires.length) { const f = this.fires[this.fires.length - 1]; L[1].position.set(f.p.x, f.p.y + 0.7, f.p.z); L[1].color.setRGB(1, 0.5, 0.18); L[1].intensity = (5 + Math.sin(t * 23) * 1.5 + Math.sin(t * 37) * 1.2) * clamp(f.t / 3, 0, 1) * 2.4; L[1].distance = 10; }
    else L[1].intensity = 0;
    // tracers: a streak that flies from the muzzle to the hit point
    for (const tr of this.tracers) {
      if (!tr.m.visible) continue; tr.t += dt; const k = tr.t / tr.life; if (k >= 1) { tr.m.visible = false; continue; }
      _a.subVectors(tr.to, tr.from); const len = _a.length(); const head = Math.min(1, k * 2.2), tail = Math.max(0, k * 2.2 - 0.9);
      _b.copy(tr.from).addScaledVector(_a, tail); tr.m.position.copy(_b); tr.m.lookAt(tr.to); tr.m.scale.set(tr.w, tr.w, Math.max(0.01, len * (head - tail)));
      tr.m.material.opacity = 1 - k * 0.6;
    }
    // shells
    let dirty = false;
    for (let i = 0; i < 48; i++) {
      const s = this.shellD[i]; if (!s.on) continue; s.t += dt; dirty = true;
      s.v.y -= 9.8 * dt; s.p.addScaledVector(s.v, dt); s.p.z += shiftZ; s.r.x += s.w.x * dt; s.r.z += s.w.z * dt;
      const gy = g.groundAt(s.p.x, s.p.z) + 0.008;
      if (s.p.y < gy) { s.p.y = gy; s.v.y *= -0.35; s.v.x *= 0.6; s.v.z *= 0.6; s.w.multiplyScalar(0.5); if (!s.hit) { s.hit = true; g.audio.play('shell', { pos: s.p, vol: 0.35 }); } }
      const sc2 = s.t > 5 ? Math.max(0, 1 - (s.t - 5)) : 1; if (s.t > 6) s.on = false;
      _q.setFromEuler(s.r); _m.compose(s.p, _q, _s.set(sc2 * s.big, sc2 * s.big, sc2 * s.big)); this.shells.setMatrixAt(i, _m);
    }
    if (dirty) this.shells.instanceMatrix.needsUpdate = true;
    for (const d of this.mags) {
      if (!d.on) continue; d.t += dt; if (d.t > 25) { d.on = false; d.m.visible = false; continue; } if (d.rest) { d.m.position.z += shiftZ; continue; }
      d.v.y -= 9.8 * dt; d.m.position.addScaledVector(d.v, dt); d.m.position.z += shiftZ; d.m.rotation.x += d.w.x * dt; d.m.rotation.z += d.w.z * dt;
      const gy = g.groundAt(d.m.position.x, d.m.position.z) + 0.016;
      if (d.m.position.y < gy) { d.m.position.y = gy; if (!d.hit) { d.hit = true; g.audio.play('hit_metal', { pos: d.m.position, vol: 0.35, rate: 1.3 }); } d.v.y *= -0.25; d.v.x *= 0.5; d.v.z *= 0.5; d.w.multiplyScalar(0.3); if (Math.abs(d.v.y) < 0.4) { d.rest = true; d.m.rotation.set(Math.PI / 2, 0, d.m.rotation.z); } }
    }
    // emitters
    for (let i = this.emitters.length - 1; i >= 0; i--) {
      const e = this.emitters[i]; e.t -= dt; e.acc += dt; e.p.z += shiftZ; if (e.t <= 0) { this.emitters.splice(i, 1); continue; }
      if (e.kind === 'spark') { if (e.acc > 0.12 && Math.random() < 0.35) { e.acc = 0; this.sparks(e.p, 3 + (Math.random() * 6 | 0), 2.2); if (Math.random() < 0.3) g.audio.play('spark', { pos: e.p, vol: 0.5, gap: 0.2 }); } }
      else if (e.kind === 'gas') { const aq = !!this.game.aquaPatch, gc = aq ? 0.36 : 0.9, ga = aq ? 0.22 : 0.5; while (e.acc > 0.03) { e.acc -= 0.03; const k = clamp(e.t / 1.2, 0.15, 1); this.alpha.add(e.p.x, e.p.y, e.p.z, e.d.x * 5 * k + rnd(0.8), e.d.y * 5 * k + rnd(0.8) + 0.4, e.d.z * 5 * k + rnd(0.8), 1.6 + Math.random() * 1.6, 0.15, aq ? 1.6 + Math.random() * 1.2 : 2.2, gc, gc * 1.02, gc * 1.05, ga, -0.1, 1.8, 0.08); } } // (Aqua Line: the extinguisher's powder is lit like the hall, not a glowing white blob)
      else if (e.kind === 'toxic') { if (e.acc > 0.09) { e.acc = 0; const k = clamp(e.t / 2, 0.2, 1); this.alpha.add(e.p.x + rnd(1.3), e.p.y - 0.5 + rnd(0.5), e.p.z + rnd(1.3), rnd(0.3), 0.15 + Math.random() * 0.3, rnd(0.3), 2 + Math.random() * 1.5, 0.8, 2.6, 0.42, 0.55, 0.16, 0.3 * k, -0.03, 0.6, 0.25); } }
      else if (e.kind === 'dust2') { if (e.acc > 0.12) { e.acc = 0; const g0 = 0.26 + Math.random() * 0.08; this.alpha.add(e.p.x + rnd(0.4), Math.max(0.3, e.p.y + rnd(0.3)), e.p.z + rnd(0.4), rnd(0.5), 0.2 + Math.random() * 0.4, rnd(0.5), 3 + Math.random() * 3, 0.4, 1.8 + Math.random(), g0, g0 * 0.96, g0 * 0.9, 0.14, -0.06, 1.2, 0.2); } } // (Aqua Line: dust still rising off the wreck)
      else if (e.acc > 0.1) { e.acc = 0; this.dust(e.p, 1, 1.4, 0.5); }
    }
    // loose pieces
    const D = this.debris;
    if (D && D.active.length) {
      const S = D.S;
      for (let i = D.active.length - 1; i >= 0; i--) {
        const o = D.active[i]; o.t += dt; o.v.y -= o.grav * dt; if (o.grav < 6) { o.v.x *= 1 - 2 * dt; o.v.z *= 1 - 2 * dt; if (o.v.y < -1.2) o.v.y = -1.2; } o.p.addScaledVector(o.v, dt); o.r.x += o.w.x * dt; o.r.y += o.w.y * dt; o.r.z += o.w.z * dt;
        const flat = o.set !== D.sets.chunk && o.set !== D.sets.chip;
        const gy = g.groundAt(o.p.x, o.p.z) + (flat ? Math.min(o.s.x, o.s.y, o.s.z) * 0.5 + 0.004 : o.s.y * 0.6); let done = false;
        if (o.p.y < gy) { o.p.y = gy; if (o.snd && o.v.y < -1.5 && !o.rang) { o.rang = true; g.audio.play(o.snd, { pos: _p.set(o.p.x, o.p.y, o.p.z + S.group.position.z), vol: 0.45, gap: 0.07, rate: 0.9 + Math.random() * 0.3 }); } o.v.y *= o.set === D.sets.chip ? -0.45 : -0.3; o.v.x *= 0.55; o.v.z *= 0.55; o.w.multiplyScalar(0.4); if (o.v.lengthSq() < 0.3 || o.t > 5) done = true; }
        if (o.p.x > S.PW - 0.1 && !g.inCorridor(o.p.x, o.p.z)) { o.p.x = S.PW - 0.1; o.v.x *= -0.4; } if (o.p.x < S.xFar + 0.1) { o.p.x = S.xFar + 0.1; o.v.x *= -0.4; }
        if (done && flat) { if (o.set === D.sets.can) o.r.set(Math.PI / 2, o.r.y, 0); else o.r.set(0, o.r.y, 0); }
        _q.setFromEuler(o.r); _m.compose(o.p, _q, o.s); o.set.mesh.setMatrixAt(o.k, _m); o.set.mesh.instanceMatrix.needsUpdate = true;
        if (done) { D.active.splice(i, 1); if (o.set === D.sets.chip) (D.resting ||= []).push({ o, t: -(20 + Math.random() * 15) }); }
      }
    }
    if (D && D.resting && D.resting.length) { // grit at rest: gone after half a minute or so, shrinking away over a second
      for (let i = D.resting.length - 1; i >= 0; i--) {
        const q = D.resting[i], o = q.o; q.t += dt; if (q.t < 0) continue;
        if (D.active.some((a) => a.set === o.set && a.k === o.k)) { D.resting.splice(i, 1); continue; } // (its slot was taken by a new chip)
        const k = Math.max(0, 1 - q.t / 1.2); _q.setFromEuler(o.r); _m.compose(o.p, _q, _s.copy(o.s).multiplyScalar(k)); o.set.mesh.setMatrixAt(o.k, _m); o.set.mesh.instanceMatrix.needsUpdate = true;
        if (k === 0) D.resting.splice(i, 1);
      }
    }
    // light for unlit effects: dust motes only show where there is light to catch them
    const GL = g.light;
    if (GL) {
      const f = g.gfx.lights.flash, S = g.station; LIT.uLitOn.value = 1; LIT.uAmb.value = GL.amb;
      _a.setFromMatrixPosition(GL.cam.matrixWorld); LIT.uTorchP.value.copy(_a); GL.cam.getWorldDirection(LIT.uTorchD.value);
      LIT.uTorchI.value = GL.flashI * 0.22; LIT.uTorchC0.value = Math.cos(0.42); LIT.uTorchC1.value = Math.cos(0.42 * 0.35);
      const pools = S && S.emergency && S.aqua ? S.aqua.st.emerg.filter((e) => !e.dead) : [];
      const gz = S ? S.group.position.z : 0; for (let i = 0; i < 4; i++) { const e = pools.length ? pools.map((e) => [e, Math.hypot(S.OX + e.x - _a.x, e.z + gz - _a.z)]).sort((x, y) => x[1] - y[1])[i] : null; if (e) LIT.uPools.value[i].set(S.OX + e[0].x, e[0].y - 0.6, e[0].z + gz, 0.35 * (e[0].k ?? 1)); else LIT.uPools.value[i].set(0, -99, 0, 0); }
      if (!this.moteCol) { // lit dust: a third of the old size and fainter (the beam's own dust is below)
        this.moteCol = new Float32Array(this.motes.geometry.attributes.position.count * 3); this.motes.geometry.setAttribute('color', new THREE.BufferAttribute(this.moteCol, 3));
        this.motes.material.vertexColors = true; this.motes.material.color.set(0xcfd8dc); this.motes.material.size = 0.012; this.motes.material.opacity = 0.4; this.motes.material.needsUpdate = true;
      }
      const mp = this.motes.geometry.attributes.position.array, mc = this.moteCol, tp = LIT.uTorchP.value, td = LIT.uTorchD.value, c0 = LIT.uTorchC0.value, c1 = LIT.uTorchC1.value;
      // in a dark hall the air is not lit, so most motes are not seen at all: only the torch shows a few (it read as snow)
      const dark = clamp(1 - GL.amb, 0, 1), keepN = dark > 0.5 ? 2 : 5, air = 1 - 0.65 * dark;
      for (let i = 0; i < mp.length; i += 3) {
        if ((i / 3) % 5 >= keepN) { mc[i] = mc[i + 1] = mc[i + 2] = 0; continue; }
        const vx = mp[i] - tp.x, vy = mp[i + 1] - tp.y, vz = mp[i + 2] - tp.z, d = Math.hypot(vx, vy, vz) || 1e-3, c = (vx * td.x + vy * td.y + vz * td.z) / d;
        const cone = clamp((c - c0) / (c1 - c0), 0, 1); let l = Math.min(1, GL.amb * 0.9) * air + GL.flashI * 0.1 * cone * cone * (3 - 2 * cone) / (1 + 0.03 * d * d);
        for (const P of LIT.uPools.value) if (P.w > 0) l += P.w * air * Math.max(0, 1 - Math.hypot(mp[i] - P.x, mp[i + 1] - P.y, mp[i + 2] - P.z) / 4);
        mc[i] = mc[i + 1] = mc[i + 2] = Math.min(1.2, l);
      }
      this.motes.material.size = dark > 0.5 ? 0.009 : 0.012;
      this.motes.geometry.attributes.color.needsUpdate = true;
      this.updateBeam(dt, t, GL, tp, td);
    }
    // motes drift and wrap around the camera
    const mp = this.motes.geometry.attributes.position.array, cp = cam.position;
    for (let i = 0; i < mp.length; i += 3) {
      mp[i] += Math.sin(t * 0.3 + i) * 0.02 * dt * 5; mp[i + 1] += Math.cos(t * 0.23 + i * 1.3) * 0.012 * dt * 5 - 0.004 * dt; mp[i + 2] += Math.sin(t * 0.27 + i * 0.7) * 0.02 * dt * 5;
      if (mp[i] - cp.x > 7) mp[i] -= 14; else if (mp[i] - cp.x < -7) mp[i] += 14;
      if (mp[i + 1] - cp.y > 3) mp[i + 1] -= 6; else if (mp[i + 1] - cp.y < -3) mp[i + 1] += 6;
      if (mp[i + 2] - cp.z > 7) mp[i + 2] -= 14; else if (mp[i + 2] - cp.z < -7) mp[i + 2] += 14;
    }
    this.motes.geometry.attributes.position.needsUpdate = true;
  }
}
const rnd = (a) => (Math.random() - 0.5) * 2 * a;
// torch-beam dust: kept inside the cone in world space (so it hangs in the air as the light sweeps through it); a speck
// that leaves the cone is put back somewhere else in it and fades in; closer than a metre it fades out (no blobs)
const _bf = new THREE.Vector3(), _bu = new THREE.Vector3(), _br = new THREE.Vector3(), BEAM = { a: 0.4, d0: 0.8, d1: 5.5 };
FX.prototype.updateBeam = function (dt, t, GL, tp, td) {
  const B = this.beam, on = GL.flashI > 0.05; B.visible = on; if (!on) { this.beamAge.fill(-1); return; }
  const pos = B.geometry.attributes.position.array, col = B.geometry.attributes.color.array, age = this.beamAge, vel = this.beamV, n = age.length;
  _bf.copy(td).normalize(); _br.set(-_bf.z, 0, _bf.x); if (_br.lengthSq() < 1e-4) _br.set(1, 0, 0); _br.normalize(); _bu.crossVectors(_br, _bf);
  const ta = Math.tan(BEAM.a * 0.92), c0 = Math.cos(BEAM.a), c1 = Math.cos(BEAM.a * 0.35), k = Math.min(1, GL.flashI * 0.075); // (half as many specks as there are slots, finer and dimmer: dust in the beam, not snow)
  for (let i = 0; i < n; i++) {
    const j = 3 * i; let x = pos[j] - tp.x, y = pos[j + 1] - tp.y, z = pos[j + 2] - tp.z, d = Math.hypot(x, y, z) || 1e-3, c = (x * _bf.x + y * _bf.y + z * _bf.z) / d;
    if (age[i] < 0 || c < Math.cos(BEAM.a * 1.08) || d < 0.35 || d > BEAM.d1 + 0.5) { // (re)seed somewhere in the cone, more of them near the torch where they are seen
      const r = Math.sqrt(Math.random()) * ta, th = Math.random() * 6.2832, dd = BEAM.d0 + (BEAM.d1 - BEAM.d0) * Math.pow(Math.random(), 2.2), u = Math.cos(th) * r, v = Math.sin(th) * r, L = Math.hypot(1, u, v);
      x = (_bf.x + _br.x * u + _bu.x * v) * dd / L; y = (_bf.y + _br.y * u + _bu.y * v) * dd / L; z = (_bf.z + _br.z * u + _bu.z * v) * dd / L;
      pos[j] = tp.x + x; pos[j + 1] = tp.y + y; pos[j + 2] = tp.z + z; d = dd; c = 1 / L; age[i] = 0;
      vel[j] = rnd(0.035); vel[j + 1] = rnd(0.02) - 0.01; vel[j + 2] = rnd(0.035);
    }
    age[i] += dt; pos[j] += (vel[j] + Math.sin(t * 0.7 + i) * 0.012) * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += (vel[j + 2] + Math.cos(t * 0.6 + i * 1.7) * 0.012) * dt;
    const cone = clamp((c - c0) / (c1 - c0), 0, 1), near = clamp((d - 0.55) / 0.6, 0, 1), fade = Math.min(1, age[i] / 0.5);
    const l = k * cone * cone * (3 - 2 * cone) * near * fade * (0.35 + 0.65 * Math.abs(Math.sin(i * 12.9898))) * (0.6 + 0.4 * Math.sin(t * 2.3 + i * 4.1)) / (1 + 0.05 * d * d); // each speck its own glint, turning as it drifts
    const on2 = i % 2 === 0 ? 1 : 0; col[j] = l * on2; col[j + 1] = l * 0.93 * on2; col[j + 2] = l * 0.82 * on2; // warm, like the torch
  }
  B.geometry.attributes.position.needsUpdate = true; B.geometry.attributes.color.needsUpdate = true;
};
const _col = new THREE.Color(), _grey = new THREE.Color(0x5e5952);
const _rd = new THREE.Vector3();
function rdir() { const u = Math.random() * 2 - 1, a = Math.random() * 6.283, s = Math.sqrt(1 - u * u); return _rd.set(Math.cos(a) * s, u, Math.sin(a) * s); }
