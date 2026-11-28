// Materials of the kit, made once per station from its theme. All lit materials are stock three.js
// materials patched with the strip lighting (shading.js), so torch and muzzle-flash lights add on top.
import * as THREE from 'three';
import { patchMaterial } from './shading.js';
import { bakeSurface, SURF_BRUSHED, SURF_SALTPEPPER, SURF_CONCRETE, SURF_VEINED, SURF_MOSAIC, hexU, hexL } from './bake.js';

export function makeKitMaterials(renderer, theme, lights) {
  const M = {}, T = {};
  const std = (o, p = {}, ts = [1, 1]) => { const m = new THREE.MeshStandardMaterial(o); m.userData.ts = ts; patchMaterial(m, lights, p); return m; };
  // brushed stainless: fascia panels, door frames, benches, tactile already in the floor shader
  T.brushed = bakeSurface(renderer, SURF_BRUSHED, { sizes: [512, 1024, 512], normal: 1.0, uniforms: { cSteel: hexU('#c4c8ca'), uSmudge: { value: 1.0 } } });
  const steelO = { map: T.brushed.map, normalMap: T.brushed.normalMap, roughnessMap: T.brushed.ormMap, metalness: 1, roughness: 1, color: 0xffffff, normalScale: new THREE.Vector2(0.6, 0.6) };
  M.steel = std(steelO, {}, [1.2, 1.2]);                     // grain along u (horizontal on walls)
  M.steelFine = std({ ...steelO, roughness: 0.75 }, {}, [0.6, 0.6]);  // smaller parts
  // the bulkhead above the doors: satin brushed panels that catch the cove light and the hall (part diffuse, broad sheen)
  M.fascia = std({ ...steelO, color: 0xf2f4f5, metalness: 0.5, roughness: 1.55, normalScale: new THREE.Vector2(0.4, 0.4) }, {}, [1.6, 1.6]);
  M.steelDark = std({ color: 0x3a3d40, metalness: 0.8, roughness: 0.42 });
  M.headBox = std({ color: 0x1c1e20, metalness: 0.5, roughness: 0.45 });
  // column cladding: salt-and-pepper granite slabs
  const S = theme.column.stone;
  const clad = theme.column.cladding || 'flamed';
  if (clad === 'flamed') T.colStone = bakeSurface(renderer, SURF_SALTPEPPER, { sizes: [1024, 1024, 512], normal: 3.0, uniforms: { cDark: hexU(S.dark), cMid: hexU(S.mid), cLight: hexU(S.light), uFlamed: { value: 0.25 } } });
  else if (clad === 'veined') T.colStone = bakeSurface(renderer, SURF_VEINED, { sizes: [1024, 1024, 512], normal: 2.0, uniforms: { cA: hexL(S.mid), cB: hexL(S.dark), cC: hexL(S.light), uFlow: { value: S.flow ?? 1 }, uBands: { value: S.bands ?? 2 }, uMarble: { value: S.marble ? 1 : 0 } } });
  else T.colStone = bakeSurface(renderer, SURF_MOSAIC, { sizes: [1024, 1024, 512], normal: 2.5, uniforms: { cA: hexL(S.a), cB: hexL(S.b), cC: hexL(S.c), cD: hexL(S.d), cG: hexL(S.grout || '#9a9a96'), uN: { value: 24 }, uPattern: { value: S.pattern ? 1 : 0 } } });
  const mosaic = clad !== 'flamed' && clad !== 'veined';
  M.colTile = mosaic ? 0.6 : 1.3; M.colMosaic = mosaic;
  M.colStone = std({ map: T.colStone.map, normalMap: T.colStone.normalMap, roughnessMap: T.colStone.ormMap, aoMap: T.colStone.ormMap, aoMapIntensity: 0.5, roughness: clad === 'flamed' ? 0.85 : 0.6, metalness: 0 }, { grainFade: clad === 'flamed' ? 0.8 : 0.3 }, [M.colTile, M.colTile]);
  // wall stone (end walls, the stair core): the column stone unless the theme gives the walls their own
  M.wallStone = M.colStone;
  if (mosaic) { // mosaic is for the columns; stair treads and end walls in a plain light granite
    T.wallStone = bakeSurface(renderer, SURF_SALTPEPPER, { sizes: [1024, 1024, 512], normal: 3.0, uniforms: { cDark: hexU('#5c5c5c'), cMid: hexU('#a4a4a1'), cLight: hexU('#e6e5e1'), uFlamed: { value: 0.25 } } });
    M.wallStone = std({ map: T.wallStone.map, normalMap: T.wallStone.normalMap, roughnessMap: T.wallStone.ormMap, roughness: 0.85, metalness: 0 }, { grainFade: 0.8 }, [1.3, 1.3]);
  }
  M.grout = std({ color: 0x8e8e8a, roughness: 0.8, metalness: 0 });
  M.blackStone = std({ color: 0x0f1011, roughness: 0.1, metalness: 0 });
  // trackway: bare concrete, dimly lit by spill through the glass
  T.concrete = bakeSurface(renderer, SURF_CONCRETE, { sizes: [1024, 1024, 512], normal: 6.0, uniforms: { cConc: hexU('#6e6f70') } });
  const voidP = { strips: 0, spec: 0, env: false, envK: 0.05, void: true };
  M.concrete = std({ map: T.concrete.map, normalMap: T.concrete.normalMap, roughnessMap: T.concrete.ormMap, roughness: 1, metalness: 0, envMapIntensity: 0.0 }, voidP, [2.4, 2.4]);
  M.concreteDark = std({ map: T.concrete.map, normalMap: T.concrete.normalMap, roughnessMap: T.concrete.ormMap, color: 0x6a6a6a, roughness: 1, metalness: 0, envMapIntensity: 0.0 }, voidP, [2.4, 2.4]);
  M.rail = std({ color: 0x5b534c, metalness: 0.7, roughness: 0.55, envMapIntensity: 0.0 }, voidP);
  M.railHead = std({ color: 0xb9bdc0, metalness: 1, roughness: 0.25 }, { ...voidP, spec: 0.6, envK: 0.15 });
  M.voidMetal = std({ color: 0x4a4e52, metalness: 0.6, roughness: 0.5, envMapIntensity: 0.0 }, voidP);
  M.cable = std({ color: 0x141518, metalness: 0, roughness: 0.6, envMapIntensity: 0.0 }, voidP);
  M.voidBlack = std({ color: 0x0a0a0b, metalness: 0, roughness: 0.95, envMapIntensity: 0.0 }, voidP);
  // ceiling
  const SL = theme.ceiling.slat;
  M.slat = std({ color: new THREE.Color(SL.color), metalness: SL.metal, roughness: SL.rough }, { cavity: [theme.platform.ceiling, SL.depth], strips: 0, spec: 0 });
  M.ceilVoid = std({ color: 0x0b0c0d, metalness: 0, roughness: 0.95 }, { strips: 0, spec: 0, env: false, envK: 0.04 });
  M.housing = std({ color: 0x55595d, metalness: 0.7, roughness: 0.4 }, { strips: 0, spec: 0 });
  // signs and fittings
  M.signBlack = std({ color: 0x1f2326, metalness: 0.2, roughness: 0.35 });
  M.white = std({ color: 0xe4e6e4, metalness: 0, roughness: 0.5 });
  M.red = std({ color: 0xa8141a, metalness: 0.1, roughness: 0.35 });
  M.redGloss = std({ color: 0xb3161b, metalness: 0.2, roughness: 0.22 });
  M.dome = std({ color: 0x0c0d0e, metalness: 0.1, roughness: 0.05, transparent: false });
  M.rubber = std({ color: 0x101112, metalness: 0, roughness: 0.8 });
  M.plastic = std({ color: 0xdadcdc, metalness: 0, roughness: 0.4 });
  // what a round does to each (impacts.js): 'stone' chips, 'brushed' dents, 'paint' and 'sign' punch through, 'plastic' cracks
  for (const k of ['steel', 'steelFine', 'fascia', 'steelDark', 'housing', 'rail', 'railHead', 'voidMetal']) M[k].userData.finish = 'brushed';
  for (const k of ['colStone', 'wallStone', 'grout', 'blackStone', 'concrete', 'concreteDark', 'voidBlack', 'ceilVoid']) M[k].userData.finish = 'stone';
  for (const k of ['signBlack', 'white', 'red', 'redGloss', 'headBox', 'slat']) M[k].userData.finish = 'paint';
  for (const k of ['plastic', 'dome', 'rubber', 'cable']) M[k].userData.finish = 'plastic';
  M.std = std;
  M.textures = T;
  M.glass = (map, alpha = theme.psd.glassAlpha) => {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, map: map || null, roughness: 0.04, metalness: 0, side: THREE.DoubleSide });
    patchMaterial(m, lights, { glass: true, strips: 0, uniforms: { aquaGlassAlpha: { value: alpha } }, extraKey: map ? 'm' : 'n' });
    return m;
  };
  M.sign = (map, { rough = 0.4, glow = 0.0, alphaTest = 0 } = {}) => {
    // a sign's face lies a millimetre or two over its black box: drawn in front of it at any range (no flicker far off)
    const m = new THREE.MeshStandardMaterial({ map, roughness: rough, metalness: 0.0, emissiveMap: glow ? map : null, emissive: new THREE.Color(glow ? 0xffffff : 0x000000).multiplyScalar(glow), alphaTest, transparent: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
    patchMaterial(m, lights, { extraKey: glow ? 'g' : 's' }); m.userData.finish = 'sign'; return m;
  };
  M.emissive = (color, k = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k) });
  return M;
}

// ------------------------------------------------------------------------------------------------
// geometry helpers
// UVs for a box in metres on each face (u along the face's horizontal, v up), plus an offset.
export function boxUV(geo, tile = 1, off = [0, 0], vertical = false) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ay >= ax && ay >= az) { u = p.getX(i); v = p.getZ(i); } else if (ax >= az) { u = p.getZ(i); v = p.getY(i); } else { u = p.getX(i); v = p.getY(i); }
    if (vertical) [u, v] = [v, u];
    uv.setXY(i, u / tile + off[0], v / tile + off[1]);
  }
  return geo;
}
