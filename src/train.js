// The train: three cars with sliding doors, a lit interior you can walk into,
// breakable windows and side panels that rockets can blow open.
import * as THREE from 'three';
import { Builder, PanelSurface } from './builder.js';
import { std, flat } from './materials.js';
import * as T from './textures.js';
import * as SG from './signs.js';
import { noise } from './textures.js';
import { clamp, damp } from './util.js';

const TX = -1.62;
export const CAR_Z = [-15.6, 0, 15.6], LC = 15, DOOR_Z = [-4.2, 4.2];
const HWo = 1.5, HWi = 1.42, SILL = 0.92, WTOP = 1.95, WALLTOP = 2.28, CEIL = 2.2, DW = 0.75, SKIRT = -0.35;
export const FRONT_Z = CAR_Z[2] + LC / 2 + 0.12;

function trainMats(lib, line) {
  const P = true; const s = (key, fn, o) => lib.get(key, () => lib.fromL3(fn(), o), P);
  const M = {};
  const side = s('t:side:' + line.color, () => T.drawTrainSide({ stripe: line.color }), { nStrength: 2.5 });
  M.extLower = std(side, { metalness: 0.7, vertexColors: true }, [1.27, 1.27]);
  const steel = s('t:steel', () => T.drawMetal({ color: 0x9a9ea2, rough: 85, seed: 3 }), { nStrength: 0.8 });
  M.extUpper = std(steel, { metalness: 0.75, vertexColors: true }, [1.2, 1.2]);
  M.ext = std(steel, { metalness: 0.75 }, [1.2, 1.2]);
  M.roof = std(s('t:roof', () => T.drawMetal({ color: 0x55595c, brushed: false, rough: 190, rust: 0.5, panel: 2, seed: 8 }), { nStrength: 1.5 }), { metalness: 0.3 }, [2, 2]);
  M.under = flat(0x1a1b1c, { roughness: 0.8, metalness: 0.4 });
  const panel = s('t:int', () => T.drawPanels({ color: 0xd8d2c0, perforated: false, n: 2, rough: 140, stain: 0.25, seam: 0x8a857a, seed: 4 }), { nStrength: 1 });
  const glowC = new THREE.Color(0xfff2dc);
  M.int = std(panel, { vertexColors: true, emissive: glowC, emissiveMap: panel.map, emissiveIntensity: 0.13 }, [1.2, 1.2]);
  M.intPlain = std(panel, { emissive: glowC, emissiveMap: panel.map, emissiveIntensity: 0.13 }, [1.2, 1.2]);
  const lino = s('t:lino', () => T.drawLino({}), { nStrength: 1 });
  M.floor = std(lino, { emissive: glowC, emissiveMap: lino.map, emissiveIntensity: 0.1 }, [1.5, 1.5]);
  const fab = s('t:fabric:' + line.color, () => T.drawFabric({ base: 0x1f2f55, a: 0xc8a23c, b: line.color }), { nStrength: 1.5 });
  M.seat = std(fab, { emissive: glowC, emissiveMap: fab.map, emissiveIntensity: 0.14 }, [0.5, 0.5]);
  M.pole = flat(0xd9a514, { roughness: 0.35, metalness: 0.4, emissive: 0x3a2a04, emissiveIntensity: 0.5 });
  M.chrome = flat(0xc8ccd0, { roughness: 0.2, metalness: 1 });
  M.rubber = flat(0x0c0c0c, { roughness: 0.9 });
  M.red = flat(0xb01515, { roughness: 0.4, emissive: 0x300404, emissiveIntensity: 0.6 });
  M.stripe = flat(line.color, { roughness: 0.45, metalness: 0.2 });
  M.yellow = flat(0xd9a514, { roughness: 0.6 });
  M.glass = new THREE.MeshStandardMaterial({ color: 0x8fa4a8, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.0 }); M.glass.userData.ts = [1, 1];
  M.glassDark = new THREE.MeshStandardMaterial({ color: 0x06090b, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.9, envMapIntensity: 1.4 }); M.glassDark.userData.ts = [1, 1];
  M.strip = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.95, 0.86).multiplyScalar(1.7) }); M.strip.userData.ts = [1, 1];
  M.head = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.97, 0.9).multiplyScalar(6) }); M.head.userData.ts = [1, 1];
  M.tail = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.06, 0.03).multiplyScalar(4) }); M.tail.userData.ts = [1, 1];
  M.lampOff = flat(0x1a1a1a, { roughness: 0.3 });
  M.doorLamp = new THREE.MeshBasicMaterial({ color: 0x201000 }); M.doorLamp.userData.ts = [1, 1];
  M.black = flat(0x040404, { roughness: 1 });
  M.torn = new THREE.MeshStandardMaterial({ color: 0x3a3c3f, roughness: 0.55, metalness: 0.8, side: THREE.DoubleSide }); M.torn.userData.ts = [1, 1];
  return M;
}

function adStrip(seed) {
  const k = T.cv(1024, 128), c = k.getContext('2d');
  for (let i = 0; i < 4; i++) { const p = SG.poster(i * 2 + seed, seed + i, { w: 256, h: 384, dirt: 0.3, torn: 0 }); c.drawImage(p, 0, 120, 256, 128, i * 256 + 4, 4, 248, 120); }
  return k;
}
function lineMap(line, names) {
  const k = T.cv(1024, 96), c = k.getContext('2d'); c.fillStyle = '#efece2'; c.fillRect(0, 0, 1024, 96);
  c.fillStyle = '#' + line.color.toString(16).padStart(6, '0'); c.fillRect(40, 30, 944, 12);
  const n = Math.min(names.length, 8); c.textAlign = 'center'; c.textBaseline = 'middle';
  for (let i = 0; i < n; i++) { const x = 60 + i * (904 / (n - 1)); c.fillStyle = '#fff'; c.strokeStyle = '#111'; c.lineWidth = 4; c.beginPath(); c.arc(x, 36, 11, 0, 7); c.fill(); c.stroke(); c.fillStyle = '#111'; c.font = `bold 17px ${SG.FONT}`; c.fillText(names[i], x, 70); }
  SG.bullet(c, 22, 36, 16, line.color, line.letter);
  return k;
}

export class Train {
  constructor(ctx, line, names) {
    const { lib, C } = ctx; this.lib = lib; this.line = line;
    const M = this.M = trainMats(lib, line);
    this.group = new THREE.Group(); this.group.name = 'train';
    this.cars = []; this.surfaces = []; this.solids = []; this.breakables = []; this.leaves = []; this.panes = []; this.strapAt = [];
    this.door = 0; this.doorTarget = 0; this.flicker = 1;
    this.adTex = lib.get('t:ads', () => lib.tex(adStrip(3)), true);
    this.mapTex = lib.tex(lineMap(line, names), { repeat: false });
    this.destCanvas = T.cv(512, 96); this.destTex = lib.tex(this.destCanvas, { repeat: false });
    this.destMat = new THREE.MeshBasicMaterial({ map: this.destTex }); this.destMat.color.setScalar(1.6);
    this.adMat = std({ map: this.adTex }, { emissive: 0xffffff, emissiveMap: this.adTex, emissiveIntensity: 0.3, roughness: 0.5 }); this.adMat.roughness = 0.5;
    this.mapMat = std({ map: this.mapTex }, { emissive: 0xffffff, emissiveMap: this.mapTex, emissiveIntensity: 0.35 }); this.mapMat.roughness = 0.5;
    CAR_Z.forEach((cz, i) => this.buildCar(i, cz, C));
    // gangway bellows
    for (const z of [-7.8, 7.8]) { const m = new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.1, 0.62), M.rubber); m.position.set(TX, 1.05, z); this.group.add(m); const b = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.3, 0.62), M.under); b.position.set(TX, -0.5, z); this.group.add(b); }
    // headlight beams (soft cones) on the front car
    const cone = new THREE.ConeGeometry(1.7, 16, 16, 1, true); cone.translate(0, -8, 0); cone.rotateX(-Math.PI / 2);
    const gt = lib.get('fx:cone', () => lib.tex(SG.gradTex(8, 128, [[0, 'rgba(255,255,255,0)'], [0.75, 'rgba(255,255,255,0.35)'], [1, 'rgba(255,255,255,1)']]), { repeat: false }), true);
    this.beamMat = new THREE.MeshBasicMaterial({ map: gt, color: 0xfff2d8, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    for (const x of [-0.95, 0.95]) { const b = new THREE.Mesh(cone, this.beamMat); b.position.set(TX + x, 0.4, FRONT_Z + 0.1); b.rotation.x = 0.04; this.group.add(b); }
    { // hanging straps, hinged at the rail so they can swing with the train
      const n = this.strapAt.length, sg = new THREE.BoxGeometry(0.012, 0.2, 0.03).translate(0, -0.1, 0), hg = new THREE.TorusGeometry(0.05, 0.011, 6, 12).rotateY(Math.PI / 2).translate(0, -0.245, 0);
      this.strapA = new THREE.InstancedMesh(sg, M.rubber, n); this.strapB = new THREE.InstancedMesh(hg, M.pole, n); this.strapPh = this.strapAt.map((_, i) => (i * 2.399) % 6.283);
      for (const m of [this.strapA, this.strapB]) { m.frustumCulled = false; m.castShadow = false; this.group.add(m); }
      this.swing = { a: 0, va: 0, b: 0, vb: 0 }; this.updateStraps(0, 0, 0, 0, 0);
    }
    this.setDestination('NOT IN SERVICE');
    this.group.updateMatrixWorld(true);
  }
  get z() { return this.group.position.z; }
  set z(v) { this.group.position.z = v; }

  buildCar(index, cz, C) {
    const M = this.M, g = new THREE.Group(); g.position.set(TX, 0, cz); this.group.add(g);
    const B = new Builder();
    const cab = index === 2 ? 1 : index === 0 ? -1 : 0; // which end has the driver's cab
    const car = { group: g, cz, index, cab, panes: [] }; this.cars.push(car);
    const macro = (x, y, z) => clamp(0.86 + (noise(z * 0.09 + index, y * 0.3) - 0.5) * 0.5 - 0.25 * Math.exp(-(y - SKIRT) * 3.5), 0.4, 1.02);
    const macroI = (x, y, z) => clamp(0.92 + (noise(z * 0.13 + index * 0.3, y * 0.4 + 0.5) - 0.5) * 0.3, 0.6, 1.02);
    const surf = (o) => { const s = new PanelSurface({ group: g, panel: 0.3, surf: 'metal', chipHp: 0, tornMat: M.torn, ...o }); this.surfaces.push(s); return s; };
    const segs = [[-7.5, -4.95], [-3.45, 3.45], [4.95, 7.5]];
    for (const sd of [-1, 1]) {
      for (const [za, zb] of segs) {
        const len = zb - za;
        // exterior: normal faces away from the car; interior: faces the aisle
        const eo = (y) => (sd > 0 ? [HWo, y, zb] : [-HWo, y, za]), eu = [0, 0, sd > 0 ? -1 : 1];
        const io = (y) => (sd > 0 ? [HWi, y, za] : [-HWi, y, zb]), iu = [0, 0, sd > 0 ? 1 : -1];
        surf({ shape: { type: 'plane', o: eo(SKIRT), u: eu, v: [0, 1, 0], uLen: len, vLen: SILL - SKIRT }, mat: M.extLower, macro, ts: [1.27, SILL - SKIRT], cast: true });
        surf({ shape: { type: 'plane', o: eo(WTOP), u: eu, v: [0, 1, 0], uLen: len, vLen: WALLTOP - WTOP }, mat: M.extUpper, macro });
        surf({ shape: { type: 'plane', o: io(0), u: iu, v: [0, 1, 0], uLen: len, vLen: SILL }, mat: M.int, macro: macroI });
        surf({ shape: { type: 'plane', o: io(WTOP), u: iu, v: [0, 1, 0], uLen: len, vLen: CEIL - WTOP }, mat: M.int, macro: macroI });
        // window band: pillars and panes
        const isCab = cab && Math.sign((za + zb) / 2) === cab && Math.abs(za + zb) > 6;
        const cuts = len > 4 ? [za, za + len / 3, za + 2 * len / 3, zb] : [za, zb];
        for (let k = 0; k < cuts.length; k++) {
          const edge = k === 0 || k === cuts.length - 1; const pw = edge ? 0.14 : 0.16; const pz = cuts[k] + (k === 0 ? pw / 2 : k === cuts.length - 1 ? -pw / 2 : 0);
          B.box(M.ext, HWo - HWi + 0.02, WTOP - SILL, pw, sd * (HWo + HWi) / 2, (SILL + WTOP) / 2, pz, { solid: 'metal' });
        }
        for (let k = 0; k < cuts.length - 1; k++) {
          const z0 = cuts[k] + 0.12, z1 = cuts[k + 1] - 0.12, w = z1 - z0;
          B.box(M.rubber, 0.03, 0.03, w, sd * (HWo - 0.02), SILL + 0.015, (z0 + z1) / 2); B.box(M.rubber, 0.03, 0.03, w, sd * (HWo - 0.02), WTOP - 0.015, (z0 + z1) / 2);
          this.addPane(car, sd * (HWo - 0.04), (SILL + WTOP) / 2, (z0 + z1) / 2, w, WTOP - SILL, isCab);
        }
        // seats along the wall (not in the cab)
        if (!isCab) {
          const s0 = za + 0.12, s1 = zb - 0.12, sl = s1 - s0, zc = (s0 + s1) / 2;
          B.box(M.seat, 0.46, 0.09, sl, sd * (HWi - 0.25), 0.44, zc, { solid: 'soft' }); B.box(M.seat, 0.09, 0.44, sl, sd * (HWi - 0.05), 0.72, zc);
          B.box(M.intPlain, 0.4, 0.34, sl, sd * (HWi - 0.2), 0.23, zc, { solid: 'metal' }); B.box(M.under, 0.3, 0.06, sl, sd * (HWi - 0.15), 0.03, zc);
          for (const ze of [s0, s1]) { // draught screens + grab poles at the bench ends
            B.box(M.intPlain, 0.5, 1.05, 0.03, sd * (HWi - 0.25), 0.55, ze, { solid: 'metal' });
            B.box(M.glass, 0.5, 0.7, 0.012, sd * (HWi - 0.25), 1.43, ze, { cast: false });
            B.cyl(M.pole, 0.018, 0.018, CEIL, sd * (HWi - 0.5), CEIL / 2, ze, { seg: 8 });
          }
          B.cyl(M.pole, 0.016, 0.016, sl, sd * 0.78, 1.88, zc, { rx: Math.PI / 2, seg: 8 });
          for (let z = s0 + 0.4; z < s1 - 0.2; z += 0.62) this.strapAt.push([TX + sd * 0.78, 1.87, cz + z]);
          for (let z = s0 + 1.2; z < s1 - 0.5; z += 2.2) B.cyl(M.pole, 0.012, 0.012, CEIL - 1.88, sd * 0.78, (CEIL + 1.88) / 2, z, { seg: 6, cast: false });
          // advert cards above the windows
          B.box(this.adMat, 0.02, 0.2, sl, sd * (HWi - 0.04), 2.07, zc, { uv: 'keep', uvMul: [sl / 2.4, 1], rz: sd * 0.25, cast: false });
        }
      }
      // door headers, sills and leaves
      for (const dz of DOOR_Z) {
        B.box(M.ext, HWo - HWi + 0.02, WALLTOP - 1.98, 2 * DW, sd * (HWo + HWi) / 2, (WALLTOP + 1.98) / 2, dz, { solid: 'metal' });
        B.box(M.yellow, 0.16, 0.012, 2 * DW, sd * (HWi - 0.02), 0.006, dz, { cast: false }); B.box(M.chrome, 0.1, 0.02, 2 * DW, sd * (HWo - 0.03), 0.005, dz, { cast: false });
        B.box(this.mapMat, 0.012, 0.13, 1.4, sd * (HWi - 0.012), 2.09, dz, { uv: 'keep', cast: false });
        B.box(M.doorLamp, 0.03, 0.05, 0.16, sd * (HWo + 0.012), 2.12, dz, { cast: false });
        B.box(M.red, 0.03, 0.1, 0.07, sd * (HWi - 0.012), 1.5, dz + DW + 0.12, { cast: false });
        for (const side of [-1, 1]) this.addLeaf(car, sd, dz, side, sd > 0);
        B.cyl(M.pole, 0.018, 0.018, CEIL, sd * 0.62, CEIL / 2, dz + DW + 0.05, { seg: 8 }); B.cyl(M.pole, 0.018, 0.018, CEIL, sd * 0.62, CEIL / 2, dz - DW - 0.05, { seg: 8 });
      }
    }
    // floor, ceiling, light strips, roof
    B.box(M.floor, 2 * HWi, 0.12, LC, 0, -0.06, 0, { solid: 'metal' });
    B.box(M.intPlain, 2 * HWi, 0.06, LC, 0, CEIL + 0.03, 0, { cast: false });
    for (const x of [-0.5, 0.5]) { B.box(M.strip, 0.14, 0.015, LC - 1.2, x, CEIL - 0.008, 0, { cast: false }); B.box(M.chrome, 0.2, 0.01, LC - 1.1, x, CEIL - 0.002, 0, { cast: false }); }
    for (let z = -6; z <= 6; z += 3) B.box(M.under, 0.5, 0.012, 0.9, 0, CEIL - 0.006, z, { cast: false });
    const roof = new THREE.CylinderGeometry(HWo, HWo, LC, 14, 1, true, -Math.PI / 2, Math.PI); roof.rotateX(-Math.PI / 2);
    B.add(roof, M.roof, { m: new THREE.Matrix4().makeScale(1, 0.24, 1).setPosition(0, WALLTOP, 0), uv: 'keep', uvMul: [3, 6], solid: 'metal' });
    for (const z of [-3.6, 3.6]) { B.box(M.roof, 1.5, 0.22, 2.6, 0, WALLTOP + 0.4, z); B.box(M.under, 1.3, 0.04, 2.2, 0, WALLTOP + 0.52, z, { cast: false }); }
    // underframe and bogies
    B.box(M.under, 2 * HWo - 0.1, 0.25, LC - 0.2, 0, -0.245, 0, { solid: 'metal' });
    for (const z of [-2.6, 0, 2.6]) B.box(M.under, 2.2, 0.42, 1.6, 0, -0.56, z);
    for (const bz of [-5, 5]) {
      B.box(M.under, 2.0, 0.2, 2.6, 0, -0.52, bz);
      for (const az of [-0.9, 0.9]) { B.cyl(M.under, 0.06, 0.06, 1.7, 0, -0.5, bz + az, { rz: Math.PI / 2, seg: 6 }); for (const x of [-0.7175, 0.7175]) B.cyl(C.rail, 0.42, 0.42, 0.13, x, -0.5, bz + az, { rz: Math.PI / 2, seg: 18 }); }
    }
    // end walls / gangway doors / cab
    for (const e of [-1, 1]) {
      if (cab === e) this.addCab(B, car, e);
      else {
        for (const x of [-1, 1]) B.box(M.intPlain, HWi - 0.42, CEIL + 0.1, 0.1, x * (HWi + 0.42) / 2, CEIL / 2, e * 7.45, { solid: 'metal' });
        B.box(M.intPlain, 0.84, CEIL - 1.95, 0.1, 0, (CEIL + 1.95) / 2, e * 7.45);
        B.box(M.ext, 0.82, 1.95, 0.05, 0, 0.975, e * 7.44, { solid: 'metal' }); B.box(M.glassDark, 0.5, 0.7, 0.06, 0, 1.45, e * 7.44, { cast: false }); B.box(M.chrome, 0.03, 0.14, 0.04, 0.3, 1.0, e * 7.4, { cast: false });
        B.box(M.ext, 2 * HWo, WALLTOP - SKIRT, 0.04, 0, (WALLTOP + SKIRT) / 2, e * 7.49);
      }
    }
    // small things: extinguisher, supply crates, litter
    const ex = cab ? -cab : 1;
    B.cyl(M.red, 0.06, 0.06, 0.4, HWi - 0.12, 0.3, ex * 7.2, { seg: 10 }); B.cyl(M.rubber, 0.02, 0.03, 0.08, HWi - 0.12, 0.54, ex * 7.2, { seg: 6 });
    if (index === 1) { const green = flat(0x3a4a2a, { roughness: 0.7, emissive: 0x0a1206, emissiveIntensity: 0.8 }); B.box(green, 0.5, 0.3, 0.34, -HWi + 0.36, 0.15, 7.15, { solid: 'metal' }); B.box(M.yellow, 0.3, 0.02, 0.2, -HWi + 0.36, 0.305, 7.15); B.box(M.red, 0.34, 0.24, 0.26, -HWi + 0.34, 0.42, 7.15); B.box(flat(0xe8e8e8), 0.12, 0.04, 0.012, -HWi + 0.34, 0.44, 7.015); B.box(flat(0xe8e8e8), 0.04, 0.12, 0.012, -HWi + 0.34, 0.44, 7.015); }
    const fin = B.finish(g, { bin: 100 }); this.solids.push(...fin.solids);
    for (const m of fin.meshes) m.frustumCulled = true;
  }

  addPane(car, x, y, z, w, h, isCab) {
    const M = this.M;
    const mesh = new THREE.Mesh(paneGeo, isCab ? M.glassDark : M.glass); mesh.scale.set(w, h, 1); mesh.position.set(x, y, z); mesh.rotation.y = Math.PI / 2; mesh.renderOrder = 2;
    car.group.add(mesh);
    const sol = new THREE.Mesh(boxGeo, hidden); sol.scale.set(0.05, h, w); sol.position.set(x, y, z); sol.visible = false; sol.userData.surf = 'glass';
    car.group.add(sol);
    const pane = { mesh, sol, hp: 3, broken: false, car, x, y, z, w, h };
    sol.userData.pane = pane; this.panes.push(pane); this.solids.push(sol);
    this.breakables.push({ x, y, z, r: Math.max(w, h) * 0.5, owner: car.group, hit: () => this.breakPane(pane) });
  }
  breakPane(pane) {
    if (pane.broken) return false; pane.broken = true; pane.mesh.visible = false; pane.sol.userData.dead = true;
    const i = this.solids.indexOf(pane.sol); if (i >= 0) this.solids.splice(i, 1);
    if (this.onGlass) this.onGlass(pane);
    return true;
  }
  addLeaf(car, sd, dz, side, moving) {
    const M = this.M, g = new THREE.Group(), B = new Builder();
    const x = sd * (HWo + HWi) / 2, w = DW - 0.005;
    B.box(M.ext, 0.045, 0.98, w, 0, 0.49, 0, { solid: 'metal' }); B.box(M.ext, 0.045, 0.2, w, 0, 1.88, 0); B.box(M.ext, 0.045, 0.8, 0.09, 0, 1.38, -w / 2 + 0.045); B.box(M.ext, 0.045, 0.8, 0.09, 0, 1.38, w / 2 - 0.045);
    B.box(M.rubber, 0.05, 1.98, 0.025, 0, 0.99, -side * (w / 2 - 0.012)); B.box(M.glass, 0.012, 0.8, w - 0.18, 0, 1.38, 0, { cast: false, solid: 'glass' });
    B.box(M.stripe, 0.048, 0.1, w, 0, 0.72, 0, { cast: false }); B.box(M.chrome, 0.06, 0.3, 0.025, -sd * 0.01, 1.1, -side * (w / 2 - 0.08), { cast: false });
    const fin = B.finish(g, { bin: 100 }); this.solids.push(...fin.solids);
    g.position.set(x, 0, dz + side * DW / 2); car.group.add(g);
    if (moving) this.leaves.push({ g, base: dz + side * DW / 2, side });
  }
  addCab(B, car, e) {
    const M = this.M, zf = e * 7.5, front = car.index === 2;
    // partition between saloon and cab
    B.box(M.intPlain, 2 * HWi, CEIL, 0.08, 0, CEIL / 2, e * 5.02, { solid: 'metal' }); B.box(M.ext, 0.7, 1.9, 0.03, 0.2, 0.95, e * 4.97, { cast: false }); B.box(M.glassDark, 0.36, 0.5, 0.04, 0.2, 1.5, e * 4.97, { cast: false }); B.box(M.chrome, 0.03, 0.12, 0.05, 0.47, 1.0, e * 4.95, { cast: false });
    B.box(M.black, 2 * HWi - 0.1, CEIL, 2.2, 0, CEIL / 2, e * 6.2, { cast: false });
    // nose
    B.box(M.ext, 2 * HWo, 1.05 - SKIRT, 0.14, 0, (1.05 + SKIRT) / 2, zf, { solid: 'metal' });
    for (const x of [-1.37, 1.37]) B.box(M.ext, 0.26, 0.97, 0.14, x, 1.535, zf, { solid: 'metal' });
    B.box(M.ext, 0.1, 0.97, 0.14, 0, 1.535, zf); B.box(M.ext, 2 * HWo, WALLTOP - 2.02, 0.14, 0, (WALLTOP + 2.02) / 2, zf, { solid: 'metal' });
    B.box(M.glassDark, 2 * HWo - 0.5, 0.97, 0.05, 0, 1.535, zf + e * 0.02, { cast: false, solid: 'glass' });
    B.box(M.stripe, 2 * HWo + 0.01, 0.42, 0.15, 0, 0.72, zf, { cast: false });
    B.box(M.under, 0.02, 0.6, 0.02, -0.5, 1.5, zf + e * 0.08, { rz: 0.5, cast: false });
    // destination display
    const dm = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.24), this.destMat); dm.position.set(0, 2.15, zf + e * 0.075); if (e < 0) dm.rotation.y = Math.PI; car.group.add(dm);
    B.box(M.black, 1.6, 0.3, 0.02, 0, 2.15, zf + e * 0.062, { cast: false });
    // lamps
    for (const x of [-0.95, 0.95]) { B.cyl(front ? M.head : M.lampOff, 0.1, 0.1, 0.04, x, 0.38, zf + e * 0.08, { rx: Math.PI / 2, seg: 14, cast: false }); B.cyl(M.chrome, 0.125, 0.125, 0.03, x, 0.38, zf + e * 0.07, { rx: Math.PI / 2, seg: 14, cast: false }); }
    for (const x of [-1.2, 1.2]) B.cyl(front ? M.lampOff : M.tail, 0.06, 0.06, 0.04, x, 0.38, zf + e * 0.08, { rx: Math.PI / 2, seg: 10, cast: false });
    B.cyl(front ? M.head : M.tail, 0.05, 0.05, 0.04, 0, 2.38, zf + e * 0.08, { rx: Math.PI / 2, seg: 10, cast: false });
    // coupler, anticlimber, steps, handrails
    B.box(M.under, 0.34, 0.26, 0.6, 0, -0.5, zf + e * 0.25); B.box(M.under, 2.4, 0.06, 0.2, 0, -0.1, zf + e * 0.1); B.box(M.under, 2.4, 0.06, 0.2, 0, -0.22, zf + e * 0.1);
    for (const x of [-1.42, 1.42]) B.cyl(M.chrome, 0.015, 0.015, 0.9, x, 1.2, zf + e * 0.09, { seg: 6, cast: false });
    B.box(M.ext, 2 * HWo, WALLTOP - SKIRT, 0.02, 0, (WALLTOP + SKIRT) / 2, zf - e * 0.08);
  }
  // accel: along the train (m/s2), side: lateral shove, jolt: 0..1 kick from a rail joint
  updateStraps(dt, t, accel, side, jolt) {
    const sw = this.swing; // a damped pendulum driven by the train's motion
    sw.va += (-accel * 0.11 - sw.a * 30 - sw.va * 1.6) * dt + jolt * 0.5 * dt * 60 * (Math.sin(t * 91) > 0 ? 1 : -1) * 0.02; sw.a += sw.va * dt;
    sw.vb += (side * 9 - sw.b * 30 - sw.vb * 1.4) * dt; sw.b += sw.vb * dt;
    const n = this.strapAt.length;
    for (let i = 0; i < n; i++) { const p = this.strapAt[i], ph = this.strapPh[i]; _e.set(sw.a * (0.8 + 0.4 * Math.sin(ph)) + Math.sin(t * 2.9 + ph) * 0.02 * Math.min(1, Math.abs(sw.a) * 8 + Math.abs(sw.b) * 8), 0, sw.b * (0.8 + 0.4 * Math.cos(ph))); _qq.setFromEuler(_e); _mm.compose(_pp.set(p[0], p[1], p[2]), _qq, _one); this.strapA.setMatrixAt(i, _mm); this.strapB.setMatrixAt(i, _mm); }
    this.strapA.instanceMatrix.needsUpdate = true; this.strapB.instanceMatrix.needsUpdate = true;
  }
  setDestination(text) {
    const c = this.destCanvas.getContext('2d'); SG.drawLed(this.destCanvas, [[this.line.letter + '  ' + text.toUpperCase(), '']]); this.destTex.needsUpdate = true;
  }
  setDoors(open) { this.doorTarget = open ? 1 : 0; }
  get doorsOpen() { return this.door > 0.93; }
  get doorsClosed() { return this.door < 0.02; }
  // walkable rectangles in world space (for a body centre)
  zones(out, docked) {
    const tz = this.z;
    for (const car of this.cars) {
      const z0 = tz + car.cz - (car.cab === -1 ? 4.6 : 7.05), z1 = tz + car.cz + (car.cab === 1 ? 4.6 : 7.05);
      out.push({ x0: TX - 0.6, x1: TX + 0.6, z0, z1, id: 'T' + car.index });
      for (const dz of DOOR_Z) {
        const z = tz + car.cz + dz;
        out.push({ x0: TX - 1.0, x1: TX + 1.0, z0: z - 0.6, z1: z + 0.6, id: 'T' + car.index });
        if (docked && this.doorsOpen) out.push({ x0: TX + 0.9, x1: 0.5, z0: z - 0.42, z1: z + 0.42, id: 'D' });
      }
    }
  }
  // which car contains this world point (-1 if none)
  carAt(x, z) {
    if (x < TX - 1.45 || x > TX + 1.43) return -1;
    const lz = z - this.z; for (const car of this.cars) if (Math.abs(lz - car.cz) < 7.4) return car.index; return -1;
  }
  doorPoints() { const out = []; for (const car of this.cars) for (const dz of DOOR_Z) out.push({ z: this.z + car.cz + dz, car: car.index }); return out; }
  // where each door stands when the train is docked (train-local z) and its clear width: stations place their platform doors here
  doorStops() { return this.doorPoints().map((d) => ({ z: d.z - this.z, w: 2 * DW, car: d.car })); }
  update(dt, t, playerPos, lights, flick = 1) {
    const prev = this.door;
    this.door = clamp(this.door + Math.sign(this.doorTarget - this.door) * dt / (this.doorTarget < this.door ? this.closeSecs || 1.5 : 1.5), 0, 1); // closeSecs: slower closing (the Aqua Line doors close over their warning beeps)
    if (this.door !== prev || !this._init) {
      this._init = true; const e = this.door * this.door * (3 - 2 * this.door);
      for (const l of this.leaves) l.g.position.z = l.base + l.side * e * (DW - 0.03);
      const moving = this.door > 0.01 && this.door < 0.99;
      this.M.doorLamp.color.setRGB(moving ? 3 : this.door > 0.5 ? 0.1 : 0.12, moving ? 1.3 : this.door > 0.5 ? 1.5 : 0.06, 0.02);
    }
    if (this.door > 0.01 && this.door < 0.99) this.M.doorLamp.color.multiplyScalar(Math.sin(t * 14) > 0 ? 1 : 0.999);
    // two real lights sit in the car nearest the player; the other cars rely on self-lit materials
    let best = this.cars[1], bd = 1e9; for (const car of this.cars) { const d = Math.abs(playerPos.z - (this.z + car.cz)); if (d < bd) { bd = d; best = car; } }
    const cz = this.z + best.cz;
    lights[0].position.set(TX, 1.95, cz - 3.4); lights[1].position.set(TX, 1.95, cz + 3.4);
    lights[0].intensity = lights[1].intensity = 3.6 * flick; lights[0].distance = lights[1].distance = 9;
    this.M.strip.color.setRGB(1.7 * flick, 1.62 * flick, 1.46 * flick);
  }
}
const _e = new THREE.Euler(), _qq = new THREE.Quaternion(), _mm = new THREE.Matrix4(), _pp = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);
const paneGeo = new THREE.PlaneGeometry(1, 1), boxGeo = new THREE.BoxGeometry(1, 1, 1), hidden = new THREE.MeshBasicMaterial({ visible: false });
