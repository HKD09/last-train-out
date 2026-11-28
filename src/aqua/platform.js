// The Aqua Line kit: builds a box-station island platform from a theme and a length.
//   const st = await buildPlatform(renderer, parent, MAROL_NAKA, { length: 72 });
//   each frame:  st.update(dt, time); mirror.render(camera); then render the scene
//   st.doors.open('both' | -1 | 1), st.doors.close(...), st.doors.set(side, 0..1), st.doors.follow(side, t)
//   st.setLevels({ dead, flicker, dim, emergency }, rng)  -> the strip sections (data-driven power state)
//   st.lights.set(row, i, level) + st.lights.commit()  -> any strip or section, any time
//   st.track[-1 | 1].anchor  -> rail-top centre of each track, for a train
// Kit frame: x across (door lines at +-width/2), y up (floor 0), z along. The parent decides where it sits.
// Options for the game: doorways per side (from the train's door stops), ext/portals (trackway ends),
// staffDoors (end-wall doors built by the caller instead of fixed ones), ownLights (look test only).
import * as THREE from 'three';
import { StripLights } from './shading.js';
import { makeKitMaterials, boxUV } from './kitmats.js';
import { buildFloor } from './floor.js';
import { buildPSD } from './psd.js';
import { buildTrackway } from './trackway.js';
import { buildColumns } from './columns.js';
import { buildCeiling } from './ceiling.js';
import { benchGeometry, addBench, hoseReel, mapStand, maintenanceBarrier } from './furniture.js';
import { buildCore, coreLength } from './core.js';
import { captureEnv } from './post.js';
import { loadFonts } from './signs.js';
import { Builder } from '../builder.js';
import { RNG } from '../util.js';

export async function buildPlatform(renderer, parent, theme, { length = 72, center = 0, doorways = null, ext, portals = false, staffDoors = false, ownLights = true, furniture = true, tick = async () => {} } = {}) {
  await loadFonts();
  const z0 = center - length / 2, z1 = center + length / 2, P = theme.platform, half = P.width / 2, C = theme.column;
  const rng = new RNG(theme.seed * 31 + 5), rnd = () => rng.r();
  // layout: the stair core on the centre line, columns every pitch except where the core stands
  const core = theme.core ? { ...theme.core, z: center + theme.core.z } : null;
  const coreL = core ? coreLength(core.rise ?? 6.2) : 0, coreZ0 = core ? core.z - coreL / 2 - 0.5 : 0, coreZ1 = core ? core.z + coreL / 2 + 1.0 : 0;
  const colHz = C.shape === 'round' ? C.size[0] / 2 : C.size[1] / 2;
  const kMin = Math.ceil((z0 + 2.5 - center - C.offset) / C.pitch), kMax = Math.floor((z1 - 2.5 - center - C.offset) / C.pitch);
  const colAll = []; for (let k = kMin; k <= kMax; k++) colAll.push(center + C.offset + k * C.pitch);
  const colZ = colAll.filter((z) => !core || z + colHz + 0.6 < coreZ0 || z - colHz - 0.6 > coreZ1);
  const lights = new StripLights(theme, { z0, z1 }); lights.activate();
  const M = makeKitMaterials(renderer, theme, lights);
  await tick();
  const root = new THREE.Group(); root.name = 'aquaPlatform';
  const floor = buildFloor(renderer, theme, lights, { z0, z1, cols: { first: colAll[0], count: colAll.length, zs: colZ }, core: core && { z: (coreZ0 + 0.5 + coreZ1 - 1.0) / 2, length: coreL, width: core.width } }); root.add(floor.mesh);
  const psd = buildPSD(theme, lights, M, { z0, z1, doorways, rng: rnd }); root.add(psd.group);
  await tick();
  const tw = buildTrackway(theme, lights, M, { z0, z1, ext: ext || { [-1]: 6, [1]: 6 }, portals }); root.add(tw.group);
  const F = theme.furniture || {};
  const cols = buildColumns(theme, lights, M, { zs: colZ, fire: F.fire && { z: center + F.fire.z, face: F.fire.face } }); root.add(cols.group);
  const coreB = core ? buildCore({ ...theme, core }, lights, M) : null; if (coreB) root.add(coreB.group);
  await tick();
  const ceil = buildCeiling(theme, lights, M, { z0, z1, opening: coreB ? coreB.opening : null }); root.add(ceil.group);
  await tick();
  // furniture from the theme: benches against columns' door-facing faces, hose reel, area map, a maintenance barrier
  const hx = C.size[0] / 2, hz = colHz;
  const furn = new THREE.Group(); furn.name = 'furniture'; root.add(furn);
  const nearCol = (z) => colZ.length ? colZ.reduce((a, b) => (Math.abs(b - z) < Math.abs(a - z) ? b : a), colZ[0]) : null;
  const items = { benches: [], hose: null, map: null, barrier: null };
  if (furniture) {
    const bench = benchGeometry(M, lights);
    for (const b of F.benches || []) { const cz = nearCol(center + b.z); if (cz == null) continue; const g = addBench(furn, bench, b.side * (hx + 0.36), cz, b.side > 0 ? Math.PI / 2 : -Math.PI / 2, lights); items.benches.push({ group: g, side: b.side, z: cz }); }
    items.benchParts = bench;
    if (F.hoseReel) {
      const cz = nearCol(center + F.hoseReel.z), fs = F.hoseReel.face >= 0 ? 1 : -1;
      if (cz != null) { const hose = hoseReel(M, lights); hose.position.set(0, 0.3, cz + fs * hz); hose.rotation.y = fs > 0 ? 0 : Math.PI; furn.add(hose); items.hose = { group: hose, z: cz + fs * (hz + 0.13), face: fs };
        lights.addOccluder(new THREE.Vector3(-0.3, 0.75, cz + fs * (hz + 0.12)), new THREE.Vector3(0.3, 0.75, cz + fs * (hz + 0.12)), 0.35, 0.5); }
    }
    if (F.mapStand) { const m = mapStand(M, theme); m.position.set(F.mapStand.x, 0, center + F.mapStand.z); furn.add(m); items.map = { group: m }; lights.addOccluder(new THREE.Vector3(F.mapStand.x - 0.45, 1.3, center + F.mapStand.z), new THREE.Vector3(F.mapStand.x + 0.45, 1.3, center + F.mapStand.z), 0.3, 0.25); }
    if (F.barrier) {
      const s = F.barrier.side >= 0 ? 1 : -1, ds = psd.doors.doorways[s], zt = center + F.barrier.z;
      if (ds.length) { const zd = ds.reduce((a, b) => (Math.abs(b.z - zt) < Math.abs(a.z - zt) ? b : a), ds[0]).z; const bar = maintenanceBarrier(M); bar.position.set(s * (half - 0.75), 0, zd); bar.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2; furn.add(bar); items.barrier = { group: bar, side: s, z: zd }; }
    }
  }
  // ends of the stretch: stone end walls; a red staff door in each (built here, or left to the caller)
  const B = new Builder();
  const wallY = P.ceiling + 0.2, doorX = 1.8, doorW = 1.6, doorH = 2.2;
  for (const s of [-1, 1]) {
    const z = s > 0 ? z1 : z0, dx = doorX * s;
    if (staffDoors) { // the wall with a doorway hole: left, right, lintel
      const a = -half, b = half, d0 = dx - doorW / 2 - 0.05, d1 = dx + doorW / 2 + 0.05;
      for (const [xa, xb] of [[a, d0], [d1, b]]) { const g = new THREE.BoxGeometry(xb - xa, wallY, 0.3).translate((xa + xb) / 2, wallY / 2, z + s * 0.15); boxUV(g, 1.3, [0.2, 0.4]); B.add(g, M.wallStone, { uv: 'keep' }); }
      const g = new THREE.BoxGeometry(d1 - d0, wallY - doorH - 0.05, 0.3).translate(dx, doorH + 0.05 + (wallY - doorH - 0.05) / 2, z + s * 0.15); boxUV(g, 1.3, [0.2, 0.4]); B.add(g, M.wallStone, { uv: 'keep' });
      for (const [xa, xb] of [[a, d0], [d1, b]]) B.add(new THREE.BoxGeometry(xb - xa, 0.15, 0.32).translate((xa + xb) / 2, 0.075, z + s * 0.15), M.blackStone, { uv: 'keep' });
    } else {
      const g = new THREE.BoxGeometry(P.width, wallY, 0.3).translate(0, wallY / 2, z + s * 0.15); boxUV(g, 1.3, [0.2, 0.4]); B.add(g, M.wallStone, { uv: 'keep' });
      B.add(new THREE.BoxGeometry(P.width, 0.15, 0.32).translate(0, 0.075, z + s * 0.15), M.blackStone, { uv: 'keep' });
      const d = new THREE.BoxGeometry(doorW, doorH, 0.06).translate(dx, doorH / 2, z - s * 0.03); boxUV(d, 1); B.add(d, M.redGloss, { uv: 'keep' });
    }
    B.add(new THREE.BoxGeometry(doorW + 0.1, doorH + 0.06, 0.04).translate(dx, (doorH + 0.06) / 2, z - s * 0.005), M.steelDark, { uv: 'keep' });
    B.add(new THREE.BoxGeometry(0.5, 0.18, 0.06).translate(dx, doorH + 0.25, z - s * 0.04), M.emissive('#1fd36a', 3), { uv: 'keep', cast: false });
  }
  const ends = new THREE.Group(); ends.name = 'ends'; B.finish(ends); root.add(ends);
  const staff = [-1, 1].map((s) => ({ end: s, x: doorX * s, z: s > 0 ? z1 : z0, w: doorW, h: doorH }));
  // emergency fittings under the ceiling (in the game the shared pool of point lights is driven at them)
  const emerg = [];
  const emMat = M.emissive('#fff0d8', 1);
  const nE = Math.max(4, Math.round(length / 9));
  for (let i = 0; i < nE; i++) {
    const x = i % 2 ? 2.8 : -2.8, z = z0 + (i + 0.5) * length / nE;
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.05, 0.12), emMat.clone()); box.position.set(x, P.ceiling - 0.03, z); root.add(box);
    let pl = null; if (ownLights) { pl = new THREE.PointLight(0xffe2bc, 0, 11, 2); pl.position.set(x, P.ceiling - 0.12, z); root.add(pl); }
    emerg.push({ box, pl, x, y: P.ceiling - 0.12, z });
  }
  parent.add(root);
  root.traverse((o) => { if (o.isMesh && !o.isInstancedMesh) { o.matrixAutoUpdate = false; o.updateMatrix(); } });
  root.updateMatrixWorld(true);
  // upload textures that only appear later (the departure display's other language) now, not on first use mid-game
  for (const t of ceil.textures || []) renderer.initTexture(t);
  // ---------------------------------------------------------------- power states (data-driven)
  const flick = []; // { row, i, phase, rate, base }
  let mode = 'full';
  const st = {
    root, lights, M, floor, psd, doors: psd.doors, columns: cols, ceiling: ceil, track: tw.track, z0, z1, half, items, staff, emerg, rng,
    env: null, envProbe: new THREE.Vector3(0, 1.7, center + C.offset + C.pitch * 0.5),
    core: coreB, columnZ: colZ, flick,
    get mode() { return mode; },
    // levels: { emergency: bool, dead: 0..1, flicker: 0..1, dim: 0..1 } — share of strip sections in each state
    setLevels(lv, r = rnd) {
      flick.length = 0; const L = lights; mode = lv.emergency ? 'emergency' : (lv.dead || 0) > 0.25 ? 'half' : (lv.dead || lv.flicker) ? 'flicker' : 'full';
      const rows = []; if (L.across) rows.push({ row: L.across.rowL, n: L.across.count }, { row: L.across.rowR, n: L.across.count }); for (const r2 of L.along) rows.push({ row: r2.row, n: r2.count, cove: r2.kind === 'cove' });
      for (const { row, n, cove } of rows) for (let i = 0; i < n; i++) {
        if (lv.emergency) { L.set(row, i, 0); continue; }
        const x = r(), d = (lv.dead || 0) * (cove ? 0.6 : 1), f = lv.flicker || 0, m = lv.dim || 0;
        if (x < d) L.set(row, i, 0);
        else if (x < d + f) { flick.push({ row, i, phase: r() * 100, rate: 0.6 + r() * 2.5, base: 0.3 + r() * 0.6 }); L.set(row, i, 0.5); }
        else if (x < d + f + m) L.set(row, i, 0.35 + r() * 0.35);
        else L.set(row, i, 0.88 + r() * 0.12);
      }
      L.commit();
      for (const e of emerg) { if (e.pl) e.pl.intensity = lv.emergency ? 2.2 : 0; e.box.material.color.set('#fff0d8').multiplyScalar(lv.emergency ? 4 : 0.35); }
    },
    // the look test's three named states
    setPower(m, { capture = true, hide = [], scene = null } = {}) {
      st.setLevels(m === 'emergency' ? { emergency: true } : m === 'half' ? { dead: 0.42, flicker: 0.18, dim: 0.15 } : {});
      if (capture && scene) st.captureEnv(scene, hide);
    },
    captureEnv(scene, hide = [], o = {}) {
      const old = st.env; root.updateMatrixWorld(true);
      const pos = st.envProbe.clone().applyMatrix4(root.matrixWorld);
      st.env = captureEnv(renderer, scene, lights, pos, { hide, mask: 0b11, ...o });
      if (old) old.dispose();
      return st.env;
    },
    // a strip section killed for good (shot out): takes it out of the flicker list as well
    kill(row, i) { for (let k = flick.length - 1; k >= 0; k--) if (flick[k].row === row && flick[k].i === i) flick.splice(k, 1); lights.set(row, i, 0); lights.commit(); },
    update(dt, t) {
      psd.doors.update(dt); ceil.update(dt);
      if (flick.length) {
        for (const f of flick) {
          // stuttering tube: mostly dim with bursts, sometimes fully out
          const a = Math.sin(t * f.rate * 6.1 + f.phase) * Math.sin(t * f.rate * 2.3 + f.phase * 1.7);
          const burst = Math.sin(t * 37 + f.phase * 5) > 0.2 ? 1 : 0.15;
          f.v = a > 0.15 ? f.base * burst : (a > -0.5 ? f.base * 0.15 : 0);
          lights.set(f.row, f.i, f.v);
        }
        lights.commit();
      }
    },
    dispose() {
      const seen = new Set();
      root.traverse((o) => { if (o.geometry) o.geometry.dispose(); const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; for (const m of ms) if (!seen.has(m)) { seen.add(m); for (const k of ['map', 'normalMap', 'roughnessMap', 'emissiveMap', 'alphaMap', 'aoMap']) if (m[k] && !seen.has(m[k])) { seen.add(m[k]); m[k].dispose(); } m.dispose(); } });
      for (const T of [floor.textures, ...Object.values(M.textures)]) if (T) for (const t of [T.map, T.normalMap, T.ormMap, T.foot]) if (t && !seen.has(t)) t.dispose();
      for (const t of ceil.textures || []) t.dispose();
      lights.tex.dispose(); if (st.env) st.env.dispose();
      if (root.parent) root.parent.remove(root);
    },
  };
  return st;
}
