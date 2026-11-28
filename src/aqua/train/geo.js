// Geometry helpers for the train: material bins that merge pieces with a colour and a roughness/metalness per piece
// (so many painted parts share one draw call), flat panels with rounded holes, lofted profiles, ribbons along an
// outline, tubes along polylines with rounded bends, mirroring.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _c = new THREE.Color();
// every geometry gets position, normal, uv, color (rgb), aRM (roughness and metalness multipliers) and an index
export function prep(geo, color = 0xffffff, rm = [1, 1]) {
  if (!geo.index) { const n = geo.attributes.position.count, idx = new (n > 65535 ? Uint32Array : Uint16Array)(n); for (let i = 0; i < n; i++) idx[i] = i; geo.setIndex(new THREE.BufferAttribute(idx, 1)); }
  for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const n = geo.attributes.position.count;
  if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  _c.set(color); const col = new Float32Array(n * 3), r = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; r[i * 2] = rm[0]; r[i * 2 + 1] = rm[1]; }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('aRM', new THREE.BufferAttribute(r, 2));
  geo.morphAttributes = {}; geo.groups = [];
  return geo;
}
// non-indexed index type can differ between pieces; mergeGeometries wants all-indexed: convert to Uint32 when needed
function uint32(geo) { if (geo.index && !(geo.index.array instanceof Uint32Array)) geo.setIndex(new THREE.BufferAttribute(Uint32Array.from(geo.index.array), 1)); return geo; }

export class Bins {
  constructor() { this.m = new Map(); }
  // add a piece in some frame; m: a Matrix4 to place it (optional)
  add(key, geo, { color = 0xffffff, rough = 1, metal = 1, m = null } = {}) {
    prep(geo, color, [rough, metal]); if (m) geo.applyMatrix4(m);
    let l = this.m.get(key); if (!l) { l = []; this.m.set(key, l); } l.push(geo); return geo;
  }
  // move everything added since `mark` (a snapshot from mark()) by a matrix
  mark() { const s = new Map(); for (const [k, l] of this.m) s.set(k, l.length); return s; }
  transformSince(mark, m) { for (const [k, l] of this.m) for (let i = mark.get(k) || 0; i < l.length; i++) l[i].applyMatrix4(m); }
  merged() {
    const out = {};
    for (const [k, l] of this.m) { if (!l.length) continue; out[k] = mergeGeometries(l.map(uint32), false); for (const g of l) g.dispose(); }
    this.m.clear(); return out;
  }
}

// mirror x -> -x keeping faces outward
export function mirrorX(geo) {
  geo.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1));
  const idx = geo.index.array; for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  return geo;
}
export function flipFaces(geo) { const idx = geo.index.array; for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } const n = geo.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i)); return geo; }

// points of a rounded rectangle centred at (cx, cy), counter-clockwise, `seg` points per corner
export function rrPts(cx, cy, w, h, r, seg = 5) {
  r = Math.max(0, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4)); const out = [];
  const cs = [[cx + w / 2 - r, cy - h / 2 + r, -Math.PI / 2], [cx + w / 2 - r, cy + h / 2 - r, 0], [cx - w / 2 + r, cy + h / 2 - r, Math.PI / 2], [cx - w / 2 + r, cy - h / 2 + r, Math.PI]];
  for (const [x, y, a0] of cs) for (let i = 0; i <= seg; i++) { const a = a0 + (i / seg) * Math.PI / 2; out.push([x + Math.cos(a) * r, y + Math.sin(a) * r]); }
  return out;
}
export function rectPts(u0, v0, u1, v1) { return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]; }
const area = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };

// A flat panel in the plane given by map(u, v) -> [x, y, z], with holes. normal: the face's normal; uvScale: metres per uv unit.
// The outline is in (u, v); triangles are wound to face `normal`.
export function flatPanel(outer, holes, map, normal, { uv = (u, v) => [u, v] } = {}) {
  outer = area(outer) < 0 ? outer.slice().reverse() : outer;
  holes = holes.map((h) => (area(h) > 0 ? h.slice().reverse() : h));
  const contour = outer.map(([u, v]) => new THREE.Vector2(u, v)), hv = holes.map((h) => h.map(([u, v]) => new THREE.Vector2(u, v)));
  const tris = THREE.ShapeUtils.triangulateShape(contour, hv);
  const all = [...outer, ...holes.flat()];
  const pos = [], nor = [], uvs = [];
  for (const [u, v] of all) { pos.push(...map(u, v)); nor.push(normal[0], normal[1], normal[2]); uvs.push(...uv(u, v)); }
  // decide winding: compare the triangle's geometric normal with the wanted one
  const idx = []; const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), N = new THREE.Vector3(...normal);
  let flip = null;
  for (const t of tris) {
    if (flip === null) { a.fromArray(pos, t[0] * 3); b.fromArray(pos, t[1] * 3); c.fromArray(pos, t[2] * 3); const g = b.sub(a).cross(c.sub(a)); if (g.lengthSq() > 1e-12) flip = g.dot(N) < 0; }
    if (flip) idx.push(t[0], t[2], t[1]); else idx.push(t[0], t[1], t[2]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx);
  return g;
}

// A band along a closed outline in (u, v), between two depths: map(u, v, d) -> [x, y, z]; normals point to the inside of the outline
// (a window reveal) or the outside (out = true).
export function band(outline, d0, d1, map, { out = false } = {}) {
  const P = area(outline) < 0 ? outline.slice().reverse() : outline, n = P.length, pos = [], nor = [], uvs = [], idx = [];
  let len = 0;
  for (let i = 0; i <= n; i++) {
    const p = P[i % n], prev = P[(i - 1 + n) % n], next = P[(i + 1) % n];
    const tu = next[0] - prev[0], tv = next[1] - prev[1], tl = Math.hypot(tu, tv) || 1;
    let nu = -tv / tl, nv = tu / tl; if (out) { nu = -nu; nv = -nv; } // CCW outline: (-tv, tu) points inward
    if (i > 0) len += Math.hypot(p[0] - P[(i - 1) % n][0], p[1] - P[(i - 1) % n][1]);
    for (const d of [d0, d1]) {
      const a = map(p[0], p[1], d), b = map(p[0] + nu, p[1] + nv, d);
      pos.push(...a); const nx = b[0] - a[0], ny = b[1] - a[1], nz = b[2] - a[2], nl = Math.hypot(nx, ny, nz) || 1; nor.push(nx / nl, ny / nl, nz / nl); uvs.push(len, d);
    }
  }
  for (let i = 0; i < n; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx);
  windToNormals(g);
  return g;
}
// a flat ring (outer outline minus inner outline), e.g. a rubber gasket face
export function ring(outerPts, innerPts, map, normal) { return flatPanel(outerPts, [innerPts], map, normal); }

// A profile (list of [x, y] in the car's cross-section) swept along z from z0 to z1. Normals from the profile's
// segments, pointing away from the car's centre line (out = true) or towards it. uv: u = z, v = distance along the profile.
export function loft(profile, z0, z1, { out = true, smooth = true } = {}) {
  const n = profile.length, pos = [], nor = [], uvs = [], idx = [];
  const segN = []; for (let i = 0; i < n - 1; i++) { const [xa, ya] = profile[i], [xb, yb] = profile[i + 1]; let nx = yb - ya, ny = -(xb - xa); const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l; const mx = (xa + xb) / 2, my = (ya + yb) / 2 - 1.2; if ((nx * mx + ny * my > 0) !== out) { nx = -nx; ny = -ny; } segN.push([nx, ny]); }
  let L = 0; const Ls = [0]; for (let i = 1; i < n; i++) { L += Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]); Ls.push(L); }
  if (smooth) {
    for (let i = 0; i < n; i++) {
      const a = segN[Math.max(0, i - 1)], b = segN[Math.min(n - 2, i)]; let nx = a[0] + b[0], ny = a[1] + b[1]; const l = Math.hypot(nx, ny) || 1;
      for (const z of [z0, z1]) { pos.push(profile[i][0], profile[i][1], z); nor.push(nx / l, ny / l, 0); uvs.push(z, Ls[i]); }
    }
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  } else {
    for (let i = 0; i < n - 1; i++) { const b = pos.length / 3; for (const k of [i, i + 1]) for (const z of [z0, z1]) { pos.push(profile[k][0], profile[k][1], z); nor.push(segN[i][0], segN[i][1], 0); uvs.push(z, Ls[k]); } idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx);
  windToNormals(g);
  return g;
}
// make every triangle's winding agree with its vertices' normals
export function windToNormals(g) {
  const p = g.attributes.position, n = g.attributes.normal, ix = g.index.array, A = new THREE.Vector3(), B = new THREE.Vector3(), Cc = new THREE.Vector3(), N = new THREE.Vector3();
  for (let i = 0; i < ix.length; i += 3) {
    A.fromBufferAttribute(p, ix[i]); B.fromBufferAttribute(p, ix[i + 1]); Cc.fromBufferAttribute(p, ix[i + 2]); N.fromBufferAttribute(n, ix[i]).add(_n2.fromBufferAttribute(n, ix[i + 1])).add(_n2.fromBufferAttribute(n, ix[i + 2]));
    B.sub(A); Cc.sub(A); if (B.cross(Cc).dot(N) < 0) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
  }
  return g;
}
const _n2 = new THREE.Vector3();

// a polyline with rounded corners (radius r, seg points per bend)
export function roundPath(pts, r = 0.08, seg = 6) {
  if (pts.length < 3) return pts.map((p) => p.clone());
  const out = [pts[0].clone()];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i], a = pts[i - 1].clone().sub(p), b = pts[i + 1].clone().sub(p), la = a.length(), lb = b.length(); a.normalize(); b.normalize();
    const ang = Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1)); if (ang > Math.PI - 1e-3) { out.push(p.clone()); continue; }
    const t = Math.min(r / Math.tan(ang / 2), la * 0.48, lb * 0.48);
    const s = p.clone().addScaledVector(a, t), e = p.clone().addScaledVector(b, t);
    for (let k = 0; k <= seg; k++) { const u = k / seg; const q = new THREE.Vector3().copy(s).multiplyScalar((1 - u) * (1 - u)).addScaledVector(p, 2 * u * (1 - u)).addScaledVector(e, u * u); out.push(q); }
  }
  out.push(pts[pts.length - 1].clone()); return out;
}
class Poly extends THREE.Curve {
  constructor(pts) { super(); this.pts = pts; this.L = [0]; for (let i = 1; i < pts.length; i++) this.L.push(this.L[i - 1] + pts[i].distanceTo(pts[i - 1])); this.len = this.L[this.L.length - 1]; }
  getPoint(t, out = new THREE.Vector3()) { const d = t * this.len, L = this.L; let i = 1; while (i < L.length - 1 && L[i] < d) i++; const k = (d - L[i - 1]) / Math.max(1e-6, L[i] - L[i - 1]); return out.copy(this.pts[i - 1]).lerp(this.pts[i], k); }
}
// a tube along points (Vector3), radius, radial segments; uv u in metres along the tube
export function tube(pts, radius, { radial = 10, r = 0.08, seg = 6, closed = false, caps = true } = {}) {
  const P = roundPath(pts, r, seg), curve = new Poly(P);
  const g = new THREE.TubeGeometry(curve, Math.max(1, P.length - 1) * 1, radius, radial, closed);
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * curve.len);
  if (!caps || closed) return g;
  const parts = [g];
  for (const end of [0, 1]) { const p = curve.getPoint(end), t = curve.getTangent(end); const c = new THREE.CircleGeometry(radius, radial); c.lookAt(t.clone().multiplyScalar(end ? 1 : -1)); c.translate(p.x, p.y, p.z); parts.push(c); }
  return mergeGeometries(parts, false);
}
export const V = (x, y, z) => new THREE.Vector3(x, y, z);
export function box(w, h, d, x, y, z) { return new THREE.BoxGeometry(w, h, d).translate(x, y, z); }
export function cyl(r1, r2, h, x, y, z, { seg = 12, rx = 0, rz = 0, open = false } = {}) { const g = new THREE.CylinderGeometry(r1, r2, h, seg, 1, open); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); return g.translate(x, y, z); }
// box UVs in metres on each face, grain along the longest horizontal axis
export function boxUV(geo, tile = 1) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) { const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i)); let u, v; if (ay >= ax && ay >= az) { u = p.getZ(i); v = p.getX(i); } else if (ax >= az) { u = p.getZ(i); v = p.getY(i); } else { u = p.getX(i); v = p.getY(i); } uv.setXY(i, u / tile, v / tile); }
  return geo;
}
