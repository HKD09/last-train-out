// The tunnel between stations: one 8 m segment, instanced many times and scrolled past the train.
import * as THREE from 'three';
import { Builder } from './builder.js';
import { addTrack, PIT_Y, PIT_X0, TX, TUN_TOP } from './station.js';

export const SEG = 8;
const N = 46;

export class Tunnel {
  constructor(ctx) {
    const { C } = ctx; const B = new Builder();
    const x0 = PIT_X0, x1 = 0.2, w = x1 - x0, h = TUN_TOP - PIT_Y, cx = (x0 + x1) / 2;
    B.box(C.ballast, w, 0.3, SEG, cx, PIT_Y - 0.15, SEG / 2);
    addTrack(B, C, 0, SEG, TX);
    B.box(C.tunnelWall, 0.3, h + 0.6, SEG, x0 - 0.15, (TUN_TOP + PIT_Y) / 2, SEG / 2);
    B.box(C.tunnelWall, 0.3, h + 0.6, SEG, x1 + 0.15, (TUN_TOP + PIT_Y) / 2, SEG / 2);
    B.box(C.tunnelWall, w + 0.6, 0.3, SEG, cx, TUN_TOP + 0.15, SEG / 2);
    for (const s of [-1, 1]) B.box(C.tunnelWall, 0.7, 0.2, SEG, s < 0 ? x0 + 0.22 : x1 - 0.22, TUN_TOP - 0.22, SEG / 2, { rz: s * Math.PI / 4 });
    for (const z of [0.15, 4.15]) { // ribs
      B.box(C.concrete, 0.14, h, 0.3, x0 + 0.07, (TUN_TOP + PIT_Y) / 2, z); B.box(C.concrete, 0.14, h, 0.3, x1 - 0.07, (TUN_TOP + PIT_Y) / 2, z); B.box(C.concrete, w, 0.14, 0.3, cx, TUN_TOP - 0.07, z);
    }
    // cable runs and a pipe
    for (let k = 0; k < 4; k++) B.cyl(k === 1 ? C.red : C.cable, 0.022, 0.022, SEG, x0 + 0.17, 1.2 + k * 0.11, SEG / 2, { rx: Math.PI / 2, seg: 5 });
    for (let k = 0; k < 3; k++) B.cyl(C.cable, 0.03, 0.03, SEG, x1 - 0.17, 2.3 + k * 0.13, SEG / 2, { rx: Math.PI / 2, seg: 5 });
    B.cyl(C.rustMetal, 0.06, 0.06, SEG, x0 + 0.2, 2.6, SEG / 2, { rx: Math.PI / 2, seg: 7 });
    for (const z of [1, 3, 5, 7]) { B.box(C.galv, 0.1, 0.5, 0.04, x0 + 0.17, 1.36, z); B.box(C.galv, 0.1, 0.42, 0.04, x1 - 0.17, 2.42, z); }
    B.box(C.concrete, 0.25, 0.3, SEG, x0 + 0.12, PIT_Y + 0.15, SEG / 2);
    B.box(C.darkMetal, 0.12, 0.2, 0.3, x0 + 0.2, 2.02, 2.0); // lamp housing
    B.box(C.white, 0.02, 0.3, 0.3, x1 - 0.14, 0.9, 6); // marker board
    this.group = new THREE.Group(); this.group.name = 'tunnel';
    this.meshes = B.finishGeoms().map(({ mat, geo }) => { const m = new THREE.InstancedMesh(geo, mat, N); m.frustumCulled = false; m.receiveShadow = true; this.group.add(m); return m; });
    this.lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.12, 0.22), new THREE.MeshBasicMaterial({ color: 0xffffff }), N);
    this.lamps.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3); this.lamps.frustumCulled = false; this.group.add(this.lamps);
    this.m = new THREE.Matrix4(); this.lastKey = '';
  }
  // intervals: [[u0,u1],...] stretches of track taken by stations; world z = u - travel
  update(travel, intervals) {
    const k0 = Math.floor((travel - 176) / SEG);
    const key = k0 + ':' + intervals.join('|') + ':' + travel.toFixed(3);
    if (key === this.lastKey) return; this.lastKey = key;
    let n = 0; const m = this.m, lc = this.lamps.instanceColor.array;
    for (let k = k0; n < N && k < k0 + N + 12; k++) {
      const u = k * SEG; if (intervals.some(([a, b]) => u + SEG > a + 0.01 && u < b - 0.01)) continue;
      m.makeTranslation(0, 0, u - travel);
      for (const mesh of this.meshes) mesh.setMatrixAt(n, m);
      m.makeTranslation(PIT_X0 + 0.29, 2.02, u - travel + 2.0); this.lamps.setMatrixAt(n, m);
      const blue = ((k % 5) + 5) % 5 === 0; lc[n * 3] = blue ? 0.3 : 2.4; lc[n * 3 + 1] = blue ? 0.8 : 1.9; lc[n * 3 + 2] = blue ? 3.2 : 1.2;
      n++;
    }
    for (const mesh of this.meshes) { mesh.count = n; mesh.instanceMatrix.needsUpdate = true; }
    this.lamps.count = n; this.lamps.instanceMatrix.needsUpdate = true; this.lamps.instanceColor.needsUpdate = true;
  }
}
