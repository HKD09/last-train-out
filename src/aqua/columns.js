// Columns down the platform centre line: rectangular ones clad in stone slabs with fine joints (or one skin
// of mosaic), round ones in mosaic or stone, a black base band, a steel collar at the ceiling, round name
// discs on the faces towards the doors, and fire equipment on one column.
import * as THREE from 'three';
import { Builder } from '../builder.js';
import { boxUV } from './kitmats.js';
import * as SG from './signs.js';
import { RNG } from '../util.js';

export function buildColumns(theme, lights, M, { zs, fire } = {}) {
  const C = theme.column, P = theme.platform, round = C.shape === 'round';
  const hx = C.size[0] / 2, hz = round ? C.size[0] / 2 : C.size[1] / 2;
  const group = new THREE.Group(); group.name = 'columns';
  const B = new Builder(), rng = new RNG(theme.seed * 7 + 1);
  const put = (mat, geo, x, y, z, { tile = 1.3, cast = true, vertical = false } = {}) => { geo.translate(x, y, z); boxUV(geo, tile, [rng.r(), rng.r()], vertical); return B.add(geo, mat, { uv: 'keep', cast }); };
  const discMat = M.sign(SG.nameDisc(theme), { rough: 0.25, glow: 0.04 });
  if (!zs) { zs = []; for (let i = 0; i < (C.count || 3); i++) zs.push(C.offset + i * C.pitch); }
  const top = theme.ceiling.voidY, sw = C.slab[0], sh = C.slab[1], gap = 0.003, th = 0.03, dr = C.disc / 2;
  const items = [];
  zs.forEach((zc) => {
    if (round) {
      // a cylinder skin, its texture wrapped once round in metres
      const r = hx, hgt = P.ceiling + 0.3 - C.base, seg = 40, cyl = new THREE.CylinderGeometry(r, r, hgt, seg, 1, true);
      const uv = cyl.attributes.uv, circ = 2 * Math.PI * r, t = M.colTile; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.round(circ / t), uv.getY(i) * hgt / t);
      cyl.translate(0, C.base + hgt / 2, zc); B.add(cyl, M.colStone, { uv: 'keep' });
      B.add(new THREE.CylinderGeometry(r + 0.012, r + 0.012, C.base, seg).translate(0, C.base / 2, zc), M.blackStone, { uv: 'keep' });
      B.add(new THREE.CylinderGeometry(r - 0.02, r - 0.02, top, 16).translate(0, top / 2, zc), M.grout, { uv: 'keep', cast: false });
      put(M.steel, new THREE.CylinderGeometry(r + 0.02, r + 0.02, 0.06, seg), 0, P.ceiling - 0.02, zc, { cast: false });
    } else {
      put(M.grout, new THREE.BoxGeometry(C.size[0] - 0.04, top, C.size[1] - 0.04), 0, top / 2, zc, { cast: false });
      put(M.blackStone, new THREE.BoxGeometry(C.size[0] + 0.02, C.base, C.size[1] + 0.02), 0, C.base / 2, zc);
      if (M.colMosaic) put(M.colStone, new THREE.BoxGeometry(C.size[0], P.ceiling + 0.3 - C.base, C.size[1]), 0, C.base + (P.ceiling + 0.3 - C.base) / 2, zc, { tile: M.colTile });
      else {
        // slabs: faces towards +-x span the full length (along z); faces towards +-z sit between them
        const nz = Math.max(1, Math.round(C.size[1] / sw)), wz = C.size[1] / nz, nx = Math.max(1, Math.round(C.size[0] / sw)), wx = (C.size[0] - 2 * th) / nx;
        for (let y = C.base; y < P.ceiling + 0.3; y += sh) {
          const h = Math.min(sh, P.ceiling + 0.3 - y) - gap;
          for (const s of [-1, 1]) {
            for (let k = 0; k < nz; k++) put(M.colStone, new THREE.BoxGeometry(th, h, wz - gap), s * (hx - th / 2), y + gap / 2 + h / 2, zc - hz + (k + 0.5) * wz);
            for (let k = 0; k < nx; k++) put(M.colStone, new THREE.BoxGeometry(wx - gap, h, th), -hx + th + (k + 0.5) * wx, y + gap / 2 + h / 2, zc + s * (hz - th / 2));
          }
        }
      }
      put(M.steel, new THREE.BoxGeometry(C.size[0] + 0.03, 0.064, C.size[1] + 0.03), 0, P.ceiling - 0.022, zc, { cast: false }); // (its underside clear of the slab joints)
    }
    // name discs on both door-facing faces (on a round column the disc stands off on a short bracket)
    for (const s of [-1, 1]) {
      const x = s * (hx + (round ? 0.05 : 0.015)), y = 1.85;
      B.add(new THREE.CircleGeometry(dr, 72).rotateY(s * Math.PI / 2).translate(x + s * 0.016, y, zc), discMat, { uv: 'keep' });
      const rim = new THREE.CylinderGeometry(dr + 0.012, dr + 0.012, 0.03, 72, 1, true); rim.rotateZ(Math.PI / 2); put(M.steelFine, rim, x + s * 0.005, y, zc, { tile: 0.6 });
      const back = new THREE.CylinderGeometry(dr + 0.01, dr + 0.01, 0.012, 48); back.rotateZ(Math.PI / 2); put(M.signBlack, back, x, y, zc);
      if (round) put(M.steelDark, new THREE.BoxGeometry(0.06, 0.08, 0.08), s * (hx + 0.02), y, zc);
    }
    items.push({ z: zc, hx, hz, round });
  });
  // fire-alarm call point and extinguisher box on one column face (towards +z or -z)
  let fireAt = null;
  if (zs.length) {
    const fs = fire ? (fire.face >= 0 ? 1 : -1) : 1, zc = fire ? zs.reduce((a, b) => (Math.abs(b - fire.z) < Math.abs(a - fire.z) ? b : a), zs[0]) : zs[Math.floor(zs.length / 2)], fz = zc + fs * hz;
    put(M.red, new THREE.BoxGeometry(0.095, 0.095, 0.045), 0.32, 1.42, fz + fs * 0.022);
    put(M.plastic, new THREE.BoxGeometry(0.06, 0.06, 0.005), 0.32, 1.42, fz + fs * 0.046, { cast: false });
    const extTex = SG.labelPanel([{ t: 'अग्निशामक', y: 70, s: 44, mr: true }, { t: 'FIRE EXTINGUISHER', y: 120, s: 30 }], 512, 160, '#b3161b');
    const ext = new THREE.Group();
    const cab = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.74, 0.2), M.redGloss); cab.position.set(0, 0.37, 0.1); ext.add(cab);
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.1), M.sign(extTex, { glow: 0.05 })); lab.position.set(0, 0.64, 0.201); ext.add(lab);
    const win = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.4), M.glass(null, 0.75)); win.position.set(0, 0.3, 0.202); ext.add(win);
    const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.38, 16), M.red); bottle.position.set(0, 0.3, 0.09); ext.add(bottle);
    ext.position.set(-0.3, 0.22, fz + (round ? fs * 0.0 : 0)); if (fs < 0) ext.rotation.y = Math.PI; group.add(ext);
    fireAt = { x: -0.3, y: 0.52, z: fz + fs * 0.12, face: fs };
  }
  B.finish(group);
  return { group, zs, items, fireAt };
}
