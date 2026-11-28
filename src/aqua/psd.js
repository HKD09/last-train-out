// Platform screen doors along both door lines: brushed-steel uprights, dark tinted fixed glass with the red
// line, sliding leaves with ring-and-arrow decals, the steel transom with its green lamp over each doorway,
// the dark head rail, the steel fascia above in large panels, the continuous light strip in the cove at the
// top of the fascia, the soffit with downlights, and the header strip with the station line diagram,
// platform squares and station signs.
//
// Doorways go wherever the caller says (in the game: wherever the train's doors stop), on each side; fixed
// glass fills the rest in panels of about two metres. Fixed panes, posters and door leaves are instanced, so
// breaking a pane or tearing down a poster only rewrites one instance, and opening doors only matrices.
import * as THREE from 'three';
import { Builder } from '../builder.js';
import { boxUV } from './kitmats.js';
import * as SG from './signs.js';
import { emitterMaterial } from './shading.js';

const ease = (t) => t * t * (3 - 2 * t);

// doorways: { [-1]: [{ z, w }], [1]: [{ z, w }] } (centre and clear opening per side); if absent, theme rhythm.
export function buildPSD(theme, lights, M, { z0, z1, doorways = null, posters = true, rng = Math.random } = {}) {
  const P = theme.platform, D = theme.psd, half = P.width / 2;
  const group = new THREE.Group(); group.name = 'psd';
  const B = new Builder();
  const put = (mat, geo, x, y, z, { vertical = false, tile = 1.2, ry = 0, cast = true, off } = {}) => {
    if (ry) geo.rotateY(ry); geo.translate(x, y, z);
    boxUV(geo, tile, off || [rng(), rng()], vertical);
    return B.add(geo, mat, { uv: 'keep', cast });
  };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  // doorway lists per side
  const dw = {};
  for (const s of [-1, 1]) {
    if (doorways && doorways[s]) dw[s] = doorways[s].filter((d) => d.z - d.w / 2 > z0 + 1 && d.z + d.w / 2 < z1 - 1).map((d) => ({ z: d.z, w: d.w })).sort((a, b) => a.z - b.z);
    else { dw[s] = []; for (let k = Math.ceil((z0 + 1.3 - D.doorOffset) / D.bay); D.doorOffset + k * D.bay < z1 - 1.3; k++) dw[s].push({ z: D.doorOffset + k * D.bay, w: D.opening }); }
  }
  const jw = 0.06, pw = 0.09;
  // uprights and fixed panels per side
  const sideParts = {};
  for (const s of [-1, 1]) {
    const ups = [{ z: z0 + pw / 2, w: pw }, { z: z1 - pw / 2, w: pw }];
    for (const d of dw[s]) ups.push({ z: d.z - d.w / 2 - jw / 2, w: jw, jamb: true }, { z: d.z + d.w / 2 + jw / 2, w: jw, jamb: true });
    ups.sort((a, b) => a.z - b.z);
    // split long gaps between uprights into panels of about 1.9 m
    const all = [ups[0]];
    for (let i = 1; i < ups.length; i++) {
      const a = all[all.length - 1], b = ups[i], za = a.z + a.w / 2, zb = b.z - b.w / 2;
      const inDoor = dw[s].some((d) => (za + zb) / 2 > d.z - d.w / 2 && (za + zb) / 2 < d.z + d.w / 2);
      if (!inDoor && zb - za > 2.6) { const n = Math.round((zb - za) / 1.95); for (let k = 1; k < n; k++) all.push({ z: za + (zb - za) * k / n, w: pw }); }
      all.push(b);
    }
    const panels = [];
    for (let i = 0; i < all.length - 1; i++) {
      const za = all[i].z + all[i].w / 2, zb = all[i + 1].z - all[i + 1].w / 2;
      if (zb - za < 0.08) continue;
      if (dw[s].some((d) => Math.abs((za + zb) / 2 - d.z) < d.w / 2)) continue;
      panels.push({ za, zb, side: s, eed: false, broken: false });
    }
    panels.forEach((p, i) => { p.eed = (p.zb - p.za) > 1.6 && i % 3 === 1; });
    sideParts[s] = { ups: all, panels };
  }
  const coveMat = (row) => emitterMaterial(lights, theme.light.color, theme.light.coveEmit ?? theme.light.cove, 'cove', row);
  const green = M.emissive('#26ff6e', 4.0), downlight = M.emissive('#f4f6ff', 6.0);
  const signMats = { station: M.sign(SG.stationSign(theme), { glow: 0.06 }), ladies: M.sign(SG.ladiesSign(), { glow: 0.06 }) };
  const coveRows = {}; lights.along.forEach((r, i) => { if (r.kind === 'cove') coveRows[r.side] = i; });
  const L = z1 - z0, zm = (z0 + z1) / 2;
  for (const s of [-1, 1]) {
    const xs = s * half, { ups, panels } = sideParts[s];
    for (const u of ups) put(M.steel, box(0.12, D.unitH, u.w), xs + s * 0.03, D.unitH / 2, u.z, { vertical: true });
    for (const p of panels) {
      const w = p.zb - p.za, zc = (p.za + p.zb) / 2;
      put(M.headBox, box(0.05, 0.05, w), xs + s * 0.012, 0.025, zc);
      put(M.steelDark, box(0.05, 0.03, w), xs + s * 0.012, D.unitH - 0.015, zc);
      if (D.kick > 0) put(M.steel, box(0.03, D.kick, w), xs - s * 0.005, 0.05 + D.kick / 2, zc);
    }
    put(M.headBox, box(0.16, D.headH - D.unitH, L), xs + s * 0.03, (D.unitH + D.headH) / 2, zm);
    put(M.steel, box(0.2, 0.008, L), xs + s * 0.03, 0.004, zm, { cast: false });
    for (const d of dw[s]) {
      put(M.steel, box(0.1, D.unitH - D.leafH, d.w + 0.02), xs + s * 0.03, (D.leafH + D.unitH) / 2, d.z);
      put(green, box(0.012, 0.022, 0.16), xs - s * 0.024, D.unitH - 0.05, d.z, { cast: false });
      put(M.plastic, box(0.05, 0.05, 0.15), xs - s * 0.03, (D.unitH + D.headH) / 2, d.z + d.w / 2 + 0.25);
    }
    put(M.headBox, box(0.01, D.fasciaTop - D.headH + 0.05, L), xs + s * 0.012, (D.headH + D.fasciaTop) / 2, zm, { cast: false });
    const pz = 1.4, rows = [[D.headH, (D.headH + D.fasciaTop) / 2], [(D.headH + D.fasciaTop) / 2, D.fasciaTop]];
    for (let za = z0; za < z1 - 0.01; za += pz) {
      const zb = Math.min(z1, za + pz);
      for (const [ya, yb] of rows) put(M.fascia, box(0.014, yb - ya - 0.005, zb - za - 0.005), xs - s * 0.003, (ya + yb) / 2, (za + zb) / 2, { tile: 1.6 });
    }
    put(M.headBox, box(0.06, 0.05, L), xs - s * 0.02, D.fasciaTop + 0.025 + 0.003, zm, { cast: false });
    B.add(new THREE.BoxGeometry(0.03, 0.01, L).translate(s * (half - 0.045), D.fasciaTop + 0.02, zm), coveMat(coveRows[s]), { uv: 'keep', cast: false });
    const soffY = D.fasciaTop + 0.05;
    put(M.fascia, box(0.62, 0.02, L), s * (half - 0.31), soffY + 0.01, zm, { tile: 1.6 });
    put(M.fascia, box(0.02, P.ceiling - soffY + 0.12, L), s * (half - 0.62), (soffY + P.ceiling + 0.12) / 2, zm);
    for (let z = z0 + 1.4; z < z1; z += 2.8) B.add(new THREE.CylinderGeometry(0.05, 0.05, 0.006, 20).translate(s * (half - 0.32), soffY - 0.002, z), downlight, { uv: 'keep', cast: false });
  }
  B.finish(group);
  // ---- fixed glass: instanced unit planes, one mesh per decal layout (plain, emergency-exit, smeared)
  const gh = D.unitH - 0.08, refW = 1.9;
  const variants = [M.glass(SG.fixedDecals(refW, gh, false, 1)), M.glass(SG.fixedDecals(refW, gh, true, 2)), M.glass(SG.fixedDecals(refW, gh, false, 3, { smear: true }))];
  const allPanels = [...sideParts[-1].panels, ...sideParts[1].panels];
  const smearK = theme.decay ? theme.decay.smears || 0 : 0;
  for (const p of allPanels) p.variant = p.eed ? 1 : rng() < smearK ? 2 : 0;
  const glassMeshes = variants.map((mat, vi) => {
    const list = allPanels.filter((p) => p.variant === vi); if (!list.length) return null;
    const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, list.length); m.name = 'fixedGlass' + vi; m.frustumCulled = false;
    list.forEach((p, i) => { p.mesh = m; p.index = i; });
    group.add(m); return m;
  }).filter(Boolean);
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _sc = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0), _zero = new THREE.Vector3(0, 0, 0);
  const placePane = (p) => {
    const w = p.zb - p.za, zc = (p.za + p.zb) / 2;
    _q.setFromAxisAngle(_y, -p.side * Math.PI / 2); _p.set(p.side * half + p.side * 0.012, 0.05 + gh / 2, zc);
    _m.compose(_p, _q, p.broken ? _zero : _sc.set(w, gh, 1)); p.mesh.setMatrixAt(p.index, _m); p.mesh.instanceMatrix.needsUpdate = true;
  };
  for (const p of allPanels) { p.x = p.side * half; p.y = 0.05 + gh / 2; p.z = (p.za + p.zb) / 2; p.w = p.zb - p.za; p.h = gh; placePane(p); }
  const breakPanel = (p) => { if (p.broken) return false; p.broken = true; placePane(p); return true; };
  // ---- posters on some plain fixed panels (platform side of the glass), instanced per artwork
  const posterList = [];
  if (posters) {
    const pmats = [0, 1, 2, 3].map((i) => M.sign(SG.poster(i), { glow: 0.1, rough: 0.35 }));
    const frameMat = M.signBlack;
    const cands = allPanels.filter((p) => !p.eed && p.w > 1.5);
    for (const p of cands) if (rng() < (D.posters || 0)) posterList.push({ panel: p, kind: posterList.length % 4 });
    const pw2 = 1.22, ph = 1.74, py = 0.3 + ph / 2;
    const meshes = [0, 1, 2, 3].map((k) => { const n = posterList.filter((q) => q.kind === k).length; if (!n) return null; const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(pw2, ph), pmats[k], n); m.frustumCulled = false; group.add(m); m.userData.n = 0; return m; });
    const fn = posterList.length, frames = fn ? new THREE.InstancedMesh(new THREE.BoxGeometry(0.012, ph + 0.05, pw2 + 0.05), frameMat, fn) : null; if (frames) { frames.frustumCulled = false; group.add(frames); }
    posterList.forEach((q, i) => {
      const p = q.panel, s = p.side, m = meshes[q.kind]; q.mesh = m; q.index = m.userData.n++; q.frameIndex = i;
      q.x = s * half - s * 0.009; q.y = py; q.z = p.z; q.w = pw2; q.h = ph; q.n = new THREE.Vector3(-s, 0, 0);
      q.place = (gone) => {
        _q.setFromAxisAngle(_y, -s * Math.PI / 2); _p.set(q.x, py, q.z); _m.compose(_p, _q, gone ? _zero : _sc.set(1, 1, 1)); m.setMatrixAt(q.index, _m); m.instanceMatrix.needsUpdate = true;
        _q.identity(); _p.set(s * half - s * 0.002, py, q.z); _m.compose(_p, _q, gone ? _zero : _sc.set(1, 1, 1)); frames.setMatrixAt(q.frameIndex, _m); frames.instanceMatrix.needsUpdate = true;
      };
      q.place(false); q.hide = () => q.place(true);
    });
  }
  // ---- header strip with the line diagram (repeated down the platform), station signs on the fascia between the diagrams
  const signs = new THREE.Group(); signs.name = 'signs';
  const SB = new Builder();
  const plane = (w, h, mat, x, y, z, s) => SB.add(new THREE.PlaneGeometry(w, h).rotateY(-s * Math.PI / 2).translate(x, y, z), mat, { uv: 'keep', cast: false });
  const blk = (w, h, d, x, y, z) => SB.add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), M.signBlack, { uv: 'keep' });
  const diagZ = []; for (let k = -10; k <= 10; k++) { const zc = zm + 9.5 + k * 19; if (zc - 3.7 > z0 + 0.3 && zc + 3.7 < z1 - 0.3) diagZ.push(zc); }
  const signZ = []; for (let k = -12; k <= 12; k++) { const zc = zm + 1 + k * 6.5; if (zc < z0 + 1 || zc > z1 - 1) continue; if (diagZ.some((d) => Math.abs(zc - d) < 4.5)) continue; if (Math.abs(zc - (zm + 4.6)) < 1.3) continue; signZ.push(zc); }
  for (const s of [-1, 1]) {
    const side = s > 0 ? theme.sides.right : theme.sides.left;
    const dir = side.to > theme.lineIndex ? 1 : -1;
    const diag = M.sign(SG.lineDiagram(theme, dir, side.n), { rough: 0.3, glow: 0.03 });
    const xs = s * half - s * 0.024, yb = D.headH + 0.015, h = 0.27;
    for (const zc of diagZ) { plane(7.2, h, diag, xs, yb + h / 2, zc, s); blk(0.02, h + 0.02, 7.22, xs + s * 0.012, yb + h / 2, zc); }
    const sy = D.headH + 0.45;
    signZ.forEach((zc) => { plane(1.32, 0.55, signMats.station, xs - s * 0.012, sy, zc, s); blk(0.03, 0.57, 1.34, xs + s * 0.004, sy, zc); });
    if (s > 0) plane(0.96, 0.42, signMats.ladies, xs - s * 0.01, sy, zm + 4.6, s);
  }
  SB.finish(signs);
  group.add(signs);
  // ---- sliding leaves: instanced glass (left and right decal layouts) and frames, sized per doorway
  const leaves = []; // { side, door, k, leafW }
  for (const s of [-1, 1]) dw[s].forEach((d, i) => { for (const k of [-1, 1]) leaves.push({ s, d, i, k }); });
  const n = leaves.length, lh = D.leafH - 0.07;
  const refLeaf = 0.75;
  const gL = new THREE.PlaneGeometry(1, lh).translate(0, 0.05 + lh / 2, 0);
  const glassLeaf = [new THREE.InstancedMesh(gL, M.glass(SG.leafDecals(refLeaf - 0.04, lh, false)), Math.max(1, n / 2)), new THREE.InstancedMesh(gL.clone(), M.glass(SG.leafDecals(refLeaf - 0.04, lh, true)), Math.max(1, n / 2))];
  // frames: unit-width parts scaled per leaf (stiles stay put at the leaf edges by being separate instances)
  const fb = new Builder();
  fb.add(boxUV(new THREE.BoxGeometry(0.022, D.leafH, 0.03).translate(0, D.leafH / 2, 0), 1, [0, 0], true), M.steelFine, { uv: 'keep' });
  const stile = fb.finishGeoms()[0];
  const railGeo = new THREE.BoxGeometry(1, 0.05, 0.034).translate(0, 0.025, 0), topGeo = new THREE.BoxGeometry(1, 0.025, 0.03).translate(0, D.leafH - 0.0125, 0);
  const stiles = new THREE.InstancedMesh(stile.geo, stile.mat, Math.max(1, n * 2)), rails = new THREE.InstancedMesh(railGeo, M.headBox, Math.max(1, n)), tops = new THREE.InstancedMesh(topGeo, M.steelFine, Math.max(1, n));
  for (const m of [...glassLeaf, stiles, rails, tops]) { m.frustumCulled = false; m.castShadow = m !== glassLeaf[0] && m !== glassLeaf[1]; m.receiveShadow = true; group.add(m); }
  const state = {}; for (const s of [-1, 1]) state[s] = dw[s].map(() => ({ t: 0, target: 0, stuck: -1 }));
  const _one = new THREE.Vector3(1, 1, 1), _lp = new THREE.Vector3();
  const apply = () => {
    let gi = [0, 0], si = 0, ri = 0;
    for (const L2 of leaves) {
      const st = state[L2.s][L2.i], t = ease(st.stuck >= 0 ? st.stuck : st.t), s = L2.s, d = L2.d, leafW = d.w / 2 + 0.035, travel = leafW - 0.03;
      _q.setFromAxisAngle(_y, -s * Math.PI / 2);
      const zc = d.z + L2.k * s * (leafW / 2 - 0.005) + L2.k * s * travel * t;
      _p.set(s * half + s * 0.052, 0, zc);
      const gm = glassLeaf[L2.k < 0 ? 0 : 1]; _m.compose(_p, _q, _sc.set(leafW - 0.04, 1, 1)); gm.setMatrixAt(gi[L2.k < 0 ? 0 : 1]++, _m);
      for (const e of [-1, 1]) { _lp.set(e * (leafW / 2 - 0.011), 0, 0).applyQuaternion(_q).add(_p); _m.compose(_lp, _q, _one); stiles.setMatrixAt(si++, _m); }
      _m.compose(_p, _q, _sc.set(leafW, 1, 1)); rails.setMatrixAt(ri, _m); tops.setMatrixAt(ri++, _m);
    }
    for (const m of [...glassLeaf, stiles, rails, tops]) m.instanceMatrix.needsUpdate = true;
  };
  apply();
  const sides = (side) => side === 'both' || side == null ? [-1, 1] : [side];
  const doors = {
    doorways: dw, panels: allPanels, posters: posterList, state,
    set(side, t) { for (const s of sides(side)) for (const d of state[s]) { d.t = d.target = t; } apply(); },
    open(side = 'both') { for (const s of sides(side)) for (const d of state[s]) d.target = 1; },
    close(side = 'both') { for (const s of sides(side)) for (const d of state[s]) d.target = 0; },
    // a doorway jammed at `amount` open whatever the doors are told (-1 frees it)
    stick(side, i, amount) { state[side][i].stuck = amount; apply(); },
    // follow an outside value (the train's doors) exactly on one side
    follow(side, t) { let ch = false; for (const d of state[side]) if (d.t !== t || d.target !== t) { d.t = d.target = t; ch = true; } if (ch) apply(); },
    amount(side = 1) { return state[side].reduce((a, d) => a + (d.stuck >= 0 ? d.stuck : d.t), 0) / Math.max(1, state[side].length); },
    update(dt) { let moved = false; for (const s of [-1, 1]) for (const d of state[s]) { if (d.t !== d.target) { const step = dt / 2.2; d.t = d.target > d.t ? Math.min(d.target, d.t + step) : Math.max(d.target, d.t - step); moved = true; } } if (moved) apply(); return moved; },
    breakPanel,
  };
  return { group, doors };
}
