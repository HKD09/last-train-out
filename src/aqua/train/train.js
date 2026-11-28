// The Aqua Line train (three cars of an Alstom Metropolis-type metro) as an object and a place.
//
//   const tr = await AquaTrain.create(renderer, { next: 23, destination: 0 });
//   scene.add(tr.group); tr.z = 0;                        // docked: doors line up with the station's (doorStops)
//   tr.captureEnv(scene, [stationRoot]);                  // once: the interior's own reflections and bounce light
//   each frame: tr.update(dt, t, { accel, lateral, speed, jolt, camera });
//
// Interface for the game (see TRAIN_PROGRESS.md "For wiring into the game"): doorPoints(), doorStops(), carAt(),
// zones(), carBounds(); seats; panes + breakPane(); solids (invisible, per car); panels + panelAt(); lights
// (TrainLights: set/kill/setPower per fitting); displays (setNext, setDestination, setMessage, breakDisplay); doors per
// doorway (setDoors, setDoor, stick, door, doorState); straps (driven by accel/lateral); setPantograph().
import * as THREE from 'three';
import * as D from './dims.js';
import { buildTrainGeometry, leafGeometry, strapGeometry, wheelsetGeometry, hiddenMat, NUMBER_ROWS } from './build.js';
import { makeTrainMaterials } from './mats.js';
import { TU, TrainLights, captureInterior, placeholderEnv, interiorMats } from './shade.js';
import * as ART from './art.js';
import { LINE3 } from '../theme.js';
import { loadFonts } from '../signs.js';
import { LAYER_NOMIRROR } from '../shading.js';

const ease = (t) => t * t * (3 - 2 * t);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _zero = new THREE.Vector3(0, 0, 0), _one = new THREE.Vector3(1, 1, 1), _y = new THREE.Vector3(0, 1, 0), _x = new THREE.Vector3(1, 0, 0);
const G = 9.81;

export { D as TRAIN_DIMS };
export const CAR_Z = D.CAR_Z, FRONT_Z = D.FRONT_Z;

export class AquaTrain {
  static async create(renderer, opts) { await loadFonts(); return new AquaTrain(renderer, opts); }
  constructor(renderer, { next = 23, destination = 0, stops = [0, 4, 9, 12, 14, 17, 20, 23, 25, 26], pantograph = 3.25 } = {}) {
    this.renderer = renderer;
    this.group = new THREE.Group(); this.group.name = 'aquaTrain';
    this.lights = new TrainLights();
    // ---- drawn parts
    this.doorDisplay = new ART.DoorDisplay(); this.endDest = new ART.DestDisplay({ cols: 150, rows: 18, pitch: 8 }); this.frontDest = new ART.DestDisplay({ cols: 120, rows: 16, pitch: 8 });
    const atlas = ART.interiorAtlas(stops);
    const cabCar = D.CARS[D.N_CARS - 1], lastDoor = cabCar.doors[3], zIn = lastDoor + D.DOOR_W / 2 + 0.035, len = (D.HALF_L - 0.75) - zIn, cw = cabCar.windows.find((w) => w.kind === 'cab');
    const liv = ART.liveryPanel(len, { u0: cw.z - cw.w / 2 - zIn, u1: cw.z + cw.w / 2 - zIn, v0: cw.y0 - 0.16, v1: cw.y1 - 0.16, r: cw.r });
    const nums = ART.carNumbers(NUMBER_ROWS);
    this.art = { atlas: atlas.texture, livery: liv.texture, nose: ART.noseFace(), numbers: nums.texture, screen: ART.screenPrint(), doorDisplay: this.doorDisplay.texture, endDest: this.endDest.texture, frontDest: this.frontDest.texture };
    for (const t of [this.art.endDest, this.art.frontDest]) { t.repeat.set(1, 0.5); t.offset.set(0, 0.5); }
    const M = this.M = makeTrainMaterials(renderer, this.art);
    this.interiorList = [...interiorMats].filter((m) => Object.values(M).includes(m));
    this.placeholderEnv = placeholderEnv(renderer); for (const m of this.interiorList) if (m.isMeshStandardMaterial) m.envMap = this.placeholderEnv.texture;
    this.envLevel = 1;
    // ---- geometry
    const Gm = this.geo = buildTrainGeometry({ cells: atlas.cells });
    this.inside = []; this.outsideParts = [];
    const merged = Gm.bins.merged();
    for (const [key, geo] of Object.entries(merged)) {
      const mat = M[key]; if (!mat) { console.warn('train: no material for', key); continue; }
      const mesh = new THREE.Mesh(geo, mat); mesh.name = 'train:' + key; mesh.matrixAutoUpdate = false; mesh.castShadow = key === 'xSteel' || key === 'xPaint'; mesh.receiveShadow = true; mesh.frustumCulled = false;
      this.group.add(mesh); (key[0] === 'x' ? this.outsideParts : this.inside).push(mesh);
    }
    // cars: an empty frame per car (decals and solids live here), seats, solids
    this.cars = Gm.cars.map((c) => {
      const g = new THREE.Group(); g.name = 'car' + c.index; g.position.set(D.TX, 0, c.cz); this.group.add(g); g.updateMatrixWorld(true);
      const solids = c.solidsB.finish(g, { bin: 6 }).solids;
      return { index: c.index, cz: c.cz, cab: c.cab, group: g, layout: c.layout, doors: c.layout.doors, solids };
    });
    this.solids = this.cars.flatMap((c) => c.solids);
    this.surfaces = []; // (the old train's PanelSurface list; see panels / panelAt for the known surfaces)
    this.seats = Gm.seats.map((s, id) => ({ id, ...s, taken: false }));
    this.panels = Gm.panels.map((p, id) => ({ id, ...p }));
    this.buildDisplays(Gm); this.buildLamps(Gm); this.buildLeaves(); this.buildPanes(Gm); this.buildStraps(Gm); this.buildWheels(Gm); this.buildPanto(pantograph);
    // ---- state
    this.doorState = { [1]: [], [-1]: [] };
    for (const c of this.cars) for (const s of [1, -1]) c.doors.forEach((d, i) => this.doorState[s].push({ car: c.index, i, z: c.cz + d, t: 0, target: 0, stuck: -1 }));
    this.door = 0; this.doorTarget = 0; this.odometer = 0; this.speed = 0; this.accel = 0; this.lateral = 0; this.gain = 1;
    this.outside = new THREE.Color(0, 0, 0);
    this.breakables = [];
    for (const p of this.panes) this.breakables.push({ kind: 'pane', pane: p, get x() { return p.leaf ? p.leaf.side * D.LEAF_X : p.x; }, get y() { return p.y; }, get z() { return p.leaf ? p.leaf.zc : p.z; }, r: Math.max(p.w, p.h) * 0.5, owner: this.cars[p.carIndex].group, hit: () => this.breakPane(p) });
    this.setNext(next); this.setDestination(destination);
    this.group.traverse((o) => { if (o.isMesh) o.layers.set(LAYER_NOMIRROR); });
    this.applyDoors(true); this.stepStraps(0); this.syncUniforms();
  }
  get z() { return this.group.position.z; }
  set z(v) { this.group.position.z = v; }

  // ---------------------------------------------------------------------------- building helpers
  buildDisplays(Gm) {
    // door displays: all quads in one mesh; each display's atlas row (this side / other side / dark / cracked) is its UVs
    const geos = Gm.displays.map((d) => d.geo), n = geos.length;
    const pos = [], uv = [], idx = []; this.displays = [];
    Gm.displays.forEach((d, k) => {
      const g = d.geo, base = pos.length / 3; const P = g.attributes.position, U = g.attributes.uv;
      for (let i = 0; i < P.count; i++) { _v.fromBufferAttribute(P, i).add(new THREE.Vector3(D.TX, 0, this.carZ(d.car))); pos.push(_v.x, _v.y, _v.z); uv.push(U.getX(i), U.getY(i)); }
      for (const i of g.index.array) idx.push(base + i);
      this.displays.push({ id: k, car: d.car, side: d.side, door: d.door, base, count: P.count, row: d.side > 0 ? 0 : 1, broken: false, u: Array.from({ length: P.count }, (_, i) => U.getY(i)), x: D.TX + d.x, y: d.y, z: this.carZ(d.car) + d.z });
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    this.dispMesh = new THREE.Mesh(g, this.M.iDisplay); this.dispMesh.name = 'train:displays'; this.dispMesh.frustumCulled = false; this.group.add(this.dispMesh); this.inside.push(this.dispMesh);
    for (const d of this.displays) this.setDisplayRow(d, d.row);
    void n; void geos;
    // destination displays inside, over the gangways and on the cab partitions
    const eg = []; for (const d of Gm.endDisplays) eg.push(d.geo.translate(D.TX, 0, this.carZ(d.car)));
    const em = new THREE.Mesh(mergeSimple(eg), this.M.iEndDisp); em.name = 'train:endDisplays'; em.frustumCulled = false; this.group.add(em); this.inside.push(em);
  }
  setDisplayRow(d, row) {
    d.row = row; const uv = this.dispMesh.geometry.attributes.uv, R = this.doorDisplay.row(row);
    for (let i = 0; i < d.count; i++) uv.setY(d.base + i, R[0] + d.u[i] * (R[1] - R[0]));
    uv.needsUpdate = true;
  }
  buildLamps(Gm) {
    const parts = []; this.lampSets = [];
    for (const l of Gm.lamps) {
      const front = l.car === D.N_CARS - 1;
      for (const [g, kind] of [[l.head, 'head'], [l.tail, 'tail']]) {
        g.translate(D.TX, 0, this.carZ(l.car)); const n = g.attributes.position.count, c = new Float32Array(n * 3);
        const on = kind === 'head' ? front : !front, col = kind === 'head' ? (on ? [5, 4.8, 4.4] : [0.05, 0.05, 0.05]) : (on ? [4.5, 0.12, 0.06] : [0.08, 0.005, 0.005]);
        for (let i = 0; i < n; i++) c.set(col, i * 3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); parts.push(g);
      }
    }
    const m = new THREE.Mesh(mergeSimple(parts, true), this.M.xLamp); m.name = 'train:lamps'; m.frustumCulled = false; this.group.add(m); this.outsideParts.push(m);
  }
  buildLeaves() {
    const L = this.leafGeo = leafGeometry(), n = this.geo.leaves.length;
    this.leaves = this.geo.leaves.map((l, i) => ({ ...l, i, proxy: null, zc: l.d + l.e * (D.LEAF_W / 2 - 0.01) }));
    this.leafOut = new THREE.InstancedMesh(L.outer, this.M.xSteel, n); this.leafIn = new THREE.InstancedMesh(L.inner, this.M.iLeaf, n);
    for (const m of [this.leafOut, this.leafIn]) { m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; this.group.add(m); }
    this.leafOut.name = 'train:leavesOut'; this.leafIn.name = 'train:leavesIn'; this.outsideParts.push(this.leafOut); this.inside.push(this.leafIn);
    // a solid per leaf (bullets), riding on a proxy that follows the leaf
    for (const l of this.leaves) {
      const car = this.cars[l.car], proxy = new THREE.Group(); car.group.add(proxy); l.proxy = proxy;
      const sol = new THREE.Mesh(boxGeo, hiddenMat); sol.visible = false; sol.scale.set(D.LEAF_T, D.LEAF_H, D.LEAF_W); sol.position.set(0, D.LEAF_H / 2, 0); sol.userData.surf = 'metal'; proxy.add(sol); this.solids.push(sol); l.sol = sol;
    }
  }
  buildPanes(Gm) {
    // leaf windows become panes too, riding on their leaves
    const W = this.leafGeo.win;
    for (const l of this.leaves) {
      const rec = { id: Gm.panes.length, kind: 'leaf', car: l.car, side: l.side, i: l.door, x: 0, y: W.y, z: 0, w: W.w, h: W.h, r: W.r, n: [l.side, 0, 0], hp: 2, broken: false, leaf: l };
      Gm.panes.push(rec); l.pane = rec;
      const sol = new THREE.Mesh(boxGeo, hiddenMat); sol.visible = false; sol.scale.set(0.05, W.h, W.w); sol.position.set(0, W.y, 0); sol.userData.surf = 'glass'; sol.userData.pane = rec; l.proxy.add(sol); rec.sol = sol;
    }
    this.panes = Gm.panes; const n = this.panes.length;
    const plane = new THREE.PlaneGeometry(1, 1);
    this.glassOut = new THREE.InstancedMesh(plane, this.M.xGlass, n); this.glassIn = new THREE.InstancedMesh(plane.clone(), this.M.iGlass, n);
    const size = new Float32Array(n * 3); this.panes.forEach((p, i) => size.set([p.w, p.h, Math.max(0.005, p.r)], i * 3));
    for (const m of [this.glassOut, this.glassIn]) { m.geometry.setAttribute('iSize', new THREE.InstancedBufferAttribute(size, 3)); m.frustumCulled = false; m.renderOrder = 2; this.group.add(m); }
    this.glassOut.name = 'train:glassOut'; this.glassIn.name = 'train:glassIn'; this.outsideParts.push(this.glassOut); this.inside.push(this.glassIn);
    for (const p of this.panes) {
      p.owner = this; p.car = p.car | 0; p.carRef = this.cars[p.car];
      if (p.sol && !p.leaf) { this.cars[p.car].group.add(p.sol); p.sol.updateMatrixWorld(true); this.solids.push(p.sol); }
      else if (p.leaf) this.solids.push(p.sol);
      this.placePane(p);
    }
    // the game's onGlass(pane) reads pane.car.group: give it that shape without losing the index
    for (const p of this.panes) { const idx = p.car; p.carIndex = idx; p.car = { index: idx, group: this.cars[idx].group }; }
  }
  // set both glass instances of a pane from its record (and its leaf, if it rides on one)
  placePane(p) {
    const ci = typeof p.car === 'object' ? p.car.index : p.car, cz = this.carZ(ci), k = p.id;
    if (p.broken) { _m.compose(_p.set(0, -50, 0), _q.identity(), _zero); this.glassOut.setMatrixAt(k, _m); this.glassIn.setMatrixAt(k, _m); return; }
    let x = p.x, y = p.y, z = p.z, s = p.side;
    if (p.leaf) { x = p.leaf.side * D.LEAF_X; z = p.leaf.zc; }
    if (p.kind === 'windscreen') {
      _q.setFromEuler(_e.set(p.tilt, p.cab < 0 ? Math.PI : 0, 0, 'YXZ'));
      _v.set(p.n[0], p.n[1], p.n[2]);
      _m.compose(_p.set(D.TX + x, y, cz + z).addScaledVector(_v, 0.002), _q, _s.set(p.w, p.h, 1)); this.glassOut.setMatrixAt(k, _m);
      _q2.setFromAxisAngle(_y, Math.PI); _q.multiply(_q2);
      _m.compose(_p.set(D.TX + x, y, cz + z).addScaledVector(_v, -0.004), _q, _s); this.glassIn.setMatrixAt(k, _m);
    } else {
      _q.setFromAxisAngle(_y, s * Math.PI / 2); _m.compose(_p.set(D.TX + x + s * 0.003, y, cz + z), _q, _s.set(p.w, p.h, 1)); this.glassOut.setMatrixAt(k, _m);
      _q.setFromAxisAngle(_y, -s * Math.PI / 2); _m.compose(_p.set(D.TX + x - s * 0.003, y, cz + z), _q, _s); this.glassIn.setMatrixAt(k, _m);
    }
    this.glassOut.instanceMatrix.needsUpdate = true; this.glassIn.instanceMatrix.needsUpdate = true;
  }
  buildStraps(Gm) {
    const g = strapGeometry(0.12), n = Gm.straps.length;
    this.straps = Gm.straps.map((s) => ({ x: D.TX + s.x, y: s.y, z: this.carZ(s.car) + s.z, car: s.car, len: s.len, L: 0.1 + s.len * 0.7, a: 0, va: 0, b: 0, vb: 0, phase: s.phase }));
    this.strapMesh = new THREE.InstancedMesh(g, this.M.iStrap, n); this.strapMesh.name = 'train:straps'; this.strapMesh.frustumCulled = false; this.strapMesh.castShadow = false; this.group.add(this.strapMesh); this.inside.push(this.strapMesh);
  }
  buildWheels(Gm) {
    this.wheels = Gm.wheels; this.wheelMesh = new THREE.InstancedMesh(wheelsetGeometry(), this.M.xWheel, this.wheels.length); this.wheelMesh.name = 'train:wheels'; this.wheelMesh.frustumCulled = false; this.group.add(this.wheelMesh); this.outsideParts.push(this.wheelMesh);
  }
  // single-arm pantograph on the middle car's roof, head pressed to a rigid overhead conductor at height y (rail-level frame: the car floor is 0)
  buildPanto(y) {
    this.panto = new THREE.Mesh(new THREE.BufferGeometry(), this.M.xPaint); this.panto.name = 'train:pantograph'; this.panto.frustumCulled = false; this.group.add(this.panto); this.outsideParts.push(this.panto);
    this.setPantograph(y);
  }
  setPantograph(yc) {
    this.pantoY = yc; const zc = this.carZ(Math.floor(D.N_CARS / 2)) - 2.4, x0 = D.TX;
    const parts = [], col = [];
    const add = (geo, c, rm = [0.6, 0.4]) => { geo = geo.index ? geo : geo; parts.push(geo); col.push([geo.attributes.position.count, c, rm]); };
    const B = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
    // base frame on four insulators
    add(B(1.1, 0.06, 1.3, x0, 3.1, zc), 0x3a3d40);
    for (const sx of [-0.45, 0.45]) for (const sz of [-0.5, 0.5]) add(new THREE.CylinderGeometry(0.045, 0.055, 0.12, 10).translate(x0 + sx, 3.02, zc + sz), 0x8a4a2a, [0.3, 0]);
    // two-link arm: hinge at the base, knee towards +z, head over the base
    const hy = 3.14, hz = zc - 0.5, headY = Math.max(3.2, yc - 0.035), headZ = zc + 0.1, L1 = 1.15, L2 = 1.2;
    const dx = headZ - hz, dy = headY - hy, d = Math.min(Math.hypot(dx, dy), L1 + L2 - 1e-3), a = Math.atan2(dy, dx);
    const c1 = Math.acos(Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d))));
    const kz = hz + L1 * Math.cos(a - c1), ky = hy + L1 * Math.sin(a - c1); // knee below the line, pointing forward
    const bar = (p0, p1, r, c) => { const v = new THREE.Vector3().subVectors(p1, p0), len = v.length(); const g = new THREE.CylinderGeometry(r, r, len, 8); g.applyMatrix4(new THREE.Matrix4().compose(p0.clone().add(p1).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(_y, v.normalize()), _one)); add(g, c); };
    for (const sx of [-0.28, 0.28]) bar(new THREE.Vector3(x0 + sx, hy, hz), new THREE.Vector3(x0 + sx * 0.4, ky, kz), 0.035, 0x55595c);
    for (const sx of [-0.12, 0.12]) bar(new THREE.Vector3(x0 + sx * 0.6, ky, kz), new THREE.Vector3(x0 + sx, headY, headZ), 0.022, 0x6a6e71);
    bar(new THREE.Vector3(x0, hy + 0.05, hz - 0.1), new THREE.Vector3(x0, (hy + ky) / 2, (hz + kz) / 2), 0.03, 0x2a2c2e); // damper
    // head: frame and two carbon strips, horns
    add(B(1.05, 0.04, 0.09, x0, headY, headZ), 0x6a6e71); for (const sz of [-0.05, 0.05]) add(B(0.92, 0.03, 0.04, x0, headY + 0.03, headZ + sz), 0x111214, [0.8, 0]);
    for (const sx of [-1, 1]) add(B(0.2, 0.03, 0.06, x0 + sx * 0.6, headY - 0.04, headZ).applyMatrix4(new THREE.Matrix4().makeRotationZ(-sx * 0.5)), 0x6a6e71);
    const g = mergeSimple(parts.map((p) => { if (!p.index) p.setIndex([...Array(p.attributes.position.count).keys()]); return p; }));
    const n = g.attributes.position.count, cc = new Float32Array(n * 3), rm = new Float32Array(n * 2); let o = 0; const C = new THREE.Color();
    for (const [cnt, c, r] of col) { C.set(c); for (let i = 0; i < cnt; i++, o++) { cc.set([C.r, C.g, C.b], o * 3); rm.set(r, o * 2); } }
    g.setAttribute('color', new THREE.BufferAttribute(cc, 3)); g.setAttribute('aRM', new THREE.BufferAttribute(rm, 2));
    if (this.panto.geometry) this.panto.geometry.dispose(); this.panto.geometry = g;
  }
  carZ(i) { return D.CAR_Z[i]; }

  // ---------------------------------------------------------------------------- environment
  // The interior's own reflections: hide the station (pass its root) while the cube is drawn. Re-run after big power changes.
  captureEnv(scene, hide = []) {
    this.syncUniforms(); const env = captureInterior(this.renderer, scene, this, { hide });
    if (this.env && this.env !== this.placeholderEnv) this.env.dispose(); this.env = env; this.envLevel = Math.max(0.05, this.lights.average()); return env;
  }
  syncUniforms() { this.group.updateMatrixWorld(true); TU.tInv.value.copy(this.group.matrixWorld).invert(); }
  // light from outside through the open doors and windows on the platform side (+x); a colour, or 0 in the tunnel
  setOutside(c) { if (typeof c === 'number') this.outside.setScalar(c); else this.outside.copy(c); TU.tOutside.value.copy(this.outside); }

  // ---------------------------------------------------------------------------- displays
  setNext(index, dir = null) { this.next = index; this.doorDisplay.set({ next: index, dir: dir ?? (this.destIndex != null && this.destIndex < index ? -1 : 1) }); }
  setDestination(v) { // a LINE3 index, or an English name (the old train took a string)
    let i = typeof v === 'number' ? v : LINE3.findIndex((s) => s[1].toLowerCase() === String(v).toLowerCase()); if (i < 0) i = 0;
    this.destIndex = i; const [mr, en] = LINE3[i]; this.endDest.set(mr, en); this.frontDest.set(mr, en.toUpperCase());
    if (this.next != null) this.doorDisplay.set({ dir: i < this.next ? -1 : 1 });
  }
  setMessage(text) { this.doorDisplay.set({ msg: text || '' }); }
  setDoorSide(side) { for (const d of this.displays) if (!d.broken && d.row < 2) this.setDisplayRow(d, d.side === side ? 0 : 1); }
  breakDisplay(d) { if (d.broken) return false; d.broken = true; this.setDisplayRow(d, 3); return true; }
  setDisplaysPower(k) { this.M.iDisplay.color.setScalar(1.25 * k); this.M.iEndDisp.color.setScalar(1.8 * k); this.M.xDest.color.setScalar(2.2 * k); }

  // ---------------------------------------------------------------------------- doors (per doorway, 0..1)
  // side +1 is the platform side in the game. setDoors(open) is the old interface (all platform-side doorways).
  setDoors(open, side = 1) { this.doorTarget = open ? 1 : 0; for (const d of this.doorState[side]) d.target = open ? 1 : 0; }
  setDoor(side, i, t, instant = false) { const d = this.doorState[side][i]; d.target = t; if (instant) d.t = t; }
  stick(side, i, amount) { this.doorState[side][i].stuck = amount; } // an arm or a body in the doors: held at amount (-1 frees it)
  get doorsOpen() { return this.door > 0.93; }
  get doorsClosed() { return this.door < 0.02; }
  doorAmount(side, i) { const d = this.doorState[side][i]; return d.stuck >= 0 ? Math.max(d.stuck, d.t) : d.t; }
  applyDoors(force = false) {
    let moved = force; const rate = 1 / 2.2;
    if (!force) for (const s of [1, -1]) for (const d of this.doorState[s]) if (d.t !== d.target) { d.t = d.target > d.t ? Math.min(d.target, d.t + this._dt * rate) : Math.max(d.target, d.t - this._dt * rate); moved = true; }
    if (!moved && !this._stuckDirty) return;
    this._stuckDirty = false;
    let sum = 0; for (const d of this.doorState[1]) sum += d.stuck >= 0 ? Math.max(d.stuck, d.t) : d.t;
    this.door = sum / this.doorState[1].length;
    this.leaves.forEach((l, k) => {
      const st = this.doorState[l.side][l.car * 4 + l.door], t = ease(st.stuck >= 0 ? Math.max(st.stuck, st.t) : st.t);
      l.zc = l.d + l.e * (D.LEAF_W / 2 - 0.01) + l.e * (D.DOOR_W / 2) * t;
      _q.setFromAxisAngle(_y, l.side > 0 ? 0 : Math.PI);
      _m.compose(_p.set(D.TX + l.side * D.LEAF_X, 0, this.carZ(l.car) + l.zc), _q, _one); this.leafOut.setMatrixAt(k, _m); this.leafIn.setMatrixAt(k, _m);
      l.proxy.position.set(l.side * D.LEAF_X, 0, l.zc); l.proxy.updateMatrixWorld(true);
      if (l.pane) this.placePane(l.pane);
    });
    this.leafOut.instanceMatrix.needsUpdate = true; this.leafIn.instanceMatrix.needsUpdate = true;
    const open = TU.tOpen.value; this.doorState[1].forEach((d, i) => { open[i] = ease(d.stuck >= 0 ? Math.max(d.stuck, d.t) : d.t); });
  }

  // ---------------------------------------------------------------------------- panes
  breakPane(p) {
    if (p.broken) return false; p.broken = true; this.placePane(p);
    if (p.sol) { p.sol.userData.dead = true; const k = this.solids.indexOf(p.sol); if (k >= 0) this.solids.splice(k, 1); }
    if (this.onGlass) this.onGlass(p);
    return true;
  }
  brokenPanes() { return this.panes.filter((p) => p.broken); }

  // ---------------------------------------------------------------------------- where things are (game frame)
  // walkable rectangles for a body centre (x, z world); docked: doorways onto the platform where the doors are open
  zones(out, docked) {
    const tz = this.z, TX = D.TX;
    for (const c of this.cars) {
      const lay = c.layout, z0 = tz + c.cz + (c.cab === -1 ? -lay.part + 0.35 : -D.HALF_L + 0.2), z1 = tz + c.cz + (c.cab === 1 ? lay.part - 0.35 : D.HALF_L - 0.2);
      out.push({ x0: TX - 0.6, x1: TX + 0.6, z0, z1, id: 'T' + c.index });
      for (const d of c.doors) {
        const z = tz + c.cz + d; out.push({ x0: TX - 1.12, x1: TX + 1.12, z0: z - 0.62, z1: z + 0.62, id: 'T' + c.index });
        if (docked) { const st = this.doorState[1][c.index * 4 + c.doors.indexOf(d)], a = st.stuck >= 0 ? Math.max(st.stuck, st.t) : st.t; if (a > 0.6) { const w = 0.62 * Math.min(1, (a - 0.6) / 0.35); out.push({ x0: TX + 1.0, x1: 0.5, z0: z - w, z1: z + w, id: 'D' }); } }
      }
    }
    for (let k = 0; k < D.N_CARS - 1; k++) out.push({ x0: TX - 0.55, x1: TX + 0.55, z0: tz + D.CAR_Z[k] + D.HALF_L - 0.4, z1: tz + D.CAR_Z[k + 1] - D.HALF_L + 0.4, id: 'G' + k });
  }
  carAt(x, z) { if (x < D.TX - D.HALF_W || x > D.TX + D.HALF_W) return -1; const lz = z - this.z; for (const c of this.cars) if (Math.abs(lz - c.cz) < D.HALF_L + D.GAP / 2) return c.index; return -1; }
  carBounds(i) { const c = this.cars[i], tz = this.z; return { x0: D.TX - 1.3, x1: D.TX + 1.3, z0: tz + c.cz - (c.cab === -1 ? c.layout.part : D.HALF_L - 0.15), z1: tz + c.cz + (c.cab === 1 ? c.layout.part : D.HALF_L - 0.15), ground: () => 0 }; }
  doorPoints() { const out = []; for (const c of this.cars) c.doors.forEach((d, i) => out.push({ z: this.z + c.cz + d, car: c.index, i })); return out; }
  doorStops() { return this.doorPoints().map((d) => ({ z: d.z - this.z, w: D.DOOR_W + 0.1, car: d.car })); }
  // the known surface at a train-local point (within 6 cm of its plane), or null
  panelAt(p, tol = 0.06) {
    let best = null, bd = tol;
    for (const s of this.panels) {
      const cz = this.carZ(s.car), ox = D.TX + s.o[0], oy = s.o[1], oz = cz + s.o[2], dx = p.x - ox, dy = p.y - oy, dz = p.z - oz;
      const dist = Math.abs(dx * s.n[0] + dy * s.n[1] + dz * s.n[2]); if (dist > bd) continue;
      const u = dx * s.u[0] + dy * s.u[1] + dz * s.u[2], v = dx * s.v[0] + dy * s.v[1] + dz * s.v[2];
      if (u < -0.02 || u > s.uLen + 0.02 || v < -0.02 || v > s.vLen + 0.02) continue; best = s; bd = dist;
    }
    return best;
  }
  // nearest free seat to a world point within r
  seatNear(x, z, r = 1.2) { let best = null, bd = r; for (const s of this.seats) { if (s.taken) continue; const d = Math.hypot(s.pos.x - x, s.pos.z + this.z - z); if (d < bd) { bd = d; best = s; } } return best; }
  // the light fitting a ray passes within 6 cm of (train-local ray), for shooting the strips out
  fittingOnRay(o, d, maxT) {
    let best = null, bt = maxT;
    for (const s of this.lights.sections) { _v.set(s.x - o.x, s.y - o.y, s.z - o.z); const t = _v.dot(d); if (t < 0 || t > bt) continue; const off = _v.addScaledVector(d, -t); if (Math.abs(off.z) > s.len / 2 || off.x * off.x + off.y * off.y > 0.0036) continue; best = s; bt = t; }
    return best;
  }
  shootFitting(s) { if (this.lights.get(s.car, s.side, s.i) <= 0 && this.lights.dead.has(this.lights.key(s.car, s.side, s.i))) return false; this.lights.kill(s.car, s.side, s.i); return true; }

  // ---------------------------------------------------------------------------- per frame
  // the old Train.updateStraps(dt, t, accel, side, jolt): side is the game's unitless sway (about -1..1)
  updateStraps(dt, t, accel = 0, side = 0, jolt = 0) { this.accel = accel; this.lateral = side * 0.6; this.stepStraps(dt, accel, this.lateral, jolt, t); }
  // accel: along the train (m/s2, + = speeding up forwards); lateral: sideways (m/s2, + = towards +x); jolt: 0..1 kick
  stepStraps(dt, accel = this.accel, lateral = this.lateral, jolt = 0, t = 0) {
    const n = this.straps.length, steps = dt > 0 ? Math.max(1, Math.ceil(dt / (1 / 120))) : 0, h = steps ? dt / steps : 0;
    for (let i = 0; i < n; i++) {
      const s = this.straps[i], w2 = G / s.L, wl2 = w2 * 1.35, sy = 0.94 + (s.len - 0.12) * 0.8;
      // a head walking into a strap brushes it aside: push the handle away from the eye, the pendulum carries on from there
      let pa = 0, pb = 0, near = 9; const E = this._eye;
      if (E && Math.abs(s.z - E.z) < 0.9 && Math.abs(s.x - E.x) < 0.9) {
        const Lh = 0.215 * sy, hx = s.x + Lh * Math.sin(s.b), hz = s.z + Lh * Math.sin(s.a), hy = s.y - Lh * Math.cos(s.a) * Math.cos(s.b);
        near = Math.hypot(hx - E.x, hy - E.y, hz - E.z);
        if (near < 0.6) { let nx = hx - E.x, nz = hz - E.z, nl = Math.hypot(nx, nz); if (nl < 1e-3) { nx = 0; nz = 1; nl = 1; } const k = 95 * (0.6 - near) / 0.6; pb = nx / nl * k; pa = nz / nl * k; }
      }
      for (let k = 0; k < steps; k++) {
        // along the car: a pendulum about the rail clip (a little stiffer: the band has to bend); across: free about the rail
        s.va += (-wl2 * Math.sin(s.a) - (accel / s.L) * Math.cos(s.a) - 1.5 * s.va + pa) * h; s.a += s.va * h;
        s.vb += (-w2 * Math.sin(s.b) - (lateral / s.L) * Math.cos(s.b) - 0.9 * s.vb + pb) * h; s.b += s.vb * h;
      }
      if (jolt > 0) { s.vb += (Math.sin(t * 37 + s.phase * 7) * 0.6) * jolt; s.va += Math.cos(t * 23 + s.phase * 3) * 0.3 * jolt; }
      _q.setFromEuler(_e.set(-s.a, 0, s.b, 'ZXY'));
      const fade = near < 0.4 ? Math.max(0, (near - 0.22) / 0.18) : 1; // never drawn right in the eye: it draws up into the rail
      _m.compose(_p.set(s.x, s.y, s.z), _q, _s.set(fade, sy * fade, fade)); this.strapMesh.setMatrixAt(i, _m);
    }
    this.strapMesh.instanceMatrix.needsUpdate = true;
  }
  update(dt, t, o = {}) {
    const old = o && o.isVector3; if (old) o = { player: o, lights: arguments[3], flick: arguments[4] }; // the old Train.update(dt, t, playerPos, lights, flick): straps stepped by updateStraps
    this._dt = dt;
    if (o.accel != null) this.accel = o.accel; if (o.lateral != null) this.lateral = o.lateral; if (o.speed != null) this.speed = o.speed;
    if (o.flick != null) this.gain = o.flick; TU.tGain.value = this.gain;
    if (o.lights) for (const l of o.lights) l.intensity = 0; // the old train's two point lights are not needed
    this.applyDoors();
    this._eye = o.camera ? (this._eyeV || (this._eyeV = new THREE.Vector3())).set(o.camera.position.x - this.group.position.x, o.camera.position.y, o.camera.position.z - this.z) : null; // (train-local)
    if (!old) this.stepStraps(dt, this.accel, this.lateral, o.jolt || 0, t);
    this.lights.update(t);
    TU.tEnvGain.value = Math.max(0.03, Math.min(1.6, this.lights.average() * this.gain / this.envLevel));
    // wheels: roll with the distance travelled
    this.odometer += (o.distance != null ? o.distance : this.speed * dt);
    const ang = this.odometer / D.WHEEL_R;
    this.wheels.forEach((w, i) => { _q.setFromAxisAngle(_x, ang); _m.compose(_p.set(D.TX, D.RAIL_TOP + D.WHEEL_R, w.z), _q, _one); this.wheelMesh.setMatrixAt(i, _m); });
    this.wheelMesh.instanceMatrix.needsUpdate = true;
    // destination displays alternate Marathi / English every 4 s
    const row = Math.floor(t / 4) % 2 ? 0 : 0.5; this.art.endDest.offset.y = row; this.art.frontDest.offset.y = row;
    // drawn first when the eye is inside a car, so the station behind the walls costs nothing
    const cam = o.camera; if (cam) { const p = cam.position, inside = this.carAt(p.x, p.z) >= 0 && p.y > -0.2 && p.y < D.CEIL; if (inside !== this._inside) { this._inside = inside; for (const m of this.inside) if (m.material && !m.material.transparent) m.renderOrder = inside ? -1 : 0; } }
    this.syncUniforms();
  }
  // train-local -> world
  toWorld(p, out = new THREE.Vector3()) { return out.copy(p).applyMatrix4(this.group.matrixWorld); }
  // ---------------------------------------------------------------------------- numbers for the budget
  stats() {
    let tris = 0, calls = 0;
    this.group.traverse((o) => { if (!o.isMesh || !o.visible || (o.material && o.material.visible === false)) return; const g = o.geometry; const n = (g.index ? g.index.count : g.attributes.position ? g.attributes.position.count : 0) / 3; tris += n * (o.isInstancedMesh ? o.count : 1); calls++; });
    return { tris: Math.round(tris), calls, seats: this.seats.length, panes: this.panes.length, straps: this.straps.length, fittings: this.lights.sections.length, displays: this.displays.length, panels: this.panels.length };
  }
  dispose() {
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    for (const m of Object.values(this.M)) if (m && m.dispose) m.dispose();
    for (const T of Object.values(this.M.textures)) for (const t of Object.values(T)) t.dispose();
    for (const t of Object.values(this.art)) t.dispose();
    this.lights.tex.dispose(); if (this.env) this.env.dispose(); this.placeholderEnv.dispose();
    if (this.group.parent) this.group.parent.remove(this.group);
  }
}
const boxGeo = new THREE.BoxGeometry(1, 1, 1);
function mergeSimple(list, withColor = false) {
  const keys = ['position', 'normal', 'uv'].concat(withColor ? ['color'] : []);
  for (const g of list) { if (!g.attributes.normal) g.computeVertexNormals(); if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]); }
  const out = new THREE.BufferGeometry(); let vo = 0; const idx = [];
  for (const k of keys) { const size = list[0].attributes[k].itemSize, tot = list.reduce((a, g) => a + g.attributes[k].count, 0), arr = new Float32Array(tot * size); let o = 0; for (const g of list) { arr.set(g.attributes[k].array, o); o += g.attributes[k].array.length; } out.setAttribute(k, new THREE.BufferAttribute(arr, size)); }
  for (const g of list) { for (const i of g.index.array) idx.push(i + vo); vo += g.attributes.position.count; }
  out.setIndex(idx); return out;
}
