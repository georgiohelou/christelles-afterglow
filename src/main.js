import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { stepVehicle, DEFAULT_VEHICLE } from './vehiclePhysics.js';
import { stepVehicle2, DEFAULT_VEHICLE2, VEHICLE2_PRESETS, bodyMotion, cameraHints } from './drive.js';
import { buildWorld, makeSky, LAYOUT, glowSprite } from './world.js';
import { makeAvatar, animateAvatar as animateToy } from './avatar.js';
import { loadChristelle2 as loadChristelle } from './christelle2.js';
import { makeCarModel } from './cars.js';
import { makeRealCar, loadGLB, normalise } from './realCars.js';
import { buildRooftop, Fireworks } from './fx.js';
import { buildRooftop2 } from './rooftop2.js';
import { buildMarina } from './marina.js';
import { createPostFX, applyLightingPreset } from './postfx.js';
import { buildSkyline } from './skyline.js';
import { buildBeirut } from './beirut.js';
import { createMissionEngine } from './missions.js';
import { batchStatic, moveToDetailLayer } from './batch.js';
import { createBoats } from './boats.js';
import { createHeli } from './heli.js';
import { createLife } from './life.js';
import { createGaelle, GAELLE_FINALE_OFFSET } from './gaelle.js';
import { createGroundMaterials, buildRoadDetails, applyToWorld, DEFAULT_LAYOUT } from './ground.js';
import { createCombat } from './combat.js';
import { STORY, fillAll } from './story.js';
import { PERSONAL } from './personal.js';
const S = fillAll(STORY, PERSONAL);

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const TEST = params.has('test');
const ENCOUNTERS = !params.has('noshoot');
const USE_MISSIONS = !params.has('classic');
const npcCars = [];
let cameraOverride = null, inputLocked = false, missionBlips = [], missionMarker = null, engine = null;

// ---------------- renderer / post ----------------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
const QUALITY = params.get('q') || 'auto';
let DPR = Math.min(devicePixelRatio || 1, QUALITY === 'low' ? 0.85 : 1.25);
// loading progress (every GLTF/texture/HDR load goes through the default manager)
THREE.DefaultLoadingManager.onProgress = (url, done, total) => { const el = document.getElementById('loading-bar'); if (el) el.style.width = Math.round(done / Math.max(total, 1) * 100) + '%'; };
renderer.setPixelRatio(DPR);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = Number(params.get('exp') ?? 0.92);
$('game').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x47204f, 0.0024);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 2200);

const fx = createPostFX({ THREE, renderer, scene, camera,
  sizes: { width: innerWidth, height: innerHeight },
  options: {
    quality: params.get('q') === 'high' ? 'high' : 'medium',
    autoQuality: params.get('q') === 'high',
    bloomStrength: Number(params.get('bloom') ?? 0.34),
    bloomThreshold: Number(params.get('bth') ?? 1.1),
    fogOptions: { sunDir: LAYOUT.sunDir },
  } });
const composer = fx.composer;
const bloom = fx.passes?.bloom || { strength: 0, enabled: true, setSize() {} };
const grade = { uniforms: { uTime: { value: 0 }, uAspect: { value: 1 } }, enabled: true };

// ---------------- sky + environment lighting ----------------
// Photographic HDR sunset (Poly Haven "The Sky Is On Fire", CC0) for sky, reflections and image-based light.
const sky = makeSky(); scene.add(sky);           // procedural fallback until the HDR arrives
const HDR_ROT = Number(params.get('rot') ?? (0.658 - Math.atan2(LAYOUT.sunDir.z, LAYOUT.sunDir.x) - 0.45));   // puts the photographed sun over the bay, along LAYOUT.sunDir
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(1500, 64, 32), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { tSky: { value: null }, uRot: { value: HDR_ROT }, uExposure: { value: Number(params.get('sky') ?? 0.25) } },
  vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize((modelMatrix*vec4(position,1.0)).xyz - cameraPosition); gl_Position = projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tSky; uniform float uRot; uniform float uExposure; varying vec3 vDir;
    void main(){
      vec3 d = normalize(vDir);
      float h = d.y;
      float ang = atan(d.z, d.x) + uRot;
      float hs = max(h - 0.075, 0.002);  // lift the photographed sun clear of the far shore
      vec2 uv = vec2(fract(ang / 6.2831853 + 0.5), asin(clamp(hs, -1.0, 1.0)) / 3.1415927 + 0.5);
      vec3 c = texture2D(tSky, uv).rgb;
      float sunL = max(max(c.r, c.g), c.b); c = c / max(1.0, sunL / 5.0);
      // grade the photographed sunset toward rose-violet: warm near the horizon, magenta-violet overhead
      vec3 low = vec3(1.05, 0.72, 0.86), high = vec3(0.78, 0.48, 1.05);
      c *= mix(low, high, smoothstep(0.02, 0.45, h));
      c += vec3(0.08, 0.01, 0.1) * smoothstep(0.1, 0.8, h);
      c = max(c, mix(vec3(0.55, 0.30, 0.62), vec3(0.30, 0.16, 0.46), smoothstep(0.0, 0.6, h)) * 1.4);   // dusk floor away from the sun
      c += vec3(0.95, 0.38, 0.62) * exp(-max(h, 0.0) * 18.0) * 0.55;                                  // pink band all round the horizon
      if (h < 0.0) c = mix(c, vec3(0.25, 0.08, 0.2), smoothstep(0.0, -0.05, h));
      gl_FragColor = vec4(c * uExposure, 1.0);
    }`,
}));
skyDome.frustumCulled = false; skyDome.renderOrder = -10;
new RGBELoader().load('./assets/hdri/sky_2k.hdr', tex => {
  skyDome.material.uniforms.tSky.value = tex;
  scene.add(skyDome); scene.remove(sky);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  window.__hdrTex = tex;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(tex).texture; scene.environmentIntensity = Number(params.get('env') ?? 0.38);
  scene.environmentRotation.set(0, -HDR_ROT, 0);
  pmrem.dispose();
  window.__hdrReady = true;
  window.__boostEnv = root => root.traverse(o => { if (o.isMesh && o.material) for (const m of [].concat(o.material)) if (m.isMeshStandardMaterial) { m.envMap = scene.environment; m.envMapIntensity = m.isMeshPhysicalMaterial ? 1.3 : 0.8; m.needsUpdate = true; } });
  try { for (const c of cars) window.__boostEnv(c.mesh); window.__boostEnv(rig.root); } catch (e) { /* cars/rig not built yet: they boost themselves on creation */ }
});
// WebGL context loss recovery: three.js restores the context and re-uploads buffers and textures, but the PMREM
// environment (rendered on the GPU) comes back empty and the post-FX targets need reallocating.
renderer.domElement.addEventListener('webglcontextrestored', () => {
  console.warn('[afterglow] WebGL context restored: rebuilding environment and post-FX targets');
  setTimeout(() => {
    try {
      if (window.__hdrTex) {
        const old = scene.environment;
        const pmrem = new THREE.PMREMGenerator(renderer);
        const env = pmrem.fromEquirectangular(window.__hdrTex).texture; pmrem.dispose();
        scene.environment = env;
        scene.traverse(o => { if (o.material) for (const m of [].concat(o.material)) if (m.envMap === old) { m.envMap = env; m.needsUpdate = true; } });
      }
      fx.setSize(innerWidth - 1, innerHeight); fx.setSize(innerWidth, innerHeight);
    } catch (e) { console.warn('[afterglow] context restore failed', e); }
  }, 50);
});
const hemi = new THREE.HemisphereLight(0xc99ae6, 0x140818, 0.4); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xff9f86, 2.1);
sun.castShadow = true;
sun.shadow.mapSize.set(QUALITY === 'low' ? 1024 : 2048, QUALITY === 'low' ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 400 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const rim = new THREE.DirectionalLight(0x7fb8ff, 0.5); rim.position.set(80, 40, 120); scene.add(rim);
applyLightingPreset({ THREE, renderer, sun, hemi, rim, quality: fx.params.quality });
hemi.intensity = Number(params.get('hemi') ?? 0.8);
hemi.groundColor.set(0x4a2840);
// camera fill: a soft rose light from behind the camera, like a cinematographer's fill, so backlit cars and Christelle keep their colour
const fill = new THREE.DirectionalLight(0xffd2e4, Number(params.get('fill') ?? 0.9)); scene.add(fill, fill.target);   // more sky fill so objects in sunset shadow keep their colour

const USE_BEIRUT = !params.has('classiccity');
window.__stage?.('building the bay');
const world = buildWorld(scene, { beirut: USE_BEIRUT });
const beirut = USE_BEIRUT ? buildBeirut(scene, { solids: world.solids, roadsX: LAYOUT.roadsX, roadsZ: LAYOUT.roadsZ, hotel: world.hotel, park: world.park, mountains: false }) : null;
window.__stage?.('decorating the rooftop');
const rooftop = await buildRooftop2(scene, world.hotel).catch(e => { console.warn('rooftop2 failed, using classic', e); return buildRooftop(scene, world.hotel); });
{ const pl = []; scene.traverse(o => { if (o.isLight && o.userData.persistLight) pl.push(o); }); for (const l of pl) scene.attach(l); }   // fixed light count
window.__stage?.('planting the marina');
await buildMarina(scene, world);
const ground = createGroundMaterials(THREE, renderer, { wetness: 0.95, puddles: 0.72 });
{ const gs = applyToWorld(scene, ground, { reflector: world.water }); console.info('[ground]', JSON.stringify(gs || {})); }
buildRoadDetails(scene, DEFAULT_LAYOUT, ground);
const skyline = buildSkyline(scene, { sunDir: LAYOUT.sunDir, shoreZ: -330 });
// ---- performance: cheap dressing off the reflection/shadow passes, then merge static meshes ----
camera.layers.enable(2);
moveToDetailLayer(scene.children.filter(o => o.isSprite || (o.isMesh && o.material && o.material.blending === THREE.AdditiveBlending && !o.material.isShaderMaterial)));
if (!params.has('nobatch')) { const bs = batchStatic(scene); console.info('[perf] batched', bs.before, 'meshes into', bs.after); }
// tone the IBL down on large surfaces so the night stays deep
scene.traverse(o => { if (o.isMesh && o.material && o.material.isMeshStandardMaterial && !o.material.isMeshPhysicalMaterial) o.material.envMapIntensity = Math.min(o.material.envMapIntensity ?? 1, 0.45); });

// ---------------- wet streets: additive puddle reflections reusing the bay's mirror ----------------
camera.layers.enable(1);
const wet = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
  let seed = 9; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.fillStyle = '#2a2a2a'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 40; i++) { const x = r() * 512, y = r() * 512, rad = 20 + r() * 70; const grd = g.createRadialGradient(x, y, 0, x, y, rad); grd.addColorStop(0, 'rgba(255,255,255,0.95)'); grd.addColorStop(0.65, 'rgba(255,255,255,0.7)'); grd.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = grd; g.beginPath(); g.ellipse(x, y, rad * (0.7 + r()), rad * 0.45, r() * 3, 0, Math.PI * 2); g.fill(); }
  const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  const texMat = new THREE.Matrix4();
  const m = new THREE.Mesh(new THREE.PlaneGeometry(400, 260), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { tDiffuse: { value: world.water.getRenderTarget().texture }, uTexMat: { value: texMat }, tPuddle: { value: tex }, uTime: { value: 0 } },
    vertexShader: 'uniform mat4 uTexMat; varying vec4 vUv; varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; vUv = uTexMat*vec4(vW.x, -0.35, vW.z, 1.0); gl_Position = projectionMatrix*viewMatrix*w; }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform sampler2D tPuddle; uniform float uTime; varying vec4 vUv; varying vec3 vW;
      void main(){
        if (vW.z < -52.8) discard;
        float puddle = texture2D(tPuddle, vW.xz / 46.0).r;
        float sheen = 0.35 + 0.65 * smoothstep(0.25, 0.8, puddle);
        vec4 uv = vUv;
        float rip = sin(vW.x*1.7 + uTime*0.8) * cos(vW.z*1.3 - uTime*0.6);
        uv.x += rip * 0.0025 * (1.0 - puddle) * uv.w;
        vec3 refl = texture2DProj(tDiffuse, uv).rgb;
        vec3 V = normalize(cameraPosition - vW);
        float fres = 0.05 + 0.95 * pow(1.0 - clamp(V.y, 0.0, 1.0), 5.0);
        float lum = dot(refl, vec3(0.3, 0.55, 0.15));
        // keep bright neon & lamps, mute the broad sky so the street stays dark
        vec3 col = refl * mix(0.16, 1.1, smoothstep(0.6, 2.0, lum));
        gl_FragColor = vec4(col * sheen * (0.3 + 0.9 * fres), 1.0);
      }`,
  }));
  m.rotation.x = -Math.PI / 2; m.position.set(0, 0.075, 72); m.layers.set(1); m.renderOrder = 2;
  m.onBeforeRender = () => { texMat.multiplyMatrices(world.water.material.uniforms.textureMatrix.value, new THREE.Matrix4().copy(world.water.matrixWorld).invert()); };
  scene.add(m);
  return m;
})();
wet.visible = false;   // ground.js now does softer, roughness-blurred puddle reflections from the bay mirror

// ---------------- avatar ----------------
let rig = makeAvatar();
window.__stage?.('dressing Christelle');
try { rig = await loadChristelle(); } catch (e) { console.warn('realistic avatar failed, using stylized fallback', e); }
scene.add(rig.root);
if (window.__boostEnv) window.__boostEnv(rig.root);
function animateAvatar(r, dt, speed, pose) { if (r.real) r.update(dt, pose === 'walk' ? Math.max(speed, 1.2) : speed); else animateToy(r, dt, speed, pose); }
const player = { x: -63.5, z: -45.9, y: 0, heading: 0, speed: 0, jy: 0, jv: 0 };
const combat = createCombat({
  scene, camera, THREE,
  getPlayer: () => player,
  getRig: () => rig,
  isOnFoot: () => mode === 'play' && !activeCar && !boats.isDriving(),
  blocked: (x, z, r) => blocked(x, z, r),
  solids: () => world.solids,
  isMuted: () => $('sound').textContent === 'SOUND OFF',
  toast: t => toast(t),
  message: (t, title) => message(t, title),
  // ambient NPCs (life.js): shootable / strikeable, reactions are comedic knockdowns (no gore)
  extraHitTest: (o, d, m) => (typeof life !== 'undefined' && life?.hitTest) ? life.hitTest(o, d, m) : null,
  extraMelee: (o, f, r, a) => (typeof life !== 'undefined' && life?.meleeTest) ? life.meleeTest(o, f, r, a) : [],
  extraAimTargets: () => (typeof life !== 'undefined' && life?.aimTargets) ? life.aimTargets() : [],
  onExtraHit: hit => { if (typeof life !== 'undefined' && life?.onShot) life.onShot(hit); },
});
combat.setEnabled(false);
const combatInput = { aim: false, fire: false, mouseDX: 0, mouseDY: 0 };

const keyLight = new THREE.SpotLight(0xffe6d6, 14, 14, 0.5, 0.9, 1.4);
scene.add(keyLight, keyLight.target);
// ---------------- cars ----------------
const CAR_DEFS = [
  { name: 'MARINA GT', kind: 'sport', model: 'marina_gt', color: 0xd0187a, x: -60.2, z: -42.6, heading: 0, opts: { underglow: 0xff4fbf }, cfg: { enginePower: 16, maxSpeed: 50 } },
  { name: 'SOLSTICE', kind: 'cabrio', model: 'riviera_s', color: 0xd9bf92, x: -106.8, z: 20, heading: Math.PI / 2, opts: { goldRims: true }, cfg: { enginePower: 13, maxSpeed: 44, turnRate: 2.9 } },
  { name: 'NOCTURNE S', kind: 'sport', model: 'nocturne', color: 0x1b1f3a, x: 4.4, z: 14, heading: Math.PI / 2, opts: {}, cfg: { enginePower: 18, maxSpeed: 55 } },
  { name: 'PEARL GT', kind: 'tourer', model: 'byblos_limousine', color: 0xf1ece4, x: 12, z: 104.4, heading: 0, opts: { goldRims: true }, cfg: { enginePower: 12, maxSpeed: 42, turnRate: 2.45 } },
];
window.__stage?.('polishing the cars');
const carMeshes = await Promise.all(CAR_DEFS.map(d => makeRealCar(d.model, d.color).catch(e => { console.warn('car model failed', e); return makeCarModel(d.kind, d.color, d.opts); })));
const cars = CAR_DEFS.map((d, i) => {
  const mesh = carMeshes[i];
  scene.add(mesh);
  const car = { ...d, mesh, cfg: { ...DEFAULT_VEHICLE2, ...(VEHICLE2_PRESETS[d.name] || {}) }, state: { x: d.x, z: d.z, heading: d.heading, vx: 0, vz: 0 }, wheelSpin: 0 };
  placeCar(car);
  return car;
});
const headlight = new THREE.SpotLight(0xfff0dd, 0, 45, 0.5, 0.6, 1.2);
scene.add(headlight, headlight.target);
function placeCar(car) {
  const m = car.cfg ? bodyMotion(car.state, car.cfg) : { pitch: 0, roll: 0, yawOffset: 0, lift: 0 };
  car.mesh.rotation.order = 'YXZ';
  car.mesh.position.set(car.state.x, m.lift || 0, car.state.z);
  car.mesh.rotation.set(-(m.pitch || 0), car.state.heading + Math.PI / 2 + (m.yawOffset || 0), m.roll || 0);
}

// ---------------- mission ----------------
const SIGNAL_POS = [[-10, -30], [28, 100], [82.5, -27]];
const route = S.signals.map((g, i) => ({ x: SIGNAL_POS[i][0], z: SIGNAL_POS[i][1], title: g.messageTitle, toast: g.toast, copy: '“' + g.message + '”', ambient: g.ambient }));
const MISSION_UI = S.signals.map(g => ({ title: g.title, copy: g.copy, count: g.count }));
// subtitles (opening captions, finale lines)
const subEl = document.createElement('div'); subEl.id = 'subs'; document.body.appendChild(subEl);
let subTimer = 0;
function subtitle(text, hold = 3.4) { subEl.textContent = text; subEl.classList.add('show'); subTimer = hold; }
// title screen + finale card copy from the story
{
  const sub = document.querySelector('.intro-sub'); if (sub) sub.innerHTML = S.title.subtitle.join('<br />');
  const k = document.querySelector('.finale-kicker'); if (k) k.textContent = S.finale.card.kicker;
  const h = document.querySelector('.finale h2'); if (h) h.innerHTML = S.finale.card.headlineHTML.replace('birthday, ', 'birthday,<br />');
  const p = document.querySelector('.finale p'); if (p) p.innerHTML = S.finale.card.sub + '<br /><span class="signoff">' + S.finale.card.signoff + '</span>';
}
let stageT = 0, ambientIdx = 0;
let missionStage = 0;
const marker = new THREE.Group(); scene.add(marker);
{
  const ring = new THREE.Mesh(new THREE.RingGeometry(3.1, 3.5, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.8, 1.0), transparent: true, opacity: 0.95, side: THREE.DoubleSide, toneMapped: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.12; marker.add(ring);
  const inner = new THREE.Mesh(new THREE.CircleGeometry(3.1, 64), new THREE.MeshBasicMaterial({ color: 0xffb0dc, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending }));
  inner.rotation.x = -Math.PI / 2; inner.position.y = 0.1; marker.add(inner);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 1.6, 70, 32, 1, true), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'uniform float uTime; varying vec2 vUv; void main(){ float a=(1.0-vUv.y)*0.55+0.05; a*=0.75+0.25*sin(vUv.y*40.0-uTime*4.0); vec3 c=mix(vec3(1.0,0.8,0.45),vec3(1.0,0.35,0.75),vUv.y); gl_FragColor=vec4(c*0.9,a*(1.0-vUv.y)*0.55); }',
  }));
  beam.position.y = 35; marker.add(beam); marker.userData.beam = beam;
  const orb = glowSprite(0xffe2b0, 2.6, 0.8); orb.position.y = 4.2; marker.add(orb); marker.userData.orb = orb;
  const light = new THREE.PointLight(0xff9ad6, 30, 22, 1.6); light.position.y = 3; /* marker light not added (shader cost) */
}

// ---------------- state ----------------
let mode = 'intro';           // intro | play | finale
let activeCar = null;
let elapsed = 0, introT = 0, startT = -1, finaleT = -1;
let mouseYaw = 0, mousePitch = 0, mouseIdle = 9;
let camYaw = player.heading;
const keys = Object.create(null);
window.__stage?.('mooring the boats');
const boats = createBoats({ THREE, scene, camera, world, keys, toast: t => toast(t),
  getPlayer: () => player, getRig: () => rig,
  canStand: (x, z) => !blocked(x, z, 0.4) && !offMap(x, z),
  getCamFar: () => camFar,
  animateIdle: (r, dt) => animateAvatar(r, dt, 0, 'idle') });
const heli = createHeli({
  THREE, scene, camera, keys,
  solids: world.solids,
  getRig: () => rig, getPlayer: () => player,
  setPlayerVisible: v => { rig.root.visible = v; },
  isOnFoot: () => mode === 'play' && !activeCar && !boats.isDriving(),
  isAiming: () => !!combat?.state.aiming,
  hud: { toast: t => toast(t), subtitle: (t, h) => subtitle(t, h), setObjective: (title, copy) => { $('mission-title').textContent = title; $('mission-copy').textContent = copy; } },
  onStart: () => { marker.visible = false; },
  onLanded: () => { if (engine) engine.heliLanded(); else startFinale(); },
});
if (!USE_MISSIONS) heli.ready.then(() => heli.spawn(-20, 18, -75, 0));
let life = null;
const makeLife = () => params.has('nolife') ? null : createLife({
  THREE, scene, camera,
  getPlayer: () => player, getPlayerCar: () => activeCar, getCars: () => cars,
  blocked: (x, z, r) => blocked(x, z, r),
  roads: { roadsX: LAYOUT.roadsX, roadsZ: LAYOUT.roadsZ, marinaDriveZ: -44.4 },
  onEvent: (t, i) => { try { if (t === 'thud') audio.thud?.(0.5); else if (t === 'honk') audio.honk?.(); else audio[t]?.(i); } catch (e) {} },
  cafes: [[-37, -21.6, 0.2], [-29, -21.8, -0.3], [-21, -21.5, 0.1], [17, -21.7, 0.4], [25, -21.5, -0.2], [72, -22.0, 0.3]].map(([x, z, rot]) => ({ x, z, rot })),
});
// Gaelle: Christelle's best friend. Waits at Paloma Café until picked up, rides along, cheers on the roof.
const gaelle = createGaelle({ THREE, scene });
let passenger = null;
gaelle.ready.then(() => { window.__boostEnv?.(gaelle.root); if (!passenger && mode !== 'finale') { gaelle.standAt(27.5, -26.5, Math.PI / 2); gaelle.wave(true); } }).catch(e => console.warn('[gaelle]', e));
// feet on the real ground: raised walkable surfaces (promenade bands, pier, terraces, kerbs) are a few cm above 0
let raisedGround = null, gyT = 0, gyVal = 0, gyTarget = 0;
const gyRay = new THREE.Raycaster(); gyRay.firstHitOnly = true;
function groundYAt(x, z, dt) {
  if (!raisedGround) {
    raisedGround = []; const bb = new THREE.Box3();
    scene.traverse(o => { if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || !o.visible || o === rig.root) return; if (o.material && [].concat(o.material).some(m => m.transparent)) return; bb.setFromObject(o); if (bb.max.y > 0.04 && bb.max.y < 0.42 && bb.min.y > -0.6 && bb.max.y - bb.min.y < 0.6) raisedGround.push(o); });
  }
  if ((gyT -= dt) <= 0) {
    gyT = 0.08; gyRay.set(new THREE.Vector3(x, 0.8, z), new THREE.Vector3(0, -1, 0)); gyRay.far = 1.2;
    const h = gyRay.intersectObjects(raisedGround, false)[0];
    gyTarget = h ? THREE.MathUtils.clamp(h.point.y, 0, 0.4) : 0;
  }
  gyVal += (gyTarget - gyVal) * (1 - Math.exp(-14 * dt));
  return gyVal;
}
const isBike = c => !!c && (c.kind === 'scooter' || /scooter|moto|bike/i.test(c.model || ''));
// Gaelle, once she's with Christelle: rides along in cars, never on a motorcycle. Otherwise she follows on foot
// beside her, and if Christelle got far ahead (on a bike), she catches up out of sight and walks in next to her.
let gFollowT = 0;
function updateGaelleFollow(dt) {
  if (!passenger || mode !== 'play' || !gaelle.state || gaelle.state === 'hidden') return;
  const gs = { ...gaelle.position, mode: gaelle.state, car: gaelle.car }, seated = gs.mode === 'seated';
  if (activeCar && !isBike(activeCar)) {
    if (!seated || gs.car !== activeCar.mesh) { const gp = seated ? null : { x: gs.x, z: gs.z }; if (!gp || Math.hypot(gp.x - player.x, gp.z - player.z) < 30) gaelle.seatIn(activeCar); }
    return;
  }
  if (seated) { gaelle.exitCar(); gFollowT = 0.6; return; }       // Christelle got out (or onto a bike): Gaelle steps out too
  if ((gFollowT -= dt) > 0) return; gFollowT = 0.25;
  const h = activeCar ? activeCar.state.heading : player.heading, px = activeCar ? activeCar.state.x : player.x, pz = activeCar ? activeCar.state.z : player.z;
  const rx = Math.sin(h), rz = Math.cos(h), fx = Math.cos(h), fz = -Math.sin(h);
  let tx = px + rx * 1.3 - fx * 0.6, tz = pz + rz * 1.3 - fz * 0.6;   // just beside and a step behind her
  if (blocked(tx, tz, 0.35)) { tx = px - rx * 1.3 - fx * 0.6; tz = pz - rz * 1.3 - fz * 0.6; }
  const d = Math.hypot(tx - gs.x, tz - gs.z), moving = activeCar ? Math.hypot(activeCar.state.vx, activeCar.state.vz) > 1 : player.speed > 0.5;
  if (d > 45 && !moving) {   // far behind and Christelle has stopped: reappear behind her and walk up
    const bx = px - fx * 9 + rx * 1.5, bz = pz - fz * 9 + rz * 1.5;
    if (!blocked(bx, bz, 0.4)) { gaelle.standAt(bx, bz, h); gaelle.walkTo(tx, tz, () => gaelle.lookAt(px, pz), 2.2); }
    return;
  }
  if (d > 1.0) gaelle.walkTo(tx, tz, () => gaelle.lookAt(px, pz), d > 6 ? 2.6 : Math.max(1.3, Math.min(2.6, (activeCar ? 2.6 : player.speed) * 1.05)));
}
const fireworks = new Fireworks(scene, () => audio.pop());
const tmpV = new THREE.Vector3(), tmpL = new THREE.Vector3();

// ---------------- helpers ----------------
function blocked(x, z, r) {
  for (const b of world.solids) if (Math.abs(x - b.x) < b.hx + r && Math.abs(z - b.z) < b.hz + r) return true;
  return false;
}
function offMap(x, z) {
  const onPier = Math.abs(x - LAYOUT.pierX) < 4.2 && z > -86.5;
  if (z < -52.2 && !onPier) return true;
  return x < LAYOUT.bounds.minX || x > LAYOUT.bounds.maxX || z > LAYOUT.bounds.maxZ;
}
function carPoints(st, cfgLen = 1.55) { const fx = Math.cos(st.heading), fz = -Math.sin(st.heading); return [[st.x + fx * cfgLen, st.z + fz * cfgLen], [st.x, st.z], [st.x - fx * cfgLen, st.z - fz * cfgLen]]; }
function hitsCar(st, self) {
  const mine = carPoints(st);
  if (typeof life !== 'undefined' && life && life.hitsTraffic && self === activeCar && life.hitsTraffic(st)) return true;
  for (const c of cars.concat(npcCars)) {
    if (c === self) continue;
    for (const [ax, az] of mine) for (const [bx, bz] of carPoints(c.state)) if (Math.hypot(ax - bx, az - bz) < 2.05) return true;
  }
  return false;
}
function carBlocked(x, z, heading, self) {
  const st = { x, z, heading };
  for (const [px, pz] of carPoints(st, 1.7)) if (blocked(px, pz, 0.95) || offMap(px, pz)) return true;
  return hitsCar(st, self);
}
function nearestCar() {
  let best = null, dist = Infinity;
  for (const c of cars) { const d = Math.hypot(c.state.x - player.x, c.state.z - player.z); if (d < dist) { dist = d; best = c; } }
  return dist < 4.8 ? best : null;
}
const actorPos = () => (typeof heli !== 'undefined' && heli.isActive && heli.isActive() && heli.state !== 'landed' && heli.state !== 'idle') ? heli.position : activeCar ? activeCar.state : player;
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const clamp01 = t => Math.max(0, Math.min(1, t));
const lerpAngle = (a, b, k) => { let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; return a + d * k; };

// ---------------- UI ----------------
let toastTimer = 0, messageTimer = 0;
function toast(t) { $('toast').textContent = t; $('toast').classList.add('show'); toastTimer = 2.6; }
function message(t, title = 'INCOMING MESSAGE') { $('message-title').textContent = title; $('message-body').textContent = t; $('message').classList.add('show'); messageTimer = 6.5; }
function updateMissionUI() {
  const s = Math.min(missionStage, 2), ui = MISSION_UI[s];
  $('mission-title').textContent = missionStage < 3 ? ui.title : 'A night to remember';
  $('mission-copy').textContent = missionStage < 3 ? ui.copy : 'Hotel 04 · Rooftop';
  $('mission-count').textContent = missionStage < 3 ? ui.count : 'COMPLETE';
  $('mission-progress').style.width = (missionStage / 3 * 100) + '%';
  if (USE_MISSIONS) return;
  const r = route[missionStage];
  marker.visible = !!r && mode === 'play';
  if (r) marker.position.set(r.x, 0, r.z);
}
function curTarget() {
  if (USE_MISSIONS) return missionMarker ? { x: missionMarker.x, z: missionMarker.z, title: missionMarker.label || 'OBJECTIVE' } : null;
  return route[missionStage] || null;
}

// ---------------- audio ----------------
const audio = (() => {
  let ctx = null, master = null, engOsc = null, engGain = null, engFilter = null, engLfo = null, engNoiseF = null, engNoiseG = null, on = true;
  function init() {
    if (ctx) return;
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain(); master.gain.value = on ? 0.5 : 0; master.connect(ctx.destination);
      // warm pad
      const pad = ctx.createGain(); pad.gain.value = 0.045; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.connect(pad); pad.connect(master);
      [[130.81, 'sine', 0.5], [196.0, 'triangle', 0.18], [246.94, 'sine', 0.22], [329.63, 'sine', 0.12]].forEach(([f, type, g], i) => {
        const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = (i - 1.5) * 4;
        const gg = ctx.createGain(); gg.gain.value = g; o.connect(gg); gg.connect(lp); o.start();
        const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07 + i * 0.03; const lg = ctx.createGain(); lg.gain.value = g * 0.4; lfo.connect(lg); lg.connect(gg.gain); lfo.start();
      });
      // engine voice: low rumble + harmonics, soft saturation, combustion pulse, intake/road noise
      engGain = ctx.createGain(); engGain.gain.value = 0; engGain.connect(master);
      engFilter = ctx.createBiquadFilter(); engFilter.type = 'lowpass'; engFilter.frequency.value = 500; engFilter.Q.value = 0.7;
      const shaper = ctx.createWaveShaper(); { const n = 1024, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(x * 1.8) / Math.tanh(1.8); } shaper.curve = c; }
      const pulse = ctx.createGain(); pulse.gain.value = 0.75;
      shaper.connect(engFilter); engFilter.connect(pulse); pulse.connect(engGain);
      engOsc = [];
      for (const [mult, type, g, det] of [[0.5, 'triangle', 0.55, 0], [1, 'sawtooth', 0.22, 4], [1, 'sawtooth', 0.18, -5], [2, 'triangle', 0.1, 2]]) {
        const o = ctx.createOscillator(); o.type = type; o.detune.value = det; o.frequency.value = 40 * mult;
        const og = ctx.createGain(); og.gain.value = g; o.connect(og); og.connect(shaper); o.start(); engOsc.push([o, mult]);
      }
      engLfo = ctx.createOscillator(); engLfo.type = 'sine'; engLfo.frequency.value = 20;
      const lfoDepth = ctx.createGain(); lfoDepth.gain.value = 0.22; engLfo.connect(lfoDepth); lfoDepth.connect(pulse.gain); engLfo.start();
      const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), nd = nb.getChannelData(0); let last = 0; for (let i = 0; i < nd.length; i++) { last = last * 0.97 + (Math.random() * 2 - 1) * 0.03; nd[i] = last * 6; }
      const noise = ctx.createBufferSource(); noise.buffer = nb; noise.loop = true;
      engNoiseF = ctx.createBiquadFilter(); engNoiseF.type = 'bandpass'; engNoiseF.frequency.value = 500; engNoiseF.Q.value = 0.6;
      engNoiseG = ctx.createGain(); engNoiseG.gain.value = 0; noise.connect(engNoiseF); engNoiseF.connect(engNoiseG); engNoiseG.connect(master); noise.start();
    } catch (e) { ctx = null; }
  }
  function tone(f, t0, dur, vol = 0.12, type = 'sine') {
    if (!ctx) return; const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  return {
    init, ctx: () => ctx,
    toggle() { on = !on; if (master) master.gain.setTargetAtTime(on ? 0.5 : 0, ctx.currentTime, 0.1); return on; },
    engine(rpm, load, active) {
      if (!ctx || !engOsc) return; const t = ctx.currentTime;
      rpm = Math.max(0, Math.min(1.1, rpm || 0)); load = Math.max(0, Math.min(1, load || 0));
      const f = 46 + rpm * 150;                        // firing frequency: ~46 Hz idle burble → ~200 Hz near the limiter
      for (const [o, mult] of engOsc) o.frequency.setTargetAtTime(f * mult, t, 0.08);
      engLfo.frequency.setTargetAtTime(f * 0.5, t, 0.08);
      engFilter.frequency.setTargetAtTime(380 + rpm * 1500 * (0.45 + 0.55 * load), t, 0.1);
      engGain.gain.setTargetAtTime(active ? 0.05 + 0.035 * load + 0.025 * rpm : 0, t, 0.15);
      engNoiseF.frequency.setTargetAtTime(400 + rpm * 900, t, 0.1);
      engNoiseG.gain.setTargetAtTime(active ? 0.006 + 0.02 * rpm * (0.3 + 0.7 * load) : 0, t, 0.15);
    },
    chime() { if (!ctx) return; const n = ctx.currentTime; [659.25, 830.61, 987.77, 1318.5].forEach((f, i) => tone(f, n + i * 0.09, 0.9, 0.1)); },
    thud(k = 0.6) { if (!ctx) return; const n = ctx.currentTime; const len = ctx.sampleRate * 0.35, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4); const src = ctx.createBufferSource(); src.buffer = buf; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380; const g = ctx.createGain(); g.gain.value = 0.5 * k; src.connect(f); f.connect(g); g.connect(master); src.start(n); tone(62, n, 0.25, 0.25 * k, 'sine'); },
    door() { if (!ctx) return; const n = ctx.currentTime; tone(180, n, 0.12, 0.08, 'triangle'); tone(120, n + 0.05, 0.15, 0.06, 'triangle'); },
    pop() {
      if (!ctx) return; const n = ctx.currentTime;
      const len = ctx.sampleRate * 0.9, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
      const src = ctx.createBufferSource(); src.buffer = buf; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700 + Math.random() * 500;
      const g = ctx.createGain(); g.gain.value = 0.25; src.connect(f); f.connect(g); g.connect(master); src.start(n);
    },
    // "Happy Birthday to You" (public domain melody), music-box voice
    birthday() {
      if (!ctx) return; const n = ctx.currentTime + 0.1, b = 0.42;
      const G = 392, A = 440, B = 493.88, C = 523.25, D = 587.33, E = 659.25, F = 698.46, G5 = 783.99;
      const song = [[G, .75], [G, .25], [A, 1], [G, 1], [C, 1], [B, 2], [G, .75], [G, .25], [A, 1], [G, 1], [D, 1], [C, 2], [G, .75], [G, .25], [G5, 1], [E, 1], [C, 1], [B, 1], [A, 2], [F, .75], [F, .25], [E, 1], [C, 1], [D, 1], [C, 3]];
      let t = n; for (const [f, d] of song) { tone(f * 2, t, d * b * 1.6, 0.09); tone(f, t, d * b * 1.2, 0.05, 'triangle'); t += d * b; }
    },
  };
})();
$('sound').addEventListener('click', () => { audio.init(); const on = audio.toggle(); boats.setMuted(!on); heli.setMuted?.(!on); $('sound').textContent = on ? 'SOUND ON' : 'SOUND OFF'; });

// ---------------- interaction ----------------
function interact() {
  if (mode !== 'play') return;
  if (boats.isDriving()) { if (boats.disembark()) { camYaw = player.heading; audio.door(); } return; }
  if (activeCar) {
    const st = activeCar.state;
    if (Math.hypot(st.vx, st.vz) > 6) { toast('Slow down to step out'); return; }
    const fx = Math.cos(st.heading), fz = -Math.sin(st.heading);
    const lx = fz, lz = -fx; // left of the car
    const spots = [[st.x + lx * 2.1, st.z + lz * 2.1], [st.x - lx * 2.1, st.z - lz * 2.1], [st.x - fx * 3.6, st.z - fz * 3.6], [st.x + fx * 3.6, st.z + fz * 3.6]];
    const spot = spots.find(([x, z]) => !blocked(x, z, 0.4) && !offMap(x, z));
    if (!spot) { toast('No room to step out here'); return; }
    player.x = spot[0]; player.z = spot[1]; player.heading = st.heading;
    st.vx = st.vz = 0;
    activeCar = null; rig.root.visible = true; audio.door();
    toast('On foot · walk to any car and press E');
    return;
  }
  const boat = !activeCar && boats.nearestBoat(player);
  if (boat && !nearestCar()) { boats.board(boat); audio.door(); return; }
  let car = nearestCar();
  if (!car && life && !inputLocked) { const j = life.tryCarjack(player); if (j) { cars.push(j); car = j; window.__boostEnv?.(j.mesh); } }
  if (car) {
    activeCar = car; rig.root.visible = isBike(car) && !!rig.canSit; audio.door();
    camYaw = lerpAngle(camYaw, car.state.heading, 0.6);
    toast(S.cars[car.name] || car.name);
    if (!USE_MISSIONS && missionStage === 0 && !interact.noted) { interact.noted = true; message('“' + S.opening.seatNote + '”', S.opening.seatNoteTitle); }
  }
}

function reachMarker() {
  const r = route[missionStage];
  audio.chime(); toast(r.toast);
  missionStage++; stageT = 0; ambientIdx = 0;

  if (missionStage < 3) { message(r.copy, r.title.toUpperCase()); updateMissionUI(); }
  else { updateMissionUI(); message(r.copy, 'HOTEL 04'); startFinale(); }
}

// ---------------- input ----------------
// cheat codes, typed during play: SKIP = finish this mission, MISSION1..MISSION8 = jump to a mission, BIRTHDAY = rooftop finale
let cheatBuf = '', runToggle = false;
function cheat(e) {
  if (e.repeat || !e.key || e.key.length !== 1) return;
  cheatBuf = (cheatBuf + e.key.toLowerCase()).slice(-12);
  if (mode !== 'play' || !engine) return;
  const curM = (engine.state?.mission ?? 0) + 1;
  const m = cheatBuf.match(/mission([1-8])$/);
  if (cheatBuf.endsWith('skip')) {
    cheatBuf = '';
    if (curM >= 8) { toast('CHEAT · straight to the rooftop'); startFinale(); }
    else { toast('CHEAT · mission ' + curM + ' skipped'); engine.debugSkipTo(curM + 1); }
  } else if (m) { cheatBuf = ''; toast('CHEAT · mission ' + m[1]); engine.debugSkipTo(+m[1]); }
  else if (cheatBuf.endsWith('birthday')) { cheatBuf = ''; toast('CHEAT · happy birthday'); startFinale(); }
}
addEventListener('keydown', e => {
  keys[e.code] = true;
  cheat(e);
  if (e.code === 'KeyR' && !e.repeat && mode === 'play' && !activeCar) { runToggle = !runToggle; toast(runToggle ? 'RUNNING · press R to walk' : 'WALKING'); }
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.code === 'KeyE' && !e.repeat && !inputLocked) interact();
  if (e.code === 'Enter' && mode === 'play' && engine) engine.skip();
  if (e.code === 'Enter' && mode === 'finale' && finaleT > 2) { const cardAt = (S.finale.cardAt ?? 10.5) + 1.1; if (finaleT < cardAt - 0.5) finaleT = cardAt - 0.5; }
  if (e.code === 'Enter' && mode === 'intro') startGame();
  if (e.code === 'KeyC' && !e.repeat) { camFar = !camFar; }
  if (e.code === 'KeyM' && !e.repeat) { $('sound').click(); }
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
let camFar = false;
let crashShake = 0;
renderer.domElement.addEventListener('click', () => { if (mode === 'play' && !document.pointerLockElement && innerWidth > 700) renderer.domElement.requestPointerLock?.(); });
renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());
renderer.domElement.addEventListener('mousedown', e => {
  if (mode !== 'play') return;
  if (!document.pointerLockElement && innerWidth > 700) renderer.domElement.requestPointerLock?.();
  if (e.button === 2) combatInput.aim = true;
  if (e.button === 0 && document.pointerLockElement) combatInput.fire = true;
});
addEventListener('mouseup', e => { if (e.button === 2) combatInput.aim = false; if (e.button === 0) combatInput.fire = false; });
addEventListener('blur', () => { combatInput.aim = combatInput.fire = false; });
addEventListener('mousemove', e => {
  if (document.pointerLockElement !== renderer.domElement) return;
  const aimSens = combat.state.aiming ? 0.55 : 1;
  mouseYaw -= e.movementX * 0.0025 * aimSens; mousePitch = THREE.MathUtils.clamp(mousePitch + e.movementY * 0.0015 * aimSens, -0.35, 0.5); mouseIdle = 0;
  combatInput.mouseDX += e.movementX; combatInput.mouseDY += e.movementY;
});
$('start').addEventListener('click', startGame);
$('replay').addEventListener('click', () => location.reload());
$('cruise').addEventListener('click', endFinaleKeepCruising);
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  fx.setSize(innerWidth, innerHeight);
});

function startGame() {
  if (mode !== 'intro') return;
  mode = 'play'; startT = elapsed;
  if (!life) life = makeLife();   // streets fill in after Start so the title screen loads fast
  for (const k in keys) keys[k] = false;
  player.heading = 0; camYaw = 0;
  document.body.classList.remove('intro-mode');
  $('intro').classList.add('hidden');
  audio.init();
  if (USE_MISSIONS) { $('mission-title').textContent = 'Tonight'; $('mission-copy').textContent = 'Your phone is about to ring.'; $('mission-count').textContent = ''; $('mission-progress').style.width = '0%'; } else updateMissionUI();
  S.opening.captions.forEach(c => setTimeout(() => subtitle(c.text, 3.0), c.t * 1000));
  if (USE_MISSIONS && engine) {
    const m = Number(params.get('m') || 0);
    if (m >= 1 && m <= 8) engine.debugSkipTo(m); else engine.start();
  } else setTimeout(() => toast(S.opening.toast), S.opening.toastAt * 1000);
}

// ---------------- finale ----------------
let finaleStage = 0;
function startFinale() {
  if (mode === 'finale') return;
  fx.setCinematic(true);
  boats.forceExit();
  if (ENCOUNTERS) combat.clearAll();
  mode = 'finale'; finaleT = 0; finaleStage = 0;
  marker.visible = false;
  document.body.classList.add('cinematic');
  if (document.pointerLockElement) document.exitPointerLock();
  $('fade').classList.add('show');
  $('caption').innerHTML = '<span>' + S.finale.caption.place + '</span>' + S.finale.caption.time;
}
function craneAtEarly() { return (S.finale.craneAt ?? 5.6); }
function updateFinale(dt) {
  finaleT += dt;
  const t = finaleT;
  const R = rooftop.H;
  const o = rooftop.origin;
  if (finaleStage === 0 && t > 1.1) {
    finaleStage = 1;
    if (activeCar) { activeCar.state.vx = activeCar.state.vz = 0; activeCar = null; }
    rig.root.visible = true;
    player.x = o.x; player.z = o.z + 0.5; player.heading = Math.PI / 2; player.y = R;   // facing north toward the bay
    rooftop.reset();
    try { gaelle.exitCar(); gaelle.standAt(o.x + GAELLE_FINALE_OFFSET.dx, o.z + GAELLE_FINALE_OFFSET.dz, Math.PI / 2, R); gaelle.lookAt(o.x + GAELLE_FINALE_OFFSET.faceDx, o.z + GAELLE_FINALE_OFFSET.faceDz); gaelle.cheer(); } catch (e) { console.warn('[gaelle finale]', e); }
    $('fade').classList.remove('show');
    $('caption').classList.add('show');
    setTimeout(() => $('caption').classList.remove('show'), 3800);
  }
  if (finaleStage < 1) return;
  const ft = t - 1.1;
  // Christelle walks to the north balustrade, then stops to take it in
  const stopZ = o.z - rooftop.hd + 3.2;
  const walking = player.z > stopZ;
  if (walking) player.z = Math.max(stopZ, player.z - dt * 1.7);
  const pose = walking ? 'walk' : (ft > 7.2 ? 'admire' : 'idle');
  if (!walking && ft >= craneAtEarly()) player.heading = lerpAngle(player.heading, 0.707, 1 - Math.exp(-1.5 * dt));
  rig.root.position.set(player.x, player.y, player.z);
  rig.root.rotation.y = player.heading + Math.PI / 2;
  animateAvatar(rig, dt, walking ? 1.7 : 0, pose);

  const F = S.finale, fd = engine && engine.finale ? engine.finale.tick(ft) : null;
  const signAt = F.signAt ?? 6.2, signDur = F.signDur ?? 3.2, cardAt = F.cardAt ?? 10.5, craneAt = F.craneAt ?? 5.6;
  rooftop.update(dt, elapsed, { lights: clamp01((ft - 0.6) / 3.5), sign: fd && fd.sign != null ? fd.sign : clamp01((ft - signAt) / signDur) });
  // fireworks schedule
  if (ft > signAt - 0.5) {
    finaleStage < 2 && (finaleStage = 2, audio.birthday());
    updateFinale.acc = (updateFinale.acc || 0) + dt;
    const rate = ft < 9 ? 0.55 : 0.95;
    if (updateFinale.acc > rate) {
      updateFinale.acc = 0;
      const overBay = ft < signAt + 2 ? true : Math.random() < 0.5;
      const to = overBay ? new THREE.Vector3(o.x - 45 + Math.random() * 60, 54 + Math.random() * 16, -55 - Math.random() * 35)
                         : new THREE.Vector3(o.x - 30 + Math.random() * 60, 70 + Math.random() * 25, o.z + 40 + Math.random() * 40);
      fireworks.launch(new THREE.Vector3(to.x + (Math.random() - 0.5) * 10, overBay ? 0 : 20, to.z), to);
    }
  }
  if (!fd) for (const l of S.finale.subtitles) if (ft >= l.t && (updateFinale.sub ?? -1) < l.t) { updateFinale.sub = l.t; subtitle(l.text, l.hold || 1.9); }
  if (fd && fd.inRoom && !updateFinale.inRoomDone) { updateFinale.inRoomDone = true; const p = document.querySelector('.finale p'); if (p && F.card.signoffInRoom) p.innerHTML += '<span class="signoff">' + F.card.signoffInRoom + '</span>'; }
  if ((fd ? fd.card : ft > cardAt) && finaleStage < 3) { finaleStage = 3; $('finale').classList.add('show'); }

  // camera shots
  const head = new THREE.Vector3(player.x, R + 1.62, player.z);
  let pos, look, fov = 42;
  const walkEnd = 5.6, craneEnd = craneAt + 4.5;
  const shot = ft < walkEnd ? 0 : (ft >= craneAt && ft < craneEnd) ? 1 : 2;
  if (shot === 0) {
    // A: low follow from behind as she walks toward the bay and the first fireworks
    const k = ease(clamp01(ft / 5.6));
    pos = new THREE.Vector3(player.x + 0.75, R + 1.55 + k * 0.25, player.z + 2.4 + k * 0.6);
    look = new THREE.Vector3(player.x - 1.2, R + 2.6 + k * 5, player.z - 25);
    fov = 50;
  } else if (shot === 1) {
    // B: wide exterior crane revealing the rooftop, the sign and the skyline
    const k = ease(clamp01((ft - craneAt) / (craneEnd - craneAt)));
    const ang = -0.95 + k * 0.55;
    const rad = 46 - k * 12;
    pos = new THREE.Vector3(o.x + Math.sin(ang) * rad, R + 6 + (1 - k) * 10, o.z - Math.cos(ang) * rad);
    look = new THREE.Vector3(o.x, R + 3.5, o.z + 2);
    fov = 44;
  } else {
    // C: portrait — Christelle on the right third, the neon signature glowing beside her
    const k = ease(clamp01((ft - (ft < craneAt ? walkEnd : craneEnd)) / 12));
    const sway = Math.sin(ft * 0.15) * 0.2;
    if (ft < craneAt) {   // dialogue: 3/4 portrait from the bay side, the neon sign behind her
      pos = new THREE.Vector3(player.x + 2.6 + sway - k * 0.4, R + 1.55 + k * 0.15, player.z - 3.6 + k * 0.5);
      look = new THREE.Vector3(player.x - 0.9 - k * 0.2, R + 2.55, player.z + 6);
    } else {              // end card: Christelle on the left third, the sunset bay behind her, sky on the right for the card
      pos = new THREE.Vector3(o.x - 2.7 + sway, R + 1.45, player.z + 3.8 - k * 0.6);
      look = pos.clone().add(new THREE.Vector3(0.76 * 30, 1.45, -0.65 * 30));
    }
    fov = 46;
  }
  const blend = updateFinale.lastShot !== shot ? 1 : 1 - Math.exp(-6 * dt);
  updateFinale.lastShot = shot;
  camera.position.lerp(pos, blend);
  camera.fov += (fov - camera.fov) * blend; camera.updateProjectionMatrix();
  updateFinale.look = updateFinale.look || look.clone();
  updateFinale.look.lerp(look, blend);
  camera.lookAt(updateFinale.look);
  fx.setDOF(camera.position.distanceTo(head), ft < craneAt ? 0.0 : 0.3);
}
function endFinaleKeepCruising() {
  fx.setCinematic(false);
  try { engine?.finale?.end?.(); } catch (e) {}
  $('finale').classList.remove('show');
  document.body.classList.remove('cinematic');
  // fade down to the hotel front: the Marina GT waits at the kerb, she steps out of the lobby
  $('fade').classList.add('show');
  const m = cars[0];
  m.state = { ...m.state, x: 88, z: -27, heading: 0, vx: 0, vz: 0 }; placeCar(m);
  player.y = 0; player.x = 84.5; player.z = -22.5; player.heading = -Math.PI / 2; camYaw = Math.PI / 2;
  rig.root.visible = true; rooftop.group && (rooftop.group.visible = false);
  setTimeout(() => $('fade').classList.remove('show'), 700);
  mode = 'play'; missionStage = 3; if (!USE_MISSIONS) updateMissionUI(); else marker.visible = false;
  toast(S.epilogueToast);
  S.epilogue.forEach(l => setTimeout(() => { if (mode === 'play') message(l.text, l.title || S.epilogueTitle); }, l.t * 1000));
}

// ---------------- camera ----------------
function cameraClip(target, desired) {
  // march from the target toward the desired camera spot; stop before entering a building
  const steps = 20; let last = target.clone();
  for (let i = 1; i <= steps; i++) {
    const p = target.clone().lerp(desired, i / steps);
    for (const b of world.solids) if (!b.small && Math.abs(p.x - b.x) < b.hx + 0.6 && Math.abs(p.z - b.z) < b.hz + 0.6 && p.y < b.h + 1.2) return last;
    last = p;
  }
  return desired;
}
const HERO = { pos: new THREE.Vector3(-68.6, 1.75, -45.3), look: new THREE.Vector3(-48, 2.5, -47.6) };
const OPEN = { pos: new THREE.Vector3(-110, 30, -95), look: new THREE.Vector3(-55, 3, -45) };
function updateCamera(dt) {
  if (cameraOverride && mode === 'play') { cameraOverride(dt); return; }
  if (mode === 'intro') {
    const k = ease(clamp01(introT / 6.5));
    const sway = Math.sin(elapsed * 0.25) * 0.35;
    tmpV.lerpVectors(OPEN.pos, HERO.pos, k); tmpV.x += sway * k; tmpV.y += Math.sin(elapsed * 0.4) * 0.05 * k;
    // swing the path out over the water rather than through the promenade
    tmpV.z -= Math.sin(k * Math.PI) * 18;
    tmpL.lerpVectors(OPEN.look, HERO.look, k);
    camera.position.copy(tmpV); camera.lookAt(tmpL);
    camera.fov = 40 + (1 - k) * 14; camera.updateProjectionMatrix();
    return;
  }
  if (mode === 'finale') return;
  if (boats.isDriving()) { camYaw = boats.state.camYaw; return; }
  if (heli.isActive && heli.isActive() && heli.state !== 'landed' && heli.state !== 'idle') return;
  const a = actorPos();
  const heading = activeCar ? activeCar.state.heading : player.heading;
  const speed = activeCar ? Math.hypot(a.vx, a.vz) : player.speed;
  mouseIdle += dt;
  if (activeCar && mouseIdle > 1.6) mouseYaw *= Math.exp(-2.5 * dt);
  if (!activeCar) {
    // on foot the mouse orbits the camera; after a moment without mouse input it drifts back behind her while she walks
    camYaw += mouseYaw; mouseYaw = 0;
    const onlyW = (keys.KeyW || keys.ArrowUp) && !(keys.KeyS || keys.ArrowDown) && !(keys.KeyA || keys.ArrowLeft) && !(keys.KeyD || keys.ArrowRight);
    const facing = Math.abs(((player.heading - camYaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI);
    if (mouseIdle > 1.5 && player.speed > 0.5 && onlyW && facing < 1.75) camYaw = lerpAngle(camYaw, player.heading, 1 - Math.exp(-1.4 * dt));
  }
  const followRate = activeCar ? 3.2 + speed * 0.04 : 0;
  const hints = activeCar ? cameraHints(activeCar.state) : { fovBoost: 0, shake: 0, lookAhead: 0, lookYaw: 0 };
  camYaw = lerpAngle(camYaw, heading + (hints.lookYaw || 0), 1 - Math.exp(-followRate * dt));
  const yaw = camYaw + (activeCar ? mouseYaw : 0);
  const dist = (activeCar ? 7.6 + speed * 0.05 : 4.6) * (camFar ? 1.6 : 1);
  const height = (activeCar ? 2.7 : 2.05) * (camFar ? 1.5 : 1) + mousePitch * dist * 0.8;
  const fx = Math.cos(yaw), fz = -Math.sin(yaw);
  const target = new THREE.Vector3(a.x, activeCar ? 1.3 : 1.55, a.z);
  let desired = new THREE.Vector3(a.x - fx * dist, height, a.z - fz * dist);
  // intro → gameplay handoff
  const handoff = startT >= 0 ? clamp01((elapsed - startT) / 1.8) : 1;
  desired = cameraClip(target, desired);
  if (handoff < 1) { camera.position.lerpVectors(HERO.pos, desired, ease(handoff)); }
  else camera.position.lerp(desired, 1 - Math.exp(-(activeCar ? 7 : 9) * dt));
  const look = target.clone().add(new THREE.Vector3(fx * (activeCar ? 4 : 1.2), activeCar ? 0.3 : 0.15, fz * (activeCar ? 4 : 1.2)));
  if (handoff < 1) look.lerpVectors(HERO.look, look, ease(handoff));
  camera.lookAt(look);
  if (crashShake > 0.02) camera.position.add(new THREE.Vector3((Math.random() - 0.5) * crashShake * 0.6, (Math.random() - 0.5) * crashShake * 0.4, (Math.random() - 0.5) * crashShake * 0.6));
  if (hints.shake) camera.position.add(new THREE.Vector3((Math.random() - 0.5) * hints.shake * 0.15, (Math.random() - 0.5) * hints.shake * 0.1, (Math.random() - 0.5) * hints.shake * 0.15));
  const fov = 52 + (activeCar ? (hints.fovBoost ?? Math.min(14, speed * 0.32)) : 0);
  camera.fov += (fov - camera.fov) * (1 - Math.exp(-4 * dt)); camera.updateProjectionMatrix();
}

// ---------------- minimap & waypoint ----------------
const mm = $('minimap'), mctx = mm.getContext('2d');
function drawMinimap() {
  const w = mm.width, h = mm.height, a = actorPos();
  const heading = activeCar ? activeCar.state.heading : player.heading;
  const s = 0.62;
  mctx.clearRect(0, 0, w, h);
  mctx.save(); mctx.beginPath(); mctx.arc(w / 2, h / 2, w / 2 - 2, 0, Math.PI * 2); mctx.clip();
  mctx.fillStyle = 'rgba(30,14,44,0.92)'; mctx.fillRect(0, 0, w, h);
  // rotate so travel direction is up
  mctx.translate(w / 2, h / 2); mctx.rotate(heading - Math.PI / 2);
  const X = x => (x - a.x) * s, Z = z => (z - a.z) * s;
  mctx.fillStyle = 'rgba(92,170,230,0.55)'; mctx.fillRect(X(-400), Z(-400), 800 * s, (-52 + 400) * s);
  mctx.fillStyle = 'rgba(255,214,226,0.30)';
  for (const x of LAYOUT.roadsX) mctx.fillRect(X(x) - 6.5 * s, Z(-36), 13 * s, 236 * s);
  for (const z of LAYOUT.roadsZ) mctx.fillRect(X(-190), Z(z) - 6 * s, 380 * s, 12 * s);
  mctx.fillStyle = 'rgba(140,90,130,0.5)';
  for (const b of world.solids) mctx.fillRect(X(b.x - b.hx), Z(b.z - b.hz), b.hx * 2 * s, b.hz * 2 * s);
  for (const c of cars) { if (c === activeCar) continue; mctx.fillStyle = '#' + new THREE.Color(c.color).getHexString(); mctx.beginPath(); mctx.arc(X(c.state.x), Z(c.state.z), 3, 0, Math.PI * 2); mctx.fill(); }
  for (const b of missionBlips) { mctx.fillStyle = b.kind === 'rival' ? '#c9d2ff' : b.kind === 'enemy' ? '#ff72c2' : '#ffde9a'; mctx.beginPath(); mctx.arc(X(b.x), Z(b.z), 4, 0, Math.PI * 2); mctx.fill(); }
  for (const c of npcCars) { mctx.fillStyle = '#c9d2ff'; mctx.beginPath(); mctx.arc(X(c.state.x), Z(c.state.z), 3, 0, Math.PI * 2); mctx.fill(); }
  const r = curTarget();
  if (r && mode === 'play') {
    mctx.strokeStyle = 'rgba(255,222,154,0.75)'; mctx.lineWidth = 2; mctx.setLineDash([4, 4]);
    mctx.beginPath(); mctx.moveTo(0, 0); mctx.lineTo(X(r.x), Z(r.z)); mctx.stroke(); mctx.setLineDash([]);
    mctx.fillStyle = '#ffde9a'; mctx.shadowColor = '#ffb347'; mctx.shadowBlur = 12; mctx.beginPath(); mctx.arc(X(r.x), Z(r.z), 6, 0, Math.PI * 2); mctx.fill(); mctx.shadowBlur = 0;
  }
  mctx.restore();
  // player arrow (always up)
  mctx.save(); mctx.translate(w / 2, h / 2);
  mctx.fillStyle = '#fff5e6'; mctx.shadowColor = '#ff74c5'; mctx.shadowBlur = 12;
  mctx.beginPath(); mctx.moveTo(0, -8); mctx.lineTo(6, 6); mctx.lineTo(0, 3); mctx.lineTo(-6, 6); mctx.closePath(); mctx.fill(); mctx.restore();
}
function updateWaypoint() {
  const r = curTarget(), el = $('waypoint');
  if (!r || mode !== 'play') { el.classList.remove('show'); return; }
  const a = actorPos();
  const d = Math.hypot(r.x - a.x, r.z - a.z);
  const p = new THREE.Vector3(r.x, 5, r.z).project(camera);
  const behind = p.z > 1;
  let sx = (p.x * 0.5 + 0.5) * innerWidth, sy = (-p.y * 0.5 + 0.5) * innerHeight;
  if (behind) { sx = innerWidth - sx; sy = innerHeight - 90; }
  const pad = 70; sx = Math.max(pad, Math.min(innerWidth - pad, sx)); sy = Math.max(110, Math.min(innerHeight - 120, sy));
  // keep the tag off the speedometer (bottom-right) and the minimap (top-right)
  if (sx > innerWidth - 240 && sy > innerHeight - 200) sy = innerHeight - 200;
  if (sx > innerWidth - 200 && sy < 260) sx = innerWidth - 200;
  el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%,-50%)`;
  el.querySelector('b').textContent = Math.round(d) + ' m';
  el.querySelector('span').textContent = (r.title || '').toUpperCase();
  el.classList.add('show');
}

// ---------------- main loop ----------------
let mmTimer = 0;
const clock = new THREE.Clock();
function update(dt) {
  elapsed += dt;
  const boatDriving = boats.update(dt);
  update.crashCd = (update.crashCd || 0) - dt; crashShake *= Math.exp(-6 * dt);
  const heliControl = heli.update(dt);
  updateGaelleFollow(dt);
  gaelle.update(dt);
  if (life) { life.setDensity(mode === 'play' ? (engine && /race|tail|chase/.test(engine.state.stepType || '') ? 0.2 : perf.level >= 2 ? 0.6 : 1) : mode === 'intro' ? 0.5 : 0); life.update(dt, elapsed); }
  skyline.update(dt, elapsed); ground.update(elapsed); beirut?.update(dt, elapsed);
  // the rooftop set is only visible from up there: skip its ~5k draw calls everywhere else
  if (rooftop.group) rooftop.group.visible = mode === 'finale' || camera.position.y > rooftop.H - 6;
  // distance culling: instanced dressing beyond ~160 m and batched city chunks beyond ~320 m are lost in the haze
  if ((update.cullT = (update.cullT || 0) - dt) <= 0) {
    update.cullT = 0.25;
    const cp = camera.position, tmpS = update.tmpS || (update.tmpS = new THREE.Sphere());
    for (const o of scene.children) {
      if (!(o.isInstancedMesh || o.userData.batched)) continue;
      const bs = o.isInstancedMesh ? o.boundingSphere : o.geometry.boundingSphere; if (!bs) continue;
      const lim = o.isInstancedMesh ? 160 : 320;
      o.visible = cp.distanceTo(bs.center) - bs.radius < lim;
    }
  }
  world.water.material.uniforms.uTime.value = elapsed; wet.material.uniforms.uTime.value = elapsed;
  sky.material.uniforms.uTime.value = elapsed; grade.uniforms.uTime.value = elapsed % 10;
  marker.userData.beam.material.uniforms.uTime.value = elapsed;
  marker.userData.orb.position.y = 4.2 + Math.sin(elapsed * 2) * 0.35;
  marker.rotation.y += dt * 0.5;
  world.yachts.forEach(y => { y.position.y = (y.userData.baseY ?? 0) + Math.sin(elapsed * 0.9 + y.userData.phase) * 0.08; y.rotation.z = Math.sin(elapsed * 0.7 + y.userData.phase) * 0.015; });
  world.beacons.forEach((b, i) => b.visible = Math.sin(elapsed * 2.2 + i) > -0.2);
  fireworks.update(dt);
  if (toastTimer > 0 && (toastTimer -= dt) <= 0) $('toast').classList.remove('show');
  if (subTimer > 0 && (subTimer -= dt) <= 0) subEl.classList.remove('show');
  if (!USE_MISSIONS && mode === 'play' && missionStage < 3 && startT >= 0) { // ambient lines on the way to each signal
    stageT += dt; const amb = route[missionStage].ambient || [];
    if (ambientIdx < amb.length && stageT > [25, 60][ambientIdx] && messageTimer <= 0) { message(amb[ambientIdx], 'INCOMING MESSAGE'); ambientIdx++; }
  }
  if (messageTimer > 0 && (messageTimer -= dt) <= 0) $('message').classList.remove('show');

  if (mode === 'intro') {
    introT += dt;
    if (!life && introT > 4) life = makeLife();
    rig.root.position.set(player.x, 0, player.z); rig.root.rotation.y = player.heading + Math.PI / 2;
    animateAvatar(rig, dt, 0, 'idle');
    rooftop.update(dt, elapsed, { lights: 0, sign: 0 });
  } else if (mode === 'play' && heliControl) {
    audio.engine(0, 0, false); $('interaction').classList.remove('show');
    if (USE_MISSIONS && engine) engine.update(dt);
  } else if (mode === 'play' && boatDriving) {
    audio.engine(0, 0, false);
    $('interaction').classList.remove('show');
    $('car-info').classList.add('active'); $('car-name').textContent = (boats.state.name || '').toUpperCase();
    $('speed').textContent = String(Math.round(boats.state.kmh)).padStart(3, '0');
    $('speed-fill').style.width = Math.min(100, boats.state.kmh / 0.9) + '%';
    if (USE_MISSIONS && engine) engine.update(dt);
  } else if (mode === 'play') {
    const fwd = inputLocked ? 0 : (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    const steer = inputLocked ? 0 : (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0);
    if (activeCar) {
      const prev = activeCar.state;
      let next = stepVehicle2(prev, { throttle: fwd, steer, handbrake: !!keys.Space, drift: !!(keys.ShiftLeft || keys.ShiftRight) }, activeCar.cfg, dt);
      const crash = life?.collidePlayerCar ? life.collidePlayerCar(next, prev, { halfLength: activeCar.cfg.halfLength ?? 2.3, halfWidth: activeCar.cfg.halfWidth ?? 1.0 }) : null;
      if (crash?.hitCar) {
        next.vx += crash.dvx || 0; next.vz += crash.dvz || 0;
        if (crash.impact > 2.5 && (update.crashCd || 0) <= 0) { update.crashCd = 0.4; crashShake = Math.min(1, crash.impact / 22); audio.thud?.(Math.min(1, crash.impact / 18)); }
      }
      if (crash?.hitPed && crash.impact > 3.2) { next.vx *= 0.93; next.vz *= 0.93; crashShake = Math.max(crashShake, 0.25); }
      if (carBlocked(next.x, next.z, next.heading, activeCar) && !carBlocked(prev.x, prev.z, prev.heading, activeCar)) {
        const impact = Math.hypot(prev.vx, prev.vz);
        if (impact > 5 && (update.crashCd || 0) <= 0) { update.crashCd = 0.5; crashShake = Math.min(1, impact / 30); audio.thud?.(Math.min(1, impact / 25)); }
        // slide along walls: try each axis separately, else bounce
        if (!carBlocked(next.x, prev.z, next.heading, activeCar)) { next.z = prev.z; next.vz *= -0.2; next.vx *= 0.9; next.yawRate = (next.yawRate || 0) * 0.5; }
        else if (!carBlocked(prev.x, next.z, next.heading, activeCar)) { next.x = prev.x; next.vx *= -0.2; next.vz *= 0.9; next.yawRate = (next.yawRate || 0) * 0.5; }
        else { next = { ...prev, heading: carBlocked(prev.x, prev.z, next.heading, activeCar) ? prev.heading : next.heading, vx: -prev.vx * 0.25, vz: -prev.vz * 0.25, yawRate: 0 }; }
      }
      activeCar.state = next;
      if (isBike(activeCar) && rig.canSit) {   // ride visibly on motorcycles (cars hide her inside)
        const h = next.heading, fx = Math.cos(h), fz = -Math.sin(h), lean = THREE.MathUtils.clamp(-(next.yawRate || 0) * 0.12, -0.3, 0.3);
        rig.root.visible = true; rig.setSeated(true);
        rig.root.position.set(next.x - fx * (window.__bikeSeat?.b ?? 0.2), window.__bikeSeat?.y ?? 0.26, next.z - fz * (window.__bikeSeat?.b ?? 0.2));
        rig.root.rotation.set(0, h + Math.PI / 2, 0); rig.root.rotateZ(lean);
        animateAvatar(rig, dt, 0, 'auto');
      }
      player.x = next.x; player.z = next.z;
      const kmh = Math.hypot(next.vx, next.vz) * 3.6;
      $('speed').textContent = String(Math.round(kmh)).padStart(3, '0');
      $('speed-fill').style.width = Math.min(100, kmh / 1.9) + '%';
      audio.engine(next.rpm ?? kmh / 200, next.throttleLoad ?? 0.5, true);
    } else {
      audio.engine(0, 0, false);
      // camera-relative movement: W/S along the camera, A/D strafe; she turns to face where she walks
      const aimingNow = ENCOUNTERS && combat.state.aiming;
      const cfx = Math.cos(camYaw), cfz = -Math.sin(camYaw), clx = -Math.sin(camYaw), clz = -Math.cos(camYaw);
      let mx = cfx * fwd + clx * steer, mz = cfz * fwd + clz * steer;
      const mlen = Math.hypot(mx, mz);
      const sprint = (keys.ShiftLeft || keys.ShiftRight || runToggle) && !aimingNow;
      const target = mlen > 0.01 ? (aimingNow ? 2.2 : sprint ? 7.5 : 3.6) : 0;
      if (mlen > 0.01) { mx /= mlen; mz /= mlen; }
      if (aimingNow) player.heading = lerpAngle(player.heading, camYaw, 1 - Math.exp(-18 * dt));
      else if (mlen > 0.01) player.heading = lerpAngle(player.heading, Math.atan2(-mz, mx), 1 - Math.exp(-11 * dt));
      player.speed += (target - player.speed) * (1 - Math.exp(-9 * dt));
      const v = player.speed;
      const nx = player.x + mx * v * dt, nz = player.z + mz * v * dt;
      const ok = (x, z) => !blocked(x, z, 0.4) && !offMap(x, z) && !(life && life.pedBlocked && life.pedBlocked(x, z, 0.35)) && !cars.some(c => carPoints(c.state).some(([cx, cz]) => Math.hypot(cx - x, cz - z) < 1.35));
      if (ok(nx, nz)) { player.x = nx; player.z = nz; } else if (ok(nx, player.z)) player.x = nx; else if (ok(player.x, nz)) player.z = nz;
      // jump (Space on foot)
      if (keys.Space && !inputLocked && player.jy === 0 && !(update.jumpHeld)) { player.jv = 4.8; update.jumpHeld = true; }
      if (!keys.Space) update.jumpHeld = false;
      if (player.jv || player.jy > 0) { player.jv -= 13 * dt; player.jy = Math.max(0, (player.jy || 0) + player.jv * dt); if (player.jy === 0) player.jv = 0; }
      if (rig.setSeated) rig.setSeated(false);
      rig.root.position.set(player.x, (player.jy || 0) + groundYAt(player.x, player.z, dt), player.z);
      rig.root.rotation.set(0, player.heading + Math.PI / 2, 0);   // full reset: strike poses tilt the root (kick lean)
      animateAvatar(rig, dt, player.speed * (target ? 1 : 0), 'auto');
      const near = nearestCar();
      $('interaction').classList.toggle('show', !!near);
      if (near) $('interaction-label').textContent = 'GET IN · ' + near.name;
      const bp = !near && boats.promptFor(player);
      if (bp) { $('interaction').classList.add('show'); $('interaction-label').textContent = bp.label; }
      if (heli.inRange && heli.inRange()) $('interaction').classList.remove('show');   // heli.js shows its own G · GRAPPLE prompt
    }
    if (activeCar) $('interaction').classList.remove('show');
    $('car-info').classList.toggle('active', !!activeCar);
    if (activeCar) $('car-name').textContent = activeCar.name;
    if (USE_MISSIONS && engine) {
      engine.update(dt);
      for (const c of npcCars) placeCar(c);
      if (engine.state.clock && (update.clk || '') !== engine.state.clock) { update.clk = engine.state.clock; document.querySelector('.district').innerHTML = '<span class="live-dot"></span> 04 BAY <i>•</i> ' + engine.state.clock; }
      marker.visible = !!missionMarker && !(heli.isActive && heli.isActive()); if (missionMarker) marker.position.set(missionMarker.x, 0, missionMarker.z);
    } else {
      const r = route[missionStage];
      if (r && Math.hypot(r.x - player.x, r.z - player.z) < 7.5) reachMarker();
    }
    rooftop.update(dt, elapsed, { lights: missionStage >= 3 ? 1 : 0, sign: missionStage >= 3 ? 1 : 0 });
  } else if (mode === 'finale') {
    audio.engine(0, 0, false);
    updateFinale(dt);
  }
  // cars: wheels + headlight
  for (const c of cars) {
    placeCar(c);
    const v = Math.cos(c.state.heading) * c.state.vx - Math.sin(c.state.heading) * c.state.vz;
    c.wheelSpin += v * dt / c.mesh.userData.spec.r;
    if (!c.mesh.userData.real) c.mesh.userData.wheels.forEach((w, i) => { w.rotation.x = c.wheelSpin; if (i % 2 === 1 && c === activeCar) w.rotation.y = 0; });
  }
  if (activeCar) {
    const st = activeCar.state, fx = Math.cos(st.heading), fz = -Math.sin(st.heading);
    headlight.intensity = 260; headlight.position.set(st.x + fx * 2.2, 0.9, st.z + fz * 2.2); headlight.target.position.set(st.x + fx * 18, 0, st.z + fz * 18);
  } else headlight.intensity = 0;

  // shadows follow the action
  const a = mode === 'intro' ? { x: -62, z: -45 } : mode === 'finale' ? { x: rooftop.origin.x, z: rooftop.origin.z } : actorPos();
  const sy = mode === 'finale' ? rooftop.H : 0;
  sun.target.position.set(a.x, sy, a.z);
  sun.position.set(a.x + LAYOUT.sunDir.x * 160, sy + 110, a.z + LAYOUT.sunDir.z * 160);

  updateCamera(dt);
  { const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd); fill.position.copy(camera.position).addScaledVector(fwd, -10).add(new THREE.Vector3(0, 6, 0)); fill.target.position.copy(camera.position).addScaledVector(fwd, 20); }
  if (ENCOUNTERS) {
    combat.setEnabled(mode === 'play');
    combat.applyAimCamera(dt, player.heading, mousePitch);
    if (mode === 'play') {
      combat.update(dt, { aim: combatInput.aim, fire: combatInput.fire, mouseDX: combatInput.mouseDX, mouseDY: combatInput.mouseDY });
      combat.postAnimate(dt);
      window.__combatTargets?.();
    }
    combatInput.mouseDX = combatInput.mouseDY = 0;
  }
  { // soft key light from just above the camera onto Christelle
    const head = new THREE.Vector3(rig.root.position.x, rig.root.position.y + 1.6, rig.root.position.z);
    keyLight.position.copy(camera.position).add(new THREE.Vector3(0, 1.2, 0)).lerp(head, 0.35);
    keyLight.target.position.copy(head);
    keyLight.intensity = rig.root.visible ? (mode === 'intro' ? 4.5 : mode === 'finale' ? 4 : 3.2) : 0;
  }
  mmTimer -= dt; if (mmTimer <= 0 && mode !== 'intro') { drawMinimap(); mmTimer = 0.05; }
  updateWaypoint();
}

// ---------------- mission engine (missions.js + hud.js) ----------------
if (USE_MISSIONS) {
  const isUp = n => n.mode !== 'down' && n.mode !== 'gone';
  const combatTargets = new Set();
  const combatAdapter = ENCOUNTERS ? {
    setArmed() {},
    spawnEncounter({ x, z, enemies }) {
      let id = combat.spawnEncounter(x, z, Math.min(6, enemies.length), { radius: 30 });
      const enc = () => (id != null ? combat.encounters?.get(id) : null) || (combat.encounters ? (id = [...combat.encounters.keys()].pop(), combat.encounters.get(id)) : null);
      return {
        remaining: () => { const e = enc(); return e ? e.npcs.filter(isUp).length : enemies.length; },
        enemies: () => (enc()?.npcs || []).filter(isUp).map(n => ({ x: n.root.position.x, z: n.root.position.z })),
        dispose() {},
      };
    },
    registerTarget(t) { combatTargets.add(t); return () => combatTargets.delete(t); },
  } : undefined;
  let lastShots = 0;
  window.__combatTargets = () => {
    if (!ENCOUNTERS || combat.state.shots === lastShots) return;
    lastShots = combat.state.shots; const pt = combat.state.lastAim?.point;
    for (const t of combatTargets) { const q = t.getPos(); if (pt && Math.hypot(pt.x - q.x, pt.z - q.z) < t.radius + 0.6) t.onHit(12); }
  };
  const api = {
    camera, values: PERSONAL, cars,
    getPlayer: () => activeCar ? { x: activeCar.state.x, z: activeCar.state.z, heading: activeCar.state.heading, onFoot: false } : { x: player.x, z: player.z, heading: player.heading, onFoot: true },
    getActiveCar: () => activeCar,
    spawnCar(def) {
      const mesh = makeCarModel(def.kind || 'sport', def.color ?? 0xc9ccd6, def.opts || {}); scene.add(mesh);
      const c = { ...def, mesh, npc: true, cfg: { ...DEFAULT_VEHICLE2 }, state: { x: def.x, z: def.z, heading: def.heading, vx: 0, vz: 0 }, wheelSpin: 0 };
      npcCars.push(c); placeCar(c);
      makeRealCar(def.model && !def.model.startsWith('car0') ? def.model : 'cedar_saloon', def.color ?? 0xc9ccd6).then(m => { if (!npcCars.includes(c)) return; scene.remove(c.mesh); c.mesh = m; scene.add(m); placeCar(c); }).catch(() => {});
      return c;
    },
    removeCar(c) { scene.remove(c.mesh); const i = npcCars.indexOf(c); if (i >= 0) npcCars.splice(i, 1); },
    forceExitCar() { if (!activeCar) return; const st = activeCar.state; st.vx = st.vz = 0; const fx = Math.cos(st.heading), fz = -Math.sin(st.heading); player.x = st.x + fz * 2.1; player.z = st.z - fx * 2.1; if (blocked(player.x, player.z, 0.4) || offMap(player.x, player.z)) { player.x = st.x - fz * 2.1; player.z = st.z + fx * 2.1; } player.heading = st.heading; activeCar = null; rig.root.visible = true; },
    teleport(x, z, heading, { car } = {}) {
      boats.forceExit();
      if (car) { car.state = { ...car.state, x, z, heading, vx: 0, vz: 0 }; placeCar(car); activeCar = car; rig.root.visible = false; player.x = x; player.z = z; }
      else { if (activeCar) { activeCar.state = { ...activeCar.state, vx: 0, vz: 0 }; activeCar = null; rig.root.visible = true; } player.x = x; player.z = z; player.heading = heading; }
      camYaw = heading;
    },
    setMarker(m) { missionMarker = m; },
    setBlips(b) { missionBlips = b || []; },
    setCameraOverride(fn) { cameraOverride = fn; },
    setInputLocked(b) { inputLocked = !!b; },
    setCinematic(b) { document.body.classList.toggle('cinematic', !!b); },
    setMissionPanel(pn) {
      $('mission-title').textContent = pn.title || ''; $('mission-copy').textContent = pn.copy || '';
      $('mission-count').textContent = pn.count || ''; $('mission-progress').style.width = ((pn.progress || 0) * 100) + '%';
      const k = document.querySelector('.mission-kicker'); if (k && pn.kicker) k.textContent = pn.kicker;
    },
    setPassenger(name) {
      passenger = name || null;
      if (passenger && activeCar && !isBike(activeCar)) gaelle.ready.then(() => { if (activeCar && !isBike(activeCar)) gaelle.seatIn(activeCar); });
      else if (!passenger) gaelle.ready.then(() => { if (gaelle.state === 'seated') gaelle.exitCar(); });
    },
    play(name) { if (name === 'chime' || name === 'pass' || name === 'checkpoint') audio.chime(); else if (name === 'door') audio.door(); else if (name === 'thud') { audio.thud?.(0.8); crashShake = Math.max(crashShake, 0.5); } },
    toast, message, startFinale,
    isBlocked: (x, z, r) => blocked(x, z, r),
    combat: combatAdapter,
    heli: { spawn: (x, y, z) => heli.ready.then(() => heli.spawn(x, y, z, 0)), isActive: () => heli.isActive(), getPos: () => ({ x: heli.position.x, y: heli.position.y, z: heli.position.z }), get state() { return { x: heli.position.x, y: heli.position.y, z: heli.position.z, landed: heli.state === 'landed' }; } },
    photoURL: () => { fx.render(0); return renderer.domElement.toDataURL('image/jpeg', 0.8); },
  };
  engine = createMissionEngine(api);
}

// adaptive quality: watch fps and step resolution/effects down when the machine struggles
const perf = { frames: 0, t: 0, level: 0, n: 0 };
function adaptQuality(dt) {
  perf.n++;
  if (perf.level >= 2) renderer.shadowMap.needsUpdate = perf.n % 3 === 0;   // shadows every 3rd frame
  if (QUALITY !== 'auto') return;
  perf.frames++; perf.t += dt;
  if (perf.t < 3) return;
  const fps = perf.frames / perf.t; perf.frames = 0; perf.t = 0;
  if (fps >= 42 || perf.level >= 3) return;
  perf.level++;
  DPR = Math.max(0.6, renderer.getPixelRatio() * 0.8);
  if (perf.level >= 2) renderer.shadowMap.autoUpdate = false;
  renderer.setPixelRatio(DPR); fx.setSize(innerWidth, innerHeight);
  console.info('[afterglow] quality step', perf.level, 'fps', fps.toFixed(0), 'dpr', DPR.toFixed(2));
}
let paused = false;
function setPaused(v) {
  if (v && mode !== 'play') return;
  paused = v; document.body.classList.toggle('paused', paused);
  $('pause')?.classList.toggle('show', paused);
  if (paused) { for (const k in keys) keys[k] = false; combatInput.aim = combatInput.fire = false; audio.engine(0, 0, false); if (document.pointerLockElement) document.exitPointerLock(); }
  try { const ac = audio.ctx?.(); if (ac) paused ? ac.suspend() : ac.resume(); } catch (e) {}
}
addEventListener('keydown', e => { if ((e.code === 'KeyP' || e.code === 'Escape') && !e.repeat) setPaused(!paused); });
addEventListener('blur', () => { if (mode === 'play') setPaused(true); });
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && mode === 'play' && !paused && !inputLocked) setPaused(true); });   // Esc while the mouse is captured
function animate() {
  requestAnimationFrame(animate);
  const real = Math.min(clock.getDelta(), 0.1);
  if (paused) { fx.render(0); return; }
  update(real);
  adaptQuality(real);
  fx.render(real);
}
// GPU warm-up behind the loading screen: compile shaders asynchronously, then upload textures a few
// per frame. Doing all of this inside the first rendered frame took long enough to trip the GPU watchdog
// (WebGL context lost, white screen).
async function warmup() {
  const W0 = performance.now();
  const frame = () => new Promise(r => requestAnimationFrame(r));
  try {
    // compile shaders asynchronously (KHR_parallel_shader_compile) instead of inside the first frame
    window.__stage?.('preparing shaders'); if (renderer.compileAsync) await Promise.race([renderer.compileAsync(scene, camera), new Promise(res => setTimeout(res, 10000))]);
    const texs = new Set();
    scene.traverse(o => { if (!o.visible) return; const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; for (const m of ms) for (const k in m) { const t = m[k]; if (t && t.isTexture && !t.isRenderTargetTexture) texs.add(t); } });
    window.__stage?.('uploading textures'); let n = 0; for (const t of texs) { renderer.initTexture(t); if (++n % 6 === 0) await frame(); }
  } catch (e) { console.warn('[warmup]', e); }
  console.info('[warmup] done in', Math.round(performance.now() - W0), 'ms, programs', renderer.info.programs?.length);
}
window.__stage?.('warming up the graphics');
await warmup();
document.getElementById('loading')?.classList.add('done');
document.body.classList.add('intro-mode');
updateMissionUI();
animate();

// ---------------- test/debug surface (read-only state; helpers only with ?test) ----------------
window.__renderer = renderer; window.__scene = scene; if (TEST) window.__THREE = THREE;
window.__ag = {
  state: () => ({ mode, missionStage, x: player.x, z: player.z, y: player.y, heading: activeCar ? activeCar.state.heading : player.heading,
    car: activeCar ? activeCar.name : null, speed: activeCar ? Math.hypot(activeCar.state.vx, activeCar.state.vz) : player.speed,
    target: curTarget() ? { x: curTarget().x, z: curTarget().z } : null, mission: engine ? { ...engine.state, target: undefined } : null, finaleT, nearCar: nearestCar()?.name || null,
    cars: cars.map(c => ({ name: c.name, x: c.state.x, z: c.state.z })) }),
};
if (TEST) Object.assign(window.__ag, {
  teleport(x, z, h = 0) { if (activeCar) { Object.assign(activeCar.state, { x, z, heading: h, vx: 0, vz: 0 }); } player.x = x; player.z = z; player.heading = h; },
  finale() { missionStage = 2; reachMarker(); },
  camera: () => ({ p: camera.position.toArray(), fov: camera.fov }),
  life: () => life,
  jumpY: () => player.jy,
  rigY: () => +rig.root.position.y.toFixed(3),
  cam: (px, py, pz, lx, ly, lz) => { cameraOverride = px == null ? null : () => { camera.position.set(px, py, pz); camera.lookAt(lx, ly, lz); }; },
  rigRot: () => rig.root.rotation.toArray().slice(0, 3).map(v => +v.toFixed(3)),
  rival: () => { const r = engine?.state?.rival; return r ? { x: r.state.x, z: r.state.z, heading: r.state.heading, v: Math.hypot(r.state.vx || 0, r.state.vz || 0) } : null; },
  gaelle: () => ({ mode: gaelle.state, visible: gaelle.root.visible, passenger, x: +gaelle.position.x.toFixed(1), z: +gaelle.position.z.toFixed(1) }),
  setHero(px, py, pz, lx, ly, lz) { HERO.pos.set(px, py, pz); HERO.look.set(lx, ly, lz); introT = 99; },
});
