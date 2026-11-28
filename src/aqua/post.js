// Environment capture and the post chain.
// captureEnv: the built hall is rendered once into a cube map from a point on the platform, filtered with
// PMREM and used as the environment of every material, box-projected to the hall (see shading.js), so steel,
// glass and stone reflect this room. A second capture lets the first light up the bounce. Re-run it when the
// lighting state changes (power modes); the strip emitters are dimmed during capture because the analytic
// specular already draws their highlights, and the floor mirror is off (the cube faces are not its view).
// Post: MSAA scene pass -> GTAO at reduced resolution -> restrained bloom -> tone mapping and sRGB.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export function captureEnv(renderer, scene, lights, pos, { size = 256, mask = 0xffffffff, emitGain = 0.9, bounces = 3, hide = [] } = {}) {
  const U = lights.U;
  const cubeRT = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType });
  const cc = new THREE.CubeCamera(0.05, 150, cubeRT); cc.position.copy(pos); cc.updateMatrixWorld(true);
  for (const c of cc.children) c.layers.mask = mask;
  const pm = new THREE.PMREMGenerator(renderer);
  const save = { emit: U.aquaEmitGain.value };
  for (const o of hide) o.visible = false;
  let env = null;
  for (let b = 0; b < bounces; b++) {
    U.aquaMirrorOn.value = 0; U.aquaEmitGain.value = emitGain;
    cc.update(renderer, scene);
    const next = pm.fromCubemap(cubeRT.texture);
    if (env) env.dispose();
    env = next; scene.environment = env.texture;
    U.aquaProbe.value.copy(pos).sub(U.aquaOrigin.value); U.aquaBoxOn.value = 1; lights.probe.copy(U.aquaProbe.value); lights.boxOn = 1;
  }
  for (const o of hide) o.visible = true;
  U.aquaEmitGain.value = save.emit;
  cubeRT.dispose(); pm.dispose();
  return env;
}

// Only the scene pass is multisampled; the full-screen passes after it work on single-sample targets
// (EffectComposer would clone the MSAA target and resolve after every pass, which costs more than the passes).
export class Post {
  constructor(renderer, scene, camera, { msaa = 4, ao = true, aoScale = 0.5, bloom = true, bloomDiv = 2, toTarget = false } = {}) {
    this.bloomDiv = bloomDiv; this.renderer = renderer; this.scene = scene; this.camera = camera; this.aoScale = aoScale;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.sceneRT = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: msaa });
    this.rtA = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, depthBuffer: false });
    this.aoCam = camera.clone(false); this.aoLayers = 0b11;
    if (ao) {
      const g = this.gtao = new GTAOPass(scene, this.aoCam, Math.round(size.x * aoScale), Math.round(size.y * aoScale));
      g.output = GTAOPass.OUTPUT.Default; g.blendIntensity = 1.0;
      g.updateGtaoMaterial({ radius: 0.55, distanceExponent: 1.4, thickness: 1.2, scale: 1.0, samples: 12, distanceFallOff: 1.0, screenSpaceRadius: false });
      g.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, radiusExponent: 1, rings: 2, samples: 12 });
      aoExclusions(g, scene, this.aoCam);
    }
    if (bloom) this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.2, 0.5, 2.2);
    this.out = new OutputPass(); this.out.renderToScreen = !toTarget;
    if (toTarget) this.outRT = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, depthBuffer: false });
  }
  dispose() { for (const t of [this.sceneRT, this.rtA, this.outRT]) if (t) t.dispose(); if (this.gtao) this.gtao.dispose(); if (this.bloom) this.bloom.dispose(); this.out.dispose(); }
  setSize(w, h) {
    const pr = this.renderer.getPixelRatio(), W = Math.round(w * pr), H = Math.round(h * pr);
    this.sceneRT.setSize(W, H); this.rtA.setSize(W, H); if (this.outRT) this.outRT.setSize(W, H);
    if (this.gtao) this.gtao.setSize(Math.round(W * this.aoScale), Math.round(H * this.aoScale));
    if (this.bloom) this.bloom.setSize(Math.round(W / this.bloomDiv), Math.round(H / this.bloomDiv)); // the pass halves again inside
    this.out.setSize(W, H);
  }
  render(dt) {
    const r = this.renderer;
    r.setRenderTarget(this.sceneRT); r.clear(); r.render(this.scene, this.camera);
    let src = this.sceneRT;
    if (this.gtao && !this.aoOff) { const c = this.aoCam; c.copy(this.camera, false); c.matrixWorld.copy(this.camera.matrixWorld); c.matrixWorldInverse.copy(this.camera.matrixWorldInverse); c.layers.mask = this.aoLayers; this.gtao.render(r, this.rtA, this.sceneRT); src = this.rtA; }
    if (this.bloom) { if (src === this.sceneRT) { this._copy ??= new OutputCopy(); this._copy.render(r, this.rtA, this.sceneRT); src = this.rtA; } this.bloom.render(r, null, src, dt, false); }
    this.out.render(r, this.outRT || null, src);
    r.setRenderTarget(null);
  }
}
// The ambient occlusion is worked out from its own picture of the hall's depth and normals, then multiplied over the
// finished frame. Whatever was missing from that picture took the occlusion of what stands behind it: a zombie (layer 2)
// or the gun in hand (layer 3) wore the dark corners of the column or bench behind it, moving as they moved, which read
// as seeing through them. Now both go into it as "no surface" (a zero normal: the denoise leaves those pixels white, so
// they take no occlusion). The zombies keep their real depth there, so they still shade the floor and walls round them;
// the gun's depth goes to the far plane, so it shades nothing. Transparent overlays (bullet holes, blood, glass) stay out
// of it: drawn there as solid quads, they left square halos round every hole.
const NO_SURFACE = new THREE.Color(0.5, 0.5, 0.5); // a normal of (0, 0, 0) once unpacked (the target is half-float: exact)
const PASSES = [[2, null], [3, null]];
// A skinned mesh's bones are worked out by three.js in every render call that draws it (the floor mirror, the frame,
// the AO pass), and its bone texture is uploaded again each time, in the middle of the pass: on the Mac's GPU an upload
// there splits the pass (the multisampled target is written out and read back), about 2.5 ms a frame for 22 zombies
// in the mirror alone. Now each visible skeleton is worked out once a frame, before any pass, its texture uploaded then,
// and the passes find it current. (Called at the start of the Aqua frame, after the scene's matrices are updated.)
let _sk = [], _skN = -1, _skT = 0, _frame = 0; const _done = new Set();
function updateOnce() { if (this._bf === _frame) return; this._bf = _frame; THREE.Skeleton.prototype.update.call(this); }
export function bonesFirst(renderer, scene) {
  _frame++;
  if (scene.children.length !== _skN || ++_skT > 60) { _skT = 0; _skN = scene.children.length; _sk.length = 0; scene.traverse((o) => { if (o.isSkinnedMesh) _sk.push(o); }); }
  _done.clear();
  for (const m of _sk) {
    const k = m.skeleton; if (_done.has(k)) continue;
    let vis = !!m.parent; for (let p = m.parent; p; p = p.parent) if (!p.visible) { vis = false; break; } // (its zombie is out: any of its levels of detail may be drawn)
    if (!vis) continue; _done.add(k);
    if (k.update !== updateOnce) k.update = updateOnce;
    k.update(); if (k.boneTexture === null) k.computeBoneTexture(); renderer.initTexture(k.boneTexture);
  }
}
function aoExclusions(g, scene, cam) {
  const zMat = new THREE.MeshBasicMaterial({ color: NO_SURFACE, fog: false, toneMapped: false });
  const vmMat = new THREE.MeshBasicMaterial({ color: NO_SURFACE, fog: false, toneMapped: false, depthFunc: THREE.AlwaysDepth });
  vmMat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace(/\}\s*$/, '\tgl_FragDepth = 1.0;\n}'); };
  vmMat.customProgramCacheKey = () => 'ao-far';
  const base = g.renderOverride.bind(g), _c = new THREE.Vector3(), far = [];
  g.renderOverride = (renderer, mat, target, clearColor, clearAlpha) => {
    base(renderer, mat, target, clearColor, clearAlpha);
    if (mat !== g.normalMaterial) return;
    const mask = cam.layers.mask, ac = renderer.autoClear, bg = scene.background, mu = scene.matrixWorldAutoUpdate; renderer.setRenderTarget(target); renderer.autoClear = false; scene.background = null; scene.matrixWorldAutoUpdate = false; // (matrices are this frame's already)
    // zombies beyond 9 m are left out: there they cover a few pixels of the half-size AO picture, and the leak was a near thing
    _c.setFromMatrixPosition(cam.matrixWorld); far.length = 0; for (const o of scene.children) if (o.visible && o.layers.mask === 4 && o.position.distanceToSquared(_c) > 81) { o.visible = false; far.push(o); }
    for (const [layer, m] of PASSES) { cam.layers.set(layer); scene.overrideMaterial = m || (layer === 2 ? zMat : vmMat); renderer.render(scene, cam); }
    for (const o of far) o.visible = true;
    scene.overrideMaterial = null; cam.layers.mask = mask; renderer.autoClear = ac; scene.background = bg; scene.matrixWorldAutoUpdate = mu;
  };
  g.overrideVisibility = function () {
    const cache = this._visibilityCache;
    this.scene.traverse((o) => {
      cache.set(o, o.visible);
      if (o.isPoints || o.isLine) o.visible = false;
      else if (o.isMesh && o.material) { const m = o.material; if (Array.isArray(m) ? m.every((x) => x.transparent) : m.transparent) o.visible = false; }
    });
  };
}
// plain copy for the no-AO path (bloom adds into its read buffer, which must not be the MSAA one)
class OutputCopy {
  constructor() { this.q = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { t: { value: null } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'uniform sampler2D t; varying vec2 vUv; void main(){ gl_FragColor = texture2D(t, vUv); }', depthTest: false, depthWrite: false })); }
  render(r, to, from) { this.q.material.uniforms.t.value = from.texture; r.setRenderTarget(to); this.q.render(r); }
}
