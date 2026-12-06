// Gaëlle — Christelle's blonde best friend. Microsoft Rocketbox "Female_Party_01" (MIT, (c) 2020 Microsoft),
// restyled for a birthday night out: black satin mini dress, gold sequin neckline, gold metallic knee boots,
// gold bangles + earrings built in code. Clips: idle / walk / sit / talk / wave / cheer / clap.
import * as THREE_NS from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const BASE = new URL('../assets/gaelle/', import.meta.url).href;
const LIFE_ANIM = new URL('../assets/life/anim/', import.meta.url).href;
const PI = Math.PI;
const wrapA = a => { a = (a + PI) % (2 * PI); return a < 0 ? a + PI : a - PI; };

export function createGaelle({ THREE = THREE_NS, scene } = {}) {
  const loader = new GLTFLoader();
  const texL = new THREE.TextureLoader();
  const tex = (f, srgb = true) => { const t = texL.load(BASE + f); t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };

  const root = new THREE.Group(); root.name = 'gaelle'; root.visible = false;
  scene.add(root);
  const st = { mode: 'hidden', x: 0, z: 0, heading: 0, target: null, cb: null, waveLoop: false, waveT: 0, car: null, glass: [], speed: 1.25 };
  let model = null, mixer = null, clips = {}, act = {}, cur = null, sitOff = null, ok = false;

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
    const files = {
      base: BASE + 'gaelle_base.glb',
      idle: LIFE_ANIM + 'f_idle_neutral_01.glb', walk: LIFE_ANIM + 'f_walk_stroll_01.glb', sit: LIFE_ANIM + 'f_sit_chair_idle_relaxed_01.glb',
      talk: LIFE_ANIM + 'f_gestic_talk_relaxed_01.glb', wave: BASE + 'f_wave_01.glb', wave2: BASE + 'f_wave_02.glb', cheer: BASE + 'f_cheer_03.glb', clap: BASE + 'f_claphands_01.glb',
    };
    const keys = Object.keys(files);
    const res = await Promise.all(keys.map(k => loader.loadAsync(files[k])));
    const g = {}; keys.forEach((k, i) => { g[k] = res[i]; });
    model = g.base.scene;
    const body = new THREE.MeshPhysicalMaterial({
      map: tex('gaelle_body.jpg'), normalMap: tex('gaelle_body_normal.jpg', false),
      roughnessMap: tex('gaelle_body_mr.png', false), metalnessMap: tex('gaelle_body_mr.png', false), roughness: 1, metalness: 1,
      sheen: 0.35, sheenRoughness: 0.35, sheenColor: new THREE.Color(0x8a7f99), envMapIntensity: 1.2,
    });
    const head = new THREE.MeshPhysicalMaterial({ map: tex('gaelle_head.jpg'), roughness: 0.5, sheen: 0.25, sheenColor: new THREE.Color(0xffd6c4) });
    const hair = new THREE.MeshStandardMaterial({ map: tex('gaelle_opacity.png'), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.45 });
    model.traverse(o => {
      if (!o.isMesh) return;
      const n = [].concat(o.material)[0].name || '';
      o.material = n.endsWith('_body') ? body : n.endsWith('_head') ? head : hair;
      o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
    });
    root.add(model);
    model.updateMatrixWorld(true);
    const bone = n => model.getObjectByName(n);
    // ---- gold accents: bangles on both wrists, small hoops at the ears, a gold clutch in the left hand
    const gold = new THREE.MeshStandardMaterial({ color: 0xffc766, roughness: 0.22, metalness: 1, emissive: 0x3a2200, emissiveIntensity: 0.35 });
    for (const side of ['L', 'R']) {
      const hb = bone(`Bip01_${side}_Hand`); if (!hb) continue;
      const p = new THREE.Vector3(); hb.getWorldPosition(p);
      for (const k of [0, 1]) {
        const b = new THREE.Mesh(new THREE.TorusGeometry(0.031 + k * 0.003, 0.0035, 8, 28), gold);
        b.position.copy(p).add(new THREE.Vector3(side === 'L' ? -0.02 - k * 0.012 : 0.02 + k * 0.012, 0, 0)); // toward the forearm
        b.lookAt(b.position.clone().add(new THREE.Vector3(side === 'L' ? 1 : -1, 0, 0)));
        model.add(b); hb.attach(b);
      }
    }
    const hd = bone('Bip01_Head');
    if (hd) {
      const hp = new THREE.Vector3(); hd.getWorldPosition(hp);
      for (const sx of [-1, 1]) {
        const e = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0025, 6, 18), gold);
        e.position.set(hp.x + sx * 0.074, hp.y + 0.0, hp.z + 0.005); e.rotation.y = PI / 2; model.add(e); hd.attach(e);
      }
    }
    const lh = bone('Bip01_L_Hand');
    if (lh) {
      const p = new THREE.Vector3(); lh.getWorldPosition(p);
      const clutch = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.12, 0.2), new THREE.MeshPhysicalMaterial({ color: 0xd9a85c, roughness: 0.25, metalness: 0.9, clearcoat: 1 }));
      clutch.position.set(p.x + 0.05, p.y - 0.06, p.z + 0.02); model.add(clutch); lh.attach(clutch);
    }
    // ---- animation
    for (const k of keys) if (k !== 'base') clips[k] = inPlace(g[k].animations[0]);
    mixer = new THREE.AnimationMixer(model);
    // seated pelvis offset (to put the pelvis on a seat point)
    {
      const a = mixer.clipAction(clips.sit); a.play(); mixer.update(0); model.updateMatrixWorld(true);
      sitOff = new THREE.Vector3(); bone('Bip01_Pelvis').getWorldPosition(sitOff); sitOff.sub(root.getWorldPosition(new THREE.Vector3()));
      a.stop();
    }
    play('idle', 0);
    mixer.addEventListener('finished', e => {
      if (e.action === act.wave || e.action === act.wave2 || e.action === act.cheer || e.action === act.clap) {
        if (st.mode === 'stand') play(st.after || 'idle', 0.4);
      }
    });
    ok = true;
  })().catch(e => console.warn('[gaelle] load failed', e));

  function play(k, fade = 0.3, once = false, ts = 1) {
    if (!mixer || !clips[k]) return;
    let a = act[k];
    if (!a) a = act[k] = mixer.clipAction(clips[k]);
    a.timeScale = ts;
    if (once) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = false; } else a.setLoop(THREE.LoopRepeat, Infinity);
    if (cur === k && !once) return;
    const prev = cur ? act[cur] : null;
    a.reset(); a.setEffectiveWeight(1); a.play();
    if (prev && prev !== a) { if (fade > 0) a.crossFadeFrom(prev, fade, false); else prev.stop(); }
    cur = k;
  }

  // ---------------------------------------------------------------- car seating
  const tmpBox = new THREE.Box3(), tmpM = new THREE.Matrix4();
  function carLocalBox(mesh) {
    mesh.updateMatrixWorld(true);
    const inv = mesh.matrixWorld.clone().invert();
    const box = new THREE.Box3();
    mesh.traverse(o => {
      if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh) return;
      let p = o; while (p) { if (p === root) return; p = p.parent; }
      const m = [].concat(o.material)[0];
      if (m && m.transparent && m.depthWrite === false && (m.isMeshBasicMaterial || m.isSpriteMaterial)) return; // lamp glows, contact shadows
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      tmpBox.copy(o.geometry.boundingBox).applyMatrix4(tmpM.multiplyMatrices(inv, o.matrixWorld));
      box.union(tmpBox);
    });
    return box;
  }
  function dimGlass(mesh) {
    restoreGlass();
    mesh.traverse(o => {
      if (!o.isMesh || o.isSkinnedMesh) return;
      const m = [].concat(o.material)[0];
      if (!m || m.isMeshBasicMaterial || m.isSpriteMaterial) return;
      if (!(m.transparent || m.transmission > 0 || /glass|window|windscreen|oyna/i.test(m.name || ''))) return;
      const orig = o.material, c = m.clone();
      c.opacity = Math.min(m.opacity, 0.22); c.transmission = 0; c.transparent = true;
      o.material = c; st.glass.push([o, orig]);
    });
  }
  function restoreGlass() { for (const [o, m] of st.glass) o.material = m; st.glass.length = 0; }

  function detach() {
    if (root.parent !== scene) { scene.attach(root); }
    restoreGlass(); st.car = null;
    root.scale.setScalar(1);
  }

  const api = {
    ready, root, get state() { return st.mode; }, get position() { return { x: st.x, z: st.z, heading: st.heading }; }, get car() { return st.car; },
    /** Stand at (x, z) facing `heading` (forward = (cos h, 0, -sin h)). Optional y (rooftop). */
    standAt(x, z, heading = 0, y = 0) {
      detach();
      Object.assign(st, { mode: 'stand', x, z, heading, target: null, cb: null, waveLoop: false, after: 'idle' });
      root.position.set(x, y, z); root.rotation.set(0, heading + PI / 2, 0); root.visible = true;
      play('idle', 0.25);
    },
    /** Walk in a straight line to (x, z), then call cb(). */
    walkTo(x, z, cb = null, speed = 1.25) {
      if (st.mode === 'seated' || st.mode === 'hidden') { const p = st.mode === 'seated' ? root.getWorldPosition(new THREE.Vector3()) : { x: st.x, z: st.z }; api.standAt(p.x, p.z, st.heading); }
      Object.assign(st, { mode: 'walk', target: { x, z }, cb, waveLoop: false, speed });
      play('walk', 0.3, false, speed / Math.max(0.4, clips.walk?.userData.speed || 1.1));
    },
    /** Sit in the passenger seat of a main.js car ({ mesh }) — right-hand seat when the car faces +z. */
    seatIn(car) {
      const mesh = car && (car.mesh || car); if (!mesh) return;
      detach();
      const box = carLocalBox(mesh), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
      const L = size.z, W = size.x, H = size.y;
      const seatY = box.min.y + Math.max(0.24, Math.min(0.62, H * 0.3 - 0.04));
      mesh.add(root);
      const off = sitOff || new THREE.Vector3(0, 0.55, 0);
      root.position.set(c.x - W * 0.21 - off.x, seatY - off.y + 0.12, c.z - L * 0.07 - off.z);
      root.rotation.set(0, 0, 0); root.scale.setScalar(0.97); root.visible = true;
      Object.assign(st, { mode: 'seated', car: mesh, target: null, cb: null, waveLoop: false });
      play('sit', 0.2);
      if (api.dimGlassWhenSeated) dimGlass(mesh);
    },
    /** Step out on the passenger side of the car she is in (or of `car`). */
    exitCar(car) {
      const mesh = (car && (car.mesh || car)) || st.car; if (!mesh) return;
      mesh.updateMatrixWorld(true);
      const box = carLocalBox(mesh), W = box.getSize(new THREE.Vector3()).x;
      const p = new THREE.Vector3(box.getCenter(new THREE.Vector3()).x - W * 0.5 - 0.7, 0, 0).applyMatrix4(mesh.matrixWorld);
      const q = new THREE.Quaternion(); mesh.getWorldQuaternion(q); const yaw = new THREE.Euler().setFromQuaternion(q, 'YXZ').y;
      api.standAt(p.x, p.z, yaw - PI / 2 - PI / 2); // face away from the car (her right = car's right)
    },
    hide() { detach(); st.mode = 'hidden'; root.visible = false; },
    /** Wave once, or keep waving every few seconds (loop=true) while standing. */
    wave(loop = false) { if (st.mode !== 'stand') return; st.waveLoop = loop; st.waveT = 0; play(Math.random() < 0.5 ? 'wave' : 'wave2', 0.25, true); },
    talk() { if (st.mode === 'stand') { st.after = 'talk'; play('talk', 0.4); } },
    cheer() { if (st.mode === 'stand') { st.waveLoop = false; play('cheer', 0.25, true); } },
    clap() { if (st.mode === 'stand') { st.waveLoop = false; play('clap', 0.25, true); } },
    idle() { if (st.mode === 'stand') { st.after = 'idle'; st.waveLoop = false; play('idle', 0.4); } },
    /** Turn (smoothly) to face a world point while standing. */
    lookAt(x, z) { st.face = { x, z }; },
    dimGlassWhenSeated: true,
    update(dt) {
      if (!ok || st.mode === 'hidden') return;
      if (st.mode === 'walk' && st.target) {
        const dx = st.target.x - st.x, dz = st.target.z - st.z, d = Math.hypot(dx, dz);
        const want = Math.atan2(-dz, dx);
        st.heading += wrapA(want - st.heading) * (1 - Math.exp(-8 * dt));
        const step = Math.min(d, st.speed * dt);
        if (d > 0.05) { st.x += dx / d * step; st.z += dz / d * step; }
        if (d <= 0.06) { const cb = st.cb; st.mode = 'stand'; st.target = null; st.cb = null; play('idle', 0.35); if (cb) cb(); }
        root.position.x = st.x; root.position.z = st.z; root.rotation.y = st.heading + PI / 2;
      } else if (st.mode === 'stand') {
        if (st.face) { const want = Math.atan2(-(st.face.z - st.z), st.face.x - st.x); st.heading += wrapA(want - st.heading) * (1 - Math.exp(-4 * dt)); root.rotation.y = st.heading + PI / 2; if (Math.abs(wrapA(want - st.heading)) < 0.01) st.face = null; }
        if (st.waveLoop && (cur === 'idle' || cur === 'talk')) { st.waveT += dt; if (st.waveT > 2.2) { st.waveT = 0; play(Math.random() < 0.5 ? 'wave' : 'wave2', 0.25, true); } }
      }
      mixer.update(dt);
    },
  };
  return api;
}

/** Recommended finale placement relative to the rooftop origin (rooftop2: origin = hotel centre at deck height). */
export const GAELLE_FINALE_OFFSET = { dx: 3.9, dz: -12.4, faceDx: 0, faceDz: -13.3 };
