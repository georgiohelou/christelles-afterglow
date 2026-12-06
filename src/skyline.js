// Afterglow — distant skyline across the bay (downtown-Beirut mood).
// Everything here is procedural (no external assets): slim residential / glass towers with shader-generated
// floors and lit windows, mid-rise mass and Levantine low-rise along the far coast, four layered Mount Lebanon
// ridges with height haze, snow-tipped crest and twinkling village lights, red aviation beacons, cranes,
// corniche street lamps + moving car lights, and shimmering light columns on the water.
// Aerial perspective is computed per pixel by sampling the same HDR sky the dome shows (found automatically
// in the scene), so the haze always matches the sky behind it.
//
//   import { buildSkyline } from './skyline.js';
//   const skyline = buildSkyline(scene, { sunDir: LAYOUT.sunDir, shoreZ: -330 });
//   // per frame: skyline.update(dt, elapsed);
//
// Draw calls: 5 (buildings, ridges, ground, light points, water streaks) — x2 inside the bay Reflector pass.
import * as THREE_NS from 'three';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- shared GLSL
const GLSL_COMMON = /* glsl */`
uniform sampler2D tSky; uniform float uHasSky; uniform float uRot; uniform float uSkyExp;
uniform vec3 uSunDir; uniform float uTime; uniform float uHaze; uniform float uLights;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), f.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), f.x), f.y); }
// identical mapping + grade to main.js skyDome so haze/reflections match the visible sky
vec3 skyDir(vec3 d){
  float h = d.y;
  if (uHasSky < 0.5) {
    vec2 hz = normalize(d.xz + 1e-5); vec2 sz = normalize(uSunDir.xz);
    float s = max(dot(hz, sz), 0.0);
    vec3 hor = mix(vec3(0.42, 0.2, 0.36), vec3(1.15, 0.62, 0.38), pow(s, 6.0));
    return mix(hor, vec3(0.2, 0.1, 0.32), smoothstep(0.0, 0.5, h)) * (h < 0.0 ? 0.4 : 1.0);
  }
  float ang = atan(d.z, d.x) + uRot;
  float hs = max(h - 0.075, 0.002);
  vec2 uv = vec2(fract(ang / 6.2831853 + 0.5), asin(clamp(hs, -1.0, 1.0)) / 3.1415927 + 0.5);
  vec3 c = texture2D(tSky, uv).rgb;
  float sunL = max(max(c.r, c.g), c.b); c = c / max(1.0, sunL / 5.0);
  c *= mix(vec3(1.05, 0.72, 0.86), vec3(0.78, 0.48, 1.05), smoothstep(0.02, 0.45, h));
  c += vec3(0.08, 0.01, 0.1) * smoothstep(0.1, 0.8, h);
  if (h < 0.0) c = mix(c, vec3(0.25, 0.08, 0.2), smoothstep(0.0, -0.05, h));
  return c * uSkyExp;
}
// colour of the low atmosphere seen along horizontal direction V (slightly blurred in azimuth, glare-limited)
vec3 hazeCol(vec3 V, float elev){
  vec2 h = normalize(V.xz + 1e-5);
  float a = atan(h.y, h.x);
  vec3 c = vec3(0.0);
  for (int i = -1; i <= 1; i++) { float aa = a + float(i) * 0.05; c += skyDir(normalize(vec3(cos(aa), elev, sin(aa)))); }
  c /= 3.0;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return c / max(1.0, l / 0.95);
}
float hazeAmt(float dist, float y){
  // aerial perspective: exponential in distance, denser in the low layer (height fog)
  float k = uHaze * (0.55 + 0.75 * exp(-max(y, 0.0) / 70.0));
  return 1.0 - exp(-dist * k);
}
`;

const BLD_VERT = /* glsl */`
attribute vec2 aFac; attribute vec4 aInfo;
varying vec3 vW; varying vec3 vN; varying vec2 vF; varying vec4 vInfo;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vF = aFac; vInfo = aInfo;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const BLD_FRAG = /* glsl */`
${GLSL_COMMON}
varying vec3 vW; varying vec3 vN; varying vec2 vF; varying vec4 vInfo;
float pulseI(float x, float a, float b){ return floor(x) * (b - a) + clamp(fract(x), a, b) - a; }
float fpulse(float x, float a, float b, float w){ w = max(w, 1e-4); return (pulseI(x + 0.5*w, a, b) - pulseI(x - 0.5*w, a, b)) / w; }
void main(){
  vec3 N = normalize(vN);
  vec3 toP = vW - cameraPosition; float dist = length(toP); vec3 V = toP / dist;
  float seed = vInfo.x; float type = vInfo.y; float litF = vInfo.z; float prm = vInfo.w;
  vec3 haze = hazeCol(V, 0.035);
  vec3 skyUp = skyDir(vec3(V.x * 0.3, 0.6, V.z * 0.3));
  vec3 sunCol = vec3(1.0, 0.5, 0.36);
  float sunD = max(dot(N, uSunDir), 0.0);
  float isRoof = step(0.6, N.y);
  vec3 col; vec3 emi = vec3(0.0);

  if (type > 3.5) {
    if (type < 4.5) {                       // 4: lit crown / feature band
      vec3 cc = prm < 0.33 ? vec3(1.0, 0.62, 0.36) : prm < 0.66 ? vec3(1.0, 0.8, 0.62) : vec3(1.0, 0.5, 0.62);
      float stripes = 0.65 + 0.35 * fpulse(vF.x / 1.2, 0.0, 0.5, fwidth(vF.x / 1.2));
      emi = cc * stripes * 0.8 * (isRoof > 0.5 ? 0.15 : 1.0);
      col = vec3(0.02);
    } else if (type < 5.5) {                // 5: dark metal (spires, cranes, plant rooms)
      col = vec3(0.035, 0.03, 0.04) * (0.6 + 1.6 * skyUp) + sunCol * sunD * 0.05;
    } else {                                // 6: plain stone / concrete (sea wall, podium caps)
      vec3 alb = mix(vec3(0.42, 0.36, 0.32), vec3(0.6, 0.52, 0.45), prm);
      col = alb * (haze * 0.35 + skyUp * 0.25 * max(N.y, 0.0) + sunCol * sunD * 0.6);
      emi = vec3(1.0, 0.55, 0.25) * 0.25 * smoothstep(2.5, 0.5, vF.y) * step(N.y, 0.5);
    }
  } else {
    // facade grid parameters per type
    vec2 cell; vec4 win; vec3 alb; float glass;
    if (type < 0.5)      { cell = vec2(1.6, 3.8);  win = vec4(0.06, 0.94, 0.2, 0.97); alb = vec3(0.05, 0.055, 0.07); glass = 1.0; }   // glass office
    else if (type < 1.5) { cell = vec2(1.55, 3.15); win = vec4(0.07, 0.93, 0.14, 0.88);  alb = mix(vec3(0.58, 0.55, 0.52), vec3(0.32, 0.3, 0.3), prm); glass = 0.6; } // residential, balcony slabs
    else if (type < 2.5) { cell = vec2(2.7, 3.2);  win = vec4(0.3, 0.7, 0.26, 0.8);   alb = mix(vec3(0.62, 0.52, 0.4), vec3(0.72, 0.66, 0.58), prm); glass = 0.15; } // Levantine stone
    else                 { cell = vec2(2.9, 3.0);  win = vec4(0.18, 0.82, 0.24, 0.8); alb = mix(vec3(0.5, 0.47, 0.44), vec3(0.62, 0.55, 0.48), prm); glass = 0.25; } // concrete mid-rise
    vec2 p = vF / cell; vec2 id = floor(p); vec2 fw = fwidth(p);
    float mask = fpulse(p.x, win.x, win.y, fw.x) * fpulse(p.y, win.z, win.w, fw.y);
    float area = (win.y - win.x) * (win.w - win.z);
    float lod = smoothstep(0.3, 0.85, max(fw.x, fw.y));
    float r = hash12(id + seed * 917.0), r2 = hash12(id.yx * 1.37 + seed * 311.0);
    float fr = hash12(vec2(id.y, seed * 733.0 + 1.7));
    float lit;
    if (type < 0.5) lit = step(fr, litF * 1.15) * step(0.12, r) * (0.35 + 0.65 * vnoise(vec2(p.x * 0.18, id.y * 3.1 + seed * 50.0)));                  // offices light whole floors
    else if (type < 1.5) {                                                       // apartments: runs of 3-6 panes share one light state
      float aw = 3.0 + floor(hash12(vec2(seed * 57.0, 3.1)) * 4.0);
      float apt = floor(id.x / aw);
      float ra = hash12(vec2(apt, id.y) + seed * 413.0);
      lit = step(ra, litF * (0.75 + 0.5 * fr));
      r2 = mix(hash12(vec2(apt * 1.7, id.y) + seed * 97.0), r2, 0.35);         // same lamp colour across the flat
      lit *= mix(0.35, 1.0, step(0.25, r));                                      // a few panes curtained
    }
    else lit = step(r, litF * (0.75 + 0.5 * fr));                               // older blocks: scattered windows
    float groundShop = step(vF.y, 4.5) * step(0.35, r);
    lit = max(lit, groundShop);
    vec3 warmA = vec3(1.0, 0.42, 0.12), warmB = vec3(1.0, 0.66, 0.34), cool = vec3(0.72, 0.85, 1.0), fluo = vec3(0.78, 1.0, 0.86);
    vec3 lc = mix(warmA, warmB, r2);
    float hc = hash12(vec2(r2, fr) * 13.1);
    if (type < 0.5) lc = mix(lc, cool, step(0.45, hc) * 0.8);
    else if (type > 1.5) lc = mix(lc, fluo, step(0.84, hc));
    else lc = mix(lc, cool * 0.9, step(0.9, hc));
    float I = (0.35 + 1.25 * r2 * r2 * r2) * (type < 0.5 ? 1.15 : 1.0);
    vec3 avgL = mix(vec3(1.0, 0.5, 0.2), vec3(0.95, 0.85, 0.85), type < 0.5 ? 0.35 : 0.0) * 0.62;
    float meanLit = clamp(litF * (type < 0.5 ? 1.0 : 1.0), 0.0, 1.0);
    float fy = fract(p.y);
    vec3 eDetail = lc * I * lit * mask * mix(1.0, 0.7 + 0.6 * smoothstep(win.z, win.w, fy), 1.0 - lod);
    vec3 eAvg = avgL * meanLit * area;
    emi = mix(eDetail, eAvg, lod) * 0.95;

    // surfaces: wall albedo between windows, reflective panes
    vec3 R = reflect(V, N);
    float cosT = clamp(-dot(V, N), 0.0, 1.0);
    float fres = 0.04 + 0.96 * pow(1.0 - cosT, 5.0);
    vec3 refl = skyDir(normalize(vec3(R.x, max(R.y, -0.2), R.z)));
    vec3 wall = alb * (haze * 0.28 + skyUp * 0.18 + sunCol * sunD * 0.55);
    vec3 pane = vec3(0.012, 0.012, 0.02) + refl * mix(0.08, 0.9, fres) * glass;
    float paneMix = mix(mask, area, lod);
    if (type < 0.5) {
      // curtain wall: almost all glass, darker spandrels
      wall = alb * (haze * 0.12) + refl * mix(0.05, 0.6, fres) * 0.6;
      paneMix = mix(mask, area, lod) * 0.85 + 0.15;
    } else if (type < 1.5) {
      // balcony slab edges catch the sky
      float slab = fpulse(p.y, 0.0, 0.08, fw.y);
      wall = mix(wall, alb * (haze * 0.55 + skyUp * 0.35) + sunCol * sunD * 0.3, slab);
    }
    col = mix(wall, pane * (1.0 - lit), paneMix);
    // warm street glow licking the base
    emi += vec3(1.0, 0.55, 0.25) * 0.22 * smoothstep(9.0, 0.0, vF.y);
    if (isRoof > 0.5) { col = vec3(0.05, 0.045, 0.055) * (0.5 + skyUp * 1.4); emi = vec3(0.0); }
  }
  // aerial perspective
  float hz = hazeAmt(dist, vW.y);
  col = mix(col, haze, hz);
  col += emi * uLights * exp(-dist * uHaze * 0.6) * (1.0 - 0.45 * hz);
  gl_FragColor = vec4(col, 1.0);
}`;

const RIDGE_VERT = /* glsl */`
attribute vec3 aR; // layer, t (0 base .. 1 crest), crest height
varying vec3 vW; varying vec3 vR; varying vec3 vN;
void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vR = aR; vN = normal; gl_Position = projectionMatrix * viewMatrix * w; }`;
const RIDGE_FRAG = /* glsl */`
${GLSL_COMMON}
varying vec3 vW; varying vec3 vR; varying vec3 vN;
void main(){
  vec3 toP = vW - cameraPosition; float dist = length(toP); vec3 V = toP / dist;
  float layer = vR.x, t = vR.y;
  vec3 haze = hazeCol(V, 0.03 + 0.02 * layer);
  vec3 N = normalize(vN);
  // terrain texture: gullies and spurs
  float n = vnoise(vec2(vW.x * 0.018, vW.y * 0.05 + vW.z * 0.01)) * 0.6 + vnoise(vW.xz * 0.06 + vW.y * 0.1) * 0.4;
  vec3 alb = mix(vec3(0.05, 0.035, 0.06), vec3(0.12, 0.08, 0.11), n);
  float sunD = max(dot(N, uSunDir), 0.0);
  vec3 col = alb * (0.5 + haze * 0.7) + vec3(1.0, 0.5, 0.35) * sunD * 0.12 * alb * 4.0;
  // snow on the high crest (alpenglow pink)
  float snow = smoothstep(300.0, 350.0, vW.y + n * 30.0) * step(2.5, layer);
  col = mix(col, vec3(0.95, 0.62, 0.72) * (0.35 + 0.5 * haze), snow * 0.8);
  // valley mist pooled at the foot of every ridge + regular aerial perspective
  // explicit layer depth cue (classic receding ridges) + lit mist pooled in each valley floor
  float lh = layer < 0.5 ? 0.30 : layer < 1.5 ? 0.50 : layer < 2.5 ? 0.66 : 0.78;
  float hz = clamp(max(lh, hazeAmt(dist, vW.y * 0.6) * 0.9), 0.0, 0.95);
  float mist = (1.0 - smoothstep(0.0, 0.6, t)) * 0.75;
  vec3 mistCol = haze * 1.18 + vec3(0.02, 0.01, 0.02);
  float sunA = pow(max(dot(normalize(V.xz), normalize(uSunDir.xz)), 0.0), 24.0);
  col = mix(col, haze * 0.92, hz);
  col = mix(col, mistCol, mist * (0.55 + 0.45 * hz));
  col += haze * sunA * smoothstep(0.85, 1.0, t) * 0.25;
  gl_FragColor = vec4(col, 1.0);
}`;

const GROUND_FRAG = /* glsl */`
${GLSL_COMMON}
varying vec3 vW;
void main(){
  vec3 toP = vW - cameraPosition; float dist = length(toP); vec3 V = toP / dist;
  vec3 haze = hazeCol(V, 0.03);
  float n = vnoise(vW.xz * 0.05);
  vec3 col = mix(vec3(0.03, 0.022, 0.035), vec3(0.07, 0.05, 0.06), n) * (0.5 + haze);
  col += vec3(1.0, 0.5, 0.22) * 0.05 * uLights * smoothstep(0.55, 0.9, vnoise(vW.xz * 0.03));   // street-light spill
  col = mix(col, haze, hazeAmt(dist, 0.0));
  gl_FragColor = vec4(col, 1.0);
}`;

const PTS_VERT = /* glsl */`
uniform float uTime; uniform float uPx; uniform float uMinPx; uniform float uHaze;
attribute vec3 aCol; attribute vec4 aP;   // size(m), phase, mode (0 twinkle,1 beacon,2 car,3 steady), speed
varying vec3 vC;
void main(){
  vec3 p = position;
  float mode = aP.z;
  if (mode > 1.5 && mode < 2.5) { float span = 3000.0; p.x = mod(p.x + aP.w * uTime + 1500.0, span) - 1500.0; }
  vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
  float dist = -mv.z;
  float px = aP.x * uPx / max(dist, 1.0);
  float e = 1.0;
  if (px < uMinPx) { e = max(px / uMinPx, 0.22); px = uMinPx; }
  gl_PointSize = min(px, 8.0);
  float k = 1.0;
  if (mode < 0.5) k = 0.75 + 0.25 * sin(uTime * (1.3 + fract(aP.y * 7.0) * 3.0) + aP.y * 40.0) * sin(uTime * 2.7 + aP.y * 13.0);
  else if (mode < 1.5) { float ph = fract(uTime * 0.55 + aP.y); k = aP.w > 0.5 ? 1.0 : smoothstep(0.0, 0.08, ph) * smoothstep(0.55, 0.42, ph) + 0.03; }
  vec3 wp = (modelMatrix * vec4(p, 1.0)).xyz;
  float hz = 1.0 - exp(-length(wp - cameraPosition) * uHaze * (0.5 + 0.6 * exp(-max(wp.y, 0.0) / 70.0)));
  vC = aCol * e * k * (1.0 - 0.8 * hz) * mix(vec3(1.0), vec3(1.0, 0.7, 0.55), hz);
  gl_Position = projectionMatrix * mv;
}`;
const PTS_FRAG = /* glsl */`
uniform float uLights; varying vec3 vC;
void main(){ vec2 d = gl_PointCoord - 0.5; float r2 = dot(d, d) * 4.0; float a = exp(-r2 * 3.5) * (1.0 - smoothstep(0.7, 1.0, r2)); gl_FragColor = vec4(vC * a * uLights, 1.0); }`;

const STREAK_VERT = /* glsl */`
uniform float uShoreZ; uniform float uWaterY;
attribute vec3 aSrc; attribute vec3 aCol; attribute vec4 aP; attribute vec2 aC;  // aP: halfAngle, phase, strength, -
varying vec3 vC; varying vec2 vUv; varying float vD; varying float vPh;
void main(){
  vC = aCol * aP.z; vUv = aC; vPh = aP.y;
  vec2 cam = cameraPosition.xz; float e = cameraPosition.y - uWaterY;
  vec2 d = aSrc.xz - cam; float D = length(d); vec2 dir = d / D; vec2 perp = vec2(-dir.y, dir.x);
  float fShore = (uShoreZ - cam.y) / (aSrc.z - cam.y);
  float Dfar = D * clamp(fShore, 0.0, 1.0) - 2.0;
  float Dnear = max(D * e / (e + aSrc.y), 25.0);
  float ok = step(0.5, e) * step(Dnear + 5.0, Dfar);
  float dd = mix(Dfar, Dnear, aC.y);
  vD = dd;
  vec2 p = cam + dir * dd + perp * aC.x * aP.x * dd * (1.0 + aC.y * 1.5);
  gl_Position = ok > 0.5 ? projectionMatrix * viewMatrix * vec4(p.x, uWaterY + 0.04, p.y, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const STREAK_FRAG = /* glsl */`
uniform float uTime; uniform float uLights; uniform float uHaze;
varying vec3 vC; varying vec2 vUv; varying float vD; varying float vPh;
float h1(float x){ return fract(sin(x * 91.3458) * 47453.5453); }
void main(){
  float across = exp(-vUv.x * vUv.x * 4.0);
  float k = vD * 0.55;
  float band = h1(floor(k + vPh * 30.0 + sin(vD * 0.05 + vPh * 6.0) * 3.0) + floor(uTime * 2.0 + vPh * 10.0) * 7.0);
  float dash = smoothstep(0.35, 0.9, band) * (0.6 + 0.4 * sin(fract(k) * 3.1416));
  float jit = 0.5 + 0.5 * sin(vD * 0.37 + uTime * 1.7 + vPh * 20.0);
  float ends = smoothstep(0.0, 0.06, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
  float att = exp(-vD * uHaze * 0.5);
  gl_FragColor = vec4(vC * across * dash * (0.5 + 0.5 * jit) * ends * att * uLights, 1.0);
}`;

// ---------------------------------------------------------------- geometry helpers
class Builder {
  constructor() { this.pos = []; this.nor = []; this.fac = []; this.info = []; }
  tri(a, b, c, na, nb, nc, fa, fb, fc, info) {
    // enforce winding so the face normal agrees with the supplied normals
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const s = cx * (na[0] + nb[0] + nc[0]) + cy * (na[1] + nb[1] + nc[1]) + cz * (na[2] + nb[2] + nc[2]);
    if (s < 0) { [b, c] = [c, b]; [nb, nc] = [nc, nb]; [fb, fc] = [fc, fb]; }
    for (const [p, n, f] of [[a, na, fa], [b, nb, fb], [c, nc, fc]]) { this.pos.push(...p); this.nor.push(...n); this.fac.push(...f); this.info.push(...info); }
  }
  // extruded footprint (local [x,z] list), placed at (x,z) rotated by rot; y0..y1; taper = top scale; slope = roof tilt [sx, sz] (m per m)
  prism(fp, { x, z, rot = 0, y0 = 0, y1, base = 0, taper = 1, slope = null, smooth = false, info, cap = true }) {
    const c = Math.cos(rot), s = Math.sin(rot);
    const n = fp.length;
    let cx = 0, cz = 0; fp.forEach(p => { cx += p[0]; cz += p[1]; }); cx /= n; cz /= n;
    const W = (p, k) => { const px = cx + (p[0] - cx) * k, pz = cz + (p[1] - cz) * k; return [x + px * c - pz * s, z + px * s + pz * c]; };
    const topY = p => y1 + (slope ? slope[0] * p[0] + slope[1] * p[1] : 0);
    const en = [];
    for (let i = 0; i < n; i++) {
      const a = W(fp[i], 1), b = W(fp[(i + 1) % n], 1);
      let nx = b[1] - a[1], nz = -(b[0] - a[0]); const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
      const mx = (a[0] + b[0]) / 2 - (x + cx * c - cz * s), mz = (a[1] + b[1]) / 2 - (z + cx * s + cz * c);
      if (nx * mx + nz * mz < 0) { nx = -nx; nz = -nz; }
      en.push([nx, 0, nz]);
    }
    let u = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a0 = W(fp[i], 1), b0 = W(fp[j], 1), a1 = W(fp[i], taper), b1 = W(fp[j], taper);
      const len = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]);
      let na = en[i], nb = en[i];
      if (smooth) {
        const pa = en[(i - 1 + n) % n], pb = en[j];
        na = norm3([pa[0] + en[i][0], 0, pa[2] + en[i][2]]); nb = norm3([pb[0] + en[i][0], 0, pb[2] + en[i][2]]);
      }
      const ya = topY(fp[i]), yb = topY(fp[j]);
      const A0 = [a0[0], y0, a0[1]], B0 = [b0[0], y0, b0[1]], A1 = [a1[0], ya, a1[1]], B1 = [b1[0], yb, b1[1]];
      const fA0 = [u, y0 - base], fB0 = [u + len, y0 - base], fA1 = [u, ya - base], fB1 = [u + len, yb - base];
      this.tri(A0, B0, B1, na, nb, nb, fA0, fB0, fB1, info);
      this.tri(A0, B1, A1, na, nb, na, fA0, fB1, fA1, info);
      u += len;
    }
    if (cap) {
      const tris = THREE.ShapeUtils.triangulateShape(fp.map(p => new THREE.Vector2(p[0], p[1])), []);
      const top = fp.map(p => { const w = W(p, taper); return [w[0], topY(p), w[1]]; });
      for (const [i, j, k] of tris) {
        const a = top[i], b = top[j], cc = top[k];
        let nn = norm3(cross3(sub3(b, a), sub3(cc, a))); if (nn[1] < 0) nn = nn.map(v => -v);
        this.tri(a, b, cc, nn, nn, nn, [0, a[1] - base], [0, b[1] - base], [0, cc[1] - base], info);
      }
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('aFac', new THREE.Float32BufferAttribute(this.fac, 2));
    g.setAttribute('aInfo', new THREE.Float32BufferAttribute(this.info, 4));
    g.computeBoundingSphere();
    return g;
  }
}
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm3 = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// footprints (local, centred)
const FP = {
  rect: (w, d) => [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]],
  chamfer: (w, d, k) => [[-w / 2 + k, -d / 2], [w / 2 - k, -d / 2], [w / 2, -d / 2 + k], [w / 2, d / 2 - k], [w / 2 - k, d / 2], [-w / 2 + k, d / 2], [-w / 2, d / 2 - k], [-w / 2, -d / 2 + k]],
  ellipse: (rx, rz, n = 20) => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2; return [Math.cos(a) * rx, Math.sin(a) * rz]; }),
  rounded: (w, d, r, seg = 3) => {
    const out = []; const cs = [[w / 2 - r, d / 2 - r, 0], [-w / 2 + r, d / 2 - r, 1], [-w / 2 + r, -d / 2 + r, 2], [w / 2 - r, -d / 2 + r, 3]];
    for (const [cx, cz, q] of cs) for (let i = 0; i <= seg; i++) { const a = (q + i / seg) * Math.PI / 2; out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); }
    return out;
  },
  tri: (r) => { const out = []; for (let k = 0; k < 3; k++) for (let i = 0; i <= 3; i++) { const a = k * 2.094 + (i / 3 - 0.5) * 0.9; const rr = r * (i === 0 || i === 3 ? 0.82 : 1); out.push([Math.cos(a) * rr, Math.sin(a) * rr]); } return out; },
  lens: (w, d, n = 16) => { const out = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; const c = Math.cos(a), s = Math.sin(a); out.push([c * w / 2, Math.sign(s) * Math.pow(Math.abs(s), 0.6) * d / 2]); } return out; },
};

let THREE = THREE_NS;

/**
 * @param {THREE.Scene} scene
 * @param {{THREE?:object, sunDir?:THREE.Vector3, shoreZ?:number, seed?:number, haze?:number, lights?:number, skyDome?:THREE.Mesh, waterY?:number}} opts
 */
export function buildSkyline(scene, opts = {}) {
  if (opts.THREE) THREE = opts.THREE;
  const SHORE = opts.shoreZ ?? -330;
  const WATER_Y = opts.waterY ?? -0.35;
  const sunDir = (opts.sunDir ? opts.sunDir.clone() : new THREE.Vector3(0.76, 0.1, -0.65)).normalize();
  const R = rng(opts.seed ?? 20251207);
  const group = new THREE.Group(); group.name = 'skyline';
  scene.add(group);

  const uniforms = {
    tSky: { value: null }, uHasSky: { value: 0 }, uRot: { value: 0 }, uSkyExp: { value: 0.25 },
    uSunDir: { value: sunDir }, uTime: { value: 0 }, uHaze: { value: opts.haze ?? 0.0011 }, uLights: { value: opts.lights ?? 1 },
  };
  const U = extra => Object.assign({}, uniforms, extra);   // share uniform objects across materials

  // ------------------------------------------------ buildings
  const B = new Builder();
  const placed = [];
  const free = (x, z, r) => placed.every(p => Math.hypot(p[0] - x, p[1] - z) > p[2] + r);
  const sunLine = z => -70 + (z + 45) * (sunDir.x / sunDir.z);   // x where the hero view's sun ray crosses depth z
  const info = (type, lit, prm = R(), seed = R()) => [seed, type, lit, prm];

  function tower(x, z, h, o = {}) {
    h *= 0.84;
    const type = o.type ?? (R() < 0.55 ? 1 : 0);
    const rot = o.rot ?? (R() - 0.5) * 0.5;
    const w = o.w ?? 14 + R() * 10, d = o.d ?? w * (0.6 + R() * 0.4);
    const shape = o.shape ?? ['rect', 'chamfer', 'rounded', 'ellipse', 'rect', 'rounded'][Math.floor(R() * 6)];
    const mk = (k = 1) => shape === 'rect' ? FP.rect(w * k, d * k) : shape === 'chamfer' ? FP.chamfer(w * k, d * k, Math.min(w, d) * k * 0.2)
      : shape === 'ellipse' ? FP.ellipse(w * k / 2, d * k / 2) : shape === 'lens' ? FP.lens(w * k, d * k) : shape === 'tri' ? FP.tri(w * k / 2) : FP.rounded(w * k, d * k, Math.min(w, d) * k * 0.28);
    const smooth = shape === 'ellipse' || shape === 'lens';
    const lit = (o.lit ?? 0.3 + R() * 0.35) * 0.6;
    const I = info(type, lit, o.prm ?? R());
    let y = 0;
    if (o.podium ?? (R() < 0.5)) {
      const ph = 8 + R() * 8;
      B.prism(FP.rect(w * 1.5 + 6, d * 1.4 + 6), { x, z, rot, y0: 0, y1: ph, info: info(3, 0.5, R(), I[0]) });
      y = ph;
    }
    const top = h;
    const slope = o.slope ?? null;
    const setback = o.setback ?? (type === 0 && R() < 0.45 ? 0.78 + R() * 0.1 : 0);
    if (setback) {
      const hb = top * setback;
      B.prism(mk(1), { x, z, rot, y0: y, y1: hb, smooth, info: I });
      B.prism(mk(0.78), { x, z, rot, y0: hb, y1: top, smooth, slope, info: I });
    } else {
      B.prism(mk(1), { x, z, rot, y0: y, y1: top, taper: o.taper ?? 1, smooth, slope, info: I });
    }
    const crown = o.crown ?? (R() < 0.35);
    if (crown) {
      const ch = o.crownH ?? 3 + R() * 4; const k = (setback ? 0.78 : (o.taper ?? 1)) * 1.02;
      B.prism(mk(k), { x, z, rot, y0: top - ch, y1: top + 0.3, smooth, cap: !slope, info: info(4, 1, o.crownCol ?? R(), I[0]) });
    }
    if (!slope && R() < 0.6) B.prism(FP.rect(w * 0.35, d * 0.3), { x: x + (R() - 0.5) * w * 0.2, z, rot, y0: top, y1: top + 3 + R() * 3, info: info(5, 0) });
    let tipY = top + (slope ? Math.abs(slope[0]) * w / 2 + Math.abs(slope[1]) * d / 2 : 0) + 6;
    if (o.spire) { B.prism(FP.ellipse(1.2, 1.2, 6), { x, z, y0: top, y1: top + o.spire, taper: 0.15, info: info(5, 0) }); tipY = top + o.spire + 0.5; }
    beacons.push([x, tipY, z, R() < 0.25 ? 1 : 0]);
    if (h > 70 && R() < 0.5) beacons.push([x + w * 0.4 * Math.cos(rot), top * 0.6, z + w * 0.4 * Math.sin(rot), 1]);
    placed.push([x, z, Math.max(w, d) * 0.75]);
    sources.push({ x, z, h: top, lit, type });
  }
  function block(x, z, h, type, o = {}) {
    const w = o.w ?? 12 + R() * 16, d = o.d ?? 10 + R() * 12, rot = o.rot ?? (R() - 0.5) * 0.3;
    const lit = o.lit ?? (type === 2 ? 0.14 + R() * 0.22 : 0.15 + R() * 0.25);
    B.prism(FP.rect(w, d), { x, z, rot, y0: 0, y1: h, info: info(type, lit) });
    if (R() < 0.45) B.prism(FP.rect(3 + R() * 3, 3 + R() * 3), { x: x + (R() - 0.5) * w * 0.5, z: z + (R() - 0.5) * d * 0.5, rot, y0: h, y1: h + 2 + R() * 2.5, info: info(type === 2 ? 2 : 5, 0) });
    placed.push([x, z, Math.max(w, d) * 0.55]);
    if (h > 25) sources.push({ x, z, h, lit, type });
  }
  const beacons = [];
  const sources = [];

  // --- hero towers: generic, slim silhouettes clustered around the sun line so they read against the glow
  const sx = z => sunLine(z);
  const heroes = [
    // [dx from sun line, z, h, opts]
    [-150, -385, 168, { shape: 'rect', w: 22, d: 17, type: 1, slope: [0.9, 0], crown: false, lit: 0.42, rot: 0.12 }],     // slanted-top slim tower
    [-95, -420, 128, { shape: 'ellipse', w: 30, d: 19, type: 1, crown: true, crownH: 4, crownCol: 0.1, lit: 0.5, rot: -0.2 }], // elliptical residential
    [-48, -372, 138, { shape: 'rounded', w: 17, d: 17, type: 1, crown: true, crownCol: 0.5, lit: 0.45, podium: true }],     // twin A
    [-22, -380, 126, { shape: 'rounded', w: 17, d: 17, type: 1, crown: true, crownCol: 0.5, lit: 0.4, podium: false }],     // twin B
    [60, -455, 152, { shape: 'chamfer', w: 24, d: 24, type: 0, setback: 0.8, spire: 34, crown: true, crownCol: 0.9, lit: 0.55 }], // glass tower w/ spire
    [118, -398, 112, { shape: 'tri', w: 30, type: 0, crown: false, lit: 0.5, rot: 0.4 }],
    [175, -440, 144, { shape: 'rect', w: 20, d: 20, type: 0, taper: 0.72, crown: true, crownCol: 0.2, lit: 0.5 }],          // tapered
    [-235, -470, 118, { shape: 'lens', w: 32, d: 14, type: 1, lit: 0.4, rot: 0.3 }],
    [230, -385, 98, { shape: 'rounded', w: 19, d: 15, type: 1, lit: 0.45 }],
    [-300, -400, 104, { shape: 'chamfer', w: 20, d: 16, type: 0, lit: 0.5, setback: 0.82 }],
    [10, -505, 132, { shape: 'rect', w: 18, d: 14, type: 1, lit: 0.4, slope: [0, -0.7] }],
    [300, -470, 120, { shape: 'ellipse', w: 22, d: 22, type: 0, lit: 0.55, crown: true, crownCol: 0.6 }],
    [-180, -520, 110, { shape: 'rounded', w: 18, d: 18, type: 1, lit: 0.35 }],
    [95, -540, 124, { shape: 'chamfer', w: 18, d: 18, type: 0, lit: 0.5, spire: 18 }],
  ];
  for (const [dx, z, h, o] of heroes) tower(sx(z) + dx, z, h, o);

  // --- secondary towers (40–100 m) over a wide band, denser near the downtown core
  const coreX = sx(-420);
  for (let i = 0, n = 0; i < 400 && n < 70; i++) {
    const x = coreX + (R() - 0.5) * 1700 * (R() < 0.6 ? 0.45 : 1), z = SHORE - 25 - R() * 260;
    const core = Math.exp(-Math.pow((x - coreX) / 380, 2));
    if (R() > 0.25 + core * 0.75) continue;
    const r = 11;
    if (!free(x, z, r)) continue;
    tower(x, z, 38 + R() * 30 + core * R() * 45, { podium: R() < 0.3, crown: R() < 0.2, spire: R() < 0.06 ? 10 + R() * 12 : 0 });
    n++;
  }
  // --- mid-rise mass (concrete & residential slabs) 18–50 m
  for (let i = 0, n = 0; i < 4000 && n < 340; i++) {
    const x = -900 + R() * 2700, z = SHORE - 14 - R() * 330;
    const core = Math.exp(-Math.pow((x - coreX) / 500, 2));
    if (R() > 0.35 + core * 0.6) continue;
    if (!free(x, z, 8)) continue;
    block(x, z, 16 + R() * 20 + core * R() * 18, R() < 0.35 ? 1 : 3, {});
    n++;
  }
  // --- Levantine low-rise along the coast and filling the hills' foot (3–7 floors, sandstone)
  for (let i = 0, n = 0; i < 9000 && n < 900; i++) {
    const x = -1000 + R() * 2900, z = SHORE - 8 - Math.pow(R(), 1.4) * 330;
    if (!free(x, z, 5)) continue;
    block(x, z, 9 + Math.floor(R() * 5) * 3.2 + R() * 1.5, R() < 0.8 ? 2 : 3, { w: 9 + R() * 12, d: 8 + R() * 10 });
    n++;
  }
  // --- tower cranes (Beirut is never finished)
  for (const [dx, z, h, rot] of [[-70, -430, 150, 0.6], [140, -500, 120, 2.2], [-400, -380, 95, 1.1], [420, -420, 105, -0.4]]) {
    const x = sx(z) + dx;
    const I5 = info(5, 0);
    B.prism(FP.rect(2.2, 2.2), { x, z, y0: 0, y1: h, info: I5, cap: false });
    const L = 55, back = 15, c = Math.cos(rot), s = Math.sin(rot);
    B.prism(FP.rect(L + back, 1.8), { x: x + c * (L - back) / 2, z: z + s * (L - back) / 2, rot, y0: h, y1: h + 2.2, info: I5 });
    B.prism(FP.rect(1.4, 1.4), { x, z, y0: h + 2.2, y1: h + 9, taper: 0.4, info: I5 });
    B.prism(FP.rect(5, 2.6), { x: x - c * (back - 3), z: z - s * (back - 3), rot, y0: h - 2, y1: h + 0.5, info: I5 });
    beacons.push([x, h + 9.6, z, 0], [x + c * L, h + 2.6, z + s * L, 1]);
  }
  // --- sea wall + corniche embankment
  B.prism(FP.rect(3400, 8), { x: 450, z: SHORE - 3, y0: WATER_Y - 2, y1: 1.4, info: info(6, 0, 0.6), cap: true });
  const bGeo = B.geometry();
  const bMat = new THREE.ShaderMaterial({ uniforms: U({}), vertexShader: BLD_VERT, fragmentShader: BLD_FRAG });
  const buildings = new THREE.Mesh(bGeo, bMat); buildings.name = 'skyline-buildings';
  group.add(buildings);

  // ------------------------------------------------ ground behind the shore
  const groundGeo = new THREE.PlaneGeometry(3600, 1300, 1, 1); groundGeo.rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(groundGeo, new THREE.ShaderMaterial({
    uniforms: U({}), fragmentShader: GROUND_FRAG,
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }',
  }));
  ground.position.set(450, 0.4, SHORE - 6 - 650); ground.name = 'skyline-ground';
  group.add(ground);

  // ------------------------------------------------ mountain ridges (Mount Lebanon), 4 layers
  const noise1 = (() => { const t = Array.from({ length: 512 }, () => R()); return x => { const i = Math.floor(x), f = x - i, a = t[((i % 512) + 512) % 512], b = t[(((i + 1) % 512) + 512) % 512]; const u = f * f * (3 - 2 * f); return a + (b - a) * u; }; })();
  const fbm1 = x => { let s = 0, a = 0.5, f = 1; for (let o = 0; o < 5; o++) { s += a * noise1(x * f + o * 17.3); a *= 0.5; f *= 2.05; } return s; };
  const ridged = x => { let s = 0, a = 0.5, f = 1; for (let o = 0; o < 4; o++) { s += a * (1 - Math.abs(noise1(x * f + 50 + o * 31) * 2 - 1)); a *= 0.5; f *= 2.1; } return s; };
  const sunAz = Math.atan2(sunDir.x, -sunDir.z);
  const layers = [
    { z: -580, depth: 170, H: 95, f: 1 / 90, x0: -1300, x1: 1950, off: 3 },
    { z: -800, depth: 210, H: 165, f: 1 / 140, x0: -1350, x1: 1900, off: 41 },
    { z: -1050, depth: 240, H: 250, f: 1 / 200, x0: -1300, x1: 1800, off: 97 },
    { z: -1330, depth: 260, H: 330, f: 1 / 280, x0: -1150, x1: 1650, off: 151 },
  ];
  const ridgeH = (L, li, x) => {
    const env = smooth01((x - L.x0) / 450) * smooth01((L.x1 - x) / 450);
    let h = L.H * (0.35 + 0.65 * (0.55 * fbm1(x * L.f + L.off) + 0.45 * ridged(x * L.f * 0.7 + L.off)));
    if (li === 3) h += 90 * Math.exp(-Math.pow((x - 900) / 260, 2)) + 40 * Math.exp(-Math.pow((x + 300) / 300, 2));  // high massif
    // a broad valley where the sun sets (seen from the promenade), so the photographed sun stays clear
    const az = Math.atan2(x + 20, -(L.z + 20));
    const gap = 1 - 0.55 * Math.exp(-Math.pow((az - sunAz) / 0.2, 2));
    return Math.max(4, h * env * gap);
  };
  const rPos = [], rNor = [], rAttr = [], rIdx = [];
  const ROWS = 7;
  const surf = (L, li, x, t, crest) => {
    const z = L.z + (1 - t) * L.depth + Math.sin(x * 0.004 + li) * 30;
    const y = -2 + Math.pow(t, 1.25) * (crest + 2);
    return [x, y, z];
  };
  layers.forEach((L, li) => {
    const COLS = 360;
    const base = rPos.length / 3;
    for (let i = 0; i <= COLS; i++) {
      const x = L.x0 + (L.x1 - L.x0) * i / COLS;
      const crest = ridgeH(L, li, x);
      for (let r = 0; r <= ROWS; r++) {
        const t = r / ROWS;
        const p = surf(L, li, x, t, crest);
        rPos.push(...p);
        // approximate normal: facing the bay, tilted up by the slope
        const slope = (crest + 2) / L.depth;
        const dcr = (ridgeH(L, li, x + 4) - ridgeH(L, li, x - 4)) / 8 * t;
        rNor.push(...norm3([-dcr, 1, slope * 1.2]));
        rAttr.push(li, t, crest);
      }
    }
    for (let i = 0; i < COLS; i++) for (let r = 0; r < ROWS; r++) {
      const a = base + i * (ROWS + 1) + r, b = a + ROWS + 1;
      rIdx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    L.crest = x => ridgeH(L, li, x); L.surf = (x, t) => surf(L, li, x, t, ridgeH(L, li, x));
  });
  const rGeo = new THREE.BufferGeometry();
  rGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
  rGeo.setAttribute('normal', new THREE.Float32BufferAttribute(rNor, 3));
  rGeo.setAttribute('aR', new THREE.Float32BufferAttribute(rAttr, 3));
  rGeo.setIndex(rIdx); rGeo.computeBoundingSphere();
  const ridges = new THREE.Mesh(rGeo, new THREE.ShaderMaterial({ uniforms: U({}), vertexShader: RIDGE_VERT, fragmentShader: RIDGE_FRAG, side: THREE.DoubleSide }));
  ridges.name = 'skyline-ridges'; ridges.renderOrder = -5;
  group.add(ridges);

  // ------------------------------------------------ light points (villages, city carpet, corniche, beacons, cars)
  const pP = [], pC = [], pA = [];
  const addPt = (p, c, size, phase, mode, speed = 0) => { pP.push(...p); pC.push(...c); pA.push(size, phase, mode, speed); };
  const sodium = [1.0, 0.5, 0.18], led = [1.0, 0.86, 0.68], warm = [1.0, 0.66, 0.36];
  const lampCol = () => { const r = R(); const c = r < 0.55 ? sodium : r < 0.85 ? warm : led; const k = 1.4 + R() * 2.2; return [c[0] * k, c[1] * k, c[2] * k]; };
  // villages: clustered on the slopes, plus switchback roads
  const villageCount = [70, 46, 24, 9];
  layers.forEach((L, li) => {
    for (let v = 0; v < villageCount[li]; v++) {
      const vx = L.x0 + 300 + R() * (L.x1 - L.x0 - 600);
      const vt = 0.15 + R() * (li === 3 ? 0.55 : 0.7);
      const n = Math.floor((li < 2 ? 25 : 12) + R() * (li < 2 ? 70 : 30));
      const spread = 30 + R() * 60;
      for (let k = 0; k < n; k++) {
        const x = vx + gauss(R) * spread, t = Math.min(0.93, Math.max(0.02, vt + gauss(R) * 0.08));
        const p = L.surf(x, t); p[2] += 3; p[1] += 1.2;
        addPt(p, lampCol(), 2.2 + li * 0.6, R(), 0);
      }
      // road snaking down from the village
      if (R() < 0.7) {
        let x = vx, t = vt; const dir = R() < 0.5 ? -1 : 1;
        for (let k = 0; k < 30 && t > 0.03; k++) { x += dir * (6 + R() * 10) * Math.sin(k * 0.7 + v); t -= 0.02 + R() * 0.012; const p = L.surf(x, t); p[2] += 3; p[1] += 1; addPt(p, sodium.map(c => c * 1.5), 2 + li * 0.5, R(), 0); }
      }
    }
    // sparse scatter of isolated houses
    for (let k = 0; k < [900, 500, 200, 50][li]; k++) {
      const x = L.x0 + 100 + R() * (L.x1 - L.x0 - 200), t = Math.pow(R(), 1.5) * 0.85;
      const p = L.surf(x, t); p[2] += 3; p[1] += 1; addPt(p, lampCol().map(c => c * 0.8), 2 + li * 0.5, R(), 0);
    }
  });
  // city carpet: street lights between the blocks
  for (let k = 0; k < 2600; k++) {
    const x = -950 + R() * 2850, z = SHORE - 10 - Math.pow(R(), 0.8) * 200 * (1 + R());
    const gx = Math.round(x / 22) * 22 + (R() < 0.5 ? (R() - 0.5) * 22 : 0), gz = Math.round(z / 18) * 18;
    addPt([gx, 5 + R() * 2, gz], lampCol(), 1.6, R(), 3);
  }
  // corniche across the bay: regular lamps along the sea wall + car lights on the coast road
  for (let x = -1100; x < 1900; x += 24) addPt([x, 7.5, SHORE - 1.5], [2.6, 1.45, 0.62], 1.4, R(), 3);
  for (let k = 0; k < 110; k++) {
    const east = R() < 0.5; const sp = (east ? 1 : -1) * (11 + R() * 7);
    const x = -1500 + R() * 3000, z = SHORE - (east ? 9 : 12);
    const head = [3.2, 3.0, 2.6], tail = [2.4, 0.12, 0.1];
    addPt([x, 1.9, z], east ? tail : head, 1.2, R(), 2, sp);   // the side facing the bay
  }
  // red aviation beacons
  for (const [x, y, z, steady] of beacons) addPt([x, y, z], [6, 0.3, 0.25], 1.5, R(), 1, steady);
  const ptsGeo = new THREE.BufferGeometry();
  ptsGeo.setAttribute('position', new THREE.Float32BufferAttribute(pP, 3));
  ptsGeo.setAttribute('aCol', new THREE.Float32BufferAttribute(pC, 3));
  ptsGeo.setAttribute('aP', new THREE.Float32BufferAttribute(pA, 4));
  const ptsMat = new THREE.ShaderMaterial({
    uniforms: U({ uPx: { value: 600 }, uMinPx: { value: 1.6 } }), vertexShader: PTS_VERT, fragmentShader: PTS_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(ptsGeo, ptsMat); points.frustumCulled = false; points.name = 'skyline-lights';
  points.onBeforeRender = (renderer, sc, cam) => {
    const t = renderer.getRenderTarget();
    const hpx = t ? t.height : renderer.getDrawingBufferSize(_v2).y;
    ptsMat.uniforms.uPx.value = hpx * 0.5 * cam.projectionMatrix.elements[5];
    ptsMat.uniforms.uMinPx.value = Math.max(1.4, hpx / 560);
  };
  group.add(points);

  // ------------------------------------------------ light columns on the water
  const sP = [], sSrc = [], sCol = [], sPar = [], sC = [], sIdx = [];
  const addStreak = (x, h, z, col, halfAng, strength) => {
    const b = sSrc.length / 3; const ph = R();
    for (const [cx, cy] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) { sP.push(0, 0, 0); sSrc.push(x, h, z); sCol.push(...col); sPar.push(halfAng, ph, strength, 0); sC.push(cx, cy); }
    sIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  };
  for (const s of sources) {
    if (s.h < 30) continue;
    const c = s.type === 0 ? [0.9, 0.82, 0.8] : [1.0, 0.6, 0.32];
    addStreak(s.x, s.h * 0.8, s.z, c, 0.0035 + R() * 0.002, 0.25 + s.lit * 0.6 * Math.min(1, s.h / 100));
  }
  for (let x = -1100; x < 1900; x += 24) if (R() < 0.25) addStreak(x + (R() - 0.5) * 8, 7.5, SHORE - 1.5, [1.0, 0.55, 0.22], 0.0014, 0.45);
  const stGeo = new THREE.BufferGeometry();
  stGeo.setAttribute('position', new THREE.Float32BufferAttribute(sP, 3));
  stGeo.setAttribute('aSrc', new THREE.Float32BufferAttribute(sSrc, 3));
  stGeo.setAttribute('aCol', new THREE.Float32BufferAttribute(sCol, 3));
  stGeo.setAttribute('aP', new THREE.Float32BufferAttribute(sPar, 4));
  stGeo.setAttribute('aC', new THREE.Float32BufferAttribute(sC, 2));
  stGeo.setIndex(sIdx);
  const streaks = new THREE.Mesh(stGeo, new THREE.ShaderMaterial({
    uniforms: U({ uShoreZ: { value: SHORE }, uWaterY: { value: WATER_Y } }), vertexShader: STREAK_VERT, fragmentShader: STREAK_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  }));
  streaks.frustumCulled = false; streaks.name = 'skyline-water-streaks'; streaks.renderOrder = 2;
  group.add(streaks);

  // ------------------------------------------------ sky hookup
  let dome = opts.skyDome || null;
  const findDome = () => {
    if (dome && dome.material?.uniforms?.tSky?.value) return dome;
    let found = null;
    scene.traverse(o => { if (!found && o.material && o.material.uniforms && o.material.uniforms.tSky && o.material.uniforms.tSky.value && o.material.uniforms.uRot) found = o; });
    return (dome = found);
  };

  return {
    objects: [buildings, ridges, ground, points, streaks],
    group,
    uniforms,
    stats: { buildingsTris: bGeo.attributes.position.count / 3, lights: pP.length / 3, streaks: sIdx.length / 6, beacons: beacons.length },
    update(dt, t) {
      uniforms.uTime.value = t;
      const d = findDome();
      if (d) {
        const u = d.material.uniforms;
        uniforms.tSky.value = u.tSky.value; uniforms.uHasSky.value = 1;
        uniforms.uRot.value = u.uRot.value; uniforms.uSkyExp.value = u.uExposure ? u.uExposure.value : 0.25;
      }
    },
    dispose() {
      group.removeFromParent();
      for (const o of [buildings, ridges, ground, points, streaks]) { o.geometry.dispose(); o.material.dispose(); }
    },
  };
}
const _v2 = new THREE_NS.Vector2();
function smooth01(x) { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); }
function gauss(R) { return (R() + R() + R() - 1.5) / 0.75; }
