// Game adapter: builds an Aqua Line station with the kit and hands the game the station object it expects
// (zones, colliders, solids, props, breakables, plates, heightAt, regionAt, update, dispose, ...), plus what
// is new: zombie routes down the escalator core, up from the tracks through openings in the glass and out of
// the end-wall staff doors; breakable platform-door glass and strip lights; decay laid out from data.
//
// Coordinates: the game's station frame (x across with the near track at TX, platform floor y = 0, z along).
// The kit is built in its own frame (centred on the island) under kitRoot, shifted by OX in x; everything the
// game touches (solids, props, breakables, zones) is in the game frame under S.group.
import * as THREE from 'three';
import { buildPlatform } from './platform.js';
import { U, DEFINES, patchMaterial, LAYER_NOMIRROR } from './shading.js';
import { TRACK } from './trackway.js';
import { Prop, makeDecalMats, decalQuad } from '../props.js';
import { Builder } from '../builder.js';
import { RNG, clamp } from '../util.js';
import { TX, PIT_Y } from '../consts.js';
import * as SG from './signs.js';
import { LINE3, PALETTE } from './theme.js';
import { layBlood, dropBelongings, addHaze, addWater } from './decay.js';
import { hitAtlas } from './blood.js';

const nextFrame = () => new Promise((r) => requestAnimationFrame(r));
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
export const KIT_LIGHTS = { U, defines: DEFINES }; // for patching materials that belong to no station

// patch every lit material under root with the strip lighting (once per material); a material's own
// userData.aquaOpts adds to the options (the zombies' skin asks for a little wrap this way)
export function aquaPatch(root, opts = {}) {
  root.traverse((o) => {
    if (!o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh) return;
    const ms = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of ms) if (m && (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) && !m.userData.aqua && !m.onBeforeCompile.__aquaSkip) { patchMaterial(m, KIT_LIGHTS, { strips: 1, spec: 1, env: true, ...opts, ...(m.userData.aquaOpts || {}) }); m.needsUpdate = true; }
  });
}

export async function buildAquaStation(ctx, cfg, { spread = true } = {}) {
  const tick = spread ? nextFrame : async () => {};
  const { renderer, lib } = ctx;
  const theme = cfg.theme, half = theme.platform.width / 2, length = theme.platform.length, hl = length / 2;
  const OX = TX + TRACK.centre + half, XN = OX - half, PW = OX + half; // kit -> game shift; near and far door lines
  const rng = new RNG(cfg.seed * 7 + cfg.index * 131), D = theme.decay || {};
  const group = new THREE.Group(); group.name = 'station:' + cfg.name;
  const kitRoot = new THREE.Group(); kitRoot.name = 'kit'; kitRoot.position.x = OX; group.add(kitRoot);
  // doorways wherever the train's doors stop (train-local z when docked), with a little play; same rhythm far side
  const stops = (ctx.doorStops || []).map((d) => ({ z: d.z, w: d.w + 0.1 }));
  const st = await buildPlatform(renderer, kitRoot, theme, { length, doorways: { [-1]: stops, [1]: stops }, ext: { [-1]: 0, [1]: 14 }, portals: true, staffDoors: true, ownLights: false, tick });
  const L = st.lights, M = st.M;
  await tick();
  const S = {
    cfg, group, PW, xFar: XN + 0.12, two: false, HL: hl, OX, XN, rng, lib, ctx,
    surfaces: [], solids: [], zones: [], corridors: [], spawns: [], breakables: [], fixtures: [], lightDefs: [], props: [], updaters: [], disposables: [], plates: [], puddles: [], glowSpots: [],
    game: null, B: new Builder(), aqua: { st, lights: L, kitRoot },
    propX0: XN + 0.4, menuX: OX + 3.2, start: { x: OX - 3.3, z: 10, yaw: -0.28 }, // near the train side, looking down the platform towards the escalators
  };
  S.decals = makeDecalMats(S, { lib });
  { // the game's hit and corpse-pool blood comes from the same blood as the decay (wet where fresh: it takes the floor mirror)
    const H = hitAtlas(); const m = new THREE.MeshStandardMaterial({ map: H.map, roughnessMap: H.rough, normalMap: H.normal, roughness: 1, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); m.userData.ts = [1, 1];
    patchMaterial(m, KIT_LIGHTS, { strips: 1, spec: 1, mirror: 'floor', nmap: true, extraKey: 'hitdecal' }); S.decals = { ...S.decals, atlas: m, atlasTex: H.map }; S.disposables.push(m);
  }
  const SB = S.B, SBp = new Builder(); // collision solids in the game frame (and colliders for bodies); SBp: painted metal (the ceiling)
  const sboxIn = (B, type, x0, y0, z0, x1, y1, z1) => B.solidBox(type, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const sbox = (type, ...a) => sboxIn(SB, type, ...a);
  const solidMat = new THREE.MeshBasicMaterial({ visible: false });
  // drawn meshes as their own bullet solids (benches, stands, barriers, signs, belongings, the stair core): a round stops where
  // something is drawn, and nowhere else; they move with the thing when it is knocked over
  const finishFor = (m) => m.userData.finish || (m.metalness >= 0.7 ? 'brushed' : m.polygonOffset ? 'sign' : 'paint');
  S.meshSolids = (root, surf, { below = Infinity, skip = null, parent = root } = {}) => {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || !o.visible || (skip && skip(o))) return; const m = o.material;
      if (!m || Array.isArray(m) || m.transparent || m.visible === false || m.depthTest === false) return;
      if (below < Infinity) { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); if (o.geometry.boundingBox.min.y > below) return; }
      const f = o.userData.finish = o.userData.finish || finishFor(m);
      o.userData.surf = o.userData.surf || (f === 'brushed' || f === 'paint' || f === 'sign' ? 'metal' : f === 'stone' || f === 'ceramic' ? 'stone' : surf); o.userData.solidParent = parent; S.solids.push(o);
    });
  };
  // ---------------- solids: floor, pits, walls, ceiling, fascia, PSD frames, columns, core, end walls
  sbox('stone', XN, -0.3, -hl, PW, 0, hl);
  for (const s of [-1, 1]) {
    const xe = s < 0 ? XN : PW, xw = xe + s * TRACK.wall, zr = s < 0 ? [-hl, hl] : [-hl - 14, hl + 14];
    sbox('stone', Math.min(xe, xw), PIT_Y - 0.3, zr[0], Math.max(xe, xw), PIT_Y, zr[1]);
    sbox('stone', xw, PIT_Y, zr[0], xw + s * 0.3, TRACK.roof, zr[1]);
    sbox('stone', Math.min(xe, xw), TRACK.roof, zr[0], Math.max(xe, xw), TRACK.roof + 0.3, zr[1]);
    sbox('stone', xe - s * 0.12, PIT_Y, -hl, xe + s * 0.18, 0, hl); // platform edge face
    // head rail, fascia panels and the rail along their top, each where its platform face is drawn (they lay 8 cm off it,
    // in front of the far side's and behind the near side's, so holes hung in the air or were hidden)
    const D = theme.psd; sbox('metal', xe - s * 0.05, D.unitH, -hl, xe + s * 0.11, D.headH, hl); sbox('metal', xe - s * 0.01, D.headH, -hl, xe + s * 0.04, D.fasciaTop, hl); sbox('metal', xe - s * 0.05, D.fasciaTop, -hl, xe + s * 0.01, D.fasciaTop + 0.055, hl);
    sbox('metal', Math.min(xe, xe - s * 0.64), theme.psd.fasciaTop + 0.04, -hl, Math.max(xe, xe - s * 0.64), theme.platform.ceiling + 0.1, hl); // the bulkhead's soffit and face up to the ceiling
    sbox('metal', xe - s * 0.013, D.unitH - 0.03, -hl, xe + s * 0.037, D.unitH, hl); // the dark strip along the top of the panels
  }
  { // the slat ceiling, open over the stair core
    const y0 = theme.platform.ceiling, y1 = y0 + 0.14, op = st.core && st.core.opening;
    if (op) { sboxIn(SBp, 'metal', XN + 0.6, y0, -hl, PW - 0.6, y1, op.z0); sboxIn(SBp, 'metal', XN + 0.6, y0, op.z1, PW - 0.6, y1, hl); sboxIn(SBp, 'metal', XN + 0.6, y0, op.z0, OX - op.x, y1, op.z1); sboxIn(SBp, 'metal', OX + op.x, y0, op.z0, PW - 0.6, y1, op.z1); }
    else sboxIn(SBp, 'metal', XN + 0.6, y0, -hl, PW - 0.6, y1, hl);
  }
  sbox('stone', XN - TRACK.wall, -1.5, hl, PW + TRACK.wall, theme.platform.ceiling + 1.5, hl + 0.3);
  sbox('stone', XN - TRACK.wall, -1.5, -hl - 0.3, PW + TRACK.wall, theme.platform.ceiling + 1.5, -hl);
  for (const s of [-1, 1]) for (const u of (st.psd.doors.panels || []).filter(() => false)) void u; // (panes are their own solids, below)
  // uprights between panes and at the doorways (thin steel)
  for (const s of [-1, 1]) {
    const xe = s < 0 ? XN : PW, dws = st.doors.doorways[s];
    const zs = new Set(); for (const p of st.doors.panels) if (p.side === s) { zs.add(+(p.za - 0.045).toFixed(3)); zs.add(+(p.zb + 0.045).toFixed(3)); }
    for (const z of zs) sbox('metal', xe - s * 0.03, 0, z - 0.045, xe + 0.09 * s, theme.psd.unitH, z + 0.045);
    for (const d of dws) sbox('metal', xe - s * 0.02, theme.psd.leafH, d.z - d.w / 2, xe + 0.08 * s, theme.psd.unitH, d.z + d.w / 2);
  }
  const C = theme.column, round = C.shape === 'round', chx = C.size[0] / 2, chz = round ? C.size[0] / 2 : C.size[1] / 2;
  for (const it of st.columns.items) {
    if (round) { const m = new THREE.Mesh(new THREE.CylinderGeometry(chx + 0.006, chx + 0.006, theme.platform.ceiling, 24), solidMat); m.visible = false; m.position.set(OX, theme.platform.ceiling / 2, it.z); m.userData.surf = 'stone'; m.userData.finish = 'stone'; group.add(m); m.updateMatrix(); m.updateMatrixWorld(true); S.solids.push(m); } // (a round column is round to a bullet too, not a box with corners in the air)
    else { sbox('stone', OX - chx, C.base, it.z - chz, OX + chx, theme.platform.ceiling, it.z + chz); sbox('stone', OX - chx - 0.01, 0, it.z - chz - 0.01, OX + chx + 0.01, C.base, it.z + chz + 0.01); } // (the base band stands a centimetre proud)
    SB.collider(OX - chx - 0.02, it.z - chz - 0.02, OX + chx + 0.02, it.z + chz + 0.02);
  }
  if (st.core) { const f = st.core.footprint; SB.collider(OX + f.x0, f.z0 - 0.05, OX + f.x1, f.z1 + 0.05); } // (the core is solid to bullets as drawn: its stairs, wedges and walls, below)
  // ---------------- fixed glass panes: their own solids so bullets wear them down
  const paneGeo = new THREE.BoxGeometry(1, 1, 1), hidden = new THREE.MeshBasicMaterial({ visible: false });
  S.panes = [];
  for (const p of st.doors.panels) {
    const sol = new THREE.Mesh(paneGeo, hidden); sol.visible = false; sol.scale.set(0.04, p.h, p.w); sol.position.set(OX + p.x + p.side * 0.012, p.y, p.z); sol.userData.surf = 'glass';
    const rec = { panel: p, sol, hp: 3, broken: false, owner: null, side: p.side, x: OX + p.x, y: p.y, z: p.z, w: p.w, h: p.h };
    sol.userData.pane = rec; group.add(sol); sol.updateMatrix(); sol.updateMatrixWorld(true); S.solids.push(sol); S.panes.push(rec);
    S.breakables.push({ x: rec.x, y: rec.y, z: rec.z, r: Math.max(p.w, p.h) * 0.45, hit: () => S.breakPane(rec, true) });
  }
  // doorway glass: solid while the doors there are mostly shut
  S.doorSolids = [];
  for (const s of [-1, 1]) st.doors.doorways[s].forEach((d, i) => {
    const sol = new THREE.Mesh(paneGeo, hidden); sol.visible = false; sol.scale.set(0.05, theme.psd.leafH, d.w); sol.position.set(OX + s * half + s * 0.05, theme.psd.leafH / 2, d.z); sol.userData.surf = 'glass';
    group.add(sol); sol.updateMatrix(); sol.updateMatrixWorld(true); S.solids.push(sol); S.doorSolids.push({ sol, s, i });
  });
  S.breakPane = (rec, quiet = false) => {
    if (rec.broken) return false; rec.broken = true; st.doors.breakPanel(rec.panel); rec.sol.userData.dead = true;
    const k = S.solids.indexOf(rec.sol); if (k >= 0) S.solids.splice(k, 1);
    const g = S.game; if (!g || quiet === 'silent') return true;
    const wp = V3(rec.x, rec.y, rec.z + group.position.z), n = V3(-rec.side, 0, 0);
    g.fx.glassBurst(wp, n, rec.w, rec.h * 0.8); if (g.fx.beads) g.fx.beads(V3(rec.x, rec.y, rec.z), n, rec.w, rec.h);
    g.fx.clearDecals(group, V3(rec.x, rec.y, rec.z), Math.max(rec.w, rec.h) * 0.6);
    g.audio.play('glass_break', { pos: wp, vol: 1.0 }); g.audio.play('glass_heavy', { pos: wp, vol: 0.9 });
    return true;
  };
  for (const r of S.panes) r.owner = S; // main.shoot: (pane.owner || train).breakPane(pane)
  await tick();
  // ---------------- props: benches, hose reel, map stand, barrier, plant, hanging signs, departure display
  const toGame = (g) => { g.position.x += OX; g.updateMatrix(); return g; };
  const wrap = (inner, cy) => { const outer = new THREE.Group(); outer.position.set(inner.position.x + OX, cy, inner.position.z); outer.rotation.copy(inner.rotation); inner.parent && inner.parent.remove(inner); inner.position.set(0, -cy, 0); inner.rotation.set(0, 0, 0); outer.add(inner); return outer; };
  const solidsFor = (g, type, w, h, d, y = 0) => { const pb = new Builder(); pb.solidBox(type, w, h, d, 0, y, 0); S.solids.push(...pb.finish(g).solids); };
  for (const b of st.items.benches) {
    const g = wrap(b.group, 0.42); S.meshSolids(g, 'metal');
    const p = new Prop(S, g, { half: V3(0.3, 0.42, 0.97), mass: 1.6, kind: 'benchSteel' }); p.half.set(0.97, 0.42, 0.3);
    p.col.x0 = g.position.x - 0.32; p.col.x1 = g.position.x + 0.32; p.col.z0 = g.position.z - 0.98; p.col.z1 = g.position.z + 0.98;
    p.hp = 14; b.prop = p; // (bolted steel: it takes a lot before rounds knock it loose)
  }
  if (st.items.hose) {
    const h = st.items.hose; const g = wrap(h.group, 0.78);
    S.meshSolids(g, 'metal'); new Prop(S, g, { half: V3(0.4, 0.48, 0.13), fixed: true, collider: false, kind: 'cabinet' });
    S.breakables.push({ x: OX, y: 0.75, z: h.z, r: 0.3, ext: true, hit() { if (S.game) S.game.burstExtinguisher(this); } });
  }
  if (st.columns.fireAt) { const f = st.columns.fireAt; S.breakables.push({ x: OX + f.x, y: f.y, z: f.z, r: 0.3, ext: true, hit() { if (S.game) S.game.burstExtinguisher(this); } }); }
  if (st.items.map) { const g = wrap(st.items.map.group, 1.0); S.meshSolids(g, 'metal'); new Prop(S, g, { half: V3(0.5, 1.0, 0.2), mass: 1.2, kind: 'thing' }); }
  if (st.items.barrier) { const g = wrap(st.items.barrier.group, 0.5); S.meshSolids(g, 'metal'); const p = new Prop(S, g, { half: V3(0.3, 0.5, 0.9), mass: 0.6, collider: true, kind: 'cone' }); p.half.set(0.9, 0.5, 0.3); }
  if (st.core && st.core.plant) { const pl = st.core.plant; pl.position.x += 0; const g = wrap(pl, 0.4); S.meshSolids(g, 'soft'); new Prop(S, g, { half: V3(0.22, 0.4, 0.22), mass: 0.7, kind: 'pot', color: 0x2f6b2a }); }
  for (const h of st.ceiling.hangers) {
    const g = toGame(h.group); S.meshSolids(g, 'metal');
    new Prop(S, g, { half: h.half.clone(), collider: false, hang: true, fixed: true, kind: h.kind, onBreak: h.onBreak });
  }
  { const sg = st.psd.group.getObjectByName('signs'); if (sg) S.meshSolids(sg, 'metal', { parent: group }); } // line diagrams and station signs on the fascia
  if (st.core) S.meshSolids(st.core.group, 'stone', { parent: group }); // the stair core as drawn, up into the concourse (glass balustrades let rounds through; its marks in the station's batch)
  // things knocked over or thrown keep moving until they settle (and rock when hit)
  S.updaters.push((t, dt) => { for (const p of S.props) { if (p.state === 1) p.update(dt); else if (p.wob) p.wobble(dt); } });
  // posters on the glass: paper plates the game can hole and tear down
  for (const q of st.doors.posters) {
    const nn = q.n.clone(), t = V3(nn.z, 0, -nn.x).normalize(), up = V3(0, 1, 0);
    const rec = { mesh: null, mat: null, p: V3(OX + q.x, q.y, q.z), n: nn, t, up, w: q.w, h: q.h, glow: 0, paper: true, hp: 6, gone: false, hide: () => q.hide(true) };
    S.plates.push(rec);
  }
  await tick();
  // ---------------- strip lights: each across strip half, cove section, emergency fitting is a breakable
  const A = L.across, PY = theme.platform.ceiling;
  S.strips = [];
  if (A) for (let k = 0; k < A.count; k++) for (const s of [-1, 1]) {
    const lane = (k + (s > 0 ? 1 : 0)) % 2 === 0 ? A.lanes[0] : A.lanes[1], z = A.zStart + k * A.pitch, row = s < 0 ? A.rowL : A.rowR;
    if (st.core && z > st.core.opening.z0 - 0.1 && z < st.core.opening.z1 + 0.1 && lane[1] < st.core.opening.x + 0.35) continue;
    const rec = { row, i: k, dead: false, pts: [], x: OX + s * (lane[0] + lane[1]) / 2, y: PY - 0.01, z };
    for (let x = lane[0] + 0.1; x <= lane[1] - 0.05; x += 0.25) { const b = { x: OX + s * x, y: PY - 0.01, z, r: 0.2, light: true, strip: rec, hit: () => S.killStrip(rec) }; rec.pts.push(b); S.breakables.push(b); }
    S.strips.push(rec);
  }
  for (const r of L.along) if (r.kind === 'cove') for (let i = 0; i < r.count; i++) {
    const rec = { row: r.row, i, dead: false, pts: [], x: OX + r.x, y: r.y, z: r.zStart + (i + 0.5) * r.section };
    for (let z = r.zStart + i * r.section + 0.2; z < Math.min(r.zEnd, r.zStart + (i + 1) * r.section); z += 0.4) { const b = { x: OX + r.x, y: r.y + 0.01, z, r: 0.2, light: true, strip: rec, hit: () => S.killStrip(rec) }; rec.pts.push(b); S.breakables.push(b); }
    S.strips.push(rec);
  }
  S.killStrip = (rec) => {
    if (rec.dead) return; rec.dead = true; for (const b of rec.pts) b.dead = true; st.kill(rec.row, rec.i);
    const g = S.game; if (g) { const wp = V3(rec.x, rec.y, rec.z + group.position.z); g.fx.sparks(wp, 14, 2.5); g.fx.emitter('spark', wp, 1.2 + Math.random() * 2); g.audio.play('zap', { pos: wp, vol: 0.7 }); }
  };
  for (const e of st.emerg) { const b = { x: OX + e.x, y: e.y + 0.08, z: e.z, r: 0.3, light: true, hit: () => { e.dead = true; e.box.material.color.setScalar(0.02); } }; S.breakables.push(b); e.b = b; }
  // ---------------- staff doors in the end walls: two red leaves that burst open, a dark passage behind
  S.staffDoors = [];
  for (const sd of st.staff) {
    const e = sd.end, x = OX + sd.x, zw = sd.z; // the wall's platform face
    const back = new Builder();
    back.box(M.voidBlack, sd.w + 0.4, sd.h + 0.3, 0.1, x, (sd.h + 0.3) / 2, zw + e * 5.3, { cast: false });
    for (const s of [-1, 1]) back.box(M.concreteDark, 0.15, sd.h + 0.3, 5, x + s * (sd.w / 2 + 0.12), (sd.h + 0.3) / 2, zw + e * 2.8, { cast: false });
    back.box(M.concreteDark, sd.w + 0.4, 0.15, 5, x, sd.h + 0.2, zw + e * 2.8, { cast: false });
    back.box(M.concreteDark, sd.w + 0.4, 0.1, 5, x, -0.05, zw + e * 2.8, { cast: false });
    back.finish(group);
    const leaves = [];
    for (const s of [-1, 1]) { // hinge at each jamb; leaves swing out onto the platform
      const hinge = new THREE.Group(); hinge.position.set(x + s * sd.w / 2, 0, zw + e * 0.02);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(sd.w / 2 - 0.01, sd.h - 0.02, 0.05), M.redGloss); leaf.position.set(-s * (sd.w / 4), sd.h / 2, 0); leaf.castShadow = true; hinge.add(leaf);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(sd.w / 2 - 0.15, 0.04, 0.04), M.steelFine); bar.position.set(-s * (sd.w / 4), 1.0, -e * 0.05); hinge.add(bar);
      group.add(hinge); leaves.push({ hinge, s });
    }
    const door = { end: e, x, z: zw, w: sd.w, k: 0, open: false, leaves, solid: null };
    const sol = new THREE.Mesh(paneGeo, hidden); sol.visible = false; sol.scale.set(sd.w, sd.h, 0.05); sol.position.set(x, sd.h / 2, zw + e * 0.02); sol.userData.surf = 'metal'; sol.userData.finish = 'paint'; group.add(sol); sol.updateMatrix(); sol.updateMatrixWorld(true); S.solids.push(sol); door.solid = sol; // (where the leaves are drawn)
    door.burst = () => {
      if (door.open) return; door.open = true; door.solid.userData.dead = true;
      const g = S.game; if (!g) return; const wp = V3(x, 1.1, zw + group.position.z);
      g.audio.play('clang', { pos: wp, vol: 1.0 }); g.audio.play('metal_dent', { pos: wp, vol: 0.9, delay: 0.05 }); g.audio.play('debris', { pos: wp, vol: 0.5, delay: 0.1 });
      g.fx.dust(wp, 6, 1.4, 0.45);
    };
    S.staffDoors.push(door);
  }
  S.updaters.push((t, dt) => { for (const d of S.staffDoors) if (d.open && d.k < 1) { d.k = Math.min(1, d.k + dt / 0.22); const a = (1 - Math.pow(1 - d.k, 3)) * 1.75; for (const l of d.leaves) l.hinge.rotation.y = l.s * d.end * a; } });
  // ---------------- decay: broken panes, jammed doorways, mess
  {
    const pick = (list, n) => { const out = []; const pool = list.slice(); while (out.length < n && pool.length) out.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]); return out; };
    for (const r of pick(S.panes.filter((r) => r.w > 1.2), D.broken || 0)) { S.breakPane(r, 'silent'); staticBeads(S, M, r, rng); }
    const dl = []; for (const s of [-1, 1]) st.doors.doorways[s].forEach((d, i) => dl.push({ s, i, d }));
    for (const j of pick(dl, D.stuck || 0)) { const amt = 0.45 + rng.f(0, 0.5); st.doors.stick(j.s, j.i, amt); j.d.stuck = amt; }
    mess(S, st, M, rng, D.mess || 0, tick);
  }
  await tick();
  // ---------------- walkable area
  S.platformZone = { x0: XN + 0.42, x1: PW - 0.42, z0: -hl + 0.45, z1: hl - 0.45, id: 'P' }; S.zones.push(S.platformZone);
  const fin = SB.finish(group); S.solids.push(...fin.solids); S.colliders = SB.colliders; S.B = null;
  for (const o of fin.solids) o.userData.finish = o.userData.surf === 'metal' ? 'brushed' : o.userData.surf; // (the fascia, head rail and door frames: brushed steel)
  for (const o of SBp.finish(group).solids) { o.userData.finish = 'slat'; S.solids.push(o); } // (no mark: between the slats it would hang in the air)
  group.updateMatrixWorld(true);
  // ---------------- power state, lights, env
  st.setLevels(D, () => rng.r());
  S.power = cfg.power;
  S.fixtures = st.flick.map((f) => { const sr = S.strips.find((r) => r.row === f.row && r.i === f.i); return sr ? { x: sr.x, y: sr.y, z: sr.z, mode: 1, get alive() { return !sr.dead; } } : null; }).filter(Boolean);
  S.emergency = !!D.emergency;
  S.ambient = S.emergency ? 0.05 : cfg.power === 'half' ? 0.4 : cfg.power === 'flicker' ? 0.9 : 1; // rough hall light level, 0..1
  for (const e of st.emerg) if (!S.emergency) e.b.dead = true; // dark fittings are not worth shooting
  st.emerg.forEach((e, i) => { e.failing = i % 4 === 1; e.ph = rng.f(0, 10); });
  // haze round the lit strips, standing water over part of the floor (DECAY rows haze, water)
  const hazeU = addHaze(S, D.haze || 0), waterU = addWater(S, rng, D.water || 0);
  if (hazeU) S.updaters.push(() => hazeU());
  if (waterU) S.updaters.push((t) => { if (S.game) waterU(t, S.game); });
  // drips in the later, wetter stations
  if ((D.mess || 0) > 0.3) for (let i = 0; i < 3 + Math.round(D.mess * 5); i++) S.puddles.push([rng.f(XN + 1, PW - 1), rng.f(-hl + 3, hl - 3), 1]);
  // keep the station's own layers sensible: trackway is out of the mirror already; decals off it too
  const levelAvg = () => { let sum = 0, n = 0; for (let r = 0; r < L.rows; r++) for (let i = 0; i < L.width; i++) { sum += L.get(r, i); n++; } return sum / Math.max(1, n); };
  S.levelAt0 = levelAvg();
  // ---------------- per-frame
  const _o = new THREE.Vector3(), occA = [], occPool = Array.from({ length: 8 }, () => [new THREE.Vector3(), new THREE.Vector3(), 0.3, 0.55]);
  S.update = (t, dt, LP, eye) => {
    kitRoot.updateMatrixWorld(); L.origin.setFromMatrixPosition(kitRoot.matrixWorld);
    if (!L.isActive) L.activate();
    U.aquaOrigin.value.copy(L.origin);
    st.update(dt, t);
    const g = S.game, tr = g && g.train;
    // the platform doors on the train side move with the train's doors while it stands here
    const docked = tr && Math.abs(tr.z - group.position.z) < 0.6 && (g.trainState === 'docked' || g.phase === 'arrive' || g.phase === 'cleared' || g.phase === 'depart');
    st.doors.follow(-1, docked ? tr.door : 0);
    for (const ds of S.doorSolids) { const s = st.doors.state[ds.s][ds.i]; ds.sol.userData.dead = (s.stuck >= 0 ? s.stuck : s.t) > 0.35; }
    // the shared pool of real lights: dark here except the emergency fittings nearest the eye
    if (LP.owner !== S) { LP.owner = S; for (const l of LP.all) l.userData.def = null; }
    for (const l of LP.key) if (!l.userData.torch) l.intensity = 0;
    for (const l of LP.spot) l.intensity = 0;
    const gz = group.position.z;
    if (S.emergency) {
      const near = st.emerg.filter((e) => !e.dead).map((e) => ({ e, d: Math.hypot(OX + e.x - eye.x, e.z + gz - eye.z) })).sort((a, b) => a.d - b.d);
      // a few fittings are failing: a slow sag and stutter
      const fail = (e) => { if (!e.failing) return 1; const a = Math.sin(t * 0.9 + e.ph) + 0.6 * Math.sin(t * 2.3 + e.ph * 2); return a > 0.9 ? 0.15 + 0.1 * Math.sin(t * 40) : a < -1.1 ? 0.02 : 0.75 + 0.25 * Math.sin(t * 5 + e.ph); };
      for (const e of st.emerg) if (!e.dead) { const k = fail(e); e.k = k; e.box.material.color.setRGB(4 * k, 3.6 * k, 3.1 * k); }
      LP.point.forEach((l, i) => { const o = near[i]; if (!o) { l.intensity = 0; return; } l.position.set(OX + o.e.x, o.e.y, o.e.z + gz); l.color.setRGB(1, 0.89, 0.74); l.distance = 11; l.intensity = 2.4 * clamp((40 - o.d) / 8, 0, 1) * (o.e.k ?? 1); });
    } else for (const l of LP.point) l.intensity = 0;
    // soft contact shading under the nearest zombies (capsules from the feet to the chest), in the kit frame
    if (g && g.horde) {
      occA.length = 0; const list = [];
      for (const z of g.horde.list) { if (!z.root.visible) continue; const d = Math.hypot(z.pos.x - eye.x, z.pos.z - eye.z); if (d < 22) list.push([z, d]); }
      list.sort((a, b) => a[1] - b[1]);
      for (let i = 0; i < Math.min(8, list.length); i++) {
        const z = list[i][0], o = occPool[i];
        if (z.rag) { const p = z.rag.p; o[0].set(p[0].x - L.origin.x, Math.max(0.12, p[0].y), p[0].z - L.origin.z); o[1].set(p[1].x - L.origin.x, Math.max(0.12, p[1].y), p[1].z - L.origin.z); o[2] = 0.24; o[3] = 0.55; }
        else { o[0].set(z.pos.x - L.origin.x, z.pos.y + 0.25 * z.scale, z.pos.z - L.origin.z); o[1].set(z.pos.x - L.origin.x, z.pos.y + 1.1 * z.scale, z.pos.z - L.origin.z); o[2] = z.type === 'crawler' ? 0.22 : 0.27 * z.scale; o[3] = 0.6; }
        occA.push(o);
      }
      L.writeOccluders(occA);
    }
    // the hall's bounce light (environment) follows how much of the strip light is still on
    S.lightK = levelAvg() / Math.max(0.05, S.levelAt0);
    for (const u of S.updaters) u(t, dt);
    S.mirrorWanted = eye.y > 0.05 && Math.abs(eye.z - gz) < hl + 25;
  };
  // in the dark stations the torch is a shadow-casting light: the first key light takes the flash's place
  // (a strong, slightly warm cone with a soft edge: stronger than the old stations' torch, since these halls are darker)
  S.torch = (LP, cam, flashI) => {
    const k = LP.key[0]; k.userData.torch = true;
    if (!(S.emergency || cfg.power === 'half')) { k.intensity = 0; return; }
    const f = LP.flash; f.updateMatrixWorld(); f.target.updateMatrixWorld();
    k.position.setFromMatrixPosition(f.matrixWorld); k.target.position.setFromMatrixPosition(f.target.matrixWorld); k.target.updateMatrixWorld();
    k.color.setRGB(1, 0.9, 0.76); k.angle = 0.42; k.penumbra = 0.7; k.distance = 34; k.decay = 1.5; k.intensity = flashI * 3.4; k.shadow.intensity = 1; f.intensity = 0;
  };
  S.captureEnv = (hide) => { const env = st.captureEnv(S.game ? S.game.scene : group, hide); return env; };
  // ---------------- queries
  S.heightAt = (x) => (x > PW + 0.15 ? PIT_Y : 0);
  S.regionAt = () => ({ c: -1, d: 0 });
  const openAt = (side, z) => S.openings(side).some((o) => Math.abs(o.z - z) < o.w / 2);
  S.ragBounds = (x, z) => {
    if (x < XN - 0.05) return { x0: XN - TRACK.wall + 0.2, x1: XN - 0.15, z0: -hl - 18, z1: hl + 18, ground: () => PIT_Y + 0.12 };
    if (x > PW + 0.05) return { x0: PW + 0.15, x1: PW + TRACK.wall - 0.2, z0: -hl - 13, z1: hl + 13, ground: () => PIT_Y + 0.12 };
    const nO = openAt(-1, z), fO = openAt(1, z);
    // a body is kept out of the columns, the stair core and the furniture as well as off the edges: each point is pushed
    // out of any collider it ends up in, the short way, and loses its speed into it (else a body thrown by a shotgun
    // blast went straight into the column behind and lay inside it, out of sight)
    const near = S.colliders.filter((c) => c.x1 > x - 4.5 && c.x0 < x + 4.5 && c.z1 > z - 4.5 && c.z0 < z + 4.5);
    const push = (a, r, o) => {
      for (const c of near) {
        if (a.x <= c.x0 - r || a.x >= c.x1 + r || a.z <= c.z0 - r || a.z >= c.z1 + r) continue;
        const dx0 = a.x - (c.x0 - r), dx1 = c.x1 + r - a.x, dz0 = a.z - (c.z0 - r), dz1 = c.z1 + r - a.z, m = Math.min(dx0, dx1, dz0, dz1);
        if (m === dx0) { a.x = c.x0 - r; o.x = a.x; } else if (m === dx1) { a.x = c.x1 + r; o.x = a.x; } else if (m === dz0) { a.z = c.z0 - r; o.z = a.z; } else { a.z = c.z1 + r; o.z = a.z; }
      }
    };
    return { x0: nO ? XN - TRACK.wall + 0.2 : XN + 0.22, x1: fO ? PW + TRACK.wall - 0.2 : PW - 0.22, z0: -hl + 0.32, z1: hl - 0.32, ground: (px) => (px < XN - 0.1 || px > PW + 0.1 ? PIT_Y + 0.12 : 0), push };
  };
  // ways up from each track: jammed doorways and broken panes (live: the player's stray shots add to them)
  S.openings = (side) => {
    const out = [];
    st.doors.doorways[side].forEach((d, i) => { const s = st.doors.state[side][i]; if (s.stuck >= 0.4) out.push({ z: d.z, w: d.w * Math.min(1, s.stuck), kind: 'door' }); });
    for (const r of S.panes) if (r.broken && r.side === side) out.push({ z: r.z, w: r.w, kind: 'pane' });
    return out;
  };
  S.spawnRoute = (type, trackFree, pp, R, n) => spawnRoute(S, type, trackFree, pp, R, n);
  // ---------------- the departure display shows the next stop and what the game says
  S.setBoard = (lines) => {
    const st2 = String((lines[0] && lines[0][1]) || ''), msg = String((lines[1] && lines[1][0]) || '');
    const nextEn = cfg.nextName, nextMr = cfg.nextNameMr, cars = S.game && S.game.train ? S.game.train.cars.length : 3;
    const time = st2 === 'BOARD NOW' ? 'NOW' : st2 === 'ARRIVING' ? '1 min' : st2 === 'DELAYED' ? '--' : st2;
    const near = (mr) => [{ dest: mr ? nextMr : nextEn, mr, cars, time, color: PALETTE.amber }, { dest: msg ? msg.replace(/!/g, '').trim() : (mr ? 'सेवा बंद' : 'Service suspended'), mr: mr && !msg, msg: true, color: PALETTE.ledGreen }];
    const far = (mr) => [{ dest: LINE3[theme.sides.right.to][mr ? 0 : 1], mr, cars, time: '--', color: PALETTE.amber }, { dest: mr ? 'सेवा बंद' : 'Service suspended', mr, msg: true, color: PALETTE.ledGreen }];
    st.ceiling.setDisplay(far(true), far(false), near(true), near(false)); // front face looks at platform 1 (far side); back at the train side
  };
  // (a rocket's damage to the station: damage.js blast, called from the game's explode)
  S.dispose = () => {
    st.dispose();
    // the kit's own dispose reaches only what is still in the kit: the hanging signs, the furniture's faces and the
    // belongings (props, lifted out of it) kept their textures on the GPU for the rest of the run (about 35 MB a stop).
    // Every texture on a material here goes now, except the few made once for the whole run (userData.shared) and the
    // texture library's, which looks after its own.
    const seenT = new Set();
    group.traverse((o) => {
      if (o.geometry && o.geometry !== paneGeo) o.geometry.dispose();
      if (o.material) for (const m of [].concat(o.material)) for (const k in m) { const t = m[k]; if (t && t.isTexture && !seenT.has(t)) { seenT.add(t); if (!t.userData.shared && !t.userData.lib) t.dispose(); } }
    });
    paneGeo.dispose(); for (const d of S.disposables) d.dispose();
    if (group.parent) group.parent.remove(group);
  };
  // the only shadow-casting light in these stations is the torch at the eye: the fixed hall's own shadows from there
  // hide behind the things that cast them, so only things that move (zombies, props, the train) go into its shadow map
  kitRoot.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  // mirror and AO: the floor and trackway are on the no-mirror layer already
  group.traverse((o) => { if (o.isMesh && o.userData.surf === undefined && o.parent && o.parent.name === 'decals') o.layers.set(LAYER_NOMIRROR); });
  return S;
}

// toughened glass that has already gone: a heap of beads at the foot of the frame, a few left in the frame
function staticBeads(S, M, r, rng) {
  const n = 140, g = new THREE.BoxGeometry(1, 1, 1), mat = S.aqua.beadMat || (S.aqua.beadMat = (() => { const m = new THREE.MeshStandardMaterial({ color: 0x9cb4b0, roughness: 0.12, metalness: 0.1 }); patchMaterial(m, KIT_LIGHTS, { strips: 1, spec: 1 }); return m; })());
  const im = new THREE.InstancedMesh(g, mat, n), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const inFrame = i < 18, s = 0.008 + rng.r() * 0.012;
    if (inFrame) p.set(r.x - r.side * 0.01, rng.f(0.08, 0.2), r.z + rng.f(-r.w / 2, r.w / 2));
    else { const a = rng.r() * 6.283, d = Math.pow(rng.r(), 1.6) * 0.9; p.set(r.x - r.side * (0.05 + Math.abs(Math.cos(a)) * d * 0.8), 0.006, r.z + Math.sin(a) * d * 0.9 + rng.f(-r.w / 2, r.w / 2) * 0.6); }
    e.set(rng.r() * 6, rng.r() * 6, rng.r() * 6); q.setFromEuler(e); m4.compose(p, q, sc.set(s, s * 0.8, s)); im.setMatrixAt(i, m4);
  }
  im.frustumCulled = false; im.receiveShadow = true; S.group.add(im);
}

// litter of the outbreak, growing along the line: blood, dropped bags and shoes, torn posters, toppled benches, fallen slats
function mess(S, st, M, rng, k, tick) {
  if (k <= 0) return;
  const XN = S.XN, PW = S.PW, hl = S.HL;
  const free = (x, z, r) => S.B.colliders.every((c) => x < c.x0 - r || x > c.x1 + r || z < c.z0 - r || z > c.z1 + r);
  layBlood(S, rng, k); dropBelongings(S, rng, k);
  // some posters torn away
  for (const q of st.doors.posters) if (rng.r() < k * 0.35) { q.hide(); const rec = S.plates.find((r) => Math.abs(r.p.z - q.z) < 0.01 && Math.abs(r.p.x - (S.OX + q.x)) < 0.05); if (rec) rec.gone = true; }
  // a bench or two on its back
  for (const b of st.items.benches) if (b.prop && rng.r() < k * 0.45) { const g = b.prop.group; g.rotation.x = (rng.chance(0.5) ? 1 : -1) * Math.PI / 2; g.position.y = 0.3; b.prop.state = 2; }
  // fallen ceiling slats lying on the floor
  const sl = st.ceiling.slats, nf = Math.round(k * 7);
  if (sl && sl.count > 40) for (let i = 0; i < nf; i++) {
    const idx = rng.int(0, sl.count - 1), m4 = new THREE.Matrix4(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rng.f(-0.6, 0.6), rng.f(-0.08, 0.08)));
    const z = rng.f(-hl + 3, hl - 3), x = rng.f(-3, 3); if (!free(S.OX + x, z, 0.3)) continue;
    m4.compose(V3(x, 0.02, z), q, V3(0.55, 1, 1)); sl.setMatrixAt(idx, m4);
  }
  if (sl) sl.instanceMatrix.needsUpdate = true;
}

// ------------------------------------------------------------------------------------------------
// How a zombie gets onto this platform. Returns { sp, route, how } with every point in the game frame.
function spawnRoute(S, type, trackFree, pp, R, n) {
  const st = S.aqua.st, OX = S.OX, XN = S.XN, PW = S.PW, hl = S.HL;
  const nearO = trackFree ? S.openings(-1) : [], farO = S.openings(1);
  const opts = [['concourse', st.core ? 4 : 0], ['staff', 1.5]];
  if (nearO.length) opts.push(['near', (type === 'crawler' ? 4 : 2) + nearO.length]);
  if (farO.length) opts.push(['far', (type === 'crawler' ? 3 : 1) + farO.length]);
  let how = 'concourse';
  if (n <= 2 && st.core) how = 'concourse';
  else {
    const w = opts.filter(([k]) => type !== 'brute' || k === 'concourse' || k === 'staff'), tot = w.reduce((a, [, v]) => a + v, 0);
    let x = R.r() * tot; for (const [k, v] of w) { if ((x -= v) <= 0) { how = k; break; } }
  }
  const far = (o) => Math.abs(o.z - pp.z) > 8;
  if (how === 'concourse' && st.core) {
    const c = st.core, sp0 = c.spawns[R.int(0, c.spawns.length - 1)], lanes = c.lanes.filter((l) => type !== 'brute' || l.kind === 'stair' || true), lane = lanes[R.int(0, lanes.length - 1)];
    const sp = { x: OX + sp0.x + R.f(-0.3, 0.3), y: sp0.y, z: sp0.z };
    const route = [{ x: OX + sp0.x, y: sp0.y, z: sp0.z + 2.6 }];
    for (const p of lane.pts) route.push({ x: OX + lane.x + R.f(-0.08, 0.08), y: p.y, z: p.z, slope: !!p.slope });
    route.push({ x: OX + lane.x + R.f(-1.2, 1.2), y: 0, z: lane.pts[lane.pts.length - 1].z + 1.2 });
    return { sp, route, how };
  }
  if (how === 'near' || how === 'far') {
    const side = how === 'near' ? -1 : 1, list = how === 'near' ? nearO : farO, pool = list.filter(far).length ? list.filter(far) : list, o = pool[R.int(0, pool.length - 1)];
    const xe = side < 0 ? XN : PW, xc = xe + side * TRACK.centre, e = o.z > pp.z ? 1 : -1, ez = R.chance(0.7) ? e : -e;
    const zOff = clamp(o.z + R.f(-o.w * 0.3, o.w * 0.3), -hl + 1, hl - 1);
    const sp = { x: xc + R.f(-0.5, 0.5), y: PIT_Y, z: ez * (hl + (side < 0 ? 7 + R.f(0, 5) : 6 + R.f(0, 6))) };
    const climb = [{ x: xe + side * 0.7, y: PIT_Y, z: zOff }, { x: xe - side * 0.8, y: 0, z: zOff, climb: type === 'brute' ? 1.3 : 1.7, face: side < 0 ? Math.PI / 2 : -Math.PI / 2 }];
    return { sp, route: [{ x: xc + R.f(-0.5, 0.5), y: PIT_Y, z: zOff + ez * 1.5 }, ...climb], how };
  }
  // staff doors: from the dark passage behind the end wall, bursting the door on the way through
  const doors = S.staffDoors.filter((d) => Math.abs(d.z - pp.z) > 9); const d = (doors.length ? doors : S.staffDoors)[R.int(0, (doors.length ? doors : S.staffDoors).length - 1)];
  const e = d.end;
  return { sp: { x: d.x + R.f(-0.3, 0.3), y: 0, z: d.z + e * 4.6 }, route: [{ x: d.x, y: 0, z: d.z + e * 0.7, touch: () => d.burst() }, { x: d.x + R.f(-0.5, 0.5), y: 0, z: d.z - e * 1.6 }], how: 'staff' };
}
