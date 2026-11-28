// Platform furniture: three-seat perforated brushed-steel benches and a red hose-reel cabinet.
import * as THREE from 'three';
import { Builder } from '../builder.js';
import { boxUV } from './kitmats.js';
import * as SG from './signs.js';
import { patchMaterial } from './shading.js';

// slot pattern for a seat shell, laid out along the shell's profile: v 0..1 runs from the front lip over the seat and up
// the back. Rows of short slots, staggered, on the seat and the back, plain metal at the bends and edges.
function shellMask() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 1024; const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, 512, 1024); x.fillStyle = '#000';
  const rows = (v0, v1, n) => { for (let r = 0; r < n; r++) { const y = (1 - (v0 + (v1 - v0) * (r + 0.5) / n)) * 1024; const off = r % 2 ? 40 : 0; for (let k = 0; k < 5; k++) { const xx = 46 + off + k * 86; if (xx + 54 > 470) continue; x.beginPath(); x.roundRect(xx, y - 7, 54, 14, 7); x.fill(); } } };
  rows(0.14, 0.4, 7); rows(0.56, 0.9, 9);
  const t = SG.tex(c, { srgb: false }); return t;
}
// one seat shell: a bent steel sheet (front lip, dished seat, curved back, rolled top), as a ribbon across the seat width
function shellGeometry(w) {
  const pts = [[0.255, 0.385], [0.25, 0.43], [0.2, 0.448], [0.05, 0.44], [-0.1, 0.43], [-0.17, 0.46], [-0.205, 0.56], [-0.235, 0.72], [-0.255, 0.84], [-0.24, 0.875]];
  const curve = new THREE.CatmullRomCurve3(pts.map(([z, y]) => new THREE.Vector3(0, y, z)), false, 'catmullrom', 0.4);
  const P = curve.getSpacedPoints(40), n = P.length, pos = [], uv = [], idx = [];
  let len = 0; const L = [0]; for (let i = 1; i < n; i++) { len += P[i].distanceTo(P[i - 1]); L.push(len); }
  for (let i = 0; i < n; i++) for (const e of [0, 1]) { pos.push((e - 0.5) * w, P[i].y, P[i].z); uv.push(e, L[i] / len); }
  for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export function benchGeometry(M, lights) {
  const B = new Builder();
  // no colour map here: the baked colour's alpha channel holds a mask, which alpha testing would read
  const perf = new THREE.MeshStandardMaterial({ color: 0xdfe2e4, normalMap: M.textures.brushed.normalMap, roughnessMap: M.textures.brushed.ormMap, alphaMap: shellMask(), alphaTest: 0.5, metalness: 0.55, roughness: 1.7, side: THREE.DoubleSide });
  perf.alphaToCoverage = true; patchMaterial(perf, lights, { extraKey: 'perf' }); perf.userData.finish = 'brushed';
  const len = 1.92, seat = 0.56;
  const add = (mat, geo, o = {}) => B.add(geo, mat, { uv: 'keep', ...o });
  // end frames: tall rounded steel plates (legs and arm ends in one)
  const sh = new THREE.Shape(); const fw = 0.56, fh = 0.86, r = 0.12;
  sh.moveTo(0, 0); sh.lineTo(fw, 0); sh.lineTo(fw, fh - r); sh.quadraticCurveTo(fw, fh, fw - r, fh); sh.lineTo(0.3, fh); sh.quadraticCurveTo(0.16, fh, 0.14, fh - 0.16); sh.lineTo(0.1, 0.56); sh.quadraticCurveTo(0.08, 0.5, 0, 0.5); sh.lineTo(0, 0);
  for (const s of [-1, 1]) {
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.045, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 8 });
    g.rotateY(Math.PI / 2); g.translate(s * (len / 2) - 0.0225, 0, 0.28);
    boxUV(g, 0.6, [0, 0], true); add(M.steelFine, g);
  }
  // three shells on a beam, a back rail through them, two legs under the beam
  for (let i = 0; i < 3; i++) {
    const xc = (i - 1) * (seat + 0.04);
    add(perf, shellGeometry(seat).translate(xc, 0, 0));
    add(M.steelFine, new THREE.BoxGeometry(0.08, 0.06, 0.2).translate(xc, 0.405, -0.02));
  }
  const rail = new THREE.CylinderGeometry(0.021, 0.021, len, 14); rail.rotateZ(Math.PI / 2); rail.translate(0, 0.66, -0.26); add(M.steelFine, rail);
  const beam = new THREE.BoxGeometry(len - 0.05, 0.06, 0.09); beam.translate(0, 0.35, -0.03); add(M.steelFine, beam);
  for (const s of [-0.62, 0.62]) { add(M.steelFine, new THREE.BoxGeometry(0.06, 0.33, 0.05).translate(s, 0.165, -0.03)); add(M.steelFine, new THREE.BoxGeometry(0.1, 0.012, 0.36).translate(s, 0.006, -0.03)); }
  return B.finishGeoms();
}

// place a bench: x, z centre, facing angle ry (0 = sitter faces +z)
export function addBench(group, parts, x, z, ry, lights) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry;
  for (const p of parts) { const m = new THREE.Mesh(p.geo, p.mat); m.castShadow = true; m.receiveShadow = true; g.add(m); }
  group.add(g); g.updateMatrix(); g.updateMatrixWorld(true);
  // soft contact shadow under the seat (kit frame: the furniture group is not moved inside it)
  const a = new THREE.Vector3(-0.8, 0.42, 0).applyMatrix4(g.matrix), b = new THREE.Vector3(0.8, 0.42, 0).applyMatrix4(g.matrix);
  lights.addOccluder(a, b, 0.32, 0.6);
  return g;
}

export function hoseReel(M, lights) {
  const g = new THREE.Group();
  const lab = SG.labelPanel([{ t: 'होज रील', y: 72, s: 54, mr: true }, { t: 'HOSE REEL', y: 128, s: 38 }], 512, 160, '#a8141a');
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.95, 0.26), M.redGloss); body.position.set(0, 0.475, 0.13); g.add(body);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.6, 0.01), M.red); frame.position.set(0, 0.42, 0.263); g.add(frame);
  const coil = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 10, 32), M.red); coil.position.set(0, 0.42, 0.12); g.add(coil);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 16), M.steelDark); hub.rotation.x = Math.PI / 2; hub.position.set(0, 0.42, 0.12); g.add(hub);
  const win = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.48), M.glass(null, 0.5)); win.position.set(0, 0.42, 0.27); g.add(win);
  const l = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.19), M.sign(lab, { glow: 0.04 })); l.position.set(0, 0.83, 0.2615); g.add(l);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.14, 0.03), M.steelFine); handle.position.set(0.33, 0.45, 0.28); g.add(handle);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// Free-standing area map on a black two-post stand (as at Siddhivinayak). Faces +z before rotation.
export function mapStand(M, theme) {
  const g = new THREE.Group(), B = new Builder();
  const frame = M.signBlack;
  for (const x of [-0.47, 0.47]) { B.add(new THREE.BoxGeometry(0.05, 1.95, 0.05).translate(x, 0.975, 0), frame, { uv: 'keep' }); B.add(new THREE.BoxGeometry(0.08, 0.02, 0.4).translate(x, 0.01, 0), frame, { uv: 'keep' }); }
  B.add(new THREE.BoxGeometry(0.98, 1.24, 0.05).translate(0, 1.3, 0), frame, { uv: 'keep' });
  B.add(new THREE.PlaneGeometry(0.86, 1.12).translate(0, 1.3, 0.026), M.sign(SG.areaMap(theme), { glow: 0.12, rough: 0.3 }), { uv: 'keep', cast: false });
  B.finish(g); g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
// Yellow folding maintenance barrier, two hinged panels in a shallow V with a warning plate. Opens towards +z.
export function maintenanceBarrier(M) {
  const g = new THREE.Group(), B = new Builder();
  const yel = M.yellow || (M.yellow = M.std({ color: 0xe0ad0c, metalness: 0.15, roughness: 0.42 }));
  const panel = (sx, ang) => {
    const m = new THREE.Matrix4().makeRotationY(ang).setPosition(sx * 0.02, 0, 0);
    const tube = (len, x, y, z, rot) => { const c = new THREE.CylinderGeometry(0.018, 0.018, len, 8); if (rot) c.rotateZ(Math.PI / 2); c.translate(x, y, z); c.applyMatrix4(m); B.add(c, yel, { uv: 'keep' }); };
    const w = 1.0, s = sx;
    tube(1.0, s * 0.02, 0.5, 0); tube(1.0, s * w, 0.5, 0);
    tube(w, s * w / 2, 0.98, 0, true); tube(w, s * w / 2, 0.55, 0, true); tube(w, s * w / 2, 0.12, 0, true);
    const f = new THREE.BoxGeometry(0.06, 0.02, 0.3).translate(s * w, 0.01, 0); f.applyMatrix4(m); B.add(f, M.rubber, { uv: 'keep' });
    if (sx > 0) { const p = new THREE.PlaneGeometry(0.5, 0.25).translate(s * w / 2, 0.77, 0.02); p.applyMatrix4(m); B.add(p, M.sign(SG.warnPlate(), { rough: 0.4 }), { uv: 'keep' }); }
  };
  panel(1, -0.45); panel(-1, 0.45);
  B.finish(g); g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
