// Zombies: procedural lurching animation on a 21-bone skeleton, hit reactions,
// rag-doll falls, simple steering, and the wave director that spawns them.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skClone } from 'three/addons/utils/SkeletonUtils.js';
import { clamp, damp, angleDelta, smoothstep, lerp, RNG } from './util.js';
import { HL, TX, TX2, PIT_Y } from './consts.js';

const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulder_L', 'upperarm_L', 'forearm_L', 'hand_L', 'shoulder_R', 'upperarm_R', 'forearm_R', 'hand_R', 'thigh_L', 'shin_L', 'foot_L', 'toe_L', 'thigh_R', 'shin_R', 'foot_R', 'toe_R'];
const PARENT = [-1, 0, 1, 2, 3, 2, 5, 6, 7, 2, 9, 10, 11, 0, 13, 14, 15, 0, 17, 18, 19];
const [HIPS, SPINE, CHEST, NECK, HEAD, SH_L, UA_L, FA_L, HA_L, SH_R, UA_R, FA_R, HA_R, TH_L, SN_L, FT_L, TO_L, TH_R, SN_R, FT_R, TO_R] = BONES.map((_, i) => i);
// hit volumes: [bone, distance along the bone, radius, zone]
const SPHERES = [[HEAD, 0.1, 0.125, 'head'], [CHEST, 0.2, 0.19, 'torso'], [SPINE, 0.07, 0.185, 'torso'], [HIPS, 0.0, 0.19, 'torso'], [UA_L, 0.14, 0.075, 'limb'], [UA_R, 0.14, 0.075, 'limb'], [FA_L, 0.13, 0.062, 'limb'], [FA_R, 0.13, 0.062, 'limb'], [TH_L, 0.2, 0.105, 'limb'], [TH_R, 0.2, 0.105, 'limb'], [SN_L, 0.2, 0.08, 'limb'], [SN_R, 0.2, 0.08, 'limb']];
// rag-doll points and the sticks between them
const RP = { hips: 0, chest: 1, neck: 2, head: 3, shL: 4, elL: 5, haL: 6, shR: 7, elR: 8, haR: 9, hipL: 10, knL: 11, anL: 12, hipR: 13, knR: 14, anR: 15 };
const RP_SRC = [[HIPS, 0], [CHEST, 0], [NECK, 0], [HEAD, 0.12], [UA_L, 0], [FA_L, 0], [HA_L, 0.07], [UA_R, 0], [FA_R, 0], [HA_R, 0.07], [TH_L, 0], [SN_L, 0], [FT_L, 0], [TH_R, 0], [SN_R, 0], [FT_R, 0]];
const RP_RAD = [0.13, 0.15, 0.09, 0.11, 0.08, 0.05, 0.045, 0.08, 0.05, 0.045, 0.1, 0.06, 0.05, 0.1, 0.06, 0.05];
const STICKS = [[0, 1, 1], [1, 2, 1], [2, 3, 1], [0, 2, 0.8], [2, 4, 1], [2, 7, 1], [4, 7, 1], [1, 4, 1], [1, 7, 1], [0, 10, 1], [0, 13, 1], [10, 13, 1], [1, 10, 0.9], [1, 13, 0.9], [4, 10, 0.5], [7, 13, 0.5], [4, 13, 0.3], [7, 10, 0.3],
  [4, 5, 1], [5, 6, 1], [7, 8, 1], [8, 9, 1], [10, 11, 1], [11, 12, 1], [13, 14, 1], [14, 15, 1], [3, 4, 0.25], [3, 7, 0.25]];
const MINS = [[11, 14, 0.13], [12, 15, 0.12], [5, 1, 0.16], [8, 1, 0.16], [6, 0, 0.14], [9, 0, 0.14], [3, 1, 0.2], [12, 0, 0.35], [15, 0, 0.35], [6, 3, 0.12], [9, 3, 0.12]];

export const TYPES = {
  walker: { hp: 70, speed: [0.9, 1.35], dmg: 12, scale: [0.96, 1.06], lean: 0.2, stride: 0.42, reach: 1.35, atk: 0.75, variants: [0, 1], score: 10 },
  runner: { hp: 48, speed: [3.5, 4.3], dmg: 10, scale: [0.93, 1.02], lean: 0.5, stride: 0.82, reach: 1.4, atk: 0.55, variants: [0, 1], score: 15 },
  brute: { hp: 430, speed: [1.5, 1.8], dmg: 28, scale: [1.24, 1.32], lean: 0.26, stride: 0.5, reach: 1.75, atk: 0.95, variants: [2], score: 50 },
  // legless, dragging itself along the floor: low, quick and easy to miss
  crawler: { hp: 52, speed: [1.7, 2.3], dmg: 9, scale: [0.95, 1.03], lean: 0, stride: 0.5, reach: 1.25, atk: 0.6, variants: [0, 1], score: 15 },
  // swollen with gas: slow and soft, but it bursts when it dies and the cloud burns everything near it
  bloater: { hp: 170, speed: [0.75, 1.0], dmg: 15, scale: [1.08, 1.16], lean: 0.05, stride: 0.36, reach: 1.45, atk: 0.85, variants: [0, 1], score: 30 },
};

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _m = new THREE.Matrix4(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const ID = new THREE.Quaternion(), _tint = new THREE.Color();
function basisQ(xv, upv, out) { // orthonormal frame from a left-right axis and an up hint
  _x.copy(xv).normalize(); _y.copy(upv).addScaledVector(_x, -upv.dot(_x)).normalize(); _z.crossVectors(_x, _y);
  _m.makeBasis(_x, _y, _z); return out.setFromRotationMatrix(_m);
}

export async function loadZombies() {
  const loader = new GLTFLoader(); const variants = [];
  for (const id of ['a', 'b', 'c']) {
    const gltf = await loader.loadAsync(`assets/zombies/zombie_${id}.glb`);
    const scene = gltf.scene; scene.updateMatrixWorld(true);
    const bones = BONES.map((n) => scene.getObjectByName(n)); if (bones.some((b) => !b)) throw new Error('zombie ' + id + ' is missing bones');
    const V = { scene, restW: [], restWInv: [], restPos: [], restDir: [], restLocalPos: bones[HIPS].position.clone() };
    bones.forEach((b, i) => { V.restW[i] = b.getWorldQuaternion(new THREE.Quaternion()); V.restWInv[i] = V.restW[i].clone().invert(); V.restPos[i] = b.getWorldPosition(new THREE.Vector3()); });
    bones.forEach((b, i) => { const child = PARENT.indexOf(i, i + 1); V.restDir[i] = child >= 0 && PARENT[child] === i && i !== CHEST && i !== HIPS ? V.restPos[child].clone().sub(V.restPos[i]).normalize() : new THREE.Vector3(0, 1, 0).applyQuaternion(V.restW[i]).normalize(); });
    V.restDir[CHEST] = V.restPos[NECK].clone().sub(V.restPos[CHEST]).normalize(); V.restDir[HIPS] = new THREE.Vector3(0, 1, 0);
    V.rp = RP_SRC.map(([b, off]) => V.restPos[b].clone().addScaledVector(V.restDir[b], off));
    V.hipsBasisInv = basisQ(_v.subVectors(V.rp[RP.hipL], V.rp[RP.hipR]), _v2.subVectors(V.rp[RP.chest], V.rp[RP.hips]), new THREE.Quaternion()).invert();
    V.chestBasisInv = basisQ(_v.subVectors(V.rp[RP.shL], V.rp[RP.shR]), _v2.subVectors(V.rp[RP.neck], V.rp[RP.chest]), new THREE.Quaternion()).invert();
    V.height = V.restPos[HEAD].y + 0.2;
    scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; if (o.material.name === 'eyes') { o.material.emissive = new THREE.Color(0xd8e6c8); o.material.emissiveIntensity = 1.1; } else { o.material.roughness = 0.82; o.material.envMapIntensity = 0.6; } } });
    variants.push(V);
  }
  return variants;
}

class Zombie {
  constructor(V, vi) {
    this.V = V; this.vi = vi; this.root = skClone(V.scene); this.b = BONES.map((n) => this.root.getObjectByName(n));
    this.W = BONES.map(() => new THREE.Quaternion());
    this.mats = [];
    this.root.traverse((o) => { if (o.isMesh && o.material.name !== 'eyes') { o.material = o.material.clone(); this.mats.push(o.material); } });
    this.sph = SPHERES.map(() => new THREE.Vector3()); this.sphStamp = -1;
    this.rag = null; this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
  }
  rel(i, R) { const p = PARENT[i], V = this.V; if (p < 0) this.W[i].copy(R).multiply(V.restW[i]); else this.W[i].copy(this.W[p]).multiply(V.restWInv[p]).multiply(R).multiply(V.restW[i]); }
  relE(i, x, y, z) { _e.set(x, y, z, 'YXZ'); this.rel(i, _q.setFromEuler(_e)); }
  // point bone i along model-space direction d (smallest turn from where its parent would carry it)
  dir(i, d) { const p = PARENT[i], V = this.V; _q2.copy(this.W[p]).multiply(V.restWInv[p]); _v3.copy(V.restDir[i]).applyQuaternion(_q2); _q3.setFromUnitVectors(_v3, _v.copy(d).normalize()); this.W[i].copy(_q3).multiply(_q2).multiply(V.restW[i]); }
  carry(i) { const p = PARENT[i], V = this.V; this.W[i].copy(this.W[p]).multiply(V.restWInv[p]).multiply(V.restW[i]); }
  apply() { for (let i = 0; i < BONES.length; i++) { const p = PARENT[i]; if (p < 0) this.b[i].quaternion.copy(this.W[i]); else this.b[i].quaternion.copy(_q.copy(this.W[p]).invert()).multiply(this.W[i]); } }

  spawn(type, x, z, yaw, mult, rng) {
    const T = TYPES[type]; this.type = type; this.T = T;
    this.state = 'alive'; this.hp = this.maxHp = T.hp * mult.hp; this.speed = rng.f(T.speed[0], T.speed[1]) * mult.speed; this.dmg = T.dmg * mult.dmg;
    this.scale = rng.f(T.scale[0], T.scale[1]); this.radius = 0.3 * this.scale;
    this.pos.set(x, 0, z); this.vel.set(0, 0, 0); this.yaw = yaw; this.seen = false; this.phase = rng.f(6.28); this.speedNow = 0;
    this.detour = null; this.attackT = -1; this.attackCd = rng.f(0.2, 0.8); this.didHit = false; this.stagger = 0; this.groanT = rng.f(1, 6); this.age = 0; this.path = null; this.stuckT = 0;
    this.hit = { p: 0, y: 0, r: 0, vp: 0, vy: 0, vr: 0, hp: 0, hvp: 0 };
    this.style = { arms: type === 'runner' ? 'run' : type === 'brute' ? 'wide' : rng.pick(['reach', 'reach', 'one', 'hang']), lean: T.lean * rng.f(0.8, 1.2), hunch: rng.f(0.05, 0.22), limp: rng.chance(0.4) ? rng.f(0.45, 0.8) : 1, limpSide: rng.sign(), headRoll: rng.f(-0.35, 0.35), headYaw: rng.f(-0.25, 0.25), tilt: rng.f(-0.08, 0.08), ph: rng.f(10), armDrop: rng.f(0, 0.4) };
    const tint = rng.f(0.75, 1.05); for (const m of this.mats) { m.color.setRGB(tint * rng.f(0.92, 1.05), tint, tint * rng.f(0.9, 1.02)); m.opacity = 1; m.transparent = false; }
    for (const b of this.b) b.scale.set(1, 1, 1);
    if (type === 'crawler') { for (const i of [SN_L, SN_R]) this.b[i].scale.set(0.55, 0.16, 0.55); this.style.arms = 'crawl'; }
    if (type === 'bloater') { this.b[SPINE].scale.set(1.5, 1.08, 1.75); this.b[CHEST].scale.set(1 / 1.5, 1 / 1.08, 1 / 1.75); this.style.arms = 'wide'; this.style.hunch = -0.12; for (const m of this.mats) m.color.multiply(_tint.setRGB(0.72, 0.95, 0.55)); }
    this.route = null; this.climbK = -1; this.pd = 9;
    this.root.scale.setScalar(this.scale); this.root.position.set(x, 0, z); this.root.rotation.set(0, yaw, 0); this.root.visible = true;
    this.rag = null; this.corpseT = 0; this.burst = false;
    this.animate(0.016, 0); this.root.updateMatrixWorld(true);
  }

  animate(dt, t) {
    const st = this.style, T = this.T, V = this.V, h = this.hit;
    // spring back from hits
    h.vp += (-140 * h.p - 13 * h.vp) * dt; h.p += h.vp * dt; h.vy += (-140 * h.y - 13 * h.vy) * dt; h.y += h.vy * dt; h.vr += (-140 * h.r - 13 * h.vr) * dt; h.r += h.vr * dt; h.hvp += (-180 * h.hp - 12 * h.hvp) * dt; h.hp += h.hvp * dt;
    const mv = clamp(this.speedNow / (this.speed * 0.55 + 0.01), 0, 1);
    const p = this.phase, s = Math.sin(p), c = Math.cos(p);
    if (this.type === 'crawler' && this.climbK < 0) { this.animCrawl(dt, t, mv, s, c); return; }
    if (this.climbK >= 0) { this.animClimb(dt, t, s, c); return; }
    const close = clamp((2.6 - (this.pd ?? 9)) / 1.5, 0, 1); // face to face it straightens up and looks at you, rather than burying its head in your chest
    let lean = st.lean * (0.45 + 0.55 * mv) * (1 - 0.75 * close), atkPitch = 0, armW = 0, raise = 0;
    if (this.attackT >= 0) { const u = this.attackT / T.atk; if (u < 0.35) { raise = u / 0.35; atkPitch = -0.18 * raise; armW = raise; } else if (u < 0.6) { const k = (u - 0.35) / 0.25; raise = 1 - k; atkPitch = -0.18 + 0.7 * k; armW = 1; } else { const k = (u - 0.6) / 0.4; atkPitch = 0.52 * (1 - k); armW = 1 - k; raise = 0; } }
    const hipPitch = lean * 0.45 + h.p * 0.3 + atkPitch * 0.3;
    this.relE(HIPS, hipPitch, 0.16 * s * mv + h.y * 0.4, 0.07 * s * mv + st.tilt + h.r * 0.4);
    const hb = this.b[HIPS]; hb.position.set(V.restLocalPos.x + 0.035 * s * mv, V.restLocalPos.y - 0.035 - 0.03 * lean + 0.028 * Math.cos(2 * p) * mv, V.restLocalPos.z);
    this.relE(SPINE, lean * 0.4 + st.hunch + h.p * 0.6 + atkPitch * 0.4, -0.13 * s * mv + h.y * 0.6, -0.06 * s * mv + h.r * 0.6);
    this.relE(CHEST, lean * 0.3 + st.hunch * 0.8 + h.p + atkPitch * 0.5, -0.14 * s * mv + h.y, st.tilt * -1.5 + h.r);
    const wob = Math.sin(t * 1.3 + st.ph) * 0.07;
    this.relE(NECK, -lean * 0.5 - st.hunch * 0.6 + h.hp * 0.5, st.headYaw * 0.5 + wob, st.headRoll * 0.5);
    this.relE(HEAD, -lean * 0.55 - st.hunch * 0.5 - 0.22 * close + h.hp - atkPitch * 0.4 + Math.sin(t * 2.1 + st.ph) * 0.05, st.headYaw * 0.5 + h.y * 0.5, st.headRoll * 0.5 + Math.sin(t * 0.9 + st.ph) * 0.06);
    this.carry(SH_L); this.carry(SH_R);
    // legs
    const A = T.stride * mv, K = (this.type === 'runner' ? 1.25 : 0.75) * mv;
    for (const side of [1, -1]) {
      const L = side > 0, lim = st.limpSide === side ? st.limp : 1, ss = side * s, cc = side * c;
      const th = L ? TH_L : TH_R, sn = L ? SN_L : SN_R, ft = L ? FT_L : FT_R, to = L ? TO_L : TO_R;
      const swing = -A * ss * lim - hipPitch * 0.9;
      const knee = 0.12 + K * Math.pow(Math.max(0, cc), 1.4) * lim + lean * 0.25;
      this.relE(th, swing - knee * 0.35, 0, side * 0.04); this.relE(sn, knee, 0, 0); this.relE(ft, -knee * 0.55 - swing * 0.35 + 0.05, 0, 0); this.carry(to);
    }
    // arms
    for (const side of [1, -1]) {
      const L = side > 0, ua = L ? UA_L : UA_R, fa = L ? FA_L : FA_R, ha = L ? HA_L : HA_R;
      let mode = st.arms; if (mode === 'one') mode = (side === st.limpSide) ? 'hang' : 'reach';
      const n1 = Math.sin(t * 1.7 + st.ph + side) * 0.08, n2 = Math.sin(t * 2.3 + st.ph * 2 + side) * 0.1;
      if (mode === 'reach') { _v2.set(side * 0.24, -0.22 - (L ? 0 : st.armDrop) + n1, 1); _x.set(side * 0.06, 0.02 - (L ? 0 : st.armDrop * 0.6) + n2, 1); }
      else if (mode === 'hang') { _v2.set(side * 0.2, -1, 0.12 - 0.3 * side * s * mv + n1); _x.set(side * 0.1, -1, 0.35 + n2); }
      else if (mode === 'run') { _v2.set(side * 0.4, -0.75, -0.2 - 0.55 * side * s + n1); _x.set(side * 0.15, -0.25, 0.9 + n2); }
      else { _v2.set(side * 0.62, -0.72, 0.3 + n1); _x.set(side * 0.3, -0.5, 0.8 + n2); }
      if (armW > 0) { // overhead swipe
        _y.set(side * (0.32 - 0.2 * (1 - raise)), -0.3 + 0.95 * raise, 0.75 + 0.25 * (1 - raise)); _v2.lerp(_y, armW); _y.set(side * 0.1, -0.35 + 0.9 * raise, 1); _x.lerp(_y, armW);
      }
      this.dir(ua, _v2); this.dir(fa, _x); this.carry(ha);
    }
    this.apply();
  }

  // dragging itself along on its arms, face down, the stumps of its legs trailing
  animCrawl(dt, t, mv, s, c) {
    const st = this.style, V = this.V, h = this.hit, T = this.T;
    let lift = 0; if (this.attackT >= 0) { const u = this.attackT / T.atk; lift = u < 0.4 ? u / 0.4 : Math.max(0, 1 - (u - 0.4) / 0.6); }
    this.relE(HIPS, 1.3 - 0.25 * lift + h.p * 0.2, 0.14 * s * mv + h.y * 0.4, 0.12 * s * mv + h.r * 0.3);
    this.b[HIPS].position.set(V.restLocalPos.x, 0.2 + 0.03 * Math.abs(c) * mv + 0.1 * lift, V.restLocalPos.z);
    this.relE(SPINE, -0.2 - 0.2 * lift + h.p * 0.4, -0.1 * s * mv, 0); this.relE(CHEST, -0.28 - 0.25 * lift + h.p * 0.6, -0.14 * s * mv, st.tilt);
    this.relE(NECK, -0.45, st.headYaw * 0.5 + Math.sin(t * 1.3 + st.ph) * 0.1, st.headRoll * 0.4); this.relE(HEAD, -0.42 + h.hp + Math.sin(t * 2.1 + st.ph) * 0.06, st.headYaw * 0.4, st.headRoll * 0.5);
    this.carry(SH_L); this.carry(SH_R);
    for (const side of [1, -1]) {
      const L = side > 0, th = L ? TH_L : TH_R, sn = L ? SN_L : SN_R, ft = L ? FT_L : FT_R, to = L ? TO_L : TO_R, ua = L ? UA_L : UA_R, fa = L ? FA_L : FA_R, ha = L ? HA_L : HA_R;
      this.relE(th, 0.12 + 0.1 * side * s * mv, 0, side * 0.1); this.relE(sn, 0.15, 0, 0); this.relE(ft, 0.5, 0, 0); this.carry(to);
      const r = 0.5 + 0.5 * side * s * (0.3 + 0.7 * mv); // this arm reaches forward, plants, and hauls back
      _v2.set(side * 0.3, -0.5 + 0.35 * r + 0.7 * lift, 0.35 + 0.75 * r); _x.set(side * 0.05, -0.75 + 0.5 * lift, 0.7 + 0.3 * r);
      this.dir(ua, _v2); this.dir(fa, _x); this.carry(ha);
    }
    this.apply();
  }
  // hauling itself up over the platform edge
  animClimb(dt, t, s, c) {
    const V = this.V, k = this.climbK, up = smoothstep(0, 0.6, k), over = smoothstep(0.5, 1, k);
    this.relE(HIPS, 0.25 + 0.75 * up - 0.7 * over, 0, 0.1 * Math.sin(t * 9)); this.b[HIPS].position.set(V.restLocalPos.x, V.restLocalPos.y * (this.type === 'crawler' ? 0.3 : 1 - 0.35 * up + 0.3 * over), V.restLocalPos.z);
    this.relE(SPINE, 0.2, 0, 0); this.relE(CHEST, 0.2, 0, 0); this.relE(NECK, -0.4, 0, 0); this.relE(HEAD, -0.5 + 0.3 * over, Math.sin(t * 3) * 0.2, 0); this.carry(SH_L); this.carry(SH_R);
    for (const side of [1, -1]) {
      const L = side > 0, th = L ? TH_L : TH_R, sn = L ? SN_L : SN_R, ft = L ? FT_L : FT_R, to = L ? TO_L : TO_R, ua = L ? UA_L : UA_R, fa = L ? FA_L : FA_R, ha = L ? HA_L : HA_R;
      const kick = Math.sin(t * 7 + side) * 0.5 * (1 - over);
      this.relE(th, -0.7 * up * (1 - over) * (0.5 + 0.5 * side * Math.sin(t * 6)) - 0.2, 0, side * 0.06); this.relE(sn, 0.5 + kick, 0, 0); this.relE(ft, 0.2, 0, 0); this.carry(to);
      _v2.set(side * 0.3, 1 - 1.5 * over, 0.7); _x.set(side * 0.12, 0.2 - 0.9 * over, 1); this.dir(ua, _v2); this.dir(fa, _x); this.carry(ha);
    }
    this.apply();
  }

  updateSpheres(stamp) {
    if (this.sphStamp === stamp) return; this.sphStamp = stamp;
    for (let i = 0; i < SPHERES.length; i++) { const [b, off] = SPHERES[i]; this.sph[i].set(0, off, 0).applyMatrix4(this.b[b].matrixWorld); }
  }
  rayHit(ro, rd, tMax, stamp) {
    // quick reject against the whole body
    _v.set(this.pos.x, this.pos.y + 0.95 * this.scale, this.pos.z); if (this.rag) _v.copy(this.rag.p[RP.chest]);
    _v2.subVectors(_v, ro); const along = _v2.dot(rd); if (along < -1.5 || along > tMax + 1.5) return null;
    if (_v2.lengthSq() - along * along > 1.9 * 1.9) return null;
    this.updateSpheres(stamp); let best = null, bt = tMax;
    for (let i = 0; i < SPHERES.length; i++) {
      const r = SPHERES[i][2] * this.scale; _v2.subVectors(this.sph[i], ro); const b = _v2.dot(rd); const d2 = _v2.lengthSq() - b * b; if (d2 > r * r || b < 0) continue;
      const tt = b - Math.sqrt(r * r - d2); if (tt < bt && tt > -r) { bt = Math.max(0, tt); best = i; }
    }
    return best === null ? null : { t: bt, zone: SPHERES[best][3], i: best };
  }

  // ---- rag-doll ----
  startRagdoll(impulse, hitPoint, game) {
    const V = this.V, sc = this.scale; this.root.updateMatrixWorld(true);
    const p = [], o = []; const vx = this.vel.x, vz = this.vel.z;
    for (let i = 0; i < RP_SRC.length; i++) {
      const [b, off] = RP_SRC[i]; const w = new THREE.Vector3(0, off, 0).applyMatrix4(this.b[b].matrixWorld); p.push(w);
      let k = 0.35; if (hitPoint) { const d = w.distanceTo(hitPoint); k = 0.25 + 0.9 * Math.exp(-d * d * 3); }
      o.push(new THREE.Vector3(w.x - (vx + impulse.x * k) * 0.016, w.y - (impulse.y * k + 0.3) * 0.016, w.z - (vz + impulse.z * k) * 0.016));
    }
    const len = STICKS.map(([a, b]) => V.rp[a].distanceTo(V.rp[b]) * sc);
    this.rag = { p, o, len, t: 0, still: 0, bounds: game.ragBounds(this.pos.x, this.pos.z), thud: false };
    this.state = 'ragdoll'; this.root.position.set(0, 0, 0); this.root.rotation.set(0, 0, 0);
    this.ragToBones();
  }
  ragStep(dt, game) {
    const R = this.rag, p = R.p, o = R.o, sc = this.scale, B = R.bounds; R.t += dt; let energy = 0;
    const sub = 2, h = dt / sub;
    for (let s = 0; s < sub; s++) {
      for (let i = 0; i < p.length; i++) {
        const a = p[i], b = o[i]; let vx = (a.x - b.x) * 0.992, vy = (a.y - b.y) * 0.992 - 13 * h * h, vz = (a.z - b.z) * 0.992;
        b.copy(a); a.x += vx; a.y += vy; a.z += vz; energy += vx * vx + vy * vy + vz * vz;
      }
      for (let it = 0; it < 5; it++) {
        for (let k = 0; k < STICKS.length; k++) { const [ia, ib, st] = STICKS[k]; const a = p[ia], b = p[ib]; _v.subVectors(b, a); const d = _v.length() || 1e-4; const diff = (d - R.len[k]) / d * 0.5 * st; a.addScaledVector(_v, diff); b.addScaledVector(_v, -diff); }
        for (const [ia, ib, m] of MINS) { const a = p[ia], b = p[ib]; _v.subVectors(b, a); const d = _v.length() || 1e-4, mm = m * sc; if (d < mm) { const diff = (d - mm) / d * 0.5; a.addScaledVector(_v, diff); b.addScaledVector(_v, -diff); } }
        for (let i = 0; i < p.length; i++) {
          const a = p[i], r = RP_RAD[i] * sc; const gy = B.ground(a.x, a.z) + r;
          if (a.y < gy) { if (!R.thud && (i === RP.chest || i === RP.hips || i === RP.head) && R.t > 0.15) { R.thud = true; game.audio.play('body_fall', { pos: a, vol: 0.8 }); } a.y = gy; const b = o[i]; b.x += (a.x - b.x) * 0.45; b.z += (a.z - b.z) * 0.45; }
          if (a.x > B.x1 - r) a.x = B.x1 - r; if (a.x < B.x0 + r) a.x = B.x0 + r; if (a.z > B.z1 - r) a.z = B.z1 - r; if (a.z < B.z0 + r) a.z = B.z0 + r;
        }
      }
    }
    if (energy < 0.00012 * p.length) R.still += dt; else R.still = 0;
    this.ragToBones();
    if (R.still > 0.7 || R.t > 6) { this.state = 'corpse'; this.corpseT = 0; if (!R.pooled) { R.pooled = true; game.onCorpse(this, p[RP.chest]); } }
  }
  shiftRag(dz) { if (!this.rag) return; for (const a of this.rag.p) a.z += dz; for (const a of this.rag.o) a.z += dz; this.ragToBones(); }
  ragToBones() {
    const p = this.rag.p, V = this.V, W = this.W, sc = this.scale;
    const Qh = basisQ(_v.subVectors(p[RP.hipL], p[RP.hipR]), _v2.subVectors(p[RP.chest], p[RP.hips]), new THREE.Quaternion()).multiply(V.hipsBasisInv);
    const Qc = basisQ(_v.subVectors(p[RP.shL], p[RP.shR]), _v2.subVectors(p[RP.neck], p[RP.chest]), new THREE.Quaternion()).multiply(V.chestBasisInv);
    W[HIPS].copy(Qh).multiply(V.restW[HIPS]); W[CHEST].copy(Qc).multiply(V.restW[CHEST]); W[SPINE].copy(_q.copy(Qh).slerp(Qc, 0.5)).multiply(V.restW[SPINE]);
    const aim = (i, carried, from, to, out) => { _v3.copy(V.restDir[i]).applyQuaternion(carried); _v.subVectors(to, from).normalize(); out.setFromUnitVectors(_v3, _v).multiply(carried); W[i].copy(out).multiply(V.restW[i]); return out; };
    const Qn = aim(NECK, Qc, p[RP.neck], p[RP.head], new THREE.Quaternion()); W[HEAD].copy(Qn).multiply(V.restW[HEAD]);
    W[SH_L].copy(Qc).multiply(V.restW[SH_L]); W[SH_R].copy(Qc).multiply(V.restW[SH_R]);
    const t1 = new THREE.Quaternion(), t2 = new THREE.Quaternion();
    aim(UA_L, Qc, p[RP.shL], p[RP.elL], t1); aim(FA_L, t1, p[RP.elL], p[RP.haL], t2); W[HA_L].copy(t2).multiply(V.restW[HA_L]);
    aim(UA_R, Qc, p[RP.shR], p[RP.elR], t1); aim(FA_R, t1, p[RP.elR], p[RP.haR], t2); W[HA_R].copy(t2).multiply(V.restW[HA_R]);
    aim(TH_L, Qh, p[RP.hipL], p[RP.knL], t1); aim(SN_L, t1, p[RP.knL], p[RP.anL], t2); W[FT_L].copy(t2).multiply(V.restW[FT_L]); W[TO_L].copy(t2).multiply(V.restW[TO_L]);
    aim(TH_R, Qh, p[RP.hipR], p[RP.knR], t1); aim(SN_R, t1, p[RP.knR], p[RP.anR], t2); W[FT_R].copy(t2).multiply(V.restW[FT_R]); W[TO_R].copy(t2).multiply(V.restW[TO_R]);
    this.apply(); this.b[HIPS].position.copy(p[RP.hips]).divideScalar(sc);
    this.pos.set(p[RP.hips].x, this.pos.y, p[RP.hips].z);
  }
}

export class Horde {
  constructor(game, variants) {
    this.game = game; this.variants = variants; this.list = []; this.pool = [[], [], []]; this.rng = new RNG(99); this.stamp = 0;
    this.queue = []; this.wave = 0; this.spawnT = 0; this.cap = 6; this.interval = 2; this.mult = { hp: 1, speed: 1, dmg: 1 }; this.killed = 0; this.total = 0; this.gas = []; this.spawned = 0;
    for (let i = 0; i < 4; i++) for (let v = 0; v < 3; v++) if (v < 2 || i < 2) this.pool[v].push(this.make(v));
  }
  make(v) { const z = new Zombie(this.variants[v], v); z.root.visible = false; this.game.scene.add(z.root); return z; }
  get alive() { let n = 0; for (const z of this.list) if (z.state === 'alive') n++; return n; }
  get remaining() { return this.queue.length + this.alive; }
  get cleared() { return this.active && this.queue.length === 0 && this.alive === 0; }
  clear() { for (const z of this.list) { z.root.visible = false; this.pool[z.vi].push(z); } this.list.length = 0; this.queue.length = 0; this.active = false; }
  startWave(n) {
    this.wave = n; this.active = true; const rng = this.rng = new RNG(n * 733 + this.game.runSeed);
    const total = 6 + 3 * n; this.spawned = 0; this.gas = []; const runners = n < 2 ? 0 : Math.floor(total * Math.min(0.55, 0.14 * (n - 1))); const brutes = n < 4 ? 0 : Math.floor((n - 1) / 3) + (n >= 8 ? 1 : 0);
    const crawlers = n < 2 ? 1 : Math.max(1, Math.floor(total * 0.16)), bloaters = n < 3 ? 0 : Math.min(3, Math.floor(n / 3));
    const q = []; for (let i = 0; i < total; i++) q.push(i < brutes ? 'brute' : i < brutes + runners ? 'runner' : i < brutes + runners + crawlers ? 'crawler' : i < brutes + runners + crawlers + bloaters ? 'bloater' : 'walker'); rng.shuffle(q);
    if (n >= 4) { const i = q.indexOf('brute'); if (i >= 0 && i < 3) { q.splice(i, 1); q.splice(Math.min(q.length, 4 + rng.int(0, 3)), 0, 'brute'); } }
    this.queue = q; this.total = total; this.killed = 0; this.cap = Math.min(5 + 2 * n, 22); this.interval = Math.max(0.55, 2.3 - 0.2 * n); this.spawnT = 1.5;
    this.mult = { hp: 1 + 0.09 * (n - 1), speed: Math.min(1.35, 1 + 0.035 * (n - 1)), dmg: 1 + 0.06 * (n - 1) };
    if (n === 1) { this.mult.speed = 0.9; this.mult.dmg = 0.6; this.cap = 5; this.interval = 2.4; } // the first wave is a warm-up
  }
  // Zombies arrive three ways: down the stairs of an exit passage, out of a tunnel and up from the track,
  // or (where there is a far platform) across both tracks from the other side.
  spawnOne(type, at, how) {
    const g = this.game, S = g.station, rng = this.rng; const T = TYPES[type]; const vi = rng.pick(T.variants), pp = g.player.pos;
    const trackFree = g.trainState === 'away' && g.phase === 'wave';
    if (!at && !how) { const r = rng.r(); this.spawned = (this.spawned || 0) + 1; how = !trackFree || this.spawned <= 2 ? 'stairs' : type === 'crawler' ? (r < 0.75 ? 'tunnel' : 'stairs') : S.two && r < 0.24 ? 'far' : r < 0.52 ? 'tunnel' : 'stairs'; if (type === 'brute' && how !== 'stairs' && r < 0.6) how = 'stairs'; }
    let sp = at, route = null;
    if (!sp && how === 'stairs') { // prefer exits away from the player
      const c = S.spawns.map((s) => ({ s, d: Math.hypot(s.x - pp.x, s.z - pp.z) })).filter((o) => o.d > 9); const list = c.length ? c : S.spawns.map((s) => ({ s, d: 1 }));
      sp = list[Math.floor(rng.r() * list.length)].s;
    } else if (!sp) {
      const end = pp.z > 0 ? -1 : 1, e = rng.chance(0.7) ? end : -end; // mostly from the tunnel further from the player
      const zc = clamp(pp.z + rng.f(-11, 11) + e * 4, -HL + 5, HL - 5), climb = [{ x: -0.62, y: PIT_Y, z: zc }, { x: 0.8, y: 0, z: zc, climb: type === 'brute' ? 1.3 : 1.7 }];
      if (how === 'far') {
        const cols = S.midCols || [], zx = cols.length ? cols.reduce((b, c) => (Math.abs(c + S.midStep / 2 - zc) < Math.abs(b - zc) ? c + S.midStep / 2 : b), 1e9) : zc; climb[0].z = climb[1].z = zx;
        if (rng.chance(0.5)) { sp = { x: -9.4, z: e * (HL - 1.5), y: 0 }; route = [{ x: -8.4, y: 0, z: zx + e * 3 }, { x: -7.9, y: 0, z: zx }, { x: -6.6, y: PIT_Y, z: zx, drop: true }, { x: -4.3, y: PIT_Y, z: zx }, { x: -2.9, y: PIT_Y, z: zx, hop: 0.5 }, ...climb]; }
        else { sp = { x: TX2 + rng.f(-0.5, 0.5), z: e * (HL + 9), y: PIT_Y }; route = [{ x: TX2, y: PIT_Y, z: zx + e * 2 }, { x: -4.3, y: PIT_Y, z: zx }, { x: -2.9, y: PIT_Y, z: zx, hop: 0.5 }, ...climb]; }
      } else { sp = { x: TX + rng.f(-0.7, 0.7), z: e * (HL + 7 + rng.f(0, 5)), y: PIT_Y }; route = [{ x: TX + rng.f(-0.6, 0.6), y: PIT_Y, z: zc + e * 1.5 }, ...climb]; }
    }
    const z = this.pool[vi].pop() || this.make(vi);
    z.spawn(type, sp.x + rng.f(-0.3, 0.3), sp.z + rng.f(-0.3, 0.3), rng.f(6.28), this.mult, rng);
    z.route = route; z.pos.y = route ? sp.y : g.heightAt(z.pos.x, z.pos.z); z.root.position.y = z.pos.y; z.how = how || 'placed';
    this.list.push(z); return z;
  }
  // walking a fixed path that is not ordinary floor: along the track bed, down off the far platform, up over the edge
  followRoute(z, dt, t) {
    const g = this.game, pl = g.player, wp = z.route[0]; z.age += dt; z.pd = Math.hypot(pl.pos.x - z.pos.x, pl.pos.z - z.pos.z);
    let speed = z.speed * (z.type === 'runner' ? 0.85 : 1 + Math.min(1, Math.max(0, z.pd - 15) / 10) * 0.9); if (z.stagger > 0) { z.stagger -= dt; speed *= 0.12; }
    let moved = 0;
    if (wp.climb) {
      if (z.climbK < 0) { z.climbK = 0; z.cx = z.pos.x; z.cy = z.pos.y; g.audio.play('climb', { pos: z.pos, vol: 0.7 }); }
      z.climbK = Math.min(1, z.climbK + dt / wp.climb * (z.stagger > 0 ? 0.3 : 1)); const k = z.climbK;
      z.pos.x = lerp(z.cx, wp.x, smoothstep(0.4, 1, k)); z.pos.y = lerp(z.cy, wp.y, smoothstep(0, 0.72, k)); z.yaw += clamp(angleDelta(z.yaw, Math.PI / 2), -6 * dt, 6 * dt);
      if (k >= 1) { z.climbK = -1; z.route.shift(); }
    } else {
      let dx = wp.x - z.pos.x, dz = wp.z - z.pos.z; const d = Math.hypot(dx, dz) || 1e-4; dx /= d; dz /= d;
      // keep a little apart from the others on the same path
      let sx = 0, sz = 0; for (const o of this.list) { if (o === z || o.state !== 'alive' || !o.route) continue; const ox = z.pos.x - o.pos.x, oz = z.pos.z - o.pos.z, od = Math.hypot(ox, oz); if (od < 0.8 && od > 1e-4) { sx += ox / od * (0.8 - od); sz += oz / od * (0.8 - od); } }
      const step = Math.min(d, speed * dt); z.pos.x += dx * step + sx * dt * 1.5; z.pos.z += dz * step + sz * dt * 1.5; moved = step;
      const ty = wp.hop ? wp.y + wp.hop * Math.sin(clamp(d / 1.4, 0, 1) * Math.PI) : wp.y;
      z.pos.y = wp.drop ? Math.max(wp.y, z.pos.y - 5 * dt * clamp(1.6 - d, 0, 1)) : damp(z.pos.y, ty, 9, dt);
      z.yaw += clamp(angleDelta(z.yaw, Math.atan2(dx, dz)), -4 * dt, 4 * dt);
      if (d < 0.22) z.route.shift();
    }
    z.speedNow = moved / Math.max(dt, 1e-4); z.phase += moved / (z.T.stride * 1.9 * z.scale + 0.25) * Math.PI;
    z.root.position.set(z.pos.x, z.pos.y, z.pos.z); z.root.rotation.y = z.yaw; z.animate(dt, t); z.root.updateMatrixWorld(true);
    if (!z.route.length) { z.route = null; z.pos.y = 0; }
    this.voice(z, dt, moved, z.pd);
  }
  voice(z, dt, moved, pd) {
    const g = this.game;
    z.groanT -= dt; if (z.groanT <= 0) { z.groanT = 3.5 + Math.random() * 6; if (pd < 34) g.audio.play(z.type === 'brute' ? 'groan_low' : z.type === 'runner' ? 'screech' : z.type === 'crawler' ? 'crawler' : z.type === 'bloater' ? 'bloat_gurgle' : 'groan', { pos: z.pos, vol: 0.55, rate: (z.type === 'brute' ? 0.75 : 0.85) + Math.random() * 0.4 }); }
    if (z.speedNow > 0.4 && z.type !== 'crawler') { z.stepT = (z.stepT || 0) + moved; if (z.stepT > 1.1 * z.scale) { z.stepT = 0; if (pd < 14) g.audio.play('zstep', { pos: z.pos, vol: z.type === 'brute' ? 0.5 : 0.22, rate: z.type === 'brute' ? 0.6 : 0.9 + Math.random() * 0.3 }); } }
  }
  // where should this zombie walk to right now?
  navTarget(z, out) {
    const g = this.game, S = g.station, pp = g.player.pos, tr = g.train;
    const zr = S.regionAt(z.pos.x, z.pos.z), pr = S.regionAt(pp.x, pp.z);
    const pCar = g.trainDocked ? tr.carAt(pp.x, pp.z) : -1, zCar = g.trainDocked ? tr.carAt(z.pos.x, z.pos.z) : -1;
    if (zr.d > 0 && !(pr.c === zr.c && pr.d >= zr.d)) { const c = S.corridors[zr.c]; const w = zr.d === 2 ? c.corner : c.out; return out.set(w.x, 0, w.z); }
    if (zr.d > 0 && pr.c === zr.c && pr.d > zr.d) { const c = S.corridors[zr.c]; if (Math.hypot(z.pos.x - c.corner.x, z.pos.z - c.corner.z) > 0.8) return out.set(c.corner.x, 0, c.corner.z); }
    if (zr.d === 0 && pr.d > 0 && zCar < 0) { const c = S.corridors[pr.c]; const w = c.inside; return out.set(w.x, 0, w.z); }
    if (pCar >= 0 && zCar !== pCar) { // go through the nearest door of the player's car
      if (zCar >= 0) { let best = null, bd = 1e9; for (const d of tr.doorPoints()) { if (d.car !== zCar) continue; const dd = Math.abs(d.z - z.pos.z); if (dd < bd) { bd = dd; best = d; } } return out.set(0.8, 0, best.z); }
      let best = null, bd = 1e9; for (const d of tr.doorPoints()) { if (d.car !== pCar) continue; const dd = Math.abs(d.z - z.pos.z) + Math.abs(d.z - pp.z) * 0.5; if (dd < bd) { bd = dd; best = d; } }
      if (Math.abs(z.pos.z - best.z) > 0.25 && z.pos.x > 0.3) return out.set(0.55, 0, best.z);
      return out.set(-1.62, 0, best.z);
    }
    if (pCar < 0 && zCar >= 0) { let best = null, bd = 1e9; for (const d of tr.doorPoints()) { if (d.car !== zCar) continue; const dd = Math.abs(d.z - z.pos.z); if (dd < bd) { bd = dd; best = d; } } return out.set(Math.abs(z.pos.z - best.z) > 0.3 ? -1.62 : 0.9, 0, best.z); }
    return out.copy(pp);
  }
  update(dt, t) {
    const g = this.game, pl = g.player; this.stamp++;
    // spawning
    if (this.active && this.queue.length && g.spawningAllowed) {
      this.spawnT -= dt;
      if (this.spawnT <= 0 && this.alive < this.cap) { this.spawnOne(this.queue.pop()); this.spawnT = this.interval * (0.6 + this.rng.r() * 0.8); }
    }
    const list = this.list;
    for (let i = list.length - 1; i >= 0; i--) {
      const z = list[i];
      if (z.state === 'alive') { if (z.route) this.followRoute(z, dt, t); else this.think(z, dt, t); }
      else if (z.state === 'ragdoll') { z.ragStep(Math.min(dt, 0.033), g); }
      else if (z.state === 'corpse') { z.corpseT += dt; if (z.sink) { z.sink += dt; for (const a of z.rag.p) a.y -= dt * 0.25; z.ragToBones(); if (z.sink > 2.2) { z.root.visible = false; z.rag = null; this.pool[z.vi].push(z); list.splice(i, 1); } } }
    }
    // gas left by a burst bloater burns whoever stands in it
    for (let i = this.gas.length - 1; i >= 0; i--) { const c = this.gas[i]; c.t -= dt; c.tick -= dt; if (c.t <= 0) { this.gas.splice(i, 1); continue; } if (c.tick <= 0) { c.tick = 0.55; if (Math.hypot(pl.pos.x - c.x, pl.pos.z - c.z) < 2.3 && Math.abs(pl.pos.y - c.y) < 2) pl.hurt(5, c.x, c.z); } }
    // keep the number of bodies on the floor in check
    let corpses = 0; for (const z of list) if (z.state === 'corpse' && !z.sink) corpses++;
    if (corpses > g.maxCorpses) { let oldest = null; for (const z of list) if (z.state === 'corpse' && !z.sink && (!oldest || z.corpseT > oldest.corpseT)) oldest = z; if (oldest) oldest.sink = 0.001; }
  }
  think(z, dt, t) {
    const g = this.game, pl = g.player, T = z.T; z.age += dt;
    const tgt = this.navTarget(z, _v2); const direct = tgt.x === pl.pos.x && tgt.z === pl.pos.z;
    if (z.detour) { z.detour.t -= dt; if (z.detour.t <= 0 || Math.hypot(z.detour.x - z.pos.x, z.detour.z - z.pos.z) < 0.4) z.detour = null; else tgt.set(z.detour.x, 0, z.detour.z); }
    let dx = tgt.x - z.pos.x, dz = tgt.z - z.pos.z; const dist = Math.hypot(dx, dz) || 1e-4; dx /= dist; dz /= dist;
    const pd = Math.hypot(pl.pos.x - z.pos.x, pl.pos.z - z.pos.z); z.pd = pd;
    // separation from other zombies
    let sx = 0, sz = 0;
    for (const o of this.list) { if (o === z || o.state !== 'alive') continue; const ox = z.pos.x - o.pos.x, oz = z.pos.z - o.pos.z, d = Math.hypot(ox, oz), min = z.radius + o.radius + 0.25; if (d < min && d > 1e-4) { const k = (min - d) / min; sx += ox / d * k; sz += oz / d * k; } }
    let speed = z.speed; if (pd > 15 && z.type !== 'runner') speed *= 1 + Math.min(1, (pd - 15) / 10) * 0.9; // far away and half seen, they close the distance quicker
    if (z.stagger > 0) { z.stagger -= dt; speed *= 0.12; }
    const reach = T.reach * (0.8 + z.scale * 0.2);
    if (z.attackT >= 0) {
      z.attackT += dt; speed *= 0.25;
      if (!z.didHit && z.attackT > T.atk * 0.47) { z.didHit = true; if (pd < reach + 0.35 && pl.alive && Math.abs(angleDelta(z.yaw, Math.atan2(pl.pos.x - z.pos.x, pl.pos.z - z.pos.z))) < 1.1) { pl.hurt(z.dmg, z.pos.x, z.pos.z); g.audio.play('bite', { pos: z.pos, vol: 0.9 }); } else g.audio.play('swipe', { pos: z.pos, vol: 0.5 }); }
      if (z.attackT >= T.atk) { z.attackT = -1; z.attackCd = 0.7 + Math.random() * 0.7; }
    } else {
      z.attackCd -= dt;
      if (direct && pd < reach && z.attackCd <= 0 && pl.alive) { z.attackT = 0; z.didHit = false; g.audio.play(z.type === 'brute' ? 'brute_roar' : 'snarl', { pos: z.pos, vol: 0.8, rate: z.type === 'brute' ? 1 : 0.9 + Math.random() * 0.3 }); }
    }
    if (!pl.alive) speed *= 0.35;
    const stop = direct && pd < reach * 0.72;
    const wx = stop ? 0 : (dx + sx * 1.4) * speed, wz = stop ? 0 : (dz + sz * 1.4) * speed;
    z.vel.x = damp(z.vel.x, wx, 6, dt); z.vel.z = damp(z.vel.z, wz, 6, dt);
    const ox = z.pos.x, oz = z.pos.z;
    g.moveBody(z.pos, z.vel.x * dt, z.vel.z * dt, z.radius, true);
    // never stand inside the player
    { const ex = z.pos.x - pl.pos.x, ez = z.pos.z - pl.pos.z, ed = Math.hypot(ex, ez), minD = 0.85 + z.radius; if (ed < minD && ed > 1e-4 && pl.alive) g.moveBody(z.pos, ex / ed * (minD - ed), ez / ed * (minD - ed), z.radius, true); }
    const moved = Math.hypot(z.pos.x - ox, z.pos.z - oz); z.speedNow = moved / Math.max(dt, 1e-4);
    // nudge sideways when blocked
    // blocked: first shuffle sideways, and if that does not free it, walk round by way of a point off to one side (never moved by magic)
    if (!stop && speed > 0.3 && z.stagger <= 0 && z.attackT < 0 && z.speedNow < speed * 0.25) {
      z.stuckT += dt; const sgn = (Math.floor(z.age / 3 + z.style.ph) % 2) ? 1 : -1;
      if (z.stuckT > 0.4) g.moveBody(z.pos, -dz * sgn * speed * dt * 1.5, dx * sgn * speed * dt * 1.5, z.radius, true);
      if (z.stuckT > 1.6 && !z.detour) { z.detour = { x: z.pos.x - dz * sgn * 1.8 - dx * 0.6, z: z.pos.z + dx * sgn * 1.8 - dz * 0.6, t: 2.2 }; z.stuckT = 0; z.stuckN = (z.stuckN || 0) + 1; }
    } else z.stuckT = Math.max(0, z.stuckT - dt * 2);
    z.phase += moved / (T.stride * 1.9 * z.scale + 0.25) * Math.PI;
    const face = pd < 3 && direct ? Math.atan2(pl.pos.x - z.pos.x, pl.pos.z - z.pos.z) : Math.atan2(dx + sx * 0.3, dz + sz * 0.3);
    z.yaw += clamp(angleDelta(z.yaw, face), -4 * dt, 4 * dt);
    z.pos.y = damp(z.pos.y, g.heightAt(z.pos.x, z.pos.z), 12, dt);
    z.root.position.set(z.pos.x, z.pos.y, z.pos.z); z.root.rotation.y = z.yaw;
    z.animate(dt, t);
    z.root.updateMatrixWorld(true);
    this.voice(z, dt, moved, pd);
  }
  // nearest hit along a ray among living zombies (and fresh rag-dolls)
  rayHit(ro, rd, tMax) {
    let best = null;
    for (const z of this.list) { if (z.state !== 'alive') continue; const h = z.rayHit(ro, rd, best ? best.t : tMax, this.stamp); if (h) { h.z = z; best = h; } }
    return best;
  }
  damage(z, amount, zone, dir, point, w) {
    if (z.state !== 'alive') return false;
    const g = this.game; const mult = zone === 'head' ? (w ? w.head : 2) : zone === 'limb' ? 0.7 : 1;
    z.hp -= amount * mult;
    // flinch: push the torso (or snap the head) the way the bullet was going
    const cy = Math.cos(z.yaw), sy = Math.sin(z.yaw); const lx = dir.x * cy - dir.z * sy, lz = dir.x * sy + dir.z * cy; const k = clamp(amount / 30, 0.4, 2.5);
    if (zone === 'head') { z.hit.hvp -= lz * 9 * k; z.hit.vy += lx * 5 * k; } else { z.hit.vp -= lz * 5 * k; z.hit.vy += lx * 5 * k * (Math.random() > 0.5 ? 1 : -1) * 0.4 + lx * 3; z.hit.vr += (Math.random() - 0.5) * 3 * k; }
    if (z.type !== 'brute' || amount > 60) { z.stagger = Math.max(z.stagger, clamp(amount / 100, 0.12, 0.6)); z.vel.x += dir.x * amount * 0.02; z.vel.z += dir.z * amount * 0.02; }
    if (z.hp <= 0) { this.kill(z, _v.copy(dir).multiplyScalar(clamp(amount * 0.12, 2.5, 9)).setY(1.2), point, zone === 'head'); return true; }
    if (Math.random() < 0.5) g.audio.play('hurt', { pos: z.pos, vol: 0.5, rate: 0.85 + Math.random() * 0.4 });
    return false;
  }
  kill(z, impulse, point, headshot = false) {
    const g = this.game; z.hp = 0; z.startRagdoll(impulse, point, g); this.killed++;
    g.audio.play('death', { pos: z.pos, vol: 0.8, rate: (z.type === 'brute' ? 0.7 : 0.9) + Math.random() * 0.3 });
    g.onKill(z, headshot);
    if (z.type === 'bloater' && !z.burst) { // it goes off like a bag of gas
      z.burst = true; const p = _v3.set(z.pos.x, z.pos.y + 1.0 * z.scale, z.pos.z).clone(), pl = g.player;
      g.fx.gasBurst(p); g.audio.play('bloat_burst', { pos: p, vol: 1.0 }); this.gas.push({ x: p.x, y: z.pos.y, z: p.z, t: 5, tick: 0.3 }); g.fx.emitter('toxic', p, 5);
      const pd = Math.hypot(pl.pos.x - p.x, pl.pos.z - p.z); if (pd < 3.2 && Math.abs(pl.pos.y - z.pos.y) < 2) pl.hurt(20 * (1 - pd / 3.4), p.x, p.z);
      for (const o of this.list) { if (o === z || o.state !== 'alive') continue; const d = Math.hypot(o.pos.x - p.x, o.pos.z - p.z); if (d < 3) { o.hp -= 45 * (1 - d / 3.2); o.stagger = Math.max(o.stagger, 0.7); o.hit.vp -= 4; if (o.hp <= 0) this.kill(o, new THREE.Vector3(o.pos.x - p.x, 1.5, o.pos.z - p.z).normalize().multiplyScalar(5), null); } }
    }
  }
  blast(p, radius, dmg) {
    for (const z of this.list) {
      if (z.state === 'alive') {
        _v.set(z.pos.x, z.pos.y + 0.9 * z.scale, z.pos.z); const d = _v.distanceTo(p); if (d > radius) continue;
        const k = 1 - d / radius; _v.sub(p).normalize(); const amount = dmg * k * k + 40 * k;
        z.hp -= amount; z.hit.vp += -6 * k; z.stagger = 0.8 * k;
        if (z.hp <= 0) this.kill(z, _v2.copy(_v).multiplyScalar(4 + 13 * k).setY(3 + 7 * k), null);
      } else if (z.state === 'ragdoll' || z.state === 'corpse') { // throw bodies around
        const c = z.rag.p[RP.chest]; const d = c.distanceTo(p); if (d > radius) continue; const k = 1 - d / radius;
        for (let i = 0; i < z.rag.p.length; i++) { _v.subVectors(z.rag.p[i], p).normalize(); z.rag.o[i].addScaledVector(_v, -(0.06 + 0.16 * k)).y -= 0.07 * k; }
        if (z.state === 'corpse' && !z.sink) { z.state = 'ragdoll'; z.rag.t = 2; z.rag.still = 0; }
      }
    }
  }
  // blind and choke everything near p for a while (extinguisher gas)
  stun(p, radius, secs) { for (const z of this.list) if (z.state === 'alive' && Math.hypot(z.pos.x - p.x, z.pos.z - p.z) < radius) z.stagger = Math.max(z.stagger, secs); }
  shiftBodies(dz) { for (const z of this.list) if (z.rag) z.shiftRag(dz); }
}
