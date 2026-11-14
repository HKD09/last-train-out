// Geometry helpers: a batching builder that merges static pieces by material,
// and PanelSurface, a wall/floor/ceiling made of small panels that rockets can blow off.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash2, smoothstep, clamp } from './util.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();

function prep(geo) {
  for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') geo.deleteAttribute(k);
  if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
  if (!geo.index) {
    const n = geo.attributes.position.count; const idx = new (n > 65535 ? Uint32Array : Uint16Array)(n);
    for (let i = 0; i < n; i++) idx[i] = i; geo.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  geo.morphAttributes = {};
  return geo;
}

// box-projected UVs in metres so textures line up across neighbouring pieces
export function worldUV(geo, sx = 1, sy = 1) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ay >= ax && ay >= az) { u = p.getX(i); v = p.getZ(i); }
    else if (ax >= az) { u = p.getZ(i); v = p.getY(i); }
    else { u = p.getX(i); v = p.getY(i); }
    uv.setXY(i, u / sx, v / sy);
  }
}

function flipWinding(geo) {
  const idx = geo.index.array;
  for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
}

export function xform(o = {}) {
  _e.set(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ'); _q.setFromEuler(_e);
  _s.set(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1); _p.set(o.x || 0, o.y || 0, o.z || 0);
  return _m.compose(_p, _q, _s);
}

export class Builder {
  constructor() {
    this.b = new Map(); // key -> { mat, cast, geos }
    this.solid = { stone: [], metal: [], glass: [], wood: [], soft: [] };
    this.colliders = []; this.pre = null; this.flip = false;
  }
  add(geo, mat, o = {}) {
    prep(geo);
    geo.applyMatrix4(o.m || xform(o));
    if (this.pre) { geo.applyMatrix4(this.pre); if (this.flip) flipWinding(geo); }
    if (o.uvRect) { const uv = geo.attributes.uv, r = o.uvRect; for (let i = 0; i < uv.count; i++) uv.setXY(i, r[0] + uv.getX(i) * (r[2] - r[0]), r[1] + uv.getY(i) * (r[3] - r[1])); }
    const ts = mat.userData.ts || [1, 1];
    if (o.uv !== 'keep') worldUV(geo, ts[0], ts[1]);
    else if (o.uvMul) { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * o.uvMul[0], uv.getY(i) * o.uvMul[1]); }
    const cast = o.cast !== false;
    const key = mat.uuid + (cast ? 'c' : 'n');
    let e = this.b.get(key); if (!e) { e = { mat, cast, geos: [] }; this.b.set(key, e); }
    e.geos.push(geo);
    if (o.solid) this.solid[o.solid].push(geo);
    return geo;
  }
  // box centred at x,y,z
  box(mat, w, h, d, x, y, z, o = {}) { return this.add(new THREE.BoxGeometry(w, h, d), mat, { x, y, z, ...o }); }
  // box sitting on y0
  boxB(mat, w, h, d, x, y0, z, o = {}) { return this.box(mat, w, h, d, x, y0 + h / 2, z, o); }
  cyl(mat, r1, r2, h, x, y, z, o = {}) {
    const ts = mat.userData.ts || [1, 1]; const seg = o.seg || 12;
    const geo = new THREE.CylinderGeometry(r1, r2, h, seg, 1, !!o.open);
    return this.add(geo, mat, { x, y, z, uv: 'keep', uvMul: [Math.max(1, Math.round(6.283 * Math.max(r1, r2) / ts[0])), h / ts[1]], ...o });
  }
  // invisible collision-only box
  solidBox(type, w, h, d, x, y, z, o = {}) {
    const geo = prep(new THREE.BoxGeometry(w, h, d)); geo.applyMatrix4(xform({ x, y, z, ...o }));
    if (this.pre) { geo.applyMatrix4(this.pre); if (this.flip) flipWinding(geo); }
    this.solid[type].push(geo);
  }
  collider(x0, z0, x1, z1) { this.colliders.push({ x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1) }); }
  // merged geometry per material, without making meshes (used for instancing)
  finishGeoms() {
    const out = [];
    for (const e of this.b.values()) { if (!e.geos.length) continue; out.push({ mat: e.mat, geo: mergeGeometries(e.geos, false) }); for (const gg of e.geos) gg.dispose(); }
    this.b.clear(); return out;
  }
  // merge everything into meshes under group; returns the collision meshes (invisible)
  finish(group, { bin = 16 } = {}) {
    const meshes = [];
    for (const e of this.b.values()) {
      if (!e.geos.length) continue;
      const geo = mergeGeometries(e.geos, false);
      const mesh = new THREE.Mesh(geo, e.mat); mesh.castShadow = e.cast; mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false; group.add(mesh); meshes.push(mesh);
    }
    const solids = [];
    for (const [type, list] of Object.entries(this.solid)) {
      if (!list.length) continue;
      const bins = new Map();
      for (const geo of list) {
        geo.computeBoundingBox(); const cz = (geo.boundingBox.min.z + geo.boundingBox.max.z) / 2;
        const k = Math.floor(cz / bin); if (!bins.has(k)) bins.set(k, []); bins.get(k).push(geo);
      }
      for (const geos of bins.values()) {
        const geo = mergeGeometries(geos, false); geo.computeBoundingSphere(); geo.computeBoundingBox();
        const mesh = new THREE.Mesh(geo, solidMat); mesh.visible = false; mesh.userData.surf = type; mesh.matrixAutoUpdate = false;
        group.add(mesh); solids.push(mesh);
      }
    }
    for (const e of this.b.values()) for (const gg of e.geos) gg.dispose();
    this.b.clear();
    return { meshes, solids };
  }
}
const solidMat = new THREE.MeshBasicMaterial({ visible: false });

// ---------------------------------------------------------------------------
// PanelSurface: a flat or curved surface divided into panels. Panels can be blown off
// (revealing a rough backing a few centimetres behind) and scorched. Ray tests are analytic.
// shape: { type:'plane', o:[x,y,z], u:[..], v:[..], uLen, vLen }   normal = u x v (must face into the room)
//     or { type:'arc', cx, cy, R, a0, a1, z0, z1 }                  a cylinder section along z, normal faces the axis
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
export class PanelSurface {
  constructor({ shape, panel = 0.4, mat, backMat = null, depth = 0.06, ts, uvOff = [0, 0], macro = null, hole = null, surf = 'stone', cast = false, group, chipHp = 3, tornMat = null }) {
    this.shape = shape; this.depth = depth; this.surf = surf; this.hasBack = !!backMat; this.chipHp = chipHp; this.tornMat = tornMat; this.torn = null;
    const S = shape;
    if (S.type === 'plane') {
      this.o = new THREE.Vector3(...S.o); this.u = new THREE.Vector3(...S.u).normalize(); this.v = new THREE.Vector3(...S.v).normalize();
      this.n = new THREE.Vector3().crossVectors(this.u, this.v).normalize();
      this.uLen = S.uLen; this.vLen = S.vLen;
    } else {
      this.uLen = Math.abs(S.z1 - S.z0); this.vLen = Math.abs(S.a1 - S.a0) * S.R;
    }
    const nu = this.nu = Math.max(1, Math.round(this.uLen / panel)), nv = this.nv = Math.max(1, Math.round(this.vLen / panel));
    ts = ts || mat.userData.ts || [1, 1];
    const N = nu * nv;
    this.alive = new Uint8Array(N); // 1 alive, 0 blown off, 2 hole (never existed)
    this.hits = new Uint8Array(N); // bullet strikes taken so far
    const pos = new Float32Array(N * 12), nor = new Float32Array(N * 12), uv = new Float32Array(N * 8), col = new Float32Array(N * 12);
    const idx = new Uint32Array(N * 6);
    const P = new THREE.Vector3(), Nn = new THREE.Vector3();
    const cu = [0, 1, 1, 0], cvv = [0, 0, 1, 1];
    let live = 0;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const k = j * nu + i;
      const isHole = hole ? hole((i + 0.5) / nu * this.uLen, (j + 0.5) / nv * this.vLen) : false;
      this.alive[k] = isHole ? 2 : 1;
      for (let q = 0; q < 4; q++) {
        const uu = (i + cu[q]) / nu, vv = (j + cvv[q]) / nv;
        this.point(uu, vv, P, Nn);
        const b = k * 12 + q * 3;
        if (isHole) { this.point((i + 0.5) / nu, (j + 0.5) / nv, P, Nn); }
        pos[b] = P.x; pos[b + 1] = P.y; pos[b + 2] = P.z; nor[b] = Nn.x; nor[b + 1] = Nn.y; nor[b + 2] = Nn.z;
        uv[k * 8 + q * 2] = uu * this.uLen / ts[0] + uvOff[0]; uv[k * 8 + q * 2 + 1] = vv * this.vLen / ts[1] + uvOff[1];
        let m = macro ? macro(P.x, P.y, P.z, uu * this.uLen, vv * this.vLen, i, j) : 1;
        if (typeof m === 'number') { col[b] = col[b + 1] = col[b + 2] = m; } else { col[b] = m[0]; col[b + 1] = m[1]; col[b + 2] = m[2]; }
      }
      if (!isHole) { const a = k * 4; idx[live++] = a; idx[live++] = a + 1; idx[live++] = a + 2; idx[live++] = a; idx[live++] = a + 2; idx[live++] = a + 3; }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(idx.subarray(0, live), 1));
    geo.computeBoundingSphere(); geo.computeBoundingBox();
    this.bbox = geo.boundingBox.clone(); this.pa = pos; this.ca = col; this.posAttr = geo.attributes.position; this.colAttr = geo.attributes.color;
    this.mesh = new THREE.Mesh(geo, mat); this.mesh.receiveShadow = true; this.mesh.castShadow = cast; this.mesh.matrixAutoUpdate = false;
    this.group = group; group.add(this.mesh);
    if (backMat) { // backing surface behind the panels: coarse quads, finer around openings
      const cu2 = 4, cv2 = S.type === 'arc' ? 2 : 4;
      const bp = [], bn = [], buv = [], bi = [];
      const bts = backMat.userData.ts || [1.5, 1.5];
      const quad = (i0, j0, i1, j1) => {
        const a = bp.length / 3;
        for (const [ii, jj] of [[i0, j0], [i1, j0], [i1, j1], [i0, j1]]) { this.point(ii / nu, jj / nv, P, Nn); P.addScaledVector(Nn, -depth); bp.push(P.x, P.y, P.z); bn.push(Nn.x, Nn.y, Nn.z); buv.push(ii / nu * this.uLen / bts[0], jj / nv * this.vLen / bts[1]); }
        bi.push(a, a + 1, a + 2, a, a + 2, a + 3);
      };
      for (let j = 0; j < nv; j += cv2) for (let i = 0; i < nu; i += cu2) {
        const i1 = Math.min(nu, i + cu2), j1 = Math.min(nv, j + cv2); let holes = 0, cells = 0;
        for (let jj = j; jj < j1; jj++) for (let ii = i; ii < i1; ii++) { cells++; if (this.alive[jj * nu + ii] === 2) holes++; }
        if (holes === 0) quad(i, j, i1, j1);
        else if (holes < cells) for (let jj = j; jj < j1; jj++) for (let ii = i; ii < i1; ii++) if (this.alive[jj * nu + ii] !== 2) quad(ii, jj, ii + 1, jj + 1);
      }
      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); bg.setAttribute('normal', new THREE.Float32BufferAttribute(bn, 3)); bg.setAttribute('uv', new THREE.Float32BufferAttribute(buv, 2)); bg.setIndex(bi);
      this.back = new THREE.Mesh(bg, backMat); this.back.matrixAutoUpdate = false; this.back.receiveShadow = true; group.add(this.back);
    }
  }
  // Put several surfaces that share a material into one mesh (one draw call). Each keeps its own panels.
  static merge(list, group, cast = false) {
    if (list.length < 2) return;
    let nV = 0, nI = 0; for (const s of list) { nV += s.posAttr.count; nI += s.mesh.geometry.index.count; }
    const pos = new Float32Array(nV * 3), nor = new Float32Array(nV * 3), uv = new Float32Array(nV * 2), col = new Float32Array(nV * 3), idx = new Uint32Array(nI);
    let vo = 0, io = 0;
    for (const s of list) {
      const g = s.mesh.geometry, n = s.posAttr.count;
      pos.set(g.attributes.position.array, vo * 3); nor.set(g.attributes.normal.array, vo * 3); uv.set(g.attributes.uv.array, vo * 2); col.set(g.attributes.color.array, vo * 3);
      const ia = g.index.array; for (let i = 0; i < ia.length; i++) idx[io + i] = ia[i] + vo;
      s._vo = vo; vo += n; io += ia.length;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1)); geo.computeBoundingSphere(); geo.computeBoundingBox();
    const mesh = new THREE.Mesh(geo, list[0].mesh.material); mesh.receiveShadow = true; mesh.castShadow = cast; mesh.matrixAutoUpdate = false; group.add(mesh);
    for (const s of list) {
      group.remove(s.mesh); s.mesh.geometry.dispose(); const n = s.posAttr.count;
      s.pa = pos.subarray(s._vo * 3, (s._vo + n) * 3); s.ca = col.subarray(s._vo * 3, (s._vo + n) * 3); s.posAttr = geo.attributes.position; s.colAttr = geo.attributes.color; s.mesh = mesh;
    }
  }
  point(uu, vv, P, Nn) {
    const S = this.shape;
    if (S.type === 'plane') {
      P.copy(this.o).addScaledVector(this.u, uu * this.uLen).addScaledVector(this.v, vv * this.vLen); if (Nn) Nn.copy(this.n);
    } else {
      const a = S.a0 + vv * (S.a1 - S.a0), ca = Math.cos(a), sa = Math.sin(a);
      P.set(S.cx + S.R * ca, S.cy + S.R * sa, S.z0 + uu * (S.z1 - S.z0)); if (Nn) Nn.set(-ca, -sa, 0);
    }
  }
  // ro, rd in the local space of the group. Returns { t, panel, back } or null.
  raycast(ro, rd, tMax, out) {
    const S = this.shape; let t, uu, vv;
    if (S.type === 'plane') {
      const denom = rd.dot(this.n); if (denom > -1e-6) return null;
      t = _a.copy(this.o).sub(ro).dot(this.n) / denom; if (t < 0 || t > tMax) return null;
      _b.copy(ro).addScaledVector(rd, t).sub(this.o);
      uu = _b.dot(this.u) / this.uLen; vv = _b.dot(this.v) / this.vLen;
      if (uu < 0 || uu >= 1 || vv < 0 || vv >= 1) return null;
      const k = Math.floor(vv * this.nv) * this.nu + Math.floor(uu * this.nu);
      if (this.alive[k] === 2) return null;
      if (this.alive[k] === 0) { if (!this.hasBack) return null; t += this.depth / -denom; if (t > tMax) return null; out.back = true; } else out.back = false;
      out.t = t; out.k = k; out.n = this.n; out.surface = this; return out;
    }
    const ox = ro.x - S.cx, oy = ro.y - S.cy, a = rd.x * rd.x + rd.y * rd.y; if (a < 1e-9) return null;
    const b = 2 * (ox * rd.x + oy * rd.y);
    for (let pass = 0; pass < 2; pass++) {
      const R = S.R + (pass ? this.depth : 0), c = ox * ox + oy * oy - R * R, disc = b * b - 4 * a * c; if (disc < 0) return null;
      t = (-b + Math.sqrt(disc)) / (2 * a); if (t < 0 || t > tMax) return null;
      const px = ox + rd.x * t, py = oy + rd.y * t, pz = ro.z + rd.z * t;
      let ang = Math.atan2(py, px); if (ang < S.a0 - 1e-4) ang += Math.PI * 2;
      vv = (ang - S.a0) / (S.a1 - S.a0); uu = (pz - S.z0) / (S.z1 - S.z0);
      if (uu < 0 || uu >= 1 || vv < 0 || vv >= 1) return null;
      const k = Math.floor(vv * this.nv) * this.nu + Math.floor(uu * this.nu);
      if (this.alive[k] === 2) return null;
      if (this.alive[k] === 0 && pass === 0) { if (!this.hasBack) return null; continue; }
      out.t = t; out.k = k; out.back = pass === 1; out.n = _c.set(-px, -py, 0).normalize(); out.surface = this; return out;
    }
    return null;
  }
  centre(k, out) { const pa = this.pa, b = k * 12; return out.set((pa[b] + pa[b + 6]) / 2, (pa[b + 1] + pa[b + 7]) / 2, (pa[b + 2] + pa[b + 8]) / 2); }
  // take one panel off; returns its centre (local to the group)
  remove(k) {
    if (this.alive[k] !== 1) return null; const pa = this.pa, b = k * 12; const c = this.centre(k, new THREE.Vector3());
    this.alive[k] = 0; for (let q = 0; q < 4; q++) { pa[b + q * 3] = c.x; pa[b + q * 3 + 1] = c.y; pa[b + q * 3 + 2] = c.z; }
    this.posAttr.needsUpdate = true; return c;
  }
  // a bullet strikes panel k: it cracks (darkens), and after enough strikes it falls off. Returns the centre if it fell.
  chip(k, n = 1) {
    if (this.alive[k] !== 1 || !this.chipHp) return null;
    this.hits[k] = Math.min(250, this.hits[k] + n);
    if (this.hits[k] >= this.chipHp) return this.remove(k);
    const ca = this.ca, b = k * 12; for (let i = 0; i < 12; i++) ca[b + i] *= 0.9; this.colAttr.needsUpdate = true; return null;
  }
  // a bullet goes into a hole: the edge of the hole crumbles a little more
  chipNear(k, n = 1) {
    const i = k % this.nu, j = Math.floor(k / this.nu), di = Math.floor(Math.random() * 3) - 1, dj = Math.floor(Math.random() * 3) - 1, ni = i + di, nj = j + dj;
    if ((!di && !dj) || ni < 0 || nj < 0 || ni >= this.nu || nj >= this.nv) return null; return this.chip(nj * this.nu + ni, n);
  }
  // age the surface at build time: knock out a few clusters of panels without any soot
  predamage(rng, clusters, maxR = 0.5, keep = null) {
    const N = this.nu * this.nv, c = new THREE.Vector3(), d = new THREE.Vector3();
    for (let q = 0; q < clusters; q++) {
      const k0 = rng.int(0, N - 1); if (this.alive[k0] !== 1) continue; this.centre(k0, c); if (keep && !keep(c)) continue; const r = rng.f(0.12, maxR);
      const i0 = k0 % this.nu, j0 = Math.floor(k0 / this.nu), span = 4;
      for (let j = Math.max(0, j0 - span); j <= Math.min(this.nv - 1, j0 + span); j++) for (let i = Math.max(0, i0 - span); i <= Math.min(this.nu - 1, i0 + span); i++) {
        const k = j * this.nu + i; if (this.alive[k] !== 1) continue; this.centre(k, d); if (d.distanceTo(c) < r * (0.6 + 0.6 * hash2(k, q))) this.remove(k);
      }
    }
  }
  // p is local to the group. Removes panels within r, scorches around. Returns centres of removed panels.
  blast(p, r, seed = 0) {
    const pa = this.pa, ca = this.ca;
    if (this.bbox.distanceToPoint(p) > r * 2.6) return [];
    const removed = [], gone = []; let touched = false;
    const N = this.nu * this.nv;
    for (let k = 0; k < N; k++) {
      const b = k * 12;
      if (this.alive[k] === 1) {
        const cx = (pa[b] + pa[b + 6]) / 2, cy = (pa[b + 1] + pa[b + 7]) / 2, cz = (pa[b + 2] + pa[b + 8]) / 2;
        const d = Math.hypot(cx - p.x, cy - p.y, cz - p.z);
        if (d < r * (0.62 + 0.55 * hash2(k + seed, k * 3 + 7))) {
          this.alive[k] = 0; removed.push(new THREE.Vector3(cx, cy, cz)); gone.push(k);
          for (let q = 0; q < 4; q++) { pa[b + q * 3] = cx; pa[b + q * 3 + 1] = cy; pa[b + q * 3 + 2] = cz; }
          touched = true; continue;
        }
      }
      if (this.alive[k] !== 1) continue;
      for (let q = 0; q < 4; q++) {
        const i = b + q * 3, d = Math.hypot(pa[i] - p.x, pa[i + 1] - p.y, pa[i + 2] - p.z);
        if (d < r * 2.4) {
          const kk = 0.05 + 0.95 * smoothstep(r * 0.9, r * 2.6, d + (hash2(i, 5) - 0.5) * r * 0.6);
          ca[i] *= kk; ca[i + 1] *= kk * 0.97; ca[i + 2] *= kk * 0.94; touched = true;
        }
      }
    }
    if (touched) { this.posAttr.needsUpdate = true; this.colAttr.needsUpdate = true; }
    if (gone.length && this.tornMat) this.tear(gone, seed);
    return removed;
  }
  // jagged, bent-in strips of sheet metal around the edge of a hole (for surfaces with nothing behind them)
  tear(gone, seed) {
    if (!this.torn) {
      const cap = 900, g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cap * 9), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(cap * 9), 3));
      g.setDrawRange(0, 0); const m = new THREE.Mesh(g, this.tornMat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.castShadow = false; this.group.add(m);
      this.torn = { g, n: 0, cap, mesh: m };
    }
    const T = this.torn, pa = T.g.attributes.position.array, na = T.g.attributes.normal.array, nu = this.nu, nv = this.nv;
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), Nn = new THREE.Vector3(), mid = new THREE.Vector3(), into = new THREE.Vector3(), e = new THREE.Vector3();
    const tri = (a, b, c) => { if (T.n >= T.cap) return; const o = T.n * 9; pa.set([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z], o); for (let q = 0; q < 3; q++) na.set([Nn.x, Nn.y, Nn.z], o + q * 3); T.n++; };
    for (const k of gone) {
      const i = k % nu, j = Math.floor(k / nu);
      const edges = [[i, j, i + 1, j, 0, -1], [i + 1, j, i + 1, j + 1, 1, 0], [i + 1, j + 1, i, j + 1, 0, 1], [i, j + 1, i, j, -1, 0]];
      for (const [i0, j0, i1, j1, di, dj] of edges) {
        const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= nu || nj >= nv || this.alive[nj * nu + ni] !== 1) continue; // only where the neighbour is still there
        this.point(i0 / nu, j0 / nv, A, Nn); this.point(i1 / nu, j1 / nv, B, Nn); this.point((i + 0.5) / nu, (j + 0.5) / nv, mid, Nn);
        into.copy(mid).sub(_a.copy(A).add(B).multiplyScalar(0.5)).normalize(); e.subVectors(B, A);
        const segs = 3; for (let s = 0; s < segs; s++) {
          const h = hash2(k * 7 + s + seed, i0 * 13 + j0 * 5 + s), h2 = hash2(k + s * 3, seed + 11);
          const a = _b.copy(A).addScaledVector(e, s / segs), b = _c.copy(A).addScaledVector(e, (s + 1) / segs);
          C.copy(A).addScaledVector(e, (s + 0.2 + 0.6 * h) / segs).addScaledVector(into, 0.04 + 0.13 * h2).addScaledVector(Nn, -(0.02 + 0.12 * h));
          tri(a, b, C);
        }
      }
    }
    T.g.setDrawRange(0, T.n * 3); T.g.attributes.position.needsUpdate = true; T.g.attributes.normal.needsUpdate = true;
  }
  dispose() { this.mesh.geometry.dispose(); if (this.back) this.back.geometry.dispose(); if (this.torn) this.torn.g.dispose(); }
}
