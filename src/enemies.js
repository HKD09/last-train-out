// Zombies: procedural lurching animation on a 21-bone skeleton, hit reactions,
// rag-doll falls, simple steering, and the wave director that spawns them.
// The default game's crowd is a cast of six photographed people (assets/zombies/v2): commuter_01 with his four texture
// sets at every stop, and three of the other five in turn (a stop's cast is loaded on the ride before it and let go
// after). Each has tints, builds and heights from its manifest, three levels of detail, a face (morph targets, jaw,
// eyes that find the player) and eyes that catch the torch in the dark. ?oldz=1 (and ?old=1) keeps the three old models.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skClone } from 'three/addons/utils/SkeletonUtils.js';
import { clamp, damp, angleDelta, smoothstep, lerp, RNG } from './util.js';
import { HL, TX, TX2, PIT_Y } from './consts.js';

const QS = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
export const COMMUTER = !QS.has('oldz') && !QS.has('old');
const FORCE_LOD = QS.has('zlod') ? clamp(Math.round(+QS.get('zlod')), 0, 2) : -1; // ?zlod=0: always the full model (for measuring)
const FACE = ['snarl', 'brows_down', 'eyes_wide', 'neck_cords', 'cheeks_hollow'];
const TEX_KEYS = ['map', 'aoMap', 'roughnessMap', 'metalnessMap', 'sheenColorMap'];
const LOD0_MAX = +(QS.get('zlod0') || 2); // at most this many zombies drawn with the full model at once (?zlod0=n to try others)
const BODY_L2_M = QS.has('zbody') ? +QS.get('zbody') : 8; // bodies on the floor take the light model from here (metres; standing zombies at switch_m[1], 14 m): a crowd of them cost 1.6 ms a frame at a dark stop (?zbody=14 as standing)
const PLAIN_M = QS.has('zplain') ? +QS.get('zplain') : 5.5; // beyond this (metres, with a metre of hysteresis) no sheen or clearcoat: they show only close up (?zplain=99 keeps them everywhere)
const TORCH_E = 1.6; // the most torch light a zombie's skin and clothes take (irradiance; two-thirds of what a pale face took at 1.8 m, where it went flat white): more, and they are dimmed to it
const EYE_MAX = 0.44; // radians the eyes may turn from straight ahead before the cornea leaves the lids
const SHINE = 3.2, SHINE_RGB = [1.0, 0.9, 0.74]; // eyes catching the torch: emissive level at full strength
const XAX = new THREE.Vector3(1, 0, 0), EYE = new THREE.Vector3(), _fwd = new THREE.Vector3(), FW = new Float32Array(5);

// the cast: who plays which kinds (commuter_01 plays every kind, so each stop has someone for each), who is preferred
// for a kind when at the stop, and the three of the five that join commuter_01 at each stop, in turn (each of the
// five at three stops in every five). ?cast=a,b,c sets the three for every stop.
export const CAST = ['commuter_01', 'student_01', 'rider_01', 'elder_01', 'salwar_01', 'blazer_01'];
const PLAYS = { commuter_01: ['walker', 'runner', 'crawler', 'brute', 'bloater'], student_01: ['runner', 'walker'], rider_01: ['brute', 'runner'], elder_01: ['bloater', 'walker'], salwar_01: ['walker', 'crawler'], blazer_01: ['runner', 'walker'] };
const PREFER = { brute: 'rider_01', bloater: 'elder_01' };
const ROTA = [['student_01', 'salwar_01', 'elder_01'], ['rider_01', 'blazer_01', 'salwar_01'], ['elder_01', 'student_01', 'blazer_01'], ['rider_01', 'salwar_01', 'student_01'], ['blazer_01', 'elder_01', 'rider_01']];
const CAST_Q = QS.get('cast') ? QS.get('cast').split(',').filter((n) => CAST.includes(n) && n !== 'commuter_01') : null;
export const rosterFor = (stop) => ['commuter_01', ...(CAST_Q || ROTA[(Math.max(1, stop) - 1) % ROTA.length])];
const SLOTS = { commuter_01: 3 }; // shares of a stop's crowd (the others 2 each): commuter_01 has four looks, the others one
const POOL_N = { commuter_01: 12 }; // made before the stop's first wave (the others 8 each: a full wave and the bodies on the floor); more only if a wave needs them
// GPU memory: every map the shader samples at a size that shows (decoded at full size, resized once, the full-size
// copy dropped): occlusion-roughness-metal 1024, sheen 512, the eyes' normal and ORM 512, the cloth's colour and normal
// 1536 (the skin's colour and normal, which carry the face, stay 2048).
// ?zfull=1 keeps every map as shipped (for comparing).
const FULL = QS.has('zfull');
const SHRINK = { orm: 1024, sheen: 512, eyesAux: 512, clothNormal: 1536, clothMap: 1536 };

const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulder_L', 'upperarm_L', 'forearm_L', 'hand_L', 'shoulder_R', 'upperarm_R', 'forearm_R', 'hand_R', 'thigh_L', 'shin_L', 'foot_L', 'toe_L', 'thigh_R', 'shin_R', 'foot_R', 'toe_R'];
const PARENT = [-1, 0, 1, 2, 3, 2, 5, 6, 7, 2, 9, 10, 11, 0, 13, 14, 15, 0, 17, 18, 19];
const [HIPS, SPINE, CHEST, NECK, HEAD, SH_L, UA_L, FA_L, HA_L, SH_R, UA_R, FA_R, HA_R, TH_L, SN_L, FT_L, TO_L, TH_R, SN_R, FT_R, TO_R] = BONES.map((_, i) => i);
// hit volumes: [bone, distance along the bone, radius, zone]
const SPHERES = [[HEAD, 0.1, 0.125, 'head'], [CHEST, 0.2, 0.19, 'torso'], [SPINE, 0.07, 0.185, 'torso'], [HIPS, 0.0, 0.19, 'torso'], [UA_L, 0.14, 0.075, 'limb'], [UA_R, 0.14, 0.075, 'limb'], [FA_L, 0.13, 0.062, 'limb'], [FA_R, 0.13, 0.062, 'limb'], [TH_L, 0.2, 0.105, 'limb'], [TH_R, 0.2, 0.105, 'limb'], [SN_L, 0.2, 0.08, 'limb'], [SN_R, 0.2, 0.08, 'limb']];
// rag-doll points and the sticks between them
const RP = { hips: 0, chest: 1, neck: 2, head: 3, shL: 4, elL: 5, haL: 6, shR: 7, elR: 8, haR: 9, hipL: 10, knL: 11, anL: 12, hipR: 13, knR: 14, anR: 15 };
const RP_SRC = [[HIPS, 0], [CHEST, 0], [NECK, 0], [HEAD, 0.12], [UA_L, 0], [FA_L, 0], [HA_L, 0.07], [UA_R, 0], [FA_R, 0], [HA_R, 0.07], [TH_L, 0], [SN_L, 0], [FT_L, 0], [TH_R, 0], [SN_R, 0], [FT_R, 0]];
const RP_RAD = [0.13, 0.15, 0.09, 0.11, 0.08, 0.05, 0.045, 0.08, 0.05, 0.045, 0.1, 0.06, 0.05, 0.1, 0.06, 0.05];
const STICKS = [[0, 1, 1], [1, 2, 1], [2, 3, 1], [0, 2, 0.8], [2, 4, 1], [2, 7, 1], [4, 7, 1], [1, 4, 1], [1, 7, 1], [0, 10, 1], [0, 13, 1], [10, 13, 1], [1, 10, 0.9], [1, 13, 0.9], [4, 10, 0.5], [7, 13, 0.5], [4, 13, 0.3], [7, 10, 0.3],
  [4, 5, 1], [5, 6, 1], [7, 8, 1], [8, 9, 1], [10, 11, 1], [11, 12, 1], [13, 14, 1], [14, 15, 1], [3, 4, 0.25], [3, 7, 0.25]];
const MINS = [[11, 14, 0.13], [12, 15, 0.12], [5, 1, 0.16], [8, 1, 0.16], [6, 0, 0.14], [9, 0, 0.14], [3, 1, 0.2], [12, 0, 0.35], [15, 0, 0.35], [6, 3, 0.12], [9, 3, 0.12]];

export const TYPES = {
  walker: { hp: 70, speed: [0.9, 1.35], dmg: 12, scale: [0.96, 1.06], lean: 0.2, stride: 0.42, reach: 1.35, atk: 0.75, variants: [0, 1], score: 10 },
  runner: { hp: 48, speed: [3.5, 4.3], dmg: 10, scale: [0.93, 1.02], lean: 0.5, stride: 0.82, reach: 1.4, atk: 0.55, variants: [0, 1], score: 15 },
  brute: { hp: 430, speed: [1.5, 1.8], dmg: 28, scale: [1.24, 1.32], lean: 0.26, stride: 0.5, reach: 1.75, atk: 0.95, variants: [2], score: 50 },
  // legless, dragging itself along the floor: low, quick and easy to miss
  crawler: { hp: 52, speed: [1.7, 2.3], dmg: 9, scale: [0.95, 1.03], lean: 0, stride: 0.5, reach: 1.25, atk: 0.6, variants: [0, 1], score: 15 },
  // swollen with gas: slow and soft, but it bursts when it dies and the cloud burns everything near it
  bloater: { hp: 170, speed: [0.75, 1.0], dmg: 15, scale: [1.08, 1.16], lean: 0.05, stride: 0.36, reach: 1.45, atk: 0.85, variants: [0, 1], score: 30 },
};

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _m = new THREE.Matrix4(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const ID = new THREE.Quaternion(), _tint = new THREE.Color();
function basisQ(xv, upv, out) { // orthonormal frame from a left-right axis and an up hint
  _x.copy(xv).normalize(); _y.copy(upv).addScaledVector(_x, -upv.dot(_x)).normalize(); _z.crossVectors(_x, _y);
  _m.makeBasis(_x, _y, _z); return out.setFromRotationMatrix(_m);
}

// rest pose data the animation works from (shared by every clone of one model)
function restData(scene, id) {
  scene.updateMatrixWorld(true);
  const bones = BONES.map((n) => scene.getObjectByName(n)); if (bones.some((b) => !b)) throw new Error('zombie ' + id + ' is missing bones');
  const V = { scene, restW: [], restWInv: [], restPos: [], restDir: [], restLocalPos: bones[HIPS].position.clone() };
  bones.forEach((b, i) => { V.restW[i] = b.getWorldQuaternion(new THREE.Quaternion()); V.restWInv[i] = V.restW[i].clone().invert(); V.restPos[i] = b.getWorldPosition(new THREE.Vector3()); });
  bones.forEach((b, i) => { const child = PARENT.indexOf(i, i + 1); V.restDir[i] = child >= 0 && PARENT[child] === i && i !== CHEST && i !== HIPS ? V.restPos[child].clone().sub(V.restPos[i]).normalize() : new THREE.Vector3(0, 1, 0).applyQuaternion(V.restW[i]).normalize(); });
  V.restDir[CHEST] = V.restPos[NECK].clone().sub(V.restPos[CHEST]).normalize(); V.restDir[HIPS] = new THREE.Vector3(0, 1, 0);
  V.rp = RP_SRC.map(([b, off]) => V.restPos[b].clone().addScaledVector(V.restDir[b], off));
  V.hipsBasisInv = basisQ(_v.subVectors(V.rp[RP.hipL], V.rp[RP.hipR]), _v2.subVectors(V.rp[RP.chest], V.rp[RP.hips]), new THREE.Quaternion()).invert();
  V.chestBasisInv = basisQ(_v.subVectors(V.rp[RP.shL], V.rp[RP.shR]), _v2.subVectors(V.rp[RP.neck], V.rp[RP.chest]), new THREE.Quaternion()).invert();
  V.height = V.restPos[HEAD].y + 0.2;
  return V;
}

export async function loadZombies(firstStop = 1) {
  if (COMMUTER) { const cast = new Cast(); cast.roster = rosterFor(firstStop); await cast.load(cast.roster); return cast; }
  const loader = new GLTFLoader(); const variants = [];
  for (const id of ['a', 'b', 'c']) {
    const gltf = await loader.loadAsync(`assets/zombies/zombie_${id}.glb`);
    const V = restData(gltf.scene, id);
    V.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; if (o.material.name === 'eyes') { o.material.emissive = new THREE.Color(0xd8e6c8); o.material.emissiveIntensity = 1.1; } else { o.material.roughness = 0.82; o.material.envMapIntensity = 0.6; } } });
    variants.push(V);
  }
  return variants;
}

// Resizing a picture: createImageBitmap from a picture already decoded runs on the main thread (about 25 ms for a
// 2048 map, a hundred for a member's set: a hitch on the ride), so it is done in a small worker; the page's own
// createImageBitmap where a worker cannot be made
let _rw = null, _rn = 0; const _rp = new Map();
function resizer() {
  if (_rw !== null) return _rw;
  try {
    const src = 'onmessage=async(e)=>{const{id,im,w,h}=e.data;try{const out=await createImageBitmap(im,{resizeWidth:w,resizeHeight:h,resizeQuality:"high",premultiplyAlpha:"none",colorSpaceConversion:"none"});im.close();postMessage({id,out},[out]);}catch(err){postMessage({id,err:String(err)});}};';
    _rw = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    _rw.onmessage = (e) => { const p = _rp.get(e.data.id); _rp.delete(e.data.id); if (p) { if (e.data.err) p[1](new Error(e.data.err)); else p[0](e.data.out); } };
    _rw.onerror = () => { for (const [, p] of _rp) p[1](new Error('resizer')); _rp.clear(); _rw = false; };
  } catch (e) { _rw = false; }
  return _rw;
}
async function resized(im, w, h) {
  const W = resizer();
  if (W) { try { const id = ++_rn; return await new Promise((res, rej) => { _rp.set(id, [res, rej]); W.postMessage({ id, im, w, h }, [im]); }); } catch (e) { if (!im.width) throw e; } } // (transferred: only a failure before the move leaves it here)
  const out = await createImageBitmap(im, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); im.close(); return out;
}
// a map at most `size` pixels across: resized once from the decoded picture, which is then closed
async function shrink(t, size) {
  const im = t && t.image; if (FULL || !im || typeof ImageBitmap === 'undefined' || !(im instanceof ImageBitmap) || im.width <= size) return;
  t.image = await resized(im, size, Math.round(im.height * size / im.width)); t.needsUpdate = true;
}
// A big map (2048 across) uploaded in strips of 256 rows a frame apart: one call took 25-45 ms for an sRGB map (the
// GPU process stalls once 16 MB are waiting), a strip under a millisecond. three allocates the texture and its mip
// levels with no pixels (source.dataReady false); the strips go in through its state cache; the mip levels are made
// after the last strip. Small maps, or anything this cannot handle, go up the usual way.
async function uploadInStrips(r, t, rows = 256) {
  const im = t.image, gl = r.getContext();
  if (!im || typeof ImageBitmap === 'undefined' || !(im instanceof ImageBitmap) || im.width * im.height < 2048 * 2048 || !(gl instanceof WebGL2RenderingContext) || r.properties.get(t).__webglTexture) { r.initTexture(t); return; }
  t.source.dataReady = false; try { r.initTexture(t); } finally { t.source.dataReady = true; }
  const tex = r.properties.get(t).__webglTexture; if (!tex) { t.needsUpdate = true; r.initTexture(t); return; }
  for (let y = 0; y < im.height; y += rows) {
    if (!r.properties.get(t).__webglTexture) return; // (let go meanwhile)
    r.state.activeTexture(gl.TEXTURE0); r.state.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, im.width, Math.min(rows, im.height - y), gl.RGBA, gl.UNSIGNED_BYTE, im); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    await new Promise((res) => requestAnimationFrame(res));
  }
  r.state.activeTexture(gl.TEXTURE0); r.state.bindTexture(gl.TEXTURE_2D, tex); if (t.generateMipmaps) gl.generateMipmap(gl.TEXTURE_2D);
}
const texBytes = (t) => { const im = t.image || (t.source && t.source.data); return im && im.width ? Math.round(im.width * im.height * 4 * 4 / 3) : 0; };

// The cast's members are loaded as a stop needs them and let go when no stop or zombie needs them any more.
export class Cast {
  constructor() { this.chars = new Map(); this.loading = new Map(); this.roster = []; }
  get(name) {
    if (this.chars.has(name)) return Promise.resolve(this.chars.get(name));
    if (!this.loading.has(name)) this.loading.set(name, loadChar(name).then((V) => { this.loading.delete(name); this.chars.set(name, V); return V; }, (e) => { this.loading.delete(name); throw e; }));
    return this.loading.get(name);
  }
  load(names) { return Promise.all(names.map((n) => this.get(n))); }
  // the GPU's share of the loaded members (their maps with mip levels), in MB
  get mb() { let b = 0; for (const V of this.chars.values()) { const seen = new Set(); for (const t of V.textures) { const s = t.source; if (seen.has(s)) continue; seen.add(s); b += texBytes(t); } } return +(b / 1048576).toFixed(1); }
}

// One member of the cast: the model, its manifest and its texture sets (commuter_01's B, C and D are fetched beside
// the .glb). One V serves every zombie dressed as this member: what changes per spawn is the dressing.
async function loadChar(name) {
  const dir = 'assets/zombies/v2/';
  const [gltf, man] = await Promise.all([new GLTFLoader().loadAsync(dir + name + '.glb'),
    fetch(dir + name + '.variants.json').then((r) => { if (!r.ok) throw new Error(name + '.variants.json: ' + r.status); return r.json(); })]);
  const V = restData(gltf.scene, name), scene = V.scene, mats = {}; V.name = name;
  scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; mats[o.material.name] = o.material; } });
  const skin = mats.zombie_skin, cloth = mats.zombie_cloth, eyes = mats.zombie_eyes;
  if (!skin || !cloth || !eyes) throw new Error(name + ' is missing a material');
  // roughness stays 1 (it scales the roughness map: wet blood and the eyes keep their contrast); no unlit glow on the eyes
  skin.userData.aquaOpts = { wrap: 0.35 }; eyes.userData.aquaOpts = { envK: 1.3 };
  cloth.alphaToCoverage = true; // hair cards and frayed edges (alphaTest 0.45): soft edges under MSAA, a plain cut-out without it
  eyes.emissive = new THREE.Color(...SHINE_RGB); eyes.emissiveIntensity = 0;
  V.baseSkin = skin.color.clone(); V.baseCloth = cloth.color.clone();
  // the maps at the sizes that show (SHRINK)
  const jobs = [], orm = (m) => m.roughnessMap || m.metalnessMap || m.aoMap;
  for (const m of [skin, cloth]) jobs.push(shrink(orm(m), SHRINK.orm));
  jobs.push(shrink(cloth.map, SHRINK.clothMap), shrink(cloth.sheenColorMap, SHRINK.sheen), shrink(cloth.normalMap, SHRINK.clothNormal), shrink(orm(eyes), SHRINK.eyesAux), shrink(eyes.normalMap, SHRINK.eyesAux));
  await Promise.all(jobs);
  // texture sets: A is what the .glb carries; others swap the skin's and the cloth's maps (fetched, so the single-file build can serve them)
  const own = (m) => Object.fromEntries(TEX_KEYS.map((k) => [k, m[k] || null]));
  V.sets = { A: { zombie_skin: own(skin), zombie_cloth: own(cloth) } }; V.textures = [];
  for (const m of [skin, cloth, eyes]) for (const k of [...TEX_KEYS, 'normalMap', 'clearcoatMap', 'clearcoatRoughnessMap', 'specularIntensityMap']) if (m[k] && !V.textures.includes(m[k])) V.textures.push(m[k]);
  const load = async (path, like, srgb, size) => {
    const r = await fetch(dir + path); if (!r.ok) throw new Error(path + ': ' + r.status);
    const blob = await r.blob(), o = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
    let im = await createImageBitmap(blob, o);
    if (!FULL && size && im.width > size) im = await resized(im, size, Math.round(im.height * size / im.width));
    const t = new THREE.Texture(im);
    t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (like) { t.wrapS = like.wrapS; t.wrapT = like.wrapT; t.minFilter = like.minFilter; t.magFilter = like.magFilter; t.anisotropy = like.anisotropy; t.channel = like.channel; }
    t.needsUpdate = true; V.textures.push(t); return t;
  };
  const sets = [];
  for (const [id, set] of Object.entries(man.textureSets)) {
    if (V.sets[id]) continue; const S = (V.sets[id] = {});
    for (const [mname, m] of Object.entries(set.maps)) {
      const base = V.sets.A[mname]; if (!base) continue; const out = (S[mname] = { ...base });
      if (m.map && base.map) sets.push(load(m.map, base.map, true, mname === 'zombie_cloth' ? SHRINK.clothMap : 0).then((t) => { out.map = t; }));
      if (m.orm) sets.push(load(m.orm, base.roughnessMap || base.metalnessMap || base.aoMap, false, SHRINK.orm).then((t) => {
        if (base.roughnessMap) out.roughnessMap = t; if (base.metalnessMap) out.metalnessMap = t;
        if (base.aoMap) { let ao = t; if (base.aoMap.channel !== t.channel) { ao = t.clone(); ao.channel = base.aoMap.channel; V.textures.push(ao); } out.aoMap = ao; }
      }));
      if (m.sheen && base.sheenColorMap) sets.push(load(m.sheen, base.sheenColorMap, true, SHRINK.sheen).then((t) => { out.sheenColorMap = t; }));
    }
  }
  await Promise.all(sets);
  // the face: jaw and eye bones (children of the head; the game's 21 bones do not include them)
  const wq = (o) => o.getWorldQuaternion(new THREE.Quaternion()), jaw = scene.getObjectByName('jaw');
  if (!jaw) throw new Error(name + ' has no jaw');
  V.face = { jawRest: jaw.quaternion.clone(), jawAxis: new THREE.Vector3(1, 0, 0).applyQuaternion(wq(jaw).invert()),
    eyes: ['eye_L', 'eye_R'].map((n) => { const e = scene.getObjectByName(n); return { name: n, rest: e.quaternion.clone(), restW: wq(e), fwd: new THREE.Vector3(0, 0, 1).applyQuaternion(wq(e).invert()) }; }), fingers: [] };
  for (const [sd, base] of [['L', 38], ['R', 48]]) for (const [f, spread] of [['index', -4], ['middle', 0], ['ring', 6], ['pinky', 12], ['thumb', -16]]) for (let j = 1; j <= 3; j++) { // clawed: knuckles hard, tips curled (look/zombie-pose.js)
    const b = scene.getObjectByName(`${f}${j}_${sd}`); if (b) V.face.fingers.push({ name: b.name, rest: b.quaternion.clone(), claw: THREE.MathUtils.degToRad(f === 'thumb' ? 22 : (base + spread) * (j === 1 ? 0.7 : 1.1)) }); }
  // every skinned mesh in the file uses the same joints and inverse binds: a clone can share one skeleton (one update a pass, not nine)
  const sk = []; scene.traverse((o) => { if (o.isSkinnedMesh) sk.push(o); });
  const S0 = sk[0].skeleton; V.shareSkel = sk.every((m) => m.skeleton.bones.length === S0.bones.length && m.skeleton.bones.every((b, i) => b === S0.bones[i] && m.skeleton.boneInverses[i].equals(S0.boneInverses[i])));
  V.man = man; V.switchM = man.lod.switch_m; V.plays = PLAYS[name] || man.types || ['walker'];
  return V;
}

// everything one member holds on the GPU and in the page, let go (its zombies are already out of play)
function disposeChar(V) {
  for (const t of V.textures) { const im = t.image; t.dispose(); if (typeof ImageBitmap !== 'undefined' && im instanceof ImageBitmap) im.close(); }
  V.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); if (o.isSkinnedMesh && o.skeleton) o.skeleton.dispose(); });
  V.textures.length = 0; V.sets = null;
}

class Zombie {
  constructor(V, vi) {
    this.V = V; this.vi = vi; this.root = skClone(V.scene); this.b = BONES.map((n) => this.root.getObjectByName(n));
    this.W = BONES.map(() => new THREE.Quaternion());
    this.mats = [];
    if (V.face) this.initCommuter();
    else this.root.traverse((o) => { if (o.isMesh && o.material.name !== 'eyes') { o.material = o.material.clone(); this.mats.push(o.material); } });
    this.sph = SPHERES.map(() => new THREE.Vector3()); this.sphStamp = -1;
    this.rag = null; this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
  }
  // one clone of each material for this zombie, shared by its three levels of detail
  initCommuter() {
    const V = this.V, mats = {}; let skel = null;
    this.lods = [[], [], []]; this.morph = [];
    this.root.traverse((o) => {
      if (!o.isMesh) return;
      const nm = o.material.name; o.material = mats[nm] ||= o.material.clone();
      const m = /_lod(\d)$/.exec(o.name); this.lods[m ? +m[1] : 0].push(o);
      if (o.morphTargetDictionary) this.morph.push({ inf: o.morphTargetInfluences, idx: FACE.map((n) => o.morphTargetDictionary[n] ?? -1) });
      if (o.isSkinnedMesh && V.shareSkel) { if (!skel) skel = o.skeleton; else o.skeleton = skel; }
    });
    this.mSkin = mats.zombie_skin; this.mCloth = mats.zombie_cloth; this.mEyes = mats.zombie_eyes; this.mats = [this.mSkin, this.mCloth, this.mEyes];
    this.fullK = this.mats.map((m) => [m.sheen || 0, m.clearcoat || 0]); this.plainK = false;
    this.jaw = this.root.getObjectByName('jaw'); this.eyeB = V.face.eyes.map((e) => this.root.getObjectByName(e.name));
    this.eyeQ = [new THREE.Quaternion(), new THREE.Quaternion()];
    this.fingers = V.face.fingers.map((f) => ({ b: this.root.getObjectByName(f.name), rest: f.rest, claw: f.claw })).filter((f) => f.b); this.clawed = true;
    this.lod = -1; this.lkY = 0; this.lkP = 0; this.faceK = 0; this.flinchT = 0; this.shine = 0;
  }
  setLod(L) { if (L === this.lod || !this.lods) return; this.lod = L; for (let i = 0; i < 3; i++) for (const o of this.lods[i]) o.visible = i === L; }
  // the cloth's sheen and the eyes' and skin's clearcoat cost a good share of a zombie's shading and show only close up
  setPlain(on) { if (on === this.plainK || !this.fullK) return; this.plainK = on; this.mats.forEach((m, i) => { m.sheen = on ? 0 : this.fullK[i][0]; m.clearcoat = on ? 0 : this.fullK[i][1]; }); }
  // texture set and colour for this spawn (the same program for every set: only the maps differ)
  dress(look) {
    const V = this.V, S = V.sets[look.set] || V.sets.A;
    for (const [mname, mat] of [['zombie_skin', this.mSkin], ['zombie_cloth', this.mCloth]]) { const s = S[mname]; if (s) for (const k of TEX_KEYS) if (mat[k] && s[k]) mat[k] = s[k]; }
    this.mSkin.color.copy(V.baseSkin).multiply(_tint.setRGB(look.skin[0], look.skin[1], look.skin[2]));
    this.mCloth.color.copy(V.baseCloth).multiplyScalar(look.cloth);
    this.mEyes.emissiveIntensity = 0; this.shine = 0; this.lookId = look.set;
  }
  // head turning to find the player (model-space yaw and pitch, eased), from where the head was last frame
  track(dt) {
    const e = this.b[HEAD].matrixWorld.elements, dx = EYE.x - e[12], dy = EYE.y - e[13], dz = EYE.z - e[14];
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), mx = dx * cy - dz * sy, mz = dx * sy + dz * cy, hd = Math.hypot(mx, mz) + 1e-4;
    const w = clamp((16 - (this.pd ?? 9)) / 8, 0, 1) * smoothstep(-0.25, 0.3, mz / hd); // someone ahead or to the side, not behind
    const ty = clamp(Math.atan2(mx, mz), -0.8, 0.8) * w, tp = clamp(Math.atan2(dy, hd), -0.45, 0.4) * w, k = 1 - Math.exp(-dt * 3);
    this.lkY += (ty - this.lkY) * k; this.lkP += (tp - this.lkP) * k;
  }
  // the face after the pose: slack and working slowly at a distance, the attack face within about 3 m and through
  // an attack, a wide-eyed flinch when shot; jaw on its bone; eyes onto the player
  face(dt, t) {
    const F = this.V.face; if (!F) return;
    const cw = this.atkW || 0; // fingers clawed through the grab
    if (cw > 0 || this.clawed) { for (const f of this.fingers) f.b.quaternion.copy(f.rest).multiply(_q.setFromAxisAngle(XAX, f.claw * cw)); this.clawed = cw > 0; }
    const st = this.style, want = (this.pd ?? 9) < (this.faceK > 0.5 ? 3.4 : 3.0) || this.attackT >= 0;
    this.faceK = clamp(this.faceK + (want ? dt / 0.25 : -dt / 0.6), 0, 1); this.flinchT = Math.max(0, this.flinchT - dt);
    const k = smoothstep(0, 1, this.faceK), fl = clamp(this.flinchT / 0.1, 0, 1), chew = 0.5 + 0.5 * Math.sin(t * 0.9 + st.ph), c2 = chew * chew;
    FW[0] = lerp(0.1 + 0.12 * c2, 1, k); FW[1] = lerp(0.5, 1, k) * (1 - 0.75 * fl); FW[2] = Math.max(lerp(0.2, 1, k), fl); FW[3] = lerp(0.12, 1, k); FW[4] = this.type === 'bloater' ? 0 : lerp(0.35, 0.8, k); // a bloater's cheeks are swollen, not hollow
    for (const m of this.morph) for (let i = 0; i < 5; i++) if (m.idx[i] >= 0) m.inf[m.idx[i]] = FW[i];
    const jaw = lerp(0.14 + 0.12 * c2 + 0.006 * Math.sin(t * 57 + st.ph), 0.5 + 0.05 * Math.sin(t * 7.3 + st.ph), k) + 0.14 * fl;
    this.jaw.quaternion.copy(F.jawRest).multiply(_q.setFromAxisAngle(F.jawAxis, jaw));
    // eyes: the player's eye in each eye's rest frame under the head as posed now
    const H = _q2.copy(this.W[HEAD]).multiply(this.V.restWInv[HEAD]), cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const we = clamp((22 - (this.pd ?? 9)) / 6, 0, 1), ke = 1 - Math.exp(-dt * 12);
    for (let i = 0; i < 2; i++) {
      const E = F.eyes[i], b = this.eyeB[i], el = b.matrixWorld.elements;
      const dx = EYE.x - el[12], dz = EYE.z - el[14]; _v.set(dx * cy - dz * sy, EYE.y - el[13], dx * sy + dz * cy).normalize();
      _v.applyQuaternion(_q3.copy(H).multiply(E.restW).invert());
      _q3.setFromUnitVectors(E.fwd, _v); const a = 2 * Math.acos(Math.min(1, Math.abs(_q3.w)));
      _q.copy(ID).slerp(_q3, a > EYE_MAX ? we * EYE_MAX / a : we);
      this.eyeQ[i].slerp(_q, ke); b.quaternion.copy(E.rest).multiply(this.eyeQ[i]);
    }
  }
  // dead: mouth fallen open, face let go, eyes to rest, no glint
  deadFace() {
    const F = this.V.face; if (!F) return;
    const w = [0.25, 0.1, 0.45, 0, 0.5]; for (const m of this.morph) for (let i = 0; i < 5; i++) if (m.idx[i] >= 0) m.inf[m.idx[i]] = w[i];
    this.jaw.quaternion.copy(F.jawRest).multiply(_q.setFromAxisAngle(F.jawAxis, 0.34));
    for (let i = 0; i < 2; i++) { this.eyeQ[i].identity(); this.eyeB[i].quaternion.copy(F.eyes[i].rest); }
    this.mEyes.emissiveIntensity = 0; this.shine = 0;
  }
  rel(i, R) { const p = PARENT[i], V = this.V; if (p < 0) this.W[i].copy(R).multiply(V.restW[i]); else this.W[i].copy(this.W[p]).multiply(V.restWInv[p]).multiply(R).multiply(V.restW[i]); }
  relE(i, x, y, z) { _e.set(x, y, z, 'YXZ'); this.rel(i, _q.setFromEuler(_e)); }
  // point bone i along model-space direction d (smallest turn from where its parent would carry it)
  dir(i, d) { const p = PARENT[i], V = this.V; _q2.copy(this.W[p]).multiply(V.restWInv[p]); _v3.copy(V.restDir[i]).applyQuaternion(_q2); _q3.setFromUnitVectors(_v3, _v.copy(d).normalize()); this.W[i].copy(_q3).multiply(_q2).multiply(V.restW[i]); }
  carry(i) { const p = PARENT[i], V = this.V; this.W[i].copy(this.W[p]).multiply(V.restWInv[p]).multiply(V.restW[i]); }
  apply() { for (let i = 0; i < BONES.length; i++) { const p = PARENT[i]; if (p < 0) this.b[i].quaternion.copy(this.W[i]); else this.b[i].quaternion.copy(_q.copy(this.W[p]).invert()).multiply(this.W[i]); } }

  spawn(type, x, z, yaw, mult, rng) {
    const T = TYPES[type]; this.type = type; this.T = T;
    this.glass = null; this.rush = false; this.late = false; // a zombie taken from the pool forgets the departure (else it walks to the platform doors and pounds on them through the next wave)
    this.state = 'alive'; this.hp = this.maxHp = T.hp * mult.hp; this.speed = rng.f(T.speed[0], T.speed[1]) * mult.speed; this.dmg = T.dmg * mult.dmg;
    this.scale = rng.f(T.scale[0], T.scale[1]); this.radius = 0.3 * this.scale; // (the body's radius for moving about stays the game's)
    const look = this.V.face ? this.look || { set: 'A', skin: [1, 1, 1], cloth: 1, build: 'average', height: 1 } : null;
    if (look) this.scale *= look.height;
    this.pos.set(x, 0, z); this.vel.set(0, 0, 0); this.yaw = yaw; this.seen = false; this.phase = rng.f(6.28); this.speedNow = 0;
    if (this.burnOn) { this.burnOn = false; } this.burn = 0; // (the torch's dimming starts again from this spawn's own colours)
    this.hunt = false; this.rise = 0; this.menace = 0; this.slotT = 0; this.menaceT = 1 + Math.random() * 2; // (the Aqua Line's crowd rules: Horde.think; not the seeded dice, so the old game's sequence is unchanged)
    this.detour = null; this.attackT = -1; this.attackCd = rng.f(0.2, 0.8); this.didHit = false; this.stagger = 0; this.groanT = rng.f(1, 6); this.age = 0; this.path = null; this.stuckT = 0;
    this.hit = { p: 0, y: 0, r: 0, vp: 0, vy: 0, vr: 0, hp: 0, hvp: 0 };
    this.style = { arms: type === 'runner' ? 'run' : type === 'brute' ? 'wide' : rng.pick(['reach', 'reach', 'one', 'hang']), lean: T.lean * rng.f(0.8, 1.2), hunch: rng.f(0.05, 0.22), limp: rng.chance(0.4) ? rng.f(0.45, 0.8) : 1, limpSide: rng.sign(), headRoll: rng.f(-0.35, 0.35), headYaw: rng.f(-0.25, 0.25), tilt: rng.f(-0.08, 0.08), ph: rng.f(10), armDrop: rng.f(0, 0.4) };
    if (look) this.dress(look); // tint on the skin only: the clothes' colours come from the texture set
    else { const tint = rng.f(0.75, 1.05); for (const m of this.mats) { m.color.setRGB(tint * rng.f(0.92, 1.05), tint, tint * rng.f(0.9, 1.02)); m.opacity = 1; m.transparent = false; } }
    for (const b of this.b) b.scale.set(1, 1, 1);
    if (look) { const B = this.V.man.builds[look.build] || {}; for (const n in B) { const i = BONES.indexOf(n); if (i >= 0) this.b[i].scale.fromArray(B[n]); } } // thin, average, heavy
    if (look && type === 'brute') { this.b[CHEST].scale.set(1.15, 1, 1.12); for (const i of [UA_L, UA_R]) this.b[i].scale.set(1.2, 1, 1.2); this.style.hunch = Math.max(this.style.hunch, 0.3); } // a barrel chest, thick arms, hunched
    if (type === 'crawler') { for (const i of [SN_L, SN_R]) this.b[i].scale.set(0.55, 0.16, 0.55); this.style.arms = 'crawl'; }
    if (type === 'bloater') {
      if (look) { this.b[SPINE].scale.set(1.62, 1.1, 1.95); this.b[CHEST].scale.set(0.8, 1 / 1.1, 0.74); this.mSkin.color.multiply(_tint.setRGB(0.8, 0.87, 0.72)); } // belly and chest swollen; sick grey-green, not lime
      else { this.b[SPINE].scale.set(1.5, 1.08, 1.75); this.b[CHEST].scale.set(1 / 1.5, 1 / 1.08, 1 / 1.75); for (const m of this.mats) m.color.multiply(_tint.setRGB(0.72, 0.95, 0.55)); }
      this.style.arms = 'wide'; this.style.hunch = -0.12;
    }
    if (look) { // the head and the arms do not inherit the torso's widening (the arms keep their own build scale)
      _v.copy(this.b[SPINE].scale).multiply(this.b[CHEST].scale); _v.set(1 / _v.x, 1 / _v.y, 1 / _v.z);
      for (const i of [NECK, SH_L, SH_R]) this.b[i].scale.copy(_v);
      if (type === 'brute') { this.b[NECK].scale.multiply(_v.set(1.3, 1, 1.3)); this.b[HEAD].scale.set(1.04 / 1.3, 1, 1.04 / 1.3); for (const i of [SH_L, SH_R]) this.b[i].scale.multiplyScalar(1.06); } // a bull neck
      if (type === 'bloater') { this.b[NECK].scale.multiply(_v.set(1.24, 1, 1.24)); this.b[HEAD].scale.set(1.1 / 1.24, 1, 1.07 / 1.24); for (const i of [SH_L, SH_R]) this.b[i].scale.multiplyScalar(1.07); } // a thick neck, puffed face and arms
      this.lod = -1; this.lkY = this.lkP = 0; this.faceK = 0; this.flinchT = 0; for (const q of this.eyeQ) q.identity();
    }
    this.route = null; this.climbK = -1; this.pd = 9;
    this.root.scale.setScalar(this.scale); this.root.position.set(x, 0, z); this.root.rotation.set(0, yaw, 0); this.root.visible = true;
    this.rag = null; this.corpseT = 0; this.burst = false;
    this.animate(0.016, 0); this.root.updateMatrixWorld(true);
  }

  animate(dt, t) {
    const st = this.style, T = this.T, V = this.V, h = this.hit;
    // spring back from hits
    h.vp += (-140 * h.p - 13 * h.vp) * dt; h.p += h.vp * dt; h.vy += (-140 * h.y - 13 * h.vy) * dt; h.y += h.vy * dt; h.vr += (-140 * h.r - 13 * h.vr) * dt; h.r += h.vr * dt; h.hvp += (-180 * h.hp - 12 * h.hvp) * dt; h.hp += h.hvp * dt;
    const mv = clamp(this.speedNow / (this.speed * 0.55 + 0.01), 0, 1);
    const p = this.phase, s = Math.sin(p), c = Math.cos(p);
    if (this.type === 'crawler' && this.climbK < 0) { this.animCrawl(dt, t, mv, s, c); return; }
    if (this.climbK >= 0) { this.animClimb(dt, t, s, c); return; }
    const close = clamp((2.6 - (this.pd ?? 9)) / 1.5, 0, 1); // face to face it straightens up and looks at you, rather than burying its head in your chest
    let lean = st.lean * (0.45 + 0.55 * mv) * (1 - 0.75 * close), atkPitch = 0, armW = 0, raise = 0;
    if (this.attackT >= 0) { const u = this.attackT / T.atk; if (u < 0.35) { raise = u / 0.35; atkPitch = -0.18 * raise; armW = raise; } else if (u < 0.6) { const k = (u - 0.35) / 0.25; raise = 1 - k; atkPitch = -0.18 + 0.7 * k; armW = 1; } else { const k = (u - 0.6) / 0.4; atkPitch = 0.52 * (1 - k); armW = 1 - k; raise = 0; } }
    // the lunge: hands raised as it winds up, both arms reaching in at the player's shoulders and head as the bite lands
    // (47% of T.atk), the head thrust forward into the bite, then the recoil (timings, reach and the hit unchanged)
    const atkU = this.attackT >= 0 ? this.attackT / T.atk : -1, thrust = atkU < 0 ? 0 : smoothstep(0.28, 0.47, atkU) * (1 - smoothstep(0.6, 0.85, atkU));
    this.atkW = armW;
    const hipPitch = lean * 0.45 + h.p * 0.3 + atkPitch * 0.3;
    this.relE(HIPS, hipPitch, 0.16 * s * mv + h.y * 0.4, 0.07 * s * mv + st.tilt + h.r * 0.4);
    const hb = this.b[HIPS]; hb.position.set(V.restLocalPos.x + 0.035 * s * mv, V.restLocalPos.y - 0.035 - 0.03 * lean + 0.028 * Math.cos(2 * p) * mv, V.restLocalPos.z);
    this.relE(SPINE, lean * 0.4 + st.hunch + h.p * 0.6 + atkPitch * 0.4, -0.13 * s * mv + h.y * 0.6, -0.06 * s * mv + h.r * 0.6);
    this.relE(CHEST, lean * 0.3 + st.hunch * 0.8 + h.p + atkPitch * 0.5, -0.14 * s * mv + h.y, st.tilt * -1.5 + h.r);
    const wob = Math.sin(t * 1.3 + st.ph) * 0.07;
    let lkY = 0, lkP = 0; if (V.face) { this.track(dt); lkY = this.lkY; lkP = this.lkP; } // the head finding the player (commuter_01 only; the old models as they were)
    this.relE(NECK, -lean * 0.5 - st.hunch * 0.6 + h.hp * 0.5 - 0.35 * lkP + 0.34 * thrust, st.headYaw * 0.5 + wob + 0.35 * lkY, st.headRoll * 0.5);
    this.relE(HEAD, -lean * 0.55 - st.hunch * 0.5 - 0.22 * close + h.hp - atkPitch * 0.4 + Math.sin(t * 2.1 + st.ph) * 0.05 - 0.65 * lkP - 0.4 * thrust, st.headYaw * 0.5 + h.y * 0.5 + 0.65 * lkY, st.headRoll * 0.5 + Math.sin(t * 0.9 + st.ph) * 0.06);
    this.relE(SH_L, 0.06 * armW, -0.26 * armW, 0.12 * armW); this.relE(SH_R, 0.06 * armW, 0.26 * armW, -0.12 * armW); // shoulders rolled forward and up into the grab
    // legs
    const A = T.stride * mv, K = (this.type === 'runner' ? 1.25 : 0.75) * mv;
    for (const side of [1, -1]) {
      const L = side > 0, lim = st.limpSide === side ? st.limp : 1, ss = side * s, cc = side * c;
      const th = L ? TH_L : TH_R, sn = L ? SN_L : SN_R, ft = L ? FT_L : FT_R, to = L ? TO_L : TO_R;
      const swing = -A * ss * lim - hipPitch * 0.9;
      const knee = 0.12 + K * Math.pow(Math.max(0, cc), 1.4) * lim + lean * 0.25;
      this.relE(th, swing - knee * 0.35, 0, side * 0.04); this.relE(sn, knee, 0, 0); this.relE(ft, -knee * 0.55 - swing * 0.35 + 0.05, 0, 0); this.carry(to);
    }
    // arms
    for (const side of [1, -1]) {
      const L = side > 0, ua = L ? UA_L : UA_R, fa = L ? FA_L : FA_R, ha = L ? HA_L : HA_R;
      let mode = st.arms; if (mode === 'one') mode = (side === st.limpSide) ? 'hang' : 'reach';
      const n1 = Math.sin(t * 1.7 + st.ph + side) * 0.08, n2 = Math.sin(t * 2.3 + st.ph * 2 + side) * 0.1;
      if (mode === 'reach') { _v2.set(side * 0.24, -0.22 - (L ? 0 : st.armDrop) + n1, 1); _x.set(side * 0.06, 0.02 - (L ? 0 : st.armDrop * 0.6) + n2, 1); }
      else if (mode === 'hang') { _v2.set(side * 0.2, -1, 0.12 - 0.3 * side * s * mv + n1); _x.set(side * 0.1, -1, 0.35 + n2); }
      else if (mode === 'run') { _v2.set(side * 0.4, -0.75, -0.2 - 0.55 * side * s + n1); _x.set(side * 0.15, -0.25, 0.9 + n2); }
      else { _v2.set(side * 0.62, -0.72, 0.3 + n1); _x.set(side * 0.3, -0.5, 0.8 + n2); }
      const hi = side === st.limpSide ? 0 : 1; // one arm leads, lower and further; the other comes in higher
      const aw = Math.max(atkU >= 0 && atkU < 0.35 ? smoothstep(0, 0.22, atkU) : armW, atkU < 0 ? 0.45 * (this.menace || 0) : 0); // the hands come up quickly as it winds up (and half up, reaching, while it waits its turn)
      if (aw > 0) { // elbows out and hands up at the head as it winds up; then elbows in, hands closing on the shoulders and neck
        // wind (hands reaching out at head height) -> grab (reaching at the shoulders and neck, by the bite) -> close (elbows fold, the hands
        // pull in as the body leans into the bite, so they stay off the camera) -> back to walking (the recoil, armW)
        const g = smoothstep(0.35, 0.47, atkU), cl = smoothstep(0.47, 0.62, atkU), big = Math.max(0, this.scale - 1.05) * 1.1; // a big one aims lower
        _y.set(side * lerp(lerp(0.42, 0.28, g), 0.45, cl), lerp(lerp(-0.12 + 0.15 * hi - big, 0.06 + 0.1 * hi - 1.3 * big, g), -0.3, cl), lerp(lerp(1, 1 + 0.25 * (1 - hi), g), 0.8, cl)); _v2.lerp(_y, aw);
        _z.set(-side * lerp(lerp(0.26, 0.3, g), 0.75, cl), lerp(lerp(0.4 + 0.18 * hi - big, 0.34 + 0.2 * hi - 1.8 * big, g), 0.5 - big, cl), lerp(lerp(1, 1, g), 0.42, cl)); _x.lerp(_z, aw);
      }
      this.dir(ua, _v2); this.dir(fa, _x);
      if (aw > 0) this.dir(ha, _z.copy(_x).normalize().add(_y.set(0, 0.55 * aw, 0))); else this.carry(ha); // wrists cocked up: a claw
    }
    this.apply(); this.face(dt, t);
  }

  // dragging itself along on its arms, face down, the stumps of its legs trailing
  animCrawl(dt, t, mv, s, c) {
    const st = this.style, V = this.V, h = this.hit, T = this.T, rr = this.rise || 0; // rr: the last of a wave rears up on its arms, head high, so it does not read as one more body
    let lift = 0; if (this.attackT >= 0) { const u = this.attackT / T.atk; lift = u < 0.4 ? u / 0.4 : Math.max(0, 1 - (u - 0.4) / 0.6); }
    this.relE(HIPS, 1.3 - 0.25 * lift - 0.5 * rr + h.p * 0.2, 0.14 * s * mv + h.y * 0.4, 0.12 * s * mv + h.r * 0.3);
    this.b[HIPS].position.set(V.restLocalPos.x, 0.2 + 0.03 * Math.abs(c) * mv + 0.1 * lift + 0.16 * rr, V.restLocalPos.z);
    this.relE(SPINE, -0.2 - 0.2 * lift - 0.22 * rr + h.p * 0.4, -0.1 * s * mv, 0); this.relE(CHEST, -0.28 - 0.25 * lift - 0.25 * rr + h.p * 0.6, -0.14 * s * mv, st.tilt);
    this.relE(NECK, -0.45 + 0.1 * rr, st.headYaw * 0.5 + Math.sin(t * 1.3 + st.ph) * 0.1, st.headRoll * 0.4); this.relE(HEAD, -0.42 + 0.12 * rr + h.hp + Math.sin(t * 2.1 + st.ph) * 0.06, st.headYaw * 0.4, st.headRoll * 0.5);
    this.carry(SH_L); this.carry(SH_R);
    for (const side of [1, -1]) {
      const L = side > 0, th = L ? TH_L : TH_R, sn = L ? SN_L : SN_R, ft = L ? FT_L : FT_R, to = L ? TO_L : TO_R, ua = L ? UA_L : UA_R, fa = L ? FA_L : FA_R, ha = L ? HA_L : HA_R;
      this.relE(th, 0.12 + 0.1 * side * s * mv, 0, side * 0.1); this.relE(sn, 0.15, 0, 0); this.relE(ft, 0.5, 0, 0); this.carry(to);
      const r = 0.5 + 0.5 * side * s * (0.3 + 0.7 * mv); // this arm reaches forward, plants, and hauls back
      _v2.set(side * 0.3, -0.5 + 0.35 * r + 0.7 * lift - 0.35 * rr, 0.35 + 0.75 * r - 0.25 * rr); _x.set(side * 0.05, -0.75 + 0.5 * lift - 0.45 * rr, 0.7 + 0.3 * r - 0.3 * rr); // (rearing: arms straighter, under the shoulders)
      this.dir(ua, _v2); this.dir(fa, _x); this.carry(ha);
    }
    this.apply(); this.face(dt, t);
  }
  // hauling itself up over the platform edge
  animClimb(dt, t, s, c) {
    const V = this.V, k = this.climbK, up = smoothstep(0, 0.6, k), over = smoothstep(0.5, 1, k);
    this.relE(HIPS, 0.25 + 0.75 * up - 0.7 * over, 0, 0.1 * Math.sin(t * 9)); this.b[HIPS].position.set(V.restLocalPos.x, V.restLocalPos.y * (this.type === 'crawler' ? 0.3 : 1 - 0.35 * up + 0.3 * over), V.restLocalPos.z);
    this.relE(SPINE, 0.2, 0, 0); this.relE(CHEST, 0.2, 0, 0); this.relE(NECK, -0.4, 0, 0); this.relE(HEAD, -0.5 + 0.3 * over, Math.sin(t * 3) * 0.2, 0); this.carry(SH_L); this.carry(SH_R);
    for (const side of [1, -1]) {
      const L = side > 0, th = L ? TH_L : TH_R, sn = L ? SN_L : SN_R, ft = L ? FT_L : FT_R, to = L ? TO_L : TO_R, ua = L ? UA_L : UA_R, fa = L ? FA_L : FA_R, ha = L ? HA_L : HA_R;
      const kick = Math.sin(t * 7 + side) * 0.5 * (1 - over);
      this.relE(th, -0.7 * up * (1 - over) * (0.5 + 0.5 * side * Math.sin(t * 6)) - 0.2, 0, side * 0.06); this.relE(sn, 0.5 + kick, 0, 0); this.relE(ft, 0.2, 0, 0); this.carry(to);
      _v2.set(side * 0.3, 1 - 1.5 * over, 0.7); _x.set(side * 0.12, 0.2 - 0.9 * over, 1); this.dir(ua, _v2); this.dir(fa, _x); this.carry(ha);
    }
    this.apply(); this.face(dt, t);
  }

  updateSpheres(stamp) {
    if (this.sphStamp === stamp) return; this.sphStamp = stamp;
    for (let i = 0; i < SPHERES.length; i++) { const [b, off] = SPHERES[i]; this.sph[i].set(0, off, 0).applyMatrix4(this.b[b].matrixWorld); }
  }
  rayHit(ro, rd, tMax, stamp) {
    // quick reject against the whole body
    _v.set(this.pos.x, this.pos.y + 0.95 * this.scale, this.pos.z); if (this.rag) _v.copy(this.rag.p[RP.chest]);
    _v2.subVectors(_v, ro); const along = _v2.dot(rd); if (along < -1.5 || along > tMax + 1.5) return null;
    if (_v2.lengthSq() - along * along > 1.9 * 1.9) return null;
    this.updateSpheres(stamp); let best = null, bt = tMax;
    for (let i = 0; i < SPHERES.length; i++) {
      const r = SPHERES[i][2] * this.scale; _v2.subVectors(this.sph[i], ro); const b = _v2.dot(rd); const d2 = _v2.lengthSq() - b * b; if (d2 > r * r || b < 0) continue;
      const tt = b - Math.sqrt(r * r - d2); if (tt < bt && tt > -r) { bt = Math.max(0, tt); best = i; }
    }
    return best === null ? null : { t: bt, zone: SPHERES[best][3], i: best };
  }

  // ---- rag-doll ----
  startRagdoll(impulse, hitPoint, game) {
    const V = this.V, sc = this.scale; this.root.updateMatrixWorld(true);
    const p = [], o = []; const vx = this.vel.x, vz = this.vel.z;
    for (let i = 0; i < RP_SRC.length; i++) {
      const [b, off] = RP_SRC[i]; const w = new THREE.Vector3(0, off, 0).applyMatrix4(this.b[b].matrixWorld); p.push(w);
      let k = 0.35; if (hitPoint) { const d = w.distanceTo(hitPoint); k = 0.25 + 0.9 * Math.exp(-d * d * 3); }
      o.push(new THREE.Vector3(w.x - (vx + impulse.x * k) * 0.016, w.y - (impulse.y * k + 0.3) * 0.016, w.z - (vz + impulse.z * k) * 0.016));
    }
    const len = STICKS.map(([a, b]) => V.rp[a].distanceTo(V.rp[b]) * sc);
    this.rag = { p, o, len, t: 0, still: 0, bounds: game.ragBounds(this.pos.x, this.pos.z), thud: false };
    this.state = 'ragdoll'; this.root.position.set(0, 0, 0); this.root.rotation.set(0, 0, 0);
    this.ragToBones();
  }
  ragStep(dt, game) {
    const R = this.rag, p = R.p, o = R.o, sc = this.scale, B = R.bounds; R.t += dt; let energy = 0;
    const sub = 2, h = dt / sub;
    for (let s = 0; s < sub; s++) {
      for (let i = 0; i < p.length; i++) {
        const a = p[i], b = o[i]; let vx = (a.x - b.x) * 0.992, vy = (a.y - b.y) * 0.992 - 13 * h * h, vz = (a.z - b.z) * 0.992;
        b.copy(a); a.x += vx; a.y += vy; a.z += vz; energy += vx * vx + vy * vy + vz * vz;
      }
      for (let it = 0; it < 5; it++) {
        for (let k = 0; k < STICKS.length; k++) { const [ia, ib, st] = STICKS[k]; const a = p[ia], b = p[ib]; _v.subVectors(b, a); const d = _v.length() || 1e-4; const diff = (d - R.len[k]) / d * 0.5 * st; a.addScaledVector(_v, diff); b.addScaledVector(_v, -diff); }
        for (const [ia, ib, m] of MINS) { const a = p[ia], b = p[ib]; _v.subVectors(b, a); const d = _v.length() || 1e-4, mm = m * sc; if (d < mm) { const diff = (d - mm) / d * 0.5; a.addScaledVector(_v, diff); b.addScaledVector(_v, -diff); } }
        for (let i = 0; i < p.length; i++) {
          const a = p[i], r = RP_RAD[i] * sc; const gy = B.ground(a.x, a.z) + r;
          if (a.y < gy) { if (!R.thud && (i === RP.chest || i === RP.hips || i === RP.head) && R.t > 0.15) { R.thud = true; game.audio.play('body_fall', { pos: a, vol: 0.8 }); } a.y = gy; const b = o[i]; b.x += (a.x - b.x) * 0.45; b.z += (a.z - b.z) * 0.45; }
          if (a.x > B.x1 - r) a.x = B.x1 - r; if (a.x < B.x0 + r) a.x = B.x0 + r; if (a.z > B.z1 - r) a.z = B.z1 - r; if (a.z < B.z0 + r) a.z = B.z0 + r;
          if (B.push) B.push(a, r, o[i]); // (out of columns and furniture: the Aqua Line's stations give one)
        }
      }
    }
    if (energy < 0.00012 * p.length) R.still += dt; else R.still = 0;
    this.ragToBones();
    if (R.still > 0.7 || R.t > 6) { this.state = 'corpse'; this.corpseT = 0; if (!R.pooled) { R.pooled = true; game.onCorpse(this, p[RP.chest]); } }
  }
  shiftRag(dz) { if (!this.rag) return; for (const a of this.rag.p) a.z += dz; for (const a of this.rag.o) a.z += dz; this.ragToBones(); }
  ragToBones() {
    const p = this.rag.p, V = this.V, W = this.W, sc = this.scale;
    const Qh = basisQ(_v.subVectors(p[RP.hipL], p[RP.hipR]), _v2.subVectors(p[RP.chest], p[RP.hips]), new THREE.Quaternion()).multiply(V.hipsBasisInv);
    const Qc = basisQ(_v.subVectors(p[RP.shL], p[RP.shR]), _v2.subVectors(p[RP.neck], p[RP.chest]), new THREE.Quaternion()).multiply(V.chestBasisInv);
    W[HIPS].copy(Qh).multiply(V.restW[HIPS]); W[CHEST].copy(Qc).multiply(V.restW[CHEST]); W[SPINE].copy(_q.copy(Qh).slerp(Qc, 0.5)).multiply(V.restW[SPINE]);
    const aim = (i, carried, from, to, out) => { _v3.copy(V.restDir[i]).applyQuaternion(carried); _v.subVectors(to, from).normalize(); out.setFromUnitVectors(_v3, _v).multiply(carried); W[i].copy(out).multiply(V.restW[i]); return out; };
    const Qn = aim(NECK, Qc, p[RP.neck], p[RP.head], new THREE.Quaternion()); W[HEAD].copy(Qn).multiply(V.restW[HEAD]);
    W[SH_L].copy(Qc).multiply(V.restW[SH_L]); W[SH_R].copy(Qc).multiply(V.restW[SH_R]);
    const t1 = new THREE.Quaternion(), t2 = new THREE.Quaternion();
    aim(UA_L, Qc, p[RP.shL], p[RP.elL], t1); aim(FA_L, t1, p[RP.elL], p[RP.haL], t2); W[HA_L].copy(t2).multiply(V.restW[HA_L]);
    aim(UA_R, Qc, p[RP.shR], p[RP.elR], t1); aim(FA_R, t1, p[RP.elR], p[RP.haR], t2); W[HA_R].copy(t2).multiply(V.restW[HA_R]);
    aim(TH_L, Qh, p[RP.hipL], p[RP.knL], t1); aim(SN_L, t1, p[RP.knL], p[RP.anL], t2); W[FT_L].copy(t2).multiply(V.restW[FT_L]); W[TO_L].copy(t2).multiply(V.restW[TO_L]);
    aim(TH_R, Qh, p[RP.hipR], p[RP.knR], t1); aim(SN_R, t1, p[RP.knR], p[RP.anR], t2); W[FT_R].copy(t2).multiply(V.restW[FT_R]); W[TO_R].copy(t2).multiply(V.restW[TO_R]);
    this.apply(); this.b[HIPS].position.copy(p[RP.hips]).divideScalar(sc);
    this.pos.set(p[RP.hips].x, this.pos.y, p[RP.hips].z);
  }
}

export class Horde {
  constructor(game, variants) {
    this.game = game; this.list = []; this.rng = new RNG(99); this.stamp = 0; this.slots = new Set(); this.fewT = 0;
    this.queue = []; this.wave = 0; this.spawnT = 0; this.cap = 6; this.interval = 2; this.mult = { hp: 1, speed: 1, dmg: 1 }; this.killed = 0; this.total = 0; this.gas = []; this.spawned = 0;
    this.lrng = new RNG(((game.runSeed || 7) * 7919 + 13) >>> 0); this.bags = {}; this.cbag = []; // looks have their own dice, so dressing never moves the game's own
    this.cast = variants instanceof Cast ? variants : null; this.variants = this.cast ? null : variants;
    if (this.cast) { // a stop's cast: clones share their member's geometry, so enough for a full wave (22) are made up front and warmed before play
      this.pool = {}; this.uploads = []; this.seen = new Set();
      if (game.gfx) game.gfx.onMirror = (on) => this.mirrorLods(on);
      for (const name of this.cast.roster) this.fill(name);
    } else { this.pool = [[], [], []]; const n = [4, 4, 2]; for (let v = 0; v < 3; v++) for (let i = 0; i < n[v]; i++) this.pool[v].push(this.make(v)); }
  }
  make(v) { const z = new Zombie(this.cast ? this.cast.chars.get(v) : this.variants[v], v); z.root.visible = false; this.game.scene.add(z.root); if (this.game.aquaPatch) { this.game.aquaPatch(z.root); z.root.traverse((o) => o.layers.set(2)); } return z; }
  fill(name) { const p = (this.pool[name] ||= []); for (let i = p.length; i < (POOL_N[name] || 8); i++) p.push(this.make(name)); }
  inPlay(name) { let n = 0; for (const z of this.list) if (z.vi === name) n++; return n; }
  putAway(z) { z.root.visible = false; z.rag = z.glass = z.path = z.route = z.detour = null; (this.pool[z.vi] ||= []).push(z); } // (a pooled body lets go of the stop it lay in: its ragdoll's floor test held the whole old stop in memory)
  all() { return this.list.concat(...Object.values(this.pool)); }
  // which member plays this spawn: the stop's cast dealt in shuffled rounds (commuter_01 three shares, the others two),
  // so every wave is mixed; a brute is the rider and a bloater the elder when they are at the stop
  pickChar(type) {
    const C = this.cast, here = C.roster.filter((n) => C.chars.has(n) && C.chars.get(n).plays.includes(type));
    if (this.forceChar && C.chars.has(this.forceChar)) return this.forceChar;
    if (PREFER[type] && here.includes(PREFER[type])) return PREFER[type];
    if (!here.length) return 'commuter_01';
    for (let pass = 0; pass < 2; pass++) {
      const i = this.cbag.findIndex((n) => here.includes(n)); if (i >= 0) return this.cbag.splice(i, 1)[0];
      this.cbag = this.lrng.shuffle(C.roster.filter((n) => C.chars.has(n)).flatMap((n) => Array(SLOTS[n] || 2).fill(n)));
    }
    return here[0];
  }
  // one spawn's dressing: the member's recipes dealt in shuffled rounds, a little jitter on the skin; a brute always
  // the heavy build at the skeleton's own height (the game's brute scale makes him big); commuter_01's bloater in set C
  nextLook(type, V) {
    const man = V.man, R = this.lrng, bag = (this.bags[V.name] ||= []);
    if (!bag.length) bag.push(...R.shuffle(man.recipes.map((_, i) => i)));
    const r = man.recipes[bag.pop()], c = man.tints.zombie_cloth, j = () => R.f(0.97, 1.03);
    return { set: type === 'bloater' && V.sets.C ? 'C' : r.set, skin: r.skinTint.map((x) => x * j()), cloth: R.f(c.min[0], c.max[0]), build: type === 'brute' ? 'heavy' : r.build, height: type === 'brute' ? 1 : r.height };
  }
  // before the first wave: upload every texture set and compile every program the zombies use (all three levels of
  // detail, every set, the torch's shadow pass), so a new member, set or level appearing in play costs nothing
  warm() {
    const g = this.game, G = g.gfx; if (!this.cast || !G) return;
    const r = G.renderer, cam = G.camera, all = [].concat(...this.cast.roster.map((n) => this.pool[n] || []));
    for (const V of this.cast.chars.values()) for (const t of V.textures) r.initTexture(t);
    this.dropDecoded();
    cam.updateMatrixWorld(); cam.getWorldDirection(_fwd); _fwd.y = 0; _fwd.normalize();
    const setsOf = {}; all.forEach((z, i) => {
      const sets = Object.keys(z.V.sets), k = (setsOf[z.vi] = (setsOf[z.vi] ?? -1) + 1);
      z.dress({ set: sets[k % sets.length], skin: [1, 1, 1], cloth: 1, build: 'average', height: 1 });
      for (const L of z.lods) for (const o of L) o.visible = true; z.lod = -1;
      z.root.position.copy(cam.position).addScaledVector(_fwd, 3 + (i % 6)).setY(0); z.root.position.x += ((i % 5) - 2) * 0.6; z.root.visible = true; z.root.updateMatrixWorld(true);
    });
    const K = G.lights.key[0], ki = K.intensity; K.intensity = Math.max(ki, 1e-3); // a shadow pass, so the shadow programs compile too
    try { G.render(0); for (const z of all) z.setPlain(true); G.render(0); for (const z of all) z.setPlain(false); } finally { K.intensity = ki; } // (both shadings compiled before the first wave)
    for (const z of all) { z.root.visible = false; z.setLod(0); }
    for (const n of this.cast.roster) this.seen.add(n);
  }
  // once a picture is on the GPU its decoded copy in the page is dead weight (2048 x 2048 each): close it and leave
  // its size behind (the maps are never uploaded again)
  dropDecoded() {
    const r = this.game.gfx.renderer;
    for (const V of this.cast.chars.values()) for (const t of V.textures) { const im = t.image; if (typeof ImageBitmap !== 'undefined' && im instanceof ImageBitmap && r.properties.get(t).__webglTexture) { t.source.data = { width: im.width, height: im.height }; im.close(); } }
  }
  // on the ride: the next stop's cast. Members no longer wanted (and with no zombie left in play) are let go first,
  // then the new ones are loaded, their clones made, their maps uploaded a few a frame and their programs compiled,
  // all before the doors open. Anyone riding along keeps their member at the next stop.
  async prepareStop(stop, names) {
    const C = this.cast; if (!C) return; const token = (this.prepToken = (this.prepToken || 0) + 1);
    // the ones left pounding on the glass go once the train has pulled away from them: wait for that, so the old cast is
    // let go before the new one is loaded (never both on the GPU at once)
    for (let i = 0; i < 80 && this.list.some((z) => z.glass); i++) { await new Promise((r) => setTimeout(r, 250)); if (token !== this.prepToken) return; }
    const tr = this.game.train, inPlay = new Set(this.list.filter((z) => z.state === 'alive' && !z.glass && (!tr || !tr.carAt || tr.carAt(z.pos.x, z.pos.z) >= 0)).map((z) => z.vi)), want = names ? ['commuter_01', ...names.filter((n) => n !== 'commuter_01')] : rosterFor(stop);
    const keep = [...new Set([...want.slice(0, 1), ...[...inPlay].filter((n) => C.chars.has(n)), ...want.slice(1)])].slice(0, 4);
    for (const n of [...C.chars.keys()]) if (!keep.includes(n) && !this.list.some((z) => z.vi === n)) this.release(n); // (the ones pounding on the glass go once the train has left them: tidy())
    C.roster = keep.filter((n) => C.chars.has(n)); this.cbag = []; this.prepWant = keep;
    try { await C.load(keep); } catch (e) { this.game.errors && this.game.errors.push('cast: ' + String(e.message || e)); }
    if (token !== this.prepToken) return;
    C.roster = keep.filter((n) => C.chars.has(n)); this.cbag = [];
    const G = this.game.gfx, r = G && G.renderer, fresh = C.roster.filter((n) => !this.seen.has(n));
    for (const n of C.roster) { const p = (this.pool[n] ||= []); while (p.length + this.inPlay(n) < (POOL_N[n] || 8)) { if (token !== this.prepToken) return; p.push(this.make(n)); await new Promise((res) => requestAnimationFrame(res)); } } // (a clone a frame)
    if (!r || !fresh.length) return;
    for (const n of fresh) for (const t of C.chars.get(n).textures) { if (token !== this.prepToken) return; await uploadInStrips(r, t); for (let f = 0; f < 3; f++) await new Promise((res) => requestAnimationFrame(res)); } // (a map every third frame, the big ones in strips)
    this.dropDecoded();
    for (const n of fresh) { // their programs (every level of detail, both shadings), compiled off the frame where the driver allows
      const z = this.pool[n][0]; if (!z) continue; const sets = Object.keys(z.V.sets);
      for (const s of sets) {
        z.dress({ set: s, skin: [1, 1, 1], cloth: 1, build: 'average', height: 1 }); for (const L of z.lods) for (const o of L) o.visible = true; z.root.visible = true;
        for (const plain of [false, true]) { z.setPlain(plain); try { await (G.compileAsync ? G.compileAsync(z.root) : r.compileAsync(z.root, G.camera, this.game.scene)); } catch (e) { /* compiles on first draw instead */ } } // (as the frame draws them: gfx.compileAsync)
        z.setPlain(false); z.root.visible = false; z.lod = -1; z.setLod(0);
      }
      this.seen.add(n);
    }
  }
  // members no longer at this stop let go as soon as their last zombie is out of play
  tidy() { const C = this.cast; for (const n of [...C.chars.keys()]) if (!C.roster.includes(n) && !(this.prepWant || []).includes(n) && !this.list.some((z) => z.vi === n)) this.release(n); }
  // a member's clones taken out of the scene and everything it holds freed
  release(name) {
    const V = this.cast.chars.get(name); if (!V) return;
    for (const z of this.pool[name] || []) { this.game.scene.remove(z.root); for (const m of z.mats) m.dispose(); z.root.traverse((o) => { if (o.isSkinnedMesh && o.skeleton) o.skeleton.dispose(); }); }
    delete this.pool[name]; delete this.bags[name]; this.seen.delete(name);
    disposeChar(V); this.cast.chars.delete(name);
  }
  // each frame for the cast: level of detail by distance (a metre of hysteresis), and the eyes catching the torch
  // in the dark stops while the face is still too far to read
  looks(dt) {
    const g = this.game, cam = g.gfx && g.gfx.camera, S0 = this.cast.chars.get('commuter_01').switchM; if (!cam) return;
    const SB = this._sb || (this._sb = [S0[0], Math.min(S0[1], BODY_L2_M)]);
    cam.getWorldDirection(_fwd);
    const Lt = g.light, dark = Lt ? clamp(1 - (Lt.amb ?? 1), 0, 1) : 0, torch = Lt ? clamp((Lt.flashI || 0) / 9, 0, 1) : 0, k = 1 - Math.exp(-dt * 8);
    const near = this._near || (this._near = []); near.length = 0;
    const LK = g.gfx.lights, K0 = LK.key[0], kt = K0.userData.torch && K0.intensity > 0, TI = kt ? K0.intensity : LK.flash.intensity, TD = kt ? K0.decay : LK.flash.decay; // (the torch: the shadowed key light in a dark hall, else the plain spot)
    for (const z of this.list) {
      const p = z.rag ? z.rag.p[RP.chest] : z.pos, d = Math.hypot(p.x - EYE.x, p.z - EYE.z);
      z.setPlain(z.plainK ? d > PLAIN_M - 0.5 : d > PLAIN_M + 0.5);
      let L = z.lod; const S = z.rag ? SB : S0;
      if (FORCE_LOD >= 0) L = FORCE_LOD;
      else if (L < 0) L = d < S[0] ? 0 : d < S[1] ? 1 : 2;
      else if (L < 2 && d > S[L] + 0.5) L++; else if (L > 0 && d < S[L - 1] - 0.5) L--;
      if (L === 0 && FORCE_LOD < 0) { z._rank = d - (z.lod === 0 ? 0.6 : 0); near.push(z); } else z.setLod(L);
      let s = 0;
      if (z.state === 'alive' && dark * torch > 0.01) {
        const e = z.b[HEAD].matrixWorld.elements; _v.set(e[12] - EYE.x, e[13] - EYE.y, e[14] - EYE.z); const dd = _v.length() + 1e-4;
        const cone = smoothstep(0.9, 0.975, _v.dot(_fwd) / dd), facing = smoothstep(0.35, 0.8, -(_v.x * Math.sin(z.yaw) + _v.z * Math.cos(z.yaw)) / (Math.hypot(_v.x, _v.z) + 1e-4));
        s = dark * torch * cone * facing * smoothstep(3.5, 7, dd) * (1 - smoothstep(24, 32, dd));
      }
      z.shine += (s - z.shine) * k; z.mEyes.emissiveIntensity = z.shine * SHINE;
      // close in the torch (a dark hall): the torch's light grows as 1/d^1.5, seven times from 4 m to 1.1 m, and a pale face
      // went flat white with black eyes; the skin and clothes take most of that growth back off, so the nearest face is
      // the brightest in view and still has its shape and colour (the eyes' shine and the wet highlights are left alone)
      let burn = 0;
      if (z.state === 'alive' && dark * torch > 0.01) {
        const e = z.b[HEAD].matrixWorld.elements; _v.set(e[12] - EYE.x, e[13] - EYE.y, e[14] - EYE.z); const dd = _v.length() + 1e-4;
        const E = TI * smoothstep(0.86, 0.95, _v.dot(_fwd) / dd) / Math.pow(Math.max(dd, 0.3), TD); // the torch's light on this face
        burn = smoothstep(0.1, 0.4, dark) * Math.max(0, 1 - TORCH_E / Math.max(E, 1e-3)); // (kept to about what a face takes at 2.5 m)
      }
      z.burn += (burn - (z.burn || 0)) * k;
      if (z.burn > 0.002 || z.burnOn) {
        if (!z.burnOn) { z.burnOn = true; z.skin0 = (z.skin0 || new THREE.Color()).copy(z.mSkin.color); z.cloth0 = (z.cloth0 || new THREE.Color()).copy(z.mCloth.color); }
        const f = 1 - z.burn; z.mSkin.color.copy(z.skin0).multiplyScalar(f); z.mCloth.color.copy(z.cloth0).multiplyScalar(f);
        if (z.burn <= 0.002) { z.burnOn = false; z.mSkin.color.copy(z.skin0); z.mCloth.color.copy(z.cloth0); }
      }
    }
    // a crowd closes in: only the nearest few inside 6 m get the full model, the rest the 8,000-triangle one
    near.sort((a, b) => a._rank - b._rank); for (let i = 0; i < near.length; i++) near[i].setLod(i < LOD0_MAX ? 0 : 1);
  }
  // the floor mirror is small and blurred: no full models in it (gfx calls this round the mirror pass)
  mirrorLods(on) { for (const z of this.list) { if (!z.lods) continue; if (on) { z._lm = z.lod; if (z.lod === 0) z.setLod(1); } else if (z._lm === 0) z.setLod(0); } }
  get alive() { let n = 0; for (const z of this.list) if (z.state === 'alive') n++; return n; }
  get remaining() { return this.queue.length + this.alive; }
  get cleared() { return this.active && this.queue.length === 0 && this.alive === 0; }
  clear() { for (const z of this.list) this.putAway(z); this.list.length = 0; this.queue.length = 0; this.active = false; }
  startWave(n) {
    this.wave = n; this.active = true; const rng = this.rng = new RNG(n * 733 + this.game.runSeed);
    const total = 6 + 3 * n; this.spawned = 0; this.gas = []; const runners = n < 2 ? 0 : Math.floor(total * Math.min(0.55, 0.14 * (n - 1))); const brutes = n < 4 ? 0 : Math.floor((n - 1) / 3) + (n >= 8 ? 1 : 0);
    const crawlers = n < 2 ? 1 : Math.max(1, Math.floor(total * 0.16)), bloaters = n < 3 ? 0 : Math.min(3, Math.floor(n / 3));
    const q = []; for (let i = 0; i < total; i++) q.push(i < brutes ? 'brute' : i < brutes + runners ? 'runner' : i < brutes + runners + crawlers ? 'crawler' : i < brutes + runners + crawlers + bloaters ? 'bloater' : 'walker'); rng.shuffle(q);
    if (n >= 4) { const i = q.indexOf('brute'); if (i >= 0 && i < 3) { q.splice(i, 1); q.splice(Math.min(q.length, 4 + rng.int(0, 3)), 0, 'brute'); } }
    this.queue = q; this.total = total; this.killed = 0; this.cap = Math.min(5 + 2 * n, 22); this.interval = Math.max(0.55, 2.3 - 0.2 * n); this.spawnT = 1.5;
    this.mult = { hp: 1 + 0.09 * (n - 1), speed: Math.min(1.35, 1 + 0.035 * (n - 1)), dmg: 1 + 0.06 * (n - 1) };
    if (n === 1) { this.mult.speed = 0.9; this.mult.dmg = 0.6; this.cap = 5; this.interval = 2.4; } // the first wave is a warm-up
  }
  // Zombies arrive three ways: down the stairs of an exit passage, out of a tunnel and up from the track,
  // or (where there is a far platform) across both tracks from the other side.
  spawnOne(type, at, how) {
    const g = this.game, S = g.station, rng = this.rng; const T = TYPES[type]; const vi = rng.pick(T.variants), pp = g.player.pos;
    const trackFree = g.trainState === 'away' && g.phase === 'wave';
    if (!at && !how) { const r = rng.r(); this.spawned = (this.spawned || 0) + 1; how = !trackFree || this.spawned <= 2 ? 'stairs' : type === 'crawler' ? (r < 0.75 ? 'tunnel' : 'stairs') : S.two && r < 0.24 ? 'far' : r < 0.52 ? 'tunnel' : 'stairs'; if (type === 'brute' && how !== 'stairs' && r < 0.6) how = 'stairs'; }
    let sp = at, route = null;
    if (!at && S.spawnRoute) { const r = S.spawnRoute(type, trackFree, pp, rng, this.spawned); sp = r.sp; route = r.route; how = r.how; }
    else if (!sp && how === 'stairs') { // prefer exits away from the player
      const c = S.spawns.map((s) => ({ s, d: Math.hypot(s.x - pp.x, s.z - pp.z) })).filter((o) => o.d > 9); const list = c.length ? c : S.spawns.map((s) => ({ s, d: 1 }));
      sp = list[Math.floor(rng.r() * list.length)].s;
    } else if (!sp) {
      const end = pp.z > 0 ? -1 : 1, e = rng.chance(0.7) ? end : -end; // mostly from the tunnel further from the player
      const zc = clamp(pp.z + rng.f(-11, 11) + e * 4, -HL + 5, HL - 5), climb = [{ x: -0.62, y: PIT_Y, z: zc }, { x: 0.8, y: 0, z: zc, climb: type === 'brute' ? 1.3 : 1.7 }];
      if (how === 'far') {
        const cols = S.midCols || [], zx = cols.length ? cols.reduce((b, c) => (Math.abs(c + S.midStep / 2 - zc) < Math.abs(b - zc) ? c + S.midStep / 2 : b), 1e9) : zc; climb[0].z = climb[1].z = zx;
        if (rng.chance(0.5)) { sp = { x: -9.4, z: e * (HL - 1.5), y: 0 }; route = [{ x: -8.4, y: 0, z: zx + e * 3 }, { x: -7.9, y: 0, z: zx }, { x: -6.6, y: PIT_Y, z: zx, drop: true }, { x: -4.3, y: PIT_Y, z: zx }, { x: -2.9, y: PIT_Y, z: zx, hop: 0.5 }, ...climb]; }
        else { sp = { x: TX2 + rng.f(-0.5, 0.5), z: e * (HL + 9), y: PIT_Y }; route = [{ x: TX2, y: PIT_Y, z: zx + e * 2 }, { x: -4.3, y: PIT_Y, z: zx }, { x: -2.9, y: PIT_Y, z: zx, hop: 0.5 }, ...climb]; }
      } else { sp = { x: TX + rng.f(-0.7, 0.7), z: e * (HL + 7 + rng.f(0, 5)), y: PIT_Y }; route = [{ x: TX + rng.f(-0.6, 0.6), y: PIT_Y, z: zc + e * 1.5 }, ...climb]; }
    }
    const who = this.cast ? this.pickChar(type) : vi, z = (this.pool[who] && this.pool[who].pop()) || (this.madeInPlay = (this.madeInPlay || 0) + 1, this.make(who));
    if (this.cast) z.look = this.nextLook(type, z.V);
    z.spawn(type, sp.x + rng.f(-0.3, 0.3), sp.z + rng.f(-0.3, 0.3), rng.f(6.28), this.mult, rng);
    z.route = route; z.pos.y = route ? sp.y : g.heightAt(z.pos.x, z.pos.z); z.root.position.y = z.pos.y; z.how = how || 'placed';
    if (route && route.length) { z.routeFrom = { x: z.pos.x, y: z.pos.y, z: z.pos.z }; z.routeD0 = Math.hypot(route[0].x - z.pos.x, route[0].z - z.pos.z); }
    z.lastP = z.lastP || new THREE.Vector3(); z.lastP.copy(z.pos); z.lastOk = true;
    if (this.cast) (this.seenEver ||= new Set()).add(z.V.name); // (who has appeared in this session, for the tests)
    this.list.push(z); return z;
  }
  // walking a fixed path that is not ordinary floor: along the track bed, down off the far platform, up over the edge
  followRoute(z, dt, t) {
    const g = this.game, pl = g.player, wp = z.route[0]; z.age += dt; z.pd = Math.hypot(pl.pos.x - z.pos.x, pl.pos.z - z.pos.z);
    let speed = z.speed * (z.type === 'runner' ? 0.85 : 1 + Math.min(1, Math.max(0, z.pd - 15) / 10) * 0.9); if (z.stagger > 0) { z.stagger -= dt; speed *= 0.12; }
    let moved = 0;
    if (wp.climb) {
      if (z.climbK < 0) { z.climbK = 0; z.cx = z.pos.x; z.cy = z.pos.y; g.audio.play('climb', { pos: z.pos, vol: 0.7 }); }
      z.climbK = Math.min(1, z.climbK + dt / wp.climb * (z.stagger > 0 ? 0.3 : 1)); const k = z.climbK;
      z.pos.x = lerp(z.cx, wp.x, smoothstep(0.4, 1, k)); z.pos.y = lerp(z.cy, wp.y, smoothstep(0, 0.72, k)); z.yaw += clamp(angleDelta(z.yaw, wp.face ?? Math.PI / 2), -6 * dt, 6 * dt);
      if (k >= 1) { z.climbK = -1; this.nextWaypoint(z); }
    } else {
      let dx = wp.x - z.pos.x, dz = wp.z - z.pos.z; const d = Math.hypot(dx, dz) || 1e-4; dx /= d; dz /= d;
      // keep a little apart from the others on the same path
      let sx = 0, sz = 0; for (const o of this.list) { if (o === z || o.state !== 'alive' || !o.route) continue; const ox = z.pos.x - o.pos.x, oz = z.pos.z - o.pos.z, od = Math.hypot(ox, oz); if (od < 0.8 && od > 1e-4) { sx += ox / od * (0.8 - od); sz += oz / od * (0.8 - od); } }
      const step = Math.min(d, speed * dt); z.pos.x += dx * step + sx * dt * 1.5; z.pos.z += dz * step + sz * dt * 1.5; moved = step;
      const ty = wp.hop ? wp.y + wp.hop * Math.sin(clamp(d / 1.4, 0, 1) * Math.PI) : wp.y;
      if (wp.slope && z.routeFrom) { // down a stair or escalator: height follows the distance covered along the flight
        const left = Math.hypot(wp.x - z.pos.x, wp.z - z.pos.z), k = clamp(1 - left / Math.max(0.01, z.routeD0), 0, 1);
        z.pos.y = lerp(z.routeFrom.y, wp.y, k);
      } else z.pos.y = wp.drop ? Math.max(wp.y, z.pos.y - 5 * dt * clamp(1.6 - d, 0, 1)) : damp(z.pos.y, ty, 9, dt);
      if (wp.touch && !wp.touched && d < 1.0) { wp.touched = true; wp.touch(z); }
      z.yaw += clamp(angleDelta(z.yaw, Math.atan2(dx, dz)), -4 * dt, 4 * dt);
      if (d < 0.22) this.nextWaypoint(z);
    }
    z.speedNow = moved / Math.max(dt, 1e-4); z.phase += moved / (z.T.stride * 1.9 * z.scale + 0.25) * Math.PI;
    z.root.position.set(z.pos.x, z.pos.y, z.pos.z); z.root.rotation.y = z.yaw; z.animate(dt, t); z.root.updateMatrixWorld(true);
    if (!z.route.length) { z.route = null; z.pos.y = 0; }
    this.voice(z, dt, moved, z.pd);
  }
  // a waypoint is reached: the next leg starts from here (stair and escalator heights are measured along each leg)
  nextWaypoint(z) { const wp = z.route.shift(); z.routeFrom = { x: z.pos.x, y: wp ? wp.y : z.pos.y, z: z.pos.z }; if (z.route.length) z.routeD0 = Math.hypot(z.route[0].x - z.pos.x, z.route[0].z - z.pos.z); }
  voice(z, dt, moved, pd) {
    const g = this.game;
    z.groanT -= dt; if (z.groanT <= 0 && z.hunt) { z.groanT = 2 + Math.random() * 1.5; g.audio.play(z.type === 'brute' ? 'groan_low' : z.type === 'crawler' ? 'crawler' : z.type === 'bloater' ? 'bloat_gurgle' : 'groan', { pos: z.pos, vol: 0.75, ref: 7, roll: 0.55, rate: (z.type === 'brute' ? 0.75 : 0.85) + Math.random() * 0.3 }); } // the last one: heard from anywhere in the station, from where it is
    else if (z.groanT <= 0) { z.groanT = 3.5 + Math.random() * 6; if (pd < 34) g.audio.play(z.type === 'brute' ? 'groan_low' : z.type === 'runner' ? 'screech' : z.type === 'crawler' ? 'crawler' : z.type === 'bloater' ? 'bloat_gurgle' : 'groan', { pos: z.pos, vol: 0.55, rate: (z.type === 'brute' ? 0.75 : 0.85) + Math.random() * 0.4 }); }
    if (z.speedNow > 0.4 && z.type !== 'crawler') { z.stepT = (z.stepT || 0) + moved; if (z.stepT > 1.1 * z.scale) { z.stepT = 0; if (pd < 14) g.audio.play('zstep', { pos: z.pos, vol: z.type === 'brute' ? 0.5 : 0.22, rate: z.type === 'brute' ? 0.6 : 0.9 + Math.random() * 0.3 }); } }
  }
  // where should this zombie walk to right now?
  navTarget(z, out) {
    const g = this.game, S = g.station, pp = g.player.pos, tr = g.train;
    if (!S || g.phase === 'ride') return out.copy(pp); // aboard a moving train: straight for the player down the car
    const zr = S.regionAt(z.pos.x, z.pos.z), pr = S.regionAt(pp.x, pp.z);
    const pCar = g.trainDocked ? tr.carAt(pp.x, pp.z) : -1, zCar = g.trainDocked ? tr.carAt(z.pos.x, z.pos.z) : -1;
    if (zr.d > 0 && !(pr.c === zr.c && pr.d >= zr.d)) { const c = S.corridors[zr.c]; const w = zr.d === 2 ? c.corner : c.out; return out.set(w.x, 0, w.z); }
    if (zr.d > 0 && pr.c === zr.c && pr.d > zr.d) { const c = S.corridors[zr.c]; if (Math.hypot(z.pos.x - c.corner.x, z.pos.z - c.corner.z) > 0.8) return out.set(c.corner.x, 0, c.corner.z); }
    if (zr.d === 0 && pr.d > 0 && zCar < 0) { const c = S.corridors[pr.c]; const w = c.inside; return out.set(w.x, 0, w.z); }
    if (pCar >= 0 && zCar !== pCar) { // go through the nearest door of the player's car
      if (zCar >= 0) { let best = null, bd = 1e9; for (const d of tr.doorPoints()) { if (d.car !== zCar) continue; const dd = Math.abs(d.z - z.pos.z); if (dd < bd) { bd = dd; best = d; } } return out.set(0.8, 0, best.z); }
      let best = null, bd = 1e9; for (const d of tr.doorPoints()) { if (d.car !== pCar) continue; const dd = Math.abs(d.z - z.pos.z) + Math.abs(d.z - pp.z) * 0.5; if (dd < bd) { bd = dd; best = d; } }
      if (Math.abs(z.pos.z - best.z) > 0.25 && z.pos.x > 0.3) return out.set(0.55, 0, best.z);
      return out.set(-1.62, 0, best.z);
    }
    if (pCar < 0 && zCar >= 0) { let best = null, bd = 1e9; for (const d of tr.doorPoints()) { if (d.car !== zCar) continue; const dd = Math.abs(d.z - z.pos.z); if (dd < bd) { bd = dd; best = d; } } return out.set(Math.abs(z.pos.z - best.z) > 0.3 ? -1.62 : 0.9, 0, best.z); }
    return out.copy(pp);
  }
  update(dt, t) {
    const g = this.game, pl = g.player; this.stamp++;
    if (g.gfx) EYE.copy(g.gfx.camera.position); // where the heads and eyes look
    // spawning
    if (this.active && this.queue.length && g.spawningAllowed) {
      this.spawnT -= dt;
      if (this.spawnT <= 0 && this.alive < this.cap) { this.spawnOne(this.queue.pop()); this.spawnT = this.interval * (0.6 + this.rng.r() * 0.8); }
    }
    const list = this.list;
    if (g.aquaPatch) { // the Aqua Line: bite slots freed by those no longer biting; the last one (or two, after 8 s) comes for the player
      for (const z of this.slots) if (z.state !== 'alive' || z.pd > 4) this.slots.delete(z);
      if (this.active && !this.queue.length) { let n = 0; for (const z of list) if (z.state === 'alive' && !z.glass) n++; this.fewT = n > 0 && n <= 2 ? this.fewT + dt : 0; if (n === 1 || this.fewT > 8) for (const z of list) if (z.state === 'alive' && !z.hunt) { z.hunt = true; z.groanT = Math.min(z.groanT, 0.3 + Math.random() * 0.7); } }
    }
    for (let i = list.length - 1; i >= 0; i--) {
      const z = list[i];
      if (z.state !== 'alive' && z.lastP) z.lastOk = false;
      if (z.state === 'alive') {
        if (z.glass) { if (this.glassStep(z, dt, t) === false) { this.putAway(z); list.splice(i, 1); continue; } }
        else if (z.route) this.followRoute(z, dt, t); else this.think(z, dt, t);
        // continuity: a living zombie never moves more than a metre in one step (no teleporting, no popping)
        if (z.lastP) { const j = z.lastP.distanceTo(z.pos); if (z.lastOk && j > 1.0) { g.zJumps = (g.zJumps || 0) + 1; if (g.zJumpLog && g.zJumpLog.length < 10) g.zJumpLog.push({ type: z.type, how: z.how, j: +j.toFixed(2), at: [+z.pos.x.toFixed(2), +z.pos.y.toFixed(2), +z.pos.z.toFixed(2)] }); } z.lastP.copy(z.pos); z.lastOk = true; }
      }
      else if (z.state === 'ragdoll') { z.ragStep(Math.min(dt, 0.033), g); }
      else if (z.state === 'corpse') { z.corpseT += dt; if (z.sink) { z.sink += dt; for (const a of z.rag.p) a.y -= dt * 0.25; z.ragToBones(); if (z.sink > 2.2) { this.putAway(z); list.splice(i, 1); } } }
    }
    // gas left by a burst bloater burns whoever stands in it
    for (let i = this.gas.length - 1; i >= 0; i--) { const c = this.gas[i]; c.t -= dt; c.tick -= dt; if (c.t <= 0) { this.gas.splice(i, 1); continue; } if (c.tick <= 0) { c.tick = 0.55; if (Math.hypot(pl.pos.x - c.x, pl.pos.z - c.z) < 2.3 && Math.abs(pl.pos.y - c.y) < 2) pl.hurt(5, c.x, c.z); } }
    // keep the number of bodies on the floor in check
    let corpses = 0; for (const z of list) if (z.state === 'corpse' && !z.sink) corpses++;
    if (corpses > g.maxCorpses) { let oldest = null; for (const z of list) if (z.state === 'corpse' && !z.sink && (!oldest || z.corpseT > oldest.corpseT)) oldest = z; if (oldest) oldest.sink = 0.001; }
    if (this.cast) { this.looks(dt); if ((this.tidyT = (this.tidyT || 0) + dt) > 1) { this.tidyT = 0; this.tidy(); } }
  }
  think(z, dt, t) {
    const g = this.game, pl = g.player, T = z.T; z.age += dt;
    const tgt = this.navTarget(z, _v2); const direct = tgt.x === pl.pos.x && tgt.z === pl.pos.z;
    if (z.detour) { z.detour.t -= dt; if (z.detour.t <= 0 || Math.hypot(z.detour.x - z.pos.x, z.detour.z - z.pos.z) < 0.4) z.detour = null; else tgt.set(z.detour.x, 0, z.detour.z); }
    let dx = tgt.x - z.pos.x, dz = tgt.z - z.pos.z; const dist = Math.hypot(dx, dz) || 1e-4; dx /= dist; dz /= dist;
    const pd = Math.hypot(pl.pos.x - z.pos.x, pl.pos.z - z.pos.z); z.pd = pd;
    // separation from other zombies
    let sx = 0, sz = 0;
    for (const o of this.list) { if (o === z || o.state !== 'alive') continue; const ox = z.pos.x - o.pos.x, oz = z.pos.z - o.pos.z, d = Math.hypot(ox, oz), min = z.radius + o.radius + 0.25; if (d < min && d > 1e-4) { const k = (min - d) / min; sx += ox / d * k; sz += oz / d * k; } }
    let speed = z.speed; if (pd > 15 && z.type !== 'runner') speed *= 1 + Math.min(1, (pd - 15) / 10) * 0.9; // far away and half seen, they close the distance quicker
    if (z.stagger > 0) { z.stagger -= dt; speed *= 0.12; }
    const reach = T.reach * (0.8 + z.scale * 0.2), aq = !!g.aquaPatch;
    // (Aqua Line) only a few bite at once: a zombie needs one of the horde's slots (two at the first stops, then three) to
    // close in and bite; the rest hold a ring a little further out, reaching and snarling, and take a slot as one frees
    let slot = true, hold = 0;
    if (aq) {
      if (z.hunt) { speed *= 1.25; if (z.type === 'crawler') z.rise = damp(z.rise, 1, 3, dt); }
      if (direct && pl.alive) {
        slot = this.slots.has(z);
        if (!slot && z.attackT < 0 && z.attackCd <= 0 && pd < reach + 0.7 && this.slots.size < (this.wave <= 2 ? 2 : 3)) { this.slots.add(z); slot = true; z.slotT = 2.5; }
        if (slot && z.attackT < 0 && (z.slotT -= dt) <= 0) { this.slots.delete(z); slot = false; z.attackCd = Math.max(z.attackCd, 0.4); } // (given up: it could not get in)
        if (!slot) hold = reach + 0.5;
      } else if (this.slots.has(z)) this.slots.delete(z);
      z.menace = damp(z.menace, hold && pd < hold + 0.6 ? 1 : 0, 4, dt);
      if (hold && pd < hold + 0.6 && (z.menaceT -= dt) <= 0) { z.menaceT = 2 + Math.random() * 3; g.audio.play('snarl', { pos: z.pos, vol: 0.5, rate: 0.85 + Math.random() * 0.3, gap: 0.3 }); }
    }
    if (z.attackT >= 0) {
      z.attackT += dt; speed *= 0.25;
      if (!z.didHit && z.attackT > T.atk * 0.47) { z.didHit = true; if (pd < reach + 0.35 && pl.alive && Math.abs(angleDelta(z.yaw, Math.atan2(pl.pos.x - z.pos.x, pl.pos.z - z.pos.z))) < 1.1) { pl.hurt(z.dmg, z.pos.x, z.pos.z); g.audio.play('bite', { pos: z.pos, vol: 0.9 }); } else g.audio.play('swipe', { pos: z.pos, vol: 0.5 }); }
      if (z.attackT >= T.atk) { z.attackT = -1; z.attackCd = 0.7 + Math.random() * 0.7; if (aq) z.slotT = 0.3; } // (Aqua Line: its slot frees 0.3 s after the bite)
    } else {
      z.attackCd -= dt;
      if (direct && pd < reach && z.attackCd <= 0 && pl.alive && slot) { z.attackT = 0; z.didHit = false; g.audio.play(z.type === 'brute' ? 'brute_roar' : 'snarl', { pos: z.pos, vol: 0.8, rate: z.type === 'brute' ? 1 : 0.9 + Math.random() * 0.3 }); }
    }
    if (!pl.alive) speed *= 0.35;
    const ring = hold > 0 && pd < hold, stop = direct && (pd < reach * 0.72 || ring);
    let wx = stop ? 0 : (dx + sx * 1.4) * speed, wz = stop ? 0 : (dz + sz * 1.4) * speed;
    if (ring) { const back = pd < hold - 0.25 ? 0.55 : 0; wx = (-dx * back + sx * 1.2) * speed; wz = (-dz * back + sz * 1.2) * speed; } // waiting its turn: back off to the ring, spread out round the player
    z.vel.x = damp(z.vel.x, wx, 6, dt); z.vel.z = damp(z.vel.z, wz, 6, dt);
    const ox = z.pos.x, oz = z.pos.z;
    g.moveBody(z.pos, z.vel.x * dt, z.vel.z * dt, z.radius, true);
    // never stand inside the player
    { const ex = z.pos.x - pl.pos.x, ez = z.pos.z - pl.pos.z, ed = Math.hypot(ex, ez), minD = 0.85 + z.radius + (aq ? Math.max(0, z.scale - 1) * 1.1 : 0); if (ed < minD && ed > 1e-4 && pl.alive) g.moveBody(z.pos, ex / ed * (minD - ed), ez / ed * (minD - ed), z.radius, true); }
    const moved = Math.hypot(z.pos.x - ox, z.pos.z - oz); z.speedNow = moved / Math.max(dt, 1e-4);
    // nudge sideways when blocked
    // blocked: first shuffle sideways, and if that does not free it, walk round by way of a point off to one side (never moved by magic)
    if (!stop && speed > 0.3 && z.stagger <= 0 && z.attackT < 0 && z.speedNow < speed * 0.25) {
      z.stuckT += dt; const sgn = (Math.floor(z.age / 3 + z.style.ph) % 2) ? 1 : -1;
      if (z.stuckT > 0.4) g.moveBody(z.pos, -dz * sgn * speed * dt * 1.5, dx * sgn * speed * dt * 1.5, z.radius, true);
      if (z.stuckT > 1.6 && !z.detour) { z.detour = { x: z.pos.x - dz * sgn * 1.8 - dx * 0.6, z: z.pos.z + dx * sgn * 1.8 - dz * 0.6, t: 2.2 }; z.stuckT = 0; z.stuckN = (z.stuckN || 0) + 1; }
    } else z.stuckT = Math.max(0, z.stuckT - dt * 2);
    z.phase += moved / (T.stride * 1.9 * z.scale + 0.25) * Math.PI;
    const face = pd < 3 && direct ? Math.atan2(pl.pos.x - z.pos.x, pl.pos.z - z.pos.z) : Math.atan2(dx + sx * 0.3, dz + sz * 0.3);
    z.yaw += clamp(angleDelta(z.yaw, face), -4 * dt, 4 * dt);
    z.pos.y = damp(z.pos.y, g.heightAt(z.pos.x, z.pos.z), 12, dt);
    z.root.position.set(z.pos.x, z.pos.y, z.pos.z); z.root.rotation.y = z.yaw;
    z.animate(dt, t);
    z.root.updateMatrixWorld(true);
    this.voice(z, dt, moved, pd);
  }
  // the departure: one that came too late stands at the shut platform doors by the player's car, palms on the glass,
  // pounding (the attack swing, a thud, a hand smear); once the train moves it runs a few metres after it along the
  // platform edge (carried with the station's frame), then drops behind. Returns false when it is to be put away.
  glassStep(z, dt, t) {
    const g = this.game, G = z.glass, T = z.T, S = g.station; z.age += dt;
    if (!S || (g.phase === 'ride' && g.travel > 70)) return false;
    const gz = S.group.position.z; z.pos.z += g.shiftZ || 0; // standing on the platform: it goes where the platform goes
    if (g.phase === 'ride' && g.travel > 1.5) G.run = Math.min(G.maxRun, (G.run || 0) + dt * z.speed * 1.15); // they pound on as it starts to move, then run after it
    const tx = G.x, tz = G.z + gz + (G.run || 0), dx = tx - z.pos.x, dz = tz - z.pos.z, d = Math.hypot(dx, dz);
    let moved = 0; if (d > 0.08) { const step = Math.min(d, z.speed * 1.25 * dt); z.pos.x += dx / d * step; z.pos.z += dz / d * step; moved = step; }
    z.speedNow = moved / Math.max(dt, 1e-4); z.phase += moved / (T.stride * 1.9 * z.scale + 0.25) * Math.PI;
    const atGlass = d < 0.35 && !(G.run > 0 && G.run < G.maxRun);
    if (atGlass) { // palms on the glass: the attack swing, again and again; a thud at each blow, now and then a hand smear
      if (z.attackT < 0) { z.attackCd -= dt; if (z.attackCd <= 0) { z.attackT = 0; z.didHit = false; } }
      else { z.attackT += dt; if (!z.didHit && z.attackT > T.atk * 0.47) { z.didHit = true; G.hits = (G.hits || 0) + 1; g.audio.play('punch', { pos: z.pos, vol: 0.55, rate: 0.7 + Math.random() * 0.2 }); g.audio.play('hit_glass', { pos: z.pos, vol: 0.25, rate: 0.8 });
        if (G.hits % 2 === 1 && G.hits < 7 && g.fx) g.fx.decal(S.group, _v3.set(S.XN + 0.02, 1.05 + Math.random() * 0.45, z.pos.z + (Math.random() - 0.5) * 0.3), _v2.set(1, 0, 0), 0.3, [2, 2]); }
        if (z.attackT >= T.atk) { z.attackT = -1; z.attackCd = 0.05 + Math.random() * 0.25; } }
    } else { z.attackT = -1; z.attackCd = 0; }
    const face = atGlass || d < 0.5 ? -Math.PI / 2 : Math.atan2(dx, dz); z.yaw += clamp(angleDelta(z.yaw, face), -6 * dt, 6 * dt);
    z.pos.y = 0; z.root.position.set(z.pos.x, z.pos.y, z.pos.z); z.root.rotation.y = z.yaw;
    z.animate(dt, t); z.root.updateMatrixWorld(true);
    return true;
  }
  // nearest hit along a ray among living zombies (and fresh rag-dolls)
  rayHit(ro, rd, tMax) {
    let best = null;
    for (const z of this.list) { if (z.state !== 'alive') continue; const h = z.rayHit(ro, rd, best ? best.t : tMax, this.stamp); if (h) { h.z = z; best = h; } }
    return best;
  }
  damage(z, amount, zone, dir, point, w) {
    if (z.state !== 'alive') return false;
    const g = this.game; const mult = zone === 'head' ? (w ? w.head : 2) : zone === 'limb' ? 0.7 : 1;
    z.hp -= amount * mult; z.flinchT = 0.4; // eyes wide for a moment (commuter_01's face)
    // flinch: push the torso (or snap the head) the way the bullet was going
    const cy = Math.cos(z.yaw), sy = Math.sin(z.yaw); const lx = dir.x * cy - dir.z * sy, lz = dir.x * sy + dir.z * cy; const k = clamp(amount / 30, 0.4, 2.5);
    if (zone === 'head') { z.hit.hvp -= lz * 9 * k; z.hit.vy += lx * 5 * k; } else { z.hit.vp -= lz * 5 * k; z.hit.vy += lx * 5 * k * (Math.random() > 0.5 ? 1 : -1) * 0.4 + lx * 3; z.hit.vr += (Math.random() - 0.5) * 3 * k; }
    if (z.type !== 'brute' || amount > 60) { z.stagger = Math.max(z.stagger, clamp(amount / 100, 0.12, 0.6)); z.vel.x += dir.x * amount * 0.02; z.vel.z += dir.z * amount * 0.02; }
    if (z.hp <= 0) { this.kill(z, _v.copy(dir).multiplyScalar(clamp(amount * 0.12, 2.5, 9)).setY(1.2), point, zone === 'head'); return true; }
    if (Math.random() < 0.5) g.audio.play('hurt', { pos: z.pos, vol: 0.5, rate: 0.85 + Math.random() * 0.4 });
    return false;
  }
  kill(z, impulse, point, headshot = false) {
    const g = this.game; z.hp = 0; z.startRagdoll(impulse, point, g); z.deadFace(); this.killed++;
    g.audio.play('death', { pos: z.pos, vol: 0.8, rate: (z.type === 'brute' ? 0.7 : 0.9) + Math.random() * 0.3 });
    g.onKill(z, headshot);
    if (z.type === 'bloater' && !z.burst) { // it goes off like a bag of gas
      z.burst = true; const p = _v3.set(z.pos.x, z.pos.y + 1.0 * z.scale, z.pos.z).clone(), pl = g.player;
      g.fx.gasBurst(p); g.audio.play('bloat_burst', { pos: p, vol: 1.0 }); this.gas.push({ x: p.x, y: z.pos.y, z: p.z, t: 5, tick: 0.3 }); g.fx.emitter('toxic', p, 5);
      const pd = Math.hypot(pl.pos.x - p.x, pl.pos.z - p.z); if (pd < 3.2 && Math.abs(pl.pos.y - z.pos.y) < 2) pl.hurt(20 * (1 - pd / 3.4), p.x, p.z);
      for (const o of this.list) { if (o === z || o.state !== 'alive') continue; const d = Math.hypot(o.pos.x - p.x, o.pos.z - p.z); if (d < 3) { o.hp -= 45 * (1 - d / 3.2); o.stagger = Math.max(o.stagger, 0.7); o.hit.vp -= 4; if (o.hp <= 0) this.kill(o, new THREE.Vector3(o.pos.x - p.x, 1.5, o.pos.z - p.z).normalize().multiplyScalar(5), null); } }
    }
  }
  blast(p, radius, dmg) {
    for (const z of this.list) {
      if (z.state === 'alive') {
        _v.set(z.pos.x, z.pos.y + 0.9 * z.scale, z.pos.z); const d = _v.distanceTo(p); if (d > radius) continue;
        const k = 1 - d / radius; _v.sub(p).normalize(); const amount = dmg * k * k + 40 * k;
        z.hp -= amount; z.hit.vp += -6 * k; z.stagger = 0.8 * k;
        if (z.hp <= 0) this.kill(z, _v2.copy(_v).multiplyScalar(4 + 13 * k).setY(3 + 7 * k), null);
      } else if (z.state === 'ragdoll' || z.state === 'corpse') { // throw bodies around
        const c = z.rag.p[RP.chest]; const d = c.distanceTo(p); if (d > radius) continue; const k = 1 - d / radius;
        for (let i = 0; i < z.rag.p.length; i++) { _v.subVectors(z.rag.p[i], p).normalize(); z.rag.o[i].addScaledVector(_v, -(0.06 + 0.16 * k)).y -= 0.07 * k; }
        if (z.state === 'corpse' && !z.sink) { z.state = 'ragdoll'; z.rag.t = 2; z.rag.still = 0; }
      }
    }
  }
  // blind and choke everything near p for a while (extinguisher gas)
  stun(p, radius, secs) { for (const z of this.list) if (z.state === 'alive' && Math.hypot(z.pos.x - p.x, z.pos.z - p.z) < radius) z.stagger = Math.max(z.stagger, secs); }
  shiftBodies(dz) { for (const z of this.list) if (z.rag) z.shiftRag(dz); }
}
