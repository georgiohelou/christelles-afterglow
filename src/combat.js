// Afterglow — third-person combat (tasteful edition).
// A polished gold handgun for Christelle, over-the-shoulder aiming, hitscan shots with tracers & sparks,
// and "rival" NPCs (Microsoft Rocketbox Avatar Library, MIT, (c) 2020 Microsoft) who get KNOCKED OUT —
// stagger, fall, little gold stars, fade away. No blood, and Christelle can never die: a hit is only a
// momentary graze — flinch, red edge pulse, small camera shake — that fades within a couple of seconds.
//
// Usage: see src/COMBAT_INTEGRATION.md.
//   const combat = createCombat({ scene, camera, THREE, getPlayer, getRig, isOnFoot, blocked, solids, audio, toast, message });
//   per frame (play mode):  combat.update(dt, { aim, fire, mouseDX, mouseDY }); combat.postAnimate();
//   camera (after your own camera code):  combat.applyAimCamera(dt, player.heading, mousePitch);
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const NPC_BASE = new URL('../assets/npc/', import.meta.url).href;
const NPC_TYPES = [
  { file: 'Business_Male_01.glb', code: 'm005', opacity: true },  // black suit, red tie
  { file: 'Business_Male_04.glb', code: 'm015', opacity: false }, // waistcoat, shaved head
  { file: 'Business_Male_05.glb', code: 'm016', opacity: false }, // dark suit, violet shirt
];
const MAX_NPCS = 6;
const PI = Math.PI;

export function createCombat(ctx) {
  const { scene, camera, THREE } = ctx;
  const V = () => new THREE.Vector3();
  const tmp = { a: V(), b: V(), c: V(), d: V(), q: new THREE.Quaternion(), q2: new THREE.Quaternion(), m: new THREE.Matrix4() };
  const UP = new THREE.Vector3(0, 1, 0);
  const clamp01 = v => Math.max(0, Math.min(1, v));
  const ease = t => t * t * (3 - 2 * t);
  const lerpAngle = (a, b, t) => { let d = ((b - a + PI) % (2 * PI) + 2 * PI) % (2 * PI) - PI; return a + d * t; };
  const blocked = ctx.blocked || (() => false);
  const solids = () => (typeof ctx.solids === 'function' ? ctx.solids() : ctx.solids) || [];

  const state = {
    enabled: true, ready: false, aiming: false, aimWeight: 0,
    damage: 0,      // 0..1 'recent hits' heat: drives the red edge vignette; decays quickly, never ends anything
    grazes: 0, shake: 0,
    aimCam: { weight: 0, offsetRight: 1.0, offsetUp: 0.34, distance: 3.1, fov: 44, lookAhead: 24, tilt: 0.035 },
    tune: { curlAxis: [0, 0, 1], curl: -1.15, thumb: -0.35 },
    // aim assist: soft lock onto the rival nearest the crosshair (degrees), generous hit boxes
    assist: { aimCone: 6, hipCone: 12, pull: 3.0, hitRadius: 0.45, hitHeight: 1.95, gunScale: 1.15, fightLight: 45, extraConeMul: 0.5, holsterAfter: 6 },
    lockTarget: null,
    npcs: [], shots: 0, hits: 0, knockouts: 0, lastHit: null, engaged: false,
  };

  // ============================================================== DOM (crosshair, damage vignette)
  const style = document.createElement('style');
  style.textContent = `
  .cb-cross{position:fixed;left:50%;top:50%;width:46px;height:46px;margin:-23px 0 0 -23px;pointer-events:none;z-index:40;opacity:0;transition:opacity .18s;will-change:transform}
  .cb-cross.on{opacity:1}
  .cb-cross i{position:absolute;background:linear-gradient(90deg,#fff2c9,#ffc766);box-shadow:0 0 6px rgba(255,190,90,.85),0 0 1px #000;border-radius:2px}
  .cb-cross i.t,.cb-cross i.b{left:22px;width:2px;height:10px}.cb-cross i.t{top:var(--g,4px)}.cb-cross i.b{bottom:var(--g,4px)}
  .cb-cross i.l,.cb-cross i.r{top:22px;height:2px;width:10px}.cb-cross i.l{left:var(--g,4px)}.cb-cross i.r{right:var(--g,4px)}
  .cb-cross b{position:absolute;left:21px;top:21px;width:4px;height:4px;border-radius:50%;background:#fff6dd;box-shadow:0 0 6px #ffcf7a}
  .cb-cross .ring{position:absolute;inset:6px;border:1px solid rgba(255,214,140,.45);border-radius:50%;transition:inset .15s,border-color .15s,box-shadow .15s}
  .cb-cross.lock .ring{inset:12px;border:1.5px solid rgba(255,150,190,.95);box-shadow:0 0 10px rgba(255,120,180,.8)}
  .cb-cross.lock b{background:#ffd0e6;box-shadow:0 0 8px #ff7fb8}
  .cb-cross .hm{position:absolute;inset:0;opacity:0;transition:opacity .25s}
  .cb-cross .hm.on{opacity:1;transition:none}
  .cb-cross .hm s{position:absolute;left:22px;top:6px;width:2px;height:9px;background:#fff;box-shadow:0 0 8px #ffd27a;transform-origin:1px 17px}
  .cb-hurt{position:fixed;inset:0;pointer-events:none;z-index:39;opacity:0;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 50%,rgba(190,20,70,.32) 80%,rgba(150,0,50,.62) 100%)}
`;
  document.head.appendChild(style);
  const el = (cls, html = '') => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; document.body.appendChild(d); return d; };
  const cross = el('cb-cross', '<div class="ring"></div><i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i><b></b><div class="hm">' + [45, 135, 225, 315].map(a => `<s style="transform:rotate(${a}deg)"></s>`).join('') + '</div>');
  const hitMarker = cross.querySelector('.hm');
  const hurt = el('cb-hurt');

  // ============================================================== audio (own context, lazily)
  let actx = null, master = null, noiseBuf = null;
  function audioCtx() {
    if (ctx.isMuted?.()) return null;
    if (!actx) {
      try {
        actx = (ctx.audio && ctx.audio.ctx) || new (window.AudioContext || window.webkitAudioContext)();
        master = actx.createGain(); master.gain.value = 0.55; master.connect(actx.destination);
        const len = actx.sampleRate * 1.2; noiseBuf = actx.createBuffer(1, len, actx.sampleRate);
        const d = noiseBuf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      } catch (e) { actx = null; return null; }
    }
    if (actx.state === 'suspended') actx.resume();
    return actx;
  }
  function noise(t, dur, { type = 'bandpass', freq = 1800, q = 0.7, vol = 0.5, decay = 18, to = master } = {}) {
    const a = actx, src = a.createBufferSource(); src.buffer = noiseBuf;
    const f = a.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = a.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(to); src.start(t, Math.random() * 0.3); src.stop(t + dur + 0.05);
  }
  function thump(t, f0, f1, dur, vol, type = 'sine') {
    const a = actx, o = a.createOscillator(), g = a.createGain(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
  }
  const sfx = {
    shot() {
      if (!audioCtx()) return; const t = actx.currentTime;
      noise(t, 0.09, { type: 'highpass', freq: 1400, vol: 0.55 });          // crack
      noise(t, 0.35, { type: 'lowpass', freq: 900, vol: 0.45 });            // body
      noise(t + 0.02, 0.9, { type: 'bandpass', freq: 500, q: 0.5, vol: 0.08 }); // tail
      thump(t, 140, 42, 0.22, 0.6);                                         // low thump
    },
    rival(dist) {
      if (!audioCtx()) return; const t = actx.currentTime, k = Math.max(0.12, 1 - dist / 45);
      noise(t, 0.25, { type: 'lowpass', freq: 1100, vol: 0.32 * k }); thump(t, 110, 40, 0.18, 0.35 * k);
      noise(t + 0.04, 0.7, { type: 'bandpass', freq: 420, q: 0.6, vol: 0.06 * k });
    },
    whiz() { if (!audioCtx()) return; const t = actx.currentTime; const o = actx.createOscillator(), g = actx.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(2400, t); o.frequency.exponentialRampToValueAtTime(700, t + 0.16); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18); o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.2); },
    whoosh(i) { if (!audioCtx()) return; const t = actx.currentTime + 0.03; const src = actx.createBufferSource(); src.buffer = noiseBuf; const f = actx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2; f.frequency.setValueAtTime(500, t); f.frequency.exponentialRampToValueAtTime(2200 + i * 300, t + 0.16); const g = actx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.07); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22); src.connect(f); f.connect(g); g.connect(master); src.start(t, Math.random() * 0.5); src.stop(t + 0.25); },
    impact(i) { if (!audioCtx()) return; const t = actx.currentTime; thump(t, i === 0 ? 260 : 180, 70, 0.14, 0.45, 'triangle'); noise(t, i === 0 ? 0.07 : 0.1, { type: i === 0 ? 'highpass' : 'lowpass', freq: i === 0 ? 1800 : 700, vol: 0.35 }); },
    ping() { if (!audioCtx()) return; const t = actx.currentTime; noise(t, 0.05, { type: 'highpass', freq: 3500, vol: 0.12 }); thump(t, 2600 + Math.random() * 800, 1800, 0.12, 0.03, 'triangle'); },
    hitNpc() { if (!audioCtx()) return; const t = actx.currentTime; thump(t, 220, 90, 0.12, 0.25, 'triangle'); noise(t, 0.08, { type: 'lowpass', freq: 600, vol: 0.25 }); },
    ko() { if (!audioCtx()) return; const t = actx.currentTime; [987.77, 783.99, 659.25].forEach((f, i) => thump(t + 0.12 + i * 0.09, f, f * 0.995, 0.6, 0.05, 'sine')); },
    graze() { if (!audioCtx()) return; const t = actx.currentTime; thump(t, 120, 55, 0.18, 0.35); noise(t, 0.12, { type: 'highpass', freq: 2500, vol: 0.18 }); },
    clear() { if (!audioCtx()) return; const t = actx.currentTime; [659.25, 830.61, 987.77, 1318.5].forEach((f, i) => thump(t + i * 0.1, f, f, 0.9, 0.06)); },
  };

  // ============================================================== FX: flash, tracers, sparks, stars
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,230,170,.9)'); r.addColorStop(0.6, 'rgba(255,150,60,.25)'); r.addColorStop(1, 'rgba(255,120,40,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const starTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    g.translate(32, 32); g.beginPath();
    for (let i = 0; i < 10; i++) { const r = i % 2 ? 11 : 28, a = i * PI / 5 - PI / 2; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.closePath(); g.fillStyle = '#ffe3a0'; g.shadowColor = '#ffb347'; g.shadowBlur = 8; g.fill();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const flashLight = new THREE.PointLight(0xffc47a, 0, 9, 2); /* not added (shader cost); the flash sprite carries it */
  // one warm light that hovers over the active fight so rivals are readable in dark alleys (created once → no shader recompiles)
  const encLight = new THREE.PointLight(0xffc890, 0, 30, 1.4); encLight.position.set(0, -50, 0); /* not added (shader cost) */
  const flashSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(3, 2.2, 1.2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }));
  flashSprite.visible = false; scene.add(flashSprite);
  let flashT = 0;

  const tracerGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true); tracerGeo.rotateX(PI / 2); tracerGeo.translate(0, 0, 0.5);
  const tracers = [];
  function tracer(from, to, color, width = 0.012, life = 0.09) {
    let t = tracers.find(t => !t.mesh.visible);
    if (!t) {
      if (tracers.length > 24) t = tracers[0]; else {
        const mesh = new THREE.Mesh(tracerGeo, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
        mesh.frustumCulled = false; scene.add(mesh); t = { mesh, life: 0, max: 0 }; tracers.push(t);
      }
    }
    const len = from.distanceTo(to); t.mesh.position.copy(from); t.mesh.lookAt(to);
    t.mesh.scale.set(width, width, len); t.mesh.material.color.copy(color); t.mesh.material.opacity = 1;
    t.mesh.visible = true; t.life = t.max = life;
  }
  // particle sparks (one Points object, CPU pool)
  const NP = 260, pPos = new Float32Array(NP * 3), pCol = new Float32Array(NP * 3), pVel = new Float32Array(NP * 3), pLife = new Float32Array(NP), pMax = new Float32Array(NP), pBase = new Float32Array(NP * 3), pGrav = new Float32Array(NP);
  const pGeo = new THREE.BufferGeometry(); pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3)); pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  const points = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.07, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  points.frustumCulled = false; scene.add(points); let pNext = 0;
  for (let i = 0; i < NP; i++) pPos[i * 3 + 1] = -999;
  function burst(p, n, { color = [3, 2.2, 1.1], speed = 3, up = 1.5, life = 0.35, grav = 9, normal = null } = {}) {
    for (let k = 0; k < n; k++) {
      const i = pNext; pNext = (pNext + 1) % NP;
      pPos[i * 3] = p.x; pPos[i * 3 + 1] = p.y; pPos[i * 3 + 2] = p.z;
      let vx = (Math.random() - 0.5) * 2, vy = Math.random() * up, vz = (Math.random() - 0.5) * 2;
      if (normal) { vx += normal.x * 1.5; vy += normal.y * 1.5; vz += normal.z * 1.5; }
      const s = speed * (0.4 + Math.random() * 0.8);
      pVel[i * 3] = vx * s; pVel[i * 3 + 1] = vy * s; pVel[i * 3 + 2] = vz * s; pBase[i * 3] = color[0]; pBase[i * 3 + 1] = color[1]; pBase[i * 3 + 2] = color[2];
      pLife[i] = pMax[i] = life * (0.6 + Math.random() * 0.7); pGrav[i] = grav;
    }
  }
  // soft dust puffs (sprites)
  const puffs = [];
  function puff(p, color = 0xd9c7b0, size = 0.5) {
    let s = puffs.find(s => !s.sp.visible);
    if (!s) { if (puffs.length > 14) s = puffs[0]; else { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false })); scene.add(sp); s = { sp, t: 0 }; puffs.push(s); } }
    s.sp.position.copy(p); s.sp.material.color.set(color); s.sp.material.opacity = 0.5; s.sp.scale.setScalar(size * 0.4); s.size = size; s.t = 0; s.sp.visible = true;
  }
  function updateFX(dt) {
    if (flashT > 0) { flashT -= dt; const k = clamp01(flashT / 0.06); flashLight.intensity = 26 * k; flashSprite.material.opacity = k; flashSprite.visible = k > 0; } else { flashLight.intensity = 0; flashSprite.visible = false; }
    for (const t of tracers) if (t.mesh.visible) { t.life -= dt; const k = t.life / t.max; t.mesh.material.opacity = k; if (k <= 0) t.mesh.visible = false; }
    for (let i = 0; i < NP; i++) {
      if (pLife[i] <= 0) continue;
      pLife[i] -= dt; if (pLife[i] <= 0) { pPos[i * 3 + 1] = -999; continue; }
      pVel[i * 3 + 1] -= pGrav[i] * dt;
      pPos[i * 3] += pVel[i * 3] * dt; pPos[i * 3 + 1] = Math.max(0.02, pPos[i * 3 + 1] + pVel[i * 3 + 1] * dt); pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
      const k = pLife[i] / pMax[i]; pCol[i * 3] = pBase[i * 3] * k; pCol[i * 3 + 1] = pBase[i * 3 + 1] * k; pCol[i * 3 + 2] = pBase[i * 3 + 2] * k;
    }
    pGeo.attributes.position.needsUpdate = true; pGeo.attributes.color.needsUpdate = true;
    for (const s of puffs) if (s.sp.visible) { s.t += dt; const k = s.t / 0.6; s.sp.scale.setScalar(s.size * (0.4 + k)); s.sp.material.opacity = 0.45 * (1 - k); s.sp.position.y += dt * 0.4; if (k >= 1) s.sp.visible = false; }
  }

  // ============================================================== the gold handgun (procedural)
  // fresnel rim (emissive edge) so silhouettes read in dark streets; fades with material opacity
  function addRim(mat, color, strength, power = 2.5) {
    const rimColor = new THREE.Color(color);
    mat.userData.rim = { value: strength };
    mat.onBeforeCompile = sh => {
      sh.uniforms.uRimColor = { value: rimColor }; sh.uniforms.uRim = mat.userData.rim;
      sh.fragmentShader = 'uniform vec3 uRimColor;\nuniform float uRim;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>\n  { float rimF = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0); totalEmissiveRadiance += uRimColor * uRim * pow(rimF, ${power.toFixed(2)}) * opacity; }`);
    };
    mat.customProgramCacheKey = () => 'cbRim' + power;
    return mat;
  }
  const goldMat = addRim(new THREE.MeshPhysicalMaterial({ color: 0xffd27a, metalness: 1, roughness: 0.14, clearcoat: 0.7, clearcoatRoughness: 0.06, emissive: 0x5a3a08, emissiveIntensity: 0.55 }), 0xffe2a8, 1.1, 2.0);
  const goldDark = new THREE.MeshStandardMaterial({ color: 0xb07a2a, metalness: 1, roughness: 0.35 });
  const pearlMat = new THREE.MeshPhysicalMaterial({ color: 0xfff6ea, roughness: 0.25, metalness: 0, sheen: 1, sheenColor: new THREE.Color(0xffd9f0), iridescence: 0.6, clearcoat: 1, clearcoatRoughness: 0.05 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x2a2c33, metalness: 0.9, roughness: 0.38 });
  const steelGrip = new THREE.MeshStandardMaterial({ color: 0x15161a, metalness: 0.2, roughness: 0.7 });
  // a tiny warm "jeweller's studio" reflection map so the metal reads as gold even without scene.environment
  const studioEnv = (() => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, 256); sky.addColorStop(0, '#2a1838'); sky.addColorStop(0.45, '#8a5a6a'); sky.addColorStop(0.52, '#ffd9a8'); sky.addColorStop(0.6, '#3a2430'); sky.addColorStop(1, '#120a14');
    g.fillStyle = sky; g.fillRect(0, 0, 512, 256);
    for (const [x, y, w, h, col] of [[40, 50, 90, 50, '#fff4e0'], [300, 40, 120, 40, '#ffe2c0'], [200, 150, 60, 30, '#ff9ad6'], [440, 120, 50, 70, '#fff']]) { g.fillStyle = col; g.filter = 'blur(6px)'; g.fillRect(x, y, w, h); }
    const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  for (const m of [goldMat, goldDark, pearlMat, steelMat]) { m.envMap = studioEnv; m.envMapIntensity = 1.2; }
  const gunGeos = (() => {
    const slide = new RoundedBoxGeometry(0.032, 0.034, 0.2, 3, 0.006);
    const frame = new RoundedBoxGeometry(0.028, 0.022, 0.15, 2, 0.005);
    const grip = new RoundedBoxGeometry(0.03, 0.115, 0.05, 3, 0.009);
    const panel = new RoundedBoxGeometry(0.034, 0.085, 0.038, 3, 0.01);
    const muzzle = new THREE.CylinderGeometry(0.0085, 0.0085, 0.012, 16); muzzle.rotateX(PI / 2);
    const bore = new THREE.CylinderGeometry(0.005, 0.005, 0.013, 12); bore.rotateX(PI / 2);
    const guard = new THREE.TorusGeometry(0.02, 0.0035, 8, 20, PI * 1.1);
    const trig = new THREE.BoxGeometry(0.005, 0.02, 0.006);
    const sight = new THREE.BoxGeometry(0.008, 0.008, 0.01);
    const serr = new THREE.BoxGeometry(0.0335, 0.022, 0.0025);
    const hammer = new THREE.BoxGeometry(0.01, 0.014, 0.012);
    return { slide, frame, grip, panel, muzzle, bore, guard, trig, sight, serr, hammer };
  })();
  // Local frame: barrel points +z, top of slide +y, origin = centre of the grip (where the palm wraps).
  const MUZZLE = new THREE.Vector3(0, 0.062, 0.165);
  function buildGun(rival) {
    const G = gunGeos, g = new THREE.Group();
    const body = rival ? steelMat : goldMat, trim = rival ? steelMat : goldDark, grips = rival ? steelGrip : pearlMat;
    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; g.add(m); return m; };
    add(G.slide, body, 0, 0.062, 0.055);
    add(G.frame, trim, 0, 0.036, 0.04);
    add(G.grip, trim, 0, -0.005, -0.012, -0.28);
    add(G.panel, grips, 0, -0.008, -0.013, -0.28);
    add(G.muzzle, trim, 0, 0.062, 0.157);
    add(G.bore, steelGrip, 0, 0.062, 0.159);
    add(G.guard, body, 0, 0.022, 0.045, 0, PI / 2, PI * 0.98);
    add(G.trig, trim, 0, 0.022, 0.04, 0.3);
    add(G.sight, trim, 0, 0.082, 0.145); add(G.sight, trim, 0, 0.082, -0.035);
    add(G.hammer, trim, 0, 0.068, -0.05, -0.4);
    if (!rival) for (let k = 0; k < 6; k++) add(G.serr, goldDark, 0, 0.064, -0.03 + k * 0.007);
    g.userData.muzzle = MUZZLE.clone();
    return g;
  }

  // ============================================================== arm aiming (procedural, any Biped rig)
  // Captures the bind pose of the right arm chain; aim() rotates the upper arm so the straightened
  // arm (shoulder → hand) points at a world target with the thumb up, blended by weight.
  function makeArmRig(model) {
    const bone = n => model.getObjectByName(n);
    const ua = bone('Bip01_R_UpperArm'), fa = bone('Bip01_R_Forearm'), hand = bone('Bip01_R_Hand');
    const f1 = bone('Bip01_R_Finger1'), f4 = bone('Bip01_R_Finger4'), spine = bone('Bip01_Spine1'), head = bone('Bip01_Head');
    if (!ua || !fa || !hand) return null;
    let skinned = null; model.traverse(o => { if (o.isSkinnedMesh && !skinned) skinned = o; });
    // stash current pose, go to bind pose, measure, restore
    const saved = []; model.traverse(o => { if (o.isBone) saved.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]); });
    skinned.skeleton.pose();
    model.updateMatrixWorld(true);
    const invModel = new THREE.Matrix4().copy(model.matrixWorld).invert();
    const mm = b => new THREE.Matrix4().multiplyMatrices(invModel, b.matrixWorld);
    const pos = m => new THREE.Vector3().setFromMatrixPosition(m);
    const mUA = mm(ua), mHand = mm(hand);
    const qUA = new THREE.Quaternion().setFromRotationMatrix(mUA);
    const pS = pos(mUA), pH = pos(mHand);
    const arm0 = pH.clone().sub(pS).normalize();
    // thumb side across the knuckles: index base minus pinky base
    let thumb0 = f1 && f4 ? pos(mm(f1)).sub(pos(mm(f4))) : new THREE.Vector3(0, 0, 1);
    thumb0.addScaledVector(arm0, -thumb0.dot(arm0)).normalize();
    let palm0 = new THREE.Vector3().crossVectors(arm0, thumb0); if (palm0.y > 0) palm0.negate();
    const B0 = new THREE.Matrix4().makeBasis(arm0, thumb0, new THREE.Vector3().crossVectors(arm0, thumb0));
    const B0inv = B0.clone().invert();
    const faLocal = fa.quaternion.clone(), handLocal = hand.quaternion.clone();
    // gun grip placement in model space at bind, then expressed in the hand bone's frame
    const gripPos = pH.clone().addScaledVector(arm0, 0.075).addScaledVector(palm0, 0.035).addScaledVector(thumb0, -0.01);
    const gx = new THREE.Vector3().crossVectors(thumb0, arm0);
    const gunModel = new THREE.Matrix4().makeBasis(gx, thumb0, arm0).setPosition(gripPos);
    const gunLocal = new THREE.Matrix4().copy(mHand).invert().multiply(gunModel);
    // finger bind locals (to curl around the grip)
    const fingers = [];
    for (const n of ['1', '2', '3', '4']) for (const s of ['', '1', '2']) { const b = bone(`Bip01_R_Finger${n}${s}`); if (b) fingers.push([b, b.quaternion.clone()]); }
    const thumbBones = ['01', '02'].map(s => bone(`Bip01_R_Finger${s}`)).filter(Boolean).map(b => [b, b.quaternion.clone()]);
    // generic minimal-twist limb aim (left arm, right leg) for the melee moves
    const limbs = {};
    for (const [key, un, ln, en] of [['lArm', 'Bip01_L_UpperArm', 'Bip01_L_Forearm', 'Bip01_L_Hand'], ['rArm', 'Bip01_R_UpperArm', 'Bip01_R_Forearm', 'Bip01_R_Hand'], ['rLeg', 'Bip01_R_Thigh', 'Bip01_R_Calf', 'Bip01_R_Foot']]) {
      const u = bone(un), l = bone(ln), e = bone(en); if (!u || !l || !e) continue;
      const mU = mm(u), qU0 = new THREE.Quaternion().setFromRotationMatrix(mU);
      const dir0 = pos(mm(e)).sub(pos(mU)).normalize();
      limbs[key] = { u, l, e, qU0, dir0, lLocal: l.quaternion.clone(), eLocal: e.quaternion.clone() };
    }
    for (const [o, p, q, s] of saved) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); }
    model.updateMatrixWorld(true);

    const qModel = new THREE.Quaternion(), qParent = new THREE.Quaternion(), qT = new THREE.Quaternion();
    const shoulder = new THREE.Vector3(), dir = new THREE.Vector3(), up = new THREE.Vector3(), side = new THREE.Vector3(), B1 = new THREE.Matrix4();
    const curlAxis = new THREE.Vector3(0, 0, 1), qCurl = new THREE.Quaternion();
    return {
      hand, ua, fa, spine, head, gunLocal, limbs,
      limb(key, target, w, straightEnd = true) {
        const L = limbs[key]; if (!L || w <= 0.001) return;
        model.updateMatrixWorld(true); model.getWorldQuaternion(qModel);
        L.u.getWorldPosition(shoulder);
        dir.copy(target).sub(shoulder).normalize().applyQuaternion(tmp.q.copy(qModel).invert());
        qT.setFromUnitVectors(L.dir0, dir).multiply(L.qU0);
        L.u.parent.getWorldQuaternion(qParent); qParent.premultiply(tmp.q.copy(qModel).invert());
        qT.premultiply(qParent.invert());
        L.u.quaternion.slerp(qT, w); L.l.quaternion.slerp(L.lLocal, w); if (straightEnd) L.e.quaternion.slerp(L.eLocal, w * 0.7);
        L.u.updateMatrixWorld(true);
      },
      aim(target, w, cant = 0) {
        if (w <= 0.001) return;
        model.updateMatrixWorld(true);
        model.getWorldQuaternion(qModel);
        ua.getWorldPosition(shoulder);
        dir.copy(target).sub(shoulder).normalize().applyQuaternion(tmp.q.copy(qModel).invert());
        up.set(0, 1, 0).addScaledVector(dir, -dir.y).normalize();
        if (cant) up.applyAxisAngle(dir, cant);
        side.crossVectors(dir, up);
        B1.makeBasis(dir, up, side).multiply(B0inv);
        qT.setFromRotationMatrix(B1).multiply(qUA);                       // desired UA orientation, model space
        ua.parent.getWorldQuaternion(qParent); qParent.premultiply(tmp.q.copy(qModel).invert());
        qT.premultiply(qParent.invert());                                  // → parent-local
        ua.quaternion.slerp(qT, w);
        fa.quaternion.slerp(faLocal, w);
        hand.quaternion.slerp(handLocal, w);
        ua.updateMatrixWorld(true);
      },
      grip(w) { // curl the fingers around the grip (Biped fingers bend about local Z)
        const T = state.tune; curlAxis.fromArray(T.curlAxis);
        for (const [b, q0] of fingers) { qCurl.setFromAxisAngle(curlAxis, T.curl * w); b.quaternion.copy(q0).multiply(qCurl); }
        for (const [b, q0] of thumbBones) { qCurl.setFromAxisAngle(curlAxis, T.thumb * w); b.quaternion.copy(q0).multiply(qCurl); }
        hand.updateMatrixWorld(true);
      },
    };
  }
  function attachGun(arm, gun) {
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    arm.gunLocal.decompose(p, q, s); gun.position.copy(p); gun.quaternion.copy(q); gun.scale.copy(s).multiplyScalar(state.assist.gunScale);
    gun.userData.baseQ = gun.quaternion.clone(); gun.userData.baseS = gun.scale.clone();
    arm.hand.add(gun);
  }

  // ============================================================== player gun
  let pArm = null, pRig = null;
  const pGun = buildGun(false); pGun.visible = false;
  function ensurePlayerArm() {
    const rig = ctx.getRig?.();
    if (!rig || rig === pRig) return pArm;
    pRig = rig; pArm = null;
    const model = rig.root.children.find(c => { let s = false; c.traverse(o => { if (o.isSkinnedMesh) s = true; }); return s; });
    if (model) { pArm = makeArmRig(model); if (pArm) attachGun(pArm, pGun); }
    return pArm;
  }
  ensurePlayerArm();

  // ============================================================== ray casting against the simple world
  function rayBox(o, d, minX, minY, minZ, maxX, maxY, maxZ, tMax) {
    let t0 = 0, t1 = tMax;
    for (const [oa, da, lo, hi] of [[o.x, d.x, minX, maxX], [o.y, d.y, minY, maxY], [o.z, d.z, minZ, maxZ]]) {
      if (Math.abs(da) < 1e-8) { if (oa < lo || oa > hi) return -1; continue; }
      let a = (lo - oa) / da, b = (hi - oa) / da; if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) return -1;
    }
    return t0;
  }
  // returns { t, point, normal, npc }
  function castRay(o, d, tMax = 120, { npcs = true, skip = null, extra = false } = {}) {
    let best = { t: tMax, npc: null, normal: new THREE.Vector3(0, 1, 0), kind: 'none' };
    if (d.y < -1e-4) { const t = -o.y / d.y; if (t > 0 && t < best.t) best = { t, npc: null, normal: new THREE.Vector3(0, 1, 0), kind: 'ground' }; }
    for (const b of solids()) {
      const h = b.h ?? 60;
      const t = rayBox(o, d, b.x - b.hx, 0, b.z - b.hz, b.x + b.hx, h, b.z + b.hz, best.t);
      if (t >= 0 && t < best.t) {
        const p = tmp.a.copy(o).addScaledVector(d, t), n = new THREE.Vector3();
        const ex = Math.abs(p.x - b.x) / b.hx, ez = Math.abs(p.z - b.z) / b.hz, ey = Math.abs(p.y - h) < 0.02;
        if (ey) n.set(0, 1, 0); else if (ex > ez) n.set(Math.sign(p.x - b.x), 0, 0); else n.set(0, 0, Math.sign(p.z - b.z));
        best = { t, npc: null, normal: n, kind: 'wall' };
      }
    }
    if (npcs) for (const n of state.npcs) {
      if (n === skip || n.mode === 'down' || n.mode === 'gone') continue;
      const r = state.assist.hitRadius, x = n.root.position.x, z = n.root.position.z;
      const t = rayBox(o, d, x - r, 0, z - r, x + r, state.assist.hitHeight, z + r, best.t);
      if (t >= 0 && t < best.t) best = { t, npc: n, normal: d.clone().negate(), kind: 'npc' };
    }
    // pedestrians / traffic from life.js (only for the player's shots): nearest hit wins
    if (extra && ctx.extraHitTest) {
      let h = null; try { h = ctx.extraHitTest(o.clone(), d.clone(), best.t); } catch (e) { console.warn('[combat] extraHitTest', e); }
      if (h && h.distance >= 0 && h.distance < best.t) {
        const pt = new THREE.Vector3(h.point?.x ?? o.x + d.x * h.distance, h.point?.y ?? o.y + d.y * h.distance, h.point?.z ?? o.z + d.z * h.distance);
        return { t: h.distance, npc: null, extra: h, normal: d.clone().negate(), kind: 'extra', point: pt };
      }
    }
    best.point = o.clone().addScaledVector(d, best.t);
    return best;
  }
  const losClear = (a, b) => { const d = tmp.d.copy(b).sub(a); const L = d.length(); d.divideScalar(L); return castRay(a, d, L, { npcs: false }).t >= L - 0.05; };

  // ============================================================== NPC templates
  const loader = new GLTFLoader();
  const texLoader = new THREE.TextureLoader();
  const tex = (f, srgb = true) => { const t = texLoader.load(NPC_BASE + f); t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  let templates = [], clips = null;
  const inPlace = clip => {
    clip.tracks = clip.tracks.filter(t => !t.name.startsWith('MotionExtractionHelper'));
    let dist = 0;
    for (const t of clip.tracks) if (t.name === 'Bip01.position') {
      const v = t.values, n = v.length / 3; dist = Math.hypot(v[(n - 1) * 3] - v[0], v[(n - 1) * 3 + 2] - v[2]);
      for (let i = 0; i < v.length; i += 3) { v[i] = v[0]; v[i + 2] = v[2]; }
    }
    clip.userData = { speed: dist / clip.duration }; return clip;
  };
  const ready = (async () => {
    const [idle, alert, walk, run, ...models] = await Promise.all(['idle.glb', 'alert.glb', 'walk.glb', 'run.glb', ...NPC_TYPES.map(t => t.file)].map(f => loader.loadAsync(NPC_BASE + f)));
    clips = { idle: inPlace(idle.animations[0]), alert: inPlace(alert.animations[0]), walk: inPlace(walk.animations[0]), run: inPlace(run.animations[0]) };
    templates = models.map((g, i) => {
      const T = NPC_TYPES[i], model = g.scene;
      model.traverse(o => {
        if (!o.isMesh) return;
        o.castShadow = true; o.frustumCulled = false;
        const n = [].concat(o.material)[0].name;
        if (n.endsWith('_body')) o.material = new THREE.MeshStandardMaterial({ map: tex(`${T.code}_body_color.png`), normalMap: tex(`${T.code}_body_normal.png`, false), roughness: 0.72 });
        else if (n.endsWith('_head')) o.material = new THREE.MeshStandardMaterial({ map: tex(`${T.code}_head_color.png`), normalMap: tex(`${T.code}_head_normal.png`, false), roughness: 0.55 });
        else o.material = T.opacity ? new THREE.MeshStandardMaterial({ map: tex(`${T.code}_opacity_color.png`), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.6 }) : new THREE.MeshStandardMaterial({ color: 0x222222, transparent: true, opacity: 0 });
      });
      return model;
    });
    state.ready = true;
    for (const q of pendingSpawns.splice(0)) spawnEncounter(...q);
  })().catch(e => { console.warn('[combat] NPC assets failed to load', e); });
  const pendingSpawns = [];

  // ============================================================== NPCs
  let encounterSeq = 0;
  const encounters = new Map();
  function makeNpc(typeIdx, x, z, heading, enc) {
    const model = SkeletonUtils.clone(templates[typeIdx % templates.length]);
    const mats = [];
    model.traverse(o => { if (o.isMesh) { o.material = addRim(o.material.clone(), 0xffb6d6, 0.8, 2.4); mats.push(o.material); } });
    const root = new THREE.Group(), tilt = new THREE.Group();
    root.add(tilt); tilt.add(model); scene.add(root);
    root.position.set(x, 0, z); root.rotation.y = heading + PI / 2;
    const mixer = new THREE.AnimationMixer(model);
    const act = {}; for (const k of ['idle', 'alert', 'walk', 'run']) { act[k] = mixer.clipAction(clips[k]); act[k].play(); act[k].setEffectiveWeight(k === 'idle' ? 1 : 0); act[k].time = Math.random() * clips[k].duration; }
    const w = { idle: 1, alert: 0, walk: 0, run: 0 };
    root.updateMatrixWorld(true);
    const arm = makeArmRig(model);
    const gun = buildGun(true); if (arm) attachGun(arm, gun);
    const spine = model.getObjectByName('Bip01_Spine1');
    // KO stars
    const stars = new THREE.Group(); stars.visible = false; root.add(stars);
    for (let i = 0; i < 3; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex, transparent: true, depthWrite: false, color: new THREE.Color(2, 1.6, 0.9), toneMapped: false })); s.scale.setScalar(0.16); stars.add(s); }
    const hp = Math.random() < 0.5 ? 2 : 3;
    const npc = {
      root, tilt, model, mixer, act, w, arm, gun, spine, mats, stars, hp, maxHp: hp, enc, type: typeIdx,
      mode: 'idle', heading, speed: 0, target: null, aimW: 0, fireT: 1 + Math.random() * 1.5, burst: 0, moveT: 0, staggerT: 0, downT: 0, flashT: 0,
      home: { x, z }, kick: new THREE.Vector3(), fallDir: 1, calmT: 0, seenT: 0,
    };
    state.npcs.push(npc);
    return npc;
  }
  function spawnEncounter(x, z, count = 3, opts = {}) {
    if (!state.ready) { pendingSpawns.push([x, z, count, opts]); return null; }
    const id = ++encounterSeq; const enc = { id, x, z, npcs: [], cleared: false, triggered: false, radius: opts.radius ?? 25, onClear: opts.onClear, respawn: opts.respawn };
    const live = state.npcs.filter(n => n.mode !== 'gone').length;
    count = Math.max(0, Math.min(count, MAX_NPCS - live));
    for (let i = 0; i < count; i++) {
      let px = x, pz = z;
      for (let k = 0; k < 30; k++) {
        const a = (i / count) * 2 * PI + Math.random() * 0.8, r = (i === 0 && k === 0) ? 0 : 2 + Math.random() * 5;
        px = x + Math.cos(a) * r; pz = z + Math.sin(a) * r;
        if (!blocked(px, pz, 0.5) && !state.npcs.some(n => n.mode !== 'gone' && Math.hypot(n.root.position.x - px, n.root.position.z - pz) < 1.3)) break;
      }
      const n = makeNpc((id + i) % NPC_TYPES.length, px, pz, Math.random() * 2 * PI, enc); enc.npcs.push(n);
    }
    encounters.set(id, enc);
    return id;
  }
  function setW(n, target, dt) {
    const k = 1 - Math.exp(-8 * dt);
    for (const a in n.w) { n.w[a] += ((a === target ? 1 : 0) - n.w[a]) * k; n.act[a].setEffectiveWeight(n.w[a]); }
  }
  function pickCover(n, p) {
    // a spot 8–15 m from her, roughly on this NPC's side, preferably hugging a wall (cover-ish)
    const bx = n.root.position.x - p.x, bz = n.root.position.z - p.z, base = Math.atan2(bz, bx);
    let best = null, bestS = -1e9;
    for (let k = 0; k < 14; k++) {
      const a = base + (Math.random() - 0.5) * 2.2, r = 8 + Math.random() * 7;
      const cx = p.x + Math.cos(a) * r, cz = p.z + Math.sin(a) * r;
      if (blocked(cx, cz, 0.5)) continue;
      if (state.npcs.some(o => o !== n && o.mode !== 'gone' && o.target && Math.hypot(o.target.x - cx, o.target.z - cz) < 2.5)) continue;
      const nearWall = blocked(cx, cz, 1.6) ? 1 : 0;
      const travel = Math.hypot(cx - n.root.position.x, cz - n.root.position.z);
      const s = nearWall * 3 - travel * 0.12 + Math.random();
      if (s > bestS) { bestS = s; best = { x: cx, z: cz }; }
    }
    return best;
  }
  function stepMove(n, tx, tz, speed, dt) {
    const x = n.root.position.x, z = n.root.position.z, dx = tx - x, dz = tz - z, d = Math.hypot(dx, dz);
    if (d < 0.35) return true;
    const want = Math.atan2(-dz, dx); n.heading = lerpAngle(n.heading, want, 1 - Math.exp(-8 * dt));
    const fx = Math.cos(n.heading), fz = -Math.sin(n.heading), s = Math.min(speed * dt, d);
    let nx = x + fx * s, nz = z + fz * s;
    for (const o of state.npcs) { if (o === n || o.mode === 'gone' || o.mode === 'down') continue; const ox = nx - o.root.position.x, oz = nz - o.root.position.z, od = Math.hypot(ox, oz); if (od < 0.8 && od > 1e-3) { nx += ox / od * (0.8 - od) * 0.5; nz += oz / od * (0.8 - od) * 0.5; } }
    if (!blocked(nx, nz, 0.35)) { n.root.position.x = nx; n.root.position.z = nz; }
    else if (!blocked(nx, z, 0.35)) n.root.position.x = nx;
    else if (!blocked(x, nz, 0.35)) n.root.position.z = nz;
    else { n.target = null; return true; } // stuck: re-plan
    return false;
  }
  const chest = (o, y = 1.3) => new THREE.Vector3(o.x, y, o.z);
  let playerInvuln = 0, flinchT = 0, flinchSide = 1;
  function npcFire(n, p, moving) {
    const muzzle = n.gun.localToWorld(n.gun.userData.muzzle.clone());
    const dist = Math.hypot(p.x - n.root.position.x, p.z - n.root.position.z);
    let pHit = 0.2 * (moving ? 0.55 : 1) * (dist > 15 ? 0.6 : 1) * (state.aiming ? 0.9 : 1) * (1 - state.damage * 0.6); // mercy when she's been hit a lot
    const hit = playerInvuln <= 0 && Math.random() < pHit;
    const aimAt = chest(p, 1.25);
    if (!hit) { // a near miss: pass beside her, keep flying
      const side = tmp.c.set(-(aimAt.z - muzzle.z), 0, aimAt.x - muzzle.x).normalize();
      aimAt.addScaledVector(side, (Math.random() < 0.5 ? -1 : 1) * (0.55 + Math.random() * 0.9)); aimAt.y += (Math.random() - 0.3) * 0.8;
    }
    const d = aimAt.clone().sub(muzzle).normalize();
    const res = hit ? { point: chest(p, 1.25), kind: 'player' } : castRay(muzzle, d, 70, { npcs: false });
    tracer(muzzle, res.point, new THREE.Color(2.2, 0.7, 1.4), 0.007, 0.08);
    burst(muzzle, 4, { color: [3, 1.8, 1], speed: 1.2, up: 0.5, life: 0.12, grav: 0 });
    state.rivalShots = (state.rivalShots || 0) + 1;
    sfx.rival(Math.hypot(camera.position.x - n.root.position.x, camera.position.z - n.root.position.z));
    if (hit) grazePlayer(n); else {
      if (res.kind !== 'none') { burst(res.point, 6, { color: [2.6, 1.2, 2], speed: 2, normal: res.normal, life: 0.25 }); }
      if (Math.random() < 0.5) setTimeout(() => sfx.whiz(), 40);
    }
  }
  // a hit is only ever a graze: flinch + red edge pulse + small shake; nothing accumulates into a fail state
  function grazePlayer(n) {
    playerInvuln = 0.6; state.grazes++;
    state.damage = Math.min(1, state.damage + 0.4); state.shake = Math.min(1, state.shake + 0.5);
    flinchT = 0.35; const p = ctx.getPlayer();
    const bx = n.root.position.x - p.x, bz = n.root.position.z - p.z; // which side the shot came from
    flinchSide = (Math.cos(p.heading) * bz - (-Math.sin(p.heading)) * bx) > 0 ? 1 : -1;
    burst(tmp.a.set(p.x, 1.35, p.z), 10, { color: [3, 1.4, 1.6], speed: 1.8, up: 1, life: 0.25 });
    sfx.graze();
  }
  function hitNpc(n, point, dir, dmg = 1) {
    n.hp -= dmg; n.flashT = 0.12; state.hits++;
    burst(point, 14, { color: [3.4, 2.6, 1.3], speed: 2.6, normal: dir.clone().negate(), life: 0.3 });
    sfx.hitNpc();
    hitMarker.classList.add('on'); setTimeout(() => hitMarker.classList.remove('on'), 90);
    n.enc.triggered = true;
    if (n.hp > 0) { n.mode = 'stagger'; n.staggerT = 0.5; n.kick.copy(dir).setY(0).normalize(); }
    else knockOut(n, dir);
  }
  function knockOut(n, dir) {
    n.mode = 'down'; n.downT = 0; state.knockouts++;
    n.kick.copy(dir).setY(0).normalize();
    // fall away from the shot: rotate the tilt group about the character's local x (backwards) or z (sideways)
    const fx = Math.cos(n.heading), fz = -Math.sin(n.heading);
    const back = -(n.kick.x * fx + n.kick.z * fz); // >0 → shot from the front → fall backwards
    n.fallAxis = Math.abs(back) > 0.5 ? 'x' : 'z';
    n.fallSign = n.fallAxis === 'x' ? (back > 0 ? -1 : 1) : (Math.random() < 0.5 ? -1 : 1);
    n.twist = (Math.random() - 0.5) * 0.5;
    sfx.ko();
    const enc = n.enc;
    if (!enc.cleared && enc.npcs.every(m => m.mode === 'down' || m.mode === 'gone')) {
      enc.cleared = true;
      setTimeout(() => { sfx.clear(); ctx.toast?.('Area clear · they won’t bother you tonight'); enc.onClear?.(enc.id); }, 1200);
    }
  }
  function updateNpcs(dt, p, onFoot) {
    const moving = (p.speed || 0) > 2;
    for (const e of encounters.values()) {
      if (e.cleared || e.triggered || !onFoot) continue;
      if (e.npcs.some(n => n.mode !== 'gone' && n.calmT <= 0 && Math.hypot(n.root.position.x - p.x, n.root.position.z - p.z) < e.radius)) {
        e.triggered = true;
        if (!e.announced) { e.announced = true; ctx.toast?.('Rivals! Right-click to aim · click to fire'); }
      }
    }
    for (const n of state.npcs) {
      if (n.mode === 'gone') continue;
      const pos = n.root.position, dx = p.x - pos.x, dz = p.z - pos.z, dist = Math.hypot(dx, dz);
      const faceP = Math.atan2(-dz, dx);
      n.calmT -= dt;
      let anim = 'idle', aimTarget = 0;
      if (n.mode === 'down') {
        n.downT += dt;
        const t = n.downT, k = ease(clamp01(t / 0.75));
        const ang = (PI / 2 - 0.06) * (k + Math.sin(clamp01((t - 0.75) / 0.25) * PI) * -0.04);
        n.tilt.rotation.set(0, 0, 0);
        n.tilt.rotation[n.fallAxis] = ang * n.fallSign; n.tilt.rotation.y = n.twist * k;
        n.tilt.position.y = Math.sin(ang) * 0.12;
        if (t < 0.4) { pos.x += n.kick.x * dt * 1.2; pos.z += n.kick.z * dt * 1.2; }
        n.mixer.timeScale = Math.max(0, 1 - t * 2);
        setW(n, 'idle', dt);
        n.aimW = Math.max(0, n.aimW - dt * 4);
        // KO stars above the head
        n.stars.visible = t > 0.8 && t < 3.6;
        if (n.stars.visible) {
          const hp = tmp.a; (n.arm?.head || n.model).getWorldPosition(hp); n.root.worldToLocal(hp);
          n.stars.children.forEach((s, i) => { const a = t * 3 + i * 2 * PI / 3; s.position.set(hp.x + Math.cos(a) * 0.2, hp.y + 0.22, hp.z + Math.sin(a) * 0.2); s.material.rotation = t * 2; });
        }
        if (t > 2.4) {
          const f = clamp01((t - 2.4) / 1.3);
          for (const m of n.mats) { if (m.userData.o0 === undefined) { m.userData.o0 = m.opacity; m.transparent = true; } m.opacity = (m.userData.o0 ?? 1) * (1 - f); }
          n.stars.children.forEach(s => s.material.opacity = 1 - f);
          if (Math.random() < dt * 20) burst(tmp.b.set(pos.x + (Math.random() - 0.5) * 1.2, 0.15 + Math.random() * 0.3, pos.z + (Math.random() - 0.5) * 1.2), 1, { color: [2.4, 1.9, 1], speed: 0.3, up: 1, grav: -1.5, life: 0.9 });
          if (f >= 1) { n.mode = 'gone'; scene.remove(n.root); n.mats.forEach(m => m.dispose()); }
        }
        n.mixer.update(dt); continue;
      }
      if (n.mode === 'stagger') {
        n.staggerT -= dt;
        pos.x += n.kick.x * dt * 1.6 * (n.staggerT / 0.5); pos.z += n.kick.z * dt * 1.6 * (n.staggerT / 0.5);
        if (blocked(pos.x, pos.z, 0.3)) { pos.x -= n.kick.x * dt * 1.6; pos.z -= n.kick.z * dt * 1.6; }
        anim = 'alert'; n.aimW = Math.max(0, n.aimW - dt * 6);
        if (n.staggerT <= 0) { n.mode = 'engage'; n.target = null; n.fireT = 0.6 + Math.random() * 0.6; }
      } else if (n.enc.triggered && onFoot && n.calmT <= 0) {
        if (n.mode === 'idle') { n.mode = 'engage'; n.target = null; n.fireT = 0.8 + Math.random(); }
        n.moveT -= dt;
        if (!n.target || n.moveT <= 0 || dist > 30) { n.target = pickCover(n, p) || { x: pos.x, z: pos.z }; n.moveT = 4 + Math.random() * 3.5; n.arrived = false; }
        if (!n.arrived) {
          const far = Math.hypot(n.target.x - pos.x, n.target.z - pos.z);
          n.arrived = stepMove(n, n.target.x, n.target.z, far > 4 ? 3.6 : 1.5, dt);
          anim = far > 4 ? 'run' : 'walk';
          n.aimW = Math.max(0, n.aimW - dt * 4);
        } else {
          n.heading = lerpAngle(n.heading, faceP, 1 - Math.exp(-6 * dt));
          anim = 'alert'; aimTarget = 1;
          const eye = tmp.a.set(pos.x, 1.5, pos.z), pe = tmp.b.set(p.x, 1.3, p.z);
          if (dist > 28) n.target = null;
          else if (n.aimW > 0.8) {
            n.fireT -= dt;
            if (n.fireT <= 0) {
              if (losClear(eye, pe)) { npcFire(n, p, moving); n.burst = (n.burst || 0) + 1; n.fireT = n.burst < 2 + (n.type % 2) ? 0.24 : (n.burst = 0, 1.1 + Math.random() * 1.2); }
              else { n.target = null; n.fireT = 0.5; }
            }
          }
        }
      } else {
        // idle / alert-from-car: glance at her when she's close
        if (n.mode !== 'idle') { n.mode = 'idle'; n.target = null; }
        if (dist < 25) { n.heading = lerpAngle(n.heading, faceP, 1 - Math.exp(-2 * dt)); anim = 'alert'; }
      }
      if (aimTarget) n.aimW = Math.min(1, n.aimW + dt * 3);
      n.root.rotation.y = n.heading + PI / 2;
      const clipSpeed = clips[anim].userData.speed || 1;
      if (anim === 'run' || anim === 'walk') n.act[anim].timeScale = (anim === 'run' ? 3.6 : 1.5) / Math.max(0.5, clipSpeed);
      setW(n, anim, dt);
      n.mixer.update(dt);
      // stagger: lean the spine back procedurally
      if (n.mode === 'stagger' && n.spine) { const k = Math.sin(clamp01(1 - n.staggerT / 0.5) * PI); n.spine.rotateZ(0.35 * k); n.spine.rotateY(0.25 * k); }
      if (n.arm && n.aimW > 0.001) n.arm.aim(tmp.c.set(p.x, 1.2, p.z), ease(n.aimW));
      if (n.arm) n.arm.grip(1);
      if (n.flashT > 0) { n.flashT -= dt; const k = Math.max(0, n.flashT / 0.12); for (const m of n.mats) { m.emissive?.setRGB(0.3 * k, 0.22 * k, 0.1 * k); } }
    }
  }

  // ============================================================== player shooting
  let sinceAction = 99, drawT = 1;
  let cooldown = 0, pendingShot = null, aimHold = 0, spread = 0, tapT = 0, crossX = 0, crossY = 0;
  // Queue a shot on every left press on the canvas — including the press that acquires pointer lock, and quick
  // taps released before the next frame. Ctrl is deliberately NOT a fire key (Ctrl+W closes tabs on Windows/Linux).
  const onDown = e => { if (e.button === 0 && e.target && e.target.tagName === 'CANVAS' && state.enabled) tapT = 0.3; };
  addEventListener('mousedown', onDown, true);
  let qT = 0, moveReq = -1;   // Q = slap, X = punch, Z = low kick; F = quick-shoot with auto lock-on (no right click needed)
  addEventListener('keydown', e => {
    if (!state.enabled || e.repeat) { if (e.code === 'KeyF' && state.enabled) fHeld = true; return; }
    if (e.code === 'KeyQ') { qT = 0.3; moveReq = 0; }
    else if (e.code === 'KeyX') { qT = 0.3; moveReq = 1; }
    else if (e.code === 'KeyZ') { qT = 0.3; moveReq = 2; }
    else if (e.code === 'KeyF') { fHeld = true; fTap = 0.3; }
  });
  addEventListener('keyup', e => { if (e.code === 'KeyF') fHeld = false; });
  addEventListener('blur', () => { fHeld = false; });
  let fHeld = false, fTap = 0;   // F = quick-shoot
  // ---- melee combo: 0 left open-palm slap, 1 spinning backhand (gun hand), 2 high-heel front kick
  const STRIKES = [
    { name: 'slap', dur: 0.46, hitAt: 0.5, lunge: 0.45, dmg: 0.6, y: 1.55 },
    { name: 'punch', dur: 0.4, hitAt: 0.45, lunge: 0.5, dmg: 0.7, y: 1.45 },
    { name: 'kick', dur: 0.5, hitAt: 0.48, lunge: 0.35, dmg: 0.9, y: 0.95 },   // low kick (comedic, no gore)
  ];
  const melee = { idx: -1, t: 0, active: false, hit: false, queued: false, window: 0, stop: 0, dash: null };
  state.melee = melee;
  // strike assist: snap to face the nearest target within 4.5 m (±110°) and dash in to striking distance
  function meleeTargetsFace(p) {
    const fx = Math.cos(p.heading), fz = -Math.sin(p.heading); let best = null, bs = Infinity;
    const cands = state.npcs.filter(n => n.mode !== 'down' && n.mode !== 'gone').map(n => ({ x: n.root.position.x, z: n.root.position.z, w: 0.7 }));
    const ex = ctx.extraAimTargets?.(); if (ex) for (const t of ex) cands.push({ x: t.x, z: t.z, w: 1 });
    for (const c of cands) { const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz); if (d > 4.5 || d < 0.05) continue; const cos = (dx * fx + dz * fz) / d; if (cos < Math.cos(110 * PI / 180)) continue; const sc = d * c.w * (1.6 - cos); if (sc < bs) { bs = sc; best = c; } }
    melee.dash = null;
    if (best) {
      const dx = best.x - p.x, dz = best.z - p.z, d = Math.hypot(dx, dz);
      p.heading = Math.atan2(-dz, dx);
      if (d > 1.05) melee.dash = { x: best.x - dx / d * 1.0, z: best.z - dz / d * 1.0, tx: best.x, tz: best.z };
    }
  }
  function startStrike(p, idx = -1) {
    sinceAction = 0;
    melee.idx = idx >= 0 ? idx : (melee.window > 0 ? (melee.idx + 1) % 3 : 0);
    melee.t = 0; melee.active = true; melee.hit = false; melee.queued = false; melee.stop = 0; melee.hold = 0;
    meleeTargetsFace(p); sfx.whoosh(melee.idx);
  }
  function meleeHit(p) {
    const S = STRIKES[melee.idx], range = 2.0, half = 55 * PI / 180;
    const fx = Math.cos(p.heading), fz = -Math.sin(p.heading); let any = false;
    const fwd = new THREE.Vector3(fx, 0, fz);
    for (const n of state.npcs) {
      if (n.mode === 'down' || n.mode === 'gone') continue;
      const dx = n.root.position.x - p.x, dz = n.root.position.z - p.z, d = Math.hypot(dx, dz);
      if (d > range + 0.35 || d < 1e-3 || (dx * fx + dz * fz) / d < Math.cos(half)) continue;
      const pt = new THREE.Vector3(n.root.position.x - dx / d * 0.25, S.y, n.root.position.z - dz / d * 0.25);
      n.enc.triggered = true; hitNpc(n, pt, fwd.clone(), S.dmg); any = true;
    }
    if (ctx.extraMelee) {
      let list = null; try { list = ctx.extraMelee(new THREE.Vector3(p.x, 1.2, p.z), fwd.clone(), range, half); } catch (e) { console.warn('[combat] extraMelee', e); }
      for (const t of list || []) {
        const pt = t.point ? new THREE.Vector3(t.point.x, t.point.y ?? 1.3, t.point.z) : new THREE.Vector3(p.x + fx * 1.1, 1.3, p.z + fz * 1.1);
        burst(pt, 12, { color: [3.4, 2.6, 1.3], speed: 2.4, normal: fwd.clone().negate(), life: 0.28 }); state.hits++; any = true;
        try { ctx.onExtraHit?.({ ...t, point: pt, dir: fwd.clone(), melee: true, strike: S.name }); } catch (e) { console.warn('[combat] onExtraHit', e); }
      }
    }
    if (any) { sfx.impact(melee.idx); state.shake = Math.max(state.shake, 0.55); melee.stop = 0.075; }   // hit-stop: a beat of freeze sells the impact
  }
  function updateMelee(dt, p, request, which = -1) {
    melee.window -= dt;
    if (request) { if (!melee.active) startStrike(p, which); else if (melee.t > STRIKES[melee.idx].dur * 0.5) { melee.queued = true; melee.nextIdx = which; } }
    if (!melee.active) return;
    if (melee.stop > 0) { melee.stop -= dt; return; }
    const S = STRIKES[melee.idx]; melee.t += dt; const u = melee.t / S.dur;
    if (melee.dash && u < S.hitAt) {   // assisted dash: close the gap before the hit lands (re-acquire a target that moved)
      { const cands = state.npcs.filter(n => n.mode !== 'down' && n.mode !== 'gone').map(n => ({ x: n.root.position.x, z: n.root.position.z })); const ex = ctx.extraAimTargets?.(); if (ex) cands.push(...ex);
        let nb = null, nd = 2.5; for (const c of cands) { const dd = Math.hypot(c.x - melee.dash.tx, c.z - melee.dash.tz); if (dd < nd) { nd = dd; nb = c; } }
        if (nb) { const ddx = nb.x - p.x, ddz = nb.z - p.z, dl = Math.hypot(ddx, ddz) || 1; melee.dash.tx = nb.x; melee.dash.tz = nb.z; melee.dash.x = nb.x - ddx / dl; melee.dash.z = nb.z - ddz / dl; p.heading = Math.atan2(-ddz, ddx); } }
      const dx = melee.dash.x - p.x, dz = melee.dash.z - p.z, d = Math.hypot(dx, dz), step = Math.min(d, 13 * dt);
      if (d > 0.35 && u > S.hitAt * 0.85 && (melee.hold = (melee.hold || 0) + dt) < 0.35) melee.t -= dt;   // hold the wind-up until she arrives
      if (d > 0.02) { const nx = p.x + dx / d * step, nz = p.z + dz / d * step; if (!blocked(nx, nz, 0.4)) { p.x = nx; p.z = nz; } else melee.dash = null; } else melee.dash = null;
    } else if (u > 0.1 && u < 0.45) { // short forward lunge, respecting walls
      const step = S.lunge * dt / (S.dur * 0.35), nx = p.x + Math.cos(p.heading) * step, nz = p.z - Math.sin(p.heading) * step;
      if (!blocked(nx, nz, 0.4)) { p.x = nx; p.z = nz; }
    }
    if (!melee.hit && u >= S.hitAt) { melee.hit = true; meleeHit(p); }
    if (u >= 1) { melee.active = false; melee.window = 0.6; if (melee.queued) startStrike(p, melee.nextIdx ?? -1); }
  }
  // procedural strike poses, layered over the mixer (called from postAnimate)
  const smooth = (a, b, x) => ease(clamp01((x - a) / (b - a)));
  function poseMelee(arm) {
    if (!melee.active || !pRig) return;
    const S = STRIKES[melee.idx], u = clamp01(melee.t / S.dur), p = ctx.getPlayer();
    const w = smooth(0, 0.15, u) * (1 - smooth(0.7, 1, u));
    const root = pRig.root; let yaw = p.heading;
    // whole-body motion: wind up, then whip through (this is what makes a strike read)
    if (S.name === 'slap') { const tw = 0.55 * smooth(0, 0.3, u) - 1.0 * smooth(0.3, 0.55, u) + 0.45 * smooth(0.6, 1, u); root.rotation.y += tw; yaw += tw * 0.3; }
    if (S.name === 'punch') { const tw = -0.35 * smooth(0, 0.3, u) + 0.6 * smooth(0.3, 0.5, u) - 0.25 * smooth(0.6, 1, u); root.rotation.y += tw; root.rotateX(0.12 * smooth(0.3, 0.5, u) * (1 - smooth(0.7, 1, u))); }
    if (S.name === 'kick') root.rotateX(-0.3 * w);           // lean back into the kick
    root.updateMatrixWorld(true);
    const f = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), r = new THREE.Vector3(-f.z, 0, f.x), up = UP;
    const at = (bone, a, b, c) => { const o = bone.getWorldPosition(new THREE.Vector3()); return o.addScaledVector(r, a).addScaledVector(up, b).addScaledVector(f, c); };
    const lUA = arm.limbs.lArm?.u, rTh = arm.limbs.rLeg?.u;
    if (S.name === 'slap') {
      const k = smooth(0.3, 0.52, u);   // big open-hand wind-up high and wide, then a fast sweep across at face height
      arm.limb('rArm', at(arm.ua, 0.7 - 1.25 * k, 0.32 - 0.12 * k, -0.15 + 0.75 * k), w);
      if (lUA) arm.limb('lArm', at(lUA, -0.2, -0.3, 0.15), w * 0.6);
    } else if (S.name === 'punch') {
      const k = smooth(0.25, 0.45, u);   // guard up, then a straight jab with the right
      arm.limb('rArm', at(arm.ua, 0.05 - 0.1 * k, 0.05 + 0.02 * k, 0.15 + 0.6 * k), w);
      if (lUA) arm.limb('lArm', at(lUA, 0.12, 0.12, 0.3), w * 0.9);
    } else if (S.name === 'kick' && rTh) {
      const k = smooth(0.15, 0.45, u);   // quick snap kick forward and up to hip height
      arm.limb('rLeg', at(rTh, 0.05, -0.65 + 0.5 * k, 0.1 + 0.8 * k), w, false);
      if (lUA) arm.limb('lArm', at(lUA, -0.6, 0.05, -0.1), w * 0.7);
      arm.limb('rArm', at(arm.ua, 0.55, -0.05, -0.15), w * 0.7);
    }
  }
  const aimPoint = new THREE.Vector3(), camDir = new THREE.Vector3();
  function update(dt, input = {}) {
    if (pendingShot) flushShot();
    updateFX(dt);
    const p = ctx.getPlayer();
    const onFoot = !!ctx.isOnFoot?.();
    ensurePlayerArm();
    const armed = state.enabled && onFoot;
    // holster: the pistol only shows while aiming, within ~6 s of firing/striking, or near an active fight (40 m)
    sinceAction += dt;
    const nearFight = [...encounters.values()].some(e => !e.cleared && e.npcs.some(n => n.mode !== 'gone' && n.mode !== 'down' && Math.hypot(n.root.position.x - p.x, n.root.position.z - p.z) < 40));
    const drawn = armed && !!pArm && (!!input.aim || fHeld || sinceAction < state.assist.holsterAfter || nearFight);
    if (drawn && !pGun.visible) drawT = 0;            // quick draw flourish
    pGun.visible = drawn; state.holstered = !drawn;
    cooldown -= dt; playerInvuln -= dt;
    // damage heat recovers fast (fully gone ~2.5 s after the last graze); it only tints the screen edges
    state.damage = Math.max(0, state.damage - dt * (playerInvuln > -0.6 ? 0.15 : 0.55));
    state.shake = Math.max(0, state.shake - dt * 3.5);
    hurt.style.opacity = (state.enabled ? Math.min(1, state.damage * 1.15) : 0).toFixed(3);
    const wantsAim = armed && !!input.aim;
    // F quick-shoot: no right click; she turns to the nearest target in front (rivals first) and fires
    const quick = armed && !wantsAim && (fHeld || fTap > 0);
    if (quick) {
      let best = null, bs = Infinity; const fx = Math.cos(p.heading), fz = -Math.sin(p.heading);
      const cands = state.npcs.filter(n => n.mode !== 'down' && n.mode !== 'gone').map(n => ({ x: n.root.position.x, z: n.root.position.z, w: 0.5 }));
      const ex = ctx.extraAimTargets?.(); if (ex) for (const t of ex) cands.push({ x: t.x, z: t.z, w: 1 });
      for (const c of cands) { const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz); if (d > 32 || d < 0.3) continue; const cos = (dx * fx + dz * fz) / d; if (cos < Math.cos(80 * PI / 180)) continue; const sc = d * c.w * (1.8 - cos); if (sc < bs) { bs = sc; best = c; } }
      if (best) p.heading = lerpAngle(p.heading, Math.atan2(-(best.z - p.z), best.x - p.x), 1 - Math.exp(-22 * dt));
      sinceAction = 0;
    }
    input = { ...input, fire: !!input.fire || (wantsAim && fHeld) || quick };
    if (!armed) { tapT = 0; qT = 0; fTap = 0; } else { tapT -= dt; qT -= dt; fTap -= dt; }
    // aiming (right mouse) → gun; clicking / Q without aiming → melee strike combo
    const wantsFire = armed && (wantsAim || quick) && (!!input.fire || tapT > 0);
    const meleeReq = armed && !wantsAim && !quick && (tapT > 0 || qT > 0 || (!!input.fire && !melee.active && melee.window > 0.45));
    const which = qT > 0 ? moveReq : -1;
    if (meleeReq) { tapT = 0; qT = 0; moveReq = -1; }
    if (armed) updateMelee(dt, p, meleeReq, which); else melee.active = false;
    aimHold = 0;
    const target = wantsAim || (armed && aimHold > 0) ? 1 : 0;
    state.aiming = wantsAim; state.quickFire = quick;
    state.aimWeight += (target - state.aimWeight) * (1 - Math.exp(-(target ? 16 : 8) * dt));
    state.aimCam.weight += ((wantsAim ? 1 : 0) - state.aimCam.weight) * (1 - Math.exp(-10 * dt));
    spread = Math.max(0, spread - dt * 3) + Math.min(0.5, Math.hypot(input.mouseDX || 0, input.mouseDY || 0) * 0.002);
    const engaged = state.npcs.some(n => n.mode !== 'gone' && n.mode !== 'down' && n.enc.triggered);
    state.engaged = engaged;

    // ---- base aim ray. Over-the-shoulder: from the camera through the screen centre.
    // Hip (the chase camera looks down at her): straight ahead from her chest along her heading.
    const shoulderAim = state.aimCam.weight > 0.5;
    const chestO = new THREE.Vector3(p.x, 1.4, p.z);
    let start, baseDir;
    if (shoulderAim) {
      camera.getWorldDirection(camDir);
      const toP = tmp.a.copy(chestO).sub(camera.position);
      start = camera.position.clone().addScaledVector(camDir, Math.max(0, toP.dot(camDir)) + 0.3);
      baseDir = camDir.clone();
    } else {
      start = chestO.clone(); baseDir = new THREE.Vector3(Math.cos(p.heading), 0, -Math.sin(p.heading));
    }
    // ---- soft lock-on: the live rival nearest the aim direction (by angle) inside the assist cone, with a clear line
    const cone = (shoulderAim ? state.assist.aimCone : state.assist.hipCone) * PI / 180;
    let lock = null, best = cone, lockY = 1.2, lockRival = false;
    const lockPos = new THREE.Vector3();
    const consider = (x, z, ys, coneMul, ref, rival) => {
      const c = new THREE.Vector3(x, ys[0], z);
      const v = c.clone().sub(start), L = v.length(); if (L > 45 || L < 0.5) return;
      const score = v.divideScalar(L).angleTo(baseDir) / coneMul - Math.min(0.02, 0.4 / L);   // nearer targets win ties
      if (score >= best) return;
      // chest first; if behind low cover, the shoulders/head that peek over it
      for (const y of ys) { c.y = y; if (losClear(start, c)) { best = score; lock = ref; lockY = y; lockRival = rival; lockPos.set(x, y, z); return; } }
    };
    if (armed && (wantsAim || aimHold > 0 || wantsFire)) {
      for (const n of state.npcs) if (n.mode !== 'down' && n.mode !== 'gone') consider(n.root.position.x, n.root.position.z, [1.2, 1.5, 1.7], 1, n, true);
      // ambient pedestrians / drivers: lighter magnetism (half the cone), never a view pull
      const extras = ctx.extraAimTargets?.();
      if (extras) for (const t of extras) consider(t.x, t.z, [t.y ?? 1.2], state.assist.extraConeMul, t, false);
    }
    state.lockTarget = lock;
    let aimDir = baseDir;
    if (lock) {
      aimDir = lockPos.clone().sub(start).normalize();
      if (wantsAim && lockRival) { // gentle pull of the view toward a locked rival (main.js's camera follows player.heading)
        const want = Math.atan2(-(lockPos.z - camera.position.z), lockPos.x - camera.position.x);
        p.heading = lerpAngle(p.heading, want, 1 - Math.exp(-state.assist.pull * dt));
      }
    }
    const res = castRay(start, aimDir, 140, { extra: true });
    aimPoint.copy(res.point);
    state.lastAim = res;

    // crosshair: centred while shoulder-aiming; otherwise it follows the projected aim point, and it glides onto a locked rival
    const showCross = armed && (wantsAim || aimHold > 0);
    cross.classList.toggle('on', showCross);
    cross.classList.toggle('lock', !!lock);
    if (showCross) {
      let sx = 0, sy = 0;
      if (lock || !shoulderAim) {
        const pr = (lock ? lockPos.clone() : aimPoint.clone()).project(camera);
        if (pr.z < 1) { sx = pr.x * innerWidth / 2; sy = -pr.y * innerHeight / 2; }
      }
      const k = 1 - Math.exp(-18 * dt); crossX += (sx - crossX) * k; crossY += (sy - crossY) * k;
      cross.style.transform = `translate(${crossX.toFixed(1)}px, ${crossY.toFixed(1)}px)`;
    }
    const gap = 4 + spread * 10 + (wantsAim ? 0 : 3) - (lock ? 2 : 0);
    cross.style.setProperty('--g', gap.toFixed(1) + 'px');

    if (wantsFire) sinceAction = 0;
    if (wantsFire && cooldown <= 0) {
      cooldown = 0.18; state.shots++; tapT = 0;
      const d = aimDir.clone();
      const jitter = lock ? (wantsAim ? 0.003 : 0.008) : (wantsAim ? 0.004 : 0.014) + spread * 0.02;
      d.x += (Math.random() - 0.5) * jitter; d.y += (Math.random() - 0.5) * jitter; d.z += (Math.random() - 0.5) * jitter; d.normalize();
      const shot = castRay(start, d, 140, { extra: true });
      pendingShot = shot; pendingShot.dir = d;
      state.lastAim = shot;                               // main.js hit hooks read the actual shot point
      sfx.shot();
      if (shot.npc) hitNpc(shot.npc, shot.point, d);
      else if (shot.kind === 'extra') {          // pedestrian / car from life.js: it owns the (gore-free) reaction
        state.hits++; sfx.hitNpc();
        burst(shot.point, 12, { color: [3.4, 2.6, 1.3], speed: 2.4, normal: d.clone().negate(), life: 0.28 });
        hitMarker.classList.add('on'); setTimeout(() => hitMarker.classList.remove('on'), 90);
        try { ctx.onExtraHit?.({ ...shot.extra, point: shot.point, dir: d.clone() }); } catch (e) { console.warn('[combat] onExtraHit', e); }
      }
      else if (shot.kind !== 'none') sfx.ping();
      state.lastHit = shot.npc ? 'npc' : shot.kind === 'extra' ? (shot.extra.kind || 'extra') : shot.kind;
    }
    // warm light hovering over the active fight
    const fight = [...encounters.values()].find(e => e.triggered && !e.cleared);
    if (fight) {
      const live = fight.npcs.filter(n => n.mode !== 'gone' && n.mode !== 'down');
      if (live.length) {
        let cx = 0, cz = 0; for (const n of live) { cx += n.root.position.x; cz += n.root.position.z; } cx /= live.length; cz /= live.length;
        if (encLight.intensity < 0.5) encLight.position.set(cx, 5, cz);
        else { encLight.position.x += (cx - encLight.position.x) * Math.min(1, dt); encLight.position.z += (cz - encLight.position.z) * Math.min(1, dt); }
      }
    }
    encLight.intensity += ((fight && state.enabled ? state.assist.fightLight ?? 45 : 0) - encLight.intensity) * (1 - Math.exp(-2 * dt));
    updateNpcs(dt, p, onFoot);
  }
  function flushShot() {
    const s = pendingShot; pendingShot = null;
    pGun.updateMatrixWorld(true);
    const muzzle = pGun.localToWorld(pGun.userData.muzzle.clone());
    tracer(muzzle, s.point, new THREE.Color(4, 3, 1.4), 0.014, 0.1);
    flashT = 0.06; flashLight.position.copy(muzzle); flashSprite.position.copy(muzzle); flashSprite.scale.setScalar(0.35 + Math.random() * 0.15); flashSprite.material.rotation = Math.random() * PI;
    burst(muzzle, 5, { color: [3.5, 2.6, 1.2], speed: 1.5, up: 0.6, life: 0.1, grav: 0 });
    if (s.kind === 'wall' || s.kind === 'ground') { burst(s.point, 12, { color: [3.2, 2.4, 1.2], speed: 3, normal: s.normal, life: 0.35 }); puff(tmp.a.copy(s.point).addScaledVector(s.normal, 0.05), 0xcfc2b0, 0.45); }
  }
  function postAnimate(dt = 1 / 60) {
    const arm = ensurePlayerArm();
    if (arm && pGun.visible) {
      arm.grip(1);
      if (state.aimWeight > 0.001) arm.aim(aimPoint, ease(clamp01(state.aimWeight)), 0.08);
    }
    if (arm && melee.active) poseMelee(arm);
    if (pGun.visible && pGun.userData.baseQ) { // draw flourish: the gun twirls once into the hand and scales up
      drawT = Math.min(1, drawT + dt / 0.28); const e = ease(drawT);
      pGun.quaternion.copy(pGun.userData.baseQ).multiply(tmp.q2.setFromAxisAngle(tmp.c.set(1, 0, 0), (1 - e) * 2 * PI));
      pGun.scale.copy(pGun.userData.baseS).multiplyScalar(0.35 + 0.65 * e);
    }
    if (arm && flinchT > 0 && arm.spine) { // brief flinch away from the graze
      flinchT -= Math.min(dt, 0.1); const k = Math.sin(clamp01(1 - flinchT / 0.35) * PI);
      arm.spine.rotateZ(0.16 * k); arm.spine.rotateX(0.12 * k * flinchSide);
      if (arm.head) arm.head.rotateX(0.18 * k * flinchSide);
      arm.spine.updateMatrixWorld(true);
    }
    if (pendingShot) flushShot();
  }
  // ============================================================== aim camera helper
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), camQ = new THREE.Quaternion(), mtx = new THREE.Matrix4();
  function applyAimCamera(dt, heading, pitch = 0) {
    const w = state.aimCam.weight;
    if (w >= 0.002) aimCamera(w, heading, pitch);
    if (state.shake > 0.001) { // short, small screen shake on a graze
      const s = state.shake * state.shake, t = performance.now() * 0.001;
      camera.position.x += Math.sin(t * 71) * 0.04 * s; camera.position.y += Math.sin(t * 89 + 1) * 0.035 * s;
      camera.rotateZ(Math.sin(t * 57 + 2) * 0.012 * s); camera.rotateX(Math.sin(t * 63) * 0.01 * s);
    }
  }
  function aimCamera(w, heading, pitch) {
    const p = ctx.getPlayer(), A = state.aimCam;
    const fx = Math.cos(heading), fz = -Math.sin(heading), rx = -fz, rz = fx;
    const pv = THREE.MathUtils.clamp(-pitch * 0.9 - (A.tilt ?? 0.035), -0.55, 0.45); // slight default down-tilt: crosshair meets chest height ~15 m out
    const pivot = tmp.a.set(p.x, 1.5 + A.offsetUp, p.z);
    camPos.set(p.x - fx * A.distance + rx * A.offsetRight, 1.5 + A.offsetUp + Math.max(0, Math.sin(-pv) - 0.035) * 0.6, p.z - fz * A.distance + rz * A.offsetRight);
    // pull in if a wall is in the way
    for (let i = 1; i <= 10; i++) { const t = i / 10; const x = pivot.x + (camPos.x - pivot.x) * t, z = pivot.z + (camPos.z - pivot.z) * t; if (blocked(x, z, 0.25)) { camPos.lerpVectors(pivot, camPos, (i - 1) / 10); break; } }
    camLook.set(camPos.x + fx * Math.cos(pv) * A.lookAhead, camPos.y + Math.sin(pv) * A.lookAhead, camPos.z + fz * Math.cos(pv) * A.lookAhead);
    mtx.lookAt(camPos, camLook, UP); camQ.setFromRotationMatrix(mtx);
    const k = ease(w);
    camera.position.lerp(camPos, k);
    camera.quaternion.slerp(camQ, k);
    camera.fov += (A.fov - camera.fov) * k; camera.updateProjectionMatrix();
  }
  function setEnabled(v) {
    state.enabled = !!v;
    if (!v) { pGun.visible = false; tapT = 0; encLight.intensity = 0; cross.classList.remove('on'); hurt.style.opacity = '0'; state.aimWeight = 0; state.aimCam.weight = 0; }
  }
  function clearAll() { for (const n of state.npcs) { scene.remove(n.root); n.mats.forEach(m => m.dispose()); } state.npcs.length = 0; encounters.clear(); }

  return { update, postAnimate, applyAimCamera, spawnEncounter, setEnabled, clearAll, state, ready, gun: pGun, encounters, raycast: castRay };
}
