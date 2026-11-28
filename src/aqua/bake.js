// Procedural surface textures drawn on the GPU. Each surface is one GLSL function
//   void surf(vec2 uv, out vec3 alb, out float h, out float r, out float a)
// over a tileable square (uv in 0..1). It is baked three times: colour (sRGB, alpha = extra mask),
// a tangent-space normal map from the height (finite differences, no seams), and an ORM map
// (R = cavity occlusion, G = roughness, B = metalness) laid out the way three.js reads them.
import * as THREE from 'three';

export const NOISE = /* glsl */`
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
vec3 hash32(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yxz + 33.33); return fract((p3.xxy + p3.yzz) * p3.zyx); }
// periodic gradient noise (per = period in lattice cells), roughly -1..1
float gnoise(vec2 p, vec2 per){
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * f * (f * (f * 6. - 15.) + 10.);
  vec2 ga = hash22(mod(i, per)) * 2. - 1., gb = hash22(mod(i + vec2(1, 0), per)) * 2. - 1.;
  vec2 gc = hash22(mod(i + vec2(0, 1), per)) * 2. - 1., gd = hash22(mod(i + vec2(1, 1), per)) * 2. - 1.;
  float va = dot(ga, f), vb = dot(gb, f - vec2(1, 0)), vc = dot(gc, f - vec2(0, 1)), vd = dot(gd, f - vec2(1, 1));
  return mix(mix(va, vb, u.x), mix(vc, vd, u.x), u.y) * 1.45;
}
float fbm(vec2 p, vec2 per, int oct){ float s = 0., a = .5; for (int i = 0; i < 9; i++){ if (i >= oct) break; s += a * gnoise(p, per); p *= 2.; per *= 2.; a *= .5; } return s; }
// periodic worley: x = F1, y = F2, z = cell hash
vec3 worley(vec2 p, vec2 per){
  vec2 i = floor(p), f = fract(p); float d1 = 8., d2 = 8., id = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){
    vec2 g = vec2(x, y); vec2 c = mod(i + g, per); vec2 o = hash22(c) * .9 + .05; vec2 r = g + o - f; float d = dot(r, r);
    if (d < d1){ d2 = d1; d1 = d; id = hash12(c + 17.31); } else if (d < d2) d2 = d;
  }
  return vec3(sqrt(d1), sqrt(d2), id);
}
vec3 srgb2lin(vec3 c){ return c; } // colour uniforms arrive linear already (THREE.Color converts sRGB hex)
`;

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const FRAG = (surf) => NOISE + surf + /* glsl */`
uniform int uMode; uniform vec2 uRes; uniform float uNormal; varying vec2 vUv;
void main(){
  vec3 alb; float h, r, a;
  surf(vUv, alb, h, r, a);
  if (uMode == 0) { gl_FragColor = vec4(alb, a); return; }
  if (uMode == 1) {
    vec2 e = 1. / uRes; vec3 t0; float hx0, hx1, hy0, hy1, rr, aa;
    surf(fract(vUv - vec2(e.x, 0.)), t0, hx0, rr, aa); surf(fract(vUv + vec2(e.x, 0.)), t0, hx1, rr, aa);
    surf(fract(vUv - vec2(0., e.y)), t0, hy0, rr, aa); surf(fract(vUv + vec2(0., e.y)), t0, hy1, rr, aa);
    vec3 n = normalize(vec3(-(hx1 - hx0) * uNormal, -(hy1 - hy0) * uNormal, 1.));
    gl_FragColor = vec4(n * .5 + .5, 1.); return;
  }
  // ORM: cavity from height against a wider average
  vec2 e = 3. / uRes; vec3 t0; float h1, h2, h3, h4, rr, aa;
  surf(fract(vUv + vec2(e.x, 0.)), t0, h1, rr, aa); surf(fract(vUv - vec2(e.x, 0.)), t0, h2, rr, aa);
  surf(fract(vUv + vec2(0., e.y)), t0, h3, rr, aa); surf(fract(vUv - vec2(0., e.y)), t0, h4, rr, aa);
  float cav = clamp(1. - max(0., (h1 + h2 + h3 + h4) * .25 - h) * 6., 0.4, 1.);
  gl_FragColor = vec4(cav, r, a, 1.);
}`;

const _quad = new THREE.PlaneGeometry(2, 2), _cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

// Bakes one surface. Returns { map, normalMap, ormMap } (textures, repeat-wrapped, mipmapped).
// sizes: [colour, normal, orm]. normal: height-to-slope gain (height is in the surf function's own units per tile).
export function bakeSurface(renderer, surf, { sizes = [1024, 1024, 512], normal = 1, aniso = 8, uniforms = {} } = {}) {
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG(surf), uniforms: { uMode: { value: 0 }, uRes: { value: new THREE.Vector2() }, uNormal: { value: normal }, ...uniforms }, depthTest: false, depthWrite: false });
  const mesh = new THREE.Mesh(_quad, mat); mesh.frustumCulled = false; const scene = new THREE.Scene(); scene.add(mesh);
  const prevRT = renderer.getRenderTarget(), prevAuto = renderer.autoClear;
  const out = [];
  for (let mode = 0; mode < 3; mode++) {
    const s = sizes[mode];
    const rt = new THREE.WebGLRenderTarget(s, s, { type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, colorSpace: mode === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace });
    rt.texture.anisotropy = aniso;
    mat.uniforms.uMode.value = mode; mat.uniforms.uRes.value.set(s, s);
    // height is sampled in tile units; scale the slope so it does not depend on resolution
    mat.uniforms.uNormal.value = normal * s / 1024;
    renderer.setRenderTarget(rt); renderer.autoClear = true; renderer.render(scene, _cam);
    // a render target's texture is freed only with the target: disposing the texture alone does nothing in three.js,
    // so every stop's baked surfaces stayed on the GPU for the rest of the run (about 150 MB a stop)
    rt.texture.addEventListener('dispose', () => rt.dispose());
    out.push(rt.texture);
  }
  renderer.setRenderTarget(prevRT); renderer.autoClear = prevAuto;
  mat.dispose();
  return { map: out[0], normalMap: out[1], ormMap: out[2] };
}

// ---------------------------------------------------------------------------------------------
// Surfaces. Colours come in as sRGB hex uniforms and are converted to linear before mixing.

// Polished speckled granite with cloudy veins (floor). One tile = 1.2 m. Alpha = grain lightness.
export const SURF_GRANITE = /* glsl */`
uniform vec3 cBase, cVein, cLight; uniform float uSpeck, uCloud;
void surf(vec2 uv, out vec3 alb, out float h, out float r, out float a){
  vec2 p = uv;
  // cloudy veins: soft smoky drifts (ridged, domain-warped, stretched), present over some of the stone and absent elsewhere
  vec2 w = vec2(fbm(p * 3. + 1.7, vec2(3.), 5), fbm(p * 3. + 9.2, vec2(3.), 5));
  float r1 = abs(fbm(vec2(p.x * 2., p.y * 4.) + w * .9, vec2(2., 4.), 6));
  float r2 = abs(fbm(vec2(p.x * 3., p.y * 7.) + w * 1.2 + 5.3, vec2(3., 7.), 5));
  float patchy = smoothstep(-.25, .3, fbm(p * 2. + 11.3, vec2(2.), 3));
  float vein = (smoothstep(.12, .0, r1) * .6 + smoothstep(.36, .0, r1) * .3 + smoothstep(.06, .0, r2) * .3) * (.3 + .7 * patchy);
  float cloud = fbm(p * 3. + w * .4 + 3.1, vec2(3.), 5);
  vec3 base = srgb2lin(cBase), veinC = srgb2lin(cVein), lightC = srgb2lin(cLight);
  vec3 col = mix(base, lightC, clamp(cloud * .9 + .2, 0., 1.) * .45 * uCloud);
  col = mix(col, veinC, clamp(vein, 0., 1.) * .8 * uCloud);
  // grains: two scales of cells (about 3 mm and 1.4 mm), each a mineral
  vec3 g1 = worley(p * 400., vec2(400.)), g2 = worley(p * 860. + 3.3, vec2(860.));
  float t1 = g1.z, t2 = g2.z;
  float edge1 = smoothstep(.0, .12, g1.y - g1.x);
  float dark = step(.80 - vein * .25, t1) * edge1 + step(.86, t2) * .7;
  float white = step(t1, .14) * edge1 + step(t2, .08) * .6;
  float brown = step(.72, t1) * step(t1, .76);
  float light = clamp(.5 + (hash12(floor(p * 400.) + 2.) - .5) * .35 - dark * .5 + white * .5, 0., 1.);
  col *= mix(1., .32, clamp(dark, 0., 1.) * uSpeck);
  col = mix(col, lightC * 1.25, clamp(white, 0., 1.) * .55 * uSpeck);
  col = mix(col, col * vec3(1.25, .95, .75), brown * .6 * uSpeck);
  col *= .96 + .08 * hash12(floor(p * 860.));
  alb = col;
  a = light;
  // polished: almost flat, faint waviness, mica flakes and rare pits
  float pit = smoothstep(.06, .0, worley(p * 160. + 5.1, vec2(160.)).x) * step(.93, hash12(floor(p * 160. + 5.1)));
  h = fbm(p * 6., vec2(6.), 3) * .002 + dark * .0004 - pit * .004;
  r = .06 + dark * .05 + pit * .4 + max(0., fbm(p * 9. + 4., vec2(9.), 3)) * .05;
}`;

// Salt-and-pepper granite for column cladding (Acharya Atre Chowk / Siddhivinayak style). One tile = 1.3 m.
export const SURF_SALTPEPPER = /* glsl */`
uniform vec3 cDark, cMid, cLight; uniform float uFlamed;
void surf(vec2 uv, out vec3 alb, out float h, out float r, out float a){
  vec2 p = uv;
  vec3 g1 = worley(p * 300., vec2(300.)), g2 = worley(p * 640. + 7.7, vec2(640.));
  float t = g1.z, t2 = g2.z;
  float e1 = smoothstep(0., .1, g1.y - g1.x);
  vec3 dk = srgb2lin(cDark), md = srgb2lin(cMid), lt = srgb2lin(cLight);
  // flow streaks in the stone, faint
  float flow = fbm(vec2(p.x * 3., p.y * 7.) + fbm(p * 2., vec2(2.), 3), vec2(3., 7.), 4);
  float dkProb = .27 + flow * .1;
  vec3 col = t < dkProb ? dk : (t < dkProb + .26 ? md : lt);
  col = mix(col, t2 < .3 ? dk : (t2 < .55 ? md : lt), .35);
  col *= mix(.86, 1., e1);
  col *= .95 + .1 * hash12(floor(p * 300.) + 9.);
  col *= .9 + .2 * (fbm(p * 3. + 2.2, vec2(3.), 4) * .5 + .5); // large-scale mottling across the slab
  alb = col; a = t;
  // flamed surface: quartz grains proud, mica pitted
  h = (t < dkProb ? -.6 : (t < dkProb + .26 ? 0. : .5)) * .0025 * uFlamed * e1 + fbm(p * 40., vec2(40.), 3) * .0012 * uFlamed;
  r = mix(.28, .62, uFlamed) + (t < dkProb ? .06 : -.04);
}`;

// Brushed stainless steel, grain along u. One tile = 1 m. Alpha = smudge mask.
export const SURF_BRUSHED = /* glsl */`
uniform vec3 cSteel; uniform float uSmudge;
void surf(vec2 uv, out vec3 alb, out float h, out float r, out float a){
  vec2 p = uv;
  float s1 = gnoise(vec2(p.x * 3., p.y * 900.), vec2(3., 900.));
  float s2 = gnoise(vec2(p.x * 12., p.y * 2400.) + 4., vec2(12., 2400.));
  float s3 = gnoise(vec2(p.x * 1., p.y * 260.) + 8., vec2(1., 260.));
  float streak = s1 * .5 + s2 * .35 + s3 * .4;
  float smudge = smoothstep(.1, .6, fbm(p * 5. + 2., vec2(5.), 5)) * uSmudge;
  alb = srgb2lin(cSteel) * (.94 + streak * .05) * (1. - smudge * .06);
  a = smudge;
  h = streak * .0006;
  r = .26 + streak * .04 + smudge * .18;
}`;

// Bare cast concrete for the trackway walls: board-marked panels, tie holes, pores, damp streaks. One tile = 2.4 m.
export const SURF_CONCRETE = /* glsl */`
uniform vec3 cConc;
void surf(vec2 uv, out vec3 alb, out float h, out float r, out float a){
  vec2 p = uv;
  float m = fbm(p * 4., vec2(4.), 6);
  float board = abs(fract(p.y * 8.) - .5); float boardLine = smoothstep(.02, .0, .5 - board) * .6;
  float panel = max(smoothstep(.004, .0, abs(fract(p.x * 2.) - .5) - .496), smoothstep(.004, .0, abs(fract(p.y * 2.) - .5) - .496));
  vec2 tc = fract(p * vec2(4., 4.)) - .5; float tie = smoothstep(.022, .012, length(tc * vec2(1., 1.)));
  vec3 wp = worley(p * 180., vec2(180.)); float pore = smoothstep(.12, .02, wp.x) * step(.7, wp.z);
  float drip = smoothstep(.55, 1., fbm(vec2(p.x * 40., p.y * 3.), vec2(40., 3.), 4) + .3) * .5;
  vec3 c = srgb2lin(cConc) * (.82 + m * .3) * (1. - drip * .25) * (1. - boardLine * .1) * (1. - panel * .45) * (1. - tie * .6) * (1. - pore * .5);
  alb = c; a = drip;
  h = m * .01 - boardLine * .002 - panel * .006 - tie * .01 - pore * .004;
  r = .82 + m * .08;
}`;

export function hexU(hex) { return { value: new THREE.Color(hex) }; } // sRGB hex in, linear out
// The bakes write straight into sRGB targets without encoding, so a colour given this way comes out of the texture
// exactly as the hex says (the older stone surfaces were tuned with hexU, which comes out darker and richer).
export function hexL(hex) { return { value: new THREE.Color().setHex(new THREE.Color(hex).getHex(), THREE.LinearSRGBColorSpace) }; }

// Veined stone. uMarble 1: marble (soft clouds crossed by thin dark veins, Cuffe Parade, Mahalaxmi);
// uMarble 0: banded granite (flowing light and dark bands, Worli, SEEPZ, MIDC). One tile = 1.3 m.
export const SURF_VEINED = /* glsl */`
uniform vec3 cA, cB, cC; uniform float uFlow, uBands, uMarble;
void surf(vec2 uv, out vec3 alb, out float h, out float r, out float a){
  vec2 p = uv;
  vec2 w = vec2(fbm(p * 2. + 1.3, vec2(2.), 5), fbm(p * 2. + 7.1, vec2(2.), 5));
  // banded granite
  vec2 wa = vec2(fbm(vec2(p.x * 1., p.y * 3.) + 2.1, vec2(1., 3.), 5), fbm(vec2(p.x * 2., p.y * 5.) + 6.4, vec2(2., 5.), 4));
  float f = p.y * uBands + p.x * 1.0 + (wa.x * .55 + wa.y * .18) * uFlow + fbm(p * 9., vec2(9.), 3) * 0.04;
  float band = sin(f * 6.2831853) * 0.5 + 0.5, band2 = sin(f * 3. * 6.2831853 + wa.y * 4.) * 0.5 + 0.5;
  float darkB = smoothstep(.62, .9, band) * .85 + smoothstep(.8, .95, band2) * .35, lightB = smoothstep(.38, .1, band) * .9;
  // marble: thin ridged veins along a slow flow, over soft cloud
  float r1 = abs(fbm(vec2(p.x * 2., p.y * 3.) + w * .9 * uFlow, vec2(2., 3.), 6));
  float r2 = abs(fbm(vec2(p.x * 4., p.y * 5.) + w * 1.3 + 5.3, vec2(4., 5.), 5));
  float vein = smoothstep(.035, .0, r1) * .8 + smoothstep(.12, .0, r1) * .2 + smoothstep(.025, .0, r2) * .45;
  float cloud = fbm(p * 2.5 + w * .5 + 3.1, vec2(2.5), 5) * .5 + .5;
  float dark = mix(darkB, vein, uMarble), light = mix(lightB, cloud * .55, uMarble);
  vec3 col = mix(cA, cC, light * .65);
  col = mix(col, cB, clamp(dark, 0., 1.) * mix(1., .75, uMarble));
  vec3 g = worley(p * 260., vec2(260.)); col *= .95 + mix(.12, .05, uMarble) * g.z; col *= mix(1., .6, step(.94, g.z) * (1. - uMarble) * .8);
  alb = col; a = mix(band, cloud, uMarble);
  h = fbm(p * 30., vec2(30.), 3) * .0008;
  r = .16 + dark * .05 + max(0., fbm(p * 8. + 4., vec2(8.), 3)) * .08;
}`;

// Small square glass mosaic (25 mm tiles at 24 per 0.6 m tile), four-colour mix; pattern 1 draws flowing
// contour lines in the fourth colour (Airport T1's teal columns). Alpha = grout mask.
export const SURF_MOSAIC = /* glsl */`
uniform vec3 cA, cB, cC, cD, cG; uniform float uN, uPattern;
void surf(vec2 uv, out vec3 alb, out float h, out float r, out float a){
  vec2 g = uv * uN; vec2 id = mod(floor(g), uN); vec2 f = fract(g);
  vec2 e = min(f, 1. - f); float edge = min(e.x, e.y);
  float grout = 1. - smoothstep(.035, .075, edge);
  float hs = hash12(id + 3.7);
  vec3 col = hs < .4 ? cA : hs < .72 ? cB : hs < .93 ? cC : cD;
  if (uPattern > .5) {
    float v = fbm((id + .5) / uN * 3., vec2(3.), 4) + .25 * fbm((id + .5) / uN * 6. + 5., vec2(6.), 3);
    float line = 1. - smoothstep(.02, .05, abs(fract(v * 4.) - .5) - .455);
    col = mix(col, cD, line);
  }
  col *= .9 + .2 * hash12(id + 9.1);
  alb = mix(col, cG, grout); a = grout;
  float bev = smoothstep(.0, .18, edge);
  h = bev * .0012 - grout * .001 + (hash12(id + 1.3) - .5) * .0004;
  r = mix(.12 + .1 * hash12(id), .85, grout);
}`;
