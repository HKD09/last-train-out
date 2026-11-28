// The train's materials. Textures are baked on the GPU (src/aqua/bake.js) or drawn on canvas (art.js); nothing is
// downloaded. Inside: lit by the car's own strips (shade.js patchInterior). Outside: lit by the station (the kit's patch).
import * as THREE from 'three';
import { bakeSurface, SURF_BRUSHED, hexU } from '../bake.js';
import { patchInterior, patchExterior } from './shade.js';

// speckled rubber floor, mid grey: fine dark and light flecks, faint mottling. One tile = 1 m.
const SURF_TFLOOR = /* glsl */`
uniform vec3 cBase;
void surf(vec2 uv, out vec3 alb, out float h, out float r, out float a){
  vec2 p = uv;
  float m = fbm(p * 5., vec2(5.), 4) * .5 + .5;
  vec3 col = cBase * (.9 + m * .16);
  vec3 g1 = worley(p * 180., vec2(180.)), g2 = worley(p * 420. + 3.1, vec2(420.));
  float dk = step(.74, g1.z) * smoothstep(.34, .12, g1.x), lt = step(g2.z, .14) * smoothstep(.3, .1, g2.x), wh = step(.94, g2.z) * smoothstep(.26, .07, g2.x);
  col = mix(col, col * .38, dk * .9); col = mix(col, col * 1.45 + .03, lt * .75); col = mix(col, vec3(.7, .7, .68), wh * .8);
  alb = col; a = 0.;
  h = fbm(p * 60., vec2(60.), 3) * .0004 - dk * .0002;
  r = .62 + m * .08 - lt * .04;
}`;
// perforated grille (ceiling vents, speakers): staggered round holes in light grey metal. One tile = 0.28 m.
const SURF_VENT = /* glsl */`
void surf(vec2 uv, out vec3 alb, out float h, out float r, out float a){
  vec2 g = uv * 14.; float row = floor(g.y); g.x += mod(row, 2.) * .5; vec2 f = fract(g) - .5;
  float hole = 1. - smoothstep(.27, .32, length(f));
  alb = mix(vec3(.34, .35, .36), vec3(.02), hole); a = hole;
  h = -hole * .0015; r = mix(.4, .95, hole);
}`;
// painted lining: near-white with a faint orange-peel and soft mottling (tints come from vertex colours). 1.2 m.
const SURF_PANEL = /* glsl */`
void surf(vec2 uv, out vec3 alb, out float h, out float r, out float a){
  float m = fbm(uv * 3., vec2(3.), 4); float peel = fbm(uv * 90., vec2(90.), 3);
  alb = vec3(.97 + m * .03); a = 0.;
  h = peel * .0004; r = .55 + m * .05;
}`;
// grimy dark paint for the roof and the underframe: streaks along the car, dust. 2 m.
const SURF_GRIME = /* glsl */`
void surf(vec2 uv, out vec3 alb, out float h, out float r, out float a){
  float s = fbm(vec2(uv.x * 2., uv.y * 14.), vec2(2., 14.), 5) * .5 + .5, d = fbm(uv * 9., vec2(9.), 4) * .5 + .5;
  alb = vec3(.9 + s * .14) * (1. - d * .18); a = d;
  h = d * .002; r = .75 + d * .15;
}`;

export function makeTrainMaterials(renderer, art) {
  const T = {}, M = {};
  T.brushed = bakeSurface(renderer, SURF_BRUSHED, { sizes: [512, 1024, 512], normal: 1.0, uniforms: { cSteel: hexU('#c6cacc'), uSmudge: { value: 0.7 } } });
  T.satin = bakeSurface(renderer, SURF_BRUSHED, { sizes: [512, 1024, 512], normal: 0.7, uniforms: { cSteel: hexU('#d2d3d4'), uSmudge: { value: 0.18 } } }); // the benches and poles inside: cleaner, finer
  T.floor = bakeSurface(renderer, SURF_TFLOOR, { sizes: [1024, 512, 256], normal: 1.0, uniforms: { cBase: hexU('#8e9192') } });
  T.vent = bakeSurface(renderer, SURF_VENT, { sizes: [256, 256, 128], normal: 1.0 });
  T.panel = bakeSurface(renderer, SURF_PANEL, { sizes: [256, 512, 128], normal: 1.0 });
  T.grime = bakeSurface(renderer, SURF_GRIME, { sizes: [512, 256, 128], normal: 1.0 });
  const steelO = { map: T.brushed.map, normalMap: T.brushed.normalMap, roughnessMap: T.brushed.ormMap, metalness: 1, roughness: 1, color: 0xffffff, normalScale: new THREE.Vector2(0.5, 0.5) };
  // ---------------- outside (lit by the station)
  M.xSteel = patchExterior(new THREE.MeshPhysicalMaterial({ ...steelO, color: 0xe2e5e7, roughness: 1.5, anisotropy: 0.7, anisotropyRotation: Math.PI / 2 }), { extraKey: 'steel' });
  M.xPaint = patchExterior(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, map: T.grime.map, normalMap: T.grime.normalMap, normalScale: new THREE.Vector2(0.4, 0.4) }), { rm: true, extraKey: 'paint' });
  M.xNose = patchExterior(new THREE.MeshPhysicalMaterial({ map: art.nose, roughness: 0.2, metalness: 0, clearcoat: 0.0 }), { extraKey: 'nose' });
  M.xLivery = patchExterior(new THREE.MeshStandardMaterial({ map: art.livery, alphaTest: 0.5, roughness: 0.34, metalness: 0.3 }), { extraKey: 'livery' });
  M.xNumber = patchExterior(new THREE.MeshStandardMaterial({ map: art.numbers, alphaTest: 0.5, roughness: 0.4, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1 }), { extraKey: 'num' });
  M.xGlass = patchExterior(new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.03, metalness: 0 }), { glass: true, strips: 0, spec: 0.8, pane: true, uniforms: { aquaGlassAlpha: { value: 0.74 }, aquaGlassRefl: { value: 2.2 } }, extraKey: 'glass' });
  M.xWheel = patchExterior(new THREE.MeshStandardMaterial({ color: 0x7a7672, metalness: 0.85, roughness: 0.42 }), { extraKey: 'wheel' });
  M.xLeaf = M.xSteel; // the door leaves' outside face
  M.xLamp = new THREE.MeshBasicMaterial({ vertexColors: true });
  M.xDest = new THREE.MeshBasicMaterial({ map: art.frontDest, color: new THREE.Color(1, 1, 1).multiplyScalar(2.2) });
  // ---------------- inside (lit by the car's strips)
  M.iPaint = patchInterior(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, map: T.panel.map, normalMap: T.panel.normalMap, normalScale: new THREE.Vector2(0.35, 0.35) }), { rm: true });
  M.iSteel = patchInterior(new THREE.MeshPhysicalMaterial({ ...steelO, map: T.satin.map, normalMap: T.satin.normalMap, roughnessMap: T.satin.ormMap, color: 0xf0eeec, anisotropy: 0.55, anisotropyRotation: Math.PI / 2 }), { rm: true, extraKey: 'steel' });
  M.iFloor = patchInterior(new THREE.MeshStandardMaterial({ map: T.floor.map, normalMap: T.floor.normalMap, roughnessMap: T.floor.ormMap, roughness: 1, metalness: 0, normalScale: new THREE.Vector2(0.6, 0.6) }), { extraKey: 'floor' });
  M.iVent = patchInterior(new THREE.MeshStandardMaterial({ map: T.vent.map, normalMap: T.vent.normalMap, roughnessMap: T.vent.ormMap, roughness: 1, metalness: 0.35 }), { extraKey: 'vent' });
  M.iDecal = patchInterior(new THREE.MeshStandardMaterial({ map: art.atlas, roughness: 0.42, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), { extraKey: 'decal' });
  M.iScreen = patchInterior(new THREE.MeshStandardMaterial({ map: art.screen, color: 0xffffff, roughness: 0.05, metalness: 0, side: THREE.DoubleSide }), { glass: true, extraKey: 'screen', uniforms: { tGlassA: { value: 0.12 }, tGlassRefl: { value: 1.4 } } });
  M.iGlass = patchInterior(new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.03, metalness: 0 }), { glass: true, pane: true, extraKey: 'glass' });
  M.iLeaf = patchInterior(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 }), { rm: true, extraKey: 'leaf' });
  M.iStrap = patchInterior(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 }), { rm: true, extraKey: 'strap', ks: 0.6 });
  M.iStrip = patchInterior(new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(5.5) }), { emit: true, extraKey: 'strip' });
  M.iDisplay = new THREE.MeshBasicMaterial({ map: art.doorDisplay, color: new THREE.Color(1, 1, 1).multiplyScalar(1.25) });
  M.iEndDisp = new THREE.MeshBasicMaterial({ map: art.endDest, color: new THREE.Color(1, 1, 1).multiplyScalar(1.8) });
  for (const m of [M.iDisplay, M.iEndDisp, M.xLamp, M.xDest]) m.userData.aqua = { train: true }; // unlit, keep the station patch off
  M.textures = T;
  return M;
}
