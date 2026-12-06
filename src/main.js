import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { stepVehicle, DEFAULT_VEHICLE } from './vehiclePhysics.js';
import { buildWorld, makeSky, LAYOUT, glowSprite } from './world.js';
import { makeAvatar, animateAvatar } from './avatar.js';
import { makeCarModel } from './cars.js';
import { buildRooftop, Fireworks } from './fx.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const TEST = params.has('test');

// ---------------- renderer / post ----------------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
const DPR = Math.min(devicePixelRatio || 1, 1.75);
renderer.setPixelRatio(DPR);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
$('game').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x47204f, 0.0024);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 2200);

const rt = new THREE.WebGLRenderTarget(innerWidth * DPR, innerHeight * DPR, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.5, 0.6, 0.86);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// ---------------- sky + environment lighting ----------------
const sky = makeSky(); scene.add(sky);
{
  const envScene = new THREE.Scene();
  const envSky = makeSky(); envSky.scale.setScalar(0.05); envScene.add(envSky);
  // a few bright "city" panels so chrome and paint pick up neon
  const panel = (c, x, y, z, w, h) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); envScene.add(m); };
  panel(new THREE.Color(3, 0.6, 2), 30, 6, 10, 14, 2); panel(new THREE.Color(0.5, 2, 3), -28, 5, 18, 10, 2);
  panel(new THREE.Color(3, 2, 1.2), 10, 8, -32, 16, 3); panel(new THREE.Color(2.5, 1.2, 0.6), -20, 3, -30, 20, 1.5);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
  pmrem.dispose();
}
scene.add(new THREE.HemisphereLight(0xc99ae6, 0x140818, 0.4));
const sun = new THREE.DirectionalLight(0xff9f86, 2.1);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 400 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const rim = new THREE.DirectionalLight(0x7fb8ff, 0.5); rim.position.set(80, 40, 120); scene.add(rim);

const world = buildWorld(scene);
const rooftop = buildRooftop(scene, world.hotel);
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
        float sheen = 0.16 + 0.84 * smoothstep(0.25, 0.8, puddle);
        vec4 uv = vUv;
        float rip = sin(vW.x*1.7 + uTime*0.8) * cos(vW.z*1.3 - uTime*0.6);
        uv.x += rip * 0.0025 * (1.0 - puddle) * uv.w;
        vec3 refl = texture2DProj(tDiffuse, uv).rgb;
        vec3 V = normalize(cameraPosition - vW);
        float fres = 0.05 + 0.95 * pow(1.0 - clamp(V.y, 0.0, 1.0), 5.0);
        float lum = dot(refl, vec3(0.3, 0.55, 0.15));
        // keep bright neon & lamps, mute the broad sky so the street stays dark
        vec3 col = refl * mix(0.07, 1.0, smoothstep(0.85, 2.2, lum));
        gl_FragColor = vec4(col * sheen * (0.25 + 0.75 * fres), 1.0);
      }`,
  }));
  m.rotation.x = -Math.PI / 2; m.position.set(0, 0.075, 72); m.layers.set(1); m.renderOrder = 2;
  m.onBeforeRender = () => { texMat.multiplyMatrices(world.water.material.uniforms.textureMatrix.value, new THREE.Matrix4().copy(world.water.matrixWorld).invert()); };
  scene.add(m);
  return m;
})();

// ---------------- avatar ----------------
const rig = makeAvatar();
scene.add(rig.root);
const player = { x: -62, z: -45.8, y: 0, heading: -Math.PI / 2, speed: 0 };

const keyLight = new THREE.SpotLight(0xffe6d6, 14, 14, 0.5, 0.9, 1.4);
scene.add(keyLight, keyLight.target);
// ---------------- cars ----------------
const CAR_DEFS = [
  { name: 'MARINA GT', kind: 'sport', color: 0xc01673, x: -62, z: -47.25, heading: 0, opts: { underglow: 0xff4fbf }, cfg: { enginePower: 16, maxSpeed: 50 } },
  { name: 'SOLSTICE CABRIO', kind: 'cabrio', color: 0xf2dcc6, x: -100, z: -44.5, heading: 0, opts: { goldRims: true }, cfg: { enginePower: 13, maxSpeed: 44, turnRate: 2.9 } },
  { name: 'NOCTURNE S', kind: 'sport', color: 0x252a4a, x: 4.4, z: 14, heading: Math.PI / 2, opts: {}, cfg: { enginePower: 18, maxSpeed: 55 } },
  { name: 'PEARL TOURER', kind: 'tourer', color: 0xece6dc, x: 12, z: 104.4, heading: 0, opts: { goldRims: true }, cfg: { enginePower: 12, maxSpeed: 42, turnRate: 2.45 } },
];
const cars = CAR_DEFS.map(d => {
  const mesh = makeCarModel(d.kind, d.color, d.opts);
  scene.add(mesh);
  const car = { ...d, mesh, cfg: { ...DEFAULT_VEHICLE, ...d.cfg }, state: { x: d.x, z: d.z, heading: d.heading, vx: 0, vz: 0 }, wheelSpin: 0 };
  placeCar(car);
  return car;
});
const headlight = new THREE.SpotLight(0xfff0dd, 0, 45, 0.5, 0.6, 1.2);
scene.add(headlight, headlight.target);
function placeCar(car) {
  car.mesh.position.set(car.state.x, 0, car.state.z);
  car.mesh.rotation.y = car.state.heading + Math.PI / 2;
}

// ---------------- mission ----------------
const route = [
  { x: -10, z: -30, title: 'The first signal', toast: 'SIGNAL 1 OF 3 FOUND', copy: '“The bay is putting on a show tonight. Head inland — follow the lights to Night Bloom.”' },
  { x: 28, z: 100, title: 'Night Bloom', toast: 'SIGNAL 2 OF 3 FOUND', copy: '“You always make the city feel brighter. One more stop: Hotel Solara, back on the water.”' },
  { x: 82.5, z: -27, title: 'Hotel Solara', toast: 'SIGNAL 3 OF 3 FOUND', copy: '“Take the elevator all the way up.”' },
];
const MISSION_UI = [
  { title: 'Find the first signal', copy: 'Take the Marina GT and follow the waterfront east to the golden light.', count: 'SIGNAL 1 OF 3' },
  { title: 'Follow the lights', copy: 'Drive inland to the Night Bloom gardens. Any car will do.', count: 'SIGNAL 2 OF 3' },
  { title: 'One last turn', copy: 'Back to the water — Hotel Solara is waiting.', count: 'SIGNAL 3 OF 3' },
];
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
  const light = new THREE.PointLight(0xff9ad6, 30, 22, 1.6); light.position.y = 3; marker.add(light);
}

// ---------------- state ----------------
let mode = 'intro';           // intro | play | finale
let activeCar = null;
let elapsed = 0, introT = 0, startT = -1, finaleT = -1;
let mouseYaw = 0, mousePitch = 0, mouseIdle = 9;
let camYaw = player.heading;
const keys = Object.create(null);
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
  for (const c of cars) {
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
const actorPos = () => activeCar ? activeCar.state : player;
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
  $('mission-copy').textContent = missionStage < 3 ? ui.copy : 'Hotel Solara · Rooftop';
  $('mission-count').textContent = missionStage < 3 ? ui.count : 'COMPLETE';
  $('mission-progress').style.width = (missionStage / 3 * 100) + '%';
  const r = route[missionStage];
  marker.visible = !!r && mode === 'play';
  if (r) marker.position.set(r.x, 0, r.z);
}

// ---------------- audio ----------------
const audio = (() => {
  let ctx = null, master = null, engOsc = null, engGain = null, engFilter = null, on = true;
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
      engOsc = ctx.createOscillator(); engOsc.type = 'sawtooth'; engOsc.frequency.value = 50;
      engFilter = ctx.createBiquadFilter(); engFilter.type = 'lowpass'; engFilter.frequency.value = 420;
      engGain = ctx.createGain(); engGain.gain.value = 0; engOsc.connect(engFilter); engFilter.connect(engGain); engGain.connect(master); engOsc.start();
    } catch (e) { ctx = null; }
  }
  function tone(f, t0, dur, vol = 0.12, type = 'sine') {
    if (!ctx) return; const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  return {
    init,
    toggle() { on = !on; if (master) master.gain.setTargetAtTime(on ? 0.5 : 0, ctx.currentTime, 0.1); return on; },
    engine(speed, active) { if (!ctx) return; const t = ctx.currentTime; engOsc.frequency.setTargetAtTime(42 + speed * 1.9, t, 0.08); engFilter.frequency.setTargetAtTime(300 + speed * 9, t, 0.1); engGain.gain.setTargetAtTime(active ? 0.05 + Math.min(speed / 900, 0.05) : 0, t, 0.15); },
    chime() { if (!ctx) return; const n = ctx.currentTime; [659.25, 830.61, 987.77, 1318.5].forEach((f, i) => tone(f, n + i * 0.09, 0.9, 0.1)); },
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
$('sound').addEventListener('click', () => { audio.init(); $('sound').textContent = audio.toggle() ? 'SOUND ON' : 'SOUND OFF'; });

// ---------------- interaction ----------------
function interact() {
  if (mode !== 'play') return;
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
  const car = nearestCar();
  if (car) {
    activeCar = car; rig.root.visible = false; audio.door();
    camYaw = lerpAngle(camYaw, car.state.heading, 0.6);
    toast(car.name);
    if (missionStage === 0 && !interact.noted) { interact.noted = true; message('“The first light is waiting by the water. Follow the waterfront east.”', 'A NOTE ON THE PASSENGER SEAT'); }
  }
}

function reachMarker() {
  const r = route[missionStage];
  audio.chime(); toast(r.toast);
  missionStage++;
  if (missionStage < 3) { message(r.copy, r.title.toUpperCase()); updateMissionUI(); }
  else { updateMissionUI(); message(r.copy, 'HOTEL SOLARA'); startFinale(); }
}

// ---------------- input ----------------
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if ((e.code === 'KeyE' || e.code === 'KeyF') && !e.repeat) interact();
  if (e.code === 'Enter' && mode === 'intro') startGame();
  if (e.code === 'KeyC' && !e.repeat) { camFar = !camFar; }
  if (e.code === 'KeyM' && !e.repeat) { $('sound').click(); }
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
let camFar = false;
renderer.domElement.addEventListener('click', () => { if (mode === 'play' && !document.pointerLockElement && innerWidth > 700) renderer.domElement.requestPointerLock?.(); });
addEventListener('mousemove', e => {
  if (document.pointerLockElement !== renderer.domElement) return;
  mouseYaw -= e.movementX * 0.0025; mousePitch = THREE.MathUtils.clamp(mousePitch + e.movementY * 0.0015, -0.35, 0.5); mouseIdle = 0;
});
$('start').addEventListener('click', startGame);
$('replay').addEventListener('click', () => location.reload());
$('cruise').addEventListener('click', endFinaleKeepCruising);
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); bloom.setSize(innerWidth, innerHeight);
});

function startGame() {
  if (mode !== 'intro') return;
  mode = 'play'; startT = elapsed;
  player.heading = 0; camYaw = 0;
  document.body.classList.remove('intro-mode');
  $('intro').classList.add('hidden');
  audio.init();
  updateMissionUI();
  setTimeout(() => toast('Your Marina GT is right behind you · press E'), 900);
}

// ---------------- finale ----------------
let finaleStage = 0;
function startFinale() {
  if (mode === 'finale') return;
  mode = 'finale'; finaleT = 0; finaleStage = 0;
  marker.visible = false;
  document.body.classList.add('cinematic');
  if (document.pointerLockElement) document.exitPointerLock();
  $('fade').classList.add('show');
  $('caption').innerHTML = '<span>HOTEL SOLARA</span>Rooftop · 9:58 PM';
}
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
  rig.root.position.set(player.x, player.y, player.z);
  rig.root.rotation.y = player.heading + Math.PI / 2;
  animateAvatar(rig, dt, walking ? 1.7 : 0, pose);

  rooftop.update(dt, elapsed, { lights: clamp01((ft - 0.6) / 3.5), sign: clamp01((ft - 6.2) / 3.2) });
  // fireworks schedule
  if (ft > 1.6) {
    finaleStage < 2 && (finaleStage = 2, audio.birthday());
    updateFinale.acc = (updateFinale.acc || 0) + dt;
    const rate = ft < 9 ? 0.55 : 0.95;
    if (updateFinale.acc > rate) {
      updateFinale.acc = 0;
      const overBay = ft < 5.6 ? true : Math.random() < 0.5;
      const to = overBay ? new THREE.Vector3(o.x - 45 + Math.random() * 60, 54 + Math.random() * 16, -55 - Math.random() * 35)
                         : new THREE.Vector3(o.x - 30 + Math.random() * 60, 70 + Math.random() * 25, o.z + 40 + Math.random() * 40);
      fireworks.launch(new THREE.Vector3(to.x + (Math.random() - 0.5) * 10, overBay ? 0 : 20, to.z), to);
    }
  }
  if (ft > 10.5 && finaleStage < 3) { finaleStage = 3; $('finale').classList.add('show'); }

  // camera shots
  const head = new THREE.Vector3(player.x, R + 1.62, player.z);
  let pos, look, fov = 42;
  if (ft < 5.6) {
    // A: low follow from behind as she walks toward the bay and the first fireworks
    const k = ease(clamp01(ft / 5.6));
    pos = new THREE.Vector3(player.x + 0.75, R + 1.55 + k * 0.25, player.z + 2.4 + k * 0.6);
    look = new THREE.Vector3(player.x - 1.2, R + 2.6 + k * 5, player.z - 25);
    fov = 50;
  } else if (ft < 11.5) {
    // B: wide exterior crane revealing the rooftop, the sign and the skyline
    const k = ease(clamp01((ft - 5.6) / 5.9));
    const ang = -0.95 + k * 0.55;
    const rad = 46 - k * 12;
    pos = new THREE.Vector3(o.x + Math.sin(ang) * rad, R + 6 + (1 - k) * 10, o.z - Math.cos(ang) * rad);
    look = new THREE.Vector3(o.x, R + 3.5, o.z + 2);
    fov = 44;
  } else {
    // C: portrait — Christelle on the right third, the neon signature glowing beside her
    const k = ease(clamp01((ft - 11.5) / 10));
    const sway = Math.sin(ft * 0.15) * 0.25;
    pos = new THREE.Vector3(player.x + 2.6 + sway - k * 0.4, R + 1.55 + k * 0.15, player.z - 3.6 + k * 0.5);
    look = new THREE.Vector3(player.x - 0.9 - k * 0.2, R + 2.55, player.z + 6);
    fov = 46;
  }
  const blend = updateFinale.lastShot !== (ft < 5.6 ? 0 : ft < 11.5 ? 1 : 2) ? 1 : 1 - Math.exp(-6 * dt);
  updateFinale.lastShot = ft < 5.6 ? 0 : ft < 11.5 ? 1 : 2;
  camera.position.lerp(pos, blend);
  camera.fov += (fov - camera.fov) * blend; camera.updateProjectionMatrix();
  updateFinale.look = updateFinale.look || look.clone();
  updateFinale.look.lerp(look, blend);
  camera.lookAt(updateFinale.look);
}
function endFinaleKeepCruising() {
  $('finale').classList.remove('show');
  document.body.classList.remove('cinematic');
  const c = cars.reduce((a, b) => Math.hypot(b.state.x - 82, b.state.z + 27) < Math.hypot(a.state.x - 82, a.state.z + 27) ? b : a);
  player.y = 0; player.x = c.state.x - Math.sin(c.state.heading) * 2.4; player.z = c.state.z - Math.cos(c.state.heading) * 2.4;
  if (blocked(player.x, player.z, 0.4)) { player.x = c.state.x + Math.sin(c.state.heading) * 2.4; player.z = c.state.z + Math.cos(c.state.heading) * 2.4; }
  mode = 'play'; missionStage = 3; updateMissionUI();
  toast('The night is yours · keep cruising');
}

// ---------------- camera ----------------
function cameraClip(target, desired) {
  // march from the target toward the desired camera spot; stop before entering a building
  const steps = 20; let last = target.clone();
  for (let i = 1; i <= steps; i++) {
    const p = target.clone().lerp(desired, i / steps);
    for (const b of world.solids) if (Math.abs(p.x - b.x) < b.hx + 0.6 && Math.abs(p.z - b.z) < b.hz + 0.6 && p.y < b.h + 1.2) return last;
    last = p;
  }
  return desired;
}
const HERO = { pos: new THREE.Vector3(-60.3, 1.3, -43.0), look: new THREE.Vector3(-63.9, 1.72, -47.0) };
const OPEN = { pos: new THREE.Vector3(-20, 34, -128), look: new THREE.Vector3(-62, 4, -46) };
function updateCamera(dt) {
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
  const a = actorPos();
  const heading = activeCar ? activeCar.state.heading : player.heading;
  const speed = activeCar ? Math.hypot(a.vx, a.vz) : player.speed;
  mouseIdle += dt;
  if (activeCar && mouseIdle > 1.6) mouseYaw *= Math.exp(-2.5 * dt);
  if (!activeCar) { player.heading += mouseYaw; mouseYaw = 0; }
  const followRate = activeCar ? 3.2 + speed * 0.04 : 5;
  camYaw = lerpAngle(camYaw, heading, 1 - Math.exp(-followRate * dt));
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
  const fov = 52 + (activeCar ? Math.min(14, speed * 0.32) : 0);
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
  const r = route[missionStage];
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
  const r = route[missionStage], el = $('waypoint');
  if (!r || mode !== 'play') { el.classList.remove('show'); return; }
  const a = actorPos();
  const d = Math.hypot(r.x - a.x, r.z - a.z);
  const p = new THREE.Vector3(r.x, 5, r.z).project(camera);
  const behind = p.z > 1;
  let sx = (p.x * 0.5 + 0.5) * innerWidth, sy = (-p.y * 0.5 + 0.5) * innerHeight;
  if (behind) { sx = innerWidth - sx; sy = innerHeight - 90; }
  const pad = 70; sx = Math.max(pad, Math.min(innerWidth - pad, sx)); sy = Math.max(110, Math.min(innerHeight - 120, sy));
  el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%,-50%)`;
  el.querySelector('b').textContent = Math.round(d) + ' m';
  el.querySelector('span').textContent = route[missionStage].title.toUpperCase();
  el.classList.add('show');
}

// ---------------- main loop ----------------
let mmTimer = 0;
const clock = new THREE.Clock();
function update(dt) {
  elapsed += dt;
  world.water.material.uniforms.uTime.value = elapsed; wet.material.uniforms.uTime.value = elapsed;
  sky.material.uniforms.uTime.value = elapsed;
  marker.userData.beam.material.uniforms.uTime.value = elapsed;
  marker.userData.orb.position.y = 4.2 + Math.sin(elapsed * 2) * 0.35;
  marker.rotation.y += dt * 0.5;
  world.yachts.forEach(y => { y.position.y = Math.sin(elapsed * 0.9 + y.userData.phase) * 0.08; y.rotation.z = Math.sin(elapsed * 0.7 + y.userData.phase) * 0.015; });
  world.beacons.forEach((b, i) => b.visible = Math.sin(elapsed * 2.2 + i) > -0.2);
  fireworks.update(dt);
  if (toastTimer > 0 && (toastTimer -= dt) <= 0) $('toast').classList.remove('show');
  if (messageTimer > 0 && (messageTimer -= dt) <= 0) $('message').classList.remove('show');

  if (mode === 'intro') {
    introT += dt;
    rig.root.position.set(player.x, 0, player.z); rig.root.rotation.y = player.heading + Math.PI / 2;
    animateAvatar(rig, dt, 0, 'lean');
    rooftop.update(dt, elapsed, { lights: 0, sign: 0 });
  } else if (mode === 'play') {
    const fwd = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    const steer = (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0);
    if (activeCar) {
      const prev = activeCar.state;
      const handbrake = !!(keys.ShiftLeft || keys.ShiftRight || keys.Space);
      let next = stepVehicle(prev, { throttle: fwd, steer, handbrake }, activeCar.cfg, dt);
      if (carBlocked(next.x, next.z, next.heading, activeCar)) {
        // slide along walls: try each axis separately, else bounce
        if (!carBlocked(next.x, prev.z, next.heading, activeCar)) { next.z = prev.z; next.vz *= -0.2; next.vx *= 0.9; }
        else if (!carBlocked(prev.x, next.z, next.heading, activeCar)) { next.x = prev.x; next.vx *= -0.2; next.vz *= 0.9; }
        else { next = { ...prev, heading: carBlocked(prev.x, prev.z, next.heading, activeCar) ? prev.heading : next.heading, vx: -prev.vx * 0.25, vz: -prev.vz * 0.25 }; }
      }
      activeCar.state = next;
      player.x = next.x; player.z = next.z;
      const kmh = Math.hypot(next.vx, next.vz) * 3.6;
      $('speed').textContent = String(Math.round(kmh)).padStart(3, '0');
      $('speed-fill').style.width = Math.min(100, kmh / 1.9) + '%';
      audio.engine(kmh, true);
    } else {
      audio.engine(0, false);
      player.heading += steer * 2.6 * dt;
      const sprint = keys.ShiftLeft || keys.ShiftRight;
      const target = fwd * (sprint ? 8.5 : 4.2) * (fwd < 0 ? 0.6 : 1);
      player.speed += (Math.abs(target) - player.speed) * (1 - Math.exp(-10 * dt));
      const v = Math.sign(target || 0) * player.speed;
      const nx = player.x + Math.cos(player.heading) * v * dt, nz = player.z - Math.sin(player.heading) * v * dt;
      const ok = (x, z) => !blocked(x, z, 0.4) && !offMap(x, z) && !cars.some(c => carPoints(c.state).some(([cx, cz]) => Math.hypot(cx - x, cz - z) < 1.35));
      if (ok(nx, nz)) { player.x = nx; player.z = nz; } else if (ok(nx, player.z)) player.x = nx; else if (ok(player.x, nz)) player.z = nz;
      rig.root.position.set(player.x, 0, player.z);
      rig.root.rotation.y = player.heading + Math.PI / 2;
      animateAvatar(rig, dt, player.speed * (target ? 1 : 0), 'auto');
      const near = nearestCar();
      $('interaction').classList.toggle('show', !!near);
      if (near) $('interaction-label').textContent = 'GET IN · ' + near.name;
    }
    if (activeCar) $('interaction').classList.remove('show');
    $('car-info').classList.toggle('active', !!activeCar);
    if (activeCar) $('car-name').textContent = activeCar.name;
    const r = route[missionStage];
    if (r && Math.hypot(r.x - player.x, r.z - player.z) < 7.5) reachMarker();
    rooftop.update(dt, elapsed, { lights: missionStage >= 3 ? 1 : 0, sign: missionStage >= 3 ? 1 : 0 });
  } else if (mode === 'finale') {
    audio.engine(0, false);
    updateFinale(dt);
  }
  // cars: wheels + headlight
  for (const c of cars) {
    placeCar(c);
    const v = Math.cos(c.state.heading) * c.state.vx - Math.sin(c.state.heading) * c.state.vz;
    c.wheelSpin += v * dt / c.mesh.userData.spec.r;
    c.mesh.userData.wheels.forEach((w, i) => { w.rotation.x = c.wheelSpin; if (i % 2 === 1 && c === activeCar) w.rotation.y = 0; });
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
  { // soft key light from just above the camera onto Christelle
    const head = new THREE.Vector3(rig.root.position.x, rig.root.position.y + 1.6, rig.root.position.z);
    keyLight.position.copy(camera.position).add(new THREE.Vector3(0, 1.2, 0)).lerp(head, 0.35);
    keyLight.target.position.copy(head);
    keyLight.intensity = rig.root.visible ? (mode === 'intro' ? 3.2 : mode === 'finale' ? 3 : 1.8) : 0;
  }
  mmTimer -= dt; if (mmTimer <= 0 && mode !== 'intro') { drawMinimap(); mmTimer = 0.05; }
  updateWaypoint();
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  update(dt);
  composer.render();
}
document.body.classList.add('intro-mode');
updateMissionUI();
animate();

// ---------------- test/debug surface (read-only state; helpers only with ?test) ----------------
window.__ag = {
  state: () => ({ mode, missionStage, x: player.x, z: player.z, y: player.y, heading: activeCar ? activeCar.state.heading : player.heading,
    car: activeCar ? activeCar.name : null, speed: activeCar ? Math.hypot(activeCar.state.vx, activeCar.state.vz) : player.speed,
    target: route[missionStage] ? { x: route[missionStage].x, z: route[missionStage].z } : null, finaleT, nearCar: nearestCar()?.name || null,
    cars: cars.map(c => ({ name: c.name, x: c.state.x, z: c.state.z })) }),
};
if (TEST) Object.assign(window.__ag, {
  teleport(x, z, h = 0) { if (activeCar) { Object.assign(activeCar.state, { x, z, heading: h, vx: 0, vz: 0 }); } player.x = x; player.z = z; player.heading = h; },
  finale() { missionStage = 2; reachMarker(); },
  camera: () => ({ p: camera.position.toArray(), fov: camera.fov }),
  setHero(px, py, pz, lx, ly, lz) { HERO.pos.set(px, py, pz); HERO.look.set(lx, ly, lz); introT = 99; },
});
