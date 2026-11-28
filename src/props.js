// Signage, furniture, services and dirt for a station.
import * as THREE from 'three';
import { Builder } from './builder.js';
import { flat, std } from './materials.js';
import * as SG from './signs.js';
import * as T from './textures.js';
import { clamp } from './util.js';

import { HL, PIT_Y, PIT_X0, TX, CH, span } from './consts.js';
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// A loose or fixed object in the station. Bullets wear it down and break it in its own way; a blast throws it around.
// Its group origin is the centre of its box.
const KIND = {
  thing: { hp: 4 }, vending: { hp: 7 }, ticket: { hp: 5 }, bench: { hp: 5 }, benchSteel: { hp: 6 }, benchBlock: { hp: 1e9 }, bin: { hp: 2 }, luggage: { hp: 2 }, cone: { hp: 1e9 },
  barricade: { hp: 3 }, sign: { hp: 3 }, board: { hp: 3 }, clock: { hp: 2 },
  pot: { hp: 1.5 }, cabinet: { hp: 1e9 }, // (Aqua Line: a terracotta plant pot; a wall cabinet that dents but stays put)
};
export class Prop {
  constructor(S, group, { half, collider = true, fixed = false, hang = false, mass = 1, onBreak = null, kind = 'thing', smash = null, color = 0x6a6a6a }) {
    this.S = S; this.group = group; this.half = half; this.fixed = fixed; this.hang = hang; this.mass = mass; this.onBreak = onBreak; this.smash = smash;
    this.kind = kind; this.hp = KIND[kind].hp; this.broken = false; this.dead = false; this.blocks = collider && !hang; this.color = new THREE.Color(color);
    this.state = 0; this.vel = V3(0, 0, 0); this.ang = V3(0, 0, 0); this.rest = 0; this.charred = false;
    S.group.add(group); S.props.push(this); group.userData.prop = this;
    if (collider) { const p = group.position; this.col = { x0: p.x - half.x, x1: p.x + half.x, z0: p.z - half.z, z1: p.z + half.z }; (S.B ? S.B.colliders : S.colliders).push(this.col); }
    group.traverse((o) => { if (o.isMesh && o.visible) { o.castShadow = true; o.receiveShadow = true; } });
  }
  // its lights go out, its screen dies (once)
  kill() { if (this.dead) return; this.dead = true; if (this.onBreak) this.onBreak(); }
  char() {
    if (this.charred) return; this.charred = true; const S = this.S; S.charCache = S.charCache || new Map();
    this.group.traverse((o) => {
      if (!o.isMesh || !o.visible || !o.material.color) return;
      let m = S.charCache.get(o.material.uuid);
      if (!m) { m = o.material.clone(); m.color.multiplyScalar(0.16); if (m.emissive) { m.emissive.setScalar(0); m.emissiveIntensity = 0; } m.roughness = 1; S.charCache.set(o.material.uuid, m); S.disposables.push(m); }
      o.material = m;
    });
    this.kill();
  }
  // tipped over or thrown
  topple(dir, power) {
    if (this.fixed) return;
    if (this.col) { this.col.x0 = this.col.x1 = 1e6; this.col = null; }
    const k = power / this.mass;
    this.vel.set(dir.x * k, Math.abs(dir.y) * k * 0.6 + k * 0.45, dir.z * k);
    this.ang.set((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 9);
    this.state = 1; this.rest = 0; this.bumped = false;
  }
  knock(dir, power) { this.char(); this.topple(dir, power); }
  // rocked by a hit (Aqua Line): a tilt about the foot, towards where the round was going, sprung back with a wobble
  rock(dir, amount) {
    if (this.fixed || this.hang || this.state === 1) return;
    const R = this.wob || (this.wob = { ax: new THREE.Vector3(), a: 0, v: 0, q0: this.group.quaternion.clone(), p0: this.group.position.clone() });
    if (R.a === 0 && R.v === 0) { R.q0.copy(this.group.quaternion); R.p0.copy(this.group.position); }
    R.ax.set(dir.z, 0, -dir.x); if (R.ax.lengthSq() < 1e-6) R.ax.set(1, 0, 0); R.ax.normalize(); R.v += amount / this.mass;
  }
  // knocked past its balance: it goes over on that edge, hits the floor, settles and is in the way where it lies
  fallOver(dir, v = 1.5, max = Math.PI / 2 - 0.06, dy = 0) { if (dy && this.wob) { this.group.position.copy(this.wob.p0); this.group.quaternion.copy(this.wob.q0); this.wob = null; } this.group.position.y += dy; this.rock(dir, 0); const R = this.wob; if (!R) return; R.fall = true; R.v = Math.max(R.v, v); R.a = Math.max(R.a, 0.05); R.max = max; if (this.col) { this.col.x0 = this.col.x1 = 1e6; this.col = null; } }
  wobble(dt) {
    const R = this.wob;
    if (R.fall) { // gravity tips it further the further it leans
      R.v += 16 * Math.sin(R.a + 0.08) * dt; R.a += R.v * dt;
      if (R.a >= R.max) { R.a = R.max; if (R.v > 1.2) { R.v *= -0.22; if (!this.bumped && this.S.emit) { this.bumped = true; this.S.emit('prop_topple', this.group.position, { vol: 0.8 }); } } else { R.v = 0; R.done = true; } }
    } else {
      R.v += (-R.a * 90 - R.v * 7) * dt; R.a += R.v * dt; if (R.a < 0) { R.a = 0; R.v = Math.abs(R.v) * 0.35; } // (it rocks on its edge and comes down on its base)
      if (R.a > 0.42) { R.fall = true; R.max = Math.PI / 2 - 0.06; } // over it goes
    }
    const g = this.group, base = _bp.copy(R.p0), dx = -R.ax.z, dz = R.ax.x, ext = Math.abs(dx) * this.half.x + Math.abs(dz) * this.half.z; base.y -= this.half.y; base.x += dx * ext; base.z += dz * ext; // (it tips on the edge it leans to)
    _q.setFromAxisAngle(R.ax, R.a); g.quaternion.copy(_q).multiply(R.q0); g.position.copy(R.p0).sub(base).applyQuaternion(_q).add(base);
    if (!R.fall && R.a === 0 && Math.abs(R.v) < 0.02) { g.quaternion.copy(R.q0); g.position.copy(R.p0); R.v = 0; }
    if (R.done) { // lying still: solid to walk into as it now lies
      this.wob = null; this.state = 2; g.updateMatrixWorld(true);
      if (this.blocks) { const b = _bb.setFromObject(g), gz = this.S.group.position.z; this.col = { x0: b.min.x, x1: b.max.x, z0: b.min.z - gz, z1: b.max.z - gz }; this.S.colliders.push(this.col); }
    }
  }
  // a bullet hits it. point/normal/dir are in world space.
  shot(game, point, normal, dir, w) {
    this.hp -= w.pellets > 1 ? 0.5 : w.dmg > 30 ? 1.5 : 1;
    if (this.S.aqua && this.hang && !this.dead && this.hp <= KIND[this.kind].hp * 0.5 && this.hp > 0) { // a screen or a lit sign dies before it falls
      this.kill(); game.fx.sparks(point, 16, 3); game.fx.emitter('spark', point, 3 + Math.random() * 3); game.audio.play('spark', { pos: point, vol: 0.8 }); game.audio.play('zap', { pos: point, vol: 0.6 }); if (this.kind === 'board') game.audio.play('glass_break', { pos: point, vol: 0.5, rate: 1.4 });
    }
    if (this.hp <= 0 && !this.broken) { this.breakNow(game, point, normal, dir); return; }
    const A = game.audio;
    if (this.S.aqua) { // Aqua Line: what each thing does when a round goes in
      if (this.kind === 'cabinet' || this.kind === 'benchSteel') { A.play('metal_dent', { pos: point, vol: 0.7, gap: 0.04 }); return; }
      if (this.kind === 'thing' || this.kind === 'pot') { this.rock(dir, (w.pellets > 1 ? 0.5 : 1) * (this.kind === 'pot' ? 0.9 : 1.4)); if (this.kind === 'thing') A.play('metal_dent', { pos: point, vol: 0.6, gap: 0.04 }); return; }
      if (this.kind === 'luggage') { if (this.state !== 1) this.topple(_ax.set(dir.x, 0.35, dir.z), 0.5 + Math.random() * 0.6); return; } // a bag or a shoe jumps
    }
    if (this.kind === 'cone' || this.kind === 'luggage' || (this.broken && this.mass < 1)) { if (this.state !== 1) this.topple(_ax.set(dir.x, 0.25, dir.z), 1.3 + Math.random()); }
    else if (this.kind === 'bin' || this.kind === 'benchSteel') A.play('metal_dent', { pos: point, vol: 0.7, gap: 0.04 });
    else if ((this.kind === 'vending' || this.kind === 'ticket') && !this.dead && this.hp < KIND[this.kind].hp * 0.5 && Math.random() < 0.5) { game.fx.sparks(point, 6, 2); A.play('spark', { pos: point, vol: 0.5 }); }
  }
  breakNow(game, point, normal, dir) {
    if (this.broken) return; this.broken = true;
    const fx = game.fx, A = game.audio, S = this.S, lp = V3(point.x, point.y, point.z - S.group.position.z), up = _ax.set(dir.x * 0.4, 0.5, dir.z * 0.4).clone();
    switch (this.kind) {
      case 'vending':
        this.kill(); fx.glassBurst(point, normal, 0.9, 1.4); fx.cans(lp, normal, 11); fx.sparks(point, 16, 3.5); fx.emitter('spark', point, 6);
        A.play('vend_break', { pos: point, vol: 1.0 }); A.play('glass_break', { pos: point, vol: 0.8 });
        if (Math.random() < 0.6) game.dropPickup(point.x + normal.x * 0.9, point.z + normal.z * 0.9, 'health');
        break;
      case 'ticket': this.kill(); fx.glassBurst(point, normal, 0.5, 0.4); fx.sparks(point, 14, 3); fx.emitter('spark', point, 5); A.play('glass_break', { pos: point, vol: 0.7 }); A.play('spark', { pos: point, vol: 0.8 }); break;
      case 'bench': if (this.smash) this.smash(); fx.planks(lp, up, this.color, 6, 0.9); fx.dust(point, 3, 0.8, 0.5); A.play('wood_break', { pos: point, vol: 0.9 }); break;
      case 'benchSteel': this.topple(_ax.set(dir.x, 0.2, dir.z), 3.2); A.play('metal_dent', { pos: point, vol: 0.9 }); break;
      case 'pot': { // the terracotta bursts, the soil spills, the plant goes over
        const gp = this.group.position, base = V3(gp.x, 0.22, gp.z);
        this.group.traverse((o) => { if (o.isMesh && o.userData.finish !== 'soft') { o.visible = false; o.userData.dead = true; } if (o.isMesh && o.userData.finish === 'soft' && o.geometry.type === 'CylinderGeometry') { o.visible = false; o.userData.dead = true; } });
        fx.rubble(base, up, _terra, 18, 2.6, 0.9); fx.rubble(base, up, _soil, 12, 1.4, 0.6); fx.dust(point, 5, 0.8, 0.32);
        A.play('tile_break', { pos: point, vol: 0.9 }); A.play('debris', { pos: point, vol: 0.4, delay: 0.05 });
        this.blocks = false; if (this.col) { this.col.x0 = this.col.x1 = 1e6; this.col = null; }
        this.half.y = 0.04; this.fallOver(dir, 2.2, 1.32, -0.36); break; // (down onto the floor where the pot was, and over on its leaves)
      }
      case 'cabinet': this.char(); break;
      case 'barricade': if (this.smash) this.smash(); fx.planks(lp, up, this.color, 5, 0.9); A.play('wood_break', { pos: point, vol: 0.9 }); this.topple(_ax.set(dir.x, 0.3, dir.z), 2.2); break;
      case 'bin': this.topple(_ax.set(dir.x, 0.1, dir.z), 2.4); fx.scraps(lp, up, _white, 9, 0.2); A.play('metal_dent', { pos: point, vol: 0.9 }); break;
      case 'luggage': this.topple(_ax.set(dir.x, 0.5, dir.z), 2.6); fx.scraps(lp, up, this.color, 7, 0.16); fx.dust(point, 2, 0.6, 0.45); break;
      case 'sign': case 'board': case 'clock':
        this.kill(); fx.sparks(point, 12, 3); if (this.kind === 'clock') { fx.glassBurst(point, normal, 0.5, 0.5); A.play('glass_break', { pos: point, vol: 0.6 }); } else A.play('spark', { pos: point, vol: 0.8 });
        this.fixed = false; this.topple(_ax.set(dir.x * 0.3, 0, dir.z * 0.3), 0.8); break;
      default: if (this.S.aqua && this.kind === 'thing') { this.fallOver(dir, 1.2); A.play('metal_dent', { pos: point, vol: 0.9 }); break; } this.topple(_ax.set(dir.x, 0.3, dir.z), 2); // (Aqua Line: the map stand goes over on its edge)
    }
  }
  update(dt) {
    if (this.state !== 1) return;
    const g = this.group, p = g.position, S = this.S, r = Math.min(this.half.x, this.half.y, this.half.z) + 0.04;
    this.vel.y -= 12 * dt; p.addScaledVector(this.vel, dt);
    const a = this.ang, w = a.length();
    if (w > 0.01) { _q.setFromAxisAngle(_ax.copy(a).divideScalar(w), w * dt); g.quaternion.premultiply(_q); }
    const ground = p.x < 0.0 ? PIT_Y : 0, xMin = S.propX0 ?? (S.two ? -7.0 : PIT_X0 + 0.4), hl = S.HL ?? HL;
    if (p.y - r < ground) {
      p.y = ground + r; if (this.vel.y < -1.5 && !this.bumped) { this.bumped = true; if (S.emit) S.emit(this.kind === 'sign' || this.kind === 'board' || this.kind === 'clock' ? 'clang' : 'prop_topple', p, { vol: 0.8 }); }
      this.vel.y *= -0.28; this.vel.x *= 0.72; this.vel.z *= 0.72; a.multiplyScalar(0.6);
      if (this.vel.lengthSq() < 0.5) this.rest += dt * 4;
    }
    if (p.x > S.PW - 0.4) { p.x = S.PW - 0.4; this.vel.x *= -0.4; } if (p.x < xMin) { p.x = xMin; this.vel.x *= -0.4; }
    if (p.z > hl - 0.5) { p.z = hl - 0.5; this.vel.z *= -0.4; } if (p.z < -hl + 0.5) { p.z = -hl + 0.5; this.vel.z *= -0.4; }
    if (this.rest > 1) { // settle flat on the nearest face
      const axes = () => [_ax.set(1, 0, 0).applyQuaternion(g.quaternion).clone(), _ax.set(0, 1, 0).applyQuaternion(g.quaternion).clone(), _ax.set(0, 0, 1).applyQuaternion(g.quaternion).clone()];
      let best = 0, bd = -1; let ax = axes();
      const hh = [this.half.x, this.half.y, this.half.z], tall = S.aqua ? 0.35 : 0; // (Aqua Line: a long thing only stands on its end if it lands nearly upright)
      ax.forEach((v, i) => { const sc = Math.abs(v.y) - (hh[i] > 0.5 ? tall : 0); if (sc > bd) { bd = sc; best = i; } });
      const up = ax[best]; _q.setFromUnitVectors(up, _ax.set(0, Math.sign(up.y) || 1, 0)); g.quaternion.premultiply(_q);
      const h = [this.half.x, this.half.y, this.half.z]; p.y = ground + h[best]; this.state = 2;
      if (this.blocks && ground === 0 && p.x > 0.5) { // lying on the platform: it is in the way again
        ax = axes(); const ex = Math.abs(ax[0].x) * h[0] + Math.abs(ax[1].x) * h[1] + Math.abs(ax[2].x) * h[2], ez = Math.abs(ax[0].z) * h[0] + Math.abs(ax[1].z) * h[1] + Math.abs(ax[2].z) * h[2];
        this.col = { x0: p.x - ex, x1: p.x + ex, z0: p.z - ez, z1: p.z + ez }; S.colliders.push(this.col);
      }
    }
  }
}
const _white = new THREE.Color(0xd8d6ce), _terra = new THREE.Color(0xa65a3a), _soil = new THREE.Color(0x2a221c);
const _q = new THREE.Quaternion(), _ax = new THREE.Vector3(), _bp = new THREE.Vector3(), _bb = new THREE.Box3();

function ctx(S) {
  const { M, lib, group, cfg, rng, PW } = S, C = M;
  const texOf = (canvas, o) => { const t = lib.tex(canvas, { repeat: false, ...o }); S.disposables.push(t); return t; };
  const posterCache = new Map();
  const posterTex = (kind, seed) => { const k = kind + ':' + seed; if (!posterCache.has(k)) posterCache.set(k, texOf(SG.poster(kind, seed, { dirt: 0.35 + cfg.decay * 0.5, torn: 0.15 + cfg.decay * 0.5 }))); return posterCache.get(k); };
  // point and inward normal on a long wall
  const wallPoint = (side, z, y) => {
    if (S.vault && y > S.vault.y0) {
      const { cx, y0, R } = S.vault; let a = Math.asin(clamp((y - y0) / R, -1, 1)); if (side === 'far') a = Math.PI - a;
      return { p: V3(cx + R * Math.cos(a), y, z), n: V3(-Math.cos(a), -Math.sin(a), 0) };
    }
    if (side === 'back') return { p: V3(PW, y, z), n: V3(-1, 0, 0) };
    return { p: V3(S.two ? -10.8 : PIT_X0, y, z), n: V3(1, 0, 0) };
  };
  // a flat sign/poster mesh; destroyed by blasts
  const plate = (tex, w, h, p, n, { glow = 0, off = 0.012, rough = 0.55, breakable = true, both = false, parent = group, roll = 0, shoot = true, paper = false } = {}) => {
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: rough, metalness: 0, side: both ? THREE.DoubleSide : THREE.FrontSide });
    if (glow) { mat.emissive = new THREE.Color(0xffffff); mat.emissiveMap = tex; mat.emissiveIntensity = glow; }
    S.disposables.push(mat);
    const mesh = new THREE.Mesh(planeGeo, mat); mesh.scale.set(w, h, 1);
    mesh.position.copy(p).addScaledVector(n, off);
    if (parent === group) mesh.lookAt(_ax.copy(mesh.position).add(n)); else mesh.quaternion.setFromUnitVectors(_zz, n);
    if (roll) mesh.rotateZ(roll);
    mesh.receiveShadow = true; parent.add(mesh);
    if (parent === group) {
      let rec = null;
      if (shoot) { // bullets mark it; enough of them tear a poster down or kill a lit sign
        const nn = n.clone().normalize(), t = Math.abs(nn.y) > 0.9 ? V3(1, 0, 0) : V3(nn.z, 0, -nn.x).normalize(), up = V3().crossVectors(nn, t).normalize();
        rec = { mesh, mat, p: p.clone().addScaledVector(nn, off), n: nn, t, up, w, h, glow, paper, hp: glow ? 2 : paper ? 6 : 1e9, gone: false }; S.plates.push(rec); mesh.userData.plate = rec;
      }
      if (breakable) S.breakables.push({ x: p.x, y: p.y, z: p.z, r: Math.max(w, h) * 0.45, hit: () => { mesh.visible = false; if (rec) rec.gone = true; } });
    }
    return mesh;
  };
  return { M, C, lib, group, cfg, rng, PW, texOf, posterTex, wallPoint, plate, B: S.B, D: cfg.decay };
}
const planeGeo = new THREE.PlaneGeometry(1, 1);

export async function decorate(S, tick) {
  const K = ctx(S);
  S.decals = makeDecalMats(S, K);
  signage(S, K); await tick();
  furniture(S, K); await tick();
  services(S, K); await tick();
  dirt(S, K);
  S.updaters.push((t, dt) => { for (const p of S.props) if (p.state === 1) p.update(dt); });
  {
    const rat = new THREE.Group(); const fur = flat(0x2a221c, { roughness: 0.95 }); S.disposables.push(fur);
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), fur); body.scale.set(0.8, 0.75, 1.9); rat.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 5), fur); head.position.set(0, 0.005, 0.1); head.scale.set(0.9, 0.85, 1.3); rat.add(head);
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.008, 0.16, 4).rotateX(Math.PI / 2), flat(0x5a4a44, { roughness: 0.9 })); tail.position.z = -0.17; rat.add(tail);
    rat.visible = false; S.group.add(rat);
    let wait = 6 + K.rng.f(10), dir = 1, left = 0;
    S.updaters.push((t, dt) => {
      if (!rat.visible) { wait -= dt; if (wait <= 0) { dir = Math.random() < 0.5 ? 1 : -1; rat.position.set(-0.32 - Math.random() * 0.5, PIT_Y + 0.05, (Math.random() - 0.5) * HL * 1.3); rat.rotation.y = dir > 0 ? 0 : Math.PI; left = 7 + Math.random() * 10; rat.visible = true; if (S.emit) S.emit('squeak', rat.position, { vol: 0.5 }); } return; }
      const sp = 3.2 + Math.sin(t * 9) * 0.8; rat.position.z += dir * sp * dt; rat.position.y = PIT_Y + 0.05 + Math.abs(Math.sin(t * 22)) * 0.012; tail.rotation.y = Math.sin(t * 18) * 0.5; left -= sp * dt;
      if (left <= 0 || Math.abs(rat.position.z) > HL - 1) { rat.visible = false; wait = 9 + Math.random() * 18; }
    });
  }
}

// ---------------------------------------------------------------- signage
function signage(S, K) {
  const { C, M, cfg, rng, PW, texOf, posterTex, wallPoint, plate, B, group, D } = K;
  const line = cfg.line, dirtK = 0.3 + D * 0.5;
  const nameTex = texOf(SG.signName(cfg.name, { style: cfg.sign, line: cfg.accent, letter: line.letter, seed: cfg.seed, dirt: dirtK }));
  const nameTex2 = texOf(SG.signName(cfg.name, { style: cfg.sign, line: cfg.accent, letter: line.letter, seed: cfg.seed + 5, dirt: dirtK + 0.2 }));
  const yName = S.vault ? 2.45 : Math.min(2.25, S.top - 1.2);
  // far wall: big name signs with a frame
  const farNames = span(12.8, 6.4), backNames = [-0.79 * HL, -0.165 * HL, 0.165 * HL, 0.79 * HL];
  for (const z of farNames) {
    const { p, n } = wallPoint('far', z, yName + (S.two ? 0 : 0.1)); plate(rng.chance(0.5) ? nameTex : nameTex2, 3.6, 0.9, p, n, { off: 0.03 });
    if (!S.vault) B.box(C.darkMetal, 0.03, 0.98, 3.68, p.x + n.x * 0.012, p.y, z, { cast: false });
  }
  for (const z of backNames) { const { p, n } = wallPoint('back', z, yName); plate(nameTex2, 2.6, 0.65, p, n, { off: 0.03 }); if (!S.vault) B.box(C.darkMetal, 0.03, 0.72, 2.68, p.x + n.x * 0.012, p.y, z, { cast: false }); }
  // column plates
  const small = texOf(SG.signName(cfg.name, { style: cfg.sign === 'mosaic' ? 'enamel' : cfg.sign, line: cfg.accent, letter: line.letter, w: 512, h: 128, seed: cfg.seed + 9, dirt: dirtK }));
  S.columns.forEach(([x, z, r], i) => { if (r < 0.2 || i % 2) return; plate(small, 0.5, 0.125, V3(x - r, 1.95, z), V3(-1, 0, 0), { off: 0.006, breakable: false }); plate(small, 0.5, 0.125, V3(x + r, 1.95, z), V3(1, 0, 0), { off: 0.006, breakable: false }); });
  // posters along both walls, in frames
  const frame = (p, n, w, h) => { if (Math.abs(n.y) < 0.05) B.box(C.steel, 0.016, h + 0.08, w + 0.08, p.x, p.y, p.z, { cast: false }); };
  const mouths = S.corridors.filter((c) => c.d1[0] === 1).map((c) => c.mz);
  const clearOfMouth = (z, w) => mouths.every((m) => Math.abs(z - m) > 1.9 + w / 2);
  let kind = rng.int(0, 8);
  for (let z = -HL + 2.5; z < HL - 2.5; z += 1.5) {
    if (!clearOfMouth(z, 1.2) || backNames.some((q) => Math.abs(z - q) < 2.2) || rng.chance(0.25)) continue;
    const yc = S.vault ? 1.0 : 1.95; const { p, n } = wallPoint('back', z, yc);
    const ph = S.vault ? 1.05 : 1.5, pw = S.vault ? 0.7 : 1.0;
    plate(posterTex(kind++ % 9, rng.int(1, 3)), pw, ph, p, n, { paper: true }); frame(p, n, pw, ph); z += 0.3;
  }
  if (!S.two) for (let z = -HL + 2; z < HL - 2; z += 2.6) {
    if (farNames.some((q) => Math.abs(z - q) < 3.0) || rng.chance(0.2)) continue;
    const { p, n } = wallPoint('far', z, S.vault ? 0.75 : 1.3); const s = S.vault ? 0.9 : 1.5;
    plate(posterTex(kind++ % 9, rng.int(1, 3)), 1.0 * s, 1.5 * s, p, n, { paper: true }); frame(p, n, 1.0 * s, 1.5 * s);
  } else for (let z = -HL + 4; z < HL - 4; z += 3.4) { if (rng.chance(0.3)) continue; const { p, n } = wallPoint('far', z, 1.95); plate(posterTex(kind++ % 9, rng.int(1, 3)), 1.0, 1.5, p, n, { paper: true }); frame(p, n, 1.0, 1.5); }
  // network map in a case
  {
    const z = rng.pick([-9.2, 9.2]); const { p, n } = wallPoint('back', z, S.vault ? 1.0 : 1.9); const s = S.vault ? 0.75 : 1;
    const others = [line, ...rng.shuffle([{ color: 0x0a5eb0, letter: 'C', name: 'Harbour' }, { color: 0x1a8f4a, letter: 'E', name: 'Park' }, { color: 0xe38b1b, letter: 'M', name: 'Market' }, { color: 0x7a3b9e, letter: '7', name: 'Cross' }]).slice(0, 3)];
    plate(texOf(SG.metroMap(cfg.seed, others, cfg.name)), 1.6 * s, 1.2 * s, p, n, { glow: 0.25 }); frame(p, n, 1.6 * s, 1.2 * s);
  }
  // hanging direction signs + the next-train board + clock (flat-ceilinged and vaulted alike: hung on rods)
  const hangY = Math.min(2.85, S.top - 0.9);
  const mkHang = (z, x, tex, w, h) => {
    const g = new THREE.Group(); g.position.set(x, hangY, z);
    const pb = new Builder(); pb.box(C.darkMetal, w + 0.06, h + 0.06, 0.07, 0, 0, 0, { solid: 'metal' });
    const cy = S.ceilY(x); for (const s of [-1, 1]) pb.cyl(C.darkMetal, 0.012, 0.012, cy - hangY - h / 2, s * (w / 2 - 0.15), (cy - hangY) / 2 + h / 4, 0, { seg: 5 });
    S.solids.push(...pb.finish(g).solids);
    const pa = plate(tex, w, h, V3(0, 0, 0.037), V3(0, 0, 1), { glow: 0.5, parent: g, off: 0 }), pb2 = plate(tex, w, h, V3(0, 0, -0.037), V3(0, 0, -1), { glow: 0.5, parent: g, off: 0 });
    return new Prop(S, g, { half: V3(w / 2, h / 2, 0.05), collider: false, hang: true, fixed: true, kind: 'sign', onBreak: () => { pa.material.emissiveIntensity = 0.02; pb2.material.emissiveIntensity = 0.02; } });
  };
  const exitA = texOf(SG.signDir('Exit', { arrow: 'r', sub: 'Street level · Tickets', bullets: [[line.color, line.letter]], seed: cfg.seed }));
  const exitB = texOf(SG.signDir(`Platform ${cfg.platformNo}`, { arrow: 'l', sub: `${line.name} · towards ${cfg.nextName}`, seed: cfg.seed + 1 }));
  for (const z of [-0.66 * HL, -0.235 * HL, 0.235 * HL, 0.66 * HL]) mkHang(z, PW * 0.62, rng.chance(0.5) ? exitA : exitB, 2.2, 0.55);
  // LED next-train board
  {
    const g = new THREE.Group(); const x = PW * 0.36, z = 0.8; g.position.set(x, hangY - 0.05, z);
    const pb = new Builder(); pb.box(C.darkMetal, 1.9, 0.56, 0.16, 0, 0, 0, { solid: 'metal' }); const cy = S.ceilY(x); for (const s of [-1, 1]) pb.cyl(C.darkMetal, 0.014, 0.014, cy - hangY - 0.2, s * 0.8, (cy - hangY) / 2 + 0.15, 0, { seg: 5 }); S.solids.push(...pb.finish(g).solids);
    const cvs = T.cv(512, 128); const tex = texOf(cvs); tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex }); S.disposables.push(mat); mat.color.setScalar(1.5);
    for (const s of [-1, 1]) { const m = new THREE.Mesh(planeGeo, mat); m.scale.set(1.76, 0.44, 1); m.position.z = s * 0.082; if (s < 0) m.rotation.y = Math.PI; g.add(m); }
    let alive = true; S.setBoard = (lines) => { if (!alive) return; SG.drawLed(cvs, lines); tex.needsUpdate = true; };
    S.setBoard([[`${line.letter}  ${cfg.nextName}`, '-- min'], ['Stand clear of the edge', '']]);
    new Prop(S, g, { half: V3(0.95, 0.28, 0.08), collider: false, hang: true, fixed: true, kind: 'board', onBreak: () => { alive = false; mat.color.setScalar(0.02); } });
  }
  { // clock with real hands
    const g = new THREE.Group(); const x = PW * 0.36, z = -1.6; g.position.set(x, hangY, z);
    const pb = new Builder(); pb.cyl(C.darkMetal, 0.3, 0.3, 0.12, 0, 0, 0, { rx: Math.PI / 2, seg: 24, solid: 'glass' }); const cy = S.ceilY(x); pb.cyl(C.darkMetal, 0.014, 0.014, cy - hangY - 0.3, 0, (cy - hangY) / 2 + 0.15, 0, { seg: 5 }); S.solids.push(...pb.finish(g).solids); const faces = [];
    const ft = texOf(SG.clockFace()); const hands = [];
    for (const s of [-1, 1]) {
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.27, 28), new THREE.MeshStandardMaterial({ map: ft, emissive: 0xffffff, emissiveMap: ft, emissiveIntensity: 0.55 })); face.position.z = s * 0.062; if (s < 0) face.rotation.y = Math.PI; g.add(face); faces.push(face);
      const hh = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.15, 0.004), C.black), mh = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.23, 0.004), C.black);
      hh.geometry.translate(0, 0.06, 0); mh.geometry.translate(0, 0.1, 0); hh.position.z = mh.position.z = s * 0.066; g.add(hh, mh); hands.push([hh, mh, s]);
    }
    let last = -1, stopped = false; S.updaters.push(() => { if (stopped) return; const d = new Date(), sec = d.getSeconds(); if (sec === last) return; last = sec; const m = d.getMinutes() + sec / 60, h = (d.getHours() % 12) + m / 60; for (const [hh, mh, s] of hands) { hh.rotation.z = -s * h / 12 * 6.283; mh.rotation.z = -s * m / 60 * 6.283; } });
    new Prop(S, g, { half: V3(0.3, 0.3, 0.07), collider: false, hang: true, fixed: true, kind: 'clock', onBreak: () => { stopped = true; for (const f of faces) f.material.emissiveIntensity = 0.03; } });
  }
  // corridor signs: lit EXIT box over each mouth, direction sign inside
  const exitTex = texOf(SG.signDir('EXIT', { icon: 'exit', w: 512, h: 160, arrow: 'u', seed: 3, dirt: 0.2 }));
  const wayTex = texOf(SG.signDir('Way out', { arrow: 'r', sub: 'Stairs to street', seed: 4 })), wayTexL = texOf(SG.signDir('Way out', { arrow: 'l', sub: 'Stairs to street', seed: 4 }));
  for (const c of S.corridors) {
    const n = V3(-c.d1[0], 0, -c.d1[1]); plate(exitTex, 1.15, 0.36, c.signPos, n, { glow: 1.4, off: 0.05 });
    const right = c.m.determinant() < 0; // which way the second leg turns as seen from the mouth
    plate(right ? wayTexL : wayTex, 1.6, 0.4, c.wallE(0, 2.05), n, {});
    if (rng.chance(0.8)) plate(posterTex(rng.pick([0, 5, 7, 4]), 2), 0.9, 1.35, c.wallA(3.3, 1.6), V3(c.d2[0], 0, c.d2[1]), { paper: true });
  }
  // platform-end warnings and tunnel signals
  const noEntry = texOf(SG.label('NO ENTRY', { sub: 'Do not enter the tunnel', w: 384, h: 192 }));
  const hv = texOf(SG.label('DANGER', { bg: '#e6c61c', fg: '#111', sub: 'High voltage · live rail', w: 384, h: 192 }));
  for (const e of [-1, 1]) {
    plate(noEntry, 0.8, 0.4, V3(1.1, 1.75, e * (HL - 0.02)), V3(0, 0, -e), {});
    B.box(C.yellow, 0.06, 1.1, 0.06, 0.5, 0.55, e * (HL - 0.7)); B.box(C.yellow, 0.06, 1.1, 0.06, 1.7, 0.55, e * (HL - 0.7)); B.box(C.yellow, 1.26, 0.05, 0.05, 1.1, 1.05, e * (HL - 0.7)); B.box(C.yellow, 1.26, 0.05, 0.05, 1.1, 0.55, e * (HL - 0.7));
    B.collider(0.4, e * (HL - 0.85), 1.8, e * (HL - 0.55));
    // signal head
    B.box(C.darkMetal, 0.22, 0.6, 0.18, PIT_X0 + 0.35, 2.0, e * (HL - 0.9)); B.box(C.darkMetal, 0.05, 2.9, 0.05, PIT_X0 + 0.35, 0.3, e * (HL - 0.9));
    const sig = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshBasicMaterial({ color: e > 0 ? 0xff2010 : 0x20ff50 })); sig.material.color.multiplyScalar(2.2); sig.position.set(PIT_X0 + 0.35, e > 0 ? 2.15 : 1.88, e * (HL - 0.9) - e * 0.1); group.add(sig); S.signals = S.signals || []; S.signals.push(sig);
  }
  for (const z of span(16, 8)) plate(hv, 0.5, 0.25, V3(0.1, -0.55, z), V3(-1, 0, 0), { breakable: false });
  // car-stop markers on the far wall / pier
  const stopTex = texOf(SG.label('6', { bg: '#111', fg: '#f2c230', w: 128, h: 128 })); plate(stopTex, 0.36, 0.36, wallPointPit(S, 23.6), V3(1, 0, 0), { breakable: false });
}
function wallPointPit(S, z) { return V3((S.two ? -3.38 : PIT_X0 + 0.26), -0.2, z); }

// ---------------------------------------------------------------- furniture
function furniture(S, K) {
  const { C, M, cfg, rng, PW, texOf, plate, B, D } = K;
  const mk = (x, y, z, ry = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; return g; };
  const free = []; // occupied back-wall z ranges
  const mouths = S.corridors.filter((c) => c.d1[0] === 1).map((c) => c.mz);
  const okZ = (z, w) => mouths.every((m) => Math.abs(z - m) > 2.1 + w / 2) && free.every(([a, b]) => z + w / 2 < a || z - w / 2 > b) && Math.abs(z) < HL - 1.5 - w / 2;
  const take = (z, w) => free.push([z - w / 2 - 0.25, z + w / 2 + 0.25]);
  const tryZ = (w, n = 30) => { for (let i = 0; i < n; i++) { const z = rng.f(-HL + 2, HL - 2); if (okZ(z, w)) { take(z, w); return z; } } return null; };
  const wallX = PW - (S.vault ? 0.25 : 0);
  S.aoSpots = []; S.glowSpots = [];
  // vending machines
  const brands = [['FIZZ!', 0xb5121b], ['BRISK', 0x0d5c9e], ['PEAR', 0x2f7a3a]];
  for (let i = 0; i < (cfg.id === 'brick' ? 2 : 3); i++) {
    const z = tryZ(1.2); if (z == null) continue; const [brand, col] = rng.pick(brands);
    const g = mk(wallX - 0.45, 0.95, z, -Math.PI / 2); const pb = new Builder();
    const body = flat(col, { roughness: 0.4, metalness: 0.3 }); S.disposables.push(body);
    pb.box(body, 1.0, 1.9, 0.8, 0, 0, 0, { solid: 'metal' }); pb.box(C.darkMetal, 1.02, 0.1, 0.82, 0, -0.9, 0); S.solids.push(...pb.finish(g).solids);
    const ft = texOf(SG.vendingFront(cfg.seed + i, { brand, color: col }));
    const front = plate(ft, 0.98, 1.88, V3(0, 0, 0.402), V3(0, 0, 1), { glow: 0.55, parent: g, off: 0, rough: 0.25 });
    const spot = { x: wallX - 1.0, y: 1.25, z, color: 0xbfd8ff, I: 5, dist: 5, on: true };
    const p = new Prop(S, g, { half: V3(0.4, 0.95, 0.5), mass: 3, kind: 'vending', onBreak: () => { const bt = texOf(SG.vendingFront(cfg.seed + i, { brand, color: col, broken: true })); front.material.map = bt; front.material.emissiveMap = bt; front.material.emissiveIntensity = 0.04; front.material.roughness = 0.6; front.material.needsUpdate = true; spot.on = false; } }); p.half.set(0.5, 0.95, 0.4);
    p.col.x0 = wallX - 0.9; p.col.x1 = wallX; p.col.z0 = z - 0.55; p.col.z1 = z + 0.55;
    S.glowSpots.push(spot);
  }
  // benches
  const benchStyle = { tiled: 'slat', vault: 'slat', brick: 'slat', brutal: 'block', modern: 'steel' }[cfg.id];
  const bench = (x, z, ry) => {
    const g = mk(x, 0.45, z, ry); const w = 1.9; let meshes = [];
    const build = (broken) => {
      const pb = new Builder();
      if (benchStyle === 'slat') {
        const seat = broken ? [0, 3] : [0, 1, 2, 3, 4], backs = broken ? [0] : [0, 1, 2, 3];
        for (const i of seat) pb.box(C.wood, w, 0.035, 0.075, 0, 0.0, -0.2 + i * 0.095);
        for (const i of backs) pb.box(C.wood, w, 0.075, 0.03, 0, 0.14 + i * 0.1, 0.27 + i * 0.02, { rx: -0.2 });
        if (broken) { pb.box(C.wood, w * 0.55, 0.035, 0.075, -0.4, -0.12, -0.02, { rz: 0.32, ry: 0.2 }); pb.box(C.wood, w * 0.4, 0.075, 0.03, 0.55, 0.3, 0.3, { rz: -0.5, rx: -0.2 }); pb.box(C.wood, w * 0.3, 0.035, 0.075, 0.6, -0.4, 0.1, { ry: 0.9, rz: 0.1 }); }
        for (const s of [-0.85, 0, 0.85]) { pb.box(M.colPaint, 0.05, 0.44, 0.05, s, -0.22, -0.2); pb.box(M.colPaint, 0.05, 0.95, 0.05, s, 0.03, 0.26); pb.box(M.colPaint, 0.05, 0.04, 0.5, s, -0.03, 0.02); pb.box(M.colPaint, 0.05, 0.04, 0.42, s, 0.2, 0.04); }
      } else if (benchStyle === 'steel') {
        pb.box(C.steel, w, 0.03, 0.46, 0, 0, 0); pb.box(C.steel, w, 0.4, 0.03, 0, 0.22, 0.24, { rx: -0.15 });
        pb.box(C.darkMetal, w - 0.2, 0.06, 0.08, 0, -0.06, 0); for (const s of [-0.75, 0.75]) { pb.box(C.darkMetal, 0.06, 0.4, 0.06, s, -0.25, 0); pb.box(C.darkMetal, 0.08, 0.03, 0.5, s, -0.44, 0); }
        for (const s of [-0.32, 0.32]) pb.box(C.darkMetal, 0.03, 0.16, 0.4, s, 0.09, 0);
      } else { pb.box(C.concrete, w, 0.45, 0.5, 0, -0.225, 0); pb.box(C.wood, w - 0.1, 0.04, 0.46, 0, 0.02, 0); }
      if (!broken) pb.solidBox(benchStyle === 'steel' ? 'metal' : benchStyle === 'block' ? 'stone' : 'wood', w, benchStyle === 'slat' ? 0.95 : 0.5, 0.55, 0, benchStyle === 'slat' ? 0.02 : -0.2, 0.02);
      const fin = pb.finish(g); S.solids.push(...fin.solids); for (const m of fin.meshes) { m.castShadow = true; m.receiveShadow = true; } meshes = fin.meshes;
    };
    build(false);
    const along = Math.abs(Math.sin(ry)) > 0.5;
    const p = new Prop(S, g, { half: along ? V3(0.3, 0.45, w / 2) : V3(w / 2, 0.45, 0.3), mass: benchStyle === 'block' ? 6 : 1.6, fixed: benchStyle === 'block', kind: benchStyle === 'slat' ? 'bench' : benchStyle === 'steel' ? 'benchSteel' : 'benchBlock', color: 0x7a5630,
      smash: () => { for (const m of meshes) { g.remove(m); m.geometry.dispose(); } build(true); } });
    p.half.set(w / 2, 0.45, 0.3); return p;
  };
  for (let i = 0; i < 7; i++) { const z = tryZ(2.1); if (z != null) bench(wallX - 0.42, z, -Math.PI / 2); }
  S.columns.forEach(([x, z, r], i) => { if (r >= 0.3 && i % 3 === 1) bench(x - r - 0.36, z, Math.PI / 2); });
  // bins
  const bin = (x, z) => {
    const g = mk(x, 0.42, z), pb = new Builder();
    pb.cyl(cfg.id === 'modern' ? C.steel : M.colPaint, 0.24, 0.2, 0.8, 0, 0, 0, { seg: 12, solid: 'metal' }); pb.cyl(C.darkMetal, 0.26, 0.26, 0.05, 0, 0.4, 0, { seg: 12 }); pb.cyl(C.black, 0.2, 0.2, 0.02, 0, 0.43, 0, { seg: 12 });
    if (rng.chance(0.5 + D * 0.4)) for (let k = 0; k < 4; k++) pb.box(C.white, rng.f(0.08, 0.16), rng.f(0.05, 0.12), rng.f(0.08, 0.14), rng.f(-0.1, 0.1), 0.46 + k * 0.03, rng.f(-0.1, 0.1), { ry: rng.f(3), rx: rng.f(1) });
    S.solids.push(...pb.finish(g).solids); new Prop(S, g, { half: V3(0.25, 0.42, 0.25), mass: 0.6, kind: 'bin' });
    S.aoSpots.push([x, z, 0.5]);
  };
  for (let i = 0; i < 7; i++) { const z = tryZ(0.6); if (z != null) bin(wallX - 0.35, z); }
  S.columns.forEach(([x, z, r], i) => { if (i % 4 === 2) bin(x + (r + 0.32), z + 0.1); });
  // luggage left behind
  const cols = [0x26364a, 0x5a2a2a, 0x2c2c2c, 0x4a4a32, 0x1f4a4a, 0x6a5a3a];
  const lugN = 5 + Math.round(D * 12);
  for (let i = 0; i < lugN; i++) {
    const x = rng.f(1.4, PW - 1), z = rng.f(-HL + 2, HL - 2); if (S.columns.some(([cx, cz, r]) => Math.hypot(cx - x, cz - z) < r + 0.6)) continue;
    const lc = rng.pick(cols); const m = flat(lc, { roughness: 0.75 }); S.disposables.push(m); const pb = new Builder(); let g, half;
    if (rng.chance(0.55)) { const tip = rng.chance(0.4); g = mk(x, tip ? 0.13 : 0.33, z, rng.f(6.28)); if (tip) g.rotation.x = Math.PI / 2; pb.box(m, 0.44, 0.62, 0.24, 0, 0, 0, { solid: 'soft' }); pb.box(C.darkMetal, 0.2, 0.05, 0.03, 0, 0.34, 0); pb.box(C.darkMetal, 0.46, 0.03, 0.26, 0, -0.2, 0); pb.box(C.darkMetal, 0.46, 0.03, 0.26, 0, 0.2, 0); half = V3(0.22, 0.31, 0.12); }
    else { g = mk(x, 0.2, z, rng.f(6.28)); pb.box(m, 0.34, 0.4, 0.22, 0, 0, 0, { solid: 'soft' }); pb.box(m, 0.26, 0.16, 0.06, 0, -0.05, 0.13); pb.box(C.black, 0.05, 0.3, 0.03, -0.1, 0.02, -0.12); pb.box(C.black, 0.05, 0.3, 0.03, 0.1, 0.02, -0.12); half = V3(0.17, 0.2, 0.12); }
    S.solids.push(...pb.finish(g).solids); new Prop(S, g, { half, collider: false, mass: 0.35, kind: 'luggage', color: lc });
  }
  // barricades, cones and a wet-floor sign once things have gone wrong
  const orange = flat(0xe0601a, { roughness: 0.6 }); S.disposables.push(orange);
  const nBar = Math.round(D * 5);
  for (let i = 0; i < nBar; i++) {
    const x = rng.f(2, PW - 2), z = rng.f(-HL + 4, HL - 4); if (S.columns.some(([cx, cz, r]) => Math.hypot(cx - x, cz - z) < r + 1.4)) continue;
    const ry = rng.f(-0.5, 0.5) + (rng.chance(0.5) ? Math.PI / 2 : 0); const g = mk(x, 0.5, z, ry), pb = new Builder();
    pb.box(C.white, 1.8, 0.16, 0.03, 0, 0.3, 0, { solid: 'wood' }); for (let k = -4; k < 4; k++) pb.box(orange, 0.12, 0.165, 0.034, k * 0.22 + 0.11, 0.3, 0, { rz: 0.6 });
    pb.box(C.white, 1.8, 0.12, 0.03, 0, 0.0, 0); for (const s of [-0.8, 0.8]) { pb.box(C.woodDark, 0.05, 1.0, 0.05, s, -0.02, 0.14, { rx: 0.28 }); pb.box(C.woodDark, 0.05, 1.0, 0.05, s, -0.02, -0.14, { rx: -0.28 }); }
    S.solids.push(...pb.finish(g).solids); const p = new Prop(S, g, { half: V3(0.9, 0.5, 0.2), mass: 0.8, collider: false, kind: 'barricade', color: 0xc8c6be }); p.blocks = true;
    const c = Math.abs(Math.cos(ry)), s2 = Math.abs(Math.sin(ry)); p.col = { x0: x - 0.9 * c - 0.15, x1: x + 0.9 * c + 0.15, z0: z - 0.9 * s2 - 0.15, z1: z + 0.9 * s2 + 0.15 }; S.B.colliders.push(p.col);
  }
  for (let i = 0; i < 2 + nBar; i++) {
    const x = rng.f(1, PW - 1), z = rng.f(-HL + 2, HL - 2); const g = mk(x, 0.24, z, rng.f(6.28)), pb = new Builder(); const fallen = rng.chance(0.3 + D * 0.3);
    pb.cyl(orange, 0.03, 0.13, 0.46, 0, 0.02, 0, { seg: 10, solid: 'soft' }); pb.cyl(C.white, 0.062, 0.085, 0.1, 0, 0.06, 0, { seg: 10 }); pb.box(orange, 0.32, 0.03, 0.32, 0, -0.225, 0);
    if (fallen) { g.rotation.z = Math.PI / 2; g.position.y = 0.15; }
    S.solids.push(...pb.finish(g).solids); new Prop(S, g, { half: V3(0.16, 0.24, 0.16), collider: false, mass: 0.2, kind: 'cone' });
  }
  // ticket machines just inside the exit passages
  S.corridors.forEach((c, i) => {
    if (i > 1 && rng.chance(0.5)) return;
    const tcol = rng.pick([0x1d3f72, 0x7a1f1f, 0x1f5a3a]); const body = flat(tcol, { roughness: 0.45, metalness: 0.3 }); S.disposables.push(body);
    const gp = V3(1.35, 0.875, -1.2).applyMatrix4(c.m); const g = mk(gp.x, gp.y, gp.z, Math.atan2(c.d2[0], c.d2[1])); const pb = new Builder();
    pb.box(body, 0.85, 1.75, 0.4, 0, 0, 0, { solid: 'metal' }); pb.box(C.darkMetal, 0.9, 0.08, 0.44, 0, -0.835, 0.02); S.solids.push(...pb.finish(g).solids);
    const tm = texOf(SG.ticketMachine(cfg.seed + i, tcol)); const scr = plate(tm, 0.8, 1.2, V3(0, 0.225, 0.202), V3(0, 0, 1), { glow: 0.8, off: 0, rough: 0.3, parent: g });
    const spot = { x: gp.x + c.d2[0] * 0.7, y: 1.3, z: gp.z + c.d2[1] * 0.7, color: 0x9fc4ff, I: 3, dist: 4, on: true }; S.glowSpots.push(spot);
    new Prop(S, g, { half: V3(0.43, 0.875, 0.2), collider: false, fixed: true, mass: 4, kind: 'ticket', onBreak: () => { const bt = texOf(SG.ticketMachine(cfg.seed + i, tcol, true)); scr.material.map = bt; scr.material.emissiveMap = bt; scr.material.emissiveIntensity = 0.05; scr.material.needsUpdate = true; spot.on = false; } });
    const a = V3(0.9, 0, -1.4).applyMatrix4(c.m), b2 = V3(1.8, 0, -1.4 + 0.42).applyMatrix4(c.m); B.collider(a.x, a.z, b2.x, b2.z);
  });
  if (S.two) { // the far platform: benches and bins nobody can reach
    for (const z of span(12, 8)) { B.box(C.steel, 0.46, 0.04, 1.8, -10.3, 0.45, z); B.box(C.steel, 0.04, 0.4, 1.8, -10.52, 0.68, z); for (const dz of [-0.75, 0.75]) B.box(C.darkMetal, 0.4, 0.44, 0.05, -10.3, 0.22, z + dz); B.cyl(C.darkMetal, 0.22, 0.2, 0.8, -10.35, 0.4, z + 2.2, { seg: 10 }); }
  }
  // wall items: fire-hose cabinet, extinguisher, help point, pay phone, staff door
  const hose = texOf(SG.label('FIRE HOSE', { w: 256, h: 320, bg: '#a01414' }));
  const z1 = tryZ(0.9); if (z1 != null && !S.vault) { B.box(C.red, 0.22, 0.85, 0.65, PW - 0.11, 1.35, z1, { solid: 'metal' }); plate(hose, 0.55, 0.7, V3(PW - 0.225, 1.35, z1), V3(-1, 0, 0), { breakable: false, off: 0.004 }); B.cyl(C.red, 0.07, 0.07, 0.5, PW - 0.12, 0.6, z1 + 0.55, { seg: 10 }); B.cyl(C.black, 0.02, 0.03, 0.1, PW - 0.12, 0.9, z1 + 0.55, { seg: 6 }); S.breakables.push({ x: PW - 0.12, y: 0.62, z: z1 + 0.55, r: 0.3, ext: true, hit() { if (S.game) S.game.burstExtinguisher(this); } }); }
  const helpT = texOf(SG.label('HELP POINT', { bg: '#0b4f9e', sub: 'Emergency · Information', w: 256, h: 128 }));
  const z2 = tryZ(0.7); if (z2 != null) { const yb = S.vault ? 0.9 : 1.3; B.box(C.steel, 0.14, 0.7, 0.4, wallX - 0.07, yb, z2); plate(helpT, 0.36, 0.18, V3(wallX - 0.145, yb + 0.2, z2), V3(-1, 0, 0), { breakable: false, glow: 0.6, off: 0.004 }); B.cyl(C.red, 0.045, 0.045, 0.03, wallX - 0.15, yb - 0.08, z2 - 0.08, { rz: Math.PI / 2, seg: 10 }); const l = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x3aa0ff).multiplyScalar(2.5) })); l.position.set(wallX - 0.1, yb + 0.42, z2); S.group.add(l); }
  const z3 = tryZ(1.2); if (z3 != null && !S.vault) { // staff door
    B.box(C.galv, 0.06, 2.1, 0.95, PW - 0.02, 1.05, z3, { cast: false }); B.box(C.darkMetal, 0.08, 2.2, 0.06, PW - 0.02, 1.1, z3 - 0.5, { cast: false }); B.box(C.darkMetal, 0.08, 2.2, 0.06, PW - 0.02, 1.1, z3 + 0.5, { cast: false }); B.box(C.darkMetal, 0.08, 0.06, 1.06, PW - 0.02, 2.18, z3, { cast: false }); B.box(C.steel, 0.05, 0.03, 0.12, PW - 0.07, 1.02, z3 + 0.36, { cast: false });
    plate(texOf(SG.label('STAFF ONLY', { bg: '#1b1d20', w: 256, h: 80 })), 0.5, 0.16, V3(PW - 0.055, 1.7, z3), V3(-1, 0, 0), { breakable: false, off: 0.003 });
  }
}

// ---------------------------------------------------------------- services: pipes, conduit, cameras, speakers
function services(S, K) {
  const { C, M, cfg, rng, PW, B, D } = K;
  if (cfg.ceilType === 'flat' || cfg.ceilType === 'jack') {
    const H = cfg.H, yb = H - (cfg.sub === 'coffer' ? 1.15 : cfg.sub === 'beams' ? 0.6 : cfg.ceilType === 'jack' ? 0.5 : 0.5);
    // cable tray with cables above the platform edge
    const tx = cfg.ceilType === 'jack' ? 0.45 : 1.25;
    B.box(C.galv, 0.34, 0.02, 2 * HL, tx, yb, 0, { cast: false }); B.box(C.galv, 0.02, 0.07, 2 * HL, tx - 0.17, yb + 0.035, 0, { cast: false }); B.box(C.galv, 0.02, 0.07, 2 * HL, tx + 0.17, yb + 0.035, 0, { cast: false });
    for (let k = 0; k < 5; k++) B.cyl(k === 2 ? C.red : C.cable, 0.018, 0.018, 2 * HL, tx - 0.12 + k * 0.06, yb + 0.03, 0, { rx: Math.PI / 2, seg: 5, cast: false });
    for (let z = -HL + 2; z < HL; z += 4) { B.box(C.galv, 0.03, H - yb, 0.03, tx - 0.19, (H + yb) / 2, z, { cast: false }); B.box(C.galv, 0.03, H - yb, 0.03, tx + 0.19, (H + yb) / 2, z, { cast: false }); }
    // pipes along the back wall, high up
    const py = Math.min(H - 0.35, 3.5);
    B.cyl(C.rustMetal, 0.07, 0.07, 2 * HL, PW - 0.16, py, 0, { rx: Math.PI / 2, seg: 8, cast: false }); B.cyl(C.galv, 0.04, 0.04, 2 * HL, PW - 0.12, py - 0.16, 0, { rx: Math.PI / 2, seg: 6, cast: false });
    for (let z = -HL + 1; z < HL; z += 3.2) { B.box(C.darkMetal, 0.2, 0.03, 0.04, PW - 0.1, py - 0.08, z, { cast: false }); if (rng.chance(0.2)) B.cyl(C.rustMetal, 0.085, 0.085, 0.07, PW - 0.16, py, z + 1.2, { rx: Math.PI / 2, seg: 8, cast: false }); }
    for (let i = 0; i < 3; i++) { const z = rng.f(-HL + 4, HL - 4); B.cyl(C.red, 0.06, 0.06, 0.02, PW - 0.16, py - 0.0, z, { rz: Math.PI / 2, seg: 10, cast: false }); B.cyl(C.darkMetal, 0.012, 0.012, 0.14, PW - 0.23, py, z, { rz: Math.PI / 2, seg: 5, cast: false }); }
  } else {
    // vault: cable runs along the far springing line, conduit along the crown
    const { cx, y0, R } = S.vault;
    for (let k = 0; k < 4; k++) B.cyl(C.cable, 0.02, 0.02, 2 * HL, PIT_X0 + 0.06, 0.6 + k * 0.1, 0, { rx: Math.PI / 2, seg: 5, cast: false });
    for (let z = -HL + 1.5; z < HL; z += 3) B.box(C.galv, 0.05, 0.5, 0.04, PIT_X0 + 0.03, 0.75, z, { cast: false });
    B.cyl(C.galv, 0.03, 0.03, 2 * HL, cx + 0.6, y0 + R - 0.07, 0, { rx: Math.PI / 2, seg: 6, cast: false });
  }
  // speakers and cameras under the ceiling
  for (const z of span(8, 8)) {
    const x = PW * 0.5 + 1.3, y = Math.min(S.ceilY(x) - (cfg.sub === 'coffer' ? 1.0 : cfg.sub === 'beams' ? 0.5 : 0.35), 5.2);
    B.box(C.darkMetal, 0.16, 0.22, 0.16, x, y - 0.11, z + 2, { cast: false }); B.cyl(C.black, 0.06, 0.06, 0.02, x, y - 0.225, z + 2, { seg: 10, cast: false });
    B.cyl(C.darkMetal, 0.012, 0.012, S.ceilY(x) - y, x, (S.ceilY(x) + y) / 2, z + 2, { seg: 4, cast: false });
  }
  for (const z of [-HL + 4, -10, 10, HL - 4]) {
    const x = PW - 1.2, y = Math.min(S.ceilY(x) - 0.4, 3.6);
    B.box(C.white, 0.1, 0.1, 0.26, x, y, z, { ry: 0.5, rx: 0.3 }); B.cyl(C.black, 0.035, 0.035, 0.03, x + 0.06, y - 0.04, z + 0.12, { rx: Math.PI / 2 - 0.3, rz: -0.5, seg: 8, cast: false }); B.cyl(C.white, 0.012, 0.012, S.ceilY(x) - y, x, (S.ceilY(x) + y) / 2, z - 0.05, { seg: 4, cast: false });
  }
  // conduit drops with junction boxes on the back wall
  if (!S.vault) for (let i = 0; i < 7; i++) {
    const z = rng.f(-HL + 2, HL - 2); if (S.corridors.some((c) => c.d1[0] === 1 && Math.abs(z - c.mz) < 2.2)) continue;
    const yTop = Math.min(cfg.H - 0.4, 3.3), yb = rng.f(1.7, 2.4);
    B.cyl(C.galv, 0.014, 0.014, yTop - yb, PW - 0.03, (yTop + yb) / 2, z, { seg: 5, cast: false }); B.box(C.galv, 0.07, 0.14, 0.11, PW - 0.04, yb, z, { cast: false });
  }
  // drain grates along the platform
  for (const z of span(12, 8)) { B.box(C.darkMetal, 0.3, 0.012, 0.5, PW - 1.1, 0.004, z + 3, { cast: false }); for (let k = -2; k <= 2; k++) B.box(C.black, 0.26, 0.014, 0.03, PW - 1.1, 0.005, z + 3 + k * 0.09, { cast: false }); }
}

// ---------------------------------------------------------------- dirt and decals
export function makeDecalMats(S, K) {
  const { lib } = K; const P = true;
  const mk = (tex, o = {}) => { const m = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, roughness: 0.9, ...o }); m.userData.ts = [1, 1]; return m; };
  return lib.get('decalmats', () => {
    const atlas = lib.tex(SG.decalAtlas(), { repeat: false }), litter = lib.tex(SG.litterAtlas(), { repeat: false });
    const ao = lib.tex(SG.gradTex(8, 64, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.62)']]), { repeat: false });
    const blob = lib.tex(SG.glowTex(64), { repeat: false });
    const pud = lib.tex(SG.puddleMask(256, 4), { repeat: false, srgb: false });
    const stainC = T.cv(256); { const c = stainC.getContext('2d'); for (let i = 0; i < 40; i++) { const x = 128 + (Math.sin(i * 12.9898) * 43758.5453 % 1) * 70, y = 128 + (Math.sin(i * 78.233) * 43758.5453 % 1) * 70, r = 20 + ((i * 37) % 50); const gr = c.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(22,18,14,0.22)'); gr.addColorStop(1, 'rgba(22,18,14,0)'); c.fillStyle = gr; c.fillRect(0, 0, 256, 256); } }
    return {
      atlas: mk(atlas), atlasTex: atlas, litter: mk(litter, { roughness: 0.8 }), ao: mk(ao, { color: 0x000000 }), blob: mk(blob, { color: 0x000000, opacity: 0.6 }), stain: mk(lib.tex(stainC, { repeat: false })),
      damp: (() => { const m = new THREE.MeshStandardMaterial({ color: 0x1c1b19, roughness: 0.16, metalness: 0, transparent: true, opacity: 0.55, alphaMap: lib.tex(SG.puddleMask(256, 9), { repeat: false, srgb: false }), depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, envMapIntensity: 1.2 }); m.userData.ts = [1, 1]; return m; })(),
      puddle: new THREE.MeshStandardMaterial({ color: 0x0a0c0e, roughness: 0.04, metalness: 0.0, transparent: true, alphaMap: pud, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, envMapIntensity: 1.6 }),
    };
  }, P);
}
const _m4 = new THREE.Matrix4(), _zq = new THREE.Quaternion(), _nn = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _zz = new THREE.Vector3(0, 0, 1);
// add a decal quad to the builder: p = centre, n = normal, w/h in metres, rot about the normal
export function decalQuad(B, mat, p, n, w, h, rot = 0, uvRect = null) {
  _zq.setFromUnitVectors(_zz, _nn.copy(n).normalize()); if (rot) _zq.multiply(_q.setFromAxisAngle(_zz, rot));
  _m4.compose(_ax.copy(p).addScaledVector(_nn, 0.004), _zq, _one);
  const geo = new THREE.PlaneGeometry(w, h);
  B.add(geo, mat, { m: _m4.clone(), uv: 'keep', cast: false, uvRect });
}
const cell = (i, j) => [i / 4, 1 - (j + 1) / 4, (i + 1) / 4, 1 - j / 4];

function dirt(S, K) {
  const { C, cfg, rng, PW, B, texOf, plate, D } = K, DM = S.decals, up = V3(0, 1, 0);
  if (!DM.puddle.userData.ts) DM.puddle.userData.ts = [1, 1];
  // contact shadows: wall bases and under things
  const back = S.vault ? PW - 0.02 : PW;
  B.add(new THREE.PlaneGeometry(2 * HL, 0.9).rotateX(-Math.PI / 2).rotateY(Math.PI / 2), DM.ao, { x: back - 0.45, y: 0.005, z: 0, uv: 'keep', cast: false });
  if (!S.vault) B.add(new THREE.PlaneGeometry(2 * HL, 0.7).rotateY(-Math.PI / 2), DM.ao, { x: back - 0.006, y: 0.35, z: 0, uv: 'keep', cast: false });
  B.add(new THREE.PlaneGeometry(2 * HL, 0.7).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2), DM.ao, { x: 1.15, y: 0.0045, z: 0, uv: 'keep', cast: false });
  for (const [x, z, r] of S.columns) decalQuad(B, DM.blob, V3(x, 0, z), up, r * 5 + 0.7, r * 5 + 0.7);
  for (const [x, z, r] of S.aoSpots) decalQuad(B, DM.blob, V3(x, 0, z), up, r * 2.4, r * 2.4);
  for (const p of S.props) if (!p.hang && p.col) decalQuad(B, DM.blob, V3(p.group.position.x, 0, p.group.position.z), up, p.half.x * 3 + 0.5, p.half.z * 3 + 0.9);
  // water and rust streaks running down the walls
  if (!S.vault) for (let i = 0; i < 14 + D * 22; i++) {
    const far = !S.two && rng.chance(0.35), z = rng.f(-HL + 1, HL - 1), w = rng.f(0.25, 0.9), h = rng.f(0.9, 2.4), top = rng.f(2.2, Math.min(3.4, S.top - 0.5));
    if (!far && S.corridors.some((c) => c.d1[0] === 1 && Math.abs(z - c.mz) < 1.6 + w / 2)) continue;
    B.add(new THREE.PlaneGeometry(w, h).rotateZ(Math.PI).rotateY(far ? Math.PI / 2 : -Math.PI / 2), DM.ao, { x: far ? PIT_X0 + 0.008 : PW - 0.008, y: top - h / 2, z, uv: 'keep', cast: false });
  }
  // stains and puddles
  const nSt = 22 + Math.round(D * 36);
  for (let i = 0; i < nSt; i++) decalQuad(B, DM.stain, V3(rng.f(0.9, PW - 0.3), 0, rng.f(-HL + 1, HL - 1)), up, rng.f(1.2, 3.6), rng.f(1.2, 3.6), rng.f(6.28));
  S.puddles = [];
  const nP = 5 + Math.round(D * 8);
  for (let i = 0; i < nP; i++) { const x = rng.f(1.2, PW - 0.8), z = rng.f(-HL + 2, HL - 2), s = rng.f(0.9, 2.6); S.puddles.push([x, z, s]); const g = new THREE.PlaneGeometry(s, s * rng.f(0.6, 1)).rotateX(-Math.PI / 2).rotateY(rng.f(6.28)); B.add(g, DM.puddle, { x, y: 0.006, z, uv: 'keep', cast: false }); }
  // damp patches: darker and shinier than the dry floor, biggest along the wall and under the leaks
  for (let i = 0; i < 8 + Math.round(D * 12); i++) { const s = rng.f(1.6, 4.6), x = rng.chance(0.5) ? PW - rng.f(0.4, 2.2) : rng.f(1.2, PW - 1), z = rng.f(-HL + 2, HL - 2); const g = new THREE.PlaneGeometry(s, s * rng.f(0.5, 1)).rotateX(-Math.PI / 2).rotateY(rng.f(6.28)); B.add(g, DM.damp, { x, y: 0.0035, z, uv: 'keep', cast: false }); }
  // black gum spots and scuffs, thickest where people wait
  for (let i = 0; i < 150; i++) { const s = rng.f(0.03, 0.075); decalQuad(B, DM.blob, V3(rng.f(1.0, PW - 0.4), 0, rng.f(-HL + 1, HL - 1)), up, s, s * rng.f(0.7, 1)); }
  for (let i = 0; i < 46; i++) decalQuad(B, DM.ao, V3(rng.f(1.2, PW - 0.6), 0, rng.f(-HL + 1, HL - 1)), up, rng.f(0.03, 0.06), rng.f(0.4, 1.3), rng.f(6.28));
  // painted floor: a keep-clear box at each exit and a way-out stripe in the line colour
  {
    const hk = T.cv(512, 256), c = hk.getContext('2d'); c.strokeStyle = '#e2c21a'; c.lineWidth = 14; c.strokeRect(10, 10, 492, 236); c.lineWidth = 12; c.save(); c.beginPath(); c.rect(18, 18, 476, 220); c.clip(); for (let x = -260; x < 520; x += 64) { c.beginPath(); c.moveTo(x, 256); c.lineTo(x + 256, 0); c.stroke(); } c.restore();
    c.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(0,0,0,${rng.f(0.2, 0.9)})`; c.fillRect(rng.f(512), rng.f(256), rng.f(2, 22), rng.f(1, 5)); }
    const hm = new THREE.MeshStandardMaterial({ map: texOf(hk), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, roughness: 0.75 }); hm.userData.ts = [1, 1]; S.disposables.push(hm);
    for (const c2 of S.corridors) if (c2.d1[0] === 1) B.add(new THREE.PlaneGeometry(3.0, 1.5).rotateX(-Math.PI / 2).rotateY(Math.PI / 2), hm, { x: PW - 0.95, y: 0.0045, z: c2.mz, uv: 'keep', cast: false });
    const lm = flat(cfg.line.color, { roughness: 0.6 }); S.disposables.push(lm);
    const xs = PW - 2.1; let z0 = -HL + 3;
    for (const c2 of S.corridors.filter((q) => q.d1[0] === 1).sort((a, b) => a.mz - b.mz).concat([{ mz: HL - 3 + 1.9 }])) { const z1 = c2.mz - 1.9; if (z1 > z0) for (let z = z0; z < z1 - 0.2; z += 1.2) if (!rng.chance(0.08 + D * 0.25)) B.box(lm, 0.1, 0.004, Math.min(1.12, z1 - z), xs, 0.003, z + Math.min(1.12, z1 - z) / 2, { cast: false }); z0 = c2.mz + 1.9; }
    const way = texOf(SG.stencil('WAY OUT', { w: 512, h: 96, color: '#e9e6da' })); const wm = new THREE.MeshStandardMaterial({ map: way, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, roughness: 0.8 }); wm.userData.ts = [1, 1]; S.disposables.push(wm);
    for (const c2 of S.corridors) if (c2.d1[0] === 1) for (const sgn of [-1, 1]) B.add(new THREE.PlaneGeometry(1.3, 0.24).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2), wm, { x: xs - 0.3, y: 0.004, z: c2.mz + sgn * 4.2, uv: 'keep', cast: false });
  }
  // paper litter
  const nL = 24 + Math.round(D * 56);
  for (let i = 0; i < nL; i++) { const inPit = rng.chance(0.3); const x = inPit ? rng.f(PIT_X0 + 0.4, -0.3) : rng.f(0.9, PW - 0.2); decalQuad(B, DM.litter, V3(x, inPit ? PIT_Y + 0.1 : 0.002, rng.f(-HL + 1, HL - 1)), up, 0.34, 0.34, rng.f(6.28), [rng.int(0, 1) / 2, rng.int(0, 1) / 2, 0, 0].map((v, k, a) => k < 2 ? v : a[k - 2] + 0.5)); }
  // cups and cans
  const canMat = [C.red, C.white, C.steel];
  for (let i = 0; i < 12 + D * 20; i++) { const inPit = rng.chance(0.35); const x = inPit ? rng.f(PIT_X0 + 0.4, -0.3) : rng.f(0.9, PW - 0.2), z = rng.f(-HL + 1, HL - 1); B.cyl(rng.pick(canMat), 0.033, 0.033, 0.12, x, (inPit ? PIT_Y + 0.12 : 0) + 0.034, z, { rz: Math.PI / 2, ry: rng.f(6.28), seg: 8, cast: false }); }
  // blood: more of it the deeper into the outbreak
  const nB = Math.round(D * 26);
  for (let i = 0; i < nB; i++) {
    const s = rng.f(0.6, 2.0), x = rng.f(0.9, PW - 0.3), z = rng.f(-HL + 1, HL - 1);
    if (rng.chance(0.3)) { const w = rng.chance(0.5); decalQuad(B, DM.atlas, V3(PW - 0.001, rng.f(0.5, 1.8), z), V3(-1, 0, 0), s, s, rng.f(6.28), cell(rng.int(0, 3), 2)); }
    else { decalQuad(B, DM.atlas, V3(x, 0.001, z), up, s, s, rng.f(6.28), cell(rng.int(0, 3), rng.chance(0.5) ? 2 : 3)); if (rng.chance(0.4)) for (let k = 1; k < 6; k++) decalQuad(B, DM.atlas, V3(x + k * 0.35 * Math.cos(i), 0.001, z + k * 0.35 * Math.sin(i)), up, s * 0.5, s * 0.4, rng.f(6.28), cell(rng.int(0, 3), 3)); }
  }
  // old bullet holes
  for (let i = 0; i < D * 30; i++) decalQuad(B, DM.atlas, V3(PW - 0.001, rng.f(0.4, 2.6), rng.f(-HL + 1, HL - 1)), V3(-1, 0, 0), 0.16, 0.16, rng.f(6.28), cell(rng.int(0, 3), 0));
  // floor stencils at the door positions
  const mind = texOf(SG.stencil('MIND THE GAP', { w: 512, h: 80 })); const mm = new THREE.MeshStandardMaterial({ map: mind, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, roughness: 0.8 }); mm.userData.ts = [1, 1]; S.disposables.push(mm);
  for (const z of [-19.8, -11.4, -4.2, 4.2, 11.4, 19.8]) { const g = new THREE.PlaneGeometry(1.5, 0.22).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2); B.add(g, mm, { x: 1.05, y: 0.004, z, uv: 'keep', cast: false }); B.box(C.yellow, 0.3, 0.004, 0.05, 0.9, 0.003, z - 0.85, { cast: false }); B.box(C.yellow, 0.3, 0.004, 0.05, 0.9, 0.003, z + 0.85, { cast: false }); }
  // graffiti on the walls
  const tags = ['RUN', 'NO WAY OUT', 'THEY BITE', 'DEAD END', 'STAY ON THE TRAIN', 'GOD HELP US', 'DONT STOP HERE', 'K-9 WAS HERE', 'LAST TRAIN', 'NOT SAFE'];
  const nG = Math.round(D * 7 + (cfg.id === 'brick' ? 2 : 0));
  for (let i = 0; i < nG; i++) {
    const far = !S.two && rng.chance(0.4); const z = rng.f(-HL + 3, HL - 3); if (!far && S.corridors.some((c) => c.d1[0] === 1 && Math.abs(z - c.mz) < 3)) continue;
    const t = texOf(SG.graffiti(rng.pick(tags), cfg.seed + i)); const w = rng.f(1.6, 3.0);
    const y = S.vault ? 0.8 : rng.f(0.9, 1.7); const p = far ? V3(PIT_X0, y + 0.3, z) : V3(PW, y, z), n = far ? V3(1, 0, 0) : V3(-1, 0, 0);
    const m = plate(t, w, w / 3, p, n, { off: 0.016, rough: 0.9, roll: rng.f(-0.1, 0.1), shoot: false }); m.material.transparent = true; m.material.depthWrite = false;
  }
}
