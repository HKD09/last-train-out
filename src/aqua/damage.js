// The building takes damage (Aqua Line stations). The kit's walls, columns, stair core and floor are merged meshes with
// their own shading, so they are not cut up; damage is laid over them as decals projected onto the real faces (clipped
// to them, so nothing hangs in the air past an edge or a corner, and round columns are wrapped), plus real pieces:
//   a rocket: soot, a web of cracks through the cladding, slabs broken away to the grey bedding behind, chunks of the
//     right colour bouncing on the floor, a dust cloud that hangs, ceiling slats knocked loose or hanging, strip lights
//     and lamps killed, posters burnt off the glass; on the floor a shattered crater
//   bullets: each hit already leaves a chip (impacts.js); enough of them close together break a corner off a slab
// Wall and column marks are drawn in the floor mirror; marks on the floor are not (they would double). Damage stays for
// the rest of the stop.
import * as THREE from 'three';
import { RNG } from '../util.js';
import { patchMaterial, LAYER_NOMIRROR } from './shading.js';
import { KIT_LIGHTS } from './station.js';
import { letCanvasGo } from './signs.js';

// ---------------------------------------------------------------- the blast atlas: 2 x 2 cells
//   [0] web of cracks with a crushed centre   [1] slab broken away (bedding showing), A   [2] the same, B   [3] floor crater
const BC = (i) => [(i % 2) / 2, 1 - (Math.floor(i / 2) + 1) / 2, (i % 2 + 1) / 2, 1 - Math.floor(i / 2) / 2];
let _atlas = null;
function blastAtlas() {
  if (_atlas) return _atlas;
  const S = 1024, s = S / 2, rng = new RNG(8123);
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const col = mk(), rough = mk(), nrm = mk(), c = col.getContext('2d'), r = rough.getContext('2d'), nn = nrm.getContext('2d');
  r.fillStyle = '#ececec'; r.fillRect(0, 0, S, S); nn.fillStyle = 'rgb(128,128,255)'; nn.fillRect(0, 0, S, S);
  const H = new Float32Array(S * S);
  const jag = (x, cx, cy, R, n = 26, lo = 0.7, hi = 1.12) => { x.beginPath(); const pts = []; for (let i = 0; i < n; i++) { const a = (i + rng.f(-0.35, 0.35)) / n * Math.PI * 2, rr = R * rng.f(lo, hi); pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]); } pts.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py))); x.closePath(); return pts; };
  const inPoly = (pts, x, y) => { let ins = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins; } return ins; };
  const groove = (pts, w, d) => { // carve a crack line into the height field
    for (let k = 0; k + 1 < pts.length; k++) { const [x0, y0] = pts[k], [x1, y1] = pts[k + 1], L = Math.hypot(x1 - x0, y1 - y0); for (let t = 0; t <= L; t += 0.7) { const x = Math.round(x0 + (x1 - x0) * t / L), y = Math.round(y0 + (y1 - y0) * t / L); for (let dy = -w; dy <= w; dy++) for (let dx = -w; dx <= w; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < S && Y < S) H[Y * S + X] = Math.min(H[Y * S + X], -d * (1 - Math.hypot(dx, dy) / (w + 1))); } } }
  };
  const crackPath = (cx, cy, a, r0, r1, steps) => { const pts = []; let b = a; for (let k = 0; k <= steps; k++) { const rr = r0 + (r1 - r0) * k / steps; b += rng.f(-0.07, 0.07); b += (a - b) * 0.25; pts.push([cx + Math.cos(b) * rr, cy + Math.sin(b) * rr]); } return pts; };
  const line = (pts, w, a) => { c.strokeStyle = `rgba(14,12,11,${a})`; c.lineWidth = w; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); };
  c.lineCap = 'round'; c.lineJoin = 'round';
  // [0] cracked cladding: a few long, angular cracks, not a web; each a dark gap with a chipped pale lip on one side and the
  // face beyond it stepped (a slight offset in the shading); fine branches off them; soot settled darker into them
  { const cx = s / 2, cy = s / 2;
    const g = c.createRadialGradient(cx, cy, 0, cx, cy, s * 0.11); g.addColorStop(0, 'rgba(20,18,16,0.85)'); g.addColorStop(1, 'rgba(26,24,22,0)'); c.fillStyle = g; c.fillRect(0, 0, s, s); // crushed at the centre
    const angular = (x0, y0, a, len, seg) => { const pts = [[x0, y0]]; let x = x0, y = y0, b = a; for (let k = 0; k < seg; k++) { b += rng.f(-0.55, 0.55); b += (a - b) * 0.35; const L = len / seg * rng.f(0.6, 1.4); x += Math.cos(b) * L; y += Math.sin(b) * L; pts.push([x, y]); } return pts; };
    const crackLine = (pts, w) => {
      c.strokeStyle = 'rgba(255,252,246,0.13)'; c.lineWidth = w + 1.2; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x + 1.3, y - 1.1) : c.moveTo(x + 1.3, y - 1.1))); c.stroke(); // the chipped lip
      c.strokeStyle = 'rgba(10,9,8,0.78)'; c.lineWidth = w; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); // the gap, soot in it
      groove(pts, Math.max(1, Math.round(w * 0.6)), 4);
      for (let k = 1; k < pts.length; k++) { const [x0, y0] = pts[k - 1], [x1, y1] = pts[k], nx = -(y1 - y0), ny = x1 - x0, L = Math.hypot(nx, ny) || 1; for (let t = 0; t <= 1; t += 0.05) { const X = Math.round(x0 + (x1 - x0) * t + nx / L * 3), Y = Math.round(y0 + (y1 - y0) * t + ny / L * 3); for (let dy = 0; dy < 6; dy++) for (let dx = 0; dx < 6; dx++) { const xx = X + dx * Math.sign(nx), yy = Y + dy * Math.sign(ny); if (xx >= 0 && yy >= 0 && xx < S && yy < S) H[yy * S + xx] -= 0.6; } } } // the far side stepped down a little
    };
    const n = rng.int(6, 8);
    for (let q = 0; q < n; q++) {
      const a = q / n * 6.283 + rng.f(-0.35, 0.35), len = s * rng.f(0.25, 0.46), p = angular(cx + rng.f(-6, 6), cy + rng.f(-6, 6), a, len, rng.int(4, 7)); crackLine(p, rng.f(1.6, 2.6));
      for (let b = 0; b < 2; b++) if (rng.chance(0.55)) { const k = rng.int(1, p.length - 2), [bx, by] = p[k]; crackLine(angular(bx, by, a + rng.sign() * rng.f(0.5, 1.2), s * rng.f(0.05, 0.14), 3), rng.f(0.8, 1.3)); }
    }
    for (let i = 0; i < 26; i++) { const a = rng.f(0, 6.283), d = Math.sqrt(rng.r()) * s * 0.1; jag(c, cx + Math.cos(a) * d, cy + Math.sin(a) * d, rng.f(2, 6), 7, 0.6, 1.2); c.fillStyle = rng.chance(0.4) ? 'rgba(255,255,255,0.16)' : 'rgba(10,10,10,0.55)'; c.fill(); }
  }
  // [1], [2] slab broken away: grey bedding with trowel ribs, a pale fresh fracture at the edge, a shadow inside the lip
  for (const cell of [1, 2]) {
    const ox = (cell % 2) * s, oy = Math.floor(cell / 2) * s, cx = ox + s / 2, cy = oy + s / 2, R = s * rng.f(0.3, 0.38);
    c.save(); r.save();
    jag(c, cx, cy, R * 1.04, 24, 0.75, 1.08); c.fillStyle = 'rgba(200,196,188,0.14)'; c.fill(); // fresh fracture round the edge, dusted
    const pts = jag(c, cx, cy, R, 24, 0.72, 1.12); c.fillStyle = 'rgba(40,38,35,0.98)'; c.fill(); // the bedding behind the cladding, dark and dusty
    c.save(); c.clip(); for (let i = 0; i < 900; i++) { const x = cx + rng.f(-R, R) * 1.1, y = cy + rng.f(-R, R) * 1.1, w = rng.f(1, 3.5); c.fillStyle = rng.chance(0.4) ? `rgba(92,89,83,${rng.f(0.2, 0.45).toFixed(2)})` : `rgba(18,17,16,${rng.f(0.35, 0.75).toFixed(2)})`; c.fillRect(x, y, w, w); }
    for (let k = -6; k <= 6; k++) { c.strokeStyle = 'rgba(60,58,54,0.35)'; c.lineWidth = rng.f(3, 7); c.beginPath(); const yy = cy + k * R * 0.17; c.moveTo(cx - R * 1.2, yy + rng.f(-4, 4)); c.quadraticCurveTo(cx, yy + rng.f(-12, 12), cx + R * 1.2, yy + rng.f(-4, 4)); c.stroke(); } // trowel ribs in the adhesive
    const g = c.createLinearGradient(cx - R, cy - R, cx + R, cy + R); g.addColorStop(0, 'rgba(0,0,0,0.5)'); g.addColorStop(0.25, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(cx - R * 1.2, cy - R * 1.2, R * 2.4, R * 2.4); // the lip's shadow
    c.restore();
    jag(r, cx, cy, R * 1.1, 24); r.fillStyle = '#f8f8f8'; r.fill();
    for (let y = oy; y < oy + s; y++) for (let x = ox; x < ox + s; x++) { if (inPoly(pts, x, y)) H[y * S + x] -= 7 + rng.r() * 4 + 3 * Math.sin((y - oy) / 9 + Math.sin((x - ox) / 23)) + 2.5 * Math.sin((x - ox) / 5.3 + (y - oy) / 7.1); } // (pitted, with the ribs of the adhesive)
    c.restore(); r.restore();
  }
  // [3] floor crater: tiles shattered round a scorched pit, bedding showing in the middle
  { const ox = s, oy = s, cx = ox + s / 2, cy = oy + s / 2;
    const pts = jag(c, cx, cy, s * 0.17, 22, 0.7, 1.15); c.fillStyle = 'rgba(70,67,62,0.97)'; c.fill();
    c.save(); c.clip(); for (let i = 0; i < 500; i++) { const x = cx + rng.f(-1, 1) * s * 0.2, y = cy + rng.f(-1, 1) * s * 0.2, w = rng.f(1, 4); c.fillStyle = rng.chance(0.5) ? 'rgba(130,126,118,0.5)' : 'rgba(25,24,22,0.55)'; c.fillRect(x, y, w, w); } c.restore();
    for (let q = 0; q < 26; q++) { const a = q / 26 * 6.283 + rng.f(-0.12, 0.12), p = crackPath(cx, cy, a, s * 0.12, s * rng.f(0.25, 0.47), 10); line(p, rng.f(1.4, 3), rng.f(0.6, 0.9)); groove(p, 1, 3); }
    for (let i = 0; i < 40; i++) { const a = rng.f(0, 6.283), d = s * rng.f(0.15, 0.3); jag(c, cx + Math.cos(a) * d, cy + Math.sin(a) * d, rng.f(4, 14), 6, 0.6, 1.2); c.fillStyle = rng.chance(0.4) ? 'rgba(90,87,82,0.85)' : 'rgba(255,255,255,0.2)'; c.fill(); }
    for (let y = oy; y < oy + s; y++) for (let x = ox; x < ox + s; x++) if (inPoly(pts, x, y)) H[y * S + x] -= 10;
  }
  // height -> normals (canvas y down, texture v up)
  const img = nn.getImageData(0, 0, S, S), d = img.data, k = 0.8;
  for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) { const hx = (H[y * S + x + 1] - H[y * S + x - 1]) * 0.5, hy = (H[(y + 1) * S + x] - H[(y - 1) * S + x]) * 0.5; let nx = -hx * k, ny = hy * k, nz = 1; const l = Math.hypot(nx, ny, nz); const o = (y * S + x) * 4; d[o] = (nx / l * 0.5 + 0.5) * 255; d[o + 1] = (ny / l * 0.5 + 0.5) * 255; d[o + 2] = (nz / l * 0.5 + 0.5) * 255; }
  nn.putImageData(img, 0, 0);
  const tex = (cv, srgb) => { const t = new THREE.CanvasTexture(cv); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; return t; };
  _atlas = { map: tex(col, true), rough: tex(rough, false), normal: tex(nrm, false) }; for (const t of Object.values(_atlas)) { t.userData.shared = true; t.onUpdate = letCanvasGo; } // (once for the run; the canvases go once uploaded)
  return _atlas;
}
let _soot = null;
function sootTex() { // a soft-edged soot burst with streaks thrown out from the centre
  if (_soot) return _soot;
  const S = 512, cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d'), rng = new RNG(77);
  const g = c.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); g.addColorStop(0, 'rgba(6,5,4,0.92)'); g.addColorStop(0.32, 'rgba(10,9,8,0.78)'); g.addColorStop(0.62, 'rgba(16,14,12,0.34)'); g.addColorStop(0.9, 'rgba(18,16,14,0.05)'); g.addColorStop(1, 'rgba(18,16,14,0)'); c.fillStyle = g; c.fillRect(0, 0, S, S);
  for (let i = 0; i < 70; i++) { const a = rng.f(0, 6.283), len = S * rng.f(0.22, 0.48); c.save(); c.translate(S / 2, S / 2); c.rotate(a); const gl = c.createLinearGradient(0, 0, len, 0); gl.addColorStop(0, 'rgba(6,5,4,0.55)'); gl.addColorStop(1, 'rgba(6,5,4,0)'); c.fillStyle = gl; c.beginPath(); c.moveTo(0, -S * rng.f(0.01, 0.03)); c.lineTo(len, 0); c.lineTo(0, S * rng.f(0.01, 0.03)); c.fill(); c.restore(); }
  c.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 900; i++) { const a = rng.f(0, 6.283), rr = S * rng.f(0.2, 0.5), x = S / 2 + Math.cos(a) * rr, y = S / 2 + Math.sin(a) * rr, w = rng.f(2, 9), gg = c.createRadialGradient(x, y, 0, x, y, w); gg.addColorStop(0, `rgba(0,0,0,${rng.f(0.15, 0.4).toFixed(2)})`); gg.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = gg; c.fillRect(x - w, y - w, w * 2, w * 2); } // (soft flecks of clean wall in the soot, not squares)
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.userData.shared = true; t.onUpdate = letCanvasGo; _soot = t; return t;
}
function mats(S) {
  if (S.aqua.damageMats) return S.aqua.damageMats;
  const A = blastAtlas();
  const mk = (o, key, ro) => { const m = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 - ro, roughness: 1, metalness: 0, ...o }); m.userData.ts = [1, 1]; patchMaterial(m, KIT_LIGHTS, { strips: 1, spec: 1, nmap: !!o.normalMap, extraKey: key }); S.disposables.push(m); return m; };
  S.aqua.damageMats = { blast: mk({ map: A.map, roughnessMap: A.rough, normalMap: A.normal }, 'blastdecal', 3), soot: mk({ map: sootTex(), roughness: 1 }, 'sootdecal', 1) };
  return S.aqua.damageMats;
}

// ---------------------------------------------------------------- decals projected onto the real faces
// the station's drawn, fixed, opaque meshes (not props, not decals), with their world boxes; made once per station
function targets(S) {
  if (S.aqua.dmgTargets) return S.aqua.dmgTargets;
  const out = [], props = new Set(S.props.map((p) => p.group)), box = new THREE.Box3();
  const isProp = (o) => { for (let p = o; p; p = p.parent) if (props.has(p)) return true; return false; };
  S.group.updateMatrixWorld(true);
  S.aqua.kitRoot.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || !o.visible || !o.geometry || !o.geometry.attributes.normal) return; const m = o.material;
    if (!m || Array.isArray(m) || m.transparent || (m.polygonOffset && m.userData.finish !== 'sign') || !m.isMeshStandardMaterial || isProp(o)) return; // (signs on the faces take it too)
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
    out.push({ mesh: o, box: box.clone(), floor: o.name === 'floor' });
  });
  return (S.aqua.dmgTargets = out);
}
const _m = new THREE.Matrix4(), _mi = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1), _s = new THREE.Vector3(1, 1, 1);
// project a w x h decal (depth d both ways along n) centred at world point p onto every target face it covers that faces n
// (within ~70 degrees); uv = the cell rect; returns a mesh in S.group (station frame) or null
function project(S, p, n, w, h, d, rot, uv, mat, { layer = 0, onlyFloor = null, minFacing = 0.35 } = {}) {
  _q.setFromUnitVectors(_z, _n.copy(n).normalize()); if (rot) _q.multiply(new THREE.Quaternion().setFromAxisAngle(_z, rot));
  _m.compose(p, _q, _s); _mi.copy(_m).invert(); // world -> decal space (x, y across, z out of the surface)
  const lim = new THREE.Box3(new THREE.Vector3(-w / 2, -h / 2, -d), new THREE.Vector3(w / 2, h / 2, d)), wbox = lim.clone().applyMatrix4(_m);
  const pos = [], nor = [], uvs = [], gz = S.group.position.z;
  const planes = [[1, 0, 0, w / 2], [-1, 0, 0, w / 2], [0, 1, 0, h / 2], [0, -1, 0, h / 2], [0, 0, 1, d], [0, 0, -1, d]];
  const clip = (poly) => { for (const [px, py, pz, pd] of planes) { const out = []; for (let i = 0; i < poly.length; i++) { const A = poly[i], B = poly[(i + 1) % poly.length], da = pd - (A.p.x * px + A.p.y * py + A.p.z * pz), db = pd - (B.p.x * px + B.p.y * py + B.p.z * pz); if (da >= 0) out.push(A); if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push({ p: A.p.clone().lerp(B.p, t), n: A.n.clone().lerp(B.n, t) }); } } poly = out; if (poly.length < 3) return poly; } return poly; };
  for (const T of targets(S)) {
    if (onlyFloor !== null && T.floor !== onlyFloor) continue; if (!T.box.intersectsBox(wbox)) continue;
    const g = T.mesh.geometry, P = g.attributes.position, N = g.attributes.normal, I = g.index, mw = T.mesh.matrixWorld, nm = new THREE.Matrix3().getNormalMatrix(mw), cnt = I ? I.count : P.count;
    const toD = new THREE.Matrix4().multiplyMatrices(_mi, mw);
    for (let i = 0; i + 2 < cnt; i += 3) {
      const ia = I ? I.getX(i) : i, ib = I ? I.getX(i + 1) : i + 1, ic = I ? I.getX(i + 2) : i + 2;
      _a.fromBufferAttribute(P, ia).applyMatrix4(toD); _b.fromBufferAttribute(P, ib).applyMatrix4(toD); _c.fromBufferAttribute(P, ic).applyMatrix4(toD);
      if (Math.max(_a.x, _b.x, _c.x) < -w / 2 || Math.min(_a.x, _b.x, _c.x) > w / 2 || Math.max(_a.y, _b.y, _c.y) < -h / 2 || Math.min(_a.y, _b.y, _c.y) > h / 2 || Math.max(_a.z, _b.z, _c.z) < -d || Math.min(_a.z, _b.z, _c.z) > d) continue;
      const fn = new THREE.Vector3().subVectors(_b, _a).cross(new THREE.Vector3().subVectors(_c, _a)); if (fn.lengthSq() < 1e-12) continue; fn.normalize(); if (fn.z < minFacing) continue; // facing the decal
      const vn = (k) => new THREE.Vector3().fromBufferAttribute(N, k).applyMatrix3(nm).normalize();
      const poly = clip([{ p: _a.clone(), n: vn(ia) }, { p: _b.clone(), n: vn(ib) }, { p: _c.clone(), n: vn(ic) }]); if (poly.length < 3) continue;
      for (let k = 1; k + 1 < poly.length; k++) for (const v of [poly[0], poly[k], poly[k + 1]]) {
        const wp = v.p.clone().applyMatrix4(_m); pos.push(wp.x, wp.y, wp.z - gz); nor.push(v.n.x, v.n.y, v.n.z);
        uvs.push(uv[0] + (v.p.x / w + 0.5) * (uv[2] - uv[0]), uv[1] + (v.p.y / h + 0.5) * (uv[3] - uv[1]));
      }
    }
  }
  if (!pos.length) return null;
  // one mesh per material and layer for the whole stop (one draw each, however many blasts): the new pieces are appended
  const B = S.aqua.dmgMeshes || (S.aqua.dmgMeshes = new Map()), key = mat.uuid + layer; let e = B.get(key);
  if (!e) {
    const geo = new THREE.BufferGeometry(), mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true; mesh.renderOrder = mat === S.aqua.damageMats.soot ? 2 : 3; mesh.layers.set(layer); mesh.matrixAutoUpdate = false; mesh.frustumCulled = false;
    S.group.add(mesh); S.disposables.push(geo); e = { mesh, pos: [], nor: [], uv: [] }; B.set(key, e);
  }
  e.pos = e.pos.concat(pos); e.nor = e.nor.concat(nor); e.uv = e.uv.concat(uvs);
  const geo = e.mesh.geometry; geo.dispose(); // (frees the last blast's buffers on the GPU: swapping attributes alone leaves them behind)
  geo.setAttribute('position', new THREE.Float32BufferAttribute(e.pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(e.nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(e.uv, 2));
  return e.mesh;
}

// ---------------------------------------------------------------- what the blast does to the station
const _col = new THREE.Color(), _grey = new THREE.Color(0x6b6862), _v = new THREE.Vector3(), _l = new THREE.Vector3(), _u = new THREE.Vector3(0, 1, 0);
function stoneCol(S, floor) {
  const T = S.cfg.theme, fl = T.floor && T.floor.stone, st = T.column.stone || {};
  if (floor && fl) return _col.set(fl.light || fl.base);
  return T.column.cladding === 'mosaic' ? _col.set(st.c || '#cccccc').lerp(new THREE.Color(st.a || '#555555'), 0.3) : _col.set(st.light || '#ddd8d0').lerp(new THREE.Color(st.mid || '#b8b4ac'), 0.35);
}
// p: world point of the blast (a hand's width off the surface), n: the surface normal there (up when it went off in the open)
export function blast(game, p, n, hit) {
  const S = game.station; if (!S || !S.aqua) return;
  const M = mats(S), fx = game.fx, gz = S.group.position.z, rng = Math.random, P = S.cfg.theme.platform, ceil = P.ceiling;
  const lp = _l.set(p.x, p.y, p.z - gz), onSurf = !!(hit && !hit.zombie), floorHit = n.y > 0.7 && p.y < 0.4, ceilHit = n.y < -0.7, wallHit = onSurf && !floorHit && !ceilHit;
  const D = S.aqua.damage || (S.aqua.damage = { blasts: 0 }); D.blasts++;
  // soot on whatever is near: the face it hit, and the floor below when it went off low
  const P0 = p.clone(), N0 = n.clone();
  project(S, P0, N0, 3.4 + rng() * 0.6, 3.4 + rng() * 0.6, 1.2, rng() * 6.28, [0, 0, 1, 1], M.soot, { layer: floorHit ? LAYER_NOMIRROR : 0, minFacing: 0.2 });
  if (!floorHit && p.y < 1.6) project(S, new THREE.Vector3(p.x, 0, p.z), new THREE.Vector3(0, 1, 0), 2.6, 2.6, 0.6, rng() * 6.28, [0, 0, 1, 1], M.soot, { layer: LAYER_NOMIRROR, onlyFloor: true });
  const col = stoneCol(S, floorHit).clone();
  if (floorHit) { // the floor: a shattered crater
    project(S, P0, N0, 2.0 + rng() * 0.4, 2.0 + rng() * 0.4, 0.4, rng() * 6.28, BC(3), M.blast, { layer: LAYER_NOMIRROR, onlyFloor: true });
  } else if (wallHit) { // a wall, a column, the core: cracks through the cladding and slabs broken off
    project(S, P0, N0, 2.3 + rng() * 0.5, 2.3 + rng() * 0.5, 0.6, rng() * 6.28, BC(0), M.blast);
    const t1 = new THREE.Vector3(-n.z, 0, n.x); if (t1.lengthSq() < 1e-4) t1.set(1, 0, 0); t1.normalize(); const t2 = new THREE.Vector3().crossVectors(n, t1), q = new THREE.Vector3();
    for (let i = 0; i < 4 + (rng() * 3 | 0); i++) { const r = i ? 0.25 + rng() * 0.6 : 0, a = rng() * 6.28; q.copy(p).addScaledVector(t1, Math.cos(a) * r).addScaledVector(t2, Math.sin(a) * r * 0.8); const sz = (i ? 0.3 : 0.55) + rng() * 0.35; project(S, q.clone(), n, sz, sz * (0.8 + rng() * 0.4), 0.35, rng() * 6.28, BC(1 + (i % 2)), M.blast); }
  }
  // real pieces: slabs and chunks of the stone, grey bedding, grit; they fly from the face and bounce on the floor
  if (onSurf && !ceilHit) {
    const nn = floorHit ? _u : n;
    for (let i = 0; i < 9; i++) { const s = 0.08 + rng() * 0.18; fx.piece('plank', lp, nn, 3 + rng() * 3, _v.set(s, 0.022 + rng() * 0.012, s * (0.5 + rng() * 0.6)), col, 0.8 + rng() * 0.3); }
    for (let i = 0; i < 30; i++) { const face = i % 10 < 7, s = (0.03 + rng() * rng() * 0.12) * 1.2; fx.piece('chunk', lp, nn, 2 + rng() * 5, _v.set(s * (0.7 + rng()), s * (0.4 + rng() * 0.5), s * (0.7 + rng())), face ? col : _grey, face ? 0.85 + rng() * 0.2 : 0.7 + rng() * 0.5); } // (mostly pieces of the cladding, some of its grey bedding)
    if (fx.chips) fx.chips(lp, nn, col, 30);
  }
  // a dust cloud that hangs and drifts
  for (let i = 0; i < 8; i++) { const a = rng() * 6.28, rr = rng() * 1.5; fx.alpha.add(p.x + Math.cos(a) * rr, Math.max(0.3, p.y + (rng() - 0.3) * 1.2), p.z + Math.sin(a) * rr, (rng() - 0.5) * 0.4, 0.04 + rng() * 0.12, (rng() - 0.5) * 0.4, 5 + rng() * 4, 0.7, 1.5 + rng() * 1.0, col.r * 0.6, col.g * 0.59, col.b * 0.56, 0.22, -0.01, 0.35, 0.18); }
  // light strips and lamps within reach go out
  for (const r of S.strips || []) if (!r.dead && Math.hypot(r.x - lp.x, r.z - lp.z) < 3.2 && Math.abs(r.y - lp.y) < 3.6) S.killStrip(r);
  // ceiling slats: some knocked loose to hang from one end, a few down on the floor
  slats(S, lp, ceilHit ? 3.2 : 2.6 - Math.min(1.8, Math.max(0, ceil - p.y - 1.5)), game);
  // a staff door near it is blown open
  for (const d of S.staffDoors || []) if (!d.open && Math.hypot(d.x - lp.x, d.z - lp.z) < 3.2) d.burst();
  // posters on the glass within reach burn off
  for (const q of S.aqua.st.doors.posters) { const rec = S.plates.find((r) => !r.gone && Math.abs(r.p.z - q.z) < 0.01 && Math.abs(r.p.x - (S.OX + q.x)) < 0.05); if (!rec) continue; const d = Math.hypot(rec.p.x - lp.x, rec.p.y - lp.y, rec.p.z - lp.z); if (d < 3.4) { rec.gone = true; q.hide(true); fx.scraps(rec.p, rec.n, _col.set(0x2a2622), 8, 0.22); fx.fires.push({ p: new THREE.Vector3(rec.p.x, 0.15, rec.p.z + gz), t: 3 + rng() * 3, acc: 0 }); } }
}
// slats within r of the blast: the ones overhead knocked loose, sagging and askew; broken lengths of slat come down
function slats(S, lp, r, game) {
  if (r <= 0.2) return; const st = S.aqua.st, P = S.cfg.theme.platform, SL = S.cfg.theme.ceiling.slat, fx = game.fx, ox = S.OX;
  const colr = new THREE.Color(SL.color), m4 = new THREE.Matrix4(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), e = new THREE.Euler();
  let down = 0;
  for (const im of [st.ceiling.slats, st.ceiling.group.getObjectByName('slatsShort')]) {
    if (!im) continue; let touched = false;
    for (let i = 0; i < im.count; i++) {
      im.getMatrixAt(i, m4); m4.decompose(pos, q, sc);
      const across = SL.dir === 'across', d = across ? Math.abs(pos.z - lp.z) : Math.abs(pos.x + ox - lp.x); if (d > r) continue;
      const k = 1 - d / r; if (Math.random() > 0.35 + 0.6 * k) continue;
      if (across) { // a slat across the hall: knocked down a little and askew at the end nearer the blast
        const end = Math.sign(lp.x - (pos.x + ox)) || 1; e.set(rngS(0.04) * k, rngS(0.05) * k, end * (0.02 + 0.05 * k * Math.random())); q.multiply(new THREE.Quaternion().setFromEuler(e)); pos.y -= (0.04 + 0.22 * k * Math.random()); pos.z += rngS(0.04) * k;
        m4.compose(pos, q, sc); im.setMatrixAt(i, m4); touched = true;
      }
      if (Math.random() < 0.35 * k && down < 7) { down++; const L = 0.5 + Math.random() * 1.1; fx.piece('plank', new THREE.Vector3(lp.x + rngS(1.2), P.ceiling - 0.05, lp.z + rngS(1.2)), new THREE.Vector3(0, -1, 0), 1.5, new THREE.Vector3(L, SL.depth * 0.8, SL.width), colr, 0.7 + Math.random() * 0.3); } // a broken length of slat
    }
    if (touched) { im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); }
  }
}
const rngS = (a) => (Math.random() - 0.5) * 2 * a;

// ---------------------------------------------------------------- bullets: enough hits in one place break a corner off a slab
export function bulletWear(game, hit, finish) {
  const S = game.station; if (!S || !S.aqua || finish !== 'stone' || hit.zombie) return false;
  const W = S.aqua.wear || (S.aqua.wear = new Map()), gz = S.group.position.z, q = 0.22;
  const key = `${Math.round(hit.point.x / q)},${Math.round(hit.point.y / q)},${Math.round((hit.point.z - gz) / q)},${Math.round(hit.normal.x * 2)},${Math.round(hit.normal.y * 2)},${Math.round(hit.normal.z * 2)}`;
  const n = (W.get(key) || 0) + 1; W.set(key, n);
  if (n !== 5 && n !== 11) return false; // the 5th round breaks a corner away; the 11th a bigger piece
  const M = mats(S), floor = hit.normal.y > 0.7 && hit.point.y < 0.05, sz = n === 5 ? 0.2 + Math.random() * 0.1 : 0.34 + Math.random() * 0.12;
  project(S, hit.point, hit.normal, sz, sz * (0.75 + Math.random() * 0.4), 0.2, Math.random() * 6.28, BC(1 + (Math.random() * 2 | 0)), M.blast, { layer: floor ? LAYER_NOMIRROR : 0, onlyFloor: floor ? true : null });
  const col = stoneCol(S, floor).clone(), lp = _l.set(hit.point.x, hit.point.y, hit.point.z - gz);
  // what comes away: a flake or two of the slab (thin, a few centimetres) and grit; no stones
  for (let i = 0; i < (n === 5 ? 1 : 2); i++) { const s = sz * (0.12 + Math.random() * 0.16); game.fx.piece('plank', lp, hit.normal, 1.5 + Math.random() * 1.5, _v.set(s, 0.008 + Math.random() * 0.006, s * (0.6 + Math.random() * 0.5)), col, 0.85 + Math.random() * 0.2); }
  if (game.fx.chips) game.fx.chips(lp, hit.normal, col, n === 5 ? 8 : 14); game.fx.dust(hit.point, 3, 0.8, col.r * 0.8);
  game.audio.play('tile_break', { pos: hit.point, vol: 0.8, gap: 0.05 });
  return true;
}
