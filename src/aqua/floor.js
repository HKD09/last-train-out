// The platform floor: one quad whose surface is worked out per pixel from the theme. Polished granite slabs
// (each with its own cut of the stone: rotation, offset, tone and a slight tilt that breaks reflections at
// the joints), fine joints, near-black polished bands, black borders at the column feet, flamed panels in
// front of each doorway, and the steel tactile path (guide bars, stud patches at doorways). It sits on a
// stock MeshStandardMaterial, so ordinary lights and shadows work on it; the floor mirror replaces its
// indirect specular, which three's environment BRDF then weights by angle (Fresnel) and roughness.
import * as THREE from 'three';
import { patchMaterial, LAYER_NOMIRROR } from './shading.js';
import { bakeSurface, SURF_GRANITE, hexU } from './bake.js';

const PARS = /* glsl */`
uniform sampler2D fGran, fGranN, fGranO;
uniform vec4 fGeo;   // half width, slab across, slab along, z origin
uniform vec4 fDoor;  // bay, first doorway centre, unused, unused
uniform vec4 fMat;   // doorway mats: from..to (distance from the door line), |dz| from..to
uniform vec4 fStud;  // stud patch: from..to (distance from the door line), half length, unused
uniform vec4 fCore;  // stair/escalator core on the centre line: z, half length, half width, border
uniform sampler2D fFoot; uniform vec3 fFootY, fFootG; uniform float fFootOn;
uniform vec4 fCol;   // first column z, pitch, count, unused
uniform vec2 fColH;  // column half size (across, along); round columns: radius in x, y < 0
uniform vec4 fTac;   // path from, path width, bars, stud patch half length
uniform vec4 fMisc;  // column border, texture tile (m), across-band half width, unused
uniform vec2 fAlong[ 4 ]; uniform int fAlongN;
uniform vec2 fAcross[ 6 ]; uniform int fAcrossN;
uniform vec3 fDarkA, fDarkB, fSteel;
uniform vec4 fRough; // field, dark, footprint vinyl, steel
struct AqFloor { vec3 alb; float rough; float metal; vec3 nW; };
float aqHash( vec2 p ) { vec3 p3 = fract( vec3( p.xyx ) * .1031 ); p3 += dot( p3, p3.yzx + 33.33 ); return fract( ( p3.x + p3.y ) * p3.z ); }
float aqBand( float x, vec2 b, float fw ) { return smoothstep( b.x - fw, b.x + fw, x ) * ( 1.0 - smoothstep( b.y - fw, b.y + fw, x ) ); }
float aqLine( float d, float w, float fw ) { float c = 1.0 - smoothstep( w - fw * 0.5, w + fw * 0.5, d ); return c * min( 1.0, ( 2.0 * w + 0.0004 ) / max( fw, 1e-5 ) ); }
AqFloor aquaFloor( vec3 wp ) {
  AqFloor F;
  vec2 p = wp.xz; vec2 dpx = dFdx( p ), dpy = dFdy( p );
  float fw = max( length( vec2( dpx.x, dpy.x ) ), length( vec2( dpx.y, dpy.y ) ) );
  float side = wp.x < 0.0 ? -1.0 : 1.0;
  float u = fGeo.x - abs( p.x );
  // slab grid, laid from the door line on each side
  vec2 slab = fGeo.yz;
  vec2 g = vec2( u, p.y - fGeo.w ); vec2 gs = g / slab; vec2 id = floor( gs ); vec2 local = ( gs - id ) * slab;
  vec2 sid = id + vec2( side > 0.0 ? 0.0 : 517.0, 0.0 );
  vec2 dgx = vec2( - side * dpx.x, dpx.y ), dgy = vec2( - side * dpy.x, dpy.y );
  float hr = aqHash( sid * 1.37 + 4.1 ); int rot = int( hr * 4.0 );
  mat2 R = rot == 0 ? mat2( 1, 0, 0, 1 ) : rot == 1 ? mat2( 0, 1, -1, 0 ) : rot == 2 ? mat2( -1, 0, 0, -1 ) : mat2( 0, -1, 1, 0 );
  vec2 off = vec2( aqHash( sid + 7.7 ), aqHash( sid + 3.3 ) );
  vec2 tuv = ( R * local ) / fMisc.y + off, gx = ( R * dgx ) / fMisc.y, gy = ( R * dgy ) / fMisc.y;
  vec4 ga = textureGrad( fGran, tuv, gx, gy );
  vec3 tn = textureGrad( fGranN, tuv, gx, gy ).xyz * 2.0 - 1.0; tn.xy = transpose( R ) * tn.xy;
  vec2 go = textureGrad( fGranO, tuv, gx, gy ).rg;
  float tone = 1.0 + ( aqHash( sid + 11.0 ) - 0.5 ) * 0.14;
  vec3 alb = ga.rgb * tone;
  float rough = go.g * ( fRough.x / 0.085 ) * ( 0.75 + 0.55 * aqHash( sid + 23.0 ) ); // some slabs duller than others
  // slab tilt: polished slabs are never quite coplanar, which steps the reflections at each joint
  vec2 tilt = ( vec2( aqHash( sid + 5.0 ), aqHash( sid + 9.0 ) ) - 0.5 ) * 0.004;
  vec2 slope = tilt + tn.xy * 0.6;   // in grid axes (u, z)
  // --- regions
  float dark = 0.0;
  for ( int i = 0; i < 4; i ++ ) { if ( i >= fAlongN ) break; dark = max( dark, aqBand( u, fAlong[ i ], fw ) ); }
  // column borders (none inside the stair core), a border round the core
  vec2 dk = vec2( abs( p.x ) - fCore.z, abs( p.y - fCore.x ) - fCore.y ); float coreD = max( dk.x, dk.y );
  float ci = clamp( floor( ( p.y - fCol.x ) / fCol.y + 0.5 ), 0.0, fCol.z - 1.0 ); float zc = fCol.x + ci * fCol.y;
  vec2 dc = vec2( abs( p.x ), abs( p.y - zc ) ) - abs( fColH ); float colD = fColH.y < 0.0 ? length( vec2( p.x, p.y - zc ) ) - fColH.x : max( dc.x, dc.y );
  if ( coreD > 0.3 ) dark = max( dark, 1.0 - smoothstep( fMisc.x - fw, fMisc.x + fw, colD ) );
  dark = max( dark, 1.0 - smoothstep( fCore.w - fw, fCore.w + fw, coreD ) );
  if ( abs( p.x ) < fMisc.z && coreD > 0.3 ) for ( int i = 0; i < 6; i ++ ) { if ( i >= fAcrossN ) break; dark = max( dark, aqBand( p.y - zc, fAcross[ i ], fw ) ); }
  float zd = fDoor.y + fDoor.x * floor( ( p.y - fDoor.y ) / fDoor.x + 0.5 ); float dz = p.y - zd;
  // doorway: two black mats running back from the glass
  dark = max( dark, aqBand( u, fMat.xy, fw ) * aqBand( abs( dz ), fMat.zw, fw ) );
  // footprints: yellow between the mats (toes away from the door, for people getting off), green beside them (waiting)
  vec4 fy = texture( fFoot, vec2( dz / 0.34 + 0.5, ( u - 0.42 ) / 0.36 + 0.5 ) );
  vec4 fg = texture( fFoot, vec2( ( abs( dz ) - 1.02 ) / 0.34 + 0.5, 0.5 - ( u - 0.46 ) / 0.36 ) );
  float footA = fFootOn * max( fy.r, fg.r );
  vec3 footC = fy.r > fg.r ? mix( fFootY, fFootY * 0.55, fy.g ) : mix( fFootG, fFootG * 0.5, fg.g );
  // tactile: guide bars along the path, a stud patch at each doorway
  float tu = u - fTac.x, bp = fTac.y / fTac.z;
  float onPath = aqBand( u, vec2( fTac.x, fTac.x + fTac.y ), fw );
  float inPatch = aqBand( dz, vec2( - fStud.z, fStud.z ), fw ) * aqBand( u, fStud.xy, fw );
  float bx = fract( tu / bp ) - 0.5; float bfw = fw / bp;
  float bar = ( 1.0 - smoothstep( 0.27 - bfw, 0.27 + bfw, abs( bx ) ) ) * onPath * ( 1.0 - inPatch );
  vec2 sc = ( vec2( u, dz ) - vec2( fStud.x, - fStud.z ) ) / 0.06; vec2 sf = fract( sc ) - 0.5; float sr = length( sf ) * 0.06;
  float stud = ( 1.0 - smoothstep( 0.0115 - fw * 0.5, 0.0115 + fw * 0.5, sr ) ) * inPatch;
  float steel = max( bar, stud );
  float detail = 1.0 - smoothstep( 0.004, 0.012, fw ); // relief fades once a pixel is larger than the studs
  vec2 sslope = vec2( 0.0 );
  if ( bar > 0.0 ) sslope.x += clamp( bx / 0.27, -1.0, 1.0 ) * 0.9 * detail * bar;
  if ( stud > 0.0 ) sslope += ( sf / max( length( sf ), 1e-3 ) ) * smoothstep( 0.003, 0.0115, sr ) * 0.9 * detail * stud * vec2( 1.0, 1.0 );
  // --- mix
  vec3 darkAlb = mix( fDarkA, fDarkB, pow( ga.a, 3.0 ) ) * tone;
  alb = mix( alb, darkAlb, dark ); rough = mix( rough, fRough.y * ( 0.9 + 0.2 * hr ), dark );
  alb = mix( alb, footC, footA ); rough = mix( rough, fRough.z, footA );
  alb = mix( alb, fSteel * ( 0.85 + 0.3 * ga.a ), steel ); rough = mix( rough, fRough.w, steel );
  slope = mix( slope, sslope, steel );
  // joints (and the edges of bands), 1.5 mm, dark and a little sunk
  vec2 jd2 = min( local, slab - local ); float jd = min( jd2.x, jd2.y );
  float joint = aqLine( jd, 0.0012, fw );
  alb *= 1.0 - joint * 0.5; rough = mix( rough, 0.7, joint );
  if ( joint > 0.0 ) { vec2 js = jd2.x < jd2.y ? vec2( local.x < slab.x * 0.5 ? -1.0 : 1.0, 0.0 ) : vec2( 0.0, local.y < slab.y * 0.5 ? -1.0 : 1.0 ); slope += js * joint * 0.3 * detail; }
  // grid (u, z) slope to world: u runs towards the platform centre
  vec2 sw = vec2( - side * slope.x, slope.y );
  F.nW = normalize( vec3( sw.x, 1.0, sw.y ) );
  F.alb = alb; F.rough = clamp( rough, 0.03, 1.0 ); F.metal = steel;
  return F;
}
`;

const FLOOR = {
  key: 'floor2', pars: PARS,
  map: 'AqFloor aqF = aquaFloor( vAquaWorld ); diffuseColor.rgb = aqF.alb;',
  rough: 'float roughnessFactor = aqF.rough;',
  metal: 'float metalnessFactor = aqF.metal;',
  normal: 'normal = normalize( ( viewMatrix * vec4( aqF.nW, 0.0 ) ).xyz );',
};

// a pair of shoe prints pointing up the texture (R = print, G = chevrons), transparent border so it clamps to nothing
function footTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, 256, 256);
  for (const fx of [78, 178]) {
    x.fillStyle = '#f00'; x.beginPath(); x.ellipse(fx, 92, 34, 58, fx < 128 ? -0.08 : 0.08, 0, Math.PI * 2); x.fill();
    x.beginPath(); x.ellipse(fx + (fx < 128 ? 4 : -4), 190, 26, 30, 0, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#ff0'; x.globalCompositeOperation = 'source-over';
    x.strokeStyle = '#ff0'; x.lineWidth = 10; x.lineCap = 'round'; x.lineJoin = 'round';
    for (const cy of [70, 112]) { x.beginPath(); x.moveTo(fx - 20, cy + 14); x.lineTo(fx, cy); x.lineTo(fx + 20, cy + 14); x.stroke(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 4; return t;
}

export function buildFloor(renderer, theme, lights, { z0, z1, cols, core }) {
  const F = theme.floor, P = theme.platform, half = P.width / 2, D = theme.psd, C = theme.column;
  const gran = bakeSurface(renderer, SURF_GRANITE, { sizes: [2048, 2048, 1024], normal: 2.0, uniforms: { cBase: hexU(F.stone.base), cVein: hexU(F.stone.vein), cLight: hexU(F.stone.light), uSpeck: { value: F.stone.speck }, uCloud: { value: F.stone.cloud } } });
  const v2 = (a) => new THREE.Vector2(a[0], a[1]);
  const pad = (arr, n) => { const out = arr.map(v2); while (out.length < n) out.push(new THREE.Vector2()); return out; };
  const uniforms = {
    fGran: { value: gran.map }, fGranN: { value: gran.normalMap }, fGranO: { value: gran.ormMap },
    fGeo: { value: new THREE.Vector4(half, F.slab[0], F.slab[1], z0) },
    fDoor: { value: new THREE.Vector4(D.bay, D.doorOffset, 0, 0) },
    fMat: { value: F.doorway ? new THREE.Vector4(F.doorway.mats[0], F.doorway.mats[1], F.doorway.matZ[0], F.doorway.matZ[1]) : new THREE.Vector4(-1, -1, 0, 0) },
    fStud: { value: new THREE.Vector4(F.tactile.studPatch[0], F.tactile.studPatch[1], F.tactile.studPatch[2], 0) },
    fCore: { value: core ? new THREE.Vector4(core.z, core.length / 2, core.width / 2, 0.15) : new THREE.Vector4(1e4, 0, 0, 0) },
    fFoot: { value: footTexture() }, fFootY: hexU('#f0c20f'), fFootG: hexU('#18c3a0'), fFootOn: { value: F.doorway && F.doorway.footprints ? 1 : 0 },
    fCol: { value: new THREE.Vector4(cols.first, C.pitch, cols.count, 0) }, fColH: { value: C.shape === 'round' ? new THREE.Vector2(C.size[0] / 2, -1) : new THREE.Vector2(C.size[0] / 2, C.size[1] / 2) },
    fTac: { value: new THREE.Vector4(F.tactile.from, F.tactile.width, F.tactile.bars, 0) },
    fMisc: { value: new THREE.Vector4(F.columnBorder, 1.2, half - F.tactile.from - F.tactile.width - 0.3, 0) },
    fAlong: { value: pad(F.alongBands, 4) }, fAlongN: { value: F.alongBands.length },
    fAcross: { value: pad(F.acrossBands, 6) }, fAcrossN: { value: F.acrossBands.length },
    fDarkA: hexU(F.dark.base), fDarkB: hexU(F.dark.light), fSteel: hexU('#c9cdd0'),
    fRough: { value: new THREE.Vector4(F.roughness, F.darkRoughness, 0.45, 0.36) },
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  // the stone's highlights come from the mirror; only the steel inserts take the analytic strip highlight
  patchMaterial(mat, lights, { floor: FLOOR, mirror: true, occ: true, spec: 0, specExpr: 'aqF.metal', uniforms });
  const geo = new THREE.PlaneGeometry(P.width, z1 - z0); geo.rotateX(-Math.PI / 2); geo.translate(0, 0, (z0 + z1) / 2);
  const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true; mesh.layers.set(LAYER_NOMIRROR); mesh.name = 'floor';
  mesh.matrixAutoUpdate = false; mesh.updateMatrix();
  return { mesh, mat, textures: { ...gran, foot: uniforms.fFoot.value } };
}
