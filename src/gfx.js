// Renderer, post-processing, the fixed pool of lights, and quality presets.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// Skip the lighting maths for lights that cannot reach a pixel (out of range, or switched off).
// With a fixed pool of lights this roughly halves the per-pixel cost.
{
  const call = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.split(call).join('if ( directLight.visible ) { ' + call + ' }');
}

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
  setQuality(name) {
    let q = QUALITY[name] || QUALITY.high; this.qualityName = QUALITY[name] ? name : 'high';
    const ov = new URLSearchParams(location.search); // experiment overrides: ?ratio=1.3&msaa=2&bloom=0
    q = { ...q, ...(ov.has('ratio') ? { ratio: +ov.get('ratio') } : {}), ...(ov.has('msaa') ? { msaa: +ov.get('msaa') } : {}), ...(ov.has('bloom') ? { bloom: ov.get('bloom') !== '0' } : {}), ...(ov.has('shadow') ? { shadow: +ov.get('shadow') } : {}) };
    this.q = q; this.scale = 1;
    const r = this.renderer;
    this.ratio = Math.min(window.devicePixelRatio || 1, q.ratio) * this.scale; r.setPixelRatio(this.ratio);
    for (const k of this.lights.key) { const ms = Math.max(512, q.shadow / 2); k.shadow.mapSize.set(ms, ms); if (k.shadow.map) { k.shadow.map.dispose(); k.shadow.map = null; } }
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
  setScale(k) { this.scale = k; this.ratio = Math.min(window.devicePixelRatio || 1, this.q.ratio) * k; this.resize(); }
  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(this.ratio); this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.ratio); this.composer.setSize(w, h);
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
  setEnv(env) { if (this.envRT && this.envRT !== env) this.envRT.dispose(); this.envRT = env; this.scene.environment = env ? env.texture : null; }
  render(time) {
    this.frameNo = (this.frameNo || 0) + 1; const sm = this.renderer.shadowMap; sm.autoUpdate = true;
    // the stronger of the two shadows is redrawn every frame (every other frame on the lower settings); the fainter one half as often, and not at all once it has faded out
    const every = this.q.shadowEvery || 1, K = this.lights.key, a = K[0].shadow.intensity * K[0].intensity >= K[1].shadow.intensity * K[1].intensity ? 0 : 1, b = 1 - a;
    K[a].shadow.autoUpdate = false; K[a].shadow.needsUpdate = K[a].intensity > 0 && this.frameNo % every === 0;
    K[b].shadow.autoUpdate = false; K[b].shadow.needsUpdate = K[b].intensity > 0 && K[b].shadow.intensity > 0.02 && this.frameNo % (every * 2) === 1;
    this.final.uniforms.uTime.value = time;
    this.composer.render();
  }
}
