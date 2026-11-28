// Shared shading for the Aqua Line kit.
//
// Strip lights: the hall is lit by long lines of LED strip. Instead of one three.js light per strip, every
// lit material gets an analytic term: each strip is a horizontal, downward-facing Lambertian line emitter;
// its irradiance at a point is integrated in closed form (horizon-clipped), and a matching specular term
// takes the fraction of the GGX lobe that the strip covers (1D marginal of GGX across the strip).
// Each strip's level (0..1) is read from a small data texture: one texel per strip or per section of a
// continuous row. Writing that texture is how sections are switched off, dimmed or flickered.
// Ordinary three.js lights (torch, muzzle flashes) still add on top through the stock light loop.
//
// Also here: box-projected environment reflections (the cube capture is corrected to the hall's box),
// glass output (premultiplied, Fresnel-weighted opacity), emitter levels, capsule occlusion, and the
// patcher that installs all of this into stock MeshStandard / MeshBasic materials through onBeforeCompile.
import * as THREE from 'three';

// Skip the lighting maths for lights that are switched off (intensity 0), so a fixed pool of lights costs
// little while unused. Same idea as the game's gfx.js; applied once even if both are loaded.
{
  const call = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  const ch = THREE.ShaderChunk.lights_fragment_begin;
  if (!ch.includes('if ( directLight.visible ) { ' + call)) THREE.ShaderChunk.lights_fragment_begin = ch.split(call).join('if ( directLight.visible ) { ' + call + ' }');
}

export const LAYER_NOMIRROR = 1; // objects only on this layer are left out of the floor mirror

// ------------------------------------------------------------------------------------------------
// One set of uniforms is shared by every patched material in the scene (station, zombies, weapons, train,
// effects). Each station keeps its own strip layout and level texture and copies them in when it becomes
// the active station (StripLights.activate). The shader layout is fixed (one across row + four along rows),
// so moving between stations of different themes never recompiles anything.
export const DEFINES = { AQUA_ACROSS: 1, AQUA_ALONG: 4 };
const NOCC = 16; // capsule occluders: station furniture plus the nearest zombies
export const U = {
  aquaOrigin: { value: new THREE.Vector3() }, // world position of the active station's kit frame (shading is done in that frame)
  aquaStripTex: { value: null }, aquaStripTexSize: { value: new THREE.Vector2(1, 1) },
  aquaStripColor: { value: new THREE.Color(1, 1, 1) }, aquaGain: { value: 0 }, aquaEmitGain: { value: 1 }, aquaStripW: { value: 0.05 },
  aquaKd: { value: 3 }, aquaKs: { value: 1 },
  aquaAcross: { value: new THREE.Vector4() }, aquaAcrossB: { value: new THREE.Vector4(1, 0, 0, 0) }, aquaAcrossC: { value: new THREE.Vector4() },
  aquaAlong: { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 1e5, -1e5)) }, aquaAlongB: { value: Array.from({ length: 4 }, () => new THREE.Vector4(1, 0, 0, 0)) },
  // environment box projection
  aquaProbe: { value: new THREE.Vector3() }, aquaBoxMin: { value: new THREE.Vector3() }, aquaBoxMax: { value: new THREE.Vector3() }, aquaBoxOn: { value: 0 },
  // floor mirror (filled in by FloorMirror)
  aquaMirror: { value: null }, aquaMirrorDepth: { value: null }, aquaMirrorMatrix: { value: new THREE.Matrix4() }, aquaMirrorProjInv: { value: new THREE.Matrix4() }, aquaMirrorCamPos: { value: new THREE.Vector3() }, aquaMirrorOn: { value: 0 },
  aquaMirrorBlur: { value: 0.13 }, aquaMirrorStreak: { value: 0.45 }, aquaMirrorGain: { value: 1.35 }, aquaMirrorDistort: { value: 2.0 },
  // capsule occluders (soft contact shadows on the floor): A.xyz + radius, B.xyz + strength, in the kit frame
  aquaOccA: { value: Array.from({ length: NOCC }, () => new THREE.Vector4()) }, aquaOccB: { value: Array.from({ length: NOCC }, () => new THREE.Vector4()) }, aquaOccN: { value: 0 },
  aquaVoidAmb: { value: new THREE.Color(0.012, 0.013, 0.015) }, aquaSpill: { value: 0.45 }, aquaVMFill: { value: new THREE.Color(0, 0, 0) }, aqRip: { value: Array.from({ length: 12 }, () => new THREE.Vector4()) }, aqTime: { value: 0 },
  aquaGlassSee: { value: 0 }, // 1 while the eye is inside a lit train car: the platform glass a metre away is see-through from there
  aquaGlassSpec: { value: new THREE.Vector3(0.16, 0.025, 0.22) }, // the ordinary lights' highlight on glass: least roughness, gain, ceiling (GLASS_PHYSICAL)
  aquaGlassRefl: { value: 2.0 }, // tinted door glass carries a reflective coating: about twice plain glass (aquaVMFill: fill on the gun and hands in the dark, torch spill and emergency light)
};

// The strip-light layout of one station: geometry of the rows, the level texture.
// Across strips use two texture rows (left half, right half of the hall), so each half can die on its own.
export class StripLights {
  constructor(theme, { z0, z1 }) {
    const P = theme.platform, C = theme.ceiling, S = C.strips, half = P.width / 2;
    this.z0 = z0; this.z1 = z1; this.theme = theme; this.U = U; this.defines = DEFINES;
    this.across = null; this.along = [];
    const y = P.ceiling - 0.006;
    if (S.dir === 'across') {
      const zStart = z0 + S.pitch / 2, count = Math.floor((z1 - zStart) / S.pitch) + 1;
      // lanes: with stagger, strip k sits in lane A on one half and lane B on the other, alternating along the hall
      const lanes = S.lanes || [S.span, S.span];
      this.across = { xi: S.span[0], xo: S.span[1], y, zStart, pitch: S.pitch, count, rowL: 0, rowR: 1, lanes };
    } else {
      for (const x of S.rows) this.along.push({ x, y, zStart: z0, zEnd: z1, section: S.pitch, count: Math.ceil((z1 - z0) / S.pitch), kind: 'main' });
    }
    if (C.cove) for (const s of [-1, 1]) this.along.push({ x: s * (half - 0.07), y: theme.psd.fasciaTop + 0.015, zStart: z0, zEnd: z1, section: theme.psd.bay, count: Math.ceil((z1 - z0) / theme.psd.bay), kind: 'cove', side: s });
    if (this.along.length > DEFINES.AQUA_ALONG) this.along.length = DEFINES.AQUA_ALONG;
    let row = 2; for (const r of this.along) r.row = row++;
    this.rows = row;
    const width = Math.max(this.across ? this.across.count : 1, ...this.along.map((r) => r.count), 1);
    this.data = new Uint8Array(width * this.rows * 4).fill(255);
    this.tex = new THREE.DataTexture(this.data, width, this.rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.tex.magFilter = THREE.LinearFilter; this.tex.minFilter = THREE.LinearFilter; this.tex.generateMipmaps = false;
    this.tex.wrapS = this.tex.wrapT = THREE.ClampToEdgeWrapping; this.tex.needsUpdate = true;
    this.width = width;
    this.color = new THREE.Color(theme.light.color);
    this.box = { min: new THREE.Vector3(-half, 0, z0 - 40), max: new THREE.Vector3(half, P.ceiling + 0.2, z1 + 40) };
    this.probe = new THREE.Vector3(); this.boxOn = 0;
    this.occ = []; this.gain = 1;
    this.origin = new THREE.Vector3();
  }
  // make this station's layout the one every material reads
  activate() {
    const L = this.theme.light, A = this.across, S = this.theme.ceiling.strips;
    U.aquaStripTex.value = this.tex; U.aquaStripTexSize.value.set(this.width, this.rows);
    U.aquaStripColor.value.copy(this.color); U.aquaStripW.value = S.width; U.aquaGain.value = this.gain;
    if (A) { U.aquaAcross.value.set(A.xi, A.xo, A.y, A.zStart); U.aquaAcrossB.value.set(A.pitch, A.count, L.radiance, A.rowL); U.aquaAcrossC.value.set(A.lanes[0][0], A.lanes[0][1], A.lanes[1][0], A.lanes[1][1]); }
    else { U.aquaAcrossB.value.set(1, 0, 0, 0); }
    for (let i = 0; i < 4; i++) {
      const r = this.along[i];
      if (r) { U.aquaAlong.value[i].set(r.x, r.y, r.zStart, r.zEnd); U.aquaAlongB.value[i].set(r.section, r.count, r.kind === 'cove' ? L.cove : L.radiance, r.row); }
      else { U.aquaAlong.value[i].set(0, 0, 1e5, -1e5); U.aquaAlongB.value[i].set(1, 0, 0, 0); }
    }
    U.aquaBoxMin.value.copy(this.box.min); U.aquaBoxMax.value.copy(this.box.max); U.aquaProbe.value.copy(this.probe); U.aquaBoxOn.value = this.boxOn;
    U.aquaOrigin.value.copy(this.origin);
    this.writeOccluders([]);
    StripLights.active = this;
  }
  get isActive() { return StripLights.active === this; }
  // level of one strip (across: row 0 left half, row 1 right half) or one section (along rows); v in 0..1
  set(row, i, v) { if (i < 0 || i >= this.width) return; this.data[(row * this.width + i) * 4] = Math.max(0, Math.min(255, Math.round(v * 255))); this.dirty = true; }
  get(row, i) { return this.data[(row * this.width + i) * 4] / 255; }
  fill(v) { for (let r = 0; r < this.rows; r++) for (let i = 0; i < this.width; i++) this.set(r, i, v); }
  commit() { if (this.dirty) { this.tex.needsUpdate = true; this.dirty = false; } }
  // fixed capsule occluders (benches, cabinets), in the kit frame
  addOccluder(a, b, r, k = 0.7) { if (this.occ.length >= NOCC) return -1; this.occ.push([a.clone(), b.clone(), r, k]); if (this.isActive) this.writeOccluders([]); return this.occ.length - 1; }
  // fixed occluders plus moving ones ([[a, b, r, k], ...], kit frame) for this frame
  writeOccluders(dyn) {
    let n = 0; const A = U.aquaOccA.value, B = U.aquaOccB.value;
    for (const list of [this.occ, dyn]) for (const [a, b, r, k] of list) { if (n >= NOCC) break; A[n].set(a.x, a.y, a.z, r); B[n].set(b.x, b.y, b.z, k); n++; }
    U.aquaOccN.value = n;
  }
}

// ------------------------------------------------------------------------------------------------
// GLSL
const VERT_PARS = /* glsl */`varying vec3 vAquaWorld; uniform vec3 aquaOrigin;\n`;
const VERT_MAIN = /* glsl */`
{ vec4 aqWP = vec4( transformed, 1.0 );
  #ifdef USE_BATCHING
  aqWP = batchingMatrix * aqWP;
  #endif
  #ifdef USE_INSTANCING
  aqWP = instanceMatrix * aqWP;
  #endif
  vAquaWorld = ( modelMatrix * aqWP ).xyz - aquaOrigin; } // kit frame of the active station
`;

const STRIP_PARS = /* glsl */`
uniform sampler2D aquaStripTex; uniform vec2 aquaStripTexSize;
uniform vec3 aquaStripColor; uniform float aquaGain, aquaStripW, aquaKd, aquaKs;
uniform vec4 aquaAcross, aquaAcrossB, aquaAcrossC;
uniform vec4 aquaAlong[ AQUA_ALONG ]; uniform vec4 aquaAlongB[ AQUA_ALONG ];
float aqFetch( float slot, float row ) { return texelFetch( aquaStripTex, ivec2( int( slot ), int( row ) ), 0 ).r; }
float aqLerp( float z, float zStart, float section, float row ) { return texture( aquaStripTex, vec2( ( z - zStart ) / section / aquaStripTexSize.x, ( row + 0.5 ) / aquaStripTexSize.y ) ).r; }
// lane of across strip k on the right (side 1) or left (side 0) half: alternating A/B along the hall
vec2 aqLane( float k, float side ) { return mod( k + side, 2.0 ) < 0.5 ? aquaAcrossC.xy : aquaAcrossC.zw; }

// Irradiance at x (normal n) from a horizontal, downward-facing Lambertian line A..B, per unit (radiance x width).
// E = H * integral (n.r) / |r|^4 ds over the part of the line above the surface's horizon.
float aqLineIrr( vec3 x, vec3 n, vec3 A, vec3 B ) {
  vec3 d = B - A; float len = length( d ); d /= len;
  vec3 L0 = A - x; float tc = - dot( L0, d );
  vec3 h = L0 + tc * d; float H = h.y; if ( H <= 0.0 ) return 0.0;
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
// The same with a little wrap (skin, AQUA_WRAP defined): light reaches a short way past the terminator, as through
// skin, so a face turned from the strips is not black. Wrapped against the strip's nearest point, never below the exact term.
float aqIrrW( vec3 x, vec3 n, vec3 A, vec3 B ) {
  float e = aqLineIrr( x, n, A, B );
  #ifdef AQUA_WRAP
  vec3 ab = B - A; vec3 l = normalize( A + ab * clamp( dot( x - A, ab ) / max( dot( ab, ab ), 1e-6 ), 0.0, 1.0 ) - x );
  e = max( e, aqLineIrr( x, l, A, B ) * saturate( ( dot( n, l ) + AQUA_WRAP ) / ( 1.0 + AQUA_WRAP ) ) );
  #endif
  return e;
}
// Fraction of a GGX lobe (alpha = roughness^2) around reflection ray R that a thin strip A..B of width w covers.
// Uses the closest point of the strip to the ray and the GGX slope distribution marginalised across the strip.
float aqLineSpec( vec3 x, vec3 R, vec3 A, vec3 B, float w, float alpha, out float tRep ) {
  vec3 L0 = A - x, Ld = B - A;
  float RoLd = dot( R, Ld ), LdLd = dot( Ld, Ld );
  float t = clamp( ( dot( R, L0 ) * RoLd - dot( L0, Ld ) ) / max( LdLd - RoLd * RoLd, 1e-6 ), 0.0, 1.0 ); tRep = t;
  vec3 Lp = L0 + t * Ld; float dist = length( Lp );
  if ( Lp.y <= 0.0 ) return 0.0;
  vec3 Ln = Lp / dist;
  float ang = sqrt( max( 2.0 - 2.0 * dot( Ln, R ), 0.0 ) ); // chord ~ angle where it matters
  float hw = 0.5 * w * Ln.y / dist;
  float m0 = 0.5 * ( ang - hw ), m1 = 0.5 * ( ang + hw ), a2 = alpha * alpha + 1e-6;
  return max( 0.5 * ( m1 * inversesqrt( a2 + m1 * m1 ) - m0 * inversesqrt( a2 + m0 * m0 ) ), 0.0 );
}
// Adds the strips' diffuse and specular light. x, n, v in the kit frame.
void aquaStrips( vec3 x, vec3 n, vec3 v, const in PhysicalMaterial material, inout ReflectedLight rl, float kDiff, float kSpec, float occ ) {
  if ( aquaGain <= 0.0 ) return;
  kSpec *= aquaKs;
  vec3 R = reflect( - v, n );
  float alpha = material.roughness * material.roughness;
  float w = aquaStripW;
  float dsum = 0.0, ssum = 0.0;
  {
    float xi = aquaAcross.x, xo = aquaAcross.y, y = aquaAcross.z, z0 = aquaAcross.w;
    float pitch = aquaAcrossB.x, cnt = aquaAcrossB.y, Lrad = aquaAcrossB.z, row = aquaAcrossB.w;
    if ( kDiff > 0.0 && cnt > 0.0 ) {
      // diffuse: each strip as one line across the hall (the staggered halves average out at this scale)
      float kc = floor( ( x.z - z0 ) / pitch + 0.5 );
      for ( int j = -5; j <= 5; j ++ ) {
        if ( float( abs( j ) ) > aquaKd ) continue;
        float k = kc + float( j ); if ( k < 0.0 || k >= cnt ) continue;
        float lvl = 0.5 * ( aqFetch( k, row ) + aqFetch( k, row + 1.0 ) ); if ( lvl <= 0.0 ) continue;
        float zs = z0 + k * pitch;
        dsum += lvl * Lrad * w * aqIrrW( x, n, vec3( - xo, y, zs ), vec3( xo, y, zs ) );
      }
    }
    if ( kSpec > 0.0 && cnt > 0.0 && R.y > 0.015 ) {
      // highlights: the real segments, around where the reflected ray meets the ceiling
      float zh = x.z + R.z * ( y - x.y ) / R.y; float kh = floor( ( zh - z0 ) / pitch + 0.5 ); float tr;
      for ( int j = -1; j <= 1; j ++ ) {
        float k = kh + float( j ); if ( k < 0.0 || k >= cnt ) continue;
        float zs = z0 + k * pitch;
        float lL = aqFetch( k, row ), lR = aqFetch( k, row + 1.0 );
        vec2 a = aqLane( k, 0.0 ), b = aqLane( k, 1.0 );
        if ( lL > 0.0 ) ssum += lL * Lrad * aqLineSpec( x, R, vec3( - a.y, y, zs ), vec3( - a.x, y, zs ), w, alpha, tr );
        if ( lR > 0.0 ) ssum += lR * Lrad * aqLineSpec( x, R, vec3( b.x, y, zs ), vec3( b.y, y, zs ), w, alpha, tr );
      }
    }
  }
  for ( int i = 0; i < AQUA_ALONG; i ++ ) {
    vec4 a = aquaAlong[ i ], b = aquaAlongB[ i ];
    float za = max( a.z, x.z - 30.0 ), zb = min( a.w, x.z + 30.0 ); if ( zb <= za + 0.01 ) continue;
    vec3 A = vec3( a.x, a.y, za ), B = vec3( a.x, a.y, zb );
    if ( kDiff > 0.0 ) dsum += aqLerp( clamp( x.z, a.z, a.w ), a.z, b.x, b.w ) * b.z * w * aqIrrW( x, n, A, B );
    if ( kSpec > 0.0 ) { float tr; float f = aqLineSpec( x, R, A, B, w, alpha, tr ); if ( f > 0.0 ) ssum += aqLerp( mix( za, zb, tr ), a.z, b.x, b.w ) * b.z * f; }
  }
  vec3 col = aquaStripColor * aquaGain;
  rl.directDiffuse += dsum * occ * kDiff * col * BRDF_Lambert( material.diffuseColor );
  if ( kSpec > 0.0 ) rl.directSpecular += ssum * kSpec * col * EnvironmentBRDF( n, v, material.specularColor, material.specularF90, material.roughness );
}
`;

const OCC_PARS = /* glsl */`
uniform vec4 aquaOccA[ 16 ]; uniform vec4 aquaOccB[ 16 ]; uniform int aquaOccN;
float aquaOcclusion( vec3 x, vec3 n ) {
  float occ = 1.0;
  for ( int i = 0; i < 16; i ++ ) {
    if ( i >= aquaOccN ) break;
    vec3 a = aquaOccA[ i ].xyz, b = aquaOccB[ i ].xyz; float r = aquaOccA[ i ].w, k = aquaOccB[ i ].w;
    vec3 ab = b - a; float t = clamp( dot( x - a, ab ) / max( dot( ab, ab ), 1e-6 ), 0.0, 1.0 );
    vec3 d = a + ab * t - x; float l2 = max( dot( d, d ), 1e-4 );
    float c = max( dot( n, d * inversesqrt( l2 ) ), 0.0 );
    occ *= 1.0 - k * c * clamp( r * r / l2, 0.0, 1.0 );
  }
  return occ;
}
`;

// Replacement for envmap_physical_pars_fragment: box projection of the reflection vector (box = 1) and a
// per-material gain K (three ignores a material's envMapIntensity when scene.environment is used).
const ENV_PARS = (box, K) => /* glsl */`
#ifdef USE_ENVMAP
uniform vec3 aquaProbe, aquaBoxMin, aquaBoxMax; uniform float aquaBoxOn;
vec3 aquaBoxDir( vec3 dirW ) {
  vec3 p = vAquaWorld;
  if ( ${box ? 'false' : 'true'} || aquaBoxOn < 0.5 || any( lessThan( p, aquaBoxMin - 0.05 ) ) || any( greaterThan( p, aquaBoxMax + 0.05 ) ) ) return dirW;
  vec3 inv = 1.0 / dirW;
  vec3 tf = max( ( aquaBoxMax - p ) * inv, ( aquaBoxMin - p ) * inv );
  float t = min( min( tf.x, tf.y ), tf.z );
  return normalize( p + dirW * t - aquaProbe );
}
vec3 getIBLIrradiance( const in vec3 normal ) {
  #ifdef ENVMAP_TYPE_CUBE_UV
  vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );
  vec4 envMapColor = textureCubeUV( envMap, envMapRotation * worldNormal, 1.0 );
  return PI * envMapColor.rgb * envMapIntensity * ${K.toFixed(4)};
  #else
  return vec3( 0.0 );
  #endif
}
vec3 getIBLRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {
  #ifdef ENVMAP_TYPE_CUBE_UV
  vec3 reflectVec = reflect( - viewDir, normal );
  reflectVec = normalize( mix( reflectVec, normal, roughness * roughness ) );
  reflectVec = aquaBoxDir( inverseTransformDirection( reflectVec, viewMatrix ) );
  vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );
  return envMapColor.rgb * envMapIntensity * ${K.toFixed(4)};
  #else
  return vec3( 0.0 );
  #endif
}
#endif
`;

const MIRROR_PARS = /* glsl */`
uniform sampler2D aquaMirror, aquaMirrorDepth; uniform mat4 aquaMirrorMatrix, aquaMirrorProjInv; uniform vec3 aquaMirrorCamPos;
uniform float aquaMirrorOn, aquaMirrorBlur, aquaMirrorStreak, aquaMirrorDistort, aquaMirrorGain;
// Planar reflection of the hall, sampled where this floor point mirrors. The blur grows with the distance from the floor
// to what is reflected (sharp where a column meets the floor, soft for the strips 3 m up) and with roughness, and is
// stretched towards the viewer, more so at grazing angles, the way polished stone smears light.
vec3 aquaMirrorRadiance( vec3 nW, float rough, float NoV, vec3 fallback ) {
  if ( aquaMirrorOn < 0.5 ) return fallback;
  vec4 c = aquaMirrorMatrix * vec4( vAquaWorld + aquaOrigin + vec3( nW.x, 0.0, nW.z ) * aquaMirrorDistort, 1.0 );
  vec2 uv = c.xy / c.w;
  vec2 ts = vec2( textureSize( aquaMirror, 0 ) );
  float d = texture( aquaMirrorDepth, uv ).r;
  vec4 vp = aquaMirrorProjInv * vec4( uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0 );
  float dHit = length( vp.xyz / vp.w ), dFloor = length( vAquaWorld + aquaOrigin - aquaMirrorCamPos );
  float dObj = clamp( dHit - dFloor, 0.0, 40.0 );
  float px = aquaMirrorBlur * rough * dObj / max( dHit, 0.1 ) * ts.y;    // blur footprint in mirror texels
  float lod = clamp( log2( max( px, 1.0 ) ), 0.0, 6.0 );
  float st = px * aquaMirrorStreak * ( 0.5 + 2.0 * ( 1.0 - NoV ) ) / ts.y;
  vec3 s = textureLod( aquaMirror, uv, lod ).rgb * 0.28;
  s += ( textureLod( aquaMirror, uv + vec2( 0.0, st * 0.5 ), lod ).rgb + textureLod( aquaMirror, uv - vec2( 0.0, st * 0.5 ), lod ).rgb ) * 0.22;
  s += ( textureLod( aquaMirror, uv + vec2( 0.0, st ), lod + 0.5 ).rgb + textureLod( aquaMirror, uv - vec2( 0.0, st ), lod + 0.5 ).rgb ) * 0.14;
  vec2 e = min( uv, 1.0 - uv ); float edge = smoothstep( 0.0, 0.02, min( e.x, e.y ) );
  return mix( fallback, s * aquaMirrorGain, edge ); // gain: sealed, polished stone is a little more mirror-like than F0 = 0.04
}
`;

// The stock physical lighting with the diffuse of the ordinary lights (torch, muzzle flashes) wrapped by AQUA_WRAP;
// their specular, sheen and clearcoat keep the exact N.L.
const WRAP_DIFFUSE = 'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );';
if (!THREE.ShaderChunk.lights_physical_pars_fragment.includes(WRAP_DIFFUSE)) console.warn('aqua wrap: three.js lights_physical_pars_fragment changed; skin wrap is strips only');
const WRAP_PHYSICAL = THREE.ShaderChunk.lights_physical_pars_fragment.replace(WRAP_DIFFUSE,
  'reflectedLight.directDiffuse += saturate( ( dot( geometryNormal, directLight.direction ) + AQUA_WRAP ) / ( 1.0 + AQUA_WRAP ) ) * directLight.color * BRDF_Lambert( material.diffuseColor );');

// Glass: the ordinary lights' highlight (the torch above all, which sits at the eye, so its reflection lands where the
// player looks) as a soft glow, not a pin-sharp point blown out into a hard white square: a broader lobe, then
// compressed towards a ceiling. The strips' own reflections (aquaStrips) and the environment are unchanged.
const GLASS_SPEC = 'reflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );';
if (!THREE.ShaderChunk.lights_physical_pars_fragment.includes(GLASS_SPEC)) console.warn('aqua glass: three.js lights_physical_pars_fragment changed; the torch on glass is not softened');
const GLASS_PHYSICAL = 'uniform vec3 aquaGlassSpec;\n' + THREE.ShaderChunk.lights_physical_pars_fragment.replace(GLASS_SPEC,
  '{ PhysicalMaterial aqM = material; aqM.roughness = max( material.roughness, aquaGlassSpec.x ); vec3 aqS = irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, aqM ) * aquaGlassSpec.y; reflectedLight.directSpecular += aqS / ( 1.0 + aqS / aquaGlassSpec.z ); }');

// ------------------------------------------------------------------------------------------------
// The patcher. opts:
//   strips: diffuse gain of the strip light (0 = none), spec: specular gain (0 = none; specExpr: a GLSL expression instead),
//   env: box-project the environment, envK: environment gain (light and reflection), occ: capsule occlusion,
//   void: cheap spill light for the track void instead of the strip loops, cavity: [y0, depth] occlusion for baffle sides,
//   glass: premultiplied glass output (map = decals, uniforms.aquaGlassAlpha), emit: 'across' | 'cove' emitter level,
//   floor: { pars, map, rough, metal, normal } GLSL for the floor surface (see floor.js), mirror: use the floor mirror,
//   nmap: the strips and the mirror see the material's normal map (blood pools' raised rims), not just the surface's normal.
//   wrap: diffuse wrap w for skin, (N.L + w) / (1 + w), on the strips and the ordinary lights (specular unchanged).
export function patchMaterial(mat, lights, opts = {}) {
  const o = { strips: 1, spec: 1, env: true, ...opts };
  const key = 'aqua:' + [o.strips, o.spec, o.specExpr || '', o.env, o.occ, o.void, o.mirror, o.emit, o.emitRow, o.envK ?? 1, o.grainFade || 0, o.vmFill ? 1 : 0, o.water ? 1 : 0, o.mirror || 0, o.cavity ? o.cavity.join(',') : 0, o.floor ? o.floor.key : 0, o.glass ? 1 : 0, o.nmap ? 1 : 0, o.wrap || 0, o.extraKey || ''].join('|') + ':' + JSON.stringify(lights.defines);
  const U = lights.U;
  mat.userData.aqua = o;
  mat.onBeforeCompile = (sh) => {
    for (const k of Object.keys(U)) sh.uniforms[k] = U[k];
    if (o.uniforms) Object.assign(sh.uniforms, o.uniforms);
    sh.defines = { ...(sh.defines || {}), ...lights.defines };
    if (o.wrap) sh.defines.AQUA_WRAP = (+o.wrap).toFixed(3);
    let vs = sh.vertexShader, fs = sh.fragmentShader;
    vs = vs.replace('#include <common>', '#include <common>\n' + VERT_PARS + (o.vertPars || ''));
    vs = vs.replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT_MAIN + (o.vertMain || ''));
    let pars = 'varying vec3 vAquaWorld;\n';
    const lit = fs.includes('#include <lights_fragment_begin>');
    if (lit) {
      pars += STRIP_PARS + OCC_PARS + MIRROR_PARS;
      fs = fs.replace('#include <envmap_physical_pars_fragment>', ENV_PARS(o.env, o.envK ?? 1));
      if (o.wrap) fs = fs.replace('#include <lights_physical_pars_fragment>', WRAP_PHYSICAL);
      else if (o.glass) fs = fs.replace('#include <lights_physical_pars_fragment>', GLASS_PHYSICAL);
      // ENV_PARS uses vAquaWorld, which must be declared before it
      fs = fs.replace('#include <common>', '#include <common>\nvarying vec3 vAquaWorld; uniform vec3 aquaOrigin;\n');
      pars = pars.replace('varying vec3 vAquaWorld;\n', '');
    }
    if (o.floor) pars += o.floor.pars;
    if (o.glass) pars += 'uniform float aquaGlassAlpha; uniform float aquaGlassRefl; uniform float aquaGlassSee;\n';
    if (o.emit) pars += 'uniform sampler2D aquaStripTex; uniform vec2 aquaStripTexSize; uniform float aquaGain, aquaEmitGain; uniform vec4 aquaAcross, aquaAcrossB; uniform vec4 aquaAlong[ AQUA_ALONG ]; uniform vec4 aquaAlongB[ AQUA_ALONG ];\n';
    if (o.fragPars) pars += o.fragPars;
    fs = fs.replace('void main() {', pars + '\nvoid main() {');
    if (lit) {
      if (o.water) { // standing water: still, with rings spreading from where things walk, and a slow swell
        fs = fs.replace('void main() {', 'uniform vec4 aqRip[ 12 ]; uniform float aqTime;\nvoid main() {');
        fs = fs.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec2 g = vec2( 0.0 );
          for ( int i = 0; i < 12; i ++ ) { vec4 R = aqRip[ i ]; if ( R.w <= 0.0 ) continue; float age = aqTime - R.z; if ( age < 0.0 || age > 3.0 ) continue;
            vec2 d = vAquaWorld.xz - R.xy; float r = length( d ) + 1e-4, front = 0.55 * age; float env = exp( -2.2 * age ) * smoothstep( front + 0.4, front, r ) * smoothstep( 0.0, 0.12, r );
            g += d / r * cos( 24.0 * ( r - front ) ) * env * R.w; }
          g += vec2( sin( vAquaWorld.x * 1.7 + aqTime * 0.6 + vAquaWorld.z * 0.9 ), cos( vAquaWorld.z * 1.3 - aqTime * 0.5 ) ) * 0.004;
          normal = normalize( ( viewMatrix * vec4( normalize( vec3( - g.x * 0.3, 1.0, - g.y * 0.3 ) ), 0.0 ) ).xyz ); }`);
      }
      if (o.floor) {
        fs = fs.replace('#include <map_fragment>', o.floor.map);
        fs = fs.replace('#include <roughnessmap_fragment>', o.floor.rough);
        fs = fs.replace('#include <metalnessmap_fragment>', o.floor.metal);
        fs = fs.replace('#include <normal_fragment_maps>', o.floor.normal);
      }
      if (o.glass) {
        fs = fs.replace('#include <map_fragment>', '#ifdef USE_MAP\n vec4 aqDec = texture2D( map, vMapUv ); float aqDecA = aqDec.a; diffuseColor.rgb = aqDec.rgb;\n#else\n float aqDecA = 0.0;\n#endif\n diffuseColor.rgb *= aqDecA;');
        fs = fs.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix( roughnessFactor, 0.5, aqDecA );');
        fs = fs.replace('#include <opaque_fragment>', `
          float aqF = pow( 1.0 - saturate( dot( normal, geometryViewDir ) ), 5.0 );
          float aqA = 1.0 - ( 1.0 - aquaGlassAlpha ) * ( 1.0 - mix( 0.04, 1.0, aqF ) );
          aqA = mix( aqA, 1.0, aqDecA );
          float aqSee = aquaGlassSee * ( 1.0 - aqDecA ); // (smears stay)
          gl_FragColor = vec4( outgoingLight * mix( aquaGlassRefl, 1.0, aqDecA ) * ( 1.0 - 0.85 * aqSee ), aqA * ( 1.0 - 0.8 * aqSee ) );`);
        fs = fs.replace('#include <premultiplied_alpha_fragment>', '');
      }
      // strips + capsule occlusion after the stock direct lights
      const occ = o.occ ? 'aquaOcclusion( vAquaWorld, aqN )' : '1.0';
      fs = fs.replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>
        vec3 aqN = inverseTransformDirection( ${o.nmap ? 'normal' : 'geometryNormal'}, viewMatrix );
        vec3 aqV = normalize( cameraPosition - aquaOrigin - vAquaWorld );
        float aqOcc = ${occ};
        aquaStrips( vAquaWorld, aqN, aqV, material, reflectedLight, ${(+o.strips).toFixed(4)}, ${o.specExpr || (+o.spec).toFixed(4)}, aqOcc );`);
      let after = '';
      if (o.occ) after += 'irradiance *= aqOcc; iblIrradiance *= aqOcc;\n';
      if (o.vmFill) after += 'irradiance += aquaVMFill;\n';
      if (o.mirror === 'floor') after += 'if ( aqN.y > 0.9 && abs( vAquaWorld.y ) < 0.05 ) radiance = aquaMirrorRadiance( aqN, material.roughness, saturate( dot( aqN, aqV ) ), radiance ); // only where it lies on the floor\n';
      else if (o.mirror) after += o.floor ? 'radiance = mix( aquaMirrorRadiance( aqN, aqF.rough, saturate( dot( aqN, aqV ) ), radiance ), radiance, aqF.metal * 0.75 ); // the stone\'s own polish (three clamps material.roughness); steel inserts take the broad environment\n' : 'radiance = aquaMirrorRadiance( aqN, material.roughness, saturate( dot( aqN, aqV ) ), radiance );\n';
      // track void, seen only through the glass: a cheap spill term instead of the strip loops. Strongest on
      // faces turned to the platform, and it follows the level of the strips over the nearest stretch.
      if (o.void) after += `{ float sx = vAquaWorld.x < 0.0 ? -1.0 : 1.0; vec3 toP = normalize( vec3( - sx, 0.55, 0.0 ) );
        float lv = aquaAcrossB.y > 0.0 ? 0.5 * ( aqFetch( clamp( floor( ( vAquaWorld.z - aquaAcross.w ) / aquaAcrossB.x + 0.5 ), 0.0, aquaAcrossB.y - 1.0 ), aquaAcrossB.w ) + aqFetch( clamp( floor( ( vAquaWorld.z - aquaAcross.w ) / aquaAcrossB.x + 0.5 ), 0.0, aquaAcrossB.y - 1.0 ), aquaAcrossB.w + 1.0 ) )
          : aqLerp( vAquaWorld.z, aquaAlong[ 0 ].z, aquaAlongB[ 0 ].x, aquaAlongB[ 0 ].w );
        lv *= step( abs( vAquaWorld.z - 0.5 * ( aquaBoxMin.z + aquaBoxMax.z ) ), 0.5 * ( aquaBoxMax.z - aquaBoxMin.z ) - 38.0 ); // none beyond the station
        irradiance += aquaVoidAmb + aquaSpill * lv * aquaGain * aquaStripColor * ( 0.3 + 0.7 * saturate( dot( aqN, toP ) ) ); }\n`;
      // baffles: their sides face each other a hand-width apart, so they see little of the hall (env light and reflection)
      if (o.cavity) after += `{ float hy = clamp( ( vAquaWorld.y - ${o.cavity[0].toFixed(4)} ) / ${o.cavity[1].toFixed(4)}, 0.0, 1.0 ); float sd = 1.0 - abs( aqN.y ); float aqCav = mix( 1.0, mix( 0.42, 0.05, hy ), sd ); irradiance *= aqCav; iblIrradiance *= aqCav; radiance *= aqCav; }\n`;
      if (after) fs = fs.replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n' + after);
      if (o.vmFill) fs = fs.replace('void main() {', 'uniform vec3 aquaVMFill;\nvoid main() {');
      if (o.void) fs = fs.replace('void main() {', 'uniform vec3 aquaVoidAmb; uniform float aquaSpill;\n#ifndef USE_ENVMAP\nuniform vec3 aquaBoxMin, aquaBoxMax;\n#endif\nvoid main() {');
    }
    if (o.emit) {
      // emitter brightness follows the level texture: one strip (across) or a section (cove / along rows)
      const code = o.emit === 'across'
        ? 'float aqL = texelFetch( aquaStripTex, ivec2( int( clamp( floor( ( vAquaWorld.z - aquaAcross.w ) / aquaAcrossB.x + 0.5 ), 0.0, aquaAcrossB.y - 1.0 ) ), int( aquaAcrossB.w ) + ( vAquaWorld.x > 0.0 ? 1 : 0 ) ), 0 ).r;'
        : `float aqL = 0.0; { vec4 a = aquaAlong[ ${o.emitRow ?? 0} ], b = aquaAlongB[ ${o.emitRow ?? 0} ]; aqL = texture( aquaStripTex, vec2( ( vAquaWorld.z - a.z ) / b.x / aquaStripTexSize.x, ( b.w + 0.5 ) / aquaStripTexSize.y ) ).r; }`;
      fs = fs.replace('#include <color_fragment>', '#include <color_fragment>\n' + code + '\n diffuseColor.rgb *= aqL * aquaGain * aquaEmitGain;');
    }
    // coarse-grained stone: once a texel is smaller than a pixel the grains alias into static, so blend towards the
    // local average (a low mip, which keeps the large-scale mottling) as the pixel footprint grows
    if (o.grainFade) fs = fs.replace('#include <map_fragment>', `#ifdef USE_MAP
      vec4 sampledDiffuseColor = texture2D( map, vMapUv );
      { vec2 aqT = vMapUv * vec2( textureSize( map, 0 ) ); float aqFp = max( length( dFdx( aqT ) ), length( dFdy( aqT ) ) );
        sampledDiffuseColor = mix( sampledDiffuseColor, textureLod( map, vMapUv, 6.0 ), smoothstep( 2.5, 9.0, aqFp ) * ${(+o.grainFade).toFixed(3)} ); }
      diffuseColor *= sampledDiffuseColor;
      #endif`);
    if (o.chunks) for (const [k, v] of Object.entries(o.chunks)) fs = fs.replace(`#include <${k}>`, v);
    sh.vertexShader = vs; sh.fragmentShader = fs;
  };
  mat.customProgramCacheKey = () => key;
  if (o.glass) { mat.transparent = true; mat.premultipliedAlpha = true; mat.depthWrite = false; }
  return mat;
}

// Emissive strip material (unlit) whose brightness follows the level texture.
export function emitterMaterial(lights, color, radiance, emit, emitRow) {
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(radiance) });
  return patchMaterial(m, lights, { emit, emitRow, extraKey: ':' + emit + ':' + (emitRow ?? '') });
}
