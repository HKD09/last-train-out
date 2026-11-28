// Renderer, post-processing, the fixed pool of lights, and quality presets.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Post, bonesFirst } from './aqua/post.js';
import { FloorMirror } from './aqua/mirror.js';
import { U as AQUA_U } from './aqua/shading.js';

// Skip the lighting maths for lights that cannot reach a pixel (out of range, or switched off).
// With a fixed pool of lights this roughly halves the per-pixel cost.
{
  const call = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.split(call).join('if ( directLight.visible ) { ' + call + ' }');
}

// What each quality tier means for the Aqua Line stations' pipeline (mirror floor, ambient occlusion, MSAA)
export const AQUA_Q = {
  low: { msaa: 0, ao: false, aoScale: 0.5, mScale: 0.35, mSamples: 0, bloom: false },
  medium: { msaa: 2, ao: false, aoScale: 0.5, mScale: 0.5, mSamples: 2, bloom: true },
  high: { msaa: 4, ao: true, aoScale: 0.5, mScale: 0.21, mSamples: 4, bloom: true }, // (floor mirror at a fifth of the width: its blur follows its size, and side by side with 0.42 the floor reads the same)
  ultra: { msaa: 4, ao: true, aoScale: 0.75, mScale: 0.75, mSamples: 4, bloom: true },
};
export const QUALITY = {
  low: { label: 'Low', ratio: 0.8, shadow: 1024, bloom: false, msaa: 0, env: 128, shadowEvery: 2 },
  medium: { label: 'Medium', ratio: 1.0, shadow: 2048, bloom: true, msaa: 2, env: 256, shadowEvery: 2 },
  high: { label: 'High', ratio: 1.3, shadow: 4096, bloom: true, msaa: 4, env: 256, shadowEvery: 1 },
  ultra: { label: 'Ultra', ratio: 1.6, shadow: 4096, bloom: true, msaa: 4, env: 256, shadowEvery: 1 },
};

const FinalShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uHurt: { value: 0 }, uFade: { value: 0 }, uLow: { value: 0 }, uGrain: { value: 0.045 }, uFlash: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uHurt, uFade, uLow, uGrain, uFlash; varying vec2 vUv;
    float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    void main(){
      vec2 c = vUv - 0.5; float r2 = dot(c, c);
      vec2 off = c * r2 * 0.006;
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      float vig = smoothstep(0.95, 0.25, sqrt(r2) * 1.25);
      col *= mix(0.62, 1.0, vig);
      float g = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(col, vec3(g), uLow * 0.6);
      float edge = smoothstep(0.12, 0.6, r2 * 1.9);
      col = mix(col, vec3(0.55, 0.02, 0.02), clamp(uHurt * edge * 0.85 + uLow * edge * 0.35 * (0.7 + 0.3 * sin(uTime * 6.0)), 0.0, 1.0));
      col += (hash(vUv * vec2(1920.0, 1080.0) + fract(uTime) * 91.7) - 0.5) * uGrain;
      col += uFlash;
      col *= 1.0 - uFade;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export class Gfx {
  constructor(canvas, quality = 'high') {
    this.canvas = canvas;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    r.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0x020203);
    this.scene.fog = new THREE.FogExp2(0x0b0d10, 0.015);
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.03, 320);
    this.scene.add(this.camera);
    // --- fixed light pool (the count never changes, so shaders never recompile mid-game)
    // The station is lit by ceiling lamps: each lit stretch is a downward spot (two of them, the nearest, cast shadows) plus a soft
    // point light for the bounce. Which lamps get the real lights is decided every frame from where the player is.
    const L = this.lights = { key: [], spot: [], point: [], train: [], fx: [] };
    const mkSpot = (shadow) => {
      const sp = new THREE.SpotLight(0xffffff, 0, 18, 1.2, 0.85, 2); sp.position.set(0, 4, 0); this.scene.add(sp, sp.target);
      if (shadow) { sp.castShadow = true; sp.shadow.camera.near = 0.3; sp.shadow.focus = 0.86; sp.shadow.bias = -0.0014; sp.shadow.normalBias = 0.04; }
      return sp;
    };
    for (let i = 0; i < 2; i++) L.key.push(mkSpot(true));
    for (let i = 0; i < 6; i++) L.spot.push(mkSpot(false));
    for (let i = 0; i < 6; i++) { const p = new THREE.PointLight(0xffffff, 0, 10, 2); this.scene.add(p); L.point.push(p); }
    L.all = [...L.key, ...L.spot, ...L.point];
    for (let i = 0; i < 2; i++) { const p = new THREE.PointLight(0xfff2dc, 0, 9, 2); this.scene.add(p); L.train.push(p); }
    for (let i = 0; i < 2; i++) { const p = new THREE.PointLight(0xffc070, 0, 14, 2); this.scene.add(p); L.fx.push(p); }
    L.tunnel = []; for (let i = 0; i < 2; i++) { const p = new THREE.PointLight(0xffd9a0, 0, 7, 2); this.scene.add(p); L.tunnel.push(p); }
    L.hemi = new THREE.HemisphereLight(0x9aa6b4, 0x2a2826, 0.1); this.scene.add(L.hemi);
    L.flash = new THREE.SpotLight(0xf0f2f4, 0, 28, 0.5, 0.85, 1.5); this.camera.add(L.flash); L.flash.position.set(0.02, -0.06, -0.55); this.camera.add(L.flash.target); L.flash.target.position.set(0.0, -0.06, -2); // it sits ahead of the weapon so it never lights the gun and hands
    L.head = new THREE.SpotLight(0xfff3d6, 0, 70, 0.5, 0.6, 1.2); this.scene.add(L.head, L.head.target);
    // --- post
    this.final = new ShaderPass(FinalShader);
    this.pmrem = new THREE.PMREMGenerator(r);
    this.envRT = null;
    this.setQuality(quality);
    window.addEventListener('resize', () => this.resize());
  }
  // switch to the Aqua Line pipeline: planar floor mirror, MSAA scene pass, GTAO, bloom, then the game's own final pass
  enableAqua() {
    this.aqua = true; this.mirrorEvery = 1; for (const k of this.lights.key) k.userData.aquaShadow = 1024; this.camera.layers.enable(1); this.camera.layers.enable(2); this.camera.layers.enable(3); // 1 no-mirror, 2 zombies, 3 view model
    // every light on every layer: the AO pass draws the zombies and the gun with cameras on layers 2 and 3 only, which saw
    // no lights; the light count changing between render calls made three.js look up the program of every lit material
    // again in the next pass (about 1.5 ms of the main thread a frame, most of it in the floor mirror)
    const L = this.lights; for (const l of [...L.all, ...L.train, ...L.fx, ...L.tunnel, L.hemi, L.flash, L.head]) l.layers.enableAll();
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    if (this.composer) { this.composer.renderTarget1.dispose(); this.composer.renderTarget2.dispose(); this.composer = null; } if (this.bloom) { this.bloom.dispose(); this.bloom = null; }
    this.setQuality(this.qualityName);
  }
  setQuality(name) {
    let q = QUALITY[name] || QUALITY.high; this.qualityName = QUALITY[name] ? name : 'high';
    const ov = new URLSearchParams(location.search); // experiment overrides: ?ratio=1.3&msaa=2&bloom=0
    q = { ...q, ...(ov.has('ratio') ? { ratio: +ov.get('ratio') } : {}), ...(ov.has('msaa') ? { msaa: +ov.get('msaa') } : {}), ...(ov.has('bloom') ? { bloom: ov.get('bloom') !== '0' } : {}), ...(ov.has('shadow') ? { shadow: +ov.get('shadow') } : {}) };
    this.q = q; this.scale = 1;
    const r = this.renderer;
    this.ratio = this.effRatio(); r.setPixelRatio(this.ratio);
    for (const k of this.lights.key) { const ms = k.userData.aquaShadow || Math.max(512, q.shadow / 2); k.shadow.mapSize.set(ms, ms); if (k.shadow.map) { k.shadow.map.dispose(); k.shadow.map = null; } }
    if (this.aqua) { // the Aqua pipeline for this tier (query overrides as for the old one: ?msaa= ?bloom=0, plus ?ao=0 ?mscale=)
      const a = { ...AQUA_Q[this.qualityName] }, ov = new URLSearchParams(location.search);
      if (ov.has('msaa')) a.msaa = +ov.get('msaa'); if (ov.has('bloom')) a.bloom = ov.get('bloom') !== '0'; if (ov.has('ao')) a.ao = ov.get('ao') !== '0'; if (ov.has('mscale')) a.mScale = +ov.get('mscale');
      this.aq = a;
      if (this.post) this.post.dispose(); if (this.mirror) this.mirror.dispose();
      this.post = new Post(r, this.scene, this.camera, { msaa: a.msaa, ao: a.ao, aoScale: a.aoScale, bloom: a.bloom, toTarget: true });
      this.mirror = new FloorMirror(r, this.scene, { U: AQUA_U }, { scale: a.mScale, samples: a.mSamples });
      this.final.renderToScreen = true;
      this.resize(); return;
    }
    if (this.composer) { this.composer.renderTarget1.dispose(); this.composer.renderTarget2.dispose(); } if (this.bloom) this.bloom.dispose();
    const w = window.innerWidth, h = window.innerHeight;
    const rt = new THREE.WebGLRenderTarget(w * this.ratio, h * this.ratio, { type: THREE.HalfFloatType, samples: q.msaa });
    this.composer = new EffectComposer(r, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    if (q.bloom) { this.bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.34, 0.6, 1.45); this.composer.addPass(this.bloom); } else this.bloom = null;
    this.composer.addPass(new OutputPass());
    this.composer.addPass(this.final);
    this.resize();
  }
  // lower (or restore) the render resolution without changing the quality preset
  setScale(k) { this.scale = k; this.ratio = this.effRatio(); this.resize(); }
  // drawing-buffer pixels per CSS pixel. Aqua Line: no more than about 1.6 million pixels (?pxcap=megapixels, 0 = off), but
  // never fewer than one per CSS pixel: a 1600x1000 window on a 2x screen draws 1600x1000 (not 2080x1300, which ran 6-18%
  // late frames with 22 zombies on a MacBook Air; 0-5% capped), while a 1080p screen at 1x keeps its own resolution
  effRatio() {
    const dpr = window.devicePixelRatio || 1, ov = new URLSearchParams(location.search), cap = this.aqua ? (ov.has('pxcap') ? +ov.get('pxcap') * 1e6 : 1.6e6) : 0;
    const fit = cap > 0 ? Math.max(1, Math.sqrt(cap / Math.max(1, window.innerWidth * window.innerHeight))) : Infinity;
    return Math.min(dpr, this.q.ratio, fit) * this.scale;
  }
  resize() {
    const w = window.innerWidth, h = window.innerHeight; this.ratio = this.effRatio();
    this.renderer.setPixelRatio(this.ratio); this.renderer.setSize(w, h, false);
    if (this.aqua) { if (this.post) this.post.setSize(w, h); if (this.mirror) { const b = this.renderer.getDrawingBufferSize(new THREE.Vector2()); this.mirror.setSize(b.x, b.y); this.mirrorFresh = false; } }
    else { this.composer.setPixelRatio(this.ratio); this.composer.setSize(w, h); }
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  // Render the surroundings into a small cube map and use it for reflections and soft fill.
  captureEnv(pos, hide = []) {
    for (const o of hide) o.visible = false;
    const rt = new THREE.WebGLCubeRenderTarget(this.q.env, { type: THREE.HalfFloatType });
    const cam = new THREE.CubeCamera(0.1, 120, rt); cam.position.copy(pos);
    const fogD = this.scene.fog.density; this.scene.fog.density *= 0.5;
    const envOld = this.scene.environment; this.scene.environment = null;
    cam.update(this.renderer, this.scene);
    this.scene.fog.density = fogD;
    const env = this.pmrem.fromCubemap(rt.texture); rt.dispose();
    for (const o of hide) o.visible = true;
    this.scene.environment = envOld;
    return env; // WebGLRenderTarget; use env.texture
  }
  // shadow casters the floor mirror's camera does not see (the torch's shadows are drawn in the first pass of a frame, the
  // mirror's, which leaves them out; a frame without a mirror pass leaves them out too)
  noMirrorCasters() {
    const sc = this.scene; if (sc.children.length !== this._nmN || ++this._nmT > 120) { this._nmT = 0; this._nmN = sc.children.length; const mm = this.mirror.cam.layers.mask, L = this._nmL = []; sc.traverse((o) => { if (o.isMesh && o.castShadow && !(o.layers.mask & mm)) L.push(o); }); }
    return this._nmL;
  }
  // compileAsync as the frame will draw it: three picks a program by where it renders (the Aqua Line's scene pass goes to a
  // half-float target: linear, no tone mapping), so compiling with the canvas bound made programs the frame never uses
  // and each first draw then compiled again, waiting on the driver (100-200 ms on a ride)
  compileAsync(obj, scene = this.scene) {
    const R = this.renderer, rt = this.post && this.post.sceneRT, prev = R.getRenderTarget();
    if (rt) R.setRenderTarget(rt); try { return R.compileAsync(obj, this.camera, scene); } finally { if (rt) R.setRenderTarget(prev); }
  }
  // the same, for a whole station: the programs handed to the driver now (it compiles them in the background), then a
  // number of frames left for it rather than asking after every program each frame (three's compileAsync does, and on a
  // ride those questions, each a round trip to the GPU process, came to 100 ms)
  async compileQuiet(obj, scene = this.scene, frames = 45) {
    const R = this.renderer, rt = this.post && this.post.sceneRT, prev = R.getRenderTarget();
    if (rt) R.setRenderTarget(rt); try { R.compile(obj, this.camera, scene); } finally { if (rt) R.setRenderTarget(prev); }
    for (let i = 0; i < frames; i++) await new Promise((r) => requestAnimationFrame(r));
  }
  setEnv(env) { if (this.envRT && this.envRT !== env) this.envRT.dispose(); this.envRT = env; this.scene.environment = env ? env.texture : null; }
  render(time) {
    this.frameNo = (this.frameNo || 0) + 1; const sm = this.renderer.shadowMap; sm.autoUpdate = true;
    // the stronger of the two shadows is redrawn every frame (every other frame on the lower settings); the fainter one half as often, and not at all once it has faded out
    const every = this.q.shadowEvery || 1, K = this.lights.key, a = K[0].shadow.intensity * K[0].intensity >= K[1].shadow.intensity * K[1].intensity ? 0 : 1, b = 1 - a;
    K[a].shadow.autoUpdate = false; K[a].shadow.needsUpdate = K[a].intensity > 0 && this.frameNo % every === 0;
    K[b].shadow.autoUpdate = false; K[b].shadow.needsUpdate = K[b].intensity > 0 && K[b].shadow.intensity > 0.02 && this.frameNo % (every * 2) === 1;
    this.final.uniforms.uTime.value = time;
    if (this.aqua) {
      // the scene's matrices once for the frame (three.js would redo them in every render call: mirror, frame, AO), then
      // every visible skeleton's bones, uploaded before any pass begins
      const sc = this.scene, mu = sc.matrixWorldAutoUpdate; let skip = null; sc.updateMatrixWorld(); sc.matrixWorldAutoUpdate = false; bonesFirst(this.renderer, sc);
      try {
      // the floor's reflection: every frame, or every other frame when the safety net asks (mirrorEvery 2: the picture in the
      // floor keeps its place, being projected from where it was drawn; only what moves in it updates 30 times a second)
      if (this.mirrorOn && (this.mirrorEvery !== 2 || this.frameNo % 2 === 0 || !this.mirrorFresh)) { if (this.onMirror) this.onMirror(true); this.mirror.render(this.camera); if (this.onMirror) this.onMirror(false); this.mirrorFresh = true; this.mirrorLit = AQUA_U.aquaMirrorOn.value; } // onMirror: the zombies draw lighter in the reflection
      else if (this.mirrorOn) { AQUA_U.aquaMirrorOn.value = this.mirrorLit; skip = this.noMirrorCasters(); for (const o of skip) { o.userData.cs = o.castShadow; o.castShadow = false; } } // (the torch's shadows, drawn in the frame's pass instead, keep the mirror pass's casters)
      else { AQUA_U.aquaMirrorOn.value = 0; this.mirrorFresh = false; }
      this.post.render(); this.final.render(this.renderer, null, this.post.outRT);
      } finally { sc.matrixWorldAutoUpdate = mu; if (skip) for (const o of skip) o.castShadow = o.userData.cs; }
      return;
    }
    this.composer.render();
  }
}
