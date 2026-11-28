// Lighting inside the train, in the same spirit as the station kit (src/aqua/shading.js) but with the car's own
// lights, which the kit does not have: two continuous diffuser strips along the ceiling edges of every car, each cut
// into SECTIONS fittings whose levels live in a small texture (one row per car side), so any fitting can dim, flicker
// or die. Every interior material gets:
//   - the strips' diffuse light, integrated in closed form per fitting (tilted Lambertian line emitters, horizon-clipped),
//     only from the car the point is in (the end walls and the cab partition stop the rest), darkened under the benches;
//   - their specular highlights, as the share of the GGX lobe a strip covers, with anisotropic roughness for brushed
//     steel (the strips stretch across the grain);
//   - the car interior as environment (bounce light and reflections), captured once into a cube from the middle of a
//     car and box-projected in car-local coordinates, so the teal pillars and the strips land where they should in the
//     steel, the windows and the floor;
//   - light from the platform through the open doors and the windows on the platform side, as rectangle area lights.
// Exterior materials are patched with the kit's own patcher (they are lit by the station strips and reflect the
// station's environment). Materials patched here carry userData.aqua, so the kit's aquaPatch() leaves them alone.
import * as THREE from 'three';
import { U as KU, DEFINES as KD, patchMaterial } from '../shading.js';
import { CARS, N_CARS, PITCH, SECTIONS, STRIP, TX, CAR_Z, INNER, CEIL, HALF_L, DOOR_PITCH, DOOR_Z0, DOOR_W, DOOR_H, SILL_X, WIN } from './dims.js';

export const KIT = { U: KU, defines: KD }; // the station kit's lights, for exterior materials
const N_DOORS = N_CARS * 4;
export const TDEF = { TN_CARS: N_CARS, TN_BENCH: N_CARS * 5, TN_DOORS: N_DOORS };

export const TU = {
  tInv: { value: new THREE.Matrix4() },                 // world -> train-local
  tLvl: { value: null }, tLvlSize: { value: new THREE.Vector2(SECTIONS, N_CARS * 2) },
  tCar: { value: new THREE.Vector4(CAR_Z[0], PITCH, N_CARS, TX) },
  tStrip: { value: CARS.map((c) => new THREE.Vector4(c.strip.z0, c.strip.z1, c.cab, c.part)) },
  tSG: { value: new THREE.Vector4(STRIP.x, STRIP.y, STRIP.w, 12) },  // strip x, y, width, radiance
  tSN: { value: new THREE.Vector2(STRIP.nx, STRIP.ny) },
  tColor: { value: new THREE.Color(1, 1, 1) }, tGain: { value: 1 }, tKs: { value: 1 }, tEmit: { value: 1 },
  tBench: { value: Array.from({ length: N_CARS * 5 }, () => new THREE.Vector4(0, 0, 0, 0)) },
  tProbe: { value: new THREE.Vector3(0, 1.25, 0) }, tBoxMin: { value: new THREE.Vector3(-INNER - 0.1, 0, -HALF_L) }, tBoxMax: { value: new THREE.Vector3(INNER + 0.1, CEIL, HALF_L) },
  tEnvGain: { value: 1 },
  tOutside: { value: new THREE.Color(0, 0, 0) }, tWinT: { value: 0.42 }, tOpen: { value: new Array(N_DOORS).fill(0) },
  tDoorZ: { value: new THREE.Vector2(DOOR_Z0, DOOR_PITCH) },
  tGlassA: { value: 0.5 }, tGlassRefl: { value: 2.1 },
};
CARS.forEach((c, k) => c.benches.forEach((b, i) => { if (i < 5) TU.tBench.value[k * 5 + i].set(b.z0, b.z1, 1, 0); }));

// ------------------------------------------------------------------ the fittings
// Level texture: R = level 0..1, one texel per fitting; row = car * 2 + side (side 0 = the -x strip, 1 = +x).
export class TrainLights {
  constructor() {
    this.W = SECTIONS; this.H = N_CARS * 2;
    this.data = new Uint8Array(this.W * this.H * 4).fill(255);
    this.tex = new THREE.DataTexture(this.data, this.W, this.H, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.tex.magFilter = THREE.LinearFilter; this.tex.minFilter = THREE.LinearFilter; this.tex.generateMipmaps = false; this.tex.needsUpdate = true;
    TU.tLvl.value = this.tex;
    this.flick = []; this.mode = 'full'; this.dead = new Set();
    // every fitting, train-local (for shooting them out and for sound)
    this.sections = [];
    CARS.forEach((c) => { const L = (c.strip.z1 - c.strip.z0) / SECTIONS; for (const side of [0, 1]) for (let i = 0; i < SECTIONS; i++) this.sections.push({ car: c.index, side, i, x: TX + (side ? 1 : -1) * STRIP.x, y: STRIP.y, z: c.cz + c.strip.z0 + (i + 0.5) * L, len: L, get level() { return 0; } }); });
    for (const s of this.sections) { const self = this; Object.defineProperty(s, 'level', { get() { return self.get(s.car, s.side, s.i); } }); }
    this.cool = new THREE.Color('#fff5ec'); this.warm = new THREE.Color('#ffe2b8'); // about 4000 K; the battery-fed emergency fittings warmer
    this.setPower('full');
  }
  set(car, side, i, v) { if (i < 0 || i >= this.W) return; this.data[((car * 2 + side) * this.W + i) * 4] = Math.max(0, Math.min(255, Math.round(v * 255))); this.dirty = true; }
  get(car, side, i) { return this.data[((car * 2 + side) * this.W + i) * 4] / 255; }
  commit() { if (this.dirty) { this.tex.needsUpdate = true; this.dirty = false; } }
  key(car, side, i) { return car * 1000 + side * 100 + i; }
  // a fitting shot out: dark for good
  kill(car, side, i) { this.dead.add(this.key(car, side, i)); this.flick = this.flick.filter((f) => !(f.car === car && f.side === side && f.i === i)); this.set(car, side, i, 0); this.commit(); }
  // mode: 'full' | 'flicker' (a few stutter, a few dim, one or two out) | 'emergency' (mains off, a few fittings on battery) | 'off'
  setPower(mode, rnd = Math.random) {
    this.mode = mode; this.flick.length = 0;
    TU.tColor.value.copy(mode === 'emergency' ? this.warm : this.cool);
    for (let car = 0; car < N_CARS; car++) for (const side of [0, 1]) for (let i = 0; i < this.W; i++) {
      if (this.dead.has(this.key(car, side, i))) { this.set(car, side, i, 0); continue; }
      let v = 0.94 + rnd() * 0.06;
      if (mode === 'off') v = 0;
      else if (mode === 'emergency') v = (i + side * 3 + car) % 5 === 1 ? 0.07 + rnd() * 0.04 : 0;
      else if (mode === 'flicker') { const x = rnd(); if (x < 0.08) v = 0; else if (x < 0.22) { this.flick.push({ car, side, i, phase: rnd() * 100, rate: 0.6 + rnd() * 2.4, base: 0.4 + rnd() * 0.5 }); v = 0.5; } else if (x < 0.32) v = 0.35 + rnd() * 0.3; }
      this.set(car, side, i, v);
    }
    this.commit();
  }
  average() { let s = 0; for (let i = 0; i < this.data.length; i += 4) s += this.data[i]; return s / 255 / (this.data.length / 4); }
  update(t) {
    if (!this.flick.length) return;
    for (const f of this.flick) {
      const a = Math.sin(t * f.rate * 6.1 + f.phase) * Math.sin(t * f.rate * 2.3 + f.phase * 1.7), burst = Math.sin(t * 41 + f.phase * 5) > 0.1 ? 1 : 0.12;
      this.set(f.car, f.side, f.i, a > 0.1 ? f.base * burst : a > -0.55 ? f.base * 0.12 : 0);
    }
    this.commit();
  }
}

// ------------------------------------------------------------------ GLSL
export const VERT_PARS = /* glsl */`uniform mat4 tInv; varying vec3 vTL;\n`;
export const VERT_MAIN = /* glsl */`
{ vec4 tp = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
  tp = instanceMatrix * tp;
  #endif
  vTL = ( tInv * modelMatrix * tp ).xyz; }
`;
// shared by lit and unlit materials
export const COMMON_PARS = /* glsl */`
varying vec3 vTL; uniform mat4 tInv;
uniform vec4 tCar; uniform vec4 tStrip[ TN_CARS ];
uniform sampler2D tLvl; uniform vec2 tLvlSize;
float tCarIdx( float z ) { return clamp( floor( ( z - tCar.x ) / tCar.y + 0.5 ), 0.0, tCar.z - 1.0 ); }
vec3 tLocal( vec3 p, float k ) { return vec3( p.x - tCar.w, p.y, p.z - ( tCar.x + k * tCar.y ) ); }
float tLevel( float sec, float row ) { return texelFetch( tLvl, ivec2( int( sec ), int( row ) ), 0 ).r; }
`;
const ENV_PARS = /* glsl */`
#ifdef USE_ENVMAP
uniform vec3 tProbe, tBoxMin, tBoxMax; uniform float tEnvGain;
vec3 tBoxDir( vec3 dirW ) {
  mat3 R = mat3( tInv ); vec3 dir = normalize( R * dirW );
  float k = tCarIdx( vTL.z ); vec3 p = tLocal( vTL, k );
  if ( any( lessThan( p, tBoxMin - 0.06 ) ) || any( greaterThan( p, tBoxMax + 0.06 ) ) ) return dirW;
  vec3 inv = 1.0 / dir; vec3 tf = max( ( tBoxMax - p ) * inv, ( tBoxMin - p ) * inv ); float t = min( min( tf.x, tf.y ), tf.z );
  return normalize( transpose( R ) * normalize( p + dir * t - tProbe ) );
}
vec3 getIBLIrradiance( const in vec3 normal ) {
  #ifdef ENVMAP_TYPE_CUBE_UV
  vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );
  vec4 c = textureCubeUV( envMap, envMapRotation * worldNormal, 1.0 );
  return PI * c.rgb * envMapIntensity * tEnvGain;
  #else
  return vec3( 0.0 );
  #endif
}
vec3 getIBLRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {
  #ifdef ENVMAP_TYPE_CUBE_UV
  vec3 r = reflect( - viewDir, normal ); r = normalize( mix( r, normal, roughness * roughness ) );
  vec3 rw = inverseTransformDirection( r, viewMatrix );
  r = normalize( mix( tBoxDir( rw ), rw, smoothstep( 0.22, 0.55, roughness ) ) ); // parallax matters for the glossy; the rough see a blur
  vec4 c = textureCubeUV( envMap, envMapRotation * r, roughness );
  return c.rgb * envMapIntensity * tEnvGain;
  #else
  return vec3( 0.0 );
  #endif
}
#ifdef USE_ANISOTROPY
vec3 getIBLAnisotropyRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness, const in vec3 bitangent, const in float anisotropy ) {
  #ifdef ENVMAP_TYPE_CUBE_UV
  vec3 bentNormal = cross( bitangent, viewDir ); bentNormal = normalize( cross( bentNormal, bitangent ) );
  bentNormal = normalize( mix( bentNormal, normal, pow2( pow2( 1.0 - anisotropy * ( 1.0 - roughness ) ) ) ) );
  return getIBLRadiance( viewDir, bentNormal, roughness );
  #else
  return vec3( 0.0 );
  #endif
}
#endif
#endif
`;
export const LIT_PARS = /* glsl */`
uniform vec4 tSG; uniform vec2 tSN; uniform vec3 tColor; uniform float tGain, tKs;
uniform vec4 tBench[ TN_BENCH ];
uniform vec3 tOutside; uniform float tWinT; uniform float tOpen[ TN_DOORS ]; uniform vec2 tDoorZ;
// irradiance per unit (radiance x width) from a thin Lambertian line A..B whose emitting side faces ne
float tLineIrr( vec3 x, vec3 n, vec3 A, vec3 B, vec3 ne ) {
  vec3 d = B - A; float len = length( d ); d /= len;
  vec3 L0 = A - x; float tc = - dot( L0, d );
  vec3 h = L0 + tc * d; float H = - dot( ne, h ); if ( H <= 0.0 ) return 0.0;
  float D2 = max( dot( h, h ), 4e-4 ); float D = sqrt( D2 );
  float s0 = - tc, s1 = len - tc;
  float nh = dot( n, h ), nd = dot( n, d );
  if ( abs( nd ) > 1e-4 ) { float ss = - nh / nd; if ( nd > 0.0 ) s0 = max( s0, ss ); else s1 = min( s1, ss ); }
  else if ( nh <= 0.0 ) return 0.0;
  if ( s1 <= s0 ) return 0.0;
  float q0 = D2 + s0 * s0, q1 = D2 + s1 * s1;
  float F1 = ( s1 / q1 - s0 / q0 ) / ( 2.0 * D2 ) + ( atan( s1 / D ) - atan( s0 / D ) ) / ( 2.0 * D2 * D );
  float F2 = - 0.5 * ( 1.0 / q1 - 1.0 / q0 );
  return max( H * ( nh * F1 + nd * F2 ), 0.0 );
}
// share of the GGX lobe around R that the strip covers; aT/aB: roughness along the tangent and bitangent (T, Bt)
float tLineSpec( vec3 x, vec3 R, vec3 A, vec3 B, vec3 ne, float w, vec3 T, vec3 Bt, float aT, float aB, out float tRep ) {
  vec3 L0 = A - x, Ld = B - A;
  float RoLd = dot( R, Ld ), LdLd = dot( Ld, Ld );
  float t = clamp( ( dot( R, L0 ) * RoLd - dot( L0, Ld ) ) / max( LdLd - RoLd * RoLd, 1e-6 ), 0.0, 1.0 ); tRep = t;
  vec3 Lp = L0 + t * Ld; float dist = length( Lp ); vec3 Ln = Lp / dist;
  float ce = - dot( ne, Ln ); if ( ce <= 0.0 ) return 0.0;
  vec3 off = Ln - R * dot( Ln, R ); float ol = length( off );
  float alpha = aB;
  if ( ol > 1e-5 ) { off /= ol; float pt = dot( off, T ), pb = dot( off, Bt ); alpha = sqrt( ( aT * aT * pt * pt + aB * aB * pb * pb ) / max( pt * pt + pb * pb, 1e-4 ) ); }
  float ang = sqrt( max( 2.0 - 2.0 * dot( Ln, R ), 0.0 ) );
  float hw = 0.5 * w * ce / dist;
  float m0 = 0.5 * ( ang - hw ), m1 = 0.5 * ( ang + hw ), a2 = alpha * alpha + 1e-6;
  return max( 0.5 * ( m1 * inversesqrt( a2 + m1 * m1 ) - m0 * inversesqrt( a2 + m0 * m0 ) ), 0.0 );
}
// irradiance per unit radiance from a planar polygon (here: an open doorway or a window seen from inside)
float tEdge( vec3 a, vec3 b, vec3 n ) { float c = clamp( dot( a, b ), -0.9999, 0.9999 ); vec3 g = cross( a, b ); float gl = length( g ); return gl < 1e-6 ? 0.0 : acos( c ) * dot( n, g / gl ); }
float tRectIrr( vec3 x, vec3 n, vec3 p0, vec3 p1, vec3 p2, vec3 p3 ) {
  vec3 v0 = normalize( p0 - x ), v1 = normalize( p1 - x ), v2 = normalize( p2 - x ), v3 = normalize( p3 - x );
  return max( 0.5 * ( tEdge( v0, v1, n ) + tEdge( v1, v2, n ) + tEdge( v2, v3, n ) + tEdge( v3, v0, n ) ), 0.0 );
}
// floor and bench fronts under the seats see little of the strips
float tBenchOcc( vec3 c, float k, vec3 n ) {
  float ax = abs( c.x ); if ( c.y > 0.47 || ax < 0.78 ) return 1.0;
  float inB = 0.0;
  for ( int i = 0; i < 5; i ++ ) { vec4 b = tBench[ int( k ) * 5 + i ]; if ( b.z < 0.5 ) continue; inB = max( inB, smoothstep( b.x - 0.12, b.x + 0.12, c.z ) * ( 1.0 - smoothstep( b.y - 0.12, b.y + 0.12, c.z ) ) ); }
  float under = smoothstep( 0.80, 1.0, ax ) * ( 1.0 - smoothstep( 0.36, 0.46, c.y ) );
  float up = 0.5 + 0.5 * max( n.y, 0.0 );
  return 1.0 - 0.82 * inB * under * up;
}
float tOccNow = 1.0; // the bench shadow at this fragment (set by tStrips, reused for the bounce light)
void tStrips( vec3 xw, vec3 n, vec3 v, const in PhysicalMaterial material, inout ReflectedLight rl, float kDiff, float kSpec, vec3 T, vec3 Bt, float aT, float aB ) {
  float k = tCarIdx( xw.z ); vec3 x = tLocal( xw, k );
  tOccNow = tBenchOcc( x, k, n );
  if ( tGain <= 0.0 ) return;
  vec4 S = tStrip[ int( k ) ];
  if ( S.z != 0.0 && x.z * S.z > S.w ) return; // in the cab: its own lights are off
  float z0 = S.x, z1 = S.y, NS = tLvlSize.x, sl = ( z1 - z0 ) / NS;
  float c = clamp( floor( ( x.z - z0 ) / sl ), 0.0, NS - 1.0 );
  vec3 R = reflect( - v, n );
  float dsum = 0.0, ssum = 0.0;
  for ( int side = 0; side < 2; side ++ ) {
    float sx = side == 0 ? -1.0 : 1.0, row = k * 2.0 + float( side );
    vec3 ne = normalize( vec3( - sx * tSN.x, - tSN.y, 0.0 ) );
    float X = sx * tSG.x, Y = tSG.y;
    if ( kDiff > 0.0 ) {
      for ( int j = -1; j <= 1; j ++ ) {
        float sec = c + float( j ); if ( sec < 0.0 || sec > NS - 1.0 ) continue;
        float lv = tLevel( sec, row ); if ( lv <= 0.0 ) continue;
        dsum += lv * tLineIrr( x, n, vec3( X, Y, z0 + sec * sl ), vec3( X, Y, z0 + ( sec + 1.0 ) * sl ), ne );
      }
      float lo = c - 2.0, hi = c + 2.0;
      if ( lo >= 0.0 ) { float lv = texture( tLvl, vec2( ( lo * 0.5 + 0.5 ) / NS, ( row + 0.5 ) / tLvlSize.y ) ).r; dsum += lv * tLineIrr( x, n, vec3( X, Y, z0 ), vec3( X, Y, z0 + ( lo + 1.0 ) * sl ), ne ); }
      if ( hi <= NS - 1.0 ) { float lv = texture( tLvl, vec2( ( ( hi + NS ) * 0.5 ) / NS, ( row + 0.5 ) / tLvlSize.y ) ).r; dsum += lv * tLineIrr( x, n, vec3( X, Y, z0 + hi * sl ), vec3( X, Y, z1 ), ne ); }
    }
    if ( kSpec > 0.0 ) {
      float tr; float f = tLineSpec( x, R, vec3( X, Y, z0 ), vec3( X, Y, z1 ), ne, tSG.z, T, Bt, aT, aB, tr );
      if ( f > 0.0 ) ssum += tLevel( clamp( floor( tr * NS ), 0.0, NS - 1.0 ), row ) * f;
    }
  }
  vec3 col = tColor * tGain;
  float occ = tOccNow;
  rl.directDiffuse += dsum * tSG.w * tSG.z * occ * kDiff * col * BRDF_Lambert( material.diffuseColor );
  rl.directSpecular += ssum * tSG.w * kSpec * tKs * col * EnvironmentBRDF( n, v, material.specularColor, material.specularF90, material.roughness );
}
// light from the platform side (+x): the open part of the nearest doorway, and the nearest window
vec3 tSpill( vec3 xw, vec3 n ) {
  if ( dot( tOutside, vec3( 1.0 ) ) <= 0.0 ) return vec3( 0.0 );
  float k = tCarIdx( xw.z ); vec3 x = tLocal( xw, k );
  if ( x.x > ${SILL_X.toFixed(3)} ) return vec3( 0.0 );
  float d = clamp( floor( ( xw.z - tDoorZ.x ) / tDoorZ.y + 0.5 ), 0.0, ${(N_DOORS - 1).toFixed(1)} );
  float zd = tDoorZ.x + d * tDoorZ.y, o = tOpen[ int( d ) ] * ${(DOOR_W / 2).toFixed(3)};
  float e = 0.0; float xs = tCar.w + ${SILL_X.toFixed(3)};
  if ( o > 0.01 ) e += tRectIrr( xw, n, vec3( xs, 0.0, zd - o ), vec3( xs, ${DOOR_H.toFixed(3)}, zd - o ), vec3( xs, ${DOOR_H.toFixed(3)}, zd + o ), vec3( xs, 0.0, zd + o ) );
  float wz = zd + ( xw.z > zd ? 0.5 : -0.5 ) * tDoorZ.y; float xg = xs - 0.01;
  e += tWinT * tRectIrr( xw, n, vec3( xg, ${WIN.y0.toFixed(3)}, wz - 0.93 ), vec3( xg, ${WIN.y1.toFixed(3)}, wz - 0.93 ), vec3( xg, ${WIN.y1.toFixed(3)}, wz + 0.93 ), vec3( xg, ${WIN.y0.toFixed(3)}, wz + 0.93 ) );
  return tOutside * e;
}
`;

// per-vertex roughness and metalness multipliers (attribute aRM), so many painted parts share one material
const RM_VERT_PARS = 'attribute vec2 aRM; varying vec2 vRM;\n';
const RM_CHUNKS = { roughnessmap_fragment: '#include <roughnessmap_fragment>\nroughnessFactor *= vRM.x;', metalnessmap_fragment: '#include <metalnessmap_fragment>\nmetalnessFactor *= vRM.y;' };
// mat3 of a direction from view space to the train frame
const TO_TRAIN = 'normalize( mat3( tInv ) * inverseTransformDirection( VEC, viewMatrix ) )';

// Patch a stock MeshStandard / MeshPhysical / MeshBasic material for the inside of the train.
//   kd, ks: strip diffuse and specular gain; spill: platform light through doors and windows;
//   glass: premultiplied glass output (map = print, its alpha = coverage); emit: a strip diffuser (MeshBasic);
//   pane: rounded-corner mask from the per-instance attribute iSize (w, h, r) for instanced panes.
export const interiorMats = new Set();
export function patchInterior(mat, o = {}) {
  o = { kd: 1, ks: 1, spill: true, ...o };
  mat.userData.aqua = { train: true, ...o };
  const key = 'train:' + [o.kd, o.ks, o.spill ? 1 : 0, o.glass ? 1 : 0, o.emit ? 1 : 0, o.pane ? 1 : 0, o.rm ? 1 : 0, o.extraKey || ''].join('|') + JSON.stringify(TDEF);
  mat.onBeforeCompile = (sh) => {
    for (const k of Object.keys(TU)) sh.uniforms[k] = TU[k];
    if (o.uniforms) Object.assign(sh.uniforms, o.uniforms);
    sh.defines = { ...(sh.defines || {}), ...TDEF };
    let vs = sh.vertexShader, fs = sh.fragmentShader;
    vs = vs.replace('#include <common>', '#include <common>\n' + VERT_PARS + (o.pane ? 'attribute vec3 iSize; varying vec3 vSize; varying vec2 vPUv;\n' : '') + (o.rm ? RM_VERT_PARS : ''));
    vs = vs.replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT_MAIN + (o.pane ? 'vSize = iSize; vPUv = uv;\n' : '') + (o.rm ? 'vRM = aRM;\n' : ''));
    fs = fs.replace('#include <common>', '#include <common>\n' + COMMON_PARS + (o.pane ? 'varying vec3 vSize; varying vec2 vPUv;\n' : '') + (o.rm ? 'varying vec2 vRM;\n' : ''));
    if (o.rm) for (const [k, v] of Object.entries(RM_CHUNKS)) fs = fs.replace(`#include <${k}>`, v);
    const lit = fs.includes('#include <lights_fragment_begin>');
    if (o.pane) fs = fs.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      { vec2 hs = vSize.xy * 0.5, q = abs( ( vPUv - 0.5 ) * vSize.xy ) - hs + vSize.z; if ( length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) - vSize.z > 0.0 ) discard; }`);
    if (lit) {
      fs = fs.replace('#include <envmap_physical_pars_fragment>', ENV_PARS);
      fs = fs.replace('void main() {', LIT_PARS + (o.glass ? 'uniform float tGlassA, tGlassRefl;\n' : '') + '\nvoid main() {');
      const aniso = `
        #ifdef USE_ANISOTROPY
          vec3 tT = ${TO_TRAIN.replace('VEC', 'material.anisotropyT')}, tB = ${TO_TRAIN.replace('VEC', 'material.anisotropyB')}; float tAT = material.alphaT, tAB = pow2( material.roughness );
        #else
          vec3 tT = vec3( 1.0, 0.0, 0.0 ), tB = vec3( 0.0, 1.0, 0.0 ); float tAT = pow2( material.roughness ), tAB = tAT;
        #endif`;
      fs = fs.replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>
        vec3 tN = ${TO_TRAIN.replace('VEC', 'geometryNormal')};
        vec3 tV = normalize( ( tInv * vec4( cameraPosition, 1.0 ) ).xyz - vTL );
        ${aniso}
        tStrips( vTL, tN, tV, material, reflectedLight, ${(+o.kd).toFixed(3)}, ${(+o.ks).toFixed(3)}, tT, tB, tAT, tAB );
        ${o.spill ? 'reflectedLight.directDiffuse += tSpill( vTL, tN ) * BRDF_Lambert( material.diffuseColor );' : ''}`);
      fs = fs.replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        { float o = mix( 1.0, tOccNow, 0.8 ); irradiance *= o; iblIrradiance *= o; }`);
      if (o.glass) {
        fs = fs.replace('#include <map_fragment>', '#ifdef USE_MAP\n vec4 tDec = texture2D( map, vMapUv ); float tDecA = tDec.a; diffuseColor.rgb = tDec.rgb;\n#else\n float tDecA = 0.0;\n#endif\n diffuseColor.rgb *= tDecA;');
        fs = fs.replace('#include <opaque_fragment>', `
          float tF = pow( 1.0 - saturate( dot( normal, geometryViewDir ) ), 5.0 );
          float tA = 1.0 - ( 1.0 - tGlassA ) * ( 1.0 - mix( 0.04, 1.0, tF ) ); tA = mix( tA, 0.96, tDecA );
          gl_FragColor = vec4( outgoingLight * mix( tGlassRefl, 1.0, tDecA ), tA );`);
        fs = fs.replace('#include <premultiplied_alpha_fragment>', '');
      }
    }
    if (o.emit) {
      fs = fs.replace('#include <color_fragment>', `#include <color_fragment>
        { float k = tCarIdx( vTL.z ); vec3 x = tLocal( vTL, k ); vec4 S = tStrip[ int( k ) ];
          float sec = clamp( floor( ( x.z - S.x ) / ( ( S.y - S.x ) / tLvlSize.x ) ), 0.0, tLvlSize.x - 1.0 );
          float lv = tLevel( sec, k * 2.0 + ( x.x > 0.0 ? 1.0 : 0.0 ) );
          diffuseColor.rgb *= lv * tGain * tEmit * tColor; }`);
      fs = fs.replace('void main() {', 'uniform float tGain, tEmit; uniform vec3 tColor;\nvoid main() {');
    }
    sh.vertexShader = vs; sh.fragmentShader = fs;
  };
  mat.customProgramCacheKey = () => key;
  if (o.glass) { mat.transparent = true; mat.premultipliedAlpha = true; mat.depthWrite = false; }
  interiorMats.add(mat);
  return mat;
}

// Exterior: the kit's patch (station strips, box-projected station environment) plus three's anisotropic IBL, which
// the kit's environment code leaves out, and an optional rounded-corner mask for instanced panes.
const ANISO_IBL = /* glsl */`
#if defined( USE_ENVMAP ) && defined( USE_ANISOTROPY )
vec3 getIBLAnisotropyRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness, const in vec3 bitangent, const in float anisotropy ) {
  #ifdef ENVMAP_TYPE_CUBE_UV
  vec3 bentNormal = cross( bitangent, viewDir ); bentNormal = normalize( cross( bentNormal, bitangent ) );
  bentNormal = normalize( mix( bentNormal, normal, pow2( pow2( 1.0 - anisotropy * ( 1.0 - roughness ) ) ) ) );
  return getIBLRadiance( viewDir, bentNormal, roughness );
  #else
  return vec3( 0.0 );
  #endif
}
#endif
`;
export function patchExterior(mat, o = {}) {
  const pane = !!o.pane, rm = !!o.rm;
  const p = { strips: 1, spec: 1, env: true, ...o, extraKey: 'trainExt' + (pane ? 'P' : '') + (rm ? 'R' : '') + (o.extraKey || ''),
    fragPars: ANISO_IBL + (pane ? 'varying vec3 vSize; varying vec2 vPUv;\n' : '') + (rm ? 'varying vec2 vRM;\n' : ''),
    vertPars: (pane ? 'attribute vec3 iSize; varying vec3 vSize; varying vec2 vPUv;\n' : '') + (rm ? RM_VERT_PARS : ''),
    vertMain: (pane ? 'vSize = iSize; vPUv = uv;\n' : '') + (rm ? 'vRM = aRM;\n' : '') };
  p.chunks = { ...(rm ? RM_CHUNKS : {}) };
  if (pane) p.chunks.clipping_planes_fragment = `#include <clipping_planes_fragment>
      { vec2 hs = vSize.xy * 0.5, q = abs( ( vPUv - 0.5 ) * vSize.xy ) - hs + vSize.z; if ( length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) - vSize.z > 0.0 ) discard; }`;
  delete p.pane; delete p.rm;
  patchMaterial(mat, KIT, p);
  return mat;
}

// ------------------------------------------------------------------ the interior's own environment
// Rendered from the middle of the middle car with everything but the train's interior hidden (outside = black, as in
// the tunnel), a few times so the bounce lights itself. Interior materials get it as their envMap.
export function captureInterior(renderer, scene, train, { size = 512, bounces = 2, hide = [] } = {}) {
  const cubeRT = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType });
  const cc = new THREE.CubeCamera(0.03, 60, cubeRT);
  train.group.updateMatrixWorld(true);
  const probeL = TU.tProbe.value, pos = new THREE.Vector3(TX + probeL.x, probeL.y, CAR_Z[Math.floor(N_CARS / 2)] + probeL.z).applyMatrix4(train.group.matrixWorld);
  cc.position.copy(pos); cc.updateMatrixWorld(true); for (const c of cc.children) c.layers.mask = 0xffffffff;
  const pm = new THREE.PMREMGenerator(renderer);
  const vis = []; for (const o of [...hide, ...train.outsideParts]) { vis.push([o, o.visible]); o.visible = false; }
  const bg = scene.background, envS = scene.environment; scene.background = null; scene.environment = null;
  const saveE = TU.tEmit.value, saveK = KU.aquaGain.value; TU.tEmit.value = 0.6; KU.aquaGain.value = 0; train.syncUniforms();
  let env = null;
  for (let b = 0; b < bounces; b++) {
    cc.update(renderer, scene);
    const next = pm.fromCubemap(cubeRT.texture);
    for (const m of (train.interiorList || interiorMats)) if (m.isMeshStandardMaterial && !m.userData.noEnv) m.envMap = next.texture;
    if (env && env !== train.placeholderEnv) env.dispose();
    env = next;
  }
  for (const [o, v] of vis) o.visible = v;
  scene.background = bg; scene.environment = envS; TU.tEmit.value = saveE; KU.aquaGain.value = saveK;
  cubeRT.dispose(); pm.dispose();
  TU.tEnvGain.value = 1; train.envLevel = train.lights.average();
  return env;
}
// a black environment of the same size, so materials compile once with an envMap and swapping it never recompiles
export function placeholderEnv(renderer, size = 512) {
  const cubeRT = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType });
  const cc = new THREE.CubeCamera(0.1, 1, cubeRT); const s = new THREE.Scene(); s.background = new THREE.Color(0x0a0a0a);
  cc.update(renderer, s); const pm = new THREE.PMREMGenerator(renderer); const env = pm.fromCubemap(cubeRT.texture); cubeRT.dispose(); pm.dispose();
  return env;
}
