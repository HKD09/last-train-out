// The dark track void behind the glass on each side: platform edge, slab track with rails and fastenings,
// bare concrete wall with cable brackets and cable runs, a walkway ledge, the rigid overhead conductor, a
// few work lights. It is lit only by a dim spill of the strip light (as through the glass) and its own lamps.
// track[side].anchor is where a train goes: rail-top level on the track centre line.
// Heights match the game's tunnel track (rail top, bed level), so rails run on unbroken into the tunnel.
// ext[side]: how far the trackway runs past each end of the platform (0 = it ends at a portal wall, where
// the game's tunnel takes over); portals: build end walls across the trackway with a tunnel mouth.
import * as THREE from 'three';
import { Builder } from '../builder.js';
import { boxUV } from './kitmats.js';
import { LAYER_NOMIRROR } from './shading.js';

// centre and wall measured from the door line; bed = top of the track slab (where anything walking on the track stands)
export const TRACK = { centre: 1.7, gauge: 1.435, railTop: -0.918, bed: -1.15, wall: 4.25, roof: 4.6, mouth: { in: 1.82, out: 1.78, top: 3.3 } };

export function buildTrackway(theme, lights, M, { z0, z1, ext = { [-1]: 6, [1]: 6 }, portals = false } = {}) {
  const half = theme.platform.width / 2;
  const group = new THREE.Group(); group.name = 'trackway';
  const B = new Builder();
  const put = (mat, geo, x, y, z, { vertical = false, tile = 2.4, cast = true } = {}) => { geo.translate(x, y, z); boxUV(geo, tile, [Math.random(), Math.random()], vertical); return B.add(geo, mat, { uv: 'keep', cast }); };
  const track = {};
  const plinthTop = TRACK.railTop - 0.172, bed = TRACK.bed;
  for (const s of [-1, 1]) {
    const e = ext[s] ?? 6, za = z0 - e, zb = z1 + e, LL = zb - za, zm = (za + zb) / 2;
    const xe = s * half, xc = xe + s * TRACK.centre, xw = xe + s * TRACK.wall;
    // platform edge: coping face and the dark recess under the platform
    put(M.concrete, new THREE.BoxGeometry(0.2, -bed + 0.3, z1 - z0), xe + s * 0.1, (bed - 0.3) / 2, (z0 + z1) / 2); // (from the door line out: under the platform floor its top lay in the floor's plane)
    put(M.voidBlack, new THREE.BoxGeometry(0.02, 0.5, z1 - z0), xe + s * 0.21, bed + 0.25, (z0 + z1) / 2, { cast: false });
    // track slab, plinths, rails (foot, web, head)
    put(M.concreteDark, new THREE.BoxGeometry(TRACK.wall - 0.2, 0.3, LL), xe + s * (0.2 + (TRACK.wall - 0.2) / 2), bed - 0.15, zm);
    for (const r of [-1, 1]) {
      const xr = xc + r * TRACK.gauge / 2;
      put(M.concrete, new THREE.BoxGeometry(0.5, plinthTop - bed, LL), xr, (plinthTop + bed) / 2, zm);
      put(M.rail, new THREE.BoxGeometry(0.15, 0.012, LL), xr, plinthTop + 0.006, zm);
      put(M.rail, new THREE.BoxGeometry(0.017, 0.11, LL), xr, plinthTop + 0.067, zm);
      put(M.rail, new THREE.BoxGeometry(0.072, 0.044, LL), xr, plinthTop + 0.144, zm); // (the polished running band sits on top of it)
      put(M.railHead, new THREE.BoxGeometry(0.066, 0.006, LL), xr, TRACK.railTop - 0.003, zm, { cast: false });
    }
    // far wall, roof slab, walkway ledge with a hand rail
    put(M.concrete, new THREE.BoxGeometry(0.3, TRACK.roof - bed + 0.3, LL), xw + s * 0.15, (TRACK.roof + bed) / 2, zm, { tile: 2.4 });
    put(M.concreteDark, new THREE.BoxGeometry(TRACK.wall + 0.4, 0.3, LL), xe + s * (TRACK.wall / 2), TRACK.roof + 0.15, zm);
    put(M.concrete, new THREE.BoxGeometry(0.65, 0.15, LL), xw - s * 0.325, -0.25, zm);
    put(M.voidMetal, new THREE.BoxGeometry(0.04, 0.04, LL), xw - s * 0.08, 0.85, zm);
    const tiers = [0.3, 0.75, 1.2, 2.6];
    for (let z = za + 0.6; z < zb; z += 2.4) {
      put(M.voidMetal, new THREE.BoxGeometry(0.04, 2.6, 0.04), xw - s * 0.02, 1.5, z);
      for (const ty of tiers) put(M.voidMetal, new THREE.BoxGeometry(0.32, 0.03, 0.03), xw - s * 0.18, ty, z, { cast: false }); // (thinner than the upright it crosses)
    }
    tiers.forEach((ty, ti) => {
      for (let c = 0; c < (ti === 3 ? 2 : 4); c++) {
        const g = new THREE.CylinderGeometry(0.018 + (c % 2) * 0.008, 0.018 + (c % 2) * 0.008, LL, 6); g.rotateX(Math.PI / 2);
        put(M.cable, g, xw - s * (0.07 + c * 0.065), ty + 0.035, zm, { cast: false });
      }
    });
    // rigid overhead conductor with hangers
    put(M.voidMetal, new THREE.BoxGeometry(0.11, 0.09, LL), xc, 3.55, zm);
    put(M.railHead, new THREE.BoxGeometry(0.014, 0.014, LL), xc, 3.5, zm, { cast: false });
    for (let z = za + 4; z < zb; z += 9) { put(M.voidMetal, new THREE.BoxGeometry(0.05, TRACK.roof - 3.6, 0.05), xc, (TRACK.roof + 3.6) / 2, z); put(M.voidMetal, new THREE.BoxGeometry(0.9, 0.06, 0.06), xc, TRACK.roof - 0.1, z); }
    // at the ends: a wall across the trackway with a tunnel mouth (ext 0) or a short dark tunnel closed off (ext > 0)
    if (portals) for (const end of [-1, 1]) {
      const ze = end > 0 ? z1 : z0, Mo = TRACK.mouth, mx0 = xc - s * Mo.in, mx1 = xc + s * Mo.out; // mouth across the track (game tunnel: wall to platform edge)
      const lo = Math.min(mx0, mx1), hi = Math.max(mx0, mx1), wx0 = Math.min(xe, xw + s * 0.3), wx1 = Math.max(xe, xw + s * 0.3);
      const wallY0 = bed - 0.3, wallY1 = TRACK.roof + 0.3;
      if (e === 0) {
        if (lo > wx0) put(M.concrete, new THREE.BoxGeometry(lo - wx0, wallY1 - wallY0, 0.4), (wx0 + lo) / 2, (wallY0 + wallY1) / 2, ze + end * 0.2);
        if (hi < wx1) put(M.concrete, new THREE.BoxGeometry(wx1 - hi, wallY1 - wallY0, 0.4), (hi + wx1) / 2, (wallY0 + wallY1) / 2, ze + end * 0.2);
        put(M.concrete, new THREE.BoxGeometry(wx1 - wx0, wallY1 - Mo.top, 0.4), (wx0 + wx1) / 2, (Mo.top + wallY1) / 2, ze + end * 0.2);
      } else {
        // stub tunnel: walls, roof, black cap at its far end
        const zs = ze + end * e / 2;
        put(M.concrete, new THREE.BoxGeometry(wx1 - wx0, wallY1 - Mo.top, 0.4), (wx0 + wx1) / 2, (Mo.top + wallY1) / 2, ze + end * 0.2);
        for (const xx of [lo - 0.15, hi + 0.15]) put(M.concreteDark, new THREE.BoxGeometry(0.3, Mo.top - wallY0, e - 0.02), xx, (Mo.top + wallY0) / 2, zs + end * 0.01); // (its near end inside the end wall, not in its face)
        if (lo - 0.3 > wx0) put(M.concrete, new THREE.BoxGeometry(lo - 0.3 - wx0, wallY1 - wallY0, 0.4), (wx0 + lo - 0.3) / 2, (wallY0 + wallY1) / 2, ze + end * 0.2);
        if (hi + 0.3 < wx1) put(M.concrete, new THREE.BoxGeometry(wx1 - hi - 0.3, wallY1 - wallY0, 0.4), (hi + 0.3 + wx1) / 2, (wallY0 + wallY1) / 2, ze + end * 0.2);
        put(M.concreteDark, new THREE.BoxGeometry(hi - lo + 0.6, 0.3, e - 0.02), (lo + hi) / 2, Mo.top + 0.15, zs + end * 0.01);
        put(M.voidBlack, new THREE.BoxGeometry(hi - lo + 0.6, Mo.top - wallY0, 0.2), (lo + hi) / 2, (Mo.top + wallY0) / 2, ze + end * (e - 0.1));
      }
    }
    track[s] = { centre: xc, railTop: TRACK.railTop, bed, anchor: new THREE.Object3D(), z0: za, z1: zb };
    track[s].anchor.position.set(xc, TRACK.railTop, (z0 + z1) / 2); track[s].anchor.name = 'trainSlot' + (s > 0 ? 'R' : 'L');
    group.add(track[s].anchor);
  }
  B.finish(group);
  // fastenings as one instanced mesh
  const clip = new THREE.BoxGeometry(0.34, 0.03, 0.16);
  const zr = (s) => [z0 - (ext[s] ?? 6), z1 + (ext[s] ?? 6)];
  let n = 0; for (const s of [-1, 1]) { const [a, b] = zr(s); n += Math.floor((b - a) / 0.65 + 1) * 2; }
  const fast = new THREE.InstancedMesh(clip, M.voidMetal, n); let k = 0; const mm = new THREE.Matrix4();
  for (const s of [-1, 1]) { const [a, b] = zr(s); for (const r of [-1, 1]) for (let z = a; z < b - 0.1 && k < n; z += 0.65) { mm.makeTranslation(s * half + s * TRACK.centre + r * TRACK.gauge / 2, plinthTop + 0.015, z); fast.setMatrixAt(k++, mm); } }
  fast.count = k; group.add(fast);
  // sparse work lights on the far walls (emissive, plus a red signal at one end)
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff3df').multiplyScalar(5) });
  const red = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff2010').multiplyScalar(6) });
  const LB = new Builder();
  for (const s of [-1, 1]) {
    const xw = s * (half + TRACK.wall) - s * 0.02;
    for (let z = z0 + 7; z < z1; z += 15) LB.add(new THREE.BoxGeometry(0.05, 0.08, 0.35).translate(xw, 3.0, z), lamp, { uv: 'keep', cast: false });
    LB.add(new THREE.SphereGeometry(0.05, 10, 8).translate(xw - s * 0.08, 0.9, s > 0 ? z0 + 1 : z1 - 1), red, { uv: 'keep', cast: false });
  }
  LB.finish(group);
  // the void is barely visible in the floor's reflection: keep it out of the mirror pass
  group.traverse((o) => { if (o.isMesh) o.layers.set(LAYER_NOMIRROR); });
  return { group, track };
}
