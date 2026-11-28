// The stair and escalator core on the platform centre line: two escalators and a stair rising (towards -z)
// through an opening in the slat ceiling to a concourse level above, glass balustrades with black handrails,
// stainless cladding below, a steel bulkhead round the opening, and a lit slice of the concourse (floor,
// ceiling strips, a back wall with a dark doorway out of sight). A lift and a potted plant at the core's
// back end. Returns the ceiling opening, the footprint, and the walking lines down each flight (for zombies).
import * as THREE from 'three';
import { Builder } from '../builder.js';
import { boxUV } from './kitmats.js';
import * as SG from './signs.js';

function stepTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 512; const x = c.getContext('2d');
  // black aluminium treads with fine steel cleats, a thin yellow line along each step's front and its sides
  for (let i = 0; i < 8; i++) { const y = i * 64; x.fillStyle = '#141517'; x.fillRect(0, y, 256, 64); x.fillStyle = '#4c4f53'; for (let k = 2; k < 256; k += 6) x.fillRect(k, y + 6, 2, 54); x.fillStyle = '#e0b81e'; x.fillRect(0, y, 256, 3); x.fillRect(0, y, 4, 64); x.fillRect(252, y, 4, 64); }
  const t = SG.tex(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function liftSign() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 768; const x = c.getContext('2d');
  x.fillStyle = '#1f2326'; x.fillRect(0, 0, 256, 768);
  x.strokeStyle = '#fff'; x.lineWidth = 8; x.strokeRect(58, 90, 140, 180);
  x.fillStyle = '#fff'; for (const cx of [100, 156]) { x.beginPath(); x.arc(cx, 140, 13, 0, 7); x.fill(); x.fillRect(cx - 13, 158, 26, 80); }
  x.beginPath(); x.moveTo(128, 40); x.lineTo(108, 70); x.lineTo(148, 70); x.fill(); x.beginPath(); x.moveTo(128, 320); x.lineTo(108, 290); x.lineTo(148, 290); x.fill();
  x.font = '600 52px "Kohinoor Devanagari", "Noto Sans Devanagari", sans-serif'; x.textAlign = 'center'; x.fillText('उद्वाहक', 128, 420);
  x.font = '500 46px "Helvetica Neue", Arial, sans-serif'; x.fillText('Lift', 128, 480);
  x.fillStyle = '#19a9b5'; x.fillRect(0, 700, 256, 68);
  return SG.tex(c);
}

// core length needed for a rise (front landing + 30-degree flight + top landing)
export function coreLength(rise) { return 1.25 + rise / Math.tan(Math.PI / 6) + 1.6; }

export function buildCore(theme, lights, M) {
  const P = theme.platform, K = theme.core, rise = K.rise ?? 6.2;
  const group = new THREE.Group(); group.name = 'core';
  const B = new Builder();
  const put = (mat, geo, o = {}) => { if (o.uv !== false) boxUV(geo, o.tile || 1.3, [Math.random(), Math.random()], o.vertical); return B.add(geo, mat, { uv: 'keep', cast: o.cast !== false }); };
  const hw = K.width / 2, L = coreLength(rise), zF = K.z + L / 2, zB = K.z - L / 2;
  const tanE = Math.tan(Math.PI / 6);
  const stepsMat = M.std({ map: stepTexture(), metalness: 0.7, roughness: 0.38, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }); // the treads lie 2 mm over the steel wedge: drawn in front of it at any range
  const glass = M.glass(null, 0.3);
  const zi = zF - 1.25, zt = zi - rise / tanE;           // incline foot and top
  const yAt = (z) => Math.max(0, (zi - z) * tanE);
  const lanes = [];
  // ---- escalators
  for (const [x0, x1] of [[-hw + 0.05, -hw + 1.05], [-hw + 1.15, -hw + 2.15]]) {
    const w = x1 - x0, xc = (x0 + x1) / 2;
    const shp = new THREE.Shape(); shp.moveTo(zF, 0); shp.lineTo(zF, 0.1); shp.lineTo(zi, 0.1); shp.lineTo(zt, rise + 0.1); shp.lineTo(zt - 1.6, rise + 0.1); shp.lineTo(zt - 1.6, 0); shp.lineTo(zF, 0);
    const wedge = new THREE.ExtrudeGeometry(shp, { depth: w, bevelEnabled: false }); wedge.rotateY(-Math.PI / 2); wedge.translate(x1, 0, 0);
    put(M.steel, wedge, { tile: 1.2 });
    const runL = Math.hypot(zi - zt, rise), inner = w - 0.2;
    const land = new THREE.PlaneGeometry(inner, 1.25); land.rotateX(-Math.PI / 2); land.translate(xc, 0.102, zF - 0.625); B.add(land, stepsMat, { uv: 'keep', cast: false });
    const inc = new THREE.PlaneGeometry(inner, runL); inc.rotateX(-Math.PI / 2 + Math.PI / 6); inc.translate(xc, 0.102 + rise / 2, (zi + zt) / 2);
    const iu = inc.attributes.uv; for (let i = 0; i < iu.count; i++) iu.setY(i, iu.getY(i) * runL / 0.4); B.add(inc, stepsMat, { uv: 'keep', cast: false });
    const top = new THREE.PlaneGeometry(inner, 1.6); top.rotateX(-Math.PI / 2); top.translate(xc, rise + 0.102, zt - 0.8); B.add(top, stepsMat, { uv: 'keep', cast: false });
    for (const sx of [x0 + 0.06, x1 - 0.06]) {
      const gl = new THREE.Shape(); gl.moveTo(zF - 0.35, 0.15); gl.lineTo(zF - 0.35, 0.95); gl.lineTo(zi, 1.0); gl.lineTo(zt, rise + 1.0); gl.lineTo(zt - 0.5, rise + 1.0); gl.lineTo(zt - 0.5, rise + 0.15); gl.lineTo(zt, rise + 0.15); gl.lineTo(zi, 0.15); gl.lineTo(zF - 0.35, 0.15);
      const gg = new THREE.ShapeGeometry(gl); gg.rotateY(-Math.PI / 2); gg.translate(sx, 0, 0); B.add(gg, glass, { uv: 'keep', cast: false });
      put(M.rubber, new THREE.BoxGeometry(0.075, 0.07, runL).rotateX(Math.PI / 6).translate(sx, 1.02 + rise / 2, (zi + zt) / 2), { uv: false });
      put(M.rubber, new THREE.BoxGeometry(0.075, 0.07, zF - 0.35 - zi).translate(sx, 0.99, (zF - 0.35 + zi) / 2), { uv: false });
      const newel = new THREE.TorusGeometry(0.42, 0.04, 8, 20, Math.PI); newel.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1)); newel.translate(sx, 0.57, zF - 0.35);
      put(M.rubber, newel, { uv: false });
      const ng = new THREE.CircleGeometry(0.4, 20, 0, Math.PI); ng.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1)); ng.translate(sx, 0.57, zF - 0.35); B.add(ng, glass, { uv: 'keep', cast: false });
      put(M.steelFine, new THREE.BoxGeometry(0.12, 0.08, zF - zi).translate(sx, 0.14, (zF + zi) / 2), { tile: 0.6 });
      // stainless decking along the foot of the glass, up the incline (the steel band in the photos)
      put(M.steel, new THREE.BoxGeometry(0.13, 0.08, runL).rotateX(Math.PI / 6).translate(sx, 0.14 + rise / 2, (zi + zt) / 2), { tile: 0.6 });
      put(M.steel, new THREE.BoxGeometry(0.09, 0.05, runL).rotateX(Math.PI / 6).translate(sx, 0.98 + rise / 2, (zi + zt) / 2), { tile: 0.6 });
    }
    put(M.steelFine, new THREE.BoxGeometry(w - 0.1, 0.02, 0.18).translate(xc, 0.11, zF - 0.1), { tile: 0.6 });
    lanes.push({ x: xc, pts: [{ y: rise + 0.1, z: zt - 0.4 }, { y: rise + 0.1, z: zt + 0.05 }, { y: 0.1, z: zi, slope: true }, { y: 0, z: zF + 0.9 }], kind: 'escalator' });
  }
  // ---- stair: stone treads with dark nosings, steel handrails, glass on the outer side
  const sx0 = -hw + 2.3, sx1 = hw - 0.05, sw = sx1 - sx0, sxc = (sx0 + sx1) / 2, step = 0.16, tread = 0.3;
  const nSteps = Math.ceil(rise / step), zs0 = zF - 0.2, sRunEnd = zs0 - nSteps * tread;
  for (let i = 0; i < nSteps; i++) {
    const y = (i + 1) * step, z = zs0 - i * tread;
    put(M.wallStone, new THREE.BoxGeometry(sw, y, tread).translate(sxc, y / 2, z - tread / 2), { tile: 1.3 });
    put(M.blackStone, new THREE.BoxGeometry(sw, 0.012, 0.05).translate(sxc, y + 0.006, z - 0.025), { uv: false, cast: false });
  }
  put(M.wallStone, new THREE.BoxGeometry(sw, nSteps * step, Math.max(0.1, sRunEnd - (zt - 1.6))).translate(sxc, nSteps * step / 2, (sRunEnd + zt - 1.6) / 2), { tile: 1.3 });
  const sAng = Math.atan(step / tread), sL = Math.hypot(nSteps * tread, nSteps * step);
  for (const hx of [sx0 + 0.08, sx1 - 0.06, sxc]) {
    put(M.steelFine, new THREE.CylinderGeometry(0.022, 0.022, sL, 10).rotateX(Math.PI / 2 - sAng).translate(hx, 0.95 + nSteps * step / 2, (zs0 + sRunEnd) / 2), { tile: 0.6 });
    for (let k = 0; k < nSteps; k += 5) { const z = zs0 - 0.15 - k * tread; put(M.steelFine, new THREE.CylinderGeometry(0.016, 0.016, 0.9, 8).translate(hx, (k + 1) * step + 0.45, z), { tile: 0.6 }); }
  }
  const sg = new THREE.Shape(); sg.moveTo(zs0 - 0.05, step + 0.05); sg.lineTo(zs0 - 0.05, step + 0.9); sg.lineTo(sRunEnd, nSteps * step + 0.9); sg.lineTo(sRunEnd, nSteps * step + 0.05);
  const sgg = new THREE.ShapeGeometry(sg); sgg.rotateY(-Math.PI / 2); sgg.translate(sx1 - 0.02, 0, 0); B.add(sgg, glass, { uv: 'keep', cast: false });
  for (const lx of [sxc - 0.45, sxc + 0.45]) lanes.push({ x: lx, pts: [{ y: rise, z: sRunEnd - 0.8 }, { y: rise, z: sRunEnd + 0.05 }, { y: 0.0, z: zs0 + 0.05, slope: true }, { y: 0, z: zF + 0.9 }], kind: 'stair' });
  // ---- ceiling opening (where heads would hit the ceiling) up to the top landing; bulkhead and shaft walls above it
  const openZ1 = zi - (P.ceiling - 2.0) / tanE + 0.3, openZ0 = zt - 1.6;
  const opening = { z0: openZ0, z1: openZ1, x: hw + 0.05 };
  put(M.fascia, new THREE.BoxGeometry(K.width + 0.1, 0.55, 0.03).translate(0, P.ceiling + 0.25, openZ1), { tile: 1.6 });
  for (const s of [-1, 1]) put(M.fascia, new THREE.BoxGeometry(0.03, 0.55, openZ1 - openZ0).translate(s * (hw + 0.05), P.ceiling + 0.25, (openZ0 + openZ1) / 2), { tile: 1.6 });
  const wallM = M.wallStone || M.colStone;
  put(M.concreteDark, new THREE.BoxGeometry(K.width + 0.3, rise - P.ceiling - 0.5, 0.2).translate(0, (P.ceiling + 0.5 + rise) / 2, openZ1 + 0.1), { tile: 2.4, cast: false });
  for (const s of [-1, 1]) put(M.concreteDark, new THREE.BoxGeometry(0.2, rise - P.ceiling - 0.5, openZ1 - openZ0 - 0.02).translate(s * (hw + 0.15), (P.ceiling + 0.5 + rise) / 2, (openZ0 + 0.02 + openZ1) / 2), { tile: 2.4, cast: false }); // (its back end stops short of the ceiling void's back plane)
  // ---- the concourse above: floor round the top landings, a ceiling with strips, side and back walls, a dark doorway
  const cz0 = openZ0 - 6, cy = rise, ch = 3.4, cw = hw + 3;
  put(wallM, new THREE.BoxGeometry(2 * cw, 0.3, openZ0 - cz0).translate(0, cy - 0.15, (cz0 + openZ0) / 2), { tile: 1.3, cast: false });
  put(M.slat, new THREE.BoxGeometry(2 * cw, 0.1, openZ1 - cz0 + 0.4).translate(0, cy + ch, (cz0 + openZ1) / 2), { cast: false });
  const glow = M.emissive('#f3f4f2', 9);
  for (let z = cz0 + 1.2; z < openZ1; z += 2.2) for (const x of [-hw * 0.6, hw * 0.6]) B.add(new THREE.BoxGeometry(1.6, 0.02, 0.06).translate(x, cy + ch - 0.06, z), glow, { uv: 'keep', cast: false });
  for (const s of [-1, 1]) put(wallM, new THREE.BoxGeometry(0.2, ch, openZ1 - cz0).translate(s * cw, cy + ch / 2, (cz0 + openZ1) / 2), { tile: 1.3, cast: false });
  // back wall with two dark doorways (where the concourse goes on, out of sight)
  const dws = [-hw + 0.8, hw - 0.8];
  const segs = [[-cw, dws[0] - 0.8], [dws[0] + 0.8, dws[1] - 0.8], [dws[1] + 0.8, cw]];
  for (const [a, b] of segs) put(wallM, new THREE.BoxGeometry(b - a, ch, 0.2).translate((a + b) / 2, cy + ch / 2, cz0), { tile: 1.3, cast: false });
  for (const d of dws) { put(wallM, new THREE.BoxGeometry(1.6, ch - 2.4, 0.2).translate(d, cy + 2.4 + (ch - 2.4) / 2, cz0), { tile: 1.3, cast: false }); put(M.voidBlack, new THREE.BoxGeometry(1.8, 2.5, 0.1).translate(d, cy + 1.25, cz0 - 3), { uv: false, cast: false }); for (const s of [-1, 1]) put(M.voidBlack, new THREE.BoxGeometry(0.1, 2.5, 3).translate(d + s * 0.85, cy + 1.25, cz0 - 1.5), { uv: false, cast: false }); put(M.voidBlack, new THREE.BoxGeometry(1.8, 0.1, 3).translate(d, cy + 2.45, cz0 - 1.5), { uv: false, cast: false }); }
  const spawns = dws.map((d) => ({ x: d, y: cy, z: cz0 - 2.2 }));
  // ---- the core's back end: stone wall with a lift and its sign pillar
  // (its face stands 6 mm proud of where the escalator wedges and the stair block end, so it is the only face in that
  // plane: coplanar with them it fought them in blocks, marble squares through the steel; the base band 6 mm proud again)
  put(wallM, new THREE.BoxGeometry(K.width, P.ceiling, 0.306).translate(0, P.ceiling / 2, zB + 0.147), { tile: 1.3 });
  put(M.blackStone, new THREE.BoxGeometry(K.width + 0.02, 0.15, 0.324).translate(0, 0.075, zB + 0.15), { uv: false });
  put(M.steelDark, new THREE.BoxGeometry(1.3, 2.3, 0.04).translate(0.8, 1.15, zB - 0.02), { uv: false });
  for (const s of [-1, 1]) put(M.steel, new THREE.BoxGeometry(0.54, 2.1, 0.02).translate(0.8 + s * 0.28, 1.05, zB - 0.045), { tile: 1.2, vertical: true });
  B.add(new THREE.PlaneGeometry(0.3, 0.9).rotateY(Math.PI).translate(-0.4, 2.0, zB - 0.08), M.sign(liftSign(), { glow: 0.2 }), { uv: 'keep' });
  put(M.signBlack, new THREE.BoxGeometry(0.32, 2.4, 0.06).translate(-0.4, 1.2, zB - 0.03), { uv: false });
  B.finish(group);
  const plant = pottedPlant(M); plant.position.set(-1.5, 0, zB - 0.45); group.add(plant);
  return { group, opening, footprint: { x0: -hw - 0.05, x1: hw + 0.05, z0: zB, z1: zF }, lanes, spawns, rise, plant, zB, zF };
}

export function pottedPlant(M) {
  const g = new THREE.Group();
  const potM = M.std({ color: 0xa65a3a, roughness: 0.7, metalness: 0 }), leafM = M.std({ color: 0x2f6b2a, roughness: 0.55, metalness: 0, side: THREE.DoubleSide }); potM.userData.finish = 'ceramic'; leafM.userData.finish = 'soft';
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.15, 0.38, 20), potM); pot.position.y = 0.19; g.add(pot);
  const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.185, 0.02, 20), M.rubber); soil.position.y = 0.374; soil.userData.finish = 'soft'; g.add(soil); // (its top 4 mm over the pot's cap, not in the same plane)
  const leaf = new THREE.SphereGeometry(1, 8, 4); leaf.scale(0.05, 0.012, 0.22); leaf.translate(0, 0, 0.2);
  const B = new Builder();
  for (let i = 0; i < 26; i++) {
    const a = i * 2.4, h = 0.45 + (i % 7) * 0.08, tilt = 0.35 + (i % 5) * 0.12;
    const l = leaf.clone(); l.rotateX(-tilt); l.rotateY(a); l.translate(0, h, 0); B.add(l, leafM, { uv: 'keep' });
    const st = new THREE.CylinderGeometry(0.006, 0.008, h - 0.36, 4); st.rotateY(a); st.translate(0, 0.36 + (h - 0.36) / 2, 0); B.add(st, leafM, { uv: 'keep' }); // (each stem turned its own way: the same square stems in one place fought each other)
  }
  B.finish(g);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
