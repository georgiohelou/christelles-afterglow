// Afterglow render pipeline: "2026 open-world sunset" look for three r170.
//
//   createPostFX({ THREE, renderer, scene, camera, sizes, options })
//     -> { composer, render(dt), setSize(w,h), setCinematic(on), setDOF(focus, aperture),
//          setQuality('high'|'medium'), params, stats, dispose() }
//
// Chain (all HDR half-float, only the scene render is multisampled):
//   ScenePass   half-res G-buffer (depth+normals, sprites/transparents/Reflector hidden)
//               -> GTAO (half-res, Poisson-denoised) -> MSAA scene render
//               -> resolve + violet-tinted AO composite (bright emitters protected, fades with distance)
//   StreakPass  quarter-res anamorphic streak from very bright lights (high only)
//   UnrealBloom soft-knee threshold so only lights / sun / neon bloom, warm-tinted wide mips
//   DOFPass     depth-aware golden-angle gather DOF (only while setCinematic(true))
//   FinalPass   edge chromatic aberration -> tone mapping (renderer.toneMapping) -> sRGB
//               -> procedural 3D LUT grade -> vignette -> film grain + dither  (to screen)
// Plus: a material-level height/distance fog (ShaderChunk patch) that turns pink-violet / rose
// toward the sun near the horizon; uses scene.fog (FogExp2) colour + density as its uniforms.
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

// ---------------------------------------------------------------------------------------------
// Quality presets
// ---------------------------------------------------------------------------------------------
export const QUALITY = {
  high:   { maxPixelRatio: 1.75, msaa: 4, ao: true,  aoScale: 0.5, aoSamples: 12, streak: true,  dofTaps: 32, bloomScale: 1.0, aa: 'smaa' },
  medium: { maxPixelRatio: 1.25, msaa: 2, ao: false, aoScale: 0.5, aoSamples: 8,  streak: false, dofTaps: 20, bloomScale: 0.75, aa: 'fxaa' },
};

// Recommended lights / shadows (documented in POSTFX_INTEGRATION.md). Not applied automatically.
export const LIGHTING_PRESET = {
  // warm low sun, a little stronger than before so AO + grade have something to shape
  sun: { color: 0xff9a7c, intensity: 2.3 },
  // violet sky / plum ground bounce; most ambient now comes from the HDR PMREM (env 0.25-0.3)
  hemi: { sky: 0xc59be8, ground: 0x1c0b20, intensity: 0.38 },
  rim: { color: 0x86b4ff, intensity: 0.45 },
  shadow: {
    type: 'PCFShadowMap',           // PCF honours shadow.radius (PCFSoft ignores it) -> soft sunset penumbra
    high:   { mapSize: 2048, extent: 38, radius: 2.5, bias: -0.00025, normalBias: 0.025 },
    medium: { mapSize: 1024, extent: 34, radius: 1.5, bias: -0.0004,  normalBias: 0.035 },
  },
};

export function applyLightingPreset({ THREE, renderer, sun, hemi, rim, quality = 'high', setShadowType = true }) {
  const P = LIGHTING_PRESET;
  if (renderer && setShadowType) { renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.needsUpdate = true; }
  if (sun) {
    sun.color.set(P.sun.color); sun.intensity = P.sun.intensity;
    const s = P.shadow[quality] || P.shadow.high;
    if (sun.shadow.mapSize.x !== s.mapSize) { sun.shadow.mapSize.set(s.mapSize, s.mapSize); sun.shadow.map?.dispose(); sun.shadow.map = null; }
    Object.assign(sun.shadow.camera, { left: -s.extent, right: s.extent, top: s.extent, bottom: -s.extent });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.radius = s.radius; sun.shadow.bias = s.bias; sun.shadow.normalBias = s.normalBias;
  }
  if (hemi) { hemi.color.set(P.hemi.sky); hemi.groundColor.set(P.hemi.ground); hemi.intensity = P.hemi.intensity; }
  if (rim) { rim.color.set(P.rim.color); rim.intensity = P.rim.intensity; }
}

// ---------------------------------------------------------------------------------------------
// Height / distance fog (global ShaderChunk patch; must run before materials first compile)
// ---------------------------------------------------------------------------------------------
let fogPatched = false;
const f3 = v => v.map(x => (+x).toFixed(4)).join(', ');
export function installSunsetFog(THREE, opts = {}) {
  if (fogPatched) return false;
  fogPatched = true;
  const sd = opts.sunDir || { x: -0.55, z: -0.83 };
  const len = Math.hypot(sd.x, sd.z) || 1;
  const sun = [sd.x / len, 0, sd.z / len];
  const rose = opts.roseColor || [0.62, 0.22, 0.30];     // linear HDR, toward the sun at the horizon
  const haze = opts.horizonColor || [0.30, 0.12, 0.26];  // pink-violet horizon away from the sun
  const falloff = opts.heightFalloff ?? 0.018;           // 1/m: fog thins with altitude (~55 m half-height)
  const baseY = opts.baseHeight ?? 0.0;
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth;\n varying vec3 vFogWorld;\n#endif\n';
  C.fog_vertex = '#ifdef USE_FOG\n vFogDepth = - mvPosition.z;\n vFogWorld = transpose( mat3( viewMatrix ) ) * ( mvPosition.xyz - viewMatrix[ 3 ].xyz );\n#endif\n';
  C.fog_pars_fragment = `#ifdef USE_FOG
 uniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogWorld;
 #ifdef FOG_EXP2
  uniform float fogDensity;
 #else
  uniform float fogNear; uniform float fogFar;
 #endif
#endif
`;
  C.fog_fragment = `#ifdef USE_FOG
 {
  #ifdef FOG_EXP2
   vec3 fRay = vFogWorld - cameraPosition;
   float fDist = length( fRay );
   vec3 fDir = fRay / max( fDist, 1e-3 );
   // analytic integral of density * exp(-k (y - base)) along the view ray
   float fk = ${falloff.toFixed(5)};
   float fy = fRay.y * fk;
   float fH = exp( - fk * max( cameraPosition.y - ${baseY.toFixed(2)}, 0.0 ) ) * ( abs( fy ) > 1e-3 ? ( 1.0 - exp( - fy ) ) / fy : 1.0 );
   float fd = fogDensity * fDist;
   float fogFactor = clamp( 1.0 - exp( - fd * fd * fH ), 0.0, 0.97 );
   float fSun = pow( max( dot( normalize( vec3( fDir.x, 0.0, fDir.z ) ), vec3( ${f3(sun)} ) ), 0.0 ), 4.0 );
   float fHor = 1.0 - smoothstep( 0.0, 0.35, abs( fDir.y ) );
   vec3 fCol = mix( fogColor, vec3( ${f3(haze)} ), 0.45 * fHor );
   fCol = mix( fCol, vec3( ${f3(rose)} ), fSun * fHor * 0.8 );
  #else
   float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
   vec3 fCol = fogColor;
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fCol, fogFactor );
 }
#endif
`;
  return true;
}

// ---------------------------------------------------------------------------------------------
// Procedural 3D LUT (display-referred, applied after tone mapping)
// ---------------------------------------------------------------------------------------------
export function buildGradeLUT(THREE, size = 32, o = {}) {
  const lift = o.lift || [0.034, 0.004, 0.058];      // shadows -> violet
  const warm = o.warm || [1.055, 0.965, 0.935];       // highlights -> warm rose
  const contrast = o.contrast ?? 0.36, sat = o.saturation ?? 1.2, skinKeep = o.skinProtect ?? 0.75, black = o.blackPoint ?? 0.018;
  const data = new Uint8Array(size * size * size * 4);
  const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const hsv = (r, g, b) => {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d > 1e-5) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
    return [h, mx > 0 ? d / mx : 0, mx];
  };
  let i = 0;
  for (let bz = 0; bz < size; bz++) for (let gy = 0; gy < size; gy++) for (let rx = 0; rx < size; rx++) {
    const r0 = rx / (size - 1), g0 = gy / (size - 1), b0 = bz / (size - 1);
    let r = r0, g = g0, b = b0;
    const l0 = luma(r, g, b);
    // 0. slightly deeper black point (keeps night contrast after the violet lift)
    r = (r - black) / (1 - black); g = (g - black) / (1 - black); b = (b - black) / (1 - black);
    // 1. lift shadows toward violet (strongest in the darks, gone by mid-grey)
    const sh = Math.pow(1 - sm(0.0, 0.55, l0), 1.6);
    r += lift[0] * sh; g += lift[1] * sh; b += lift[2] * sh;
    // 2. warm rose highlights
    const hi = sm(0.45, 1.0, l0) * 0.65;
    r = r * (1 + (warm[0] - 1) * hi); g = g * (1 + (warm[1] - 1) * hi); b = b * (1 + (warm[2] - 1) * hi);
    // 3. gentle filmic S-curve (per channel, pivot ~0.45)
    const s = x => { x = Math.min(1, Math.max(0, x)); const c = x * x * (3 - 2 * x); return x + (c - x) * contrast; };
    r = s(r); g = s(g); b = s(b);
    // 4. saturation: slightly richer magentas / ambers, calmer greens
    const l1 = luma(r, g, b);
    const [h0, s0] = hsv(r0, g0, b0);
    const greenish = Math.max(0, 1 - Math.abs(h0 - 120) / 50) * s0;
    const satK = sat - 0.25 * greenish;
    r = l1 + (r - l1) * satK; g = l1 + (g - l1) * satK; b = l1 + (b - l1) * satK;
    // 5. protect skin tones: hue 8-48 deg, moderate saturation, mid luminance -> keep original hue/sat
    const hueW = sm(2, 12, h0) * (1 - sm(40, 52, h0));
    const satW = sm(0.12, 0.25, s0) * (1 - sm(0.6, 0.8, s0));
    const lumW = sm(0.08, 0.2, l0) * (1 - sm(0.85, 0.97, l0));
    const skin = hueW * satW * lumW * skinKeep;
    if (skin > 0) {
      const l2 = luma(r, g, b), k = l0 > 1e-4 ? l2 / l0 : 1;
      r += (r0 * k - r) * skin; g += (g0 * k - g) * skin; b += (b0 * k - b) * skin;
    }
    data[i++] = Math.round(Math.min(1, Math.max(0, r)) * 255);
    data[i++] = Math.round(Math.min(1, Math.max(0, g)) * 255);
    data[i++] = Math.round(Math.min(1, Math.max(0, b)) * 255);
    data[i++] = 255;
  }
  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RGBAFormat; tex.type = THREE.UnsignedByteType;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.ClampToEdgeWrapping;
  tex.unpackAlignment = 1; tex.generateMipmaps = false; tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------------------------
const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const DEPTH_FN = `
  uniform float cameraNear; uniform float cameraFar;
  float viewDepth(float d){ return (cameraNear * cameraFar) / ((cameraFar - cameraNear) * d - cameraFar); } // negative view z
`;

export function createPostFX({ THREE, renderer, scene, camera, sizes = {}, options = {} }) {
  const params = {
    quality: options.quality || 'medium',
    aa: options.aa || null,   // null -> per-quality default ('smaa' high, 'fxaa' medium); or 'smaa' | 'fxaa' | 'none'
    autoQuality: options.autoQuality ?? true,
    downgradeFps: 45,
    // AO
    aoIntensity: 1.0, aoPower: 1.8, aoRadius: 3.0, aoThickness: 2.5, aoDistanceExponent: 1.2, aoFadeStart: 45, aoFadeEnd: 140,
    // bloom
    bloomStrength: options.bloomStrength ?? 0.34, bloomRadius: 0.62, bloomThreshold: options.bloomThreshold ?? 1.1, bloomKnee: 0.35,
    // streak
    streakStrength: 0.22, streakThreshold: 2.4,
    // lens / grade
    exposure: null,          // null -> renderer.toneMappingExposure
    lutIntensity: 1.0, vignette: 0.38, chromatic: 0.0016, grain: 0.035,
    // DOF
    dofFocus: 6, dofAperture: 1.0, dofMaxBlur: 10,
  };
  const stats = { fps: 0, quality: params.quality, downgraded: false, aoMs: 0 };

  if (options.fog !== false) installSunsetFog(THREE, options.fogOptions || {});

  const w0 = sizes.width ?? innerWidth, h0 = sizes.height ?? innerHeight;
  let W = w0, H = h0;
  const deviceDPR = sizes.pixelRatio ?? (globalThis.devicePixelRatio || 1);
  let Q = QUALITY[params.quality];
  const pr = () => Math.min(deviceDPR, Q.maxPixelRatio);
  renderer.setPixelRatio(pr());

  const rtOpts = { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false };
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(W * pr(), H * pr(), rtOpts));
  composer.setPixelRatio(pr());

  // ------------------------------------------------------------- scene + G-buffer + AO
  const hidden = [];
  function hideNonOpaque() {
    scene.traverseVisible(o => {
      const m = o.material, m0 = Array.isArray(m) ? m[0] : m;
      if (o.isSprite || o.isPoints || o.isLine || o.isReflector ||
          (m0 && (m0.transparent || m0.depthWrite === false || (m0.side === THREE.BackSide && !o.isSkinnedMesh)))) hidden.push(o);
    });
    for (const o of hidden) o.visible = false;
  }
  function restoreHidden() { for (const o of hidden) o.visible = true; hidden.length = 0; }

  class ScenePass extends Pass {
    constructor() {
      super();
      this.needsSwap = true;
      this.msaaRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: Q.msaa });
      this.gbufDepth = new THREE.DepthTexture(1, 1); this.gbufDepth.type = THREE.UnsignedIntType;
      this.gbufRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: this.gbufDepth });
      this.normalMat = new THREE.MeshNormalMaterial(); this.normalMat.blending = THREE.NoBlending;
      this.gtao = new GTAOPass(scene, camera, 2, 2);
      this.gtao.output = GTAOPass.OUTPUT.Off;
      this.gtao.normalRenderTarget.dispose();
      this.gtao.setGBuffer(this.gbufDepth, this.gbufRT.texture);
      this.gtao.normalRenderTarget = this.gbufRT;   // keep GTAO.setSize/dispose consistent
      this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
      this.white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); this.white.needsUpdate = true;
      this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
        uniforms: { tColor: { value: null }, tAO: { value: this.white }, tDepth: { value: null }, uAO: { value: 0 }, uAOPow: { value: 1.8 }, uFade: { value: new THREE.Vector2(45, 140) }, cameraNear: { value: 0.1 }, cameraFar: { value: 2000 } },
        vertexShader: VERT,
        fragmentShader: `uniform sampler2D tColor; uniform sampler2D tAO; uniform sampler2D tDepth; uniform float uAO; uniform float uAOPow; uniform vec2 uFade; varying vec2 vUv;
          ${DEPTH_FN}
          void main(){
            vec4 c = texture2D(tColor, vUv);
            if (uAO > 0.0) {
              float d = texture2D(tDepth, vUv).x;
              float z = d < 1.0 ? -viewDepth(d) : 1e6;
              float ao = pow(clamp(texture2D(tAO, vUv).r, 0.0, 1.0), uAOPow);
              float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
              float k = uAO * (1.0 - smoothstep(uFade.x, uFade.y, z)) * (1.0 - smoothstep(1.2, 4.0, lum));
              float occ = (1.0 - ao) * k;
              // violet-tinted occlusion: blue survives a little, so contact shadows read plum, not grey
              c.rgb *= clamp(1.0 - occ * vec3(1.0, 1.05, 0.82), 0.0, 1.0);
            }
            gl_FragColor = c;
          }`,
        depthTest: false, depthWrite: false,
      }));
    }
    setSize(w, h) {
      this.msaaRT.setSize(w, h);
      const aw = Math.max(1, Math.round(w * Q.aoScale)), ah = Math.max(1, Math.round(h * Q.aoScale));
      this.gbufRT.setSize(aw, ah);
      this.gtao.setSize(aw, ah);
    }
    renderGBuffer(renderer) {
      const sm = renderer.shadowMap, au = sm.autoUpdate;
      sm.autoUpdate = false;                       // the G-buffer never needs a shadow-map refresh
      const bg = scene.background, ov = scene.overrideMaterial;
      scene.background = null;
      hideNonOpaque();
      const cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha();
      renderer.setRenderTarget(this.gbufRT);
      renderer.setClearColor(0x7777ff, 1); renderer.clear(true, true, false);
      scene.overrideMaterial = this.normalMat;
      renderer.render(scene, camera);
      scene.overrideMaterial = ov;
      restoreHidden();
      scene.background = bg;
      renderer.setClearColor(cc, ca);
      sm.autoUpdate = au;
    }
    render(renderer, writeBuffer) {
      const needG = Q.ao || dofPass.enabled;
      if (needG) this.renderGBuffer(renderer);
      if (Q.ao) {
        const g = this.gtao;
        g.updateGtaoMaterial({ radius: params.aoRadius, thickness: params.aoThickness, distanceExponent: params.aoDistanceExponent, samples: Q.aoSamples, distanceFallOff: 1.0, scale: 1.0 });
        g.render(renderer, null, null);
      }
      // main scene: render shadows once per frame (the Reflector's nested render reuses them)
      const sm = renderer.shadowMap, au = sm.autoUpdate;
      if (au) { sm.autoUpdate = false; sm.needsUpdate = true; }
      renderer.setRenderTarget(this.msaaRT);
      renderer.render(scene, camera);
      sm.autoUpdate = au;
      const u = this.quad.material.uniforms;
      u.tColor.value = this.msaaRT.texture;
      u.tAO.value = Q.ao ? this.gtao.gtaoMap : this.white;
      u.tDepth.value = this.gbufDepth;
      u.uAO.value = Q.ao ? params.aoIntensity : 0; u.uAOPow.value = params.aoPower;
      u.uFade.value.set(params.aoFadeStart, params.aoFadeEnd);
      u.cameraNear.value = camera.near; u.cameraFar.value = camera.far;
      renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
      this.quad.render(renderer);
    }
    setMSAA(n) { if (this.msaaRT.samples !== n) { this.msaaRT.dispose(); this.msaaRT.samples = n; } }
    dispose() { this.msaaRT.dispose(); this.gbufRT.dispose(); this.gtao.dispose(); this.quad.dispose(); }
  }

  // ------------------------------------------------------------- anamorphic streak
  class StreakPass extends Pass {
    constructor() {
      super();
      this.needsSwap = false;
      const o = { type: THREE.HalfFloatType, depthBuffer: false };
      this.a = new THREE.WebGLRenderTarget(1, 1, o); this.b = new THREE.WebGLRenderTarget(1, 1, o);
      this.extract = new FullScreenQuad(new THREE.ShaderMaterial({
        uniforms: { tDiffuse: { value: null }, uTh: { value: 2.4 }, uTexel: { value: new THREE.Vector2() } }, vertexShader: VERT,
        fragmentShader: `uniform sampler2D tDiffuse; uniform float uTh; uniform vec2 uTexel; varying vec2 vUv;
          void main(){
            vec3 c = vec3(0.0);
            c += texture2D(tDiffuse, vUv + uTexel * vec2(-1.0, 0.0)).rgb; c += texture2D(tDiffuse, vUv + uTexel * vec2(1.0, 0.0)).rgb;
            c += texture2D(tDiffuse, vUv + uTexel * vec2(0.0, -1.0)).rgb; c += texture2D(tDiffuse, vUv + uTexel * vec2(0.0, 1.0)).rgb;
            c *= 0.25;
            float l = max(max(c.r, c.g), c.b);
            float k = smoothstep(uTh, uTh * 2.0, l);
            gl_FragColor = vec4(min(c * k, vec3(24.0)), 1.0);
          }`, depthTest: false, depthWrite: false,
      }));
      this.blur = new FullScreenQuad(new THREE.ShaderMaterial({
        uniforms: { tDiffuse: { value: null }, uStep: { value: 1 }, uTexel: { value: new THREE.Vector2() } }, vertexShader: VERT,
        fragmentShader: `uniform sampler2D tDiffuse; uniform float uStep; uniform vec2 uTexel; varying vec2 vUv;
          void main(){
            vec3 c = texture2D(tDiffuse, vUv).rgb * 0.24;
            for (int i = 1; i <= 4; i++) {
              float w = exp(-float(i * i) * 0.18) * 0.19;
              vec2 o = vec2(float(i) * uStep * uTexel.x, 0.0);
              c += (texture2D(tDiffuse, vUv + o).rgb + texture2D(tDiffuse, vUv - o).rgb) * w;
            }
            gl_FragColor = vec4(c, 1.0);
          }`, depthTest: false, depthWrite: false,
      }));
    }
    get texture() { return this.a.texture; }
    setSize(w, h) { const sw = Math.max(1, w >> 2), sh = Math.max(1, h >> 3); this.a.setSize(sw, sh); this.b.setSize(sw, sh); }
    render(renderer, writeBuffer, readBuffer) {
      const ex = this.extract.material.uniforms, bl = this.blur.material.uniforms;
      ex.tDiffuse.value = readBuffer.texture; ex.uTh.value = params.streakThreshold;
      ex.uTexel.value.set(1 / readBuffer.width, 1 / readBuffer.height);
      renderer.setRenderTarget(this.a); this.extract.render(renderer);
      bl.uTexel.value.set(1 / this.a.width, 1 / this.a.height);
      let src = this.a, dst = this.b;
      for (const step of [1, 4, 16, 48]) {
        bl.tDiffuse.value = src.texture; bl.uStep.value = step;
        renderer.setRenderTarget(dst); this.blur.render(renderer);
        [src, dst] = [dst, src];
      }
      this.out = src.texture;
    }
    dispose() { this.a.dispose(); this.b.dispose(); this.extract.dispose(); this.blur.dispose(); }
  }

  // ------------------------------------------------------------- depth of field (cinematic only)
  class DOFPass extends Pass {
    constructor() {
      super();
      this.enabled = false;
      this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
        defines: { TAPS: 32 },
        uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uFocus: { value: 6 }, uAperture: { value: 1 }, uMaxBlur: { value: 10 }, uTexel: { value: new THREE.Vector2() }, cameraNear: { value: 0.1 }, cameraFar: { value: 2000 } },
        vertexShader: VERT,
        fragmentShader: `uniform sampler2D tDiffuse; uniform sampler2D tDepth; uniform float uFocus; uniform float uAperture; uniform float uMaxBlur; uniform vec2 uTexel; varying vec2 vUv;
          ${DEPTH_FN}
          float coc(vec2 uv){
            float d = texture2D(tDepth, uv).x;
            float z = d < 1.0 ? -viewDepth(d) : 1e4;
            // thin-lens style: blur grows with |1/focus - 1/z|, stronger in front of focus
            float c = (1.0 / uFocus - 1.0 / z) * uFocus;
            c = c < 0.0 ? c * 1.6 : c;
            return clamp(abs(c) * uAperture * uMaxBlur, 0.0, uMaxBlur);
          }
          void main(){
            float c0 = coc(vUv);
            vec3 base = texture2D(tDiffuse, vUv).rgb;
            if (c0 < 0.35) { gl_FragColor = vec4(base, 1.0); return; }
            vec3 acc = base; float wsum = 1.0;
            const float GA = 2.39996323;
            for (int i = 1; i < TAPS; i++) {
              float r = sqrt(float(i) / float(TAPS)) * c0;
              vec2 uv = vUv + vec2(cos(float(i) * GA), sin(float(i) * GA)) * r * uTexel;
              float cs = coc(uv);
              float w = smoothstep(r - 1.0, r + 0.5, cs) + 0.05;   // sharp samples don't bleed into blur
              vec3 s = texture2D(tDiffuse, uv).rgb;
              w *= 1.0 + 0.6 * smoothstep(1.5, 6.0, dot(s, vec3(0.3, 0.55, 0.15)));  // bokeh highlights
              acc += s * w; wsum += w;
            }
            gl_FragColor = vec4(acc / wsum, 1.0);
          }`,
        depthTest: false, depthWrite: false,
      }));
    }
    render(renderer, writeBuffer, readBuffer) {
      const u = this.quad.material.uniforms;
      if (this.quad.material.defines.TAPS !== Q.dofTaps) { this.quad.material.defines.TAPS = Q.dofTaps; this.quad.material.needsUpdate = true; }
      u.tDiffuse.value = readBuffer.texture; u.tDepth.value = scenePass.gbufDepth;
      u.uFocus.value = params.dofFocus; u.uAperture.value = params.dofAperture; u.uMaxBlur.value = params.dofMaxBlur * pr();
      u.uTexel.value.set(1 / readBuffer.width, 1 / readBuffer.height);
      u.cameraNear.value = camera.near; u.cameraFar.value = camera.far;
      renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
      this.quad.render(renderer);
    }
    dispose() { this.quad.dispose(); }
  }

  // ------------------------------------------------------------- final: CA, tonemap, LUT, lens
  const lut = buildGradeLUT(THREE, 32, options.lut || {});
  const TM = { [THREE.ACESFilmicToneMapping]: 'ACESFilmicToneMapping', [THREE.AgXToneMapping]: 'AgXToneMapping', [THREE.NeutralToneMapping]: 'NeutralToneMapping', [THREE.ReinhardToneMapping]: 'ReinhardToneMapping', [THREE.CineonToneMapping]: 'CineonToneMapping', [THREE.LinearToneMapping]: 'LinearToneMapping' };
  class FinalPass extends Pass {
    constructor() {
      super();
      this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
        toneMapped: false,
        defines: { TM_FN: TM[renderer.toneMapping] || 'ACESFilmicToneMapping', USE_STREAK: 1 },
        uniforms: {
          tDiffuse: { value: null }, tStreak: { value: null }, lut: { value: lut }, lutSize: { value: 32 }, uLut: { value: 1 },
          toneMappingExposure: { value: 1 }, uTime: { value: 0 }, uAspect: { value: 1 }, uVignette: { value: 0.32 }, uCA: { value: 0.0025 },
          uGrain: { value: 0.035 }, uStreak: { value: 0.2 },
        },
        vertexShader: VERT,
        fragmentShader: `precision highp sampler3D;
          uniform sampler2D tDiffuse; uniform sampler2D tStreak; uniform sampler3D lut; uniform float lutSize; uniform float uLut;
          uniform float uTime; uniform float uAspect; uniform float uVignette; uniform float uCA; uniform float uGrain; uniform float uStreak;
          varying vec2 vUv;
          #include <tonemapping_pars_fragment>
          float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
          void main(){
            vec2 d = vUv - 0.5;
            vec2 da = d * vec2(uAspect, 1.0);
            float r2 = dot(da, da);
            // chromatic aberration: zero in the centre, ~1-2 px at the corners
            vec2 off = d * uCA * smoothstep(0.08, 0.6, r2);
            vec3 c = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
            #if USE_STREAK
              c += texture2D(tStreak, vUv).rgb * vec3(0.75, 0.62, 1.15) * uStreak;
            #endif
            c = TM_FN(c);
            c = sRGBTransferOETF(vec4(clamp(c, 0.0, 1.0), 1.0)).rgb;
            vec3 uvw = (0.5 / lutSize) + c * ((lutSize - 1.0) / lutSize);
            c = mix(c, texture(lut, uvw).rgb, uLut);
            // vignette (soft, slightly plum)
            float v = smoothstep(0.85, 0.15, sqrt(r2) * 0.92);
            c *= mix(vec3(1.0 - uVignette, 1.0 - uVignette * 1.08, 1.0 - uVignette * 0.9), vec3(1.0), v);
            // film grain, strongest in the mid-tones, plus 8-bit dither
            float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
            float g = hash(gl_FragCoord.xy + fract(uTime * 7.31) * 517.0) + hash(gl_FragCoord.xy * 1.37 + fract(uTime * 3.17) * 211.0) - 1.0;
            c += g * uGrain * (0.35 + 0.65 * (1.0 - abs(l * 2.0 - 1.0)));
            c += (hash(gl_FragCoord.xy + 0.5) - 0.5) / 255.0;
            gl_FragColor = vec4(c, 1.0);
          }`,
        depthTest: false, depthWrite: false,
      }));
    }
    render(renderer, writeBuffer, readBuffer) {
      const m = this.quad.material, u = m.uniforms;
      const fn = TM[renderer.toneMapping] || 'ACESFilmicToneMapping';
      const st = Q.streak ? 1 : 0;
      if (m.defines.TM_FN !== fn || m.defines.USE_STREAK !== st) { m.defines.TM_FN = fn; m.defines.USE_STREAK = st; m.needsUpdate = true; }
      u.tDiffuse.value = readBuffer.texture;
      u.tStreak.value = streakPass.out || null;
      u.toneMappingExposure.value = params.exposure ?? renderer.toneMappingExposure;
      u.uLut.value = params.lutIntensity; u.uVignette.value = params.vignette; u.uCA.value = params.chromatic;
      u.uGrain.value = params.grain; u.uStreak.value = params.streakStrength; u.uAspect.value = W / H;
      renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
      this.quad.render(renderer);
    }
    dispose() { this.quad.dispose(); }
  }

  const scenePass = new ScenePass();
  const streakPass = new StreakPass();
  const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), params.bloomStrength, params.bloomRadius, params.bloomThreshold);
  bloom.highPassUniforms.smoothWidth.value = params.bloomKnee;
  // slightly warm/rose the widest mips so big glows read as sunset haze rather than white fog
  bloom.bloomTintColors = [new THREE.Vector3(1, 1, 1), new THREE.Vector3(1, 0.97, 0.97), new THREE.Vector3(1, 0.92, 0.95), new THREE.Vector3(1, 0.86, 0.92), new THREE.Vector3(1, 0.8, 0.9)];
  bloom.compositeMaterial.uniforms.bloomTintColors.value = bloom.bloomTintColors;
  const dofPass = new DOFPass();
  const finalPass = new FinalPass();
  composer.addPass(scenePass);
  composer.addPass(streakPass);
  composer.addPass(bloom);
  composer.addPass(dofPass);
  composer.addPass(finalPass);
  // post-tonemap anti-aliasing on the display-referred image (MSAA alone misses shader/specular aliasing)
  const smaaPass = new SMAAPass(W * pr(), H * pr());
  const fxaaPass = new ShaderPass(FXAAShader);
  composer.addPass(smaaPass);
  composer.addPass(fxaaPass);
  function applyAA() {
    const mode = params.aa || Q.aa;
    smaaPass.enabled = mode === 'smaa'; fxaaPass.enabled = mode === 'fxaa';
    fxaaPass.material.uniforms.resolution.value.set(1 / (W * pr()), 1 / (H * pr()));
  }

  function applyQuality(name) {
    Q = QUALITY[name] || QUALITY.high;
    params.quality = name; stats.quality = name;
    streakPass.enabled = Q.streak;
    if (!Q.streak) streakPass.out = null;
    scenePass.setMSAA(Q.msaa);
    renderer.setPixelRatio(pr());
    composer.setPixelRatio(pr());
    setSize(W, H);
    applyAA();
  }
  function setSize(w, h) {
    W = w; H = h;
    renderer.setSize(w, h);
    composer.setSize(w, h);
    // UnrealBloomPass halves internally; medium renders bloom mips smaller still
    const p = pr(), bs = Q.bloomScale;
    bloom.setSize(Math.round(w * p * bs), Math.round(h * p * bs));
    if (typeof applyAA === 'function') applyAA();
  }

  // fps watchdog: rAF-rate measured over 2 s windows; two slow windows on high -> medium
  let fpsT0 = performance.now(), fpsN = 0, slow = 0, warm = 0, time = 0;
  function watchdog() {
    fpsN++;
    const now = performance.now(), span = now - fpsT0;
    if (span >= 2000) {
      stats.fps = fpsN * 1000 / span;
      fpsT0 = now; fpsN = 0;
      if (++warm > 1 && params.autoQuality && params.quality === 'high' && !document.hidden) {
        slow = stats.fps < params.downgradeFps ? slow + 1 : 0;
        if (slow >= 2) { stats.downgraded = true; slow = 0; applyQuality('medium'); console.info('[postfx] fps', stats.fps.toFixed(1), '-> quality medium'); }
      }
    }
  }

  function render(dt = 1 / 60) {
    time += dt;
    finalPass.quad.material.uniforms.uTime.value = time % 1000;
    bloom.strength = params.bloomStrength; bloom.radius = params.bloomRadius; bloom.threshold = params.bloomThreshold;
    bloom.highPassUniforms.smoothWidth.value = params.bloomKnee;
    if (smaaPass.enabled !== ((params.aa || Q.aa) === 'smaa') || fxaaPass.enabled !== ((params.aa || Q.aa) === 'fxaa')) applyAA();
    composer.render(dt);
    watchdog();
  }

  applyQuality(params.quality);

  return {
    composer, params, stats, passes: { scenePass, streakPass, bloom, dofPass, finalPass, smaaPass, fxaaPass, gtao: scenePass.gtao }, lut,
    render, setSize,
    setQuality(name) { params.autoQuality = false; applyQuality(name); },
    setCinematic(on) { dofPass.enabled = !!on; },
    setDOF(focusDist, aperture) { if (focusDist != null) params.dofFocus = Math.max(0.2, focusDist); if (aperture != null) params.dofAperture = aperture; },
    dispose() { smaaPass.dispose(); fxaaPass.dispose(); scenePass.dispose(); streakPass.dispose(); dofPass.dispose(); finalPass.dispose(); bloom.dispose(); lut.dispose(); composer.dispose(); },
  };
}
