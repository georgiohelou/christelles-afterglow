// Afterglow · BEIRUT — downtown restyle: Beirut Central District / Saifi / Zaitunay Bay / the Corniche at sunset.
// An original, lifelike-but-game-ready city: limestone & stucco buildings with modelled (recessed) windows,
// interior-mapped glass, wrought-iron balconies, louvered shutters, red-tile hipped roofs, souk arcades,
// 1960s white seafront apartment blocks with wrap-around balconies, glass towers, a clock-tower square,
// an Ottoman serail, distant domes & minarets + a bell tower, Mount Lebanon with village lights, and
// Raouché-like sea arches. Exports buildBeirut(scene, ctx) and corniche(scene, opts). See BEIRUT_INTEGRATION.md.
//
// Performance model: walls/trim/roofs/balconies are merged per block and per material; every repeated
// element (windows, shutters, AC units, tanks, dishes, plants, lamps, posts…) is an InstancedMesh; all
// glows are one Points draw. No real-time lights except one warm point light at the clock tower.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const ASSETS = new URL('../assets/beirut/', import.meta.url).href;
const PI = Math.PI;
const V2 = THREE.Vector2, V3 = THREE.Vector3;
const WHITE = new THREE.Color(1, 1, 1);

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const col = (hex) => new THREE.Color(hex);
const jitter = (c, R, amt = 0.06) => { const k = 1 + (R() - 0.5) * amt * 2; return c.clone().multiplyScalar(k); };

// ------------------------------------------------------------------------------------------------
// Shared uniforms (animated by update)
// ------------------------------------------------------------------------------------------------
const U = {
  uLit: { value: 0.24 },                  // fraction of lit windows (ramps up as night falls)
  uTime: { value: 0 },
  uSkyLo: { value: new THREE.Color(1.0, 0.46, 0.42) },   // sky colour reflected in glass near the horizon
  uSkyHi: { value: new THREE.Color(0.36, 0.17, 0.42) },  // … and higher up
  uFill: { value: new THREE.Color(0.15, 0.11, 0.14) },   // dusk skylight / city bounce on facades (albedo-weighted)
  uSun: { value: new THREE.Vector3(0.62, 0.035, -0.78).normalize() },
};

// ------------------------------------------------------------------------------------------------
// Textures: Poly Haven CC0 PBR sets (assets/beirut) + small procedural canvases
// ------------------------------------------------------------------------------------------------
const TL = new THREE.TextureLoader();
const TEXC = {};
// multiply the photographed albedo up to realistic values: white lime plaster ≈ 0.75, Beirut limestone ≈ 0.6–0.7
const CAL = { white_plaster_02: [2.25, 2.33, 2.55], painted_plaster_wall: [1.65, 1.74, 1.83], sandstone_blocks_08: [1.68, 1.95, 2.45], clay_roof_tiles_02: [1, 1, 1] };
function ptex(file, size, srgb) {
  const key = file + '|' + size;
  if (!TEXC[key]) {
    const t = TL.load(ASSETS + file);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.repeat.set(1 / size, 1 / size);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    TEXC[key] = t;
  }
  return TEXC[key];
}
function pbrMat(set, size, opts = {}) {
  const { color = 0xffffff, rough = 1, normal = 1, grime = 0, ...extra } = opts;
  const k = CAL[set] || [1, 1, 1], c = new THREE.Color(color); c.setRGB(c.r * k[0], c.g * k[1], c.b * k[2]);
  const m = new THREE.MeshStandardMaterial({
    map: ptex(`${set}_diff_1k.jpg`, size, true), normalMap: ptex(`${set}_nor_gl_1k.jpg`, size, false),
    roughnessMap: ptex(`${set}_rough_1k.jpg`, size, false), normalScale: new V2(normal, normal),
    roughness: rough, color: c, vertexColors: true, ...extra,
  });
  patchMat(m, grime);
  return m;
}
// willReadFrequently keeps the 2D canvas CPU-backed: in the full game Chrome's GPU-accelerated canvases get their
// contents dropped under memory pressure (blank → black shutters/awnings, invisible railings).
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; }
// Canvas → DataTexture snapshot. In the full game the GPU process can reset mid-session, which wipes every 2D canvas
// backing store (isContextLost() === true): CanvasTextures then upload blank → black shutters/awnings, invisible
// railings and signs. Copying the pixels into a JS array right after drawing makes the textures independent of the
// canvas (and survives WebGL context restores). Call resnap(t) after redrawing the canvas.
function ctex(c, srgb = true, rep = true) {
  const t = new THREE.DataTexture(new Uint8Array(c.width * c.height * 4), c.width, c.height, THREE.RGBAFormat);
  t.userData.canvas = c; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  resnap(t); return t;
}
function resnap(t) {
  const c = t.userData.canvas, w = c.width, h = c.height;
  try {
    const src = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data, dst = t.image.data, row = w * 4;
    for (let y = 0; y < h; y++) dst.set(src.subarray((h - 1 - y) * row, (h - y) * row), y * row);   // flip: canvas top → v = 1
  } catch (e) { /* keep previous pixels */ }
  t.needsUpdate = true;
}

// Weathering: vertical rain streaks, darker plinth, large-scale tonal variation — in world space, no extra textures.
const NOISE_GLSL = `
float gHash(vec2 p){ p = fract(p*vec2(0.1031,0.1030)); p += dot(p, p.yx+33.33); return fract((p.x+p.y)*p.x); }
float gNoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(gHash(i),gHash(i+vec2(1,0)),f.x), mix(gHash(i+vec2(0,1)),gHash(i+vec2(1,1)),f.x), f.y); }`;
function addGrime(m, strength) { patchMat(m, strength); }
function patchMat(m, strength = 0) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGrime = { value: strength }; sh.uniforms.uFill = U.uFill;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGW; uniform float uGrime; uniform vec3 uFill;' + NOISE_GLSL)
      .replace('#include <map_fragment>', `#include <map_fragment>
      if (uGrime > 0.0) { float along = vGW.x + vGW.z;
        float streak = gNoise(vec2(along * 1.9, vGW.y * 0.22)) * gNoise(vec2(along * 0.37, vGW.y * 0.05 + 3.0));
        float plinth = smoothstep(1.4, 0.0, vGW.y);
        float patchy = gNoise(vec2(along * 0.09, vGW.y * 0.07));
        float g = plinth * 0.3 + streak * 0.3 + (patchy - 0.5) * 0.18;
        diffuseColor.rgb *= 1.0 - clamp(g, -0.1, 0.4) * uGrime;
        diffuseColor.rgb *= mix(0.74, 1.0, smoothstep(0.0, 16.0, vGW.y)); }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * uFill;');
  };
  m.customProgramCacheKey = () => 'beirutWall' + (strength > 0 ? 'G' : '');
}
// louvered shutter: albedo slats + normal map
function louverTextures() {
  const [c, g] = canvas(128, 512), [n, gn] = canvas(128, 512);
  g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, 128, 512);
  gn.fillStyle = 'rgb(128,128,255)'; gn.fillRect(0, 0, 128, 512);
  for (let y = 18; y < 494; y += 12) {
    const gr = g.createLinearGradient(0, y, 0, y + 12); gr.addColorStop(0, '#f4f4f4'); gr.addColorStop(0.75, '#bdbdbd'); gr.addColorStop(1, '#6e6e6e');
    g.fillStyle = gr; g.fillRect(12, y, 104, 12);
    gn.fillStyle = 'rgb(128,200,225)'; gn.fillRect(12, y, 104, 8); gn.fillStyle = 'rgb(128,50,225)'; gn.fillRect(12, y + 8, 104, 4);
  }
  g.fillStyle = '#cfcfcf'; g.fillRect(0, 0, 12, 512); g.fillRect(116, 0, 12, 512); g.fillRect(0, 0, 128, 18); g.fillRect(0, 494, 128, 18); g.fillRect(0, 250, 128, 10);
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 3; g.strokeRect(1, 1, 126, 510);
  return { map: ctex(c), normalMap: ctex(n, false) };
}
// wrought-iron railing (alpha): straight bars, scrolls and a rosette band — Levantine style
function ironTexture() {
  const [c, g] = canvas(512, 256);
  g.clearRect(0, 0, 512, 256); g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineCap = 'round';
  g.fillRect(0, 0, 512, 14); g.fillRect(0, 236, 512, 12); g.fillRect(0, 196, 512, 6);
  g.lineWidth = 6;
  for (let x = 0; x <= 512; x += 32) { g.beginPath(); g.moveTo(x, 14); g.lineTo(x, 236); g.stroke(); }
  g.lineWidth = 5;
  for (let x = 16; x < 512; x += 64) {
    for (const [cy, s] of [[60, 1], [140, -1]]) {
      g.beginPath(); g.arc(x, cy, 22, 0, PI * 2); g.stroke();
      g.beginPath(); g.arc(x + 32 * s * 0 + 32, cy + 0, 12, PI * 0.5, PI * 2.2); g.stroke();
    }
    g.beginPath(); g.arc(x, 216, 9, 0, PI * 2); g.stroke(); g.beginPath(); g.arc(x + 32, 216, 9, 0, PI * 2); g.stroke();
  }
  const t = ctex(c, true); return t;
}
function grilleTexture() {
  const [c, g] = canvas(128, 96);
  g.fillStyle = '#d9d6cf'; g.fillRect(0, 0, 128, 96);
  g.fillStyle = '#3a3a3a'; for (let y = 10; y < 86; y += 5) g.fillRect(8, y, 74, 2.5);
  g.beginPath(); g.arc(104, 48, 18, 0, PI * 2); g.fillStyle = '#4a4a4a'; g.fill();
  for (let a = 0; a < 6; a++) { g.strokeStyle = '#888'; g.lineWidth = 2; g.beginPath(); g.moveTo(104, 48); g.lineTo(104 + Math.cos(a) * 17, 48 + Math.sin(a) * 17); g.stroke(); }
  return ctex(c);
}
function awningTexture(a, b, stripes) {
  const [c, g] = canvas(256, 128);
  g.fillStyle = a; g.fillRect(0, 0, 256, 128);
  if (stripes) { g.fillStyle = b; for (let x = 0; x < 256; x += 32) g.fillRect(x, 0, 16, 128); }
  const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, 'rgba(255,255,255,0.08)'); gr.addColorStop(1, 'rgba(0,0,0,0.25)'); g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`; g.fillRect(Math.random() * 256, Math.random() * 128, 3, 1); }
  return ctex(c);
}

// Shop signs: English / French / Arabic, generic (no real businesses).
const SIGNS = [
  ['BOULANGERIE', 'فرن', '#1f3d2f', '#f3d9a0'], ['PHARMACIE', 'صيدلية', '#0e5a48', '#eafff6'], ['CAFÉ', 'مقهى', '#2c1712', '#ffd59a'],
  ['FLEURS', 'زهور', '#5a1f3a', '#ffd0e6'], ['LIBRAIRIE', 'مكتبة', '#1b2747', '#f0e2c0'], ['PÂTISSERIE', 'حلويات', '#6a2329', '#ffe0b0'],
  ['BIJOUTERIE', 'مجوهرات', '#101010', '#f2cf7a'], ['ÉPICERIE', 'سمانة', '#284a2a', '#f5e7b5'], ['MANAKISH', 'مناقيش', '#7a3a12', '#ffe6b0'],
  ['GALERIE', 'معرض', '#1c1c1c', '#eeeeee'], ['PARFUMS', 'عطور', '#3a1a4a', '#f3d0ff'], ['TAILLEUR', 'خياط', '#262636', '#e0d8c8'],
  ['BISTRO', 'مطعم', '#2a0f18', '#ff9ccf'], ['OPTIQUE', 'نظارات', '#0c2a3a', '#bfefff'], ['CHOCOLAT', 'شوكولا', '#3b2216', '#f7d9b0'], ['BAR À VIN', 'حانة', '#3a0c22', '#ffb3d9'],
];
function signAtlas() {
  const W = 1024, H = 1024, cw = 512, ch = 64;      // 2 x 16 cells, each a 2.7 x 0.42 m fascia
  const [c, g] = canvas(W, H), [e, ge] = canvas(W, H);
  const tm = ctex(c, true, false), te = ctex(e, true, false);
  const draw = () => {
    ge.fillStyle = '#000'; ge.fillRect(0, 0, W, H);
    SIGNS.forEach(([lat, ar, bg, fg], i) => {
      for (const k of [0, 1]) {
        const cell = i * 2 + k, x = (cell % 2) * cw, y = Math.floor(cell / 2) * ch;
        g.fillStyle = bg; g.fillRect(x, y, cw, ch);
        const gr = g.createLinearGradient(0, y, 0, y + ch); gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(1, 'rgba(0,0,0,0.25)'); g.fillStyle = gr; g.fillRect(x, y, cw, ch);
        g.strokeStyle = fg; g.globalAlpha = 0.55; g.lineWidth = 2; g.strokeRect(x + 4, y + 4, cw - 8, ch - 8); g.globalAlpha = 1;
        ge.fillStyle = '#050303'; ge.fillRect(x, y, cw, ch);
        for (const G of [g, ge]) {
          G.fillStyle = fg; G.textBaseline = 'middle'; G.textAlign = 'center';
          const latF = k ? '600 30px "DM Sans", Arial, sans-serif' : '600 34px Georgia, "Times New Roman", serif';
          const arF = '700 36px "Geeza Pro", "Noto Naskh Arabic", Arial, sans-serif';
          const [lx, ax] = k ? [cw * 0.68, cw * 0.24] : [cw * 0.36, cw * 0.82];
          G.font = latF; G.fillText(lat, x + lx, y + ch / 2 + 2, cw * 0.56);
          G.font = arF; G.fillText(ar, x + ax, y + ch / 2 + 1, cw * 0.3);
          G.fillRect(x + cw * (k ? 0.45 : 0.67), y + 16, 2, ch - 32);
        }
      }
    });
    resnap(tm); resnap(te);
  };
  draw(); if (document.fonts) document.fonts.ready.then(draw);
  return new THREE.MeshStandardMaterial({ map: tm, emissiveMap: te, emissive: 0xffffff, emissiveIntensity: 1.5, roughness: 0.5 });
}
function clockFaceTexture() {
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#f6ecd6'; g.beginPath(); g.arc(128, 128, 120, 0, PI * 2); g.fill();
  g.strokeStyle = '#b8893a'; g.lineWidth = 10; g.stroke();
  g.fillStyle = '#2a2018'; g.font = '600 26px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((n, i) => { const a = i / 12 * PI * 2 - PI / 2; g.fillText(n, 128 + Math.cos(a) * 92, 128 + Math.sin(a) * 92); });
  const hand = (a, len, w) => { g.lineWidth = w; g.lineCap = 'round'; g.strokeStyle = '#1b140e'; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.cos(a - PI / 2) * len, 128 + Math.sin(a - PI / 2) * len); g.stroke(); };
  hand((6 + 42 / 60) / 12 * PI * 2, 55, 7); hand(42 / 60 * PI * 2, 85, 4);   // 6:42 pm — sunset
  return ctex(c, true, false);
}

// ------------------------------------------------------------------------------------------------
// Interior-mapped glass: a fake room behind every window (parallax walls/floor/ceiling, lamp falloff,
// curtains), Fresnel sky reflection, per-instance randomness. Also a "curtain wall" variant for
// glass towers / distant buildings where rooms are laid out on a grid over plain facade quads.
// ------------------------------------------------------------------------------------------------
const GLASS_VERT = `
#include <common>
#include <fog_pars_vertex>
varying vec3 vLP; varying vec3 vLV; varying float vSeed; varying vec3 vWN; varying vec3 vWV; varying vec3 vCol;
#ifdef CURTAIN
attribute vec3 color;
#endif
void main(){
  mat4 mw = modelMatrix;
  #ifdef USE_INSTANCING
  mw = modelMatrix * instanceMatrix;
  #endif
  vec4 wp = mw * vec4(position, 1.0);
  vWV = wp.xyz - cameraPosition;
#ifdef CURTAIN
  vec3 N = normalize(mat3(mw) * normal); vec3 T = normalize(cross(vec3(0.0,1.0,0.0), N)); vec3 B = vec3(0.0,1.0,0.0);
  vLP = vec3(uv, 0.0);                                    // uv = metres along the facade / height
  vLV = vec3(dot(vWV, T), dot(vWV, B), dot(vWV, N));
  vWN = N; vSeed = 0.0; vCol = color;
#else
  mat3 R = mat3(mw);
  vLP = position;
  vLV = transpose(R) * vWV;
  vWN = normalize(R * vec3(0.0, 0.0, 1.0));
  vec3 o = (mw * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vSeed = fract(sin(dot(floor(o * 2.7) + 0.5, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  vCol = vec3(1.0);
#endif
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const GLASS_FRAG = `
#include <common>
#include <fog_pars_fragment>
uniform vec2 uWin;      // window width, height (instanced) | cell width, floor height (curtain)
uniform vec2 uYR;       // room floor / ceiling y relative to the opening bottom
uniform float uDepth; uniform float uLit; uniform float uShop; uniform float uTime;
uniform vec3 uSkyLo; uniform vec3 uSkyHi; uniform vec2 uFrac; uniform float uRefl; uniform float uBase; uniform vec3 uFill; uniform vec3 uSun;
varying vec3 vLP; varying vec3 vLV; varying float vSeed; varying vec3 vWN; varying vec3 vWV; varying vec3 vCol;
float hh(float n){ return fract(sin(n) * 43758.5453123); }
void main(){
  vec3 p = vLP; vec3 d = normalize(vLV);
  float s = vSeed; vec3 wallTint = vec3(1.0); float isGlass = 1.0;
#ifdef CURTAIN
  vec2 cell = floor(p.xy / uWin); vec2 f = fract(p.xy / uWin);
  s = hh(dot(cell, vec2(17.13, 61.7)) + dot(floor(vWN.xz * 2.0 + 0.5), vec2(3.7, 7.1)));
  vec2 lo = (1.0 - uFrac) * vec2(0.5, 0.42);
  isGlass = step(lo.x, f.x) * step(f.x, 1.0 - lo.x) * step(lo.y, f.y) * step(f.y, lo.y + uFrac.y);
  p = vec3((f.x - 0.5) * uWin.x, (f.y - lo.y) * uWin.y, 0.0);
#endif
#ifdef CURTAIN
  float run = hh(floor(cell.x / 4.0) * 7.3 + cell.y * 13.1 + vSeed);
  bool lit = (run < uLit * 1.1 && hh(s * 91.7) < 0.85) || uShop > 0.5;
#else
  bool lit = hh(s * 91.7) < uLit || uShop > 0.5;
#endif
  float hw = (uShop > 0.5 ? 0.5 : 0.75) * uWin.x + 0.9 + hh(s * 3.1) * 0.8;
  float depth = uDepth * (0.75 + 0.5 * hh(s * 13.1));
  vec3 dd = d; dd.x = abs(dd.x) < 1e-4 ? 1e-4 : dd.x; dd.y = abs(dd.y) < 1e-4 ? 1e-4 : dd.y; dd.z = min(dd.z, -1e-4);
  float tx = ((dd.x > 0.0 ? hw : -hw) - p.x) / dd.x;
  float ty = ((dd.y > 0.0 ? uYR.y : uYR.x) - p.y) / dd.y;
  float tz = -depth / dd.z;
  float t = min(min(tx, ty), tz);
  vec3 hp = p + dd * t;
  vec3 wallC = mix(vec3(0.62, 0.52, 0.42), vec3(0.78, 0.70, 0.58), hh(s * 7.0));
  wallC = mix(wallC, vec3(0.45, 0.55, 0.58), step(0.8, hh(s * 8.3)));
  vec3 c;
  if (t == tz) {
    c = wallC;
    if (uShop > 0.5) {                          // shelves of goods
      float row = floor((hp.y - uYR.x) / 0.42); float fy = fract((hp.y - uYR.x) / 0.42);
      float item = floor(hp.x / 0.22 + row * 3.1);
      vec3 ic = vec3(hh(item + s), hh(item * 1.7 + s), hh(item * 2.3 + s)) * 0.9 + 0.1;
      c = mix(vec3(0.25, 0.16, 0.1), ic, step(0.12, fy) * step(fy, 0.8) * step(0.3, hh(item * 4.1 + row)));
    } else {
      float art = step(abs(hp.x - (hh(s * 4.4) - 0.5) * hw), 0.45) * step(abs(hp.y - (uYR.x + 1.6)), 0.32);
      c = mix(c, vec3(0.25, 0.18, 0.2) + vec3(hh(s * 9.9), 0.3, 0.4) * 0.4, art * step(0.4, hh(s * 5.5)));
      float sofa = step(hp.y, uYR.x + 0.75) * step(abs(hp.x), hw * 0.7);
      c = mix(c, vec3(0.3, 0.22, 0.2) * (0.6 + hh(s * 2.2)), sofa * step(0.35, hh(s * 6.6)));
    }
  } else if (t == tx) {
    c = wallC * 0.85;
  } else if (dd.y < 0.0) {
    c = mix(vec3(0.32, 0.2, 0.12), vec3(0.6, 0.55, 0.5), step(0.6, hh(s * 1.9)));
    c *= 0.85 + 0.15 * step(0.5, fract(hp.z * 3.0));
  } else {
    c = vec3(0.86, 0.82, 0.76);
  }
  vec3 lampCol = mix(vec3(1.0, 0.56, 0.26), vec3(1.0, 0.78, 0.52), hh(s * 3.3));
  if (uShop > 0.5) lampCol = mix(vec3(1.0, 0.82, 0.6), vec3(1.0, 0.92, 0.8), hh(s * 3.3));
  vec3 lampPos = vec3((hh(s * 2.9) - 0.5) * hw, uYR.y - 0.35, -depth * 0.45);
  float dl = length(hp - lampPos);
  float inten = (uShop > 0.5 ? 2.6 : 1.7) * (0.55 + 0.6 * hh(s * 17.0));
  float tv = step(0.9, hh(s * 23.0)) * (0.7 + 0.3 * sin(uTime * 7.0 + s * 40.0));
  vec3 L = lit ? lampCol * inten / (1.0 + dl * dl * 0.22) + lampCol * 0.08 + vec3(0.25, 0.35, 0.8) * tv * 0.4
               : vec3(0.025, 0.022, 0.04);
  vec3 colr = c * L;
  if (uShop < 0.5) {                            // curtains / sheers
    float cx = p.x / max(uWin.x, 0.01) + 0.5;
    float k = hh(s * 5.7);
    float cur = k < 0.45 ? smoothstep(0.30, 0.26, cx) + smoothstep(0.70, 0.74, cx) : (k < 0.62 ? 0.75 : 0.0);
    vec3 cc = mix(vec3(0.9, 0.84, 0.72), vec3(0.62, 0.26, 0.22), step(0.8, hh(s * 2.1)));
    vec3 curL = cc * (lit ? lampCol * 0.75 : vec3(0.035, 0.03, 0.045)) * (0.82 + 0.18 * sin(p.x * 55.0));
    colr = mix(colr, curL, clamp(cur, 0.0, 1.0) * 0.9);
  }
  float cosT = clamp(-d.z, 0.0, 1.0);
  float fres = uBase + (1.0 - uBase) * pow(1.0 - cosT, 5.0);
  vec3 rw = reflect(normalize(vWV), normalize(vWN));
  vec3 sky = mix(uSkyLo, uSkyHi, smoothstep(-0.02, 0.45, rw.y));
  sky *= rw.y < 0.0 ? 0.18 : 1.0;
  vec3 outc = colr * (1.0 - fres) + sky * (fres * uRefl + 0.035);
#ifdef CURTAIN
  vec3 wallCol = vCol;
  float ndl = max(dot(normalize(vWN), uSun), 0.0);
  float band = step(fract(p.y / uWin.y + lo.y), 0.06) * 0.25;
  vec3 facade = wallCol * (vec3(1.0, 0.62, 0.52) * ndl * 0.4 + uFill * 0.75 + 0.03) * (1.0 - band);
  if (uRefl > 0.99) { facade = wallCol * 0.06; outc *= mix(vec3(0.55, 0.6, 0.75), vec3(1.0), float(lit)); }
  outc = mix(facade, outc, isGlass);
#endif
  gl_FragColor = vec4(outc, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
function glassMaterial({ w = 1.2, h = 2.4, yr = [-1, 2.6], depth = 4, shop = 0, curtain = false, frac = [0.6, 0.5], refl = 0.9, base = 0.06 } = {}) {
  return new THREE.ShaderMaterial({
    defines: curtain ? { CURTAIN: '' } : {},
    uniforms: Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uWin: { value: new V2(w, h) }, uYR: { value: new V2(yr[0], yr[1]) }, uDepth: { value: depth }, uShop: { value: shop },
      uFrac: { value: new V2(frac[0], frac[1]) }, uRefl: { value: refl }, uBase: { value: base },
    }]), { uLit: U.uLit, uTime: U.uTime, uSkyLo: U.uSkyLo, uSkyHi: U.uSkyHi, uFill: U.uFill, uSun: U.uSun }),
    vertexShader: GLASS_VERT, fragmentShader: GLASS_FRAG, fog: true,
  });
}

// ------------------------------------------------------------------------------------------------
// Geometry helpers
// ------------------------------------------------------------------------------------------------
function norm(g) {
  let n = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k);
  if (!n.attributes.normal) n.computeVertexNormals();
  if (!n.attributes.uv) n.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2));
  n.clearGroups(); n.morphAttributes = {};
  return n;
}
function merge(list) { const g = mergeGeometries(list.map(norm), false); g.computeBoundingSphere(); return g; }

// Merges everything added for one block into one mesh per material (vertex colour = per-building tint).
class Bucket {
  constructor() { this.map = new Map(); }
  add(mat, geo, tint = WHITE) {
    const g = norm(geo); const n = g.attributes.position.count, c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { c[i * 3] = tint.r; c[i * 3 + 1] = tint.g; c[i * 3 + 2] = tint.b; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    if (!this.map.has(mat)) this.map.set(mat, []);
    this.map.get(mat).push(g);
  }
  flush(parent, shadows = true) {
    let calls = 0;
    for (const [mat, list] of this.map) {
      const g = mergeGeometries(list, false); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat); m.castShadow = shadows && !mat.transparent && !mat.userData.noShadow && !mat.isShaderMaterial && !mat.alphaTest; m.receiveShadow = !mat.isShaderMaterial;
      parent.add(m); calls++;
    }
    this.map.clear(); return calls;
  }
}
// Faces of an axis-aligned rect: 0 S(-z) 1 E(+x) 2 N(+z) 3 W(-x). Local frame: +x = viewer's right, +z = outward.
const FACE_ROT = [PI, PI / 2, 0, -PI / 2];
function faceOf(r, f) {
  const cx = f === 1 ? r.x1 : f === 3 ? r.x0 : (r.x0 + r.x1) / 2;
  const cz = f === 0 ? r.z0 : f === 2 ? r.z1 : (r.z0 + r.z1) / 2;
  const len = f % 2 === 0 ? r.x1 - r.x0 : r.z1 - r.z0;
  const M = new THREE.Matrix4().makeRotationY(FACE_ROT[f]).setPosition(cx, 0, cz);
  return { f, cx, cz, len, M, rot: FACE_ROT[f] };
}
const T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
function lquad(xa, xb, ya, yb, z = 0) { const g = new THREE.PlaneGeometry(Math.max(xb - xa, 1e-3), Math.max(yb - ya, 1e-3)); g.translate((xa + xb) / 2, (ya + yb) / 2, z); return g; }
function localUV(g, uOff = 0) { const p = g.attributes.position, uv = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) + uOff; uv[i * 2 + 1] = p.getY(i); } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g; }
function lbox(w, h, d, x, y, z) {
  const g = new THREE.BoxGeometry(w, h, d); const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const k = f * 4 + i; uv.setXY(k, uv.getX(k) * dims[f][0], uv.getY(k) * dims[f][1]); }
  g.translate(x, y, z); return g;
}
function lcyl(rt, rb, h, x, y, z, seg = 12, open = false, ts = 0, tl = PI * 2) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open, ts, tl); const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * tl * Math.max(rt, rb), uv.getY(i) * h);
  g.translate(x, y, z); return g;
}

// Opening outline (CCW from bottom-left): width w, height h, arch rise (0 = flat, w/2 = round, small = segmental).
function outline(w, h, rise, inset = 0, bottom = inset, segs = 8) {
  const hw = w / 2 - inset, sp = h - rise, pts = [new V2(-hw, bottom), new V2(hw, bottom)];
  if (rise > 0.001) { pts.push(new V2(hw, sp)); for (let i = 1; i < segs; i++) { const a = i / segs * PI; pts.push(new V2(Math.cos(a) * hw, sp + Math.sin(a) * (rise - inset))); } pts.push(new V2(-hw, sp)); }
  else { pts.push(new V2(hw, h - inset)); pts.push(new V2(-hw, h - inset)); }
  return pts;
}
function revealGeo(pts, D) {
  const pos = [], uv = []; let run = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length], L = p.distanceTo(q);
    const P0 = [p.x, p.y, 0], Q0 = [q.x, q.y, 0], Q1 = [q.x, q.y, -D], P1 = [p.x, p.y, -D];
    pos.push(...P0, ...Q0, ...Q1, ...P0, ...Q1, ...P1);
    uv.push(run, 0, run + L, 0, run + L, D, run, 0, run + L, D, run, D); run += L;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); return g;
}
function ringGeo(outer, inner, depth) {
  const s = new THREE.Shape(outer); s.holes.push(new THREE.Path(inner.slice().reverse()));
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 1 });
}
// Wall with rectangular/arched holes. cols: [{t, w, b, h, rise}] (b = sill height above floor), same every floor.
function wallWithOpenings(B, mat, F, y0, floors, fh, cols, tint, uOff, yTop) {
  const len = F.len, top = yTop ?? y0 + floors * fh;
  const sorted = cols.slice().sort((a, b) => a.t - b.t);
  let x = -len / 2;
  const add = (g) => B.add(mat, localUV(g, uOff).applyMatrix4(F.M), tint);
  for (const c of sorted) { if (c.t - c.w / 2 > x + 0.01) add(lquad(x, c.t - c.w / 2, y0, top)); x = Math.max(x, c.t + c.w / 2); }
  if (x < len / 2 - 0.01) add(lquad(x, len / 2, y0, top));
  const PAD = 0.1;
  for (const c of sorted) {
    const xa = c.t - c.w / 2, xb = c.t + c.w / 2;
    let yb = y0;                                     // running bottom of the strip above/below openings
    for (let k = 0; k < floors; k++) {
      const fy = y0 + k * fh, ob = fy + c.b, ot = ob + c.h;
      if (ob > yb + 0.01) add(lquad(xa, xb, yb, ob));
      if (c.rise > 0.001) {
        const s = new THREE.Shape(); s.moveTo(-c.w / 2, 0); s.lineTo(-c.w / 2, c.rise + PAD); s.lineTo(c.w / 2, c.rise + PAD); s.lineTo(c.w / 2, 0);
        s.absellipse(0, 0, c.w / 2, c.rise, 0, PI, false);
        const g = new THREE.ShapeGeometry(s, 8); g.translate(c.t, ot - c.rise, 0); add(g);
        yb = ot + PAD;
      } else yb = ot;
    }
    if (top > yb + 0.01) add(lquad(xa, xb, yb, top));
  }
}

// ------------------------------------------------------------------------------------------------
// Window modules (instanced city-wide): reveal, stone surround + sill + keystone, frame + glazing bars,
// interior-mapped glass, louvered shutter leaves.
// ------------------------------------------------------------------------------------------------
const WIN = new Map();
function winType(spec) {
  const s = Object.assign({ w: 1.1, h: 2.2, rise: 0, depth: 0.32, frame: 0.07, mull: 'center', transom: true, sill: true, surround: 0.16, keystone: false, hood: false, room: [-0.9, 2.7], shop: 0, roomDepth: 4 }, spec);
  const key = JSON.stringify(s);
  if (!WIN.has(key)) WIN.set(key, { s, items: [], leaves: [] });
  return WIN.get(key);
}
function placeWindow(type, M, o) {
  type.items.push({ m: M, frame: o.frame, reveal: o.reveal, trim: o.trim });
  if (o.shutter) {
    const s = type.s, lw = s.w / 2 - 0.01, lh = s.h - s.rise;
    const sides = [-1, 1];
    for (const k of sides) {
      const L = o.shutter.open ? T(k * (s.w / 2 + s.surround + 0.02 + lw / 2), 0, 0.07) : T(k * (lw / 2 + 0.005), 0, -0.11);
      type.leaves.push({ m: M.clone().multiply(L), c: o.shutter.col });
    }
  }
}
function moduleGeos(s) {
  const D = s.depth, fw = s.frame;
  const out = { reveal: revealGeo(outline(s.w, s.h, s.rise), D) };
  const g = new THREE.ShapeGeometry(new THREE.Shape(outline(s.w, s.h, s.rise)), 8); g.translate(0, 0, -D + 0.07); out.glass = g;
  const fr = [ringGeo(outline(s.w, s.h, s.rise), outline(s.w, s.h, s.rise, fw), 0.06).translate(0, 0, -D + 0.04)];
  const zf = -D + 0.08, top = s.rise > 0 ? s.h - 0.02 : s.h;
  if (s.mull === 'center' || s.mull === 'cross') fr.push(lbox(fw * 0.7, top, 0.05, 0, top / 2, zf));
  if (s.mull === 'thirds') for (const k of [-1, 1]) fr.push(lbox(fw * 0.7, s.h, 0.05, k * s.w / 6, s.h / 2, zf));
  if (s.transom) { const ty = s.rise > 0 ? s.h - s.rise : s.h * 0.74; fr.push(lbox(s.w, fw * 0.7, 0.05, 0, ty, zf)); }
  if (s.rise > 0.3) for (const a of [PI / 4, 3 * PI / 4]) { const r = s.rise * 0.9; const b = lbox(fw * 0.5, r, 0.04, 0, r / 2, 0); b.rotateZ(a - PI / 2); b.translate(0, s.h - s.rise, zf); fr.push(b); }
  out.frame = merge(fr);
  const dr = [];
  if (s.surround > 0) dr.push(ringGeo(outline(s.w, s.h, s.rise, -s.surround, 0), outline(s.w, s.h, s.rise), 0.05));
  if (s.sill) dr.push(lbox(s.w + 0.36, 0.09, 0.24, 0, -0.045, 0.06));
  if (s.keystone && s.rise > 0) dr.push(lbox(0.24, 0.36, 0.11, 0, s.h + 0.04, 0.05));
  if (s.hood) { dr.push(lbox(s.w + 0.8, 0.12, 0.24, 0, s.h + s.surround + 0.35, 0.1)); dr.push(lbox(s.w + 0.6, 0.08, 0.16, 0, s.h + s.surround + 0.27, 0.06)); }
  out.dress = dr.length ? merge(dr) : null;
  out.leaf = lbox(s.w / 2 - 0.01, s.h - s.rise, 0.035, 0, (s.h - s.rise) / 2, 0);
  return out;
}
function instanced(geo, mat, items, colorKey, { shadow = false } = {}) {
  if (!items.length) return null;
  const im = new THREE.InstancedMesh(geo, mat, items.length);
  items.forEach((it, i) => { im.setMatrixAt(i, it.m); if (colorKey) im.setColorAt(i, it[colorKey] || WHITE); });
  im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
  im.castShadow = shadow; im.receiveShadow = true; im.computeBoundingSphere();
  return im;
}
function buildWindows(parent, K) {
  let calls = 0, count = 0;
  for (const t of WIN.values()) {
    if (!t.items.length) continue;
    const s = t.s, G = moduleGeos(s);
    const gm = glassMaterial({ w: s.w, h: s.h, yr: s.room, depth: s.roomDepth, shop: s.shop, refl: s.shop ? 0.5 : 0.95 });
    for (const m of [instanced(G.reveal, K.reveal, t.items, 'reveal'), G.dress && instanced(G.dress, K.dress, t.items, 'trim'),
      instanced(G.frame, K.frame, t.items, 'frame'), instanced(G.glass, gm, t.items), instanced(G.leaf, K.leaf, t.leaves, 'c')]) if (m) { m.userData.kind = 'window'; parent.add(m); calls++; }
    count += t.items.length;
  }
  return { calls, count };
}

// ------------------------------------------------------------------------------------------------
// Instanced props + glow points
// ------------------------------------------------------------------------------------------------
function makeProps() { return { ac: [], tank: [], solar: [], dish: [], pot: [], leaf: [], bloom: [], jasmine: [], table: [], chair: [], baluster: [], lampPost: [] }; }
function propGeos() {
  const ac = merge([lbox(0.82, 0.56, 0.3, 0, 0.28, 0.15), lbox(0.05, 0.05, 0.36, -0.3, -0.02, 0.18), lbox(0.05, 0.05, 0.36, 0.3, -0.02, 0.18)]);
  const tank = lcyl(0.62, 0.62, 1.35, 0, 0.9, 0, 14);
  const tankLeg = merge([lbox(1.3, 0.08, 1.3, 0, 0.2, 0), lcyl(0.62, 0.62, 1.35, 0, 0.9, 0, 14)]);
  const panel = merge([(() => { const b = lbox(1.0, 0.06, 2.0, 0, 0, 0); b.rotateX(-0.6); b.translate(0, 0.85, 0.2); return b; })()]);
  const solarTank = (() => { const c = lcyl(0.28, 0.28, 1.3, 0, 0, 0, 10); c.rotateZ(PI / 2); c.translate(0, 1.55, -0.55); return c; })();
  const dish = (() => { const s = new THREE.SphereGeometry(0.45, 14, 6, 0, PI * 2, 0, 0.7); s.rotateX(-PI / 2 + 0.5); s.translate(0, 0.9, 0); return merge([s, lcyl(0.03, 0.03, 0.9, 0, 0.45, 0, 5)]); })();
  const pot = lcyl(0.2, 0.15, 0.36, 0, 0.18, 0, 10);
  const blob = new THREE.IcosahedronGeometry(0.36, 0);
  const table = merge([lcyl(0.38, 0.38, 0.04, 0, 0.74, 0, 16), lcyl(0.04, 0.04, 0.72, 0, 0.36, 0, 6), lcyl(0.25, 0.25, 0.03, 0, 0.015, 0, 12)]);
  const chair = merge([lbox(0.42, 0.04, 0.42, 0, 0.45, 0), lbox(0.42, 0.42, 0.04, 0, 0.68, -0.2), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => lbox(0.03, 0.45, 0.03, a * 0.19, 0.225, b * 0.19))]);
  const baluster = new THREE.LatheGeometry([[0.07, 0], [0.045, 0.14], [0.08, 0.4], [0.04, 0.64], [0.065, 0.72], [0.065, 0.78]].map(([r, y]) => new V2(r, y)), 6);
  return { ac, tank, tankLeg, panel, solarTank, dish, pot, blob, table, chair, baluster };
}
function buildProps(parent, P, K) {
  const G = propGeos(); let calls = 0;
  const add = (m) => { if (m) { m.userData.kind = 'prop'; parent.add(m); calls++; } };
  add(instanced(G.ac, K.ac, P.ac, 'c', { shadow: true }));
  add(instanced(G.tankLeg, K.tank, P.tank, 'c', { shadow: true }));
  add(instanced(G.panel, K.solarPanel, P.solar, null));
  add(instanced(G.solarTank, K.tank, P.solar, null, { shadow: true }));
  add(instanced(G.dish, K.dish, P.dish, null));
  add(instanced(G.pot, K.pot, P.pot, null));
  add(instanced(G.blob, K.leaf2, P.leaf, 'c'));
  add(instanced(G.blob, K.bloom, P.bloom, 'c'));
  add(instanced(G.blob, K.jasmine, P.jasmine, null));
  add(instanced(G.table, K.metalDark, P.table, null, { shadow: true }));
  add(instanced(G.chair, K.rattan, P.chair, null, { shadow: true }));
  add(instanced(G.baluster, K.balusterMat, P.baluster, null));
  return calls;
}

// Additive glow points (lamps, lanterns, shop spill): one draw, world-size, fogged manually.
function glowPoints(list) {
  const n = list.length, pos = new Float32Array(n * 3), colr = new Float32Array(n * 3), size = new Float32Array(n);
  list.forEach((p, i) => { pos.set([p.x, p.y, p.z], i * 3); colr.set([p.r, p.g, p.b], i * 3); size[i] = p.s; });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aColor', new THREE.BufferAttribute(colr, 3)); g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 400 }, uFog: { value: 0.0024 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    vertexShader: `attribute vec3 aColor; attribute float aSize; uniform float uScale; uniform float uFog; varying vec3 vC;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; float d = -mv.z;
        gl_PointSize = clamp(aSize * uScale / max(d, 0.5), 0.0, 160.0); float f = exp(-pow(uFog * d, 2.0)) * smoothstep(2.0, 9.0, d); vC = aColor * f; }`,
    fragmentShader: `varying vec3 vC; void main(){ vec2 p = gl_PointCoord - 0.5; float r = dot(p,p) * 4.0; float a = exp(-r * 4.5) * (1.0 - r); if (a <= 0.0) discard; gl_FragColor = vec4(vC * a, 1.0); }`,
  });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false;
  const v = new V2();
  pts.onBeforeRender = (renderer, scene, camera) => { renderer.getDrawingBufferSize(v); m.uniforms.uScale.value = v.y * 0.5 * camera.projectionMatrix.elements[5]; if (scene.fog && scene.fog.density) m.uniforms.uFog.value = scene.fog.density; };
  return pts;
}

// ------------------------------------------------------------------------------------------------
// Materials kit (shared by every block)
// ------------------------------------------------------------------------------------------------
let KIT = null;
function kit() {
  if (KIT) return KIT;
  const K = {};
  K.stone = pbrMat('sandstone_blocks_08', 3, { grime: 1, normal: 1.1 });
  K.plaster = pbrMat('white_plaster_02', 1.8, { grime: 0.55, normal: 0.7 });
  K.painted = pbrMat('painted_plaster_wall', 2.6, { grime: 0.9, normal: 0.8 });
  K.trim = pbrMat('white_plaster_02', 1.8, { normal: 0.5 });
  K.trimStone = pbrMat('sandstone_blocks_08', 3, { normal: 0.8 });
  K.roof = pbrMat('clay_roof_tiles_02', 2.4, { normal: 1.3, color: 0xe0a088 });
  K.flatRoof = pbrMat('painted_plaster_wall', 3, { color: 0x8a7c72, normal: 0.6 });
  K.reveal = pbrMat('white_plaster_02', 1.8, { vertexColors: false, normal: 0.5 });
  K.dress = pbrMat('sandstone_blocks_08', 3, { vertexColors: false, normal: 0.7 });
  K.frame = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.05 });
  const lv = louverTextures();
  K.leaf = new THREE.MeshStandardMaterial({ map: lv.map, normalMap: lv.normalMap, roughness: 0.6, color: 0xffffff });
  K.iron = new THREE.MeshStandardMaterial({ map: ironTexture(), color: 0x2a2523, metalness: 0.55, roughness: 0.42, alphaTest: 0.5, side: THREE.DoubleSide });
  K.iron.userData.noShadow = false;
  K.metalDark = new THREE.MeshStandardMaterial({ color: 0x24201f, metalness: 0.7, roughness: 0.35 });
  K.metalLight = new THREE.MeshStandardMaterial({ color: 0xe8e6e2, metalness: 0.4, roughness: 0.35 });
  K.glassRail = new THREE.MeshStandardMaterial({ color: 0x9fb8c8, roughness: 0.05, metalness: 0.5, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide });
  K.neonPink = new THREE.MeshBasicMaterial({ color: new THREE.Color(4.0, 0.7, 2.2), toneMapped: false });
  K.neonWarm = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.6, 0.85), toneMapped: false });
  K.neonCyan = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 2.0, 2.6), toneMapped: false });
  K.sign = signAtlas();
  K.awn = [['#c0177a', '#f3e6ea', false], ['#b8125f', '#f6e8ee', true], ['#1f5a45', '#efe6d4', true], ['#6a1f2c', '#efe2cc', false], ['#d24a8a', '#fff', true]]
    .map(([a, b, s]) => new THREE.MeshStandardMaterial({ map: awningTexture(a, b, s), roughness: 0.8, side: THREE.DoubleSide }));
  K.ac = new THREE.MeshStandardMaterial({ map: grilleTexture(), roughness: 0.6, color: 0xffffff });
  K.tank = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 });
  K.solarPanel = new THREE.MeshStandardMaterial({ color: 0x1a2a4a, roughness: 0.15, metalness: 0.7 });
  K.dish = new THREE.MeshStandardMaterial({ color: 0xe6e3dc, roughness: 0.5, side: THREE.DoubleSide });
  K.pot = new THREE.MeshStandardMaterial({ color: 0xa4553a, roughness: 0.85 });
  K.leaf2 = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, flatShading: true });
  K.leafMat = K.leaf2;
  K.bloom = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, flatShading: true, emissive: 0x3a0420, emissiveIntensity: 0.6 });
  K.jasmine = new THREE.MeshStandardMaterial({ color: 0xfff8ee, roughness: 0.7, flatShading: true, emissive: 0x4a4436, emissiveIntensity: 0.5 });
  K.rattan = new THREE.MeshStandardMaterial({ color: 0x9a6b42, roughness: 0.8 });
  K.balusterMat = pbrMat('white_plaster_02', 1.8, { vertexColors: false, color: 0xf2e9dc, normal: 0.4 });
  K.paving = pbrMat('sandstone_blocks_08', 1.5, { color: 0xd8c4b0, rough: 0.7, normal: 0.6 });
  K.ceiling = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, vertexColors: true });
  K.wood = new THREE.MeshStandardMaterial({ color: 0x5a3a26, roughness: 0.6 });
  for (const m of [K.frame, K.leaf, K.ceiling, K.wood, K.metalLight, K.pot, K.tank, K.ac, K.dish, K.rattan]) patchMat(m, 0);
  KIT = K; return K;
}
// glossy paint colours (sRGB hex → linear)
const PAL = {
  stone: ['#fff6ea', '#fffaf2', '#fff0e2', '#f9efe0', '#fff3dc'],
  plaster: ['#f7f1e7', '#f4ead8', '#efe7dd', '#f6e6d2', '#ece2d4', '#f2dccb', '#efe2c4'],
  painted: ['#ebe5da', '#e2dcd2', '#e9e0d0', '#dcd6cc', '#e8dccb'],
  moderne: ['#fbf8f3', '#f8f2e8', '#f9f5f2', '#f4efe8'],
  shutter: ['#4f8a74', '#55918f', '#5e7d55', '#5b84a0', '#4f8a74', '#55918f', '#8a6a50'],
  frame: ['#f2eee6', '#efe9dd', '#3b4a3a', '#5a3b28'],
};
const pick = (a, R) => a[Math.floor(R() * a.length)];

// ------------------------------------------------------------------------------------------------
// Roofs
// ------------------------------------------------------------------------------------------------
function hipRoof(x0, x1, z0, z1, y0, pitch = 0.5, ov = 0.55, tile = 1) {
  let W = x1 - x0 + 2 * ov, D = z1 - z0 + 2 * ov; const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const swap = D > W; if (swap) [W, D] = [D, W];
  const hh = D / 2 * pitch, rl = (W - D) / 2, k = Math.sqrt(1 + pitch * pitch);
  const A = [-W / 2, 0, -D / 2], B = [W / 2, 0, -D / 2], C = [W / 2, 0, D / 2], Dd = [-W / 2, 0, D / 2], R1 = [-rl, hh, 0], R2 = [rl, hh, 0];
  const faces = [
    [[A, R2, B], [A, R1, R2], (p) => [p[0], (p[2] + D / 2) * k]],
    [[Dd, C, R2], [Dd, R2, R1], (p) => [-p[0], (D / 2 - p[2]) * k]],
    [[A, Dd, R1], null, (p) => [-p[2], (p[0] + W / 2) * k]],
    [[B, R2, C], null, (p) => [p[2], (W / 2 - p[0]) * k]],
  ];
  const pos = [], uv = [];
  for (const [t1, t2, fuv] of faces) for (const tri of [t1, t2]) if (tri) for (const p of tri) { pos.push(...p); uv.push(...fuv(p)); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (swap) g.rotateY(PI / 2);
  g.translate(cx, y0, cz); g.computeVertexNormals();
  return { geo: g, ridge: y0 + hh };
}
function roundedRect(x0, z0, x1, z1, r) {
  const s = new THREE.Shape(); s.moveTo(x0 + r, z0); s.lineTo(x1 - r, z0); s.absarc(x1 - r, z0 + r, r, -PI / 2, 0, false);
  s.lineTo(x1, z1 - r); s.absarc(x1 - r, z1 - r, r, 0, PI / 2, false); s.lineTo(x0 + r, z1); s.absarc(x0 + r, z1 - r, r, PI / 2, PI, false);
  s.lineTo(x0, z0 + r); s.absarc(x0 + r, z0 + r, r, PI, PI * 1.5, false); return s;
}
// horizontal plate from a shape in (x, z): occupies y ∈ [y - d, y]
function plate(shape, d, y, segs = 6) { const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false, curveSegments: segs }); g.rotateX(PI / 2); g.translate(0, y, 0); return g; }
function ringShape(x0, z0, x1, z1, r, w) { const s = roundedRect(x0, z0, x1, z1, r); const inner = roundedRect(x0 + w, z0 + w, x1 - w, z1 - w, Math.max(0.05, r - w)); s.holes.push(new THREE.Path(inner.getPoints(8).reverse())); return s; }

// ------------------------------------------------------------------------------------------------
// Building pieces
// ------------------------------------------------------------------------------------------------
const STY = {
  heritage: { wall: 'stone', fh: 4.3, gH: 4.8, bay: 3.6, sillH: 0.85, shutters: 0.85, balcony: 'liwan', ac: 0.04,
    win: { w: 1.05, h: 2.5, rise: 0.525, surround: 0.17, keystone: true, room: [-0.85, 3.4] },
    liwan: { w: 0.78, h: 3.05, rise: 0.39, surround: 0.08, sill: false, room: [-0.05, 4.1], mull: 'center', keystone: false } },
  mandate: { wall: 'plaster', fh: 3.7, gH: 4.6, bay: 3.15, sillH: 0.95, shutters: 0.8, balcony: 'door', doorProb: 0.5, ac: 0.1,
    win: { w: 1.0, h: 1.75, rise: 0.15, surround: 0.14, keystone: true, room: [-0.95, 2.65] },
    door: { w: 1.15, h: 2.5, rise: 0.17, surround: 0.14, keystone: true, sill: false, room: [-0.05, 3.5] } },
  sixties: { wall: 'painted', fh: 3.2, gH: 4.4, bay: 3.0, sillH: 0.95, shutters: 0, balcony: 'band', ac: 0.3,
    win: { w: 2.2, h: 1.45, rise: 0, mull: 'thirds', transom: false, surround: 0, frame: 0.05, depth: 0.24, room: [-0.95, 2.15] } },
  hotel: { wall: 'stone', fh: 3.8, gH: 6, bay: 3.3, sillH: 0.05, shutters: 0.55, balcony: 'door', doorProb: 1, ac: 0,
    door: { w: 1.3, h: 2.75, rise: 0.65, surround: 0.18, keystone: true, hood: false, sill: false, room: [-0.05, 3.6] } },
  serail: { wall: 'stone', fh: 4.6, gH: 5, bay: 3.0, sillH: 0.9, shutters: 0.5, balcony: null, ac: 0,
    win: { w: 1.1, h: 2.6, rise: 0.55, surround: 0.2, keystone: true, room: [-0.9, 3.6] } },
};
const SHOP = { w: 2.7, h: 3.0, rise: 0, depth: 0.35, frame: 0.08, mull: 'center', transom: true, sill: false, surround: 0, shop: 1, room: [-0.3, 3.6], roomDepth: 5 };
const SHOP_ARCH = { w: 2.6, h: 3.6, rise: 1.3, depth: 0.35, frame: 0.08, mull: 'center', transom: true, sill: false, surround: 0.12, shop: 1, room: [-0.3, 4.2], roomDepth: 5 };

function balcony(ctx, F, t, y, w, d, style, R, tint) {
  const { B, K, P } = ctx, add = (m, g, c) => B.add(m, g.applyMatrix4(F.M), c);
  add(K.trimStone, lbox(w, 0.16, d, t, y - 0.08, d / 2), tint);
  if (style !== 'band') for (const k of [-1, 1]) add(K.trimStone, lbox(0.18, 0.32, d * 0.8, t + k * (w / 2 - 0.25), y - 0.3, d * 0.4), tint);
  const rail = [localUV(lquad(t - w / 2, t + w / 2, y, y + 1.0, d - 0.04), 0)];
  for (const k of [-1, 1]) { const g = new THREE.PlaneGeometry(d - 0.04, 1.0); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (d - 0.04), uv.getY(i)); g.rotateY(PI / 2); g.translate(t + k * w / 2, y + 0.5, (d - 0.04) / 2); rail.push(g); }
  for (const g of rail) add(K.iron, g);
  add(K.metalDark, lbox(w + 0.04, 0.05, 0.07, t, y + 1.02, d - 0.04));
  // life on the balcony: pots, plants, jasmine, sometimes a cascade of bougainvillea
  if (R() < 0.55) {
    const n = 1 + Math.floor(R() * 3);
    for (let i = 0; i < n; i++) {
      const px = t + (R() - 0.5) * (w - 0.6), pz = 0.25 + R() * (d - 0.5);
      const M = F.M.clone().multiply(T(px, y, pz)); P.pot.push({ m: M });
      const s = 0.6 + R() * 0.6, lc = new THREE.Color().setHSL(0.25 + R() * 0.1, 0.45, 0.24 + R() * 0.12);
      for (let b = 0; b < 4; b++) P.leaf.push({ m: M.clone().multiply(T((R() - 0.5) * 0.45 * s, (0.45 + R() * 0.55) * s, (R() - 0.5) * 0.45 * s)).multiply(new THREE.Matrix4().makeScale(s * 0.55, s * 0.7, s * 0.55)), c: lc });
      if (R() < 0.35) for (let j = 0; j < 6; j++) P.jasmine.push({ m: M.clone().multiply(T((R() - 0.5) * 0.5 * s, (0.4 + R() * 0.5) * s, (R() - 0.5) * 0.5 * s)).multiply(new THREE.Matrix4().makeScale(0.22, 0.22, 0.22)) });
    }
  }
  if (!ctx.noBloom && R() < 0.12) bougainvillea(ctx, F, t + (R() - 0.5) * w * 0.6, y + 1.0, d + 0.1, 2 + R() * 4, R);
}
function bougainvillea(ctx, F, t, yTop, z, drop, R) {
  const { P } = ctx;
  const n = Math.floor(22 + drop * 16);
  for (let i = 0; i < n; i++) {
    const f = R(), y = yTop - f * drop, spread = 0.4 + (1 - f) * 1.0 + f * 0.3;
    const M = F.M.clone().multiply(T(t + (R() - 0.5) * spread * 2, y, z + R() * 0.25)).multiply(new THREE.Matrix4().makeScale(0.17 + R() * 0.25, 0.16 + R() * 0.2, 0.17 + R() * 0.2));
    if (R() < 0.62) P.bloom.push({ m: M, c: new THREE.Color().setHSL(0.9 + R() * 0.06, 0.75, 0.42 + R() * 0.12) });
    else P.leaf.push({ m: M, c: new THREE.Color().setHSL(0.28, 0.45, 0.22 + R() * 0.1) });
  }
}
function awning(ctx, F, t, w, y, depth, mat) {
  const { B } = ctx;
  const pos = [t - w / 2, y, 0, t + w / 2, y, 0, t + w / 2, y - 0.55, depth, t - w / 2, y, 0, t + w / 2, y - 0.55, depth, t - w / 2, y - 0.55, depth];
  const uv = [0, 1, w / 1.5, 1, w / 1.5, 0, 0, 1, w / 1.5, 0, 0, 0];
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
  B.add(mat, g.applyMatrix4(F.M));
  const v = lquad(t - w / 2, t + w / 2, y - 0.85, y - 0.55, depth); const u = v.attributes.uv; for (let i = 0; i < u.count; i++) u.setX(i, u.getX(i) * w / 1.5);
  B.add(mat, v.applyMatrix4(F.M));
  for (const k of [-1, 1]) { const s = new THREE.BufferGeometry(); s.setAttribute('position', new THREE.Float32BufferAttribute([t + k * w / 2, y, 0, t + k * w / 2, y - 0.55, depth, t + k * w / 2, y - 0.85, depth], 3)); s.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 0.5, 0.3, 0.5, 0], 2)); s.computeVertexNormals(); B.add(mat, s.applyMatrix4(F.M)); }
}
// Shopfront wall (one storey) with modelled shop windows, fascia signs, optional awnings and warm spill.
function shopfront(ctx, F, gH, tint, wallMat, R, o = {}) {
  const { B, K, glows } = ctx;
  const n = Math.max(1, Math.round(F.len / (o.arch ? 3.8 : 4.3)));
  const sw = F.len / n, type = winType(o.arch ? SHOP_ARCH : SHOP);
  const cols = []; const frameC = col(pick(['#1e1a18', '#2b2320', '#3a2a22', '#20302a', '#e9e4da'], R));
  for (let i = 0; i < n; i++) {
    const t = -F.len / 2 + (i + 0.5) * sw;
    cols.push({ t, w: type.s.w, b: 0.3, h: type.s.h, rise: type.s.rise });
    placeWindow(type, F.M.clone().multiply(T(t, 0.3, 0)), { frame: frameC, reveal: tint, trim: tint });
    if (!o.noSign && gH >= 4.3) {
      const cell = Math.floor(R() * 32), cu = (cell % 2) / 2, cv = 1 - (Math.floor(cell / 2) + 1) / 16;
      const sg = lquad(t - 1.35, t + 1.35, 3.62, 4.04, 0.09);
      const uv = sg.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, cu + uv.getX(k) * 0.5, cv + uv.getY(k) / 16);
      B.add(K.sign, sg.applyMatrix4(F.M));
      B.add(K.metalDark, lbox(2.86, 0.5, 0.06, t, 3.83, 0.05).applyMatrix4(F.M));
    }
    if (o.awning && R() < o.awning) awning(ctx, F, t, sw - 0.5, gH >= 4.3 ? 3.4 : 3.2, 1.5, o.awnMat || pick(K.awn, R));
    if (gH >= 4.4 && R() < (o.neon ?? 0.22)) {
      const cell = Math.floor(R() * NEON_WORDS.length), cu = (cell % 2) / 2, cv = 1 - (Math.floor(cell / 2) + 1) / 8;
      const ng = lquad(t - 1.3, t + 1.3, 4.08, 4.73, 0.16); const uv = ng.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, cu + uv.getX(k) * 0.5, cv + uv.getY(k) / 8);
      B.add(neonAtlas(), ng.applyMatrix4(F.M));
      const np = new V3(t, 4.4, 0.8).applyMatrix4(F.M); const hx = NEON_WORDS[cell][1]; const nc = new THREE.Color(hx);
      glows.push({ x: np.x, y: np.y, z: np.z, r: nc.r, g: nc.g, b: nc.b, s: 3.2 });
    }
    const p = new V3(t, 1.6, 1.2).applyMatrix4(F.M); glows.push({ x: p.x, y: p.y, z: p.z, r: 0.6, g: 0.36, b: 0.18, s: 2.8 });
  }
  wallWithOpenings(B, wallMat, F, 0, 1, gH, cols, tint, 0, gH);
}
// Souk-style stone arcade along a face (outer wall at the lot edge, shops recessed by `depth`).
function arcade(ctx, F, gH, depth, tint, R) {
  const { B, K, glows } = ctx;
  const n = Math.max(1, Math.round(F.len / 3.8)), pitch = F.len / n, pier = 0.75, aw = pitch - pier, spring = Math.min(gH - 0.9 - aw / 2, 3.1);
  const s = new THREE.Shape(); const L = F.len / 2;
  s.moveTo(-L, 0); s.lineTo(L, 0); s.lineTo(L, gH); s.lineTo(-L, gH); s.lineTo(-L, 0);
  const shape = new THREE.Shape(); shape.moveTo(-L, gH); shape.lineTo(-L, 0);
  for (let i = 0; i < n; i++) {
    const c = -L + (i + 0.5) * pitch;
    shape.lineTo(c - aw / 2, 0); shape.lineTo(c - aw / 2, spring); shape.absarc(c, spring, aw / 2, PI, 0, true); shape.lineTo(c + aw / 2, 0);
    const p = new V3(c, spring + aw / 2 - 0.8, -depth * 0.45).applyMatrix4(F.M); glows.push({ x: p.x, y: p.y, z: p.z, r: 1.0, g: 0.6, b: 0.28, s: 2.2 });
  }
  shape.lineTo(L, 0); shape.lineTo(L, gH); shape.lineTo(-L, gH);
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.7, bevelEnabled: false, curveSegments: 10 }); g.translate(0, 0, -0.7);
  B.add(K.stone, g.applyMatrix4(F.M), tint);
  B.add(K.trimStone, lbox(F.len + 0.3, 0.35, 0.3, 0, gH - 0.18, 0.12).applyMatrix4(F.M), tint);
  const ceil = new THREE.PlaneGeometry(F.len, depth); ceil.rotateX(PI / 2); ceil.translate(0, gH - 0.02, -depth / 2);
  B.add(K.ceiling, ceil.applyMatrix4(F.M), new THREE.Color(0.55, 0.42, 0.34));
  const fl = new THREE.PlaneGeometry(F.len, depth); fl.rotateX(-PI / 2); fl.translate(0, 0.07, -depth / 2); localUV(fl);
  const flu = fl.attributes.uv, flp = fl.attributes.position; for (let i = 0; i < flu.count; i++) flu.setXY(i, flp.getX(i), flp.getZ(i));
  B.add(K.paving, fl.applyMatrix4(F.M));
}

// Generic lot: heritage / mandate / sixties / hotel / serail.
function buildLot(ctx, lot, R) {
  const { B, K, P, solids } = ctx;
  const st = STY[lot.style];
  const wallMat = st.wall === 'stone' ? K.stone : st.wall === 'plaster' ? K.plaster : K.painted;
  const tint = jitter(col(pick(PAL[st.wall], R)), R, 0.04);
  const trimT = st.wall === 'stone' ? tint : col(pick(['#f4ead8', '#efe3cc', '#f7f1e6'], R));
  const frameC = col(pick(PAL.frame, R)), shutC = col(pick(PAL.shutter, R));
  const revealC = tint.clone().multiplyScalar(0.92);
  const gH = lot.gH ?? st.gH, fh = st.fh, floors = lot.floors, top = gH + floors * fh;
  const rect = lot;
  for (let f = 0; f < 4; f++) {
    const street = lot.street[f], F = faceOf(rect, f), uOff = R() * 50;
    // --- ground floor
    if (street) {
      if (lot.arcade && lot.arcade[f]) {
        arcade(ctx, F, gH, 2.8, trimT.clone().multiply(tint), R);
        const inner = { ...rect }; if (f === 0) inner.z0 += 2.8; if (f === 2) inner.z1 -= 2.8; if (f === 1) inner.x1 -= 2.8; if (f === 3) inner.x0 += 2.8;
        const Fi = faceOf(inner, f);
        if (lot.noShops) B.add(wallMat, localUV(lquad(-Fi.len / 2, Fi.len / 2, 0, gH), uOff).applyMatrix4(Fi.M), tint);
        else shopfront(ctx, Fi, gH, tint, wallMat, R, { arch: st.wall === 'stone', noSign: false });
      } else if (lot.noShops) B.add(wallMat, localUV(lquad(-F.len / 2, F.len / 2, 0, gH), uOff).applyMatrix4(F.M), tint);
      else shopfront(ctx, F, gH, tint, wallMat, R, { awning: lot.awning ?? 0.45, awnMat: lot.awnMat });
      B.add(K.trimStone, lbox(F.len + 0.4, 0.3, 0.28, 0, gH, 0.1).applyMatrix4(F.M), trimT);
    } else B.add(wallMat, localUV(lquad(-F.len / 2, F.len / 2, 0, gH), uOff).applyMatrix4(F.M), tint);
    // --- upper floors
    if (!street && !lot.allFaces) { B.add(wallMat, localUV(lquad(-F.len / 2, F.len / 2, gH, top), uOff).applyMatrix4(F.M), tint); continue; }
    const nb = Math.max(1, Math.round(F.len / st.bay)), bw = F.len / nb;
    const cols = [];
    const liwanBay = st.liwan && nb >= 3 && nb % 2 === 1 ? (nb - 1) / 2 : -1;
    const bayKind = [];
    for (let j = 0; j < nb; j++) {
      const t = -F.len / 2 + (j + 0.5) * bw;
      if (j === liwanBay) { for (const k of [-1, 0, 1]) cols.push({ t: t + k * 0.94, w: st.liwan.w, b: 0.05, h: st.liwan.h, rise: st.liwan.rise, kind: 'liwan' }); bayKind.push('liwan'); continue; }
      const isDoor = st.door && (st.doorProb >= 1 || (st.win ? (j % 2 === (nb > 2 ? 1 : 0) && R() < st.doorProb * 1.6) : true));
      const sp = isDoor ? st.door : st.win;
      cols.push({ t, w: sp.w, b: isDoor ? 0.05 : st.sillH, h: sp.h, rise: sp.rise, kind: isDoor ? 'door' : 'win' }); bayKind.push(isDoor ? 'door' : 'win');
    }
    wallWithOpenings(B, wallMat, F, gH, floors, fh, cols, tint, uOff, top);
    const tWin = st.win && winType(st.win), tDoor = st.door && winType(st.door), tLiwan = st.liwan && winType(st.liwan);
    for (let k = 0; k < floors; k++) {
      const fy = gH + k * fh;
      for (const c of cols) {
        const type = c.kind === 'liwan' ? tLiwan : c.kind === 'door' ? tDoor : tWin;
        const sh = c.kind !== 'liwan' && R() < st.shutters ? { open: R() < 0.62, col: shutC } : null;
        placeWindow(type, F.M.clone().multiply(T(c.t, fy + c.b, 0)), { frame: frameC, reveal: revealC, trim: trimT, shutter: sh });
        if (c.kind === 'door' && st.balcony === 'door' && (lot.style === 'hotel' || R() < 0.75)) balcony(ctx, F, c.t, fy, c.w + 0.9, 0.9, 'door', R, trimT);
        if (st.ac && c.kind === 'win' && R() < st.ac) P.ac.push({ m: F.M.clone().multiply(T(c.t + (R() - 0.5) * 0.6, fy + c.b - 0.75, 0)), c: WHITE });
      }
      if (liwanBay >= 0) balcony(ctx, F, -F.len / 2 + (liwanBay + 0.5) * bw, fy, 3.5, 1.1, 'liwan', R, trimT);
      if (st.balcony === 'band' && lot.bands && k % lot.bands === 0) balcony(ctx, F, 0, fy, F.len - 0.4, 1.25, 'band', R, trimT);
      if (st.wall !== 'painted' && k > 0) B.add(K.trimStone, lbox(F.len + 0.2, 0.2, 0.16, 0, fy, 0.06).applyMatrix4(F.M), trimT);
    }
    // cornice
    if (st.wall !== 'painted') {
      B.add(K.trimStone, lbox(F.len + 0.5, 0.36, 0.42, 0, top + 0.18, 0.13).applyMatrix4(F.M), trimT);
      B.add(K.trimStone, lbox(F.len + 0.8, 0.14, 0.62, 0, top + 0.42, 0.22).applyMatrix4(F.M), trimT);
    } else B.add(K.trim, lbox(F.len + 0.1, 0.25, 0.2, 0, top + 0.12, 0.05).applyMatrix4(F.M), trimT);
    // stone quoins on corners of stone buildings
    if (st.wall === 'stone') B.add(K.trimStone, lbox(0.6, top - gH, 0.14, -F.len / 2 + 0.3, (top + gH) / 2, 0.06).applyMatrix4(F.M), trimT.clone().multiplyScalar(1.05));
  }
  if (lot.neonTrim ?? (lot.style !== 'serail' && lot.style !== 'hotel' && R() < 0.33)) for (let f = 0; f < 4; f++) if (lot.street[f]) {
    const F = faceOf(rect, f), nm = R() < 0.75 ? K.neonPink : K.neonCyan;
    B.add(nm, lbox(F.len + 0.3, 0.06, 0.06, 0, gH + 0.2, 0.28).applyMatrix4(F.M));
    B.add(nm, lbox(F.len + 0.9, 0.06, 0.06, 0, top + 0.52, 0.55).applyMatrix4(F.M));
  }
  // --- roof
  let h = top + 0.6;
  if (lot.roof === 'hip') {
    const r = hipRoof(rect.x0, rect.x1, rect.z0, rect.z1, top + 0.5, 0.5, 0.65);
    B.add(K.roof, r.geo, jitter(WHITE, R, 0.08));
    B.add(K.trim, lbox(rect.x1 - rect.x0 + 1.3, 0.14, rect.z1 - rect.z0 + 1.3, (rect.x0 + rect.x1) / 2, top + 0.45, (rect.z0 + rect.z1) / 2), new THREE.Color(0.5, 0.4, 0.34));
    h = r.ridge;
  } else flatRoof(ctx, rect, top + 0.5, trimT, R, lot.style === 'hotel' || (st.wall !== 'painted' && R() < 0.5), !lot.clearRoof);
  solids.push({ x: (rect.x0 + rect.x1) / 2, z: (rect.z0 + rect.z1) / 2, hx: (rect.x1 - rect.x0) / 2, hz: (rect.z1 - rect.z0) / 2, h });
  return h;
}
function flatRoof(ctx, r, y, tint, R, balustrade, clutter = true) {
  const { B, K, P } = ctx;
  const w = r.x1 - r.x0, d = r.z1 - r.z0, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
  const g = new THREE.PlaneGeometry(w, d); g.rotateX(-PI / 2); g.translate(cx, y, cz);
  const uv = g.attributes.uv, p = g.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i), p.getZ(i));
  B.add(K.flatRoof, g);
  for (let f = 0; f < 4; f++) {
    const F = faceOf(r, f);
    if (balustrade) {
      B.add(K.trim, lbox(F.len, 0.18, 0.4, 0, y + 0.09, -0.2).applyMatrix4(F.M), tint);
      B.add(K.trim, lbox(F.len, 0.12, 0.42, 0, y + 0.95, -0.2).applyMatrix4(F.M), tint);
      for (let t = -F.len / 2 + 0.3; t < F.len / 2 - 0.2; t += 0.34) P.baluster.push({ m: F.M.clone().multiply(T(t, y + 0.17, -0.2)) });
    } else B.add(K.trim, lbox(F.len, 1.0, 0.25, 0, y + 0.5, -0.125).applyMatrix4(F.M), tint);
  }
  if (!clutter) return;
  const nT = Math.floor(R() * 4) + (w * d > 300 ? 2 : 0);
  const tankCols = [WHITE, new THREE.Color(0.08, 0.08, 0.09), new THREE.Color(0.25, 0.45, 0.8), WHITE];
  for (let i = 0; i < nT; i++) P.tank.push({ m: T(cx + (R() - 0.5) * (w - 3), y, cz + (R() - 0.5) * (d - 3)), c: pick(tankCols, R) });
  for (let i = 0; i < Math.floor(R() * 3); i++) P.solar.push({ m: T(cx + (R() - 0.5) * (w - 3), y, cz + (R() - 0.5) * (d - 3)).multiply(new THREE.Matrix4().makeRotationY(PI)) });
  for (let i = 0; i < Math.floor(R() * 3); i++) P.dish.push({ m: T(cx + (R() - 0.5) * (w - 2), y, cz + (R() - 0.5) * (d - 2)).multiply(new THREE.Matrix4().makeRotationY(R() * PI * 2)) });
  for (let i = 0; i < Math.floor(R() * 3); i++) P.ac.push({ m: T(cx + (R() - 0.5) * (w - 2), y, cz + (R() - 0.5) * (d - 2)).multiply(new THREE.Matrix4().makeRotationY(Math.floor(R() * 4) * PI / 2)), c: WHITE });
}

// 1960s Beirut seafront apartment block: rounded corners, wrap-around balconies, slim rails, pink neon edge lines,
// ground-floor cafés under magenta awnings.
function buildModerne(ctx, lot, R) {
  const { B, K, P, solids, glows } = ctx;
  const fh = 3.3, gH = 4.9, floors = lot.floors, top = gH + floors * fh, bal = 1.7, rad = 2.0;
  const tint = jitter(col(pick(PAL.moderne, R)), R, 0.02);
  const r = lot, body = { x0: r.x0 + bal, x1: r.x1 - bal, z0: r.z0 + bal, z1: r.z1 - bal };
  const frameC = col(pick(['#d8d4cc', '#2a2a2c', '#efeae2'], R));
  // ground floor (recessed 1.4 m on the street faces under the first slab = café terrace)
  const gr = { x0: r.x0 + (lot.street[3] ? 1.4 : 0), x1: r.x1 - (lot.street[1] ? 1.4 : 0), z0: r.z0 + (lot.street[0] ? 1.4 : 0), z1: r.z1 - (lot.street[2] ? 1.4 : 0) };
  for (let f = 0; f < 4; f++) {
    const F = faceOf(gr, f);
    if (lot.street[f]) shopfront(ctx, F, gH, tint, K.plaster, R, { awning: 0.9, awnMat: K.awn[f === 0 ? 1 : 4] });
    else B.add(K.plaster, localUV(lquad(-F.len / 2, F.len / 2, 0, gH)).applyMatrix4(F.M), tint);
  }
  for (const [x, z] of [[r.x0 + 0.4, r.z0 + 0.4], [r.x1 - 0.4, r.z0 + 0.4], [r.x0 + 0.4, r.z1 - 0.4], [r.x1 - 0.4, r.z1 - 0.4]]) B.add(K.plaster, lcyl(0.22, 0.22, gH, x, gH / 2, z, 12), tint);
  if (lot.street[0]) for (let x = r.x0 + 3; x < r.x1 - 2; x += 3.6) {           // café terrace tables under the canopy
    P.table.push({ m: T(x, 0.07, r.z0 + 0.75) });
    for (const k of [-1, 1]) P.chair.push({ m: T(x + k * 0.6, 0.07, r.z0 + 0.75).multiply(new THREE.Matrix4().makeRotationY(-k * PI / 2)) });
  }
  // body walls with sliding balcony doors; rounded corners as curved wall pieces
  const slider = winType({ w: 2.3, h: 2.45, rise: 0, depth: 0.22, frame: 0.06, mull: 'center', transom: false, sill: false, surround: 0, room: [-0.05, 3.1] });
  const win = winType({ w: 1.5, h: 1.4, rise: 0, depth: 0.22, frame: 0.05, mull: 'center', transom: false, sill: true, surround: 0, room: [-1.0, 2.2] });
  for (let f = 0; f < 4; f++) {
    const F0 = faceOf(body, f), F = { ...F0, len: F0.len - 2 * rad };
    const nb = Math.max(1, Math.round(F.len / 3.2)), bw = F.len / nb, cols = [];
    const main = lot.street[f];
    for (let j = 0; j < nb; j++) { const t = -F.len / 2 + (j + 0.5) * bw; cols.push(main ? { t, w: 2.3, b: 0.05, h: 2.45, rise: 0 } : { t, w: 1.5, b: 1.0, h: 1.4, rise: 0 }); }
    wallWithOpenings(B, K.plaster, F, gH, floors, fh, cols, tint, R() * 40, top);
    for (let k = 0; k < floors; k++) for (const c of cols) {
      placeWindow(main ? slider : win, F.M.clone().multiply(T(c.t, gH + k * fh + c.b, 0)), { frame: frameC, reveal: tint, trim: tint });
      if (!main && R() < 0.3) P.ac.push({ m: F.M.clone().multiply(T(c.t + 1.1, gH + k * fh + 0.3, 0)), c: WHITE });
    }
  }
  const corners = [[body.x0 + rad, body.z0 + rad, PI], [body.x1 - rad, body.z0 + rad, PI / 2], [body.x1 - rad, body.z1 - rad, 0], [body.x0 + rad, body.z1 - rad, PI * 1.5]];
  for (const [x, z, a] of corners) B.add(K.plaster, lcyl(rad, rad, top - gH, x, (top + gH) / 2, z, 10, true, a, PI / 2), tint);
  // slabs + balcony rails, neon edge
  const sR = rad + bal;
  for (let k = 0; k <= floors; k++) {
    const y = gH + k * fh;
    B.add(K.trim, plate(roundedRect(r.x0, r.z0, r.x1, r.z1, sR), 0.26, y), tint);
    if (k < floors) {
      B.add(K.trim, plate(ringShape(r.x0, r.z0, r.x1, r.z1, sR, 0.12), 0.42, y + 0.42), tint);
      B.add(K.glassRail, plate(ringShape(r.x0 + 0.04, r.z0 + 0.04, r.x1 - 0.04, r.z1 - 0.04, sR - 0.04, 0.03), 0.55, y + 0.98));
      B.add(K.metalLight, plate(ringShape(r.x0 + 0.02, r.z0 + 0.02, r.x1 - 0.02, r.z1 - 0.02, sR - 0.02, 0.07), 0.05, y + 1.03));
      if (R() < 0.5) { const t = (R() - 0.5) * (r.x1 - r.x0 - 8); const F = faceOf(r, 0); bougainvillea(ctx, F, t, y + 0.9, 0.15, 1.5 + R() * 2.5, R); }
      for (let i = 0; i < 2; i++) if (R() < 0.6) { const F = faceOf(r, Math.floor(R() * 4)); const px = (R() - 0.5) * (F.len - 6); const M = F.M.clone().multiply(T(px, y, -0.5)); P.pot.push({ m: M }); const s = 0.9 + R() * 0.8; P.leaf.push({ m: M.clone().multiply(T(0, 0.55 * s, 0)).multiply(new THREE.Matrix4().makeScale(s, s * 1.3, s)), c: new THREE.Color().setHSL(0.3, 0.42, 0.26) }); }
    }
    if (lot.neon) { const F = faceOf(r, 0); B.add(K.neonPink, lbox(F.len - 2 * sR + 0.2, 0.075, 0.075, 0, y - 0.3, 0.04).applyMatrix4(F.M)); }
  }
  flatRoof(ctx, body, top + 0.01, tint, R, false);
  solids.push({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, hx: (r.x1 - r.x0) / 2, hz: (r.z1 - r.z0) / 2, h: top + 1 });
  return top + 1;
}

// Glass tower with a stone/shop podium, vertical fins, lit crown.
function buildTower(ctx, lot, R, { floors = 18, tint = '#9fb4c8', crown = 'warm', fh = 3.7 } = {}) {
  const { B, K, solids, towerMat } = ctx;
  const gH = 6, top = gH + floors * fh, r = lot;
  const c = col(tint);
  for (let f = 0; f < 4; f++) {
    const F = faceOf(r, f);
    if (lot.street[f]) shopfront(ctx, F, gH, col('#e8e2d8'), K.trimStone, R, { awning: 0 });
    else B.add(K.trimStone, localUV(lquad(-F.len / 2, F.len / 2, 0, gH)).applyMatrix4(F.M), col('#e8e2d8'));
    const q = lquad(-F.len / 2, F.len / 2, gH, top); const uv = q.attributes.uv, p = q.attributes.position, uo = Math.floor(R() * 20) * 1.8;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) + F.len / 2 + uo, p.getY(i));
    B.add(towerMat, q.applyMatrix4(F.M), c);
    for (let t = -F.len / 2 + 3.6; t < F.len / 2 - 1; t += 3.6) B.add(K.metalLight, lbox(0.12, top - gH, 0.35, t, (top + gH) / 2, 0.17).applyMatrix4(F.M));
    for (const t of [-F.len / 2, F.len / 2]) B.add(K.metalLight, lbox(0.4, top - gH + 3, 0.4, t, (top + gH + 3) / 2, 0).applyMatrix4(F.M));
    B.add(crown === 'warm' ? K.neonWarm : K.neonCyan, lbox(F.len + 0.2, 0.12, 0.12, 0, top + 1.2, 0.08).applyMatrix4(F.M));
    B.add(K.trimStone, lbox(F.len + 0.6, 0.6, 0.6, 0, gH, 0.15).applyMatrix4(F.M), col('#e8e2d8'));
  }
  flatRoof(ctx, r, top, col('#cfd3d6'), R, false, false);
  B.add(K.metalLight, lbox(r.x1 - r.x0 - 6, 3, r.z1 - r.z0 - 6, (r.x0 + r.x1) / 2, top + 1.5, (r.z0 + r.z1) / 2));
  solids.push({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, hx: (r.x1 - r.x0) / 2, hz: (r.z1 - r.z0) / 2, h: top + 3 });
  return top + 3;
}

// ------------------------------------------------------------------------------------------------
// Noise (JS) for terrain and rocks
// ------------------------------------------------------------------------------------------------
const hs = (x, y, z = 0) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
function vnoise(x, y, z = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z); let xf = x - xi, yf = y - yi, zf = z - zi;
  xf = xf * xf * (3 - 2 * xf); yf = yf * yf * (3 - 2 * yf); zf = zf * zf * (3 - 2 * zf);
  const l = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hs(xi + dx, yi + dy, zi + dz);
  return l(l(l(c(0, 0, 0), c(1, 0, 0), xf), l(c(0, 1, 0), c(1, 1, 0), xf), yf), l(l(c(0, 0, 1), c(1, 0, 1), xf), l(c(0, 1, 1), c(1, 1, 1), xf), yf), zf);
}
const fbm = (x, y, z = 0, o = 5) => { let v = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { v += a * vnoise(x * f, y * f, z * f); f *= 2.03; a *= 0.5; } return v; };
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const SUN = new V3(0.62, 0.035, -0.78).normalize();

// ------------------------------------------------------------------------------------------------
// Block planning
// ------------------------------------------------------------------------------------------------
function splitLen(L, min, max, R) { const out = []; let rem = L; while (rem > max) { let w = min + R() * (max - min); if (rem - w < min) w = rem / 2; out.push(w); rem -= w; } out.push(rem); return out; }
function lotsIn(X0, X1, Z0, Z1, bx, R, min = 9.5, max = 15) {
  const out = []; let x = X0;
  for (const w of splitLen(X1 - X0, min, max, R)) { out.push({ x0: x, x1: x + w, z0: Z0, z1: Z1 }); x += w; }
  return out;
}
function markStreets(lots, X0, X1, Z0, Z1) {
  for (const l of lots) l.street = [l.z0 <= Z0 + 0.01, l.x1 >= X1 - 0.01, l.z1 >= Z1 - 0.01, l.x0 <= X0 + 0.01];
  return lots;
}
const FLOORS = { heritage: [2, 3], mandate: [3, 5], sixties: [5, 8], serail: [2, 2], hotel: [10, 10] };
function styleLot(l, style, R, o = {}) {
  l.style = style; const [a, b] = FLOORS[style]; l.floors = o.floors ?? a + Math.floor(R() * (b - a + 1));
  l.roof = style === 'heritage' ? (R() < 0.85 ? 'hip' : 'flat') : style === 'mandate' ? (R() < 0.22 ? 'hip' : 'flat') : 'flat';
  const ap = style === 'heritage' ? 0.55 : style === 'mandate' ? 0.35 : 0.08;
  l.arcade = l.street.map((s, f) => s && R() < (f === 0 ? ap * 1.2 : ap));
  l.bands = style === 'sixties' ? (R() < 0.6 ? 1 : 0) : 0;
  return l;
}
function weighted(R, w) { let x = R() * Object.values(w).reduce((a, b) => a + b, 0); for (const [k, v] of Object.entries(w)) { if ((x -= v) <= 0) return k; } return Object.keys(w)[0]; }

// ------------------------------------------------------------------------------------------------
// Special sites
// ------------------------------------------------------------------------------------------------
function buildClockSquare(ctx, X0, X1, Z0, Z1, R, root) {
  const { B, K, P, glows, solids } = ctx;
  const cx = (X0 + X1) / 2, cz = (Z0 + Z1) / 2;
  const pv = new THREE.PlaneGeometry(X1 - X0, Z1 - Z0); pv.rotateX(-PI / 2); pv.translate(cx, 0.06, cz);
  const uv = pv.attributes.uv, p = pv.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i), p.getZ(i)); B.add(K.paving, pv);
  // four arcaded corner buildings frame the square (all faces lively)
  const cw = 12, cd = 14;
  for (const [x0, z0] of [[X0, Z0], [X1 - cw, Z0], [X0, Z1 - cd], [X1 - cw, Z1 - cd]]) {
    const l = { x0, x1: x0 + cw, z0, z1: z0 + cd, street: [true, true, true, true] };
    styleLot(l, R() < 0.5 ? 'heritage' : 'mandate', R, { floors: 3 }); l.arcade = [true, true, true, true]; l.allFaces = true;
    buildLot(ctx, l, R);
  }
  // radial stone plinth + tower
  B.add(K.trimStone, lcyl(7.5, 7.8, 0.35, cx, 0.17, cz, 40), col('#f2e2c8'));
  B.add(K.trimStone, lcyl(5.2, 5.4, 0.35, cx, 0.5, cz, 40), col('#f6e8d2'));
  const st = col('#ffe7c4'), add = (g) => B.add(K.stone, g, st), addT = (g) => B.add(K.trimStone, g, col('#fff0da'));
  addT(lbox(5.4, 3.2, 5.4, cx, 2.25, cz));
  add(lbox(4.0, 14.6, 4.0, cx, 11.15, cz));
  addT(lbox(4.5, 0.4, 4.5, cx, 3.9, cz)); addT(lbox(4.6, 0.5, 4.6, cx, 18.4, cz));
  add(lbox(4.4, 4.2, 4.4, cx, 20.75, cz));
  addT(lbox(5.0, 0.45, 5.0, cx, 23.05, cz)); addT(lbox(5.3, 0.2, 5.3, cx, 23.35, cz));
  for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) addT(lcyl(0.24, 0.26, 3.2, cx + dx * 1.75, 25.05, cz + dz * 1.75, 10));
  addT(lbox(4.2, 0.5, 4.2, cx, 26.9, cz));
  B.add(K.trimStone, lcyl(1.6, 1.75, 1.2, cx, 27.75, cz, 16), st);
  const dome = new THREE.SphereGeometry(1.75, 20, 10, 0, PI * 2, 0, PI / 2); dome.translate(cx, 28.35, cz); B.add(K.trimStone, dome, col('#f3dcc0'));
  B.add(K.metalDark, lcyl(0.05, 0.08, 2.2, cx, 31.1, cz, 6));
  // lantern glow inside the belvedere + clock faces
  glows.push({ x: cx, y: 25, z: cz, r: 1.0, g: 0.7, b: 0.4, s: 5 });
  const faceMat = new THREE.MeshStandardMaterial({ map: clockFaceTexture(), emissive: 0xffffff, emissiveMap: null, emissiveIntensity: 0.0, roughness: 0.4 });
  faceMat.emissiveMap = faceMat.map; faceMat.emissiveIntensity = 0.85;
  const faces = [];
  for (let f = 0; f < 4; f++) { const c = new THREE.CircleGeometry(1.45, 32); c.applyMatrix4(new THREE.Matrix4().makeRotationY(FACE_ROT[f])); const n = [[0, -1], [1, 0], [0, 1], [-1, 0]][f]; c.translate(cx + n[0] * 2.23, 20.8, cz + n[1] * 2.23); faces.push(c); }
  root.add(new THREE.Mesh(merge(faces), faceMat));
  // narrow arched openings up the shaft
  const tw = winType({ w: 0.75, h: 2.2, rise: 0.375, depth: 0.35, surround: 0.14, keystone: true, mull: 'center', room: [-0.5, 2.4] });
  for (let f = 0; f < 4; f++) { const F = faceOf({ x0: cx - 2, x1: cx + 2, z0: cz - 2, z1: cz + 2 }, f); for (const y of [7.5, 12.5]) placeWindow(tw, F.M.clone().multiply(T(0, y, 0)), { frame: col('#3a3028'), reveal: st, trim: col('#fff0da') }); }
  const light = new THREE.PointLight(0xffc28a, 40, 46, 1.6); light.position.set(cx, 9, cz - 6); /* not added: every real light makes all lit shaders heavier */
  solids.push({ x: cx, z: cz, hx: 2.7, hz: 2.7, h: 31 });
  // lamp posts, benches, orange trees in planters
  for (const [dx, dz] of [[-8, -9], [8, -9], [-8, 9], [8, 9]]) {
    B.add(K.metalDark, merge([lcyl(0.07, 0.11, 4.2, cx + dx, 2.1, cz + dz, 8), lcyl(0.25, 0.05, 0.4, cx + dx, 4.5, cz + dz, 8)]));
    glows.push({ x: cx + dx, y: 4.35, z: cz + dz, r: 1.0, g: 0.72, b: 0.42, s: 2.6 });
    const M = T(cx + dx * 1.35, 0.06, cz + dz * 1.25); P.pot.push({ m: M.clone().multiply(new THREE.Matrix4().makeScale(3, 2.2, 3)) });
    P.leaf.push({ m: M.clone().multiply(T(0, 2.4, 0)).multiply(new THREE.Matrix4().makeScale(4.2, 3.6, 4.2)), c: new THREE.Color().setHSL(0.3, 0.45, 0.24) });
    for (let i = 0; i < 10; i++) P.bloom.push({ m: M.clone().multiply(T((R() - 0.5) * 2.4, 1.6 + R() * 1.8, (R() - 0.5) * 2.4)).multiply(new THREE.Matrix4().makeScale(0.22, 0.22, 0.22)), c: new THREE.Color(1.0, 0.45, 0.05) });
    solids.push({ x: cx + dx * 1.35, z: cz + dz * 1.25, hx: 0.7, hz: 0.7, h: 1 });
  }
  return { x: cx, z: cz, h: 31 };
}
function buildSerail(ctx, X0, X1, Z0, Z1, R) {
  const { B, K } = ctx;
  const x0 = X0 + 1, x1 = X1 - 1, z0 = Z0 + 4, z1 = Z1 - 3, wd = 9;
  const pv = new THREE.PlaneGeometry(X1 - X0, Z1 - Z0); pv.rotateX(-PI / 2); pv.translate((X0 + X1) / 2, 0.06, (Z0 + Z1) / 2);
  const uv = pv.attributes.uv, p = pv.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i), p.getZ(i)); B.add(K.paving, pv);
  const wings = [
    { x0, x1, z0, z1: z0 + wd, street: [true, true, false, true] },
    { x0, x1, z0: z1 - wd, z1, street: [false, true, true, true] },
    { x0, x1: x0 + wd, z0: z0 + wd, z1: z1 - wd, street: [false, false, false, true] },
    { x0: x1 - wd, x1, z0: z0 + wd, z1: z1 - wd, street: [false, true, false, false] },
  ];
  wings.forEach((l, i) => { styleLot(l, 'serail', R); l.roof = 'hip'; l.arcade = [i === 0, false, false, false]; l.floors = 2; buildLot(ctx, l, R); });
  const cx = (x0 + x1) / 2, cz = z0 + wd / 2, st = col('#fff0d6');
  B.add(K.stone, lbox(5, 5, 5, cx, 21.5, cz), st);
  B.add(K.trimStone, lbox(5.6, 0.4, 5.6, cx, 24.2, cz), st);
  const roof = new THREE.ConeGeometry(4.2, 3.2, 4, 1); roof.rotateY(PI / 4); roof.translate(cx, 26, cz); B.add(K.roof, roof);
  const faceMat = new THREE.MeshStandardMaterial({ map: clockFaceTexture(), roughness: 0.4, emissive: 0xffffff, emissiveIntensity: 0.7 }); faceMat.emissiveMap = faceMat.map;
  const c = new THREE.CircleGeometry(1.3, 28); c.rotateY(PI); c.translate(cx, 21.8, cz - 2.52); ctx.root.add(new THREE.Mesh(c, faceMat));
  return { x: cx, z: (z0 + z1) / 2 };
}
function neonSign(lines, color = '#ff6fc8', core = '#fff4fb', w = 2048, h = 512) {
  const [c, g] = canvas(w, h);
  const t = ctex(c, true, false);
  const draw = () => {
    g.clearRect(0, 0, w, h);
    lines.forEach(([text, font, y]) => {
      g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      for (const [lw, a, col2] of [[26, 0.18, color], [14, 0.45, color], [7, 1, color], [2.5, 1, core]]) { g.globalAlpha = a; g.strokeStyle = col2; g.lineWidth = lw; g.shadowColor = color; g.shadowBlur = lw * 1.5; g.strokeText(text, w / 2, y * h); }
      g.globalAlpha = 1; g.shadowBlur = 0;
    });
    resnap(t);
  };
  draw(); if (document.fonts) document.fonts.ready.then(draw);
  return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, color: new THREE.Color(2.2, 2.2, 2.2), side: THREE.DoubleSide, fog: false });
}
const NEON_WORDS = [['CAFÉ', '#ff6fc8'], ['BAR', '#6fe6ff'], ['JAZZ', '#ffb35c'], ['مقهى', '#ff6fc8'], ['LOUNGE', '#c58bff'], ['OPEN', '#ff5a7a'], ['حلويات', '#ffb35c'], ['ROSE', '#ff6fc8'],
  ['VINYL', '#6fe6ff'], ['مطعم', '#ff8fd0'], ['DANCE', '#c58bff'], ['COCKTAILS', '#ff6fc8'], ['PIANO BAR', '#ffb35c'], ['سهر', '#6fe6ff'], ['BISTRO', '#ff8fd0'], ['LIVE', '#ff5a7a']];
let NEON_ATLAS = null;
function neonAtlas() {
  if (NEON_ATLAS) return NEON_ATLAS;
  const [c, g] = canvas(1024, 1024); const t = ctex(c, true, false);
  const draw = () => {
    g.clearRect(0, 0, 1024, 1024);
    NEON_WORDS.forEach(([w, color], i) => {
      const x = (i % 2) * 512 + 256, y = Math.floor(i / 2) * 128 + 64;
      g.font = /[\u0600-\u06FF]/.test(w) ? '700 84px "Geeza Pro", "Noto Naskh Arabic", Arial, sans-serif' : 'italic 700 82px "Playfair Display", Georgia, serif';
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      for (const [lw, a, cc] of [[16, 0.2, color], [8, 0.55, color], [4, 1, color], [1.5, 1, '#fff6fb']]) { g.globalAlpha = a; g.strokeStyle = cc; g.lineWidth = lw; g.strokeText(w, x, y, 480); }
      g.globalAlpha = 1;
    });
    resnap(t);
  };
  draw(); if (document.fonts) document.fonts.ready.then(draw);
  NEON_ATLAS = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, color: new THREE.Color(2.4, 2.4, 2.4), side: THREE.DoubleSide, fog: false });
  NEON_ATLAS.userData.noShadow = true;
  return NEON_ATLAS;
}
function buildHotel(ctx, H, R) {
  const l = { x0: H.x - H.w / 2, x1: H.x + H.w / 2, z0: H.z - H.d / 2, z1: H.z + H.d / 2, street: [true, true, true, true] };
  ctx.noBloom = true; styleLot(l, 'hotel', R, { floors: Math.round((H.h - 6) / 3.8) }); l.gH = H.h - l.floors * 3.8; l.roof = 'flat'; l.clearRoof = true; l.allFaces = true;
  l.arcade = [true, false, false, false];
  const h = buildLot(ctx, l, R); ctx.noBloom = false;
  const { B, K } = ctx;
  for (let f = 0; f < 4; f++) { const F = faceOf(l, f); B.add(K.neonPink, lbox(F.len + 0.9, 0.07, 0.07, 0, H.h + 0.08, 0.5).applyMatrix4(F.M)); }
  if (ctx.hotelSign !== false) {                    // neon letter sign on the crown, facing the sea (+ a smaller one on the east side)
    const text = typeof ctx.hotelSign === 'string' ? ctx.hotelSign : 'HOTEL 04';
    const m = neonSign([[text, 'italic 600 230px "Playfair Display", Georgia, serif', 0.42], ['فندق 04', '600 110px "Geeza Pro", "Noto Naskh Arabic", Arial, sans-serif', 0.84]]);
    for (const [f, w] of [[0, H.w * 0.82], [1, H.d * 0.62]]) {
      const F = faceOf(l, f), sg = new THREE.PlaneGeometry(w, w / 4); sg.translate(0, H.h - 3.6, 0.75); const mesh = new THREE.Mesh(sg.applyMatrix4(F.M), m); mesh.renderOrder = 5; ctx.root.add(mesh);
      const p = new V3(0, H.h - 4.2, 2).applyMatrix4(F.M); ctx.glows.push({ x: p.x, y: p.y, z: p.z, r: 1.0, g: 0.3, b: 0.65, s: w * 0.7 });
    }
    // channel letters over the sea-side entrance arcade
    const em = neonSign([[text, '700 250px "Playfair Display", Georgia, serif', 0.5]], '#ffb35c', '#fff6e0');
    const F0 = faceOf(l, 0), eg = new THREE.PlaneGeometry(11, 2.75); eg.translate(0, l.gH + 0.95, 1.35);
    const em2 = new THREE.Mesh(eg.applyMatrix4(F0.M), em); em2.renderOrder = 5; ctx.root.add(em2);
    const ep = new V3(0, l.gH + 0.9, 2.2).applyMatrix4(F0.M); ctx.glows.push({ x: ep.x, y: ep.y, z: ep.z, r: 1.0, g: 0.62, b: 0.3, s: 9 });
  }
  return h;
}

// Distant city filling the gaps out to the foothills (one cheap material: interior-mapped facade grid).
function fillerCity(root, R, fillMat, exclude) {
  const K = kit(), B = new Bucket(); const tints = [...PAL.plaster, ...PAL.painted, ...PAL.stone];
  for (let gx = -640; gx <= 640; gx += 27) for (let gz = -40; gz <= 640; gz += 27) {
    const x = gx + (R() - 0.5) * 6, z = gz + (R() - 0.5) * 6;
    if (Math.abs(x) < 205 && z < 212) continue;
    const dist = Math.hypot(x, z - 150); if (dist > 660) continue;
    if (exclude.some(e => Math.hypot(x - e.x, z - e.z) < e.r)) continue;
    const n = R() < 0.5 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const w = 10 + R() * 9, d = 10 + R() * 9, ox = n === 2 ? (k - 0.5) * 11 : 0;
      const far = Math.min(1, dist / 600);
      let h = 8 + R() * 17 + (R() < 0.08 ? 16 + R() * 30 : 0) * (1 - far * 0.6);
      if (z < -20) h = Math.min(h, 22);
      const r = { x0: x + ox - w / 2, x1: x + ox + w / 2, z0: z - d / 2, z1: z + d / 2 };
      const c = col(pick(tints, R));
      for (let f = 0; f < 4; f++) { const F = faceOf(r, f); const q = lquad(-F.len / 2, F.len / 2, 0, h); const uv = q.attributes.uv, p = q.attributes.position, uo = Math.floor(R() * 30) * 3.2; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) + F.len / 2 + uo, p.getY(i)); B.add(fillMat, q.applyMatrix4(F.M), c); }
      if (h < 16 && R() < 0.45) B.add(K.roof, hipRoof(r.x0, r.x1, r.z0, r.z1, h, 0.5, 0.4).geo);
      else { const g = new THREE.PlaneGeometry(w, d); g.rotateX(-PI / 2); g.translate(x + ox, h, z); B.add(K.flatRoof, g); }
    }
  }
  return B.flush(root, false);
}

// Grand mosque (large blue dome, semi-domes, four slender Ottoman minarets) + cathedral bell tower nearby.
function buildMosque(ctx, x, z, root) {
  const { B, K, glows, solids } = ctx;
  const dome = new THREE.MeshStandardMaterial({ color: 0x2f67b0, roughness: 0.28, metalness: 0.35, emissive: 0x0b1f44, emissiveIntensity: 0.7 });
  const lead = new THREE.MeshStandardMaterial({ color: 0x5f7fa8, roughness: 0.35, metalness: 0.5, emissive: 0x0a1630, emissiveIntensity: 0.5 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xe8c070, roughness: 0.25, metalness: 0.95, emissive: 0x3a2808, emissiveIntensity: 0.6 });
  const st = col('#ffe2b4'), flood = new THREE.Color(1.15, 1.0, 0.85);
  const S = new Bucket();
  const ss = (g, c = st) => S.add(K.stone, g, c), tt = (g) => S.add(K.trimStone, g, flood);
  const hall = { x0: x - 24, x1: x + 24, z0: z - 24, z1: z + 24, street: [true, true, true, true] };
  const ctx2 = { ...ctx, B: S };
  styleLot(hall, 'serail', mulberry(5), { floors: 2 }); hall.roof = 'flat'; hall.clearRoof = true; hall.arcade = [true, true, true, true]; hall.allFaces = true; hall.gH = 6; hall.noShops = true;
  buildLot(ctx2, hall, mulberry(9));
  const top = 6 + 2 * 4.6 + 0.5;
  ss(lcyl(13, 13.5, 5, x, top + 2.5, z, 32));
  tt(lcyl(13.6, 13.6, 0.5, x, top + 5.2, z, 32));
  const D = new THREE.SphereGeometry(13, 40, 18, 0, PI * 2, 0, PI / 2); D.scale(1, 1.15, 1); D.translate(x, top + 5.3, z); root.add(new THREE.Mesh(D, dome));
  for (let i = 0; i < 4; i++) {
    const a = i * PI / 2, hx = x + Math.cos(a) * 15, hz = z + Math.sin(a) * 15;
    const h = new THREE.SphereGeometry(7.5, 24, 10, 0, PI * 2, 0, PI / 2); h.scale(1, 0.85, 1); h.translate(hx, top, hz); root.add(new THREE.Mesh(h, dome));
    const c2 = new THREE.SphereGeometry(3.4, 16, 8, 0, PI * 2, 0, PI / 2); c2.translate(x + Math.cos(a + PI / 4) * 19, top, z + Math.sin(a + PI / 4) * 19); root.add(new THREE.Mesh(c2, dome));
  }
  const fin = merge([lcyl(0.18, 0.25, 3.5, x, top + 5.3 + 15 + 1.7, z, 8), new THREE.SphereGeometry(0.6, 12, 8).translate(x, top + 5.3 + 15 + 1.2, z), new THREE.TorusGeometry(0.9, 0.16, 8, 20, PI * 1.4).rotateZ(-PI * 0.2).translate(x, top + 5.3 + 15 + 4.5, z)]);
  root.add(new THREE.Mesh(fin, gold));
  for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const mx = x + dx * 27, mz = z + dz * 27;
    tt(lbox(3.6, 8, 3.6, mx, 4, mz));
    ss(lcyl(1.5, 1.6, 40, mx, 28, mz, 16));
    for (const y of [34, 46]) { tt(lcyl(2.3, 1.6, 1.2, mx, y, mz, 16)); S.add(K.metalDark, lcyl(2.3, 2.3, 0.9, mx, y + 1.05, mz, 16, true)); glows.push({ x: mx, y: y + 1, z: mz, r: 0.9, g: 0.95, b: 1.0, s: 4 }); }
    ss(lcyl(1.25, 1.4, 10, mx, 53, mz, 16));
    const cone = new THREE.ConeGeometry(1.5, 9, 16); cone.translate(mx, 62.5, mz); root.add(new THREE.Mesh(cone, lead));
    const f2 = new THREE.SphereGeometry(0.35, 8, 6); f2.translate(mx, 67.4, mz); root.add(new THREE.Mesh(f2, gold));
    glows.push({ x: mx, y: 52, z: mz, r: 1.0, g: 0.8, b: 0.55, s: 7 });
  }
  for (let i = 0; i < 8; i++) { const a = i / 8 * PI * 2; glows.push({ x: x + Math.cos(a) * 30, y: 3, z: z + Math.sin(a) * 30, r: 1.0, g: 0.75, b: 0.45, s: 14 }); }
  S.flush(root, false);
  return { x, z, h: 68 };
}
function buildCathedral(ctx, x, z, root) {
  const { K, glows } = ctx; const S = new Bucket(); const st = col('#fff0dc'), fl = new THREE.Color(1.15, 1.02, 0.9);
  const ss = (g) => S.add(K.stone, g, st), tt = (g) => S.add(K.trimStone, g, fl);
  const nave = { x0: x - 9, x1: x + 9, z0: z - 18, z1: z + 18, street: [true, true, true, true] };
  const ctx2 = { ...ctx, B: S }; styleLot(nave, 'serail', mulberry(3), { floors: 2 }); nave.roof = 'hip'; nave.arcade = [false, false, false, false]; nave.allFaces = true; nave.gH = 5; nave.noShops = true;
  buildLot(ctx2, nave, mulberry(4));
  // classical front (facing -x, toward downtown): columns + pediment
  for (let i = 0; i < 6; i++) tt(lcyl(0.55, 0.6, 11, x - 10.5, 5.5, z - 7.5 + i * 3, 14));
  tt(lbox(1.4, 1.2, 18, x - 10.5, 11.6, z));
  const ped = new THREE.Shape([new V2(-9.5, 0), new V2(9.5, 0), new V2(0, 4.2)]); const pg = new THREE.ExtrudeGeometry(ped, { depth: 1.2, bevelEnabled: false }); pg.rotateY(-PI / 2); pg.translate(x - 10, 12.2, z); tt(pg);
  // bell tower (campanile)
  const bx = x - 4, bz = z + 25;
  ss(lbox(7, 30, 7, bx, 15, bz)); tt(lbox(7.6, 0.6, 7.6, bx, 30.3, bz));
  ss(lbox(6.4, 7, 6.4, bx, 34.1, bz)); tt(lbox(7.2, 0.6, 7.2, bx, 37.9, bz));
  const bt = winType({ w: 1.6, h: 4.2, rise: 0.8, depth: 0.5, surround: 0.18, keystone: true, mull: 'none', transom: false, sill: false, room: [-0.5, 4.5], roomDepth: 2 });
  const tw = winType({ w: 0.7, h: 2.0, rise: 0.35, depth: 0.4, surround: 0.12, mull: 'none', transom: false, room: [-0.5, 2.6] });
  for (let f = 0; f < 4; f++) {
    const F = faceOf({ x0: bx - 3.2, x1: bx + 3.2, z0: bz - 3.2, z1: bz + 3.2 }, f); placeWindow(bt, F.M.clone().multiply(T(0, 31.3, 0)), { frame: WHITE, reveal: st, trim: fl });
    const F2 = faceOf({ x0: bx - 3.5, x1: bx + 3.5, z0: bz - 3.5, z1: bz + 3.5 }, f); for (const y of [12, 20]) placeWindow(tw, F2.M.clone().multiply(T(0, y, 0)), { frame: col('#3a3028'), reveal: st, trim: fl });
  }
  ss(lcyl(2.6, 2.8, 3.5, bx, 39.9, bz, 8));
  const cap = new THREE.SphereGeometry(2.7, 16, 8, 0, PI * 2, 0, PI / 2); cap.scale(1, 1.4, 1); cap.translate(bx, 41.6, bz); S.add(K.trimStone, cap, fl);
  S.add(K.metalDark, merge([lbox(0.16, 2.6, 0.16, bx, 46.9, bz), lbox(1.2, 0.16, 0.16, bx, 47.4, bz)]));
  glows.push({ x: bx, y: 33, z: bz, r: 1.0, g: 0.78, b: 0.5, s: 9 }); glows.push({ x: x - 12, y: 4, z, r: 1.0, g: 0.75, b: 0.45, s: 16 });
  S.flush(root, false);
  return { x: bx, z: bz, h: 48 };
}

// Mount Lebanon: a ridged range wrapping round the city inland, snow caps in alpenglow, haze, village lights.
function buildMountains(root, R) {
  const NA = 320, NR = 30, A0 = 0.14, A1 = 3.42, C = { x: 0, z: 150 };
  const pos = [], idx = [], H = (a, f) => {
    const env = sstep(A0, A0 + 0.45, a) * sstep(A1, A1 - 0.4, a);
    const zone = 0.55 + 0.45 * sstep(0.7, 1.4, a) * sstep(2.7, 1.9, a);
    const ridge = 1 - Math.abs(fbm(a * 6.5, f * 2.2, 1.3) * 2 - 1);
    const base = sstep(0.0, 0.6, f);
    const big = 0.45 + 0.75 * fbm(a * 2.4, 3.3, 9);
    return env * (14 + base * zone * big * (110 + 190 * ridge) + fbm(a * 30, f * 8, 7) * 26 * base);
  };
  const rad = (a, f) => 720 + f * 760 + (fbm(a * 3, 0.5) - 0.5) * 160;
  for (let i = 0; i <= NA; i++) for (let j = 0; j <= NR; j++) {
    const a = A0 + (A1 - A0) * i / NA, f = j / NR, r = rad(a, f);
    pos.push(C.x + Math.cos(a) * r, H(a, f) - 2, C.z + Math.sin(a) * r);
  }
  for (let i = 0; i < NA; i++) for (let j = 0; j < NR; j++) { const a = i * (NR + 1) + j, b = a + NR + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, fog: false,
    uniforms: { uSun: { value: SUN.clone() }, uHaze: { value: new THREE.Color(0.24, 0.10, 0.20) }, uRock: { value: new THREE.Color(0.075, 0.04, 0.08) }, uGlow: { value: new THREE.Color(0.95, 0.38, 0.42) }, uSnow: { value: 232 } },
    vertexShader: 'varying vec3 vW; varying vec3 vN; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix)*normal); gl_Position = projectionMatrix*viewMatrix*w; }',
    fragmentShader: `uniform vec3 uSun; uniform vec3 uHaze; uniform vec3 uRock; uniform vec3 uGlow; uniform float uSnow; varying vec3 vW; varying vec3 vN;
      float h3(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
      void main(){
        vec3 n = normalize(vN); vec3 toCam = normalize(cameraPosition - vW); if (dot(n, toCam) < 0.0) n = -n;
        float facing = clamp(dot(n, normalize(vec3(-uSun.x, 0.35, -uSun.z))) * 0.5 + 0.5, 0.0, 1.0);
        float y = vW.y;
        float gully = 0.75 + 0.5 * h3(floor(vW * 0.02)) * 0.4 + 0.25 * n.y;
        vec3 c = mix(uRock * 0.35, uRock * 1.5 + uGlow * 0.3, facing * facing) * gully;
        float sn = smoothstep(uSnow - 22.0, uSnow + 8.0, y + (h3(floor(vW * 0.06)) - 0.5) * 26.0) * smoothstep(0.45, 0.8, n.y);
        c = mix(c, mix(vec3(0.5, 0.36, 0.55), vec3(1.05, 0.66, 0.72), facing), sn);
        float d = length(vW.xz - cameraPosition.xz);
        float haze = clamp(0.12 + d / 5200.0, 0.0, 0.7) * (1.0 - smoothstep(20.0, 260.0, y) * 0.4);
        c = mix(c, uHaze, haze);
        c = mix(uHaze * 0.8, c, smoothstep(0.0, 40.0, y));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = -5; root.add(mesh);
  // village lights clustered on the lower slopes
  const lp = [], lc = [], ls = [];
  for (let v = 0; v < 170; v++) {
    const a = A0 + 0.2 + R() * (A1 - A0 - 0.4), f = 0.02 + Math.pow(R(), 1.6) * 0.6, n = 6 + Math.floor(R() * 26);
    for (let k = 0; k < n; k++) {
      const aa = a + (R() - 0.5) * 0.012, ff = Math.max(0, f + (R() - 0.5) * 0.035), h = H(aa, ff);
      if (h > 200) continue;
      const r = rad(aa, ff); lp.push(C.x + Math.cos(aa) * r, h + 1.5, C.z + Math.sin(aa) * r);
      const w = R(); lc.push(1.3, 0.85 + w * 0.2, 0.45 + w * 0.25); ls.push(R());
    }
  }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); lg.setAttribute('aColor', new THREE.Float32BufferAttribute(lc, 3)); lg.setAttribute('aSeed', new THREE.Float32BufferAttribute(ls, 1));
  const lm = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uPx: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    vertexShader: 'attribute vec3 aColor; attribute float aSeed; uniform float uTime; uniform float uPx; varying vec3 vC; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv; float tw = 0.75 + 0.25*sin(uTime*(1.3+aSeed*2.5)+aSeed*50.0); vC = aColor*tw; gl_PointSize = (1.3 + aSeed*1.3) * uPx; }',
    fragmentShader: 'varying vec3 vC; void main(){ vec2 p = gl_PointCoord-0.5; float a = smoothstep(0.5, 0.1, length(p)); gl_FragColor = vec4(vC*a, 1.0); }',
  });
  const pts = new THREE.Points(lg, lm); pts.frustumCulled = false; pts.onBeforeRender = (r) => { lm.uniforms.uPx.value = r.getPixelRatio(); }; root.add(pts);
  return { count: lp.length / 3 };
}

// Raouché-like offshore limestone stacks: a great arch and a slimmer pillar (boxy noise-displaced blobs, faceted).
function buildRocks(root, x, z) {
  const rockMat = new THREE.MeshStandardMaterial({ map: ptex('rock_face_03_diff_1k.jpg', 14, true), normalMap: ptex('rock_face_03_nor_gl_1k.jpg', 14, false), vertexColors: true, roughness: 0.92, flatShading: true, color: 0x9e9cac, emissive: 0x2a2034, emissiveIntensity: 0.6 });
  const blob = (cx, cy, cz, sx, sy, sz, seed) => {
    const g = new THREE.IcosahedronGeometry(1, 4); const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
      const e = 0.62; vx = Math.sign(vx) * Math.pow(Math.abs(vx), e); vy = Math.sign(vy) * Math.pow(Math.abs(vy), e * 1.2); vz = Math.sign(vz) * Math.pow(Math.abs(vz), e);
      let wx = cx + vx * sx, wy = cy + vy * sy, wz = cz + vz * sz;
      const n = fbm(wx * 0.07, wy * 0.07, wz * 0.07 + seed, 4) - 0.5, strata = Math.sin(wy * 0.9 + n * 3) * 0.5;
      const k = 1 + n * 0.75 + strata * 0.05;
      wx = cx + (wx - cx) * k; wz = cz + (wz - cz) * k; wy = cy + (wy - cy) * (1 + n * 0.12);
      p.setXYZ(i, wx, wy, wz);
    }
    return g;
  };
  const parts = [
    blob(x - 18, 18, z, 15, 28, 17, 1), blob(x + 19, 12, z + 2, 10, 21, 12, 2), blob(x + 3, 32, z, 21, 10, 14, 3), blob(x - 10, 41, z - 1, 17, 9, 13, 4),
    blob(x - 30, 9, z + 4, 9, 14, 10, 10), blob(x + 9, 45, z + 1, 9, 5, 8, 11),
    blob(x + 55, 15, z - 28, 8, 26, 8, 5), blob(x + 54, 34, z - 27, 6, 8, 6.5, 6),
    blob(x - 34, 1, z + 9, 6, 4, 5, 7), blob(x + 32, 0.5, z - 10, 4, 3, 4, 8), blob(x + 64, 0.5, z - 20, 4, 2.5, 3, 9),
  ];
  const g = merge(parts.map(p => p.toNonIndexed ? p : p));
  const pos = g.attributes.position, uv = g.attributes.uv, cl = new Float32Array(pos.count * 3);
  const a = new V3(), b = new V3(), c = new V3(), n = new V3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
    n.subVectors(c, b).cross(new V3().subVectors(a, b)).normalize();
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let k = 0; k < 3; k++) {
      const v = [a, b, c][k];
      uv.setXY(i + k, ay > ax && ay > az ? v.x : ax > az ? v.z : v.x, ay > ax && ay > az ? v.z : v.y);
      const wet = sstep(3.5, 0.0, v.y), scrub = n.y > 0.72 ? 0.5 : 0;
      const base = [1.05, 1.0, 0.98], wetc = [0.32, 0.28, 0.3], green = [0.42, 0.46, 0.34];
      for (let ch = 0; ch < 3; ch++) cl[(i + k) * 3 + ch] = (base[ch] * (1 - wet) + wetc[ch] * wet) * (1 - scrub) + green[ch] * scrub;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(cl, 3)); g.computeVertexNormals();
  const m = new THREE.Mesh(g, rockMat); m.castShadow = false; root.add(m);
  // white surf where the sea meets the rock
  const foam = new THREE.Mesh(new THREE.RingGeometry(1, 1.6, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.75, 0.8), transparent: true, opacity: 0.35, depthWrite: false }));
  foam.rotation.x = -PI / 2; foam.scale.set(26, 12, 1); foam.position.set(x, -0.2, z); root.add(foam);
  const foam2 = foam.clone(); foam2.scale.set(9, 8, 1); foam2.position.set(x + 55, -0.2, z - 28); root.add(foam2);
  return { x, z, h: 47 };
}

// ------------------------------------------------------------------------------------------------
// Public: buildBeirut
// ------------------------------------------------------------------------------------------------
const ROW_W = { water: { heritage: 0.35, mandate: 0.45, sixties: 0.2 }, mid: { heritage: 0.5, mandate: 0.35, sixties: 0.15 }, back: { heritage: 0.2, mandate: 0.38, sixties: 0.42 } };
function planAndBuild(ctx, bx, bz, X0, X1, Z0, Z1, R) {
  const water = bz < 30, row = water ? 'water' : bz < 100 ? 'mid' : 'back';
  const zm = Z0 + (Z1 - Z0) * (water ? 0.5 : 0.44 + R() * 0.12);
  let front, back = lotsIn(X0, X1, zm, Z1, bx, R), towers = [];
  if (water) { const xm = (X0 + X1) / 2 + (R() - 0.5) * 2; front = [{ x0: X0, x1: xm, z0: Z0, z1: zm, moderne: true }, { x0: xm, x1: X1, z0: Z0, z1: zm, moderne: true }]; }
  else front = lotsIn(X0, X1, Z0, zm, bx, R);
  const towerSpec = { '148,132.5': { kind: 'glass', floors: 20, tint: '#8fb0d0', crown: 'warm' }, '27.5,132.5': { kind: 'glass', floors: 15, tint: '#c9a27a', crown: 'cyan' },
    '-148,67.5': { kind: 'sixties', floors: 14 }, '148,2.5': { kind: 'sixties', floors: 12 }, '-148,132.5': { kind: 'sixties', floors: 10 } }[`${bx},${bz}`];
  if (towerSpec) { const tw = Math.min(22, X1 - X0 - 16); back = [{ x0: X0, x1: X0 + (X1 - X0 - tw) / 2, z0: zm, z1: Z1 }, { x0: X0 + (X1 - X0 - tw) / 2, x1: X1 - (X1 - X0 - tw) / 2, z0: zm, z1: Z1, tower: towerSpec }, { x0: X1 - (X1 - X0 - tw) / 2, x1: X1, z0: zm, z1: Z1 }]; }
  const all = markStreets([...front, ...back], X0, X1, Z0, Z1);
  for (const l of all) {
    if (l.moderne) { l.floors = 5 + Math.floor(R() * 3); l.neon = true; buildModerne(ctx, l, R); continue; }
    if (l.tower && l.tower.kind === 'glass') { buildTower(ctx, l, R, l.tower); continue; }
    if (l.tower) { styleLot(l, 'sixties', R, { floors: l.tower.floors }); l.bands = 1; buildLot(ctx, l, R); continue; }
    styleLot(l, weighted(R, ROW_W[row]), R); buildLot(ctx, l, R);
  }
}
// Traffic lights + zebra crossings at every intersection of the grid (instanced).
function streetFurniture(root, roadsX, roadsZ, glows) {
  const K = kit(), zebra = [], poles = [], heads = [], lamps = [];
  const R = mulberry(77);
  for (const rx of roadsX) for (const rz of roadsZ) {
    for (const s of [-1, 1]) {
      if (!(rz === roadsZ[0] && s === 1)) for (let k = -5.2; k <= 5.2; k += 1.05) zebra.push({ m: T(rx + k, 0.045, rz + s * 8.4).multiply(new THREE.Matrix4().makeScale(0.55, 1, 2.6)) });
      for (let k = -4.8; k <= 4.8; k += 1.05) zebra.push({ m: T(rx + s * 9.1, 0.045, rz + k).multiply(new THREE.Matrix4().makeScale(2.6, 1, 0.55)) });
    }
    for (const [sx, sz, rot] of [[1, -1, PI], [-1, 1, 0]]) {
      const x = rx + sx * 7.4, z = rz + sz * 7.2, M = T(x, 0, z).multiply(new THREE.Matrix4().makeRotationY(rot + PI / 2));
      poles.push({ m: M });
      const H = M.clone().multiply(T(0, 3.3, 0.22)); heads.push({ m: H });
      const state = R() < 0.5 ? 0 : 2;
      [[1.0, 0.08, 0.05], [1.0, 0.55, 0.05], [0.1, 1.0, 0.45]].forEach((c, i) => {
        const on = i === state, k = on ? 3.0 : 0.12;
        lamps.push({ m: H.clone().multiply(T(0, 0.32 - i * 0.32, 0.17)), c: new THREE.Color(c[0] * k, c[1] * k, c[2] * k) });
        if (on) { const p = new V3(0, 0.32 - i * 0.32, 0.4).applyMatrix4(H); glows.push({ x: p.x, y: p.y, z: p.z, r: c[0], g: c[1], b: c[2], s: 1.6 }); }
      });
    }
  }
  const zm = instanced(new THREE.BoxGeometry(1, 0.02, 1), new THREE.MeshStandardMaterial({ color: 0xbdb5ae, roughness: 0.55 }), zebra, null); zm.receiveShadow = true;
  const pm = instanced(merge([lcyl(0.07, 0.09, 4.0, 0, 2.0, 0, 8), lbox(0.3, 0.3, 0.3, 0, 0.15, 0)]), K.metalDark, poles, null, { shadow: true });
  const hm = instanced(merge([lbox(0.36, 1.05, 0.26, 0, 0, 0), ...[0.32, 0, -0.32].map(y => lbox(0.34, 0.06, 0.2, 0, y + 0.15, 0.17))]), K.metalDark, heads, null);
  const lm = instanced(new THREE.SphereGeometry(0.1, 10, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), lamps, 'c');
  for (const m of [zm, pm, hm, lm]) root.add(m);
  return 4;
}
const mids = (a) => a.slice(1).map((v, i) => (v + a[i]) / 2);

export function buildBeirut(scene, opts = {}) {
  const t0 = performance.now();
  const { solids = [], roadsX = [-110, -55, 0, 55, 110], roadsZ = [-30, 35, 100, 165], rng, park = { x: 27.5, z: 67.5 },
    distant = true, filler = true, mountains = true, rocks = true, landmarks: lm = true } = opts;
  const hotel = opts.hotel === undefined ? { x: 82.5, z: 2.5, w: 30, d: 36, h: 44 } : opts.hotel;
  const R = typeof rng === 'function' ? rng : mulberry(typeof rng === 'number' ? rng : 7121961);
  WIN.clear();
  const K = kit(), root = new THREE.Group(); root.name = 'beirut'; scene.add(root);
  const P = makeProps(), glows = [];
  const towerMat = glassMaterial({ curtain: true, w: 1.8, h: 3.7, yr: [-0.9, 2.9], depth: 6, frac: [0.9, 0.74], refl: 1.0, base: 0.1 });
  const fillMat = glassMaterial({ curtain: true, w: 3.3, h: 3.3, yr: [-1.0, 2.3], depth: 4, frac: [0.4, 0.44], refl: 0.6 });
  const ctx = { B: null, K, P, glows, solids, towerMat, root, hotelSign: opts.hotelSign };
  const landmarks = {}; let calls = 0;
  if (opts.streetFurniture !== false) calls += streetFurniture(root, roadsX, roadsZ, glows);
  const bxs = [roadsX[0] - 38, ...mids(roadsX), roadsX[roadsX.length - 1] + 38], bzs = mids(roadsZ);
  for (const bx of bxs) for (const bz of bzs) {
    const W = Math.abs(bx) > 140 ? 40 : 34, D = 44, X0 = bx - W / 2, X1 = bx + W / 2, Z0 = bz - D / 2, Z1 = bz + D / 2;
    ctx.B = new Bucket();
    const near = (x, z) => Math.abs(bx - x) < 2 && Math.abs(bz - z) < 2;
    if (hotel && near(hotel.x, hotel.z)) { buildHotel(ctx, hotel, R); landmarks.hotel = { x: hotel.x, z: hotel.z, h: hotel.h }; }
    else if (park && near(park.x, park.z)) { /* Night Bloom park stays as world.js builds it */ }
    else if (near(-27.5, 67.5)) landmarks.clockTower = buildClockSquare(ctx, X0, X1, Z0, Z1, R, root);
    else if (near(-82.5, 132.5)) landmarks.serail = buildSerail(ctx, X0, X1, Z0, Z1, R);
    else if (near(-82.5, 2.5)) {                     // low heritage houses by the opening view (≤ ~16 m)
      const x0 = bx - 17, x1 = bx + 9, z0 = bz - 11.5, z1 = bz + 18.5;
      const lots = markStreets([...lotsIn(x0, x1, z0, z0 + 14, bx, R, 8, 13), ...lotsIn(x0, x1, z0 + 14, z1, bx, R, 8, 13)], x0, x1, z0, z1);
      for (const l of lots) { styleLot(l, 'heritage', R, { floors: 1 + (R() < 0.6 ? 1 : 0) }); l.roof = 'hip'; buildLot(ctx, l, R); }
    } else planAndBuild(ctx, bx, bz, X0, X1, Z0, Z1, R);
    calls += ctx.B.flush(root);
  }
  // ---- distant: outskirts ground, east downtown with mosque + cathedral, filler city, Mount Lebanon, sea rocks
  if (distant) {
    ctx.B = new Bucket();
    const gm = new THREE.MeshStandardMaterial({ color: 0x1c1418, roughness: 0.95 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1500, 800), gm); ground.rotation.x = -PI / 2; ground.position.set(0, -0.09, 352); root.add(ground);
    const sw = new THREE.Mesh(new THREE.BoxGeometry(1500, 1.2, 1.2), new THREE.MeshStandardMaterial({ color: 0xcfc2b8, roughness: 0.8 })); sw.position.set(0, -0.45, -48.6); root.add(sw);
    if (lm) {
      const pz = new THREE.PlaneGeometry(150, 150); pz.rotateX(-PI / 2); pz.translate(272, 0.02, 38);
      const pu = pz.attributes.uv, pp = pz.attributes.position; for (let i = 0; i < pu.count; i++) pu.setXY(i, pp.getX(i), pp.getZ(i));
      ctx.B.add(K.paving, pz, new THREE.Color(0.62, 0.55, 0.5));
      for (let i = 0; i < 26; i++) { const a = i / 26 * PI * 2; const x = 272 + Math.cos(a) * 60, z = 38 + Math.sin(a) * 60; ctx.B.add(K.metalDark, lcyl(0.08, 0.12, 4.5, x, 2.25, z, 6)); glows.push({ x, y: 4.6, z, r: 1.0, g: 0.72, b: 0.42, s: 3 }); }
      landmarks.mosque = buildMosque(ctx, 290, 6, root); landmarks.cathedral = buildCathedral(ctx, 262, 62, root); }
    calls += ctx.B.flush(root) + 4;
    if (filler) calls += fillerCity(root, R, fillMat, [{ x: 290, z: 6, r: 50 }, { x: 260, z: 70, r: 40 }, { x: 250, z: 30, r: 48 }]);
    if (mountains) { landmarks.mountLebanon = { x: 0, z: 900, villageLights: buildMountains(root, R).count }; calls += 2; }
    if (rocks) { landmarks.raouche = buildRocks(root, -120, -235); calls += 3; }
  }
  const detail = new THREE.Group(); detail.name = 'beirutDetail'; root.add(detail);
  const W = buildWindows(detail, K); calls += W.calls;
  calls += buildProps(detail, P, K);
  if (opts.reflectDetail !== true) detail.traverse(o => o.layers.set(1));   // main camera must enable layer 1 (main.js does)
  root.add(glowPoints(glows)); calls += 1;
  const stats = { drawCalls: calls, windows: W.count, solids: solids.length, buildMs: Math.round(performance.now() - t0), props: Object.fromEntries(Object.entries(P).map(([k, v]) => [k, v.length])), winTypes: [...WIN.values()].map(t => t.items.length + '/' + t.leaves.length) };
  return {
    root, landmarks, stats,
    update(dt, t) { U.uTime.value = t; U.uLit.value = 0.24 + 0.1 * Math.min(1, t / 150); },
    setLitFraction(v) { U.uLit.value = v; },
  };
}

// ------------------------------------------------------------------------------------------------
// Public: corniche — Beirut seafront railing (white posts, blue rails on a white curb), double-armed
// lamps, benches, Corniche paving and an optional Zaitunay-Bay-style timber boardwalk with pavilions.
// ------------------------------------------------------------------------------------------------
function pavingTexture() {
  const [c, g] = canvas(512, 512);
  g.fillStyle = '#8b8078'; g.fillRect(0, 0, 512, 512);
  const R = mulberry(4);
  for (let y = 0; y < 512; y += 32) for (let x = (y / 32) % 2 ? -32 : 0; x < 512; x += 64) {
    const v = 150 + R() * 40; g.fillStyle = `rgb(${v + 12},${v},${v - 10})`; g.fillRect(x + 2, y + 2, 60, 28);
    g.fillStyle = `rgba(0,0,0,${R() * 0.08})`; g.fillRect(x + 2 + R() * 40, y + 2 + R() * 20, 18, 8);
  }
  g.fillStyle = '#b07a64'; g.fillRect(0, 0, 512, 22);
  return ctex(c);
}
function planksTexture() {
  const [c, g] = canvas(512, 512); const R = mulberry(8);
  for (let y = 0; y < 512; y += 32) { const v = 0.75 + R() * 0.3; g.fillStyle = `rgb(${120 * v | 0},${82 * v | 0},${58 * v | 0})`; g.fillRect(0, y, 512, 30); g.fillStyle = 'rgba(20,10,6,0.7)'; g.fillRect(0, y + 30, 512, 2); for (let x = R() * 200; x < 512; x += 180 + R() * 200) g.fillRect(x, y, 2, 30); }
  return ctex(c);
}
export function corniche(scene, opts = {}) {
  const o = Object.assign({ x0: -186, x1: 186, z: -52.6, lampZ: -50.9, gaps: [[-81, 4.6]], lampEvery: 24, paving: true, benches: true, boardwalk: true }, opts);
  const K = kit(), root = new THREE.Group(); root.name = 'corniche'; scene.add(root);
  const B = new Bucket(), glows = [], lamps = [];
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f3ef, roughness: 0.4, metalness: 0.1 });
  const blue = new THREE.MeshStandardMaterial({ color: 0x2c8ad0, roughness: 0.3, metalness: 0.25 });
  const curbM = pbrMat('white_plaster_02', 1.8, { color: 0xf0ede6, normal: 0.5, grime: 0.6 });
  const segs = []; let a = o.x0;
  for (const [gx, gw] of o.gaps.slice().sort((p, q) => p[0] - q[0])) { if (gx - gw > a) segs.push([a, gx - gw]); a = gx + gw; }
  if (a < o.x1) segs.push([a, o.x1]);
  const posts = [];
  for (const [s0, s1] of segs) {
    const L = s1 - s0, cx = (s0 + s1) / 2;
    B.add(curbM, lbox(L, 0.42, 0.55, cx, 0.21, o.z));
    B.add(blue, lbox(L, 0.07, 0.57, cx, 0.36, o.z));
    for (const [y, r, m] of [[1.12, 0.045, white], [0.86, 0.032, blue], [0.62, 0.032, blue]]) { const g = lcyl(r, r, L, 0, 0, 0, 8); g.rotateZ(PI / 2); g.translate(cx, y, o.z); B.add(m, g); }
    for (let x = s0 + 0.1; x <= s1 - 0.05; x += 1.6) posts.push({ m: T(x, 0.42, o.z) });
  }
  const postGeo = merge([lbox(0.07, 0.72, 0.07, 0, 0.36, 0), lbox(0.11, 0.05, 0.11, 0, 0.74, 0)]);
  const pm = instanced(postGeo, white, posts, null, { shadow: true }); if (pm) root.add(pm);
  // double-armed lampposts
  const arm = (s) => new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new V3(0, 6.6, 0), new V3(s * 0.2, 7.6, 0), new V3(s * 1.25, 7.25, 0)), 12, 0.05, 6);
  const poleGeo = merge([lcyl(0.1, 0.16, 7.0, 0, 3.5, 0, 10), lcyl(0.22, 0.26, 0.9, 0, 0.45, 0, 10), arm(1), arm(-1), lcyl(0.13, 0.05, 0.35, 1.25, 7.05, 0, 8), lcyl(0.13, 0.05, 0.35, -1.25, 7.05, 0, 8)]);
  const lampItems = [], globes = [];
  for (let x = o.x0 + 6; x < o.x1 - 3; x += o.lampEvery) {
    if (o.gaps.some(([gx, gw]) => Math.abs(x - gx) < gw + 2)) continue;
    lampItems.push({ m: T(x, 0, o.lampZ) }); lamps.push({ x, z: o.lampZ });
    for (const s of [-1, 1]) { globes.push({ m: T(x + s * 1.25, 6.78, o.lampZ) }); glows.push({ x: x + s * 1.25, y: 6.75, z: o.lampZ, r: 1.0, g: 0.74, b: 0.45, s: 3.2 }); }
    glows.push({ x, y: 0.4, z: o.lampZ, r: 0.5, g: 0.3, b: 0.18, s: 9 });
  }
  const lm = instanced(poleGeo, new THREE.MeshStandardMaterial({ color: 0xdfe3e6, roughness: 0.35, metalness: 0.5 }), lampItems, null, { shadow: true }); if (lm) root.add(lm);
  const gm = instanced(new THREE.SphereGeometry(0.2, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.9, 1.2), toneMapped: false }), globes, null); if (gm) root.add(gm);
  if (o.benches) {
    const bench = merge([lbox(1.9, 0.06, 0.5, 0, 0.46, 0), lbox(1.9, 0.4, 0.05, 0, 0.75, 0.24), lbox(0.06, 0.46, 0.5, -0.8, 0.23, 0), lbox(0.06, 0.46, 0.5, 0.8, 0.23, 0)]);
    const items = []; for (let x = o.x0 + 18; x < o.x1 - 3; x += o.lampEvery) if (!o.gaps.some(([gx, gw]) => Math.abs(x - gx) < gw + 3)) items.push({ m: T(x, 0.06, o.z + 1.3).multiply(new THREE.Matrix4().makeRotationY(PI)) });
    const bm = instanced(bench, K.wood, items, null, { shadow: true }); if (bm) root.add(bm);
  }
  if (o.paving) {
    const t = pavingTexture(); const pm2 = new THREE.MeshStandardMaterial({ map: t, roughness: 0.32, metalness: 0.0 });
    const g = new THREE.PlaneGeometry(o.x1 - o.x0, 3.2); g.rotateX(-PI / 2); g.translate((o.x0 + o.x1) / 2, 0.075, o.z + 1.95);
    const uv = g.attributes.uv, p = g.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 2.5, (p.getZ(i) - o.z) / 2.5);
    B.add(pm2, g);
  }
  if (o.boardwalk) {                                   // Zaitunay-Bay style marina boardwalk beyond the railing
    const bx0 = o.boardwalk.x0 ?? -130, bx1 = o.boardwalk.x1 ?? -32, bz0 = o.z - 0.9, bz1 = o.z - 9.5;
    const wood = new THREE.MeshStandardMaterial({ map: planksTexture(), roughness: 0.45 });
    const deck = lbox(bx1 - bx0, 0.3, bz0 - bz1, (bx0 + bx1) / 2, -0.05, (bz0 + bz1) / 2); const uv = deck.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4, uv.getY(i) / 4); B.add(wood, deck);
    const pil = []; for (let x = bx0 + 1; x < bx1; x += 4) pil.push({ m: T(x, -1.5, bz1 + 0.3) }); const pmm = instanced(lcyl(0.2, 0.2, 3, 0, 0, 0, 8), K.wood, pil, null); if (pmm) root.add(pmm);
    B.add(K.glassRail, lquad(bx0, bx1, 0.1, 1.1, 0).translate(0, 0, bz1 + 0.15));
    B.add(K.metalLight, lbox(bx1 - bx0, 0.06, 0.08, (bx0 + bx1) / 2, 1.12, bz1 + 0.15));
    for (const px of [bx0 + 14, bx1 - 16]) {         // glass pavilions (restaurants) with white canopies
      const r = { x0: px - 6, x1: px + 6, z0: bz1 + 1.5, z1: bz0 - 1.2 };
      for (let f = 0; f < 4; f++) { const F = faceOf(r, f); const q = lquad(-F.len / 2, F.len / 2, 0.1, 3.3); const u = q.attributes.uv, pp = q.attributes.position; for (let i = 0; i < u.count; i++) u.setXY(i, pp.getX(i) + F.len / 2, pp.getY(i)); B.add(glassMaterial._pav || (glassMaterial._pav = glassMaterial({ curtain: true, w: 2.0, h: 3.4, yr: [-0.1, 3.2], depth: 5, frac: [0.92, 0.85], refl: 0.6, shop: 1 })), q.applyMatrix4(F.M), col('#e8e2da')); }
      B.add(white, lbox(14, 0.25, (bz0 - bz1) - 0.4, px, 3.45, (bz0 + bz1) / 2));
      glows.push({ x: px, y: 2, z: (bz0 + bz1) / 2 - 3, r: 1.0, g: 0.7, b: 0.4, s: 10 });
    }
    for (let x = bx0 + 3; x < bx1; x += 7) glows.push({ x, y: 0.5, z: bz1 + 0.4, r: 1.0, g: 0.75, b: 0.45, s: 1.6 });
  }
  B.flush(root);
  root.add(glowPoints(glows));
  return { root, lamps, update() {} };
}
