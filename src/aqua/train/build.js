// Builds the train's geometry: every static piece goes into material bins (merged per material across all cars,
// so the whole train is a few dozen draw calls); moving and breakable pieces (door leaves, panes, straps, wheels) are
// returned as instance lists. Also returns the seats, the collision solids per car and the list of known surfaces.
// Everything is built car-local (x from the car's centre line, z from its centre) and moved into the train's frame.
import * as THREE from 'three';
import { Builder } from '../../builder.js';
import * as D from './dims.js';
import { Bins, flatPanel, band, ring, loft, tube, rrPts, rectPts, mirrorX, flipFaces, box, cyl, boxUV, V } from './geo.js';
import { NOSE_UV } from './art.js';

const { HALF_L, HALF_W, INNER, CEIL, DOOR_W, DOOR_H, LEAF_W, LEAF_H, LEAF_X, LEAF_T, SILL_X, TEAL_Y, ROOF_Y, STRIP, RAIL_Y, RAILS_X } = D;
const DW2 = DOOR_W / 2, PIL = 0.26, PIL_X = 1.2; // door pillar width along the car, its aisle face
const NOSE_START = HALF_L - 0.75;
export const NUMBER_ROWS = ['03A1', '03A2', '03T1', '03T2', '03B1', '03B2'];
// map a decal's 0..1 UVs into its atlas cell
export function cellUV(g, r) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, r[0] + uv.getX(i) * (r[2] - r[0]), r[1] + uv.getY(i) * (r[3] - r[1])); return g; }
// paint colours (sRGB) and roughness/metalness multipliers for the vertex-coloured materials
export const C = {
  white: 0xece6de, ceil: 0xe6e3de, seam: 0xb8b5b0, reveal: 0xd4d2ce, teal: 0x40bbb0, tealDark: 0x2a9a91, grey: 0x9aa0a3, greyDark: 0x5c6164, black: 0x151617, rubber: 0x111213,
  yellow: 0xf2c21b, red: 0xb3161b, leaf: 0x5b6466, cab: 0x2a2d30, consoleTop: 0x3a3e42,
  xTeal: 0x2bb7b3, xRoof: 0x44484b, xUnder: 0x2b2e30, xUnder2: 0x3d4245, xBox: 0xb9bdbe, xBlack: 0x0c0d0e, xYellow: 0xe6b81e,
};
const RM = { paint: [0.55, 0], gloss: [0.3, 0], rubber: [0.75, 0], metal: [0.5, 0.75], blackGloss: [0.12, 0], teal: [0.32, 0], tealX: [0.26, 0], roof: [0.7, 0.35], under: [0.8, 0.3] };

// -------------------------------------------------------------------------------------------- helpers
const xPlane = (x) => (u, v) => [x, v, u];          // a side wall: u = z, v = y
const zPlane = (z) => (u, v) => [u, v, z];          // an end wall: u = x, v = y
const winOutline = (w, grow = 0) => rrPts(w.z, (w.y0 + w.y1) / 2, w.w + grow * 2, w.y1 - w.y0 + grow * 2, (w.r ?? D.WIN.r) + grow, 5);
function curve(points, t) { // piecewise linear table [[t, v], ...]
  if (t <= points[0][0]) return points[0][1];
  for (let i = 0; i < points.length - 1; i++) { const [a, va] = points[i], [b, vb] = points[i + 1]; if (t <= b) return va + (vb - va) * (t - a) / (b - a); }
  return points[points.length - 1][1];
}
// the body's top (roof surface) at |x|
function roofAt(x) { const P = D.PROFILE_HIGH; x = Math.abs(x); if (x >= HALF_W) return TEAL_Y; for (let i = 0; i < P.length - 1; i++) { const [xa, ya] = P[i], [xb, yb] = P[i + 1]; if (x <= xa && x >= xb) return ya + (yb - ya) * (x - xa) / (xb - xa); } return ROOF_Y; }
function hwAt(y) { if (y < -0.24) return 1.40 - (-0.24 - y) * 0.15; return D.halfWidthAt(y); }

// -------------------------------------------------------------------------------------------- the whole train
export function buildTrainGeometry(art) {
  const bins = new Bins();
  const out = { bins, cars: [], leaves: [], panes: [], straps: [], seats: [], wheels: [], panels: [], displays: [], endDisplays: [], leafDecals: [], lamps: [], solids: [], numberRows: NUMBER_ROWS };
  for (const car of D.CARS) {
    const mark = bins.mark();
    const S = new Builder(); // collision solids, car-local
    const ctx = { car, bins, S, out, cab: car.cab, ci: car.index, cells: art.cells };
    exterior(ctx, art); nose(ctx); underframe(ctx); roof(ctx); interior(ctx, art);
    bins.transformSince(mark, new THREE.Matrix4().makeTranslation(D.TX, 0, car.cz));
    out.cars.push({ index: car.index, cz: car.cz, cab: car.cab, layout: car, solidsB: S });
  }
  gangways(bins, art.cells);
  return out;
}

// -------------------------------------------------------------------------------------------- outside: skin, doors, windows
function exterior(ctx, art) {
  const { car, bins, S, out, cab, ci } = ctx;
  const zA = cab === -1 ? -NOSE_START : -HALF_L, zB = cab === 1 ? NOSE_START : HALF_L;
  const doors = car.doors, wins = car.windows;
  // z-segments of the flat skin between door openings
  const segs = []; let z = zA; for (const d of doors) { segs.push([z, d - DW2]); z = d + DW2; } segs.push([z, zB]);
  for (const s of [1, -1]) {
    const geos = { steel: [], black: [], teal: [], roof: [] };
    for (const [a, b] of segs) {
      const holes = wins.filter((w) => w.z > a && w.z < b).map((w) => winOutline(w));
      geos.steel.push(flatPanel(rectPts(a, 0.16, b, TEAL_Y), holes, xPlane(HALF_W), [1, 0, 0], { uv: (u, v) => [u / 1.2, v / 1.2] }));
      geos.steel.push(loft(D.PROFILE_LOW.slice(3), a, b)); // floor level to the flat part (cut at the doors)
    }
    geos.steel.push(loft(D.PROFILE_LOW.slice(0, 4), zA, zB)); // solebar to floor level, whole length
    for (const d of doors) {
      geos.steel.push(flatPanel(rectPts(d - DW2, DOOR_H, d + DW2, TEAL_Y), [], xPlane(HALF_W), [1, 0, 0], { uv: (u, v) => [u / 1.2, v / 1.2] }));
      // black frame round the opening, jambs and head (outer lip), the step plate under the sill
      for (const e of [-1, 1]) geos.black.push(box(0.006, DOOR_H + 0.03, 0.028, HALF_W + 0.002, DOOR_H / 2 + 0.01, d + e * (DW2 + 0.012)));
      geos.black.push(box(0.006, 0.028, DOOR_W + 0.05, HALF_W + 0.002, DOOR_H + 0.012, d));
      for (const e of [-1, 1]) geos.black.push(flatPanel(rectPts(1.5, 0, HALF_W, DOOR_H), [], (u, v) => [u, v, d + e * DW2], [0, 0, -e]));
      geos.black.push(flatPanel(rectPts(1.5, d - DW2, HALF_W, d + DW2), [], (u, v) => [u, DOOR_H, v], [0, -1, 0]));
      geos.black.push(box(0.07, 0.17, DOOR_W + 0.04, 1.435, -0.115, d));
      for (let k = 0; k < 4; k++) geos.black.push(box(0.012, 0.012, DOOR_W, 1.471, -0.05 - k * 0.035, d));
    }
    // windows: rubber reveal from the skin to the glass, a gasket ring on the skin
    for (const w of wins) {
      const o = winOutline(w);
      geos.black.push(band(o, HALF_W, 1.44, (u, v, dd) => [dd, v, u]));
      geos.black.push(ring(o, winOutline(w, -0.028), xPlane(HALF_W + 0.002), [1, 0, 0]));
    }
    // teal band and roof (upper profile), cut where the nose shell takes over
    geos.teal.push(loft(D.PROFILE_HIGH.slice(0, 4), zA, zB));
    const rp = D.PROFILE_HIGH.slice(3); // roof from the band to the crown (this side)
    geos.roof.push(loft(rp, zA, zB));
    const put = (key, list, color, rm) => { for (const g of list) { if (s < 0) mirrorX(g); bins.add(key, g, { color, rough: rm[0], metal: rm[1] }); } };
    put('xSteel', geos.steel, 0xffffff, [1, 1]); put('xPaint', geos.black, C.xBlack, RM.rubber); put('xPaint', geos.teal, C.xTeal, RM.tealX); put('xPaint', geos.roof, C.xRoof, RM.roof);
    // panels (known surfaces) for the skin, one per bay
    segs.forEach(([a, b], k) => out.panels.push({ car: ci, side: s, kind: 'skin', surf: 'metal', mat: 'stainless', o: [s * HALF_W, 0.16, a], u: [0, 0, 1], v: [0, 1, 0], uLen: b - a, vLen: TEAL_Y - 0.16, n: [s, 0, 0], bay: k }));
    // solids: the side wall (bullets from either face), above the doors, the roof
    for (const [a, b] of segs) {
      const ws = wins.filter((w) => w.z > a && w.z < b).sort((p, q) => p.z - q.z);
      S.solidBox('metal', HALF_W - INNER, D.WIN.y0, b - a, s * (INNER + HALF_W) / 2, D.WIN.y0 / 2, (a + b) / 2);
      S.solidBox('metal', HALF_W - INNER, 2.5 - D.WIN.y1, b - a, s * (INNER + HALF_W) / 2, (2.5 + D.WIN.y1) / 2, (a + b) / 2);
      let zz = a; for (const w of ws) { if (w.z - w.w / 2 > zz + 0.01) S.solidBox('metal', HALF_W - INNER, D.WIN.y1 - D.WIN.y0, w.z - w.w / 2 - zz, s * (INNER + HALF_W) / 2, (D.WIN.y0 + D.WIN.y1) / 2, (zz + w.z - w.w / 2) / 2); zz = w.z + w.w / 2; }
      if (b > zz + 0.01) S.solidBox('metal', HALF_W - INNER, D.WIN.y1 - D.WIN.y0, b - zz, s * (INNER + HALF_W) / 2, (D.WIN.y0 + D.WIN.y1) / 2, (zz + b) / 2);
    }
    for (const d of doors) S.solidBox('metal', HALF_W - INNER, 2.5 - DOOR_H, DOOR_W, s * (INNER + HALF_W) / 2, (2.5 + DOOR_H) / 2, d);
    // the panes of the body-side windows
    wins.forEach((w, i) => addPane(out, { kind: w.kind === 'cab' ? 'cab' : 'window', car: ci, side: s, i, x: s * 1.465, y: (w.y0 + w.y1) / 2, z: w.z, w: w.w - 0.02, h: w.y1 - w.y0 - 0.02, r: (w.r ?? D.WIN.r) - 0.01, n: [s, 0, 0], S }));
    // car number on the teal band near each end, and the driving car's livery panel
    const label = ['03', '03', '03'][ci] + ['A', 'T', 'B'][ci] + (s > 0 ? '1' : '2');
    for (const e of (cab ? [cab] : [-1, 1])) {
      const zc = e * (cab ? NOSE_START - 0.45 : HALF_L - 0.8), u0 = 0, v0 = 1 - (out.numberRows.indexOf(label) + 1) / out.numberRows.length, v1 = v0 + 1 / out.numberRows.length;
      // the band leans in a little above TEAL_Y: a quad tilted to match
      const y0 = 2.07, y1 = 2.25, x0 = D.halfWidthAt(y0) + 0.003, x1 = D.halfWidthAt(y1) + 0.003, hw = 0.32;
      const zl = s > 0 ? [zc + hw, zc - hw] : [zc - hw, zc + hw]; // text reads left to right seen from outside
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([s * x0, y0, zl[0], s * x0, y0, zl[1], s * x1, y1, zl[1], s * x1, y1, zl[0]], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([u0, v0, 1, v0, 1, v1, u0, v1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
      bins.add('xNumber', g);
    }
    if (cab) livery(ctx, s, art);
  }
  // non-cab ends: the end plates round the gangway opening
  for (const e of [-1, 1]) {
    if (e === cab) continue;
    const ze = e * HALF_L, outline = bodyOutline();
    const g = flatPanel(outline, [rectPts(-0.82, 0.0, 0.82, 1.98)], zPlane(ze), [0, 0, e], { uv: (u, v) => [u / 1.2, v / 1.2] });
    bins.add('xSteel', g);
    out.panels.push({ car: ci, side: 0, kind: 'end', surf: 'metal', mat: 'stainless', o: [-HALF_W, -0.24, ze], u: [1, 0, 0], v: [0, 1, 0], uLen: 2 * HALF_W, vLen: ROOF_Y + 0.24, n: [0, 0, e] });
  }
}
// the cross-section outline (closed, both sides), from the solebar round the roof
export function bodyOutline() {
  const right = [...D.PROFILE_LOW, ...D.PROFILE_HIGH.slice(0, -1)];
  const pts = right.map(([x, y]) => [x, y]); pts.push([0, ROOF_Y]);
  for (let i = right.length - 1; i >= 0; i--) pts.push([-right[i][0], right[i][1]]);
  return pts;
}

// the driving car's beige panel (an overlay 3 mm proud of the steel, alpha-tested), cab window cut out of it
function livery(ctx, s, art) {
  const { car, bins } = ctx, cab = car.cab;
  const lastDoor = cab > 0 ? car.doors[3] : car.doors[0];
  const zInner = lastDoor + cab * (DW2 + 0.035), zOuter = cab * NOSE_START;
  const len = Math.abs(zOuter - zInner), y0 = 0.16, y1 = TEAL_Y;
  // u runs from the inner end (fade) to the cab; on each side choose the z direction so it reads the same way
  const zAt = (u) => zInner + cab * u;
  const g = new THREE.BufferGeometry(), x = s * (HALF_W + 0.003);
  g.setAttribute('position', new THREE.Float32BufferAttribute([x, y0, zAt(0), x, y0, zAt(len), x, y1, zAt(len), x, y1, zAt(0)], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  const facePlus = (s * cab) > 0; // winding so the face points outward
  g.setIndex(facePlus ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
  if (g.attributes.normal.getX(0) * s < 0) flipFaces(g);
  bins.add('xLivery', g);
}

// -------------------------------------------------------------------------------------------- the nose (driving cars)
// A cheek (the body side running on, teal) and a front cap: a height field over the cross-section that rolls back
// to the sides and the roof with a corner radius. Depth profile T(y) = how far the face stands ahead of NOSE_START.
const T_OF_Y = [[-0.62, 1.0], [-0.3, 1.12], [0.2, 1.14], [0.8, 1.13], [1.2, 1.1], [1.7, 1.0], [2.2, 0.87], [2.55, 0.64], [2.8, 0.36], [2.95, 0.0]];
export function noseDepth(y) { return curve(T_OF_Y, y); }
function noseZ(x, y) {
  const T = noseDepth(y), R = Math.min(0.34, T), hw = hwAt(y), dh = hw - Math.abs(x), dv = roofAt(x) - y, d = Math.max(0, Math.min(dh, dv));
  const zc = NOSE_START + T - R, k = Math.min(1, d / Math.max(R, 1e-3));
  return zc + R * Math.sqrt(1 - (1 - k) * (1 - k));
}
function nose(ctx) {
  const { car, bins, S, out, cab, ci } = ctx; if (!cab) return;
  const NY = 40, NX = 30, y0 = -0.62, yTop = ROOF_Y;
  const pos = [], uv = [], idx = [];
  const U = NOSE_UV;
  for (let j = 0; j <= NY; j++) {
    const v = j / NY, y = y0 + (yTop - y0) * (1 - Math.pow(1 - v, 1.15));
    const hw = Math.max(0, hwAt(y) - 0.0005);
    for (let i = 0; i <= NX; i++) {
      const t = i / NX * 2 - 1, x = hw * Math.sin(t * Math.PI / 2), z = noseZ(x, y);
      pos.push(x, y, z); uv.push((x - U.x0) / (U.x1 - U.x0), (y - U.y0) / (U.y1 - U.y0));
    }
  }
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i, b = a + 1, c = a + NX + 1, d = c + 1; idx.push(a, b, d, a, d, c); }
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  if (g.attributes.normal.getZ(Math.floor(NY / 2) * (NX + 1) + NX / 2) < 0) flipFaces(g);
  // cheeks: from NOSE_START to where the cap starts, following the profile
  const cheeks = [];
  for (const s of [-1, 1]) {
    const p = [], u2 = [], ix = []; const n = 24;
    for (let j = 0; j <= n; j++) { const y = y0 + (yTop - 0.4 - y0) * j / n, x = s * hwAt(y), z1 = noseZ(s * (hwAt(y) - 0.0005), y); for (const zz of [NOSE_START - 0.002, z1]) { p.push(x, y, zz); u2.push(0.012, 0.5); } }
    for (let j = 0; j < n; j++) { const a = j * 2; ix.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); cg.setAttribute('uv', new THREE.Float32BufferAttribute(u2, 2)); cg.setIndex(ix); cg.computeVertexNormals();
    if (cg.attributes.normal.getX(4) * s < 0) flipFaces(cg);
    cheeks.push(cg);
  }
  // underside plate of the skirt
  const under = flatPanel([[-hwAt(y0), NOSE_START], [hwAt(y0), NOSE_START], [hwAt(y0), noseZ(hwAt(y0) - 0.01, y0)], [0, noseZ(0, y0)], [-hwAt(y0), noseZ(-hwAt(y0) + 0.01, y0)]], [], (u, v) => [u, y0, v], [0, -1, 0]);
  const list = [g, ...cheeks];
  const extra = [];
  // windscreen (a pane), destination display, lamps, coupler, wipers
  const wsY0 = 1.22, wsY1 = 2.24, wsX = 0.66;
  const za = noseZ(0, wsY0) + 0.004, zb = noseZ(0, wsY1) + 0.004, ang = Math.atan2(zb - za, wsY1 - wsY0);
  addPane(out, { kind: 'windscreen', car: ci, side: 0, i: 0, x: 0, y: (wsY0 + wsY1) / 2, z: cab * (za + zb) / 2, w: 2 * wsX, h: Math.hypot(zb - za, wsY1 - wsY0), r: 0.1, n: [0, -Math.sin(ang), cab * Math.cos(ang)], tilt: ang, S, cab });
  const dY0 = 2.45, dY1 = 2.63, dza = noseZ(0, dY0) + 0.006, dzb = noseZ(0, dY1) + 0.006;
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.Float32BufferAttribute([-0.55, dY0, dza, 0.55, dY0, dza, 0.55, dY1, dzb, -0.55, dY1, dzb], 3)); dg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); dg.setIndex([0, 1, 2, 0, 2, 3]); dg.computeVertexNormals();
  extra.push(['xDest', dg]);
  for (const s of [-1, 1]) { // headlight units: glass dome and two lamp elements (head in the middle, tail ring)
    const lx = s * 1.12, ly = 0.42, lz = noseZ(lx, ly), nz = 0;
    const dx = noseZ(lx + 0.01, ly) - noseZ(lx - 0.01, ly); const n = new THREE.Vector3(-dx / 0.02, 0, 1).normalize(); void nz;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n), m = new THREE.Matrix4().compose(new THREE.Vector3(lx, ly, lz), q, new THREE.Vector3(1, 1, 1));
    const head = new THREE.CircleGeometry(0.072, 20).translate(0, 0, 0.022).applyMatrix4(m), tail = new THREE.RingGeometry(0.088, 0.112, 24).translate(0, 0, 0.02).applyMatrix4(m);
    out.lamps.push({ car: ci, head, tail });
    const lens = new THREE.CylinderGeometry(0.13, 0.135, 0.03, 24); lens.rotateX(Math.PI / 2); lens.translate(0, 0, 0.004); lens.applyMatrix4(m); // dark lamp housing, the lamps sit just proud of it
    extra.push(['xGlassLamp', lens]);
  }
  for (const s of [-1, 1]) extra.push(['xPaintBlack', box(0.02, 0.62, 0.015, s * 0.36, 1.62, noseZ(0, 1.62) + 0.02).applyMatrix4(new THREE.Matrix4().makeRotationZ(s * 0.35))]); // wipers (parked)
  // coupler and anticlimber below the face
  const tip = noseZ(0, -0.3);
  extra.push(['xUnder', box(0.36, 0.3, 0.55, 0, -0.48, tip + 0.12)], ['xUnder', cyl(0.11, 0.11, 0.25, 0, -0.48, tip + 0.45, { rx: Math.PI / 2 })], ['xUnder', box(0.5, 0.22, 0.12, 0, -0.48, tip + 0.6)]);
  // cab interior: console, seat, back wall of the cab (the partition), floor, ceiling
  const P = car.part;
  extra.push(['iCab', box(2.5, 0.9, 0.55, 0, 0.45, NOSE_START + 0.42)], ['iCabTop', box(2.4, 0.06, 0.6, 0, 0.93, NOSE_START + 0.35)], ['iCab', box(0.5, 0.45, 0.5, 0.45, 0.25, P + 0.75)], ['iCab', box(0.5, 0.55, 0.08, 0.45, 0.75, P + 0.5)]);
  extra.push(['iCab', box(2.6, 0.02, NOSE_START + 0.5 - P, 0, -0.01, (P + NOSE_START + 0.5) / 2)], ['iCab', box(2.6, 0.03, NOSE_START + 0.2 - P, 0, CEIL + 0.02, (P + NOSE_START + 0.2) / 2)]);
  for (const s of [-1, 1]) extra.push(['iCab', box(0.04, CEIL, NOSE_START + 0.4 - P, s * 1.36, CEIL / 2, (P + NOSE_START + 0.4) / 2)]);
  for (let k = 0; k < 6; k++) extra.push(['iLedP', box(0.03, 0.012, 0.02, -0.6 + k * 0.22, 0.97, NOSE_START + 0.2)]);
  // mirror for the rear car (cab at -z)
  const fix = (geo) => { if (cab < 0) { geo.applyMatrix4(new THREE.Matrix4().makeScale(1, 1, -1)); const ix = geo.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } } return geo; };
  for (const geo of list) bins.add('xNose', fix(geo));
  bins.add('xPaint', fix(under), { color: C.xUnder, rough: RM.under[0], metal: RM.under[1] });
  for (const [k, geo] of extra) {
    if (!geo.index) geo.setIndex([...Array(geo.attributes.position.count).keys()]);
    const key = k === 'xUnder' ? 'xPaint' : k === 'xPaintBlack' ? 'xPaint' : k === 'xGlassLamp' ? 'xPaint' : k === 'iCab' || k === 'iCabTop' || k === 'iLedP' ? 'iPaint' : k;
    const color = k === 'xUnder' ? C.xUnder : k === 'xPaintBlack' || k === 'xGlassLamp' ? C.xBlack : k === 'iCab' ? C.cab : k === 'iCabTop' ? C.consoleTop : k === 'iLedP' ? 0x2fd36a : 0xffffff;
    const rm = k === 'xGlassLamp' ? RM.blackGloss : k === 'xUnder' ? RM.under : k.startsWith('iCab') ? [0.6, 0.1] : k === 'iLedP' ? [0.3, 0] : RM.rubber;
    bins.add(key, fix(geo), { color, rough: rm[0], metal: rm[1] });
  }
  for (const l of out.lamps) if (l.car === ci && !l.fixed) { fix(l.head); fix(l.tail); l.fixed = true; }
  // solids for the nose
  S.solidBox('metal', 2 * HALF_W, 3.1, HALF_L + D.NOSE - NOSE_START, 0, 1.2, cab * (NOSE_START + HALF_L + D.NOSE) / 2);
  out.panels.push({ car: ci, side: 0, kind: 'nose', surf: 'metal', mat: 'painted', o: [-HALF_W, -0.62, cab * (HALF_L + 0.2)], u: [1, 0, 0], v: [0, 1, 0], uLen: 2 * HALF_W, vLen: 3.5, n: [0, 0, cab] });
}

// -------------------------------------------------------------------------------------------- underframe and bogies
function underframe(ctx) {
  const { car, bins, S, out, ci } = ctx;
  const P = (g, color = C.xUnder, rm = RM.under) => bins.add('xPaint', g, { color, rough: rm[0], metal: rm[1] });
  const zA = car.cab === -1 ? -NOSE_START : -HALF_L, zB = car.cab === 1 ? NOSE_START : HALF_L;
  P(box(2.78, 0.1, zB - zA, 0, -0.29, (zA + zB) / 2));
  // equipment cases between the bogies, different on each side, ribs and handles on the faces
  const cases = { [1]: [[-6.2, -3.3, 0.5, 0.45], [-3.0, -0.6, 0.42, 0.38], [-0.3, 2.4, 0.5, 0.5], [2.8, 5.9, 0.46, 0.42]], [-1]: [[-6.0, -4.2, 0.4, 0.4], [-3.9, -0.4, 0.5, 0.48], [0.1, 3.2, 0.44, 0.4], [3.5, 6.1, 0.5, 0.46]] };
  for (const s of [-1, 1]) for (const [a, b, dep, h] of cases[s]) {
    const x0 = 0.32, x1 = 1.32, xc = s * (x0 + x1) / 2;
    P(box(x1 - x0, h, b - a, xc, -0.34 - h / 2, (a + b) / 2), C.xUnder2, RM.under);
    for (let z = a + 0.25; z < b - 0.1; z += 0.5) P(box(0.02, h * 0.8, 0.03, s * (x1 + 0.01), -0.34 - h / 2, z), C.xUnder, RM.under);
    P(box(0.015, 0.05, 0.25, s * (x1 + 0.012), -0.34 - h * 0.25, (a + b) / 2), C.xYellow, RM.paint);
    void dep;
  }
  // cable conduits along the underframe
  for (const s of [-1, 1]) P(tube([V(s * 0.25, -0.4, zA + 1), V(s * 0.25, -0.4, zB - 1)], 0.03, { radial: 6, caps: false }), 0x1a1b1c, RM.rubber);
  // bogies: frames, transoms, springs, air springs, axleboxes, brake units; wheelsets are instances (they turn)
  for (const bz of [-D.BOGIE_Z, D.BOGIE_Z]) {
    for (const s of [-1, 1]) {
      const fx = s * 1.02;
      P(box(0.14, 0.24, 2.0, fx, -0.5, bz)); // side frame
      for (const e of [-1, 1]) {
        P(box(0.14, 0.16, 0.45, fx, -0.44, bz + e * 1.15)); P(box(0.18, 0.22, 0.26, fx, -0.5, bz + e * D.AXLE)); // ends and axleboxes
        P(cyl(0.07, 0.07, 0.16, fx, -0.32, bz + e * D.AXLE, { seg: 10 }), 0x5a5f62); // primary springs
        P(box(0.24, 0.22, 0.18, s * 0.6, -0.55, bz + e * (D.AXLE - 0.42)), 0x3a3d40); // brake units
      }
      P(cyl(0.21, 0.23, 0.18, s * 0.95, -0.3, bz, { seg: 16 }), 0x18191a, RM.rubber); // air springs
      P(box(0.08, 0.08, 0.6, s * 1.22, -0.36, bz + 0.5, { }), 0x26292b); // yaw damper
    }
    P(box(2.0, 0.22, 0.46, 0, -0.5, bz)); // transom
    for (const e of [-1, 1]) out.wheels.push({ car: ci, z: car.cz + bz + e * D.AXLE });
  }
  out.panels.push({ car: ci, side: 0, kind: 'under', surf: 'metal', mat: 'painted', o: [-1.4, -0.8, -HALF_L], u: [0, 0, 1], v: [1, 0, 0], uLen: 2 * HALF_L, vLen: 2.8, n: [0, -1, 0] });
  S.solidBox('metal', 2.8, 0.5, zB - zA, 0, -0.5, (zA + zB) / 2);
}

// -------------------------------------------------------------------------------------------- roof equipment
function roof(ctx) {
  const { car, bins, S, out, ci } = ctx;
  const P = (g, color, rm = RM.paint) => bins.add('xPaint', g, { color, rough: rm[0], metal: rm[1] });
  for (const e of [-1, 1]) { // air-conditioning units, light grey, with dark grilles
    const z = e * 7.0; if (car.cab === e && Math.abs(z) > NOSE_START - 1.6) continue;
    P(box(1.82, 0.24, 2.5, 0, 2.95, z), C.xBox, [0.6, 0.2]);
    for (const s of [-1, 1]) P(box(0.01, 0.14, 2.0, s * 0.915, 2.95, z), 0x2a2d2f, RM.rubber);
    P(box(1.5, 0.01, 0.7, 0, 3.075, z + 0.5), 0x2a2d2f, RM.rubber);
    for (let k = 0; k < 3; k++) P(cyl(0.18, 0.18, 0.02, -0.5 + k * 0.5, 3.075, z - 0.6, { seg: 14 }), 0x202224, RM.rubber);
  }
  if (car.cab) { P(box(0.12, 0.06, 0.3, 0.4, 2.97, car.cab * (NOSE_START - 1.0)), 0x1b1c1d); P(cyl(0.015, 0.015, 0.22, -0.4, 3.04, car.cab * (NOSE_START - 1.2), { seg: 6 }), 0x1b1c1d); }
  // busbar along the roof (from the pantograph car to its neighbours) on insulators
  P(tube([V(0.55, 3.0, -HALF_L + 0.3), V(0.55, 3.0, HALF_L - 0.3)], 0.018, { radial: 6, caps: false }), 0x6a6e70, RM.metal);
  for (let z = -HALF_L + 1.5; z < HALF_L - 1; z += 3.0) P(cyl(0.035, 0.045, 0.06, 0.55, 2.95, z, { seg: 8 }), 0x8a4a2a, [0.3, 0]);
  S.solidBox('metal', 2.4, 0.3, 2 * HALF_L, 0, 2.85, 0);
  out.panels.push({ car: ci, side: 0, kind: 'roof', surf: 'metal', mat: 'painted', o: [-1.4, 2.6, -HALF_L], u: [0, 0, 1], v: [1, 0, 0], uLen: 2 * HALF_L, vLen: 2.8, n: [0, 1, 0] });
}

// -------------------------------------------------------------------------------------------- gangways between cars
function gangways(bins, cells) {
  for (let k = 0; k < D.N_CARS - 1; k++) {
    const za = D.CAR_Z[k] + HALF_L - 0.13, zb = D.CAR_Z[k + 1] - HALF_L + 0.13, zm = (za + zb) / 2, L = zb - za, X = D.TX;
    const P = (g, color, rm) => bins.add('iPaint', g.translate(X, 0, 0), { color, rough: rm[0], metal: rm[1] });
    // passage lining: ribbed bellows walls, ceiling; floor plate (steel) with the yellow chevron edges
    for (const s of [-1, 1]) {
      P(box(0.02, 1.98, L, s * 0.82, 0.99, zm), 0x6d7376, [0.7, 0]);
      for (let i = 0; i <= 8; i++) P(box(0.05, 1.98, 0.025, s * 0.80, 0.99, za + 0.06 + i * (L - 0.12) / 8), 0x50565a, [0.7, 0]);
    }
    P(box(1.66, 0.03, L, 0, 1.995, zm), 0x80878a, [0.7, 0]);
    bins.add('iSteel', boxUV(box(1.62, 0.012, L + 0.1, X, 0.002, zm), 0.6), { rough: 1.6, metal: 1 });
    for (const e of [-1, 1]) bins.add('iDecal', cellUV(chevron(X, e > 0 ? zb - 0.04 : za + 0.04), cells.chevron), {});
    // outside: black bellows round it, folds
    const xs = (g, c = 0x0e0f10) => bins.add('xPaint', g.translate(X, 0, 0), { color: c, rough: 0.85, metal: 0 });
    for (let i = 0; i <= 9; i++) { const z = za + 0.02 + i * (L - 0.04) / 9, w = i % 2 ? 2.02 : 2.06; xs(box(w, 0.04, 0.03, 0, 2.38, z)); xs(box(0.04, 2.46, 0.03, w / 2, 1.15, z)); xs(box(0.04, 2.46, 0.03, -w / 2, 1.15, z)); }
    const ga = D.CAR_Z[k] + HALF_L - 0.02, gb = D.CAR_Z[k + 1] - HALF_L + 0.02, gm = (ga + gb) / 2;
    for (const s of [-1, 1]) xs(box(0.06, 2.42, gb - ga, s * 1.0, 1.16, gm), 0x0a0b0b);
    xs(box(2.06, 0.06, gb - ga, 0, 2.37, gm), 0x0a0b0b);
  }
}
function chevron(X, z) { // a flat strip on the floor across the gangway (atlas cell 'chevron')
  const g = new THREE.PlaneGeometry(1.6, 0.06).rotateX(-Math.PI / 2).translate(X, 0.009, z); g.userData.cell = 'chevron'; return g;
}

// -------------------------------------------------------------------------------------------- inside
function interior(ctx, art) {
  const { car, bins, S, out, cab, ci } = ctx;
  const P = (g, color, rm = RM.paint) => bins.add('iPaint', g, { color, rough: rm[0], metal: rm[1] });
  const ST = (g, rough = 1.0) => bins.add('iSteel', g, { rough, metal: 1 });
  const decal = (g, cell) => { cellUV(g, ctx.cells[cell]); bins.add('iDecal', g); };
  const endIn = HALF_L - 0.12, zE0 = cab === -1 ? -car.part : -endIn, zE1 = cab === 1 ? car.part : endIn;
  const doors = car.doors;
  // ---- floor (stops short of the door sills), door sills, yellow edge strips
  bins.add('iFloor', flatPanel(rectPts(-1.22, zE0, 1.22, zE1), [], (u, v) => [u, 0, v], [0, 1, 0], { uv: (u, v) => [u, v] }));
  { let z = zE0; const fs = []; for (const d of doors) { fs.push([z, d - DW2]); z = d + DW2; } fs.push([z, zE1]);
    for (const s of [-1, 1]) for (const [a, b] of fs) bins.add('iFloor', flatPanel(rectPts(1.22, a, INNER, b), [], (u, v) => [s * u, 0, v], [0, 1, 0], { uv: (u, v) => [s * u, v] })); }
  for (const s of [-1, 1]) for (const d of doors) {
    P(flatPanel(rectPts(1.22, d - DW2, 1.30, d + DW2), [], (u, v) => [s * u, 0, v], [0, 1, 0]), C.yellow, [0.5, 0]);
    ST(boxUV(box(SILL_X - 1.30, 0.03, DOOR_W, s * (1.30 + SILL_X) / 2, -0.013, d), 0.5), 1.5);
    for (let k = 0; k < 4; k++) ST(box(0.008, 0.004, DOOR_W, s * (1.33 + k * 0.035), 0.004, d), 1.2);
  }
  S.solidBox('metal', 2 * INNER, 0.1, zE1 - zE0, 0, -0.05, (zE0 + zE1) / 2);
  S.solidBox('metal', 2 * INNER, 0.1, zE1 - zE0, 0, CEIL + 0.05, (zE0 + zE1) / 2);
  out.panels.push({ car: ci, side: 0, kind: 'floor', surf: 'soft', mat: 'vinyl', o: [-INNER, 0, zE0], u: [0, 0, 1], v: [1, 0, 0], uLen: zE1 - zE0, vLen: 2 * INNER, n: [0, 1, 0] });
  // ---- side lining with the window openings, gaskets and reveals; the cove above; strip diffusers; ceiling
  const segs = []; { let z = zE0; for (const d of doors) { segs.push([z, d - DW2 - PIL]); z = d + DW2 + PIL; } segs.push([z, zE1]); }
  for (const s of [1, -1]) {
    const L = [], blk = [], rev = [];
    for (const [a, b] of segs) {
      const ws = car.windows.filter((w) => w.z > a && w.z < b && w.kind !== 'cab');
      L.push(flatPanel(rectPts(a, 0, b, 1.88), ws.map((w) => winOutline(w, 0.04)), xPlane(INNER), [-1, 0, 0], { uv: (u, v) => [u, v] }));
      for (const w of ws) { rev.push(band(winOutline(w, 0.04), INNER, 1.45, (u, v, dd) => [dd, v, u], { out: false })); blk.push(ring(winOutline(w, 0.04), winOutline(w, 0.0), xPlane(1.45), [-1, 0, 0])); blk.push(ring(winOutline(w, 0.012), winOutline(w, -0.006), xPlane(1.4495), [-1, 0, 0])); }
      out.panels.push({ car: ci, side: s, kind: 'lining', surf: 'metal', mat: 'painted', o: [s * INNER, 0, a], u: [0, 0, 1], v: [0, 1, 0], uLen: b - a, vLen: 1.88, n: [-s, 0, 0] });
    }
    // cove panel (window top to the strip) and the ceiling slope; continuous along the saloon
    const cove = [[INNER, 1.88], [1.055, 2.133]], slope = [[0.945, 2.18], [0.70, CEIL]];
    L.push(loft(cove, zE0, zE1, { out: false, smooth: false })); L.push(loft(slope, zE0, zE1, { out: false, smooth: false }));
    const lips = [box(0.012, 0.03, zE1 - zE0, 1.058, 2.13, (zE0 + zE1) / 2), box(0.012, 0.03, zE1 - zE0, 0.942, 2.175, (zE0 + zE1) / 2)];
    const strip = loft([[STRIP.x + 0.055 * STRIP.ny, STRIP.y - 0.055 * STRIP.nx], [STRIP.x - 0.055 * STRIP.ny, STRIP.y + 0.055 * STRIP.nx]], car.strip.z0, car.strip.z1, { out: false, smooth: false });
    if (s < 0) { for (const g of [...L, ...blk, ...lips, ...rev]) mirrorX(g); mirrorX(strip); }
    for (const g of L) P(g, C.white, [0.55, 0]);
    for (const g of rev) P(g, C.reveal, [0.5, 0]);
    for (const g of blk) P(g, C.black, RM.rubber);
    for (const g of lips) P(g, C.seam, [0.5, 0.3]);
    bins.add('iStrip', strip);
    out.panels.push({ car: ci, side: s, kind: 'cove', surf: 'metal', mat: 'painted', o: [s * INNER, 1.88, zE0], u: [0, 0, 1], v: [-s * 0.79, 0.61, 0], uLen: zE1 - zE0, vLen: 0.41, n: [-s * 0.61, -0.79, 0] });
  }
  P(flatPanel(rectPts(-0.705, zE0, 0.705, zE1), [], (u, v) => [u, CEIL, v], [0, -1, 0]), C.ceil, [0.5, 0]);
  for (let z = zE0 + 1.86; z < zE1 - 0.5; z += 1.86) P(box(1.4, 0.004, 0.012, 0, CEIL - 0.002, z), C.seam, [0.5, 0.2]);
  out.panels.push({ car: ci, side: 0, kind: 'ceiling', surf: 'metal', mat: 'painted', o: [-0.7, CEIL, zE0], u: [0, 0, 1], v: [1, 0, 0], uLen: zE1 - zE0, vLen: 1.4, n: [0, -1, 0] });
  // vents in the ceiling (two per bay), speakers, CCTV domes
  for (const b of car.benches) if (b.kind === 'long') for (const e of [-1, 1]) bins.add('iVent', flatPanel(rectPts(-0.31, (b.z0 + b.z1) / 2 + e * 0.98 - 0.56, 0.31, (b.z0 + b.z1) / 2 + e * 0.98 + 0.56), [], (u, v) => [u, CEIL - 0.004, v], [0, -1, 0], { uv: (u, v) => [u / 0.28, v / 0.28] }));
  for (const d of doors) bins.add('iVent', cyl(0.085, 0.085, 0.006, 0, CEIL - 0.004, d + 0.55, { seg: 18 }));
  for (const [s, d] of [[1, doors[1]], [-1, doors[2]]]) { P(cyl(0.085, 0.085, 0.014, s * 0.82, 2.18, d + 1.25, { seg: 18 }), 0xe6e6e4, [0.4, 0]); P(new THREE.SphereGeometry(0.062, 18, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).translate(s * 0.82, 2.172, d + 1.25), C.black, RM.blackGloss); }
  // ---- end walls (or the cab partition) with the gangway opening, destination display over it
  for (const e of [-1, 1]) {
    const ze = e < 0 ? zE0 : zE1, isCab = e === cab;
    const outline = [[-INNER, 0], [INNER, 0], [INNER, 1.88], [1.055, 2.133], [0.945, 2.18], [0.7, CEIL], [-0.7, CEIL], [-0.945, 2.18], [-1.055, 2.133], [-INNER, 1.88]];
    const hole = isCab ? rectPts(-0.32, 0.0, 0.38, 1.92) : rectPts(-0.80, 0.0, 0.80, 1.96);
    P(flatPanel(outline, [hole], zPlane(ze), [0, 0, -e]), C.white, [0.55, 0]);
    // portal frame round the opening
    const fz = ze + e * 0.06; for (const sx of [-1, 1]) P(box(0.05, isCab ? 1.92 : 1.96, 0.12, (isCab ? (sx < 0 ? -0.32 : 0.38) : sx * 0.80) + sx * 0.025, (isCab ? 1.92 : 1.96) / 2, fz), C.grey, [0.5, 0.3]);
    P(box(isCab ? 0.8 : 1.7, 0.05, 0.12, isCab ? 0.03 : 0, (isCab ? 1.92 : 1.96) + 0.025, fz), C.grey, [0.5, 0.3]);
    // destination display: black box, LED face (atlas row 0 Marathi on one end, English on the other)
    P(box(0.92, 0.17, 0.05, 0, 2.06, ze - e * 0.025), C.black, RM.blackGloss);
    const dg = new THREE.PlaneGeometry(0.84, 0.115); if (e > 0) dg.rotateY(Math.PI); dg.translate(0, 2.06, ze - e * 0.052); dg.userData.row = (ci + (e > 0 ? 1 : 0)) % 2; out.endDisplays.push({ car: ci, end: e, geo: dg });
    if (isCab) { // the cab door: grey, a small dark window, "crew only"
      P(box(0.7, 1.9, 0.04, 0.03, 0.95, ze + e * 0.03), 0x7d8487, [0.45, 0.2]);
      P(box(0.32, 0.38, 0.045, 0.03, 1.48, ze + e * 0.03), 0x0a0b0c, RM.blackGloss);
      P(box(0.025, 0.14, 0.05, 0.3, 1.0, ze - e * 0.01), 0xb5babd, RM.metal);
      decal(new THREE.PlaneGeometry(0.3, 0.1).rotateY(e > 0 ? Math.PI : 0).translate(0.03, 1.2, ze - e * 0.002), 'crew');
      S.solidBox('metal', 2 * INNER, CEIL, 0.06, 0, CEIL / 2, ze);
    } else {
      for (const sx of [-1, 1]) S.solidBox('metal', INNER - 0.8, CEIL, 0.12, sx * (INNER + 0.8) / 2, CEIL / 2, ze + e * 0.06);
      S.solidBox('metal', 1.6, CEIL - 1.96, 0.12, 0, (CEIL + 1.96) / 2, ze + e * 0.06);
    }
    out.panels.push({ car: ci, side: 0, kind: isCab ? 'partition' : 'endWall', surf: 'metal', mat: 'painted', o: [-INNER, 0, ze], u: [1, 0, 0], v: [0, 1, 0], uLen: 2 * INNER, vLen: CEIL, n: [0, 0, -e] });
    // stickers on the end wall above the end benches: priority seats one side, fire extinguisher the other; CCTV notice
    if (!isCab) {
      decal(new THREE.PlaneGeometry(0.42, 0.095).rotateY(e > 0 ? Math.PI : 0).translate(1.12, 1.2, ze - e * 0.003), 'priority');
      decal(new THREE.PlaneGeometry(0.16, 0.16).rotateY(e > 0 ? Math.PI : 0).translate(-1.15, 1.25, ze - e * 0.003), 'fire');
      decal(new THREE.PlaneGeometry(0.14, 0.14).rotateY(e > 0 ? Math.PI : 0).translate(-0.98, 1.62, ze - e * 0.003), 'cctv');
      decal(new THREE.PlaneGeometry(0.12, 0.12).rotateY(e > 0 ? Math.PI : 0).translate(0.98, 1.62, ze - e * 0.003), 'noSmoke');
      // fire extinguisher under the end bench, in its bracket
      const ez = ze - e * 0.26;
      P(cyl(0.075, 0.075, 0.42, -1.16, 0.23, ez, { seg: 14 }), C.red, [0.28, 0]); P(cyl(0.03, 0.045, 0.08, -1.16, 0.48, ez, { seg: 10 }), C.black, RM.rubber); P(box(0.16, 0.04, 0.03, -1.16, 0.3, ez + e * 0.08), C.greyDark, RM.metal);
    }
  }
  // ---- doors: pillars, headers with the display, grab poles, intercom panels
  const pillarGeo = pillarGeometry();
  doors.forEach((d, di) => {
    for (const s of [-1, 1]) {
      for (const e of [-1, 1]) {
        const g = pillarGeo.clone(); if (e < 0) { g.applyMatrix4(new THREE.Matrix4().makeScale(1, 1, -1)); flipIdx(g); }
        g.translate(0, 0, d + e * DW2); if (s < 0) mirrorX(g); P(g, C.teal, RM.teal);
        // jamb face inside the slot, black outer jamb strip is part of the exterior
        P(flatPanel(rectPts(INNER, 0, 1.455, DOOR_H), [], (u, v) => [s * u, v, d + e * DW2], [0, 0, -e]), C.tealDark, RM.teal); // the slot side beyond the pillar
        // grab pole on the pillar's aisle face
        const pz = d + e * (DW2 + PIL / 2);
        ST(tube([V(s * 1.215, 0.82, pz), V(s * 1.165, 0.86, pz), V(s * 1.165, 1.76, pz), V(s * 1.215, 1.8, pz)], 0.016, { radial: 7, r: 0.03, seg: 2 }), 0.75);
        S.solidBox('metal', INNER - PIL_X, DOOR_H, PIL, s * (INNER + PIL_X) / 2, DOOR_H / 2, d + e * (DW2 + PIL / 2));
        out.panels.push({ car: ci, side: s, kind: 'pillar', surf: 'metal', mat: 'painted', o: [s * PIL_X, 0, d + e * DW2], u: [0, 0, e], v: [0, 1, 0], uLen: PIL, vLen: DOOR_H, n: [-s, 0, 0], door: di });
      }
      // header over the door: teal box under the strip, the display on its sloping face
      const hz0 = d - DW2 - PIL, hz1 = d + DW2 + PIL;
      const hdr = loft([[INNER, DOOR_H], [PIL_X, DOOR_H], [1.07, 2.115], [INNER, 2.115]], hz0, hz1, { out: false, smooth: false });
      const caps = [hz0, hz1].map((z, k) => flatPanel([[INNER, DOOR_H], [PIL_X, DOOR_H], [1.07, 2.115], [INNER, 2.115]], [], (u, v) => [u, v, z], [0, 0, k ? 1 : -1]));
      for (const g of [hdr, ...caps]) { if (s < 0) mirrorX(g); P(g, C.teal, RM.teal); }
      // the head of the opening (teal, inner part of the slot)
      P(flatPanel(rectPts(INNER, d - DW2, 1.455, d + DW2), [], (u, v) => [s * u, DOOR_H, v], [0, -1, 0]), C.tealDark, RM.teal);
      const ang = Math.atan2(2.115 - DOOR_H, PIL_X - 1.07), cx = (PIL_X + 1.07) / 2, cy = (DOOR_H + 2.115) / 2; // slope of the header face
      const nrm = new THREE.Vector3(-(2.115 - DOOR_H), -(PIL_X - 1.07), 0).normalize(); // into the car, a little down
      const place = (w, h, off) => { const g = new THREE.PlaneGeometry(w, h); g.rotateY(-Math.PI / 2); g.rotateZ(Math.PI / 2 - ang); g.translate(cx + nrm.x * off, cy + nrm.y * off, d); return g; };
      const bez = place(1.04, 0.2, 0.004), disp = place(0.98, 0.155, 0.008);
      if (s < 0) { mirrorX(bez); mirrorX(disp); const uv = disp.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); }
      P(bez, C.black, RM.blackGloss);
      out.displays.push({ car: ci, side: s, door: di, geo: disp, x: s * cx, y: cy, z: d });
      S.solidBox('metal', INNER - 1.07, 2.115 - DOOR_H, hz1 - hz0, s * (INNER + 1.07) / 2, (DOOR_H + 2.115) / 2, d);
      out.panels.push({ car: ci, side: s, kind: 'header', surf: 'metal', mat: 'painted', o: [s * PIL_X, DOOR_H, hz0], u: [0, 0, 1], v: [-s * nrm.y, nrm.x * -s, 0], uLen: hz1 - hz0, vLen: 0.25, n: [s * nrm.x, nrm.y, 0], door: di });
      // emergency intercom on the pillar after the door (every other door), labels round it
      if ((di + (s > 0 ? 0 : 1)) % 2 === 0) {
        const pz = d + DW2 + PIL / 2, fx = s * (PIL_X - 0.006);
        const ip = intercomPanel(); ip.translate(0, 1.42, 0); if (s < 0) mirrorX(ip); ip.translate(fx, 0, pz); P(ip, C.teal, RM.gloss);
        P(cyl(0.022, 0.022, 0.012, fx - s * 0.012, 1.42, pz, { rz: Math.PI / 2, seg: 14 }), C.black, RM.blackGloss);
        P(cyl(0.014, 0.014, 0.014, fx - s * 0.016, 1.42, pz, { rz: Math.PI / 2, seg: 10 }), 0xd8d8d0, RM.gloss);
        for (let k = 0; k < 3; k++) for (let l = 0; l < 3; l++) P(cyl(0.004, 0.004, 0.006, fx - s * 0.01, 1.56 + k * 0.014, pz - 0.014 + l * 0.014, { rz: Math.PI / 2, seg: 5 }), C.black, RM.rubber);
        const lbl = (w, h, y, cell) => decal(new THREE.PlaneGeometry(w, h).rotateY(-s * Math.PI / 2).translate(s * (PIL_X - 0.004), y, pz), cell);
        lbl(0.18, 0.066, 1.73, 'intercomTop'); lbl(0.13, 0.08, 1.32, 'emergency'); lbl(0.09, 0.24, 1.08, 'intercomInfo');
      }
    }
  });
  // ---- benches, end screens, seats
  const benchCache = new Map();
  for (const b of car.benches) {
    const len = b.z1 - b.z0, key = b.seats + ':' + len.toFixed(3);
    if (!benchCache.has(key)) benchCache.set(key, benchGeometry(len, b.seats));
    for (const s of [-1, 1]) {
      const g = benchCache.get(key).clone().translate(0, 0, (b.z0 + b.z1) / 2); if (s < 0) mirrorX(g); ST(g, 1.3);
      S.solidBox('metal', INNER - 0.91, 0.11, len, s * (INNER + 0.91) / 2, 0.415, (b.z0 + b.z1) / 2);
      S.solidBox('metal', 0.09, 0.52, len, s * 1.335, 0.72, (b.z0 + b.z1) / 2);
      const sw = len / b.seats;
      for (let i = 0; i < b.seats; i++) {
        const z = b.z0 + (i + 0.5) * sw;
        out.seats.push({ car: ci, side: s, bench: car.benches.indexOf(b), i, priority: b.kind === 'end', pos: new THREE.Vector3(D.TX + s * 1.12, D.SEAT_H, car.cz + z), eye: new THREE.Vector3(D.TX + s * 1.14, 1.23, car.cz + z), facing: new THREE.Vector3(-s, 0, 0), yaw: s > 0 ? Math.PI / 2 : -Math.PI / 2 });
      }
      out.panels.push({ car: ci, side: s, kind: 'bench', surf: 'metal', mat: 'stainless', o: [s * 0.92, 0.45, b.z0], u: [0, 0, 1], v: [s, 0, 0], uLen: len, vLen: 0.46, n: [0, 1, 0] });
      // screens at the ends next to doors
      for (const [zEnd, e] of [[b.z0, -1], [b.z1, 1]]) {
        const nearDoor = doors.some((d) => Math.abs(d - zEnd) < 1.2); if (!nearDoor) continue;
        const zs = zEnd + e * 0.03;
        const fr = tube([V(s * 0.9, 0.0, zs), V(s * 0.9, 1.3, zs), V(s * 1.37, 1.3, zs)], 0.02, { radial: 8, r: 0.13, seg: 4 });
        const st = tube([V(s * 0.9, 1.29, zs), V(s * 0.9, 1.56, zs), V(s * RAILS_X[2], 1.86, zs), V(s * RAILS_X[2], RAIL_Y, zs)], 0.018, { radial: 8, r: 0.13, seg: 3 });
        ST(fr, 0.75); ST(st, 0.75); ST(cyl(0.032, 0.032, 0.012, s * 0.9, 0.006, zs, { seg: 12 }), 0.9);
        const gl = flatPanel([[0.915, 0.06], [1.36, 0.06], [1.36, 1.27], [1.04, 1.27], [0.94, 1.2], [0.915, 1.1]], [], (u, v) => [s * u, v, zs], [0, 0, 1], { uv: (u, v) => [(u - 0.915) / 0.445, (v - 0.06) / 1.21] });
        bins.add('iScreen', gl);
        S.solidBox('glass', 0.45, 1.21, 0.02, s * 1.14, 0.67, zs);
      }
    }
  }
  // ---- poles on the centre line, overhead rails and their hangers, straps
  const yPoles = []; for (const b of car.benches) for (const [zEnd, e] of [[b.z0, -1], [b.z1, 1]]) if (doors.some((d) => Math.abs(d - zEnd) < 1.2)) yPoles.push(zEnd + e * 0.03);
  for (const z of yPoles) { ST(branchPole().translate(0, 0, z), 0.7); S.solidBox('metal', 0.2, CEIL, 0.2, 0, CEIL / 2, z); }
  for (const b of car.benches) if (b.kind === 'long') { const z = (b.z0 + b.z1) / 2; ST(tube([V(0, 0, z), V(0, CEIL, z)], 0.019, { radial: 10 }), 0.7); for (const y of [0.007, CEIL - 0.007]) ST(cyl(0.04, 0.04, 0.014, 0, y, z, { seg: 14 }), 0.9); S.solidBox('metal', 0.05, CEIL, 0.05, 0, CEIL / 2, z); }
  const r0 = car.strip.z0 + 0.1, r1 = car.strip.z1 - 0.1;
  for (const x of RAILS_X) {
    ST(tube([V(x, RAIL_Y, r0), V(x, RAIL_Y, r1)], 0.016, { radial: 8 }), 0.7);
    if (x !== 0) for (let z = r0 + 0.4; z < r1; z += 2.8) ST(tube([V(x, RAIL_Y, z), V(x, CEIL, z)], 0.014, { radial: 6 }), 0.7);
  }
  // straps: over the benches on the side rails, along the centre rail between the poles
  const strapAt = (x, z, k) => out.straps.push({ car: ci, x, y: RAIL_Y - 0.016, z, len: 0.1 + ((k * 7) % 3) * 0.03, phase: (k * 2.399) % 6.283 });
  let k = 0;
  for (const b of car.benches) for (const x of [-RAILS_X[2], RAILS_X[2]]) for (let z = b.z0 + 0.24; z < b.z1 - 0.15; z += 0.34) strapAt(x, z, k++);
  for (let z = r0 + 0.3; z < r1 - 0.2; z += 0.38) { if (yPoles.some((p) => Math.abs(z - p) < 0.17) || car.benches.some((b) => b.kind === 'long' && Math.abs(z - (b.z0 + b.z1) / 2) < 0.16)) continue; strapAt(0, z, k++); }
  // route maps over the bay windows, both sides
  for (const w of car.windows) if (w.kind === 'bay') for (const s of [-1, 1]) {
    const g = new THREE.PlaneGeometry(1.7, 0.2125); const a = Math.atan2(2.133 - 1.88, INNER - 1.055); // cove slope
    g.rotateY(-Math.PI / 2); g.rotateZ(-(Math.PI / 2 - a) * 1); g.translate((INNER + 1.055) / 2 - 0.004 * Math.sin(a), (1.88 + 2.133) / 2 - 0.004, w.z);
    if (s < 0) { mirrorX(g); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); }
    decal(g, 'route');
  }
  // ---- door leaves (instances) and their panes
  doors.forEach((d, di) => { for (const s of [-1, 1]) for (const e of [-1, 1]) out.leaves.push({ car: ci, side: s, door: di, e, d, z: d }); });
}
function flipIdx(g) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } return g; }

// teal door pillar for side +x, door edge at z = 0, extending to +z: rounded on the aisle-side corners
function pillarGeometry() {
  const sh = new THREE.Shape(), w = PIL, dpt = INNER - PIL_X, r = 0.045;
  // in (z, x): from the door edge (z = 0) at the wall to z = w, x from PIL_X (aisle face) to INNER (wall)
  sh.moveTo(0, INNER); sh.lineTo(0, PIL_X + r); sh.quadraticCurveTo(0, PIL_X, r, PIL_X); sh.lineTo(w - r, PIL_X); sh.quadraticCurveTo(w, PIL_X, w, PIL_X + r); sh.lineTo(w, INNER); sh.lineTo(0, INNER);
  const g = new THREE.ExtrudeGeometry(sh, { depth: DOOR_H, bevelEnabled: false, curveSegments: 4 });
  // shape x -> z, shape y -> x, extrude z -> y
  g.applyMatrix4(new THREE.Matrix4().set(0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1));
  if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
  void dpt; g.computeVertexNormals();
  // make sure faces point outwards
  const p = g.attributes.position, n = g.attributes.normal; let flip = 0;
  for (let i = 0; i < p.count; i++) { const cx = p.getX(i) - (PIL_X + INNER) / 2, cz = p.getZ(i) - w / 2; flip += cx * n.getX(i) + cz * n.getZ(i); }
  if (flip < 0) flipFaces(g);
  return g;
}
// emergency intercom: a rounded panel, proud of the pillar face (side +x, faces -x)
function intercomPanel() {
  const pts = rrPts(0, 0, 0.12, 0.44, 0.055, 6);
  const g = flatPanel(pts, [], (u, v) => [-0.0, v, u], [-1, 0, 0]);
  const b = band(pts, 0, 0.006, (u, v, d) => [-d, v, u], { out: true });
  const f = flatPanel(pts, [], (u, v) => [-0.006, v, u], [-1, 0, 0]);
  void g; return mergeTwo(b, f);
}
function mergeTwo(a, b) { const g = new THREE.BufferGeometry(); const ap = a.attributes, bp = b.attributes, na = ap.position.count; for (const k of ['position', 'normal', 'uv']) { const ia = ap[k].array, ib = bp[k].array, arr = new Float32Array(ia.length + ib.length); arr.set(ia); arr.set(ib, ia.length); g.setAttribute(k, new THREE.BufferAttribute(arr, ap[k].itemSize)); } const idx = [...a.index.array, ...Array.from(b.index.array, (i) => i + na)]; g.setIndex(idx); return g; }

// three-branch pole for the door vestibules: one tube from the ceiling to 1.72 m, three branches bowing out to 7.5 cm
// and closing again near the floor
function branchPole() {
  const parts = [tube([V(0, 1.7, 0), V(0, CEIL, 0)], 0.02, { radial: 10, caps: false })];
  for (let k = 0; k < 3; k++) {
    const a = k * Math.PI * 2 / 3 + Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
    parts.push(tube([V(0, 1.72, 0), V(c * 0.075, 1.5, s * 0.075), V(c * 0.075, 0.5, s * 0.075), V(c * 0.035, 0.18, s * 0.035), V(0, 0.08, 0)], 0.017, { radial: 6, r: 0.14, seg: 2, caps: false }));
  }
  parts.push(tube([V(0, 0, 0), V(0, 0.1, 0)], 0.022, { radial: 12 }), cyl(0.045, 0.045, 0.014, 0, 0.007, 0, { seg: 14 }), cyl(0.04, 0.04, 0.014, 0, CEIL - 0.007, 0, { seg: 14 }));
  const g = mergeList(parts); return g;
}
function mergeList(list) { let g = list[0]; for (let i = 1; i < list.length; i++) { const x = list[i].index ? list[i] : list[i].toNonIndexed(); if (!x.index) x.setIndex([...Array(x.attributes.position.count).keys()]); g = mergeTwo(g.index ? g : (g.setIndex([...Array(g.attributes.position.count).keys()]), g), x); } return g; }

// A stainless bench (side +x, the sitter faces -x) of `seats` dished seats over `len` metres, centred on z = 0.
// Profile from the apron under the front lip, over the seat, up the back to the wall; each seat dips into the pan and
// the back is dished, with flat dividers between seats.
function benchGeometry(len, seats) {
  const prof = [[0.935, 0.36], [0.915, 0.415], [0.922, 0.452], [0.96, 0.463], [1.07, 0.454], [1.2, 0.442], [1.295, 0.448], [1.316, 0.49], [1.322, 0.62], [1.336, 0.78], [1.352, 0.92], [1.37, 0.98], [INNER, 0.985]];
  const dipY = [0, 0, 0.3, 0.6, 1, 1, 0.7, 0.2, 0, 0, 0, 0, 0], dipX = [0, 0, 0, 0, 0, 0, 0, 0.4, 0.9, 1, 0.7, 0.1, 0];
  const per = 5, nz = seats * per, sw = len / seats, z0 = -len / 2;
  const L = [0]; for (let i = 1; i < prof.length; i++) L.push(L[i - 1] + Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]));
  const pos = [], uv = [], idx = [], np = prof.length;
  for (let j = 0; j <= nz; j++) {
    const z = z0 + j * len / nz, u = ((z - z0) / sw) % 1, q = Math.pow(Math.sin(Math.PI * u), 2) * (1 - 0.1 * Math.pow(Math.cos(Math.PI * u), 2));
    const qq = j === nz ? 0 : q;
    for (let i = 0; i < np; i++) { pos.push(prof[i][0] + dipX[i] * 0.04 * qq, prof[i][1] - dipY[i] * 0.045 * qq, z); uv.push(z / 1.6, L[i] / 1.6); }
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < np - 1; i++) { const a = j * np + i, b = a + 1, c = a + np, d = c + 1; idx.push(a, c, b, b, c, d); }
  const top = new THREE.BufferGeometry(); top.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); top.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); top.setIndex(idx); top.computeVertexNormals();
  // faces must point up / towards the aisle
  if (top.attributes.normal.getY(Math.floor(nz / 2) * np + 5) < 0) flipFaces(top);
  const under = flatPanel(rectPts(0.935, z0, INNER, z0 + len), [], (u, v) => [u, 0.36, v], [0, -1, 0], { uv: (u, v) => [v / 0.8, u / 0.8] });
  const capPts = [...prof.map(([x, y]) => [x, y]), [INNER, 0.36]];
  const caps = [-1, 1].map((e) => flatPanel(capPts, [], (u, v) => [u, v, e * len / 2], [0, 0, e], { uv: (u, v) => [u, v] }));
  // a back stiffener rail and wall brackets
  const parts = [top, under, ...caps];
  for (let k = 0; k <= seats; k++) parts.push(box(0.4, 0.05, 0.03, 1.15, 0.33, z0 + k * sw * (k === seats ? 0.999 : 1) + (k === 0 ? 0.03 : k === seats ? -0.03 : 0)));
  return mergeList(parts);
}

// -------------------------------------------------------------------------------------------- panes
// A pane: one instance in each glass mesh (outside face and inside face), a solid for bullets, its own record.
function addPane(out, p) {
  const id = out.panes.length;
  const rec = { id, kind: p.kind, car: p.car, side: p.side, i: p.i, x: p.x, y: p.y, z: p.z, w: p.w, h: p.h, r: Math.max(0.01, p.r), n: p.n, tilt: p.tilt || 0, cab: p.cab || 0, hp: p.kind === 'windscreen' ? 6 : 3, broken: false, leaf: p.leaf || null };
  out.panes.push(rec);
  if (p.S && !p.leaf) { // static panes: a solid in the car (leaf panes get theirs on the leaf)
    const sol = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), hiddenMat); sol.visible = false; sol.userData.surf = 'glass'; sol.userData.pane = rec;
    if (p.kind === 'windscreen') { sol.scale.set(p.w, p.h, 0.05); sol.rotation.set(p.tilt, p.cab < 0 ? Math.PI : 0, 0, 'YXZ'); } else sol.scale.set(0.05, p.h, p.w);
    sol.position.set(p.x, p.y, p.z); rec.sol = sol;
  }
  return rec;
}
export const hiddenMat = new THREE.MeshBasicMaterial({ visible: false });

// -------------------------------------------------------------------------------------------- moving parts' geometry
// door leaf for side +x, centred at the origin of its own frame (x = LEAF_X): the outside face (steel) and the rest
// (inside face, edges, window reveal, rubber on both vertical edges).
export function leafGeometry() {
  const w = LEAF_W, h = LEAF_H, t = LEAF_T, W = D.LEAF_WIN;
  const outline = rectPts(-w / 2, 0.005, w / 2, h), hole = rrPts(0, (W.y0 + W.y1) / 2, W.w, W.y1 - W.y0, W.r, 6);
  const outer = flatPanel(outline, [hole], (u, v) => [t / 2, v, u], [1, 0, 0], { uv: (u, v) => [u / 1.2, v / 1.2] });
  const inner = flatPanel(outline, [hole], (u, v) => [-t / 2, v, u], [-1, 0, 0], { uv: (u, v) => [u, v] });
  const rev = band(hole, -t / 2, t / 2, (u, v, d) => [d, v, u]);
  const edges = band(outline, -t / 2, t / 2, (u, v, d) => [d, v, u], { out: true });
  const rub = [box(t + 0.012, h - 0.01, 0.022, 0, h / 2, -w / 2 - 0.004), box(t + 0.012, h - 0.01, 0.022, 0, h / 2, w / 2 + 0.004)];
  const inside = [inner, rev, edges];
  const col = (g, c) => { const n = g.attributes.position.count, a = new Float32Array(n * 3), cc = new THREE.Color(c); for (let i = 0; i < n; i++) { a[i * 3] = cc.r; a[i * 3 + 1] = cc.g; a[i * 3 + 2] = cc.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); const r = new Float32Array(n * 2); for (let i = 0; i < n; i++) { r[i * 2] = c === C.rubber ? 0.8 : 0.45; r[i * 2 + 1] = c === C.rubber ? 0 : 0.15; } g.setAttribute('aRM', new THREE.BufferAttribute(r, 2)); return g; };
  for (const g of inside) col(g, C.leaf); for (const g of rub) { col(g, C.rubber); }
  const inGeo = mergeList([...inside, ...rub.map((g) => { const x = g; if (!x.attributes.color) col(x, C.rubber); return x; })]);
  // mergeTwo drops colour: rebuild colour/aRM over the merged result by vertex order
  const cols = [], rms = []; for (const g of [...inside, ...rub]) { cols.push(...g.attributes.color.array); rms.push(...g.attributes.aRM.array); }
  inGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); inGeo.setAttribute('aRM', new THREE.Float32BufferAttribute(rms, 2));
  return { outer, inner: inGeo, win: { y: (W.y0 + W.y1) / 2, w: W.w - 0.01, h: W.y1 - W.y0 - 0.01, r: W.r } };
}
// a strap: a short band from the rail clip and a rounded triangular handle, hanging from the origin (the pivot)
export function strapGeometry(len = 0.18) {
  const parts = [], cols = [];
  const add = (g, c) => { g = g.index ? g : (g.setIndex([...Array(g.attributes.position.count).keys()]), g); parts.push(g); cols.push([g.attributes.position.count, c]); };
  add(box(0.028, 0.05 + len, 0.03, 0, -(0.05 + len) / 2 + 0.012, 0), 0xd8c88c); // clip and band in one
  const top = -len - 0.035, s = 0.068, hgt = 0.118;
  const tri = [V(0, top + 0.004, -0.016), V(0, top + 0.004, 0.016), V(0, top - hgt, s), V(0, top - hgt, -s), V(0, top + 0.004, -0.016)];
  add(tube(tri, 0.012, { radial: 4, r: 0.028, seg: 2, caps: false }), 0xe9d89e);
  const g = mergeList(parts); const n = g.attributes.position.count, a = new Float32Array(n * 3), r = new Float32Array(n * 2); let o = 0; const cc = new THREE.Color();
  for (const [cnt, c] of cols) { cc.set(c); for (let i = 0; i < cnt; i++, o++) { a[o * 3] = cc.r; a[o * 3 + 1] = cc.g; a[o * 3 + 2] = cc.b; r[o * 2] = 0.5; r[o * 2 + 1] = 0; } }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.setAttribute('aRM', new THREE.BufferAttribute(r, 2));
  return g;
}
// a wheelset: two wheels (tread, flange, web, hub) on an axle, axis along x, centred on the axle
export function wheelsetGeometry() {
  const parts = []; const R = D.WHEEL_R;
  for (const s of [-1, 1]) {
    const pts = [[0.06, -0.075], [R - 0.03, -0.07], [R + 0.025, -0.065], [R + 0.028, -0.05], [R, -0.04], [R - 0.005, 0.065], [R - 0.05, 0.068], [0.2, 0.03], [0.12, 0.045], [0.09, 0.08], [0.06, 0.08]].map(([r, x]) => new THREE.Vector2(r, x));
    const g = new THREE.LatheGeometry(pts, 16); g.rotateZ(-Math.PI / 2); // lathe axis y -> x
    if (s < 0) { g.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1)); flipIdx(g.index ? g : (g.setIndex([...Array(g.attributes.position.count).keys()]), g)); }
    g.translate(s * 0.74, 0, 0); parts.push(g.index ? g : (g.setIndex([...Array(g.attributes.position.count).keys()]), g));
  }
  parts.push(cyl(0.075, 0.075, 1.55, 0, 0, 0, { rz: Math.PI / 2, seg: 8, open: true }));
  for (const s of [-1, 1]) parts.push(cyl(0.2, 0.2, 0.025, s * 0.55, 0, 0, { rz: Math.PI / 2, seg: 12 })); // brake discs
  const g = mergeList(parts); g.computeVertexNormals(); return g;
}
