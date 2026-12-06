// Afterglow — photographic ground: wet asphalt, stone pavers, granite curbs, road markings, ironwork.
//
//   import { createGroundMaterials, buildRoadDetails, applyToWorld } from './ground.js';
//   const ground = createGroundMaterials(THREE, renderer);          // PBR materials (world-space UVs, wetness)
//   applyToWorld(scene, ground, { reflector: world.water });        // swap world.js flat materials in place
//   buildRoadDetails(scene, LAYOUT_OR_DEFAULT, ground);              // markings, curbs, manholes, drains, promenade bands
//   ground.setWetness(0.85); ground.setPuddles(0.45);                // any time
//   ground.update(elapsedSeconds);                                   // per frame (ripples)
//
// Textures: Poly Haven (CC0) — asphalt_02, rectangular_paving, granite_tile_04, granite_tile. See GROUND_INTEGRATION.md.

export const DEFAULT_LAYOUT = {
  roadsX: [-110, -55, 0, 55, 110], roadXWidth: 13, roadXZ: [-36, 200],
  roadsZ: [-30, 35, 100, 165], roadZWidth: 12, roadZX: [-190, 190],
  marina: { zMin: -49.4, zMax: -39.4, centre: -44.4, x: [-190, 190] },
  walkway: { zMin: -53, zMax: -49.4 },
  median: { zMin: -39.4, zMax: -36 },
  sidewalk: 3.2,
  // the T-junction road (sidewalk only on its north side, N–S roads only continue north)
  tRoadZ: -30,
};

// mask texture covers this world rectangle (x, z, width, depth)
const MASK_RECT = [-200, -60, 400, 270];

// ---------------------------------------------------------------- GLSL
const GLSL_COMMON = /* glsl */`
varying vec3 vGW;
uniform float uWet, uPuddles, uTime, uPorosity, uMacro, uPuddleMul, uWearMul, uEnvSpec, uEnvDiff, uReflStrength, uReflY, uCoat, uReflMul;
uniform sampler2D tLayout; uniform vec4 uLayoutRect;
#ifdef G_PLANAR
uniform sampler2D tReflect; uniform mat4 uReflMat;
#endif
float gHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float gNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(gHash(i), gHash(i+vec2(1,0)), f.x), mix(gHash(i+vec2(0,1)), gHash(i+vec2(1,1)), f.x), f.y); }
float gFbm(vec2 p){ float v = 0.0, a = 0.5; mat2 r = mat2(0.8,-0.6,0.6,0.8); for (int i = 0; i < 4; i++){ v += a*gNoise(p); p = r*p*2.03 + 11.7; a *= 0.5; } return v / 0.9375; }
`;

function patchMaterial(THREE, mat, U, cfg) {
  const local = {
    uTile: { value: 1 / (cfg.tile || 1) },
    uUvRot: { value: cfg.uvRot || 0 },
    uPorosity: { value: cfg.porosity ?? 1 },
    uMacro: { value: cfg.macro ?? 0.25 },
    uPuddleMul: { value: cfg.puddleMul ?? 1 },
    uWearMul: { value: cfg.wear ?? 0 },
    uEnvSpec: { value: cfg.envSpec ?? 1 },
    uEnvDiff: { value: cfg.envDiff ?? 1 },
    uCoat: { value: cfg.coat ?? 1 },
    uReflMul: { value: cfg.reflMul ?? 1 },
  };
  mat.userData.ground = { cfg, uniforms: local };
  const worldUV = cfg.worldUV !== false;
  mat.customProgramCacheKey = () => 'ground:' + (worldUV ? 1 : 0) + ':' + (U.tReflect.value ? 1 : 0) + ':' + (cfg.paint ? 1 : 0);
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, local);
    if (worldUV) sh.defines = { ...(sh.defines || {}), G_WORLDUV: '' };
    if (U.tReflect.value) sh.defines = { ...(sh.defines || {}), G_PLANAR: '' };
    if (cfg.paint) sh.defines = { ...(sh.defines || {}), G_PAINT: '' };

    // ---------- vertex: world position + world-space (tri)planar UVs
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGW; uniform float uTile; uniform float uUvRot;')
      .replace('#include <uv_vertex>', /* glsl */`#include <uv_vertex>
      vec4 gW4 = vec4(position, 1.0);
      #ifdef USE_INSTANCING
        gW4 = instanceMatrix * gW4;
      #endif
      gW4 = modelMatrix * gW4;
      vGW = gW4.xyz;
      #ifdef G_WORLDUV
        vec3 gNw = normalize(mat3(modelMatrix) * normal);
        vec2 gUv = abs(gNw.y) > 0.6 ? gW4.xz : (abs(gNw.x) > abs(gNw.z) ? vec2(gW4.z, gW4.y) : gW4.xy);
        float gc = cos(uUvRot), gs = sin(uUvRot);
        gUv = mat2(gc, gs, -gs, gc) * gUv * uTile;
        #ifdef USE_MAP
          vMapUv = gUv;
        #endif
        #ifdef USE_NORMALMAP
          vNormalMapUv = gUv;
        #endif
        #ifdef USE_ROUGHNESSMAP
          vRoughnessMapUv = gUv;
        #endif
        #ifdef USE_AOMAP
          vAoMapUv = gUv;
        #endif
      #endif`);

    // ---------- fragment
    let f = sh.fragmentShader;
    f = f.replace('#include <common>', '#include <common>\n' + GLSL_COMMON);
    // separate diffuse / specular IBL gain (scene.environmentIntensity overrides material.envMapIntensity in r170)
    f = f.replace('#include <envmap_physical_pars_fragment>', THREE.ShaderChunk.envmap_physical_pars_fragment
      .replace('return PI * envMapColor.rgb * envMapIntensity;', 'return PI * envMapColor.rgb * envMapIntensity * uEnvDiff;')
      .replace('return envMapColor.rgb * envMapIntensity;', 'return envMapColor.rgb * envMapIntensity * uEnvSpec;'));
    f = f.replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
      float gMac = gFbm(vGW.xz * 0.045);
      float gMac2 = gNoise(vGW.xz * 0.37 + 4.0);
      diffuseColor.rgb *= max(0.0, 1.0 + uMacro * ((gMac - 0.5) * 1.5 + (gMac2 - 0.5) * 0.45));
      #ifdef G_PAINT
        // worn road paint: aggregate shows through, edges chipped, faded in wheel paths
        float gChip = gNoise(vGW.xz * 9.0) * 0.6 + gNoise(vGW.xz * 31.0) * 0.4;
        float gFade = gFbm(vGW.xz * 0.6 + 2.0);
        diffuseColor.a *= smoothstep(0.18, 0.34, gChip * 0.75 + gFade * 0.45);
      #endif`);
    f = f.replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
      vec4 gLay = texture2D(tLayout, (vGW.xz - uLayoutRect.xy) / uLayoutRect.zw);
      float gWear = gLay.r * uWearMul;
      #ifdef G_PAINT
        diffuseColor.a *= 1.0 - gLay.r * 0.55;
      #endif
      diffuseColor.rgb *= (1.0 - gWear * 0.28) * (1.0 - gLay.b * 0.55 * uWearMul);
      roughnessFactor *= (1.0 - gWear * 0.35) * (1.0 + (gMac - 0.5) * 0.35);
      // puddles: low-frequency world noise, biased toward gutters and rutted wheel paths
      float gP = gFbm(vGW.xz * 0.085 + 7.3) * 0.72 + gNoise(vGW.xz * 0.75) * 0.18 + gNoise(vGW.xz * 3.1) * 0.1;
      gP += gLay.g * 0.42 + gWear * 0.12;
      float gThr = 1.0 - uPuddles * 0.75;
      float gPud = smoothstep(gThr, gThr + 0.09, gP) * uWet * uPuddleMul;
      float gHalo = smoothstep(gThr - 0.14, gThr, gP) * uWet * uPuddleMul;
      diffuseColor.rgb *= 1.0 - gHalo * 0.25; roughnessFactor *= 1.0 - gHalo * 0.45;
      float gDamp = clamp(uWet * uPorosity, 0.0, 1.0);
      diffuseColor.rgb *= mix(1.0, 0.38, gDamp);          // water darkens porous surfaces
      diffuseColor.rgb *= mix(1.0, 0.7, gPud);
      roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.45, uWet);
      roughnessFactor = mix(roughnessFactor, 0.03, gPud);
      normal = normalize(mix(normal, nonPerturbedNormal, gPud * 0.97));`);
    f = f.replace('#include <lights_physical_fragment>', /* glsl */`#include <lights_physical_fragment>
      #ifdef USE_CLEARCOAT
        // thin water film = flat clear coat
        material.clearcoat = clamp((uWet * 0.55 * uPorosity + gPud) * uCoat, 0.0, 1.0);
        material.clearcoatRoughness = clamp(mix(0.16, 0.0, gPud), 0.0525, 1.0);
      #endif`);
    f = f.replace('#include <opaque_fragment>', /* glsl */`
      #ifdef G_PLANAR
      {
        vec3 gV = normalize(cameraPosition - vGW);
        vec3 gWn = normalize(inverseTransformDirection(normal, viewMatrix));
        vec4 gR = uReflMat * vec4(vGW.x, uReflY, vGW.z, 1.0);
        float gRip = sin(vGW.x * 2.3 + uTime * 1.3) * sin(vGW.z * 1.9 - uTime * 1.1);
        gR.xy += (gWn.xz * 0.035 * (1.0 - gPud) + gRip * 0.0012 * gPud) * gR.w;
        // roughness-driven blur: 8-tap rotated disc, radius grows with roughness (puddles stay sharp)
        float gRough = clamp(roughnessFactor, 0.0, 1.0);
        float gRad = mix(0.002, 0.045, smoothstep(0.03, 0.6, gRough)) * gR.w;
        float gA0 = gHash(gl_FragCoord.xy) * 6.2831;
        vec3 gRefl = texture2DProj(tReflect, gR).rgb * 0.2;
        for (int k = 0; k < 8; k++) {
          float a = gA0 + float(k) * 2.3999632, rr = sqrt((float(k) + 0.5) / 8.0);
          gRefl += texture2DProj(tReflect, gR + vec4(cos(a) * rr * gRad, sin(a) * rr * gRad * 0.6, 0.0, 0.0)).rgb * 0.1;
        }
        // compress hot sources so lamps become soft pools, not hard copies
        gRefl = gRefl / (1.0 + max(max(gRefl.r, gRefl.g), gRefl.b) * 0.35 * (1.0 - gPud * 0.6));
        float gF = 0.02 + 0.98 * pow(1.0 - clamp(gV.y, 0.0, 1.0), 5.0);
        gF *= smoothstep(0.75, 0.25, gV.y);                       // nothing when looking steeply down
        float gPatch = smoothstep(0.38, 0.72, gFbm(vGW.xz * 0.06 + 19.0));   // the wet film is patchy, not a sheet
        float gFilm = uWet * uPorosity * 0.55 * (1.0 - gRough) * mix(0.15, 1.0, gPatch);
        float gAmt = clamp(gPud + gFilm, 0.0, 1.0) * uReflMul;
        outgoingLight = mix(outgoingLight, gRefl, clamp(gF * gAmt * uReflStrength, 0.0, 0.9));
      }
      #endif
      #include <opaque_fragment>`);
    sh.fragmentShader = f;
    mat.userData.shader = sh;
  };
  mat.needsUpdate = true;
  return mat;
}

// ---------------------------------------------------------------- layout mask (R tyre wear, G gutter/puddle bias, B oil stains)
function layoutMask(THREE, L) {
  const W = 2048, H = 1536;
  // strokes go on a CPU canvas without filters, then one blur pass at the end. A per-stroke canvas blur filter
  // (thousands of GPU blur passes) stalled Chrome's GPU process at load and lost the WebGL context.
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const [rx, rz, rw, rd] = MASK_RECT;
  const X = x => (x - rx) / rw * W, Z = z => (z - rz) / rd * H, S = m => m / rw * W;
  let seed = 31; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  const line = (x1, z1, x2, z2, w, col) => { g.strokeStyle = col; g.lineWidth = Math.max(1, S(w)); g.beginPath(); g.moveTo(X(x1), Z(z1)); g.lineTo(X(x2), Z(z2)); g.stroke(); };
  const along = (axis, c0, a, b, w, rgb, aMin, aMax, step = 9) => {
    for (let s = a; s < b; s += step) {
      const e = Math.min(b, s + step), al = aMin + r() * (aMax - aMin);
      const col = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${al.toFixed(3)})`;
      axis === 'x' ? line(s, c0, e, c0, w, col) : line(c0, s, c0, e, w, col);
    }
  };
  // lanes: [axis, centre, half width, lane width, extent]
  const roads = [];
  for (const x of L.roadsX) roads.push(['z', x, L.roadXWidth / 2, L.roadXWidth / 4, L.roadXZ]);
  for (const z of L.roadsZ) roads.push(['x', z, L.roadZWidth / 2, L.roadZWidth / 4, L.roadZX]);
  for (const [axis, c0, hw, lw, [a, b]] of roads) {
    for (const k of [-1.5, -0.5, 0.5, 1.5]) {
      const lc = c0 + k * lw;
      for (const o of [-0.82, 0.82]) along(axis, lc + o, a, b, 0.6, [255, 0, 0], 0.35, 0.75);
      along(axis, lc, a, b, 0.5, [0, 0, 255], 0.0, 0.18, 4);
    }
    for (const sgn of [-1, 1]) along(axis, c0 + sgn * (hw - 0.45), a, b, 1.1, [0, 255, 0], 0.15, 0.85, 6);
  }
  { const m = L.marina; // Marina Drive: two lanes either side of the centre
    for (const k of [-1, 1]) { const lc = m.centre + k * 2.25; for (const o of [-0.82, 0.82]) along('x', lc + o, m.x[0], m.x[1], 0.6, [255, 0, 0], 0.4, 0.8); along('x', lc, m.x[0], m.x[1], 0.5, [0, 0, 255], 0.0, 0.2, 4); }
    along('x', m.zMin + 0.45, m.x[0], m.x[1], 1.1, [0, 255, 0], 0.2, 0.9, 6);
    along('x', m.zMax - 0.45, m.x[0], m.x[1], 1.1, [0, 255, 0], 0.2, 0.9, 6);
  }
  // braking stains before stop lines + random oil drips
  for (let i = 0; i < 900; i++) {
    const road = roads[Math.floor(r() * roads.length)];
    const [axis, c0, hw, , [a, b]] = road;
    const s = a + r() * (b - a), o = (r() * 2 - 1) * hw * 0.9;
    const [x, z] = axis === 'z' ? [c0 + o, s] : [s, c0 + o];
    g.fillStyle = `rgba(0,0,255,${(0.15 + r() * 0.35).toFixed(3)})`;
    g.beginPath(); g.ellipse(X(x), Z(z), S(0.25 + r() * 0.5), S(0.25 + r() * 0.6), r() * 3, 0, Math.PI * 2); g.fill();
  }
  const cb = document.createElement('canvas'); cb.width = W; cb.height = H;
  const gb = cb.getContext('2d', { willReadFrequently: true }); gb.filter = 'blur(2px)'; gb.drawImage(c, 0, 0); gb.filter = 'none';
  const t = new THREE.CanvasTexture(cb);
  t.flipY = false; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.colorSpace = THREE.NoColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  return t;
}

// ---------------------------------------------------------------- procedural ironwork
function manholeTexture(THREE) {
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
  const h = N / 2;
  g.fillStyle = '#3a3a3c'; g.fillRect(0, 0, N, N);
  g.fillStyle = '#2a2a2c'; g.beginPath(); g.arc(h, h, h * 0.98, 0, 7); g.fill();
  g.strokeStyle = '#6a6766'; g.lineWidth = N * 0.035; g.beginPath(); g.arc(h, h, h * 0.9, 0, 7); g.stroke();
  g.strokeStyle = '#1a1a1b'; g.lineWidth = N * 0.012; g.beginPath(); g.arc(h, h, h * 0.84, 0, 7); g.stroke();
  g.save(); g.beginPath(); g.arc(h, h, h * 0.8, 0, 7); g.clip();
  const step = N / 18;
  for (let y = 0; y < N; y += step) for (let x = 0; x < N; x += step) {
    const o = ((y / step) % 2) * step / 2;
    g.fillStyle = '#5e5b5a'; g.fillRect(x + o + step * 0.2, y + step * 0.2, step * 0.55, step * 0.55);
  }
  g.restore();
  g.fillStyle = '#5a5756'; g.fillRect(h - N * 0.16, h - N * 0.05, N * 0.32, N * 0.1);
  g.fillStyle = '#2a2a2c'; g.font = `bold ${N * 0.06}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('EAUX', h, h + 1);
  // rust + grime
  let s = 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 1600; i++) { g.fillStyle = r() < 0.5 ? `rgba(110,60,35,${r() * 0.18})` : `rgba(10,10,10,${r() * 0.25})`; g.fillRect(r() * N, r() * N, 2 + r() * 6, 2 + r() * 6); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function grateTexture(THREE) {
  const W = 256, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  g.fillStyle = '#4a4848'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#070606';
  for (let y = 40; y < H - 40; y += 34) g.fillRect(36, y, W - 72, 18);
  g.strokeStyle = '#2c2b2b'; g.lineWidth = 10; g.strokeRect(8, 8, W - 16, H - 16);
  let s = 9; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(100,55,30,${r() * 0.2})`; g.fillRect(r() * W, r() * H, 3 + r() * 5, 3 + r() * 5); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// ---------------------------------------------------------------- materials
export function createGroundMaterials(THREE, renderer, opts = {}) {
  const base = opts.base ?? './assets/ground/';
  const layout = opts.layout ?? DEFAULT_LAYOUT;
  const aniso = Math.min(16, renderer?.capabilities?.getMaxAnisotropy?.() ?? 8);
  const loader = new THREE.TextureLoader();
  const cache = new Map();
  const tex = (file, srgb) => {
    if (cache.has(file)) return cache.get(file);
    const t = loader.load(base + file);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    cache.set(file, t); return t;
  };
  const set = (name, res) => ({ map: tex(`${name}_diff_${res}.jpg`, true), normalMap: tex(`${name}_nor_gl_${res}.jpg`), arm: tex(`${name}_arm_${res}.jpg`) });

  const U = {
    uWet: { value: opts.wetness ?? 0.85 },
    uPuddles: { value: opts.puddles ?? 0.45 },
    uTime: { value: 0 },
    tLayout: { value: layoutMask(THREE, layout) },
    uLayoutRect: { value: new THREE.Vector4(...MASK_RECT) },
    tReflect: { value: null },
    uReflMat: { value: new THREE.Matrix4() },
    uReflY: { value: -0.35 },
    uReflStrength: { value: opts.reflectionStrength ?? 1.0 },
  };

  const pbr = (s, { color = 0xffffff, normalScale = 1, roughness = 1, tile, uvRot, porosity, macro, wear, puddleMul, envSpec = 2.2, envDiff = 0.8, coat = 1, ao = 1, reflMul = 1 }) => {
    const m = new THREE.MeshPhysicalMaterial({
      color, map: s.map, normalMap: s.normalMap, normalScale: new THREE.Vector2(normalScale, normalScale),
      roughnessMap: s.arm, roughness, metalness: 0, aoMap: s.arm, aoMapIntensity: ao,
      clearcoat: 1, clearcoatRoughness: 0.1, specularIntensity: 1, ior: 1.5,
    });
    return patchMaterial(THREE, m, U, { tile, uvRot, porosity, macro, wear, puddleMul, envSpec, envDiff, coat, reflMul });
  };

  const asphaltSet = set('asphalt_02', '2k');
  const pavingSet = set('rectangular_paving', '1k');
  const slabSet = set('granite_tile_04', '1k');
  const curbSet = set('granite_tile', '1k');

  const asphalt = pbr(asphaltSet, { color: new THREE.Color(0.42, 0.40, 0.43), tile: 3.0, normalScale: 1.1, porosity: 1, macro: 0.35, wear: 1, envSpec: 2.6, envDiff: 0.6 });
  const sidewalk = pbr(pavingSet, { color: new THREE.Color(1.05, 0.93, 0.86), tile: 2.0, uvRot: Math.PI / 2, normalScale: 1.0, porosity: 0.8, macro: 0.2, puddleMul: 0.55, envSpec: 1.8, coat: 0.45, reflMul: 0.2 });
  const promenade = pbr(slabSet, { color: new THREE.Color(1.55, 1.36, 1.18), tile: 3.6, normalScale: 0.9, porosity: 0.7, macro: 0.18, puddleMul: 0.6, envSpec: 2.0, coat: 0.55, reflMul: 0.25 });
  const curb = pbr(curbSet, { color: new THREE.Color(2.6, 2.45, 2.3), tile: 4.6, normalScale: 0.7, porosity: 0.45, macro: 0.15, puddleMul: 0, envSpec: 1.6, reflMul: 0.1 });
  const band = pbr(curbSet, { color: new THREE.Color(1.35, 1.25, 1.2), tile: 2.3, normalScale: 0.7, porosity: 0.5, macro: 0.15, puddleMul: 0.5, envSpec: 1.8, coat: 0.5, reflMul: 0.25 });
  const lot = pbr(pavingSet, { color: new THREE.Color(0.55, 0.5, 0.5), tile: 3.0, normalScale: 0.8, porosity: 0.8, macro: 0.3, puddleMul: 0.8, envSpec: 1.5, coat: 0.35, reflMul: 0.15 });

  const markings = patchMaterial(THREE, new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.55, metalness: 0, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    normalMap: asphaltSet.normalMap, normalScale: new THREE.Vector2(0.35, 0.35), clearcoat: 1, clearcoatRoughness: 0.1,
  }), U, { tile: 3.0, porosity: 0.35, macro: 0.08, wear: 1, puddleMul: 1, envSpec: 1.6, envDiff: 0.8, paint: true });

  const manhole = patchMaterial(THREE, new THREE.MeshPhysicalMaterial({
    map: manholeTexture(THREE), color: 0xffffff, roughness: 0.6, metalness: 0.25, clearcoat: 1,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  }), U, { worldUV: false, porosity: 0.3, macro: 0.1, puddleMul: 0.4, envSpec: 1.8 });
  manhole.bumpMap = manhole.map; manhole.bumpScale = 2.5;
  const drain = patchMaterial(THREE, new THREE.MeshPhysicalMaterial({
    map: grateTexture(THREE), roughness: 0.55, metalness: 0.25, clearcoat: 1,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  }), U, { worldUV: false, porosity: 0.3, macro: 0.1, puddleMul: 0.3, envSpec: 1.8 });
  drain.bumpMap = drain.map; drain.bumpScale = 3;

  const all = { asphalt, sidewalk, promenade, curb, band, lot, markings, manhole, drain };
  let reflector = null;
  const api = {
    ...all, __THREE: THREE, uniforms: U, layout, list: Object.values(all),
    setWetness(w) { U.uWet.value = w; },
    setPuddles(p) { U.uPuddles.value = p; },
    setReflectionStrength(s) { U.uReflStrength.value = s; },
    /** Reuse a three.js Reflector's mirror texture for puddle reflections (pass null to disable). */
    setReflector(r) {
      reflector = r;
      const had = !!U.tReflect.value;
      U.tReflect.value = r ? r.getRenderTarget().texture : null;
      if (r) {
        r.updateMatrixWorld(); U.uReflY.value = r.getWorldPosition(new THREE.Vector3()).y;
        // while the mirror renders its own view, the ground must not sample the target being drawn (feedback loop)
        if (!r.userData.groundWrapped) {
          const orig = r.onBeforeRender, blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); blank.needsUpdate = true;
          r.onBeforeRender = function (...args) { const keep = U.tReflect.value; U.tReflect.value = blank; try { orig.apply(this, args); } finally { U.tReflect.value = keep; } };
          r.userData.groundWrapped = true;
        }
      }
      if (had !== !!r) for (const m of api.list) m.needsUpdate = true;
    },
    /** Call once per frame (after the reflector has been positioned); t = elapsed seconds. */
    update(t = 0) {
      U.uTime.value = t;
      if (reflector) {
        const tm = reflector.material.uniforms?.textureMatrix?.value;
        if (tm) U.uReflMat.value.multiplyMatrices(tm, _inv.copy(reflector.matrixWorld).invert());
      }
    },
    dispose() { for (const m of api.list) m.dispose(); for (const t of cache.values()) t.dispose(); U.tLayout.value.dispose(); },
  };
  const _inv = new THREE.Matrix4();
  return api;
}

// ---------------------------------------------------------------- geometry helpers
function intervals(lo, hi, cuts) {   // [lo,hi] minus cut intervals
  let out = [[lo, hi]];
  for (const [a, b] of cuts) {
    const next = [];
    for (const [s, e] of out) { if (b <= s || a >= e) next.push([s, e]); else { if (a > s) next.push([s, a]); if (b < e) next.push([b, e]); } }
    out = next;
  }
  return out.filter(([s, e]) => e - s > 0.05);
}

class QuadBatch {
  constructor() { this.p = []; this.c = []; this.i = []; }
  // centre (x,z), extent along x (lx) and along z (lz)
  add(x, z, lx, lz, y, col) {
    const n = this.p.length / 3, hx = lx / 2, hz = lz / 2;
    this.p.push(x - hx, y, z + hz, x + hx, y, z + hz, x + hx, y, z - hz, x - hx, y, z - hz);
    for (let k = 0; k < 4; k++) this.c.push(col[0], col[1], col[2]);
    this.i.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  geometry(THREE) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    const n = new Float32Array(this.p.length); for (let k = 1; k < n.length; k += 3) n[k] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.p.filter((_, k) => k % 3 !== 1).map(v => v / 3), 2));
    g.setIndex(this.i); g.computeBoundingSphere(); return g;
  }
}

function curbGeometry(THREE, length, w = 0.24, h = 0.10, bev = 0.03) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, -0.03); s.lineTo(w / 2, -0.03); s.lineTo(w / 2, h - bev);
  s.quadraticCurveTo(w / 2, h, w / 2 - bev, h);
  s.lineTo(-w / 2 + bev * 0.5, h); s.quadraticCurveTo(-w / 2, h, -w / 2, h - bev * 0.5);
  s.lineTo(-w / 2, -0.03);
  const g = new THREE.ExtrudeGeometry(s, { depth: length, bevelEnabled: false, curveSegments: 4, steps: 1 });
  g.translate(0, 0, -length / 2);  // extruded along local z, centred
  return g;
}

// ---------------------------------------------------------------- road details
/**
 * Adds markings, granite curbs, manholes, drains and promenade stone bands.
 * @param scene THREE.Scene (or Group)
 * @param layout DEFAULT_LAYOUT-shaped object (missing keys fall back to defaults)
 * @param materials result of createGroundMaterials (required — THREE is taken from it)
 * @returns THREE.Group containing everything (scene.remove(group) to undo)
 */
export function buildRoadDetails(scene, layout, materials) {
  const L = { ...DEFAULT_LAYOUT, ...(layout || {}) };
  if (Array.isArray(layout?.roadsX) && !layout.roadXZ) L.roadXZ = DEFAULT_LAYOUT.roadXZ;
  const M = materials;
  const THREE = _threeFrom(M);
  const group = new THREE.Group(); group.name = 'groundDetails';
  const WHITE = [0.7, 0.69, 0.66], YELLOW = [0.92, 0.6, 0.1];
  const Q = new QuadBatch();
  const hx = L.roadXWidth / 2, hz = L.roadZWidth / 2, sw = L.sidewalk;
  const yX = 0.032, yZ = 0.034, yM = 0.04;      // just above world.js road planes (0.02 / 0.025 / 0.03)
  const DASH = 3, GAP = 6;

  // N–S roads (traffic along z)
  for (const x0 of L.roadsX) {
    const [za, zb] = L.roadXZ;
    const box = L.roadsZ.map(z0 => [z0 - hz - sw - 1.6, z0 + hz + sw + 1.6]);
    for (const [a, b] of intervals(za, zb, box)) {
      for (const o of [-0.18, 0.18]) Q.add(x0 + o, (a + b) / 2, 0.12, b - a, yX, YELLOW);
      for (const o of [-hx + 0.45, hx - 0.45]) Q.add(x0 + o, (a + b) / 2, 0.15, b - a, yX, WHITE);
      for (const o of [-hx / 2, hx / 2]) for (let z = a + 1.5; z + DASH < b; z += DASH + GAP) Q.add(x0 + o, z + DASH / 2, 0.13, DASH, yX, WHITE);
    }
    for (const z0 of L.roadsZ) {
      const south = z0 - hz - sw - 1.0 > za, north = z0 + hz + sw + 1.0 < zb;
      if (south) Q.add(x0 - hx / 2 - 0.1, z0 - hz - sw - 1.0, hx - 0.6, 0.45, yX + 0.001, WHITE);   // stop line, northbound
      if (north) Q.add(x0 + hx / 2 + 0.1, z0 + hz + sw + 1.0, hx - 0.6, 0.45, yX + 0.001, WHITE);   // stop line, southbound
      for (const [ok, zc] of [[south, z0 - hz - sw / 2], [north, z0 + hz + sw / 2]]) if (ok)
        for (let x = x0 - hx + 0.9; x < x0 + hx - 0.6; x += 1.1) Q.add(x, zc, 0.55, sw - 0.5, yX + 0.002, WHITE);
    }
  }
  // E–W roads (traffic along x)
  for (const z0 of L.roadsZ) {
    const [xa, xb] = L.roadZX;
    const box = L.roadsX.map(x0 => [x0 - hx - sw - 1.6, x0 + hx + sw + 1.6]);
    for (const [a, b] of intervals(xa, xb, box)) {
      for (const o of [-0.18, 0.18]) Q.add((a + b) / 2, z0 + o, b - a, 0.12, yZ, YELLOW);
      for (const o of [-hz + 0.45, hz - 0.45]) Q.add((a + b) / 2, z0 + o, b - a, 0.15, yZ, WHITE);
      for (const o of [-hz / 2, hz / 2]) for (let x = a + 1.5; x + DASH < b; x += DASH + GAP) Q.add(x + DASH / 2, z0 + o, DASH, 0.13, yZ, WHITE);
    }
    for (const x0 of L.roadsX) {
      Q.add(x0 - hx - sw - 1.0, z0 + hz / 2 + 0.1, 0.45, hz - 0.6, yZ + 0.001, WHITE);   // eastbound stop
      Q.add(x0 + hx + sw + 1.0, z0 - hz / 2 - 0.1, 0.45, hz - 0.6, yZ + 0.001, WHITE);   // westbound stop
      for (const xc of [x0 - hx - sw / 2, x0 + hx + sw / 2])
        for (let z = z0 - hz + 0.9; z < z0 + hz - 0.6; z += 1.1) Q.add(xc, z, sw - 0.5, 0.55, yZ + 0.002, WHITE);
    }
  }
  // Marina Drive: dashed white centre, white edge (promenade side), yellow edge (median side), zebras at each avenue
  {
    const m = L.marina, [xa, xb] = m.x, zc = m.centre;
    const cross = L.roadsX.map(x0 => [x0 - 4.5, x0 + 4.5]);
    const crossW = 3.2;
    for (const [a, b] of intervals(xa, xb, cross)) {
      for (let x = a + 1.0; x + DASH < b; x += DASH + 3) Q.add(x + DASH / 2, zc, DASH, 0.14, yM, WHITE);
    }
    for (const [a, b] of intervals(xa, xb, L.roadsX.map(x0 => [x0 - crossW / 2 - 0.2, x0 + crossW / 2 + 0.2]))) {
      Q.add((a + b) / 2, m.zMin + 0.5, b - a, 0.15, yM, WHITE);
      Q.add((a + b) / 2, m.zMax - 0.5, b - a, 0.15, yM, YELLOW);
    }
    for (const x0 of L.roadsX) {
      for (let z = m.zMin + 0.75; z < m.zMax - 0.5; z += 1.1) Q.add(x0, z, crossW, 0.55, yM + 0.002, WHITE);
      Q.add(x0 - crossW / 2 - 2.2, (zc + m.zMax) / 2, 0.45, (m.zMax - zc) - 0.7, yM + 0.001, WHITE);  // eastbound stop
      Q.add(x0 + crossW / 2 + 2.2, (zc + m.zMin) / 2, 0.45, (zc - m.zMin) - 0.7, yM + 0.001, WHITE);  // westbound stop
    }
  }
  const marks = new THREE.Mesh(Q.geometry(THREE), M.markings);
  marks.name = 'roadMarkings'; marks.receiveShadow = true; marks.renderOrder = 1; group.add(marks);

  // ---------- curbs (bevelled granite, extruded)
  const curbs = [];   // [axis, fixed coord, from, to, sideSign(+1: road is on +side)]
  for (const x0 of L.roadsX) {
    const cuts = L.roadsZ.map(z0 => [z0 - hz, z0 + hz]);
    for (const [a, b] of intervals(L.roadXZ[0], L.roadXZ[1], cuts)) { curbs.push(['z', x0 - hx, a, b]); curbs.push(['z', x0 + hx, a, b]); }
  }
  for (const z0 of L.roadsZ) {
    const cuts = L.roadsX.map(x0 => [x0 - hx, x0 + hx]);
    for (const [a, b] of intervals(L.roadZX[0], L.roadZX[1], cuts)) {
      curbs.push(['x', z0 + hz, a, b]);
      curbs.push(['x', z0 - hz, a, b]);
    }
  }
  curbs.push(['x', L.marina.zMin, L.marina.x[0], L.marina.x[1]]);
  curbs.push(['x', L.marina.zMax, L.marina.x[0], L.marina.x[1]]);
  const curbGeos = [];
  for (const [axis, c0, a, b] of curbs) {
    const len = b - a; if (len < 0.3) continue;
    const g = curbGeometry(THREE, len);
    if (axis === 'x') { g.rotateY(Math.PI / 2); g.translate((a + b) / 2, 0.02, c0); }
    else g.translate(c0, 0.02, (a + b) / 2);
    curbGeos.push(g);
  }
  const curbMesh = new THREE.Mesh(mergeGeos(THREE, curbGeos), M.curb);
  curbMesh.name = 'curbs'; curbMesh.castShadow = true; curbMesh.receiveShadow = true; group.add(curbMesh);

  // ---------- promenade: granite border bands + cross bands every 7.2 m
  {
    const P = new THREE.Group(); P.name = 'promenadeBands';
    const w = L.walkway, [xa, xb] = L.marina.x, len = xb - xa;
    const bandGeo = (lx, lz) => { const g = new THREE.PlaneGeometry(lx, lz); g.rotateX(-Math.PI / 2); return g; };
    const geos = [];
    for (const [zc, wd] of [[w.zMin + 0.35, 0.5], [w.zMax - 0.45, 0.6]]) { const g = bandGeo(len, wd); g.translate((xa + xb) / 2, 0.071, zc); geos.push(g); }
    for (let x = xa + 3.6; x < xb; x += 7.2) { const g = bandGeo(0.3, (w.zMax - w.zMin) - 1.1); g.translate(x, 0.07, (w.zMin + w.zMax) / 2 + 0.05); geos.push(g); }
    const bm = new THREE.Mesh(mergeGeos(THREE, geos), M.band); bm.receiveShadow = true;
    M.band.polygonOffset = true; M.band.polygonOffsetFactor = -1; M.band.polygonOffsetUnits = -2;
    P.add(bm); group.add(P);
  }

  // ---------- manholes + drains (instanced)
  let seed = 4242; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const holes = [], drains = [];
  const nearX = (x) => L.roadsX.some(x0 => Math.abs(x - x0) < hx + sw + 2);
  const nearZ = (z) => L.roadsZ.some(z0 => Math.abs(z - z0) < hz + sw + 2);
  for (const x0 of L.roadsX) {
    for (let z = L.roadXZ[0] + 8 + R() * 10; z < L.roadXZ[1] - 3; z += 26 + R() * 22) if (!nearZ(z)) holes.push([x0 + (R() < 0.5 ? -1 : 1) * hx / 2 * (0.5 + R() * 0.2), yX - 0.004, z]);
    for (let z = L.roadXZ[0] + 4; z < L.roadXZ[1]; z += 24) if (!nearZ(z)) for (const s of [-1, 1]) drains.push([x0 + s * (hx - 0.32), yX - 0.004, z + R() * 3, 0]);
  }
  for (const z0 of L.roadsZ) {
    for (let x = L.roadZX[0] + 6 + R() * 10; x < L.roadZX[1] - 3; x += 26 + R() * 22) if (!nearX(x)) holes.push([x, yZ - 0.004, z0 + (R() < 0.5 ? -1 : 1) * hz / 2 * (0.5 + R() * 0.2)]);
    for (let x = L.roadZX[0] + 4; x < L.roadZX[1]; x += 24) if (!nearX(x)) for (const s of [-1, 1]) drains.push([x + R() * 3, yZ - 0.004, z0 + s * (hz - 0.32), Math.PI / 2]);
  }
  for (let x = L.marina.x[0] + 9; x < L.marina.x[1] - 3; x += 33 + R() * 18) if (!L.roadsX.some(x0 => Math.abs(x - x0) < 4)) holes.push([x, yM - 0.004, L.marina.centre + (R() < 0.5 ? -1 : 1) * (1.6 + R() * 1.0)]);
  for (let x = L.marina.x[0] + 5; x < L.marina.x[1]; x += 21) if (!L.roadsX.some(x0 => Math.abs(x - x0) < 3)) for (const z of [L.marina.zMin + 0.32, L.marina.zMax - 0.32]) drains.push([x + R() * 3, yM - 0.004, z, Math.PI / 2]);

  const tmp = new THREE.Object3D();
  const hg = new THREE.CircleGeometry(0.62, 40); hg.rotateX(-Math.PI / 2);
  const holeMesh = new THREE.InstancedMesh(hg, M.manhole, holes.length);
  holes.forEach(([x, y, z], i) => { tmp.position.set(x, y + 0.004, z); tmp.rotation.set(0, R() * 6.28, 0); tmp.updateMatrix(); holeMesh.setMatrixAt(i, tmp.matrix); });
  holeMesh.receiveShadow = true; holeMesh.name = 'manholes'; group.add(holeMesh);
  const dg = new THREE.PlaneGeometry(0.42, 0.95); dg.rotateX(-Math.PI / 2);
  const drainMesh = new THREE.InstancedMesh(dg, M.drain, drains.length);
  drains.forEach(([x, y, z, r], i) => { tmp.position.set(x, y + 0.004, z); tmp.rotation.set(0, r, 0); tmp.updateMatrix(); drainMesh.setMatrixAt(i, tmp.matrix); });
  drainMesh.receiveShadow = true; drainMesh.name = 'drains'; group.add(drainMesh);

  scene.add(group);
  return group;
}

function _threeFrom(M) { if (M && M.__THREE) return M.__THREE; throw new Error('ground.js: pass materials from createGroundMaterials'); }

function mergeGeos(THREE, geos) {
  // minimal merge (position/normal/uv), avoids importing BufferGeometryUtils
  const nonIdx = geos.map(g => (g.index ? g.toNonIndexed() : g));
  let n = 0; for (const g of nonIdx) n += g.attributes.position.count;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), UV = new Float32Array(n * 2);
  let o = 0;
  for (const g of nonIdx) {
    P.set(g.attributes.position.array, o * 3);
    if (g.attributes.normal) N.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) UV.set(g.attributes.uv.array, o * 2);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
  out.computeBoundingSphere();
  geos.forEach(g => g.dispose());
  return out;
}

// ---------------------------------------------------------------- integration with world.js
/**
 * Finds the flat ground meshes created by world.js buildWorld() and swaps their materials.
 * Matching is by the original material colours (world.js: asphalt 0x120e17, walkMat 0x33242f,
 * paver 0x8c7280, base ground 0x1a1220, curb 0xcfb9b8, markings 0x9c8c86/0xbfb2ae/0xd9a64a).
 * Options:
 *   reflector     — world.water (Reflector) to reuse for planar puddle reflections
 *   hideOldMarkings (true) — hide world.js box dashes/zebras/edge lines (buildRoadDetails replaces them)
 *   hideOldCurbs (true)    — hide the Marina Drive box curbs
 *   cutSidewalks (true)    — rebuild long sidewalk strips so they stop at road crossings (crosswalks become visible)
 *   lot (true)             — also re-skin the big base ground plane as dark pavers
 * Returns a report { asphalt, sidewalk, promenade, ground, hidden, cut }.
 */
export function applyToWorld(scene, materials, opts = {}) {
  const M = materials, THREE = _threeFrom(M);
  const o = { hideOldMarkings: true, hideOldCurbs: true, cutSidewalks: true, lot: true, ...opts };
  const L = M.layout;
  const rep = { asphalt: 0, sidewalk: 0, promenade: 0, ground: 0, hidden: 0, cut: 0 };
  const hex = (m) => (m && m.color ? m.color.getHex() : -1);
  const meshes = []; scene.traverse(obj => { if (obj.isMesh) meshes.push(obj); });
  for (const mesh of meshes) {
    const m = mesh.material; if (!m || Array.isArray(m) || m.userData.ground) continue;
    const h = hex(m), geo = mesh.geometry, gp = geo.parameters || {};
    const flat = geo.type === 'PlaneGeometry' && Math.abs(mesh.rotation.x + Math.PI / 2) < 1e-3;
    if (m.isMeshStandardMaterial && flat) {
      if (h === 0x120e17) { mesh.material = M.asphalt; rep.asphalt++; }
      else if (h === 0x33242f) { mesh.material = M.sidewalk; rep.sidewalk++; if (o.cutSidewalks && cutStrip(THREE, mesh, L)) rep.cut++; }
      else if (h === 0x8c7280) { mesh.material = M.promenade; rep.promenade++; }
      else if (h === 0x1a1220 && o.lot) { mesh.material = M.lot; rep.ground++; }
      continue;
    }
    if (o.hideOldCurbs && m.isMeshStandardMaterial && h === 0xcfb9b8 && geo.type === 'BoxGeometry' && Math.abs((gp.height ?? 0) - 0.16) < 1e-3) { mesh.visible = false; rep.hidden++; continue; }
    if (o.hideOldMarkings && m.isMeshBasicMaterial && [0x9c8c86, 0xbfb2ae, 0xd9a64a].includes(h) && geo.type === 'BoxGeometry' && Math.abs((gp.height ?? 0) - 0.02) < 1e-3) { mesh.visible = false; rep.hidden++; }
  }
  if (o.reflector) M.setReflector(o.reflector);
  return rep;
}

// Rebuilds a long sidewalk strip (PlaneGeometry rotated flat) as segments that skip the crossing roads.
function cutStrip(THREE, mesh, L) {
  const gp = mesh.geometry.parameters, p = mesh.position;
  const alongX = gp.width > gp.height;
  const hx = L.roadXWidth / 2, hz = L.roadZWidth / 2;
  let segs;
  if (alongX) segs = intervals(p.x - gp.width / 2, p.x + gp.width / 2, L.roadsX.map(x0 => [x0 - hx, x0 + hx]));
  else {
    // only cut where an E–W road actually crosses (the strip must overlap the road band)
    const z0 = p.z - gp.height / 2, z1 = p.z + gp.height / 2;
    segs = intervals(z0, z1, L.roadsZ.filter(z => z + hz > z0 && z - hz < z1).map(z => [z - hz, z + hz]));
  }
  if (segs.length <= 1 && segs[0] && Math.abs((segs[0][1] - segs[0][0]) - (alongX ? gp.width : gp.height)) < 0.01) return false;
  const geos = segs.map(([a, b]) => {
    const g = alongX ? new THREE.PlaneGeometry(b - a, gp.height) : new THREE.PlaneGeometry(gp.width, b - a);
    // local plane coords: x → world x, y → world -z (mesh is rotated -90° about X)
    if (alongX) g.translate((a + b) / 2 - p.x, 0, 0); else g.translate(0, -((a + b) / 2 - p.z), 0);
    return g;
  });
  const old = mesh.geometry;
  mesh.geometry = mergeGeos(THREE, geos);
  mesh.geometry.parameters = { width: gp.width, height: gp.height, cut: true };
  old.dispose();
  return true;
}
