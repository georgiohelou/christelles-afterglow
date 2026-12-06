// Drivable boats for 04 Bay: two sport cruisers docked along the pier plus the superyacht nearest the pier.
// Arcade boat physics (thrust, speed-dependent rudder, drift, planing, waves), V-wake ribbons, bow spray,
// WebAudio engine rumble, chase camera, and Christelle seated at the helm.
// Self-contained: no edits to other modules needed — see BOATS_INTEGRATION.md for the hooks in main.js.
//
// Conventions (same as main.js): heading h → forward = (cos h, 0, -sin h); A/D add/subtract heading;
// a model whose bow points +Z is shown with rotation.y = h + π/2.
import * as THREE_NS from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

const WATER_Y = -0.35;
const PIER_X = -81;

// Static marina boats (marina.js instanceGLB placements) as collision capsules: [x, z, ry, length, width].
// Raw models lie along X, so their axis is (cos ry, -sin ry).
const DEFAULT_STATIC = [
  [-75, -60, -0.2, 12.2, 2.8], [-88, -60, 0.15, 12.2, 2.8], [-20, -60, 0.05, 13.2, 3.0],   // speedboat_cruiser ×1.2/1.3
  [-70, -79, 1.2, 6.0, 2.0], [-92, -80, -0.9, 6.0, 2.0],                                    // motorboat_small
  [-140, -64, 0.3, 9, 3.2], [-128, -88, -0.4, 10, 3.4], [10, -64, 0.1, 9, 3.2], [26, -86, 0.6, 8.6, 3.1], // sailboats
];

const SPECS = {
  cruiser: {
    kind: 'cruiser', length: 10, maxSpeed: 24, accel: 6.5, revFactor: 0.3, coast: 0.16,
    turnRate: 0.95, turnResp: 3.0, latGrip: 2.0, lowSpeedSteer: 0.22,
    planeLift: 0.085, squat: 0.03, liftY: 0.18, rollK: 0.0085, draft: 0.5,
    cam: { dist: 13, height: 4.4, look: 9, fov: 54, speedPull: 0.22 },
    wake: { age: 7, spread: 0.33, alpha: 0.7 }, spray: 1,
    engine: { base: 42, range: 2.1, cutoff: 380 },
    helm: [-0.45, 0.8, -1.35],      // local metres: x (+port / −starboard), y above keel, z (+bow)
    boardSpeed: 3.5,
  },
  yacht: {
    kind: 'yacht', length: 29, maxSpeed: 9.5, accel: 1.05, revFactor: 0.4, coast: 0.045,
    turnRate: 0.2, turnResp: 0.65, latGrip: 1.1, lowSpeedSteer: 0.35,
    planeLift: 0.012, squat: 0.006, liftY: 0.05, rollK: -0.006, draft: 0,
    cam: { dist: 44, height: 16, look: 22, fov: 52, speedPull: 0.6 },
    wake: { age: 11, spread: 0.3, alpha: 0.6 }, spray: 0.35,
    engine: { base: 27, range: 1.3, cutoff: 260 },
    helm: [0, 7.2, 1.0],
    boardSpeed: 1.6,
  },
};

// ---------------------------------------------------------------- helpers
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (k, dt) => 1 - Math.exp(-k * dt);
function waveH(x, z, t) {
  return 0.07 * Math.sin(x * 0.31 + t * 1.1 + Math.sin(z * 0.23)) + 0.05 * Math.sin(z * 0.27 - t * 0.9 + 1.3) + 0.03 * Math.sin((x + z) * 0.6 + t * 1.7);
}
function canvasTex(THREE, w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d', { willReadFrequently: true }), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function normaliseModel(THREE, object, length, flip) {
  object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object);
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const inner = new THREE.Group(); inner.add(object);
  const alongX = size.x > size.z;
  inner.scale.setScalar(length / (alongX ? size.x : size.z));
  object.position.sub(new THREE.Vector3(c.x, box.min.y, c.z));
  inner.rotation.y = (alongX ? -Math.PI / 2 : 0) + (flip ? Math.PI : 0);
  const outer = new THREE.Group(); outer.add(inner);
  return { outer, width: (alongX ? size.z : size.x) * inner.scale.x, height: size.y * inner.scale.x };
}
function segPoint(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1);
  return [ax + dx * t, az + dz * t];
}
function capsule(x, z, dirx, dirz, length, width) {
  const rad = width / 2, half = Math.max(0, length / 2 - rad);
  return { ax: x - dirx * half, az: z - dirz * half, bx: x + dirx * half, bz: z + dirz * half, r: rad };
}

// ---------------------------------------------------------------- module
export function createBoats(opts) {
  const THREE = opts.THREE || THREE_NS;
  const { scene, camera, world, getPlayer, getRig, keys } = opts;
  const toast = opts.toast || (() => {});
  const getCamFar = opts.getCamFar || (() => false);
  const canStandUser = opts.canStand || null;
  const boats = [];
  const state = { driving: null, name: null, speed: 0, kmh: 0, throttle: 0, camYaw: 0, ready: false };
  let time = 0;

  // ---------- shared FX resources ----------
  // foam alpha: blobs tiled along the trail (v), soft falloff across the ribbon (u, clamped)
  const foamTex = canvasTex(THREE, 128, 256, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 700; i++) {
      const x = w * (0.1 + 0.8 * r()), y = r() * h, rad = 2 + r() * 8, a = 0.18 + r() * 0.5;
      for (const oy of [-h, 0, h]) {
        const gr = g.createRadialGradient(x, y + oy, 0, x, y + oy, rad); gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(x - rad, y + oy - rad, rad * 2, rad * 2);
      }
    }
    const img = g.getImageData(0, 0, w, h), d = img.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = x / (w - 1), edge = Math.pow(Math.sin(Math.PI * t), 1.5), k = (y * w + x) * 4;
      const v = Math.min(255, (d[k] * 0.85 + 40) * edge);
      d[k] = d[k + 1] = d[k + 2] = v;
    }
    g.putImageData(img, 0, 0);
  });
  foamTex.wrapS = THREE.ClampToEdgeWrapping; foamTex.wrapT = THREE.RepeatWrapping; foamTex.colorSpace = THREE.NoColorSpace;
  const wakeMat = new THREE.MeshBasicMaterial({ color: 0xf6eef4, alphaMap: foamTex, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
  const dropTex = canvasTex(THREE, 64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });

  // spray: one shared pool
  const SPRAY_N = 600;
  const spray = { pos: new Float32Array(SPRAY_N * 3), vel: new Float32Array(SPRAY_N * 3), life: new Float32Array(SPRAY_N), max: new Float32Array(SPRAY_N).fill(1), col: new Float32Array(SPRAY_N * 4), next: 0 };
  const sprayGeo = new THREE.BufferGeometry();
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(spray.pos, 3).setUsage(THREE.DynamicDrawUsage));
  sprayGeo.setAttribute('color', new THREE.BufferAttribute(spray.col, 4).setUsage(THREE.DynamicDrawUsage));
  const sprayPts = new THREE.Points(sprayGeo, new THREE.PointsMaterial({ size: 0.42, map: dropTex, vertexColors: true, transparent: true, depthWrite: false, color: 0xfff6fb, sizeAttenuation: true }));
  sprayPts.frustumCulled = false; sprayPts.renderOrder = 3; scene.add(sprayPts);
  function emitSpray(x, y, z, vx, vy, vz, life) {
    const i = spray.next; spray.next = (spray.next + 1) % SPRAY_N;
    spray.pos.set([x, y, z], i * 3); spray.vel.set([vx, vy, vz], i * 3); spray.life[i] = life; spray.max[i] = life;
  }
  function updateSpray(dt) {
    for (let i = 0; i < SPRAY_N; i++) {
      if (spray.life[i] <= 0) { spray.col[i * 4 + 3] = 0; continue; }
      spray.life[i] -= dt;
      const k = i * 3;
      spray.vel[k + 1] -= 9.8 * dt;
      const drag = Math.exp(-1.2 * dt); spray.vel[k] *= drag; spray.vel[k + 2] *= drag;
      spray.pos[k] += spray.vel[k] * dt; spray.pos[k + 1] += spray.vel[k + 1] * dt; spray.pos[k + 2] += spray.vel[k + 2] * dt;
      if (spray.pos[k + 1] < WATER_Y) spray.life[i] = 0;
      const a = clamp(spray.life[i] / spray.max[i], 0, 1);
      spray.col.set([1, 1, 1, a * a * 0.6], i * 4);
    }
    sprayGeo.attributes.position.needsUpdate = true; sprayGeo.attributes.color.needsUpdate = true;
  }

  // wake ribbons per boat: 3 strips (port arm, starboard arm, centre wash)
  const WAKE_N = 110;
  function makeWake() {
    const verts = 3 * WAKE_N * 2;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(verts * 4), 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(verts * 2), 2).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let s = 0; s < 3; s++) for (let i = 0; i < WAKE_N - 1; i++) { const a = (s * WAKE_N + i) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, wakeMat); mesh.frustumCulled = false; mesh.renderOrder = 2;
    scene.add(mesh);
    return { mesh, samples: [], emitT: 0, dist: 0 };
  }
  function updateWake(b, dt) {
    const w = b.wake, sp = b.spec, st = b.st;
    const f = [Math.cos(st.heading), -Math.sin(st.heading)], s = [Math.sin(st.heading), Math.cos(st.heading)];
    const speed = Math.hypot(st.vx, st.vz);
    for (const smp of w.samples) smp.age += dt;
    while (w.samples.length && w.samples[w.samples.length - 1].age > sp.wake.age) w.samples.pop();
    const sternX = st.x - f[0] * sp.length * 0.47, sternZ = st.z - f[1] * sp.length * 0.47;
    w.emitT -= dt;
    if (speed > 0.6 && w.emitT <= 0) {
      w.emitT = sp.kind === 'yacht' ? 0.12 : 0.07;
      const last = w.samples[0]; if (last) w.dist += Math.hypot(sternX - last.x, sternZ - last.z);
      w.samples.unshift({ x: sternX, z: sternZ, sx: s[0], sz: s[1], v: speed, age: 0, d: w.dist });
      if (w.samples.length > WAKE_N - 1) w.samples.length = WAKE_N - 1;
    }
    const pos = w.mesh.geometry.attributes.position.array, col = w.mesh.geometry.attributes.color.array, uv = w.mesh.geometry.attributes.uv.array;
    const list = [{ x: sternX, z: sternZ, sx: s[0], sz: s[1], v: speed, age: 0, d: w.dist + (w.samples[0] ? Math.hypot(sternX - w.samples[0].x, sternZ - w.samples[0].z) : 0) }, ...w.samples];
    const halfW = b.width * 0.42, vmax = sp.maxSpeed;
    for (let strip = 0; strip < 3; strip++) {
      const sign = strip === 0 ? 1 : strip === 1 ? -1 : 0;
      for (let i = 0; i < WAKE_N; i++) {
        const smp = list[Math.min(i, list.length - 1)], dead = i >= list.length;
        const a = smp.age, life = sp.wake.age * (sign === 0 ? 0.5 : 1);
        let off, wid, alpha;
        const vk = Math.pow(clamp(smp.v / vmax, 0, 1), 0.6);
        if (sign) {
          off = sign * (halfW + Math.min(60, sp.wake.spread * smp.v * a));
          wid = 0.35 + Math.min(5, 0.55 * a + 0.08 * smp.v * a);
          alpha = sp.wake.alpha * vk * Math.pow(clamp(1 - a / life, 0, 1), 1.6) * smooth(0, 0.25, a + 0.05);
        } else {
          off = 0; wid = b.width * 0.55 + Math.min(6, 0.9 * a);
          alpha = sp.wake.alpha * 0.9 * vk * Math.pow(clamp(1 - a / life, 0, 1), 1.6);
        }
        if (dead) alpha = 0;
        for (let e = 0; e < 2; e++) {
          const o = off + (e ? wid / 2 : -wid / 2), vi = (strip * WAKE_N + i) * 2 + e;
          pos[vi * 3] = smp.x + smp.sx * o; pos[vi * 3 + 1] = WATER_Y + 0.025 + strip * 0.004; pos[vi * 3 + 2] = smp.z + smp.sz * o;
          col[vi * 4] = col[vi * 4 + 1] = col[vi * 4 + 2] = 1; col[vi * 4 + 3] = clamp(alpha, 0, 1) * (i === 0 ? 0 : 1);
          uv[vi * 2] = e; uv[vi * 2 + 1] = smp.d / (sign ? 7 : 5) + a * 0.05;
        }
      }
    }
    const g = w.mesh.geometry; g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = g.attributes.uv.needsUpdate = true;
  }

  // ---------- audio ----------
  let actx = opts.audioCtx || null, aOut = null, eng = null, muted = false;
  function initAudio() {
    if (eng) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      aOut = actx.createGain(); aOut.gain.value = muted ? 0 : 1; aOut.connect(opts.audioOut || actx.destination);
      const o1 = actx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 40;
      const o2 = actx.createOscillator(); o2.type = 'square'; o2.frequency.value = 80; o2.detune.value = 7;
      const o2g = actx.createGain(); o2g.gain.value = 0.35;
      const lfo = actx.createOscillator(); lfo.frequency.value = 11; const lfoG = actx.createGain(); lfoG.gain.value = 0.25;
      const lp = actx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 300; lp.Q.value = 2.5;
      const eg = actx.createGain(); eg.gain.value = 0;
      const amp = actx.createGain(); amp.gain.value = 1; lfo.connect(lfoG); lfoG.connect(amp.gain);
      o1.connect(lp); o2.connect(o2g); o2g.connect(lp); lp.connect(amp); amp.connect(eg); eg.connect(aOut);
      const len = actx.sampleRate * 2, buf = actx.createBuffer(1, len, actx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const noise = actx.createBufferSource(); noise.buffer = buf; noise.loop = true;
      const bp = actx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = 0.6;
      const wg = actx.createGain(); wg.gain.value = 0; noise.connect(bp); bp.connect(wg); wg.connect(aOut);
      [o1, o2, lfo, noise].forEach(n => n.start());
      eng = { o1, o2, lp, eg, wg, bp, lfo };
    } catch (e) { console.warn('boat audio unavailable', e); eng = null; }
  }
  function updateAudio(b, thr, speedFrac) {
    if (!eng) return;
    const t = actx.currentTime;
    if (!b) { eng.eg.gain.setTargetAtTime(0, t, 0.25); eng.wg.gain.setTargetAtTime(0, t, 0.4); return; }
    const e = b.spec.engine, load = Math.abs(thr);
    const f = e.base * (1 + e.range * (0.55 * load + 0.45 * speedFrac));
    eng.o1.frequency.setTargetAtTime(f, t, 0.08); eng.o2.frequency.setTargetAtTime(f * 2.01, t, 0.08);
    eng.lfo.frequency.setTargetAtTime(6 + f * 0.12, t, 0.1);
    eng.lp.frequency.setTargetAtTime(e.cutoff * (1 + 3 * load + speedFrac), t, 0.1);
    eng.eg.gain.setTargetAtTime(0.07 + 0.09 * load, t, 0.15);
    eng.wg.gain.setTargetAtTime(0.012 + 0.07 * speedFrac, t, 0.2);
    eng.bp.frequency.setTargetAtTime(500 + 900 * speedFrac, t, 0.2);
  }
  function bump(strength) {
    if (!eng) return;
    const t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.3);
    g.gain.setValueAtTime(Math.min(0.25, 0.05 * strength), t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(g); g.connect(aOut); o.start(t); o.stop(t + 0.4);
  }

  // ---------- name plate on the transom ----------
  function namePlate(name, w) {
    const tex = canvasTex(THREE, 512, 96, (g) => {
      g.clearRect(0, 0, 512, 96); g.font = 'italic 600 54px "Playfair Display", Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#1b1430'; g.fillText(name, 256, 44); g.font = '600 20px "DM Sans", Arial, sans-serif'; g.fillStyle = '#b08a3e'; g.fillText('04 BAY', 256, 82);
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 96 / 512), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    return m;
  }

  // ---------- boat construction ----------
  function addBoat({ name, spec, mesh, width, x, z, heading, baseY, owned = false }) {
    mesh.rotation.order = 'YXZ';
    const seat = new THREE.Object3D(); seat.position.set(...spec.helm);
    if (owned) seat.scale.setScalar(1 / mesh.scale.x), seat.position.divideScalar(mesh.scale.x);
    mesh.add(seat);
    const b = {
      name, spec, mesh, seat, width, owned, baseY,
      st: { x, z, heading, vx: 0, vz: 0, r: 0, thr: 0, pitch: 0, roll: 0, heave: 0 },
      wake: null, phase: boats.length * 1.7,
    };
    b.wake = makeWake();
    boats.push(b);
    placeBoat(b, 0);
    return b;
  }

  function placeBoat(b, dt) {
    const st = b.st, sp = b.spec, L = sp.length, W = b.width;
    const f = [Math.cos(st.heading), -Math.sin(st.heading)], s = [Math.sin(st.heading), Math.cos(st.heading)];
    const u = st.vx * f[0] + st.vz * f[1];
    const sf = clamp(Math.abs(u) / sp.maxSpeed, 0, 1);
    // waves sampled at bow/stern/port/starboard
    const hb = waveH(st.x + f[0] * L * 0.4, st.z + f[1] * L * 0.4, time), hs = waveH(st.x - f[0] * L * 0.4, st.z - f[1] * L * 0.4, time);
    const hp = waveH(st.x - s[0] * W * 0.5, st.z - s[1] * W * 0.5, time + 0.3), hst = waveH(st.x + s[0] * W * 0.5, st.z + s[1] * W * 0.5, time + 0.3);
    const waveScale = sp.kind === 'yacht' ? 0.5 : 1 - 0.6 * sf;   // planing hulls skim over the chop
    const plane = sp.planeLift * (smooth(0.08, 0.45, sf) - 0.4 * smooth(0.55, 1, sf)) + sp.squat * Math.max(0, st.thr) * (1 - sf);
    const pitchT = plane + Math.atan2(hb - hs, L * 0.8) * waveScale + (sp.kind === 'cruiser' ? Math.sin(time * 7.3 + b.phase) * 0.006 * sf : 0);
    const rollT = -sp.rollK * st.r * u * (sp.kind === 'yacht' ? 6 : 1) + Math.atan2(hp - hst, W) * waveScale * 0.8;
    const k = dt ? damp(sp.kind === 'yacht' ? 1.4 : 4, dt) : 1;
    st.pitch += (pitchT - st.pitch) * k; st.roll += (clamp(rollT, -0.22, 0.22) - st.roll) * k;
    st.heave += (((hb + hs + hp + hst) / 4) * waveScale + sp.liftY * smooth(0.15, 0.6, sf) - st.heave) * k;
    b.mesh.position.set(st.x, b.baseY + st.heave, st.z);
    b.mesh.rotation.set(-st.pitch, st.heading + Math.PI / 2, st.roll, 'YXZ');
    b.mesh.updateMatrixWorld(true);
  }

  // ---------- collision ----------
  let staticCaps = [];
  function buildStaticObstacles() {
    staticCaps = [];
    const ownedMeshes = new Set(boats.filter(b => b.owned).map(b => b.mesh));
    const tmpBox = new THREE.Box3(), size = new THREE.Vector3();
    for (const y of (world && world.yachts) || []) {
      if (ownedMeshes.has(y)) continue;
      const rot = y.rotation.clone(); y.rotation.set(0, 0, 0); y.updateMatrixWorld(true);
      tmpBox.setFromObject(y); tmpBox.getSize(size);
      y.rotation.copy(rot); y.updateMatrixWorld(true);
      const alongZ = size.z >= size.x, len = Math.max(size.x, size.z), wid = Math.min(size.x, size.z) * 0.9;
      const ry = rot.y, dir = alongZ ? [Math.sin(ry), Math.cos(ry)] : [Math.cos(ry), -Math.sin(ry)];
      staticCaps.push(capsule(y.position.x, y.position.z, dir[0], dir[1], len * 0.96, wid));
    }
    for (const [x, z, ry, l, w] of (opts.staticBoats || DEFAULT_STATIC)) staticCaps.push(capsule(x, z, Math.cos(ry), -Math.sin(ry), l, w));
  }
  function hullPoints(b, x, z, heading) {
    const L = b.spec.length, W = b.width, f = [Math.cos(heading), -Math.sin(heading)], s = [Math.sin(heading), Math.cos(heading)];
    const pts = [[x + f[0] * L * 0.5, z + f[1] * L * 0.5]];
    const n = Math.max(4, Math.ceil(L / 2.5));
    for (let i = 0; i <= n; i++) {
      const t = -0.5 + i / n * 0.9;                                   // stern → shoulders
      const hw = W * 0.5 * (t > 0.2 ? 1 - (t - 0.2) / 0.3 * 0.55 : 1);
      for (const sg of [-1, 1]) pts.push([x + f[0] * L * t + s[0] * hw * sg, z + f[1] * L * t + s[1] * hw * sg]);
    }
    return pts;
  }
  function penetration(b, x, z, heading, normalOut) {
    let total = 0, nx = 0, nz = 0, max = 0;
    const caps = staticCaps.concat(boats.filter(o => o !== b).map(o => capsule(o.st.x, o.st.z, Math.cos(o.st.heading), -Math.sin(o.st.heading), o.spec.length, o.width)));
    const add = (d, ax, az) => { if (d > 0) { total += d; nx += ax * d; nz += az * d; if (d > max) max = d; } };
    for (const [px, pz] of hullPoints(b, x, z, heading)) {
      add(pz - -53.5, 0, -1);                                         // seawall
      if (px > PIER_X - 5 && px < PIER_X + 5 && pz > -87) {           // pier
        const dl = px - (PIER_X - 5), dr = PIER_X + 5 - px, ds = pz + 87;
        const m = Math.min(dl, dr, ds);
        if (m === dl) add(dl, -1, 0); else if (m === dr) add(dr, 1, 0); else add(ds, 0, -1);
      }
      add(-318 - pz, 0, 1); add(px - 598, -1, 0); add(-598 - px, 1, 0);   // bay limits
      for (const c of caps) {
        const [qx, qz] = segPoint(px, pz, c.ax, c.az, c.bx, c.bz);
        const d = Math.hypot(px - qx, pz - qz);
        if (d < c.r) add(c.r - d, (px - qx) / (d || 1), (pz - qz) / (d || 1));
      }
    }
    if (normalOut) { const l = Math.hypot(nx, nz) || 1; normalOut[0] = nx / l; normalOut[1] = nz / l; normalOut[2] = max; }
    return total;
  }
  // also keep the centre inside -56..-320
  function centreOk(b, z) { return z <= -56 + 1e-6 || z <= b.st.z; }

  // ---------- physics ----------
  const nrm = [0, 0];
  function stepBoat(b, input, dt) {
    const st = b.st, sp = b.spec;
    st.thr += (input.throttle - st.thr) * damp(sp.kind === 'yacht' ? 1.5 : 5, dt);
    const f = [Math.cos(st.heading), -Math.sin(st.heading)], s = [Math.sin(st.heading), Math.cos(st.heading)];
    let u = st.vx * f[0] + st.vz * f[1], v = st.vx * s[0] + st.vz * s[1];
    // thrust & drag
    const boost = input.boost && sp.kind === 'cruiser' ? 1.2 : 1;
    const vmax = (u >= 0 ? sp.maxSpeed * boost : sp.maxSpeed * sp.revFactor);
    const thrust = st.thr >= 0 ? st.thr * sp.accel * boost : st.thr * sp.accel * (u > 0.5 ? 1.1 : sp.revFactor * 1.4);
    const drag = sp.accel * boost * Math.sign(u) * (u / vmax) ** 2 + sp.coast * u;
    u += (thrust - drag) * dt;
    // rudder: authority grows with water flow over it; a little prop-wash steering when slow
    const flow = clamp(Math.abs(u) / (sp.maxSpeed * 0.3), 0, 1) * Math.sign(u || 1);
    const auth = flow * (1 - 0.3 * smooth(0.6, 1, Math.abs(u) / sp.maxSpeed)) + sp.lowSpeedSteer * Math.abs(st.thr) * Math.sign(st.thr || 1) * (1 - Math.abs(flow));
    const rDes = input.steer * sp.turnRate * auth;
    st.r += (rDes - st.r) * damp(sp.turnResp, dt);
    // lateral grip (drift) + turning bleeds speed
    const vLost = v * (1 - Math.exp(-sp.latGrip * dt));
    v -= vLost;
    u += Math.abs(vLost) * 0.45 * Math.sign(u);                         // the hull redirects part of the slide forward
    u *= 1 - Math.min(0.5, Math.abs(st.r) * 0.12 * dt * (sp.kind === 'cruiser' ? 1 : 0.4));
    const heading = st.heading + st.r * dt;
    // world velocity from (u, v) in the OLD frame → momentum carries through the turn
    let vx = f[0] * u + s[0] * v, vz = f[1] * u + s[1] * v;
    let nx = st.x + vx * dt, nz = st.z + vz * dt;
    // soft collision: move, then push the hull back out along the contact normal and cancel the inward velocity,
    // so the boat glances off and slides along walls, the pier and other hulls instead of sticking
    let hit = false;
    for (let it = 0; it < 4; it++) {
      if (penetration(b, nx, nz, heading, nrm) <= 0) break;
      const d = Math.min(nrm[2], 1.5) + 0.005;
      nx += nrm[0] * d; nz += nrm[1] * d;
      if (!hit) {
        hit = true;
        const vn = vx * nrm[0] + vz * nrm[1];
        if (vn < 0) { vx -= 1.25 * vn * nrm[0]; vz -= 1.25 * vn * nrm[1]; vx *= 0.97; vz *= 0.97; st.r *= 0.6; if (-vn > 1.5) bump(-vn); }
      }
    }
    let nh = heading;
    if (hit && penetration(b, nx, nz, heading) > penetration(b, st.x, st.z, st.heading) + 0.05) { nx = st.x; nz = st.z; nh = st.heading; st.r = 0; }
    if (!centreOk(b, nz)) { nz = st.z; vz = Math.min(vz, 0); }
    st.x = nx; st.z = nz; st.heading = nh; st.vx = vx; st.vz = vz;
  }

  // ---------- driving state ----------
  let driving = null, camInit = false;
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
  const tmpP = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3();

  function distToHull(b, x, z) {
    const st = b.st, f = [Math.cos(st.heading), -Math.sin(st.heading)], s = [Math.sin(st.heading), Math.cos(st.heading)];
    const dx = x - st.x, dz = z - st.z;
    const lz = dx * f[0] + dz * f[1], lx = dx * s[0] + dz * s[1];
    const ox = Math.max(0, Math.abs(lx) - b.width / 2), oz = Math.max(0, Math.abs(lz) - b.spec.length / 2);
    return Math.hypot(ox, oz);
  }
  function nearestBoat(player, maxDist = 4) {
    if (driving || !player) return null;
    let best = null, bd = Infinity;
    for (const b of boats) { const d = distToHull(b, player.x, player.z); if (d < bd) { bd = d; best = b; } }
    return bd <= maxDist ? best : null;
  }
  function promptFor(player, maxDist = 4) {
    const b = nearestBoat(player, maxDist);
    return b ? { boat: b, label: 'BOARD · ' + b.name.toUpperCase(), text: 'E · BOARD ' + b.name.toUpperCase() } : null;
  }

  function board(b) {
    if (!b || driving) return false;
    driving = b; camInit = false;
    const p = getPlayer?.(); if (p) p.speed = 0;
    const rig = getRig?.(); if (rig) rig.root.visible = true;
    initAudio();
    if (actx && actx.state === 'suspended') actx.resume();
    state.camYaw = b.st.heading;
    toast(`Aboard ${b.name} · W/S throttle · A/D helm · E to step ashore`);
    return true;
  }

  function canStand(x, z) {
    if (canStandUser) return canStandUser(x, z);
    const onPier = Math.abs(x - PIER_X) < 4.0 && z > -86.3 && z < -52.5;
    const promenade = z > -52.0 && z < -49.6 && Math.abs(x) < 184;
    return onPier || promenade;
  }
  function landingSpot(b) {
    let best = null, bd = Infinity;
    const st = b.st;
    for (const [px, pz] of hullPoints(b, st.x, st.z, st.heading)) {
      const cands = [
        [clamp(px, PIER_X - 3.4, PIER_X + 3.4), clamp(pz, -85.8, -54)],
        [clamp(px, -180, 180), -51.2],
      ];
      for (const [qx, qz] of cands) {
        // nudge to a standable point near the projection
        for (const [ox, oz] of [[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8], [1.6, 0], [-1.6, 0]]) {
          const x = qx + ox, z = qz + oz;
          if (!canStand(x, z)) continue;
          const d = Math.hypot(x - px, z - pz);
          if (d < bd) { bd = d; best = [x, z]; }
        }
      }
    }
    const reach = b.spec.kind === 'yacht' ? 7 : 5.5;
    return best && bd <= reach ? best : null;
  }

  function disembark() {
    if (!driving) return false;
    const b = driving, st = b.st;
    if (Math.hypot(st.vx, st.vz) > b.spec.boardSpeed) { toast('Ease off the throttle to step ashore'); return false; }
    const spot = landingSpot(b);
    if (!spot) { toast('Bring her alongside the pier'); return false; }
    st.vx = st.vz = 0; st.r = 0; st.thr = 0;
    const rig = getRig?.();
    if (rig) { rig.root.scale.setScalar(1); rig.root.rotation.set(0, 0, 0); rig.root.position.set(spot[0], 0, spot[1]); }
    const p = getPlayer?.();
    if (p) {
      p.x = spot[0]; p.z = spot[1]; p.y = 0; p.speed = 0;
      p.heading = Math.atan2(-(spot[1] - st.z), spot[0] - st.x);          // face away from the boat, onto land
      if (rig) rig.root.rotation.y = p.heading + Math.PI / 2;
    }
    driving = null; state.driving = null; state.name = null;
    updateAudio(null);
    toast(`${b.name} is moored · walk to her and press E to sail again`);
    return true;
  }

  // ---------- camera ----------
  function updateCamera(b, dt) {
    const st = b.st, c = b.spec.cam, far = getCamFar() ? 1.6 : 1;
    const speed = Math.hypot(st.vx, st.vz);
    state.camYaw += (((st.heading - state.camYaw + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI) * damp(b.spec.kind === 'yacht' ? 1.2 : 2.4, dt);
    const fx = Math.cos(state.camYaw), fz = -Math.sin(state.camYaw);
    const dist = (c.dist + speed * c.speedPull) * far, h = c.height * far;
    const desired = tmpP.set(st.x - fx * dist, Math.max(WATER_Y + 1.2, h + b.mesh.position.y * 0.3), st.z - fz * dist);
    const look = new THREE.Vector3(st.x + Math.cos(st.heading) * c.look, b.spec.kind === 'yacht' ? 5 : 1.6, st.z - Math.sin(st.heading) * c.look);
    if (!camInit) { camPos.copy(camera.position); camLook.copy(look); camInit = true; }
    camPos.lerp(desired, damp(b.spec.kind === 'yacht' ? 2.2 : 4.5, dt));
    camLook.lerp(look, damp(6, dt));
    camera.position.copy(camPos); camera.lookAt(camLook);
    const fov = c.fov + Math.min(12, speed * 0.35);
    camera.fov += (fov - camera.fov) * damp(3, dt); camera.updateProjectionMatrix();
  }

  // ---------- per-frame ----------
  function update(dt) {
    time += dt;
    if (!state.ready) return false;
    for (const b of boats) {
      if (b === driving) {
        const throttle = ((keys.KeyW || keys.ArrowUp) ? 1 : 0) - ((keys.KeyS || keys.ArrowDown) ? 1 : 0);
        const steer = ((keys.KeyA || keys.ArrowLeft) ? 1 : 0) - ((keys.KeyD || keys.ArrowRight) ? 1 : 0);
        stepBoat(b, { throttle, steer, boost: !!(keys.ShiftLeft || keys.ShiftRight) }, dt);
      } else if (Math.hypot(b.st.vx, b.st.vz) > 0.01 || Math.abs(b.st.r) > 1e-3) {
        stepBoat(b, { throttle: 0, steer: 0 }, dt);                      // coasting
      } else b.st.thr = 0;
      placeBoat(b, dt);
      updateWake(b, dt);
      // spray
      const st = b.st, speed = Math.hypot(st.vx, st.vz), sf = speed / b.spec.maxSpeed;
      const cnt = b.spec.spray * (speed > 4 ? (speed - 4) * 2.2 : 0) * dt * 10;
      if (cnt > 0) {
        const f = [Math.cos(st.heading), -Math.sin(st.heading)], s = [Math.sin(st.heading), Math.cos(st.heading)];
        let n = Math.floor(cnt) + (Math.random() < cnt % 1 ? 1 : 0);
        const L = b.spec.length;
        while (n-- > 0) {
          const sg = Math.random() < 0.5 ? -1 : 1, along = L * (0.18 + Math.random() * 0.16), out = b.width * 0.5;
          const x = st.x + f[0] * along + s[0] * out * sg, z = st.z + f[1] * along + s[1] * out * sg;
          const sv = 1.5 + speed * 0.16 + Math.random() * 1.5, up = 1.2 + speed * 0.12 * Math.random() + sf * 2;
          emitSpray(x, WATER_Y + 0.2, z, st.vx * 0.55 + s[0] * sv * sg, up, st.vz * 0.55 + s[1] * sv * sg, 0.6 + Math.random() * 0.5);
        }
        if (b.spec.kind === 'cruiser' && st.thr > 0.4 && speed > 8 && Math.random() < 0.8) {
          const x = st.x - f[0] * L * 0.52, z = st.z - f[1] * L * 0.52;
          emitSpray(x + (Math.random() - 0.5) * 0.8, WATER_Y + 0.1, z + (Math.random() - 0.5) * 0.8, st.vx * 0.3 - f[0] * 2, 2.5 + Math.random() * 2.5 * sf, st.vz * 0.3 - f[1] * 2, 0.7 + Math.random() * 0.4);
        }
      }
    }
    updateSpray(dt);

    if (!driving) { state.driving = null; state.speed = state.kmh = state.throttle = 0; return false; }
    const b = driving, st = b.st, speed = Math.hypot(st.vx, st.vz);
    // Christelle at the helm
    const rig = getRig?.();
    if (rig) {
      b.seat.updateWorldMatrix(true, false);
      b.seat.matrixWorld.decompose(tmpP, tmpQ, tmpS);
      rig.root.position.copy(tmpP); rig.root.quaternion.copy(tmpQ); rig.root.scale.setScalar(1);
      rig.root.visible = true;
      if (rig.real && rig.update) rig.update(dt, 0); else opts.animateIdle?.(rig, dt);
    }
    const p = getPlayer?.();
    if (p) { p.x = st.x; p.z = st.z; p.heading = st.heading; p.speed = 0; }
    updateCamera(b, dt);
    updateAudio(b, st.thr, clamp(speed / b.spec.maxSpeed, 0, 1));
    state.driving = b; state.name = b.name; state.speed = speed; state.kmh = speed * 3.6; state.throttle = st.thr;
    return true;
  }

  // ---------- loading ----------
  const loader = new GLTFLoader();
  const draco = new DRACOLoader(); draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/');
  loader.setDRACOLoader(draco);

  const ready = (async () => {
    // (b) take ownership of the superyacht nearest the pier and move it to the guest berth off the pier head
    const ys = (world && world.yachts) || [];
    let yacht = null, yd = Infinity;
    for (const y of ys) { const d = Math.hypot(y.position.x - PIER_X, y.position.z + 70); if (d < yd) { yd = d; yacht = y; } }
    if (yacht && opts.yacht !== false) {
      ys.splice(ys.indexOf(yacht), 1);              // main.js's generic bobbing loop no longer touches it
      const rot = yacht.rotation.y; yacht.rotation.set(0, 0, 0); yacht.updateMatrixWorld(true);
      const lb = new THREE.Box3().setFromObject(yacht), ls = lb.getSize(new THREE.Vector3()); yacht.rotation.y = rot; yacht.updateMatrixWorld(true);
      // carry its free-floating porthole glows along with it
      const s = yacht.scale.x / 0.85 || 1, ox = yacht.position.x, oz = yacht.position.z;
      for (const o of scene.children.slice()) if (o.isSprite && Math.abs(o.position.y - 1.0) < 0.01 && Math.abs(o.position.x - ox) < 8 * s && Math.abs(o.position.z - oz) < 2.7 * s) yacht.attach(o);
      const length = Math.max(ls.x, ls.z), width = Math.min(ls.x, ls.z) * 0.92;
      const berth = opts.yachtBerth || { x: PIER_X, z: -87 - 1.8 - length / 2, heading: Math.PI / 2 };
      const spec = { ...SPECS.yacht, length };
      // helm: on the flybridge, scaled to this hull
      spec.helm = [0, Math.max(3, ls.y * 0.62), length * 0.06];
      addBoat({ name: opts.names?.[0] || 'Golden Hour', spec, mesh: yacht, width, x: berth.x, z: berth.z, heading: berth.heading, baseY: yacht.userData.baseY ?? yacht.position.y, owned: true });
    }
    // (a) two sport cruisers alongside the pier, bows to the sea
    try {
      const gltf = await loader.loadAsync(opts.cruiserUrl || './assets/props2/speedboat_cruiser_lod.glb');
      const docks = opts.cruiserDocks || [{ x: PIER_X + 6.4, z: -71, heading: Math.PI / 2 }, { x: PIER_X - 6.4, z: -70, heading: Math.PI / 2 }];
      const names = [opts.names?.[1] || 'Cedar Star', opts.names?.[2] || 'Midnight Rosé'];
      const hullTints = [0x1d2a5c, 0x7a1446];
      docks.forEach((d, i) => {
        const model = gltf.scene.clone(true);
        model.traverse(o => {
          if (!o.isMesh) return;
          o.castShadow = true; o.receiveShadow = true;
          if (o.material && o.material.isMeshStandardMaterial) {
            o.material = o.material.clone(); o.material.envMapIntensity = 1.3;
            // repaint the dark-blue hull stripe so the two boats differ
            const c = o.material.color; if (i === 1 && c && c.b > c.r * 1.4 && c.b > 0.08 && c.getHSL({}).l < 0.5) o.material.color.setHex(hullTints[1]);
          }
        });
        const { outer, width } = normaliseModel(THREE, model, SPECS.cruiser.length, true);   // bow (−X) → +Z
        const plate = namePlate(names[i], width * 0.75); plate.position.set(0, 0.95, -SPECS.cruiser.length / 2 - 0.06); plate.rotation.y = Math.PI; outer.add(plate);
        scene.add(outer);
        addBoat({ name: names[i], spec: SPECS.cruiser, mesh: outer, width, x: d.x, z: d.z, heading: d.heading, baseY: WATER_Y - SPECS.cruiser.draft });
      });
    } catch (e) { console.warn('cruiser model failed', e); }
    buildStaticObstacles();
    state.ready = true;
    return boats;
  })();

  return {
    boats, state, ready,
    nearestBoat, promptFor, board, disembark, update,
    isDriving: () => !!driving,
    // leave the helm unconditionally (finale / teleports): boat stops where it is, rig is freed; caller places the player
    forceExit() { if (!driving) return; const st = driving.st; st.vx = st.vz = st.r = st.thr = 0; driving = null; state.driving = null; state.name = null; updateAudio(null); const rig = getRig?.(); if (rig) { rig.root.scale.setScalar(1); rig.root.rotation.set(0, 0, 0); } },
    driving: () => driving,
    setMuted(m) { muted = !!m; if (aOut) aOut.gain.setTargetAtTime(muted ? 0 : 1, actx.currentTime, 0.1); },
    // test helpers
    _debug: { penetration, landingSpot, hullPoints, staticCaps: () => staticCaps, teleport(b, x, z, h) { Object.assign(b.st, { x, z, heading: h ?? b.st.heading, vx: 0, vz: 0, r: 0 }); } },
  };
}
