// Things that are not part of the train but can be inside it (zombies, the gun in hand, decals, pickups) are lit by
// the station kit's strips (src/aqua/shading.js). Inside a car that is wrong: the car's roof is over them and its own
// strips light them. trainLit(root) adds the train's strip lighting (src/aqua/train/shade.js) to kit-lit materials and,
// for points inside a car's interior box, swaps it in for the station's strips. Outside the train it costs one test.
import { TU, TDEF, VERT_PARS, VERT_MAIN, COMMON_PARS, LIT_PARS } from './train/shade.js';
import { INNER, CEIL, HALF_L } from './train/dims.js';
export const SPILL = { value: 0 }; // light from the lit car falling out through its windows and door glass onto whatever stands at the platform doors

const TO_TRAIN = (v) => `normalize( mat3( tInv ) * inverseTransformDirection( ${v}, viewMatrix ) )`;
const INSIDE = `
  float tIn; { float tk = tCarIdx( vTL.z ); vec3 tx = tLocal( vTL, tk );
    tIn = ( 1.0 - smoothstep( ${(INNER - 0.1).toFixed(3)}, ${(INNER + 0.2).toFixed(3)}, abs( tx.x ) ) ) * ( 1.0 - smoothstep( ${CEIL.toFixed(3)}, ${(CEIL + 0.15).toFixed(3)}, tx.y ) ) * step( -0.4, tx.y )
        * ( 1.0 - smoothstep( ${(HALF_L - 0.3).toFixed(3)}, ${(HALF_L + 0.1).toFixed(3)}, abs( tx.z ) ) ); }`;

function wrap(m) {
  if (m.userData.trainLit || !m.userData.aqua || m.userData.aqua.train) return false; // kit-lit only, once; the train's own are lit already
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = function (sh, r) {
    prev.call(this, sh, r);
    for (const k of Object.keys(TU)) sh.uniforms[k] = TU[k]; sh.uniforms.tSpillOut = SPILL;
    sh.defines = { ...(sh.defines || {}), ...TDEF };
    let vs = sh.vertexShader, fs = sh.fragmentShader;
    if (!/aquaStrips\( vAquaWorld[^;]*\);/.test(fs)) return; // not a lit kit material
    vs = vs.replace('#include <common>', '#include <common>\n' + VERT_PARS);
    vs = vs.replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT_MAIN);
    fs = fs.replace('#include <common>', '#include <common>\n' + COMMON_PARS);
    fs = fs.replace('void main() {', LIT_PARS + '\nuniform float tSpillOut;\nvoid main() {');
    fs = fs.replace(/aquaStrips\( vAquaWorld[^;]*\);/, (call) => `ReflectedLight tRL0 = reflectedLight; ${call}
      ${INSIDE}
      if ( tIn > 0.001 ) {
        reflectedLight.directDiffuse = mix( reflectedLight.directDiffuse, tRL0.directDiffuse, tIn ); reflectedLight.directSpecular = mix( reflectedLight.directSpecular, tRL0.directSpecular, tIn );
        vec3 tN = ${TO_TRAIN('geometryNormal')}; vec3 tV = normalize( ( tInv * vec4( cameraPosition, 1.0 ) ).xyz - vTL ); float tA = pow2( material.roughness );
        tStrips( vTL, tN, tV, material, reflectedLight, tIn, tIn, vec3( 1.0, 0.0, 0.0 ), vec3( 0.0, 1.0, 0.0 ), tA, tA );
        reflectedLight.directDiffuse += tIn * tSpill( vTL, tN ) * BRDF_Lambert( material.diffuseColor );
      } else if ( tSpillOut > 0.0 ) { // just outside the platform side of the car: its light through the glass, brightest on what faces it
        float sk = tCarIdx( vTL.z ); vec3 sx = tLocal( vTL, sk );
        float near = ( 1.0 - smoothstep( 1.6, 3.4, sx.x ) ) * step( 1.4, sx.x ) * ( 1.0 - smoothstep( ${(HALF_L - 0.5).toFixed(3)}, ${(HALF_L + 0.3).toFixed(3)}, abs( sx.z ) ) ) * smoothstep( 0.2, 0.7, sx.y ) * ( 1.0 - smoothstep( 1.9, 2.3, sx.y ) );
        vec3 sN = ${TO_TRAIN('geometryNormal')};
        reflectedLight.directDiffuse += tSpillOut * near * ( 0.35 + 0.65 * max( - sN.x, 0.0 ) ) * vec3( 1.0, 0.95, 0.86 ) * 9.0 * BRDF_Lambert( material.diffuseColor );
      }`);
    sh.vertexShader = vs; sh.fragmentShader = fs;
  };
  m.customProgramCacheKey = () => (prevKey ? prevKey.call(m) : '') + '|trainLit';
  m.userData.trainLit = true; m.needsUpdate = true; return true;
}
export function trainLit(root) {
  let n = 0;
  root.traverse((o) => { if (!o.material) return; for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m && wrap(m)) n++; });
  return n;
}
