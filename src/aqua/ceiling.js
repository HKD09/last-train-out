// The slatted ceiling: metal baffles (instanced) with dark gaps and a dark void above, the LED strips set
// between them (one merged emitter mesh whose brightness follows the level texture), and what hangs from
// it: a direction sign, a departure display, CCTV domes, speakers and smoke detectors.
import * as THREE from 'three';
import { Builder } from '../builder.js';
import { boxUV } from './kitmats.js';
import * as SG from './signs.js';
import { emitterMaterial } from './shading.js';
import { LINE3, PALETTE } from './theme.js';

export function buildCeiling(theme, lights, M, { z0, z1, opening = null }) {
  const P = theme.platform, C = theme.ceiling, SL = C.slat, half = P.width / 2;
  const group = new THREE.Group(); group.name = 'ceiling';
  const B = new Builder();
  const put = (mat, geo, x, y, z, { cast = true, tile = 1 } = {}) => { geo.translate(x, y, z); boxUV(geo, tile, [Math.random(), Math.random()]); return B.add(geo, mat, { uv: 'keep', cast }); };
  const inner = half - 0.62, L = z1 - z0, zm = (z0 + z1) / 2;
  // slats
  let slats;
  if (SL.dir === 'across') {
    const n = Math.floor(L / SL.pitch); const geo = new THREE.BoxGeometry(inner * 2, SL.depth, SL.width);
    boxUV(geo, 1);
    slats = new THREE.InstancedMesh(geo, M.slat, n); const m = new THREE.Matrix4();
    // over a stair opening the slats stop either side of it
    const sideW = opening ? inner - opening.x : 0, short = [];
    let k = 0;
    for (let i = 0; i < n; i++) {
      const z = z0 + SL.pitch / 2 + i * SL.pitch;
      if (opening && z > opening.z0 && z < opening.z1) { short.push(z); continue; }
      m.makeTranslation(0, P.ceiling + SL.depth / 2, z); slats.setMatrixAt(k++, m);
    }
    slats.count = k;
    if (short.length) {
      const sg = new THREE.BoxGeometry(sideW, SL.depth, SL.width); boxUV(sg, 1);
      const ss = new THREE.InstancedMesh(sg, M.slat, short.length * 2); let j = 0;
      for (const z of short) for (const sx of [-1, 1]) { m.makeTranslation(sx * (opening.x + sideW / 2), P.ceiling + SL.depth / 2, z); ss.setMatrixAt(j++, m); }
      ss.receiveShadow = true; ss.name = 'slatsShort'; group.add(ss);
    }
  } else {
    const n = Math.floor((inner * 2) / SL.pitch); const geo = new THREE.BoxGeometry(SL.width, SL.depth, L);
    slats = new THREE.InstancedMesh(geo, M.slat, n); const m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) { m.makeTranslation(-inner + SL.pitch / 2 + i * SL.pitch, P.ceiling + SL.depth / 2, zm); slats.setMatrixAt(i, m); }
  }
  slats.castShadow = false; slats.receiveShadow = true; slats.name = 'slats'; group.add(slats);
  // edge trims along the slat field
  for (const s of [-1, 1]) put(M.steel, new THREE.BoxGeometry(0.03, SL.depth + 0.02, L), s * (inner + 0.015), P.ceiling + SL.depth / 2, zm);
  // strips
  const emit = emitterMaterial(lights, theme.light.color, theme.light.emit ?? theme.light.radiance, lights.across ? 'across' : 'cove', lights.across ? undefined : 0);
  const S = C.strips, w = S.width;
  if (lights.across) {
    const A = lights.across;
    for (let k = 0; k < A.count; k++) {
      const z = A.zStart + k * A.pitch;
      const cut = opening && z > opening.z0 - 0.1 && z < opening.z1 + 0.1 ? opening.x + 0.05 : 0;
      for (const s of [-1, 1]) {
        const lane = (k + (s > 0 ? 1 : 0)) % 2 === 0 ? A.lanes[0] : A.lanes[1]; // staggered: alternate lanes along the hall and across it
        const x0 = Math.max(lane[0], cut), x1 = lane[1]; if (x1 - x0 < 0.3) continue;
        const len = x1 - x0, xc = s * (x0 + len / 2);
        B.add(new THREE.BoxGeometry(len, 0.012, w).translate(xc, A.y + 0.006, z), emit, { uv: 'keep', cast: false });
        put(M.housing, new THREE.BoxGeometry(len + 0.04, 0.05, w + 0.016), xc, A.y + 0.012 + 0.025, z, { cast: false });
      }
    }
  } else {
    lights.along.filter((r) => r.kind === 'main').forEach((r, i) => {
      const m = emitterMaterial(lights, theme.light.color, theme.light.emit ?? theme.light.radiance, 'cove', lights.along.indexOf(r));
      B.add(new THREE.BoxGeometry(w, 0.012, L).translate(r.x, r.y + 0.006, zm), m, { uv: 'keep', cast: false });
    });
  }
  // the void above: black soffit, a few ducts and cable trays, barely visible through the gaps
  const vy = C.voidY;
  // pieces along z, skipping the stair opening (if any): [za, zb] runs
  const runs = opening ? [[z0, opening.z0], [opening.z1, z1]].filter(([a, b]) => b - a > 0.05) : [[z0, z1]];
  for (const [a, b] of runs) {
    const l = b - a, c = (a + b) / 2;
    put(M.ceilVoid, new THREE.BoxGeometry(P.width + 0.2, 0.05, l), 0, vy + 0.025, c, { cast: false });
    for (const [x, w2, h] of [[-3.2, 1.4, 0.45], [2.6, 1.1, 0.4]]) put(M.ceilVoid, new THREE.BoxGeometry(w2, h, l), x, vy - h / 2, c, { cast: false });
    for (const x of [-0.9, 0.9]) put(M.ceilVoid, new THREE.BoxGeometry(0.4, 0.06, l), x, vy - 0.55, c, { cast: false });
  }
  if (opening) for (const sx of [-1, 1]) { const w2 = half - opening.x + 0.1; put(M.ceilVoid, new THREE.BoxGeometry(w2, 0.05, opening.z1 - opening.z0), sx * (half - w2 / 2 + 0.1), vy + 0.025, (opening.z0 + opening.z1) / 2, { cast: false }); }
  // smoke detectors and ceiling speakers on the slats
  for (let z = z0 + 3; z < z1; z += 6) {
    if (opening && z > opening.z0 - 3.5 && z < opening.z1 + 0.5) continue;
    for (const x of [-2.2, 2.2]) put(M.plastic, new THREE.CylinderGeometry(0.055, 0.06, 0.04, 16), x, P.ceiling - 0.02, z + (x > 0 ? 1.5 : 0));
    put(M.plastic, new THREE.CylinderGeometry(0.11, 0.11, 0.02, 20), 0, P.ceiling - 0.01, z + 3);
    put(M.signBlack, new THREE.CylinderGeometry(0.085, 0.085, 0.004, 20), 0, P.ceiling - 0.022, z + 3, { cast: false });
  }
  // CCTV domes on short stems
  for (const [x, z] of [[-3.0, z0 + 6], [3.0, z0 + 9], [-3.0, z1 - 8], [3.0, z1 - 4]]) {
    put(M.plastic, new THREE.CylinderGeometry(0.02, 0.02, 0.22, 8), x, P.ceiling - 0.11, z);
    put(M.plastic, new THREE.CylinderGeometry(0.09, 0.09, 0.04, 20), x, P.ceiling - 0.24, z);
    const d = new THREE.SphereGeometry(0.075, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2); put(M.dome, d, x, P.ceiling - 0.26, z);
  }
  // hanging signs, both faces, on rods: an exit sign and a two-platform sign beside it (as at Mahalaxmi),
  // and the departure display. Each is its own group (local origin at its centre) so it can break and fall.
  const hangers = [];
  const hang = (kind, tw, th, depth, x, y, z, fr, bk, rods, glow = 0.5) => {
    const g = new THREE.Group(); g.position.set(x, y + th / 2, z); g.name = kind;
    const HB = new Builder();
    HB.add(boxUV(new THREE.BoxGeometry(tw + 0.04, th + 0.04, depth), 1), M.signBlack, { uv: 'keep' });
    const fm = fr.isMaterial ? fr : M.sign(fr, { glow, rough: 0.3 }), bm = bk.isMaterial ? bk : M.sign(bk, { glow, rough: 0.3 });
    HB.add(new THREE.PlaneGeometry(tw, th).translate(0, 0, depth / 2 + 0.0005), fm, { uv: 'keep' });
    HB.add(new THREE.PlaneGeometry(tw, th).rotateY(Math.PI).translate(0, 0, -depth / 2 - 0.0005), bm, { uv: 'keep' });
    const rodL = vy - y - th;
    for (const rx of rods) HB.add(new THREE.CylinderGeometry(0.012, 0.012, rodL, 8).translate(rx, th / 2 + rodL / 2, 0), M.steelDark, { uv: 'keep' });
    HB.finish(g); group.add(g);
    const h = { kind, group: g, half: new THREE.Vector3(tw / 2 + 0.02, th / 2 + 0.02, depth / 2), mats: [fm, bm], x, y: y + th / 2, z, w: tw, h: th };
    hangers.push(h); return h;
  };
  const ds = hang('sign', 3.6, 0.44, 0.09, 0.95, 2.42, zm + 13.2, SG.platformSign(theme, 1), SG.platformSign(theme, -1), [-1.4, 1.4]);
  const ex = hang('sign', 1.68, 0.44, 0.09, -3.35, 2.42, zm + 13.2, SG.exitSign(1), SG.exitSign(-1), [-0.6, 0.6]);
  // departure display: dot-matrix faces drawn once per text (both languages), swapped every few seconds
  const dd = { z: zm + 9.6, x: -2.5, y: 2.5, w: 1.6, h: 0.4 };
  const R = theme.sides.right, Lf = theme.sides.left, amber = PALETTE.amber, gr = PALETTE.ledGreen;
  const defaultRows = (side, mr, mins) => [
    { dest: LINE3[side.to][mr ? 0 : 1], mr, cars: 8, time: ':' + String(mins[0]).padStart(2, '0'), color: amber },
    { dest: LINE3[side.to][mr ? 0 : 1], mr, cars: 8, time: ':' + String(mins[1]).padStart(2, '0'), color: gr },
  ];
  let faces = [[R, [2, 9]], [Lf, [3, 10]]].map(([side, m]) => [SG.departureDisplay(defaultRows(side, true, m)), SG.departureDisplay(defaultRows(side, false, m))]);
  const dmat = faces.map((f) => new THREE.MeshBasicMaterial({ map: f[0], color: new THREE.Color(1, 1, 1).multiplyScalar(2.2), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 })); // (in front of the box face it lies on)
  for (const m of dmat) m.userData.finish = 'screen';
  const disp = hang('board', dd.w, dd.h, 0.16, dd.x, dd.y, dd.z, dmat[0], dmat[1], [-0.6, 0.6]);
  let dead = false, lang = 0, acc = 0;
  // rows for the front face (platform 1 side) and back face, each in Marathi and English, in departureDisplay's format
  const setDisplay = (rowsMrF, rowsEnF, rowsMrB, rowsEnB) => {
    if (dead) return;
    for (const f of faces) for (const t of f) t.dispose();
    faces = [[SG.departureDisplay(rowsMrF), SG.departureDisplay(rowsEnF)], [SG.departureDisplay(rowsMrB), SG.departureDisplay(rowsEnB)]];
    dmat.forEach((m, i) => { m.map = faces[i][lang]; });
  };
  disp.onBreak = () => { dead = true; for (const m of dmat) m.color.setScalar(0.02); };
  for (const h of [ds, ex]) h.onBreak = () => { for (const m of h.mats) { m.emissive.setScalar(0.004); m.color.setScalar(0.35); } };
  B.finish(group);
  const update = (dt) => { acc += dt; if (acc > 6) { acc = 0; lang ^= 1; if (!dead) dmat.forEach((m, i) => { m.map = faces[i][lang]; }); } };
  return { group, slats, update, items: { sign: ds, exit: ex, display: dd }, hangers, setDisplay, emit, get textures() { return faces.flat(); } };
}
