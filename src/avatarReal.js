// Realistic Christelle: Microsoft Rocketbox "Business_Female_04" (MIT, (c) 2020 Microsoft) restyled —
// ivory suit, gold jewellery, red lips — plus long dark waves and a gold chain belt built in code.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { hairShell, ribbon } from './avatar.js';

const base = './assets/char/';
const tex = (f, srgb = true) => { const t = new THREE.TextureLoader().load(base + f); t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };

export async function loadChristelle() {
  const L = new GLTFLoader();
  const [g, walk, idle] = await Promise.all(['christelle_base.glb', 'walk.glb', 'idle.glb'].map(f => L.loadAsync(base + f)));
  const root = new THREE.Group();
  const model = g.scene; root.add(model);
  const gold = new THREE.MeshStandardMaterial({ color: 0xffc766, roughness: 0.2, metalness: 1, emissive: 0x3a2200, emissiveIntensity: 0.3 });
  model.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.frustumCulled = false;
    const n = [].concat(o.material)[0].name;
    if (n === 'f020_body') o.material = new THREE.MeshPhysicalMaterial({ map: tex('body_ivory.jpg'), normalMap: tex('f020_body_normal.jpg', false), roughness: 0.62, sheen: 0.7, sheenRoughness: 0.45, sheenColor: new THREE.Color(0xfff0dc) });
    else if (n === 'f020_head') o.material = new THREE.MeshPhysicalMaterial({ map: tex('head_glam.jpg'), normalMap: tex('f020_head_normal.jpg', false), roughness: 0.5, sheen: 0.3, sheenColor: new THREE.Color(0xffd6c4) });
    else o.material = new THREE.MeshStandardMaterial({ map: tex('f020_opacity_color.png'), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.5 });
    o.userData.part = n;
  });
  model.updateMatrixWorld(true);
  const bone = n => model.getObjectByName(n);
  const head = bone('Bip01_Head'), pelvis = bone('Bip01_Pelvis');
  // ---- long dark waves, sized to the real head (bind pose is upright) ----
  const hp = new THREE.Vector3(); head.getWorldPosition(hp);
  const hair = new THREE.Group();
  const shell = hairShell(); hair.add(shell);
  for (const sd of [-1, 1]) for (let k = 0; k < 3; k++) {
    const pts = [];
    for (let j = 0; j <= 14; j++) {
      const t = j / 14, y = 0.12 - t * (0.66 + k * 0.05), out = Math.sin(Math.min(1, t * 1.5) * Math.PI * 0.5), wave = Math.sin(t * 10 + k * 1.7) * 0.026 * t;
      pts.push(new THREE.Vector3(sd * (0.085 + k * 0.02 + out * (0.07 - k * 0.01) + wave), y, -0.01 - k * 0.03 + out * (0.075 - k * 0.012)));
    }
    hair.add(ribbon(pts, 0.085 - k * 0.008, sd, k === 1 ? 0x4a2216 : 0x2c140f));
  }
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.118, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.55), shell.material);
  cap.scale.set(1.0, 1.05, 1.08); cap.position.set(0, 0.07, -0.012); cap.rotation.x = -0.42; hair.add(cap);
  const S = Number(new URLSearchParams(location.search).get('hairscale') ?? 0.9);
  hair.scale.setScalar(S);
  hair.position.set(hp.x, hp.y + 0.04, hp.z - 0.005);
  hair.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
  model.add(hair); head.attach(hair);
  // ---- gold chain belt at the waist, bracelets ----
  const pp = new THREE.Vector3(); pelvis.getWorldPosition(pp);
  const belt = new THREE.Group();
  for (const [r, y] of [[0.152, 0.0], [0.156, -0.022]]) { const b = new THREE.Mesh(new THREE.TorusGeometry(r, 0.0045, 6, 64), gold); b.rotation.x = Math.PI / 2; b.scale.y = 0.78; b.position.y = y; belt.add(b); }
  const medal = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.006, 18), gold); medal.rotation.x = Math.PI / 2; medal.position.set(0.03, -0.012, 0.125); belt.add(medal);
  belt.position.set(pp.x, pp.y + 0.08, pp.z + 0.01); model.add(belt); bone('Bip01_Spine').attach(belt);
  for (const side of ['L', 'R']) {
    const hb = bone(`Bip01_${side}_Hand`); const p = new THREE.Vector3(); hb.getWorldPosition(p);
    const bangle = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.004, 8, 24), gold); bangle.position.copy(p); bangle.lookAt(p.clone().add(new THREE.Vector3(side === 'L' ? 1 : -1, 0, 0))); model.add(bangle); hb.attach(bangle);
  }
  // ---- animation: in-place walk + idle, cross-faded by speed ----
  const inPlace = clip => { for (const t of clip.tracks) if (t.name === 'Bip01.position') { const v = t.values; for (let i = 0; i < v.length; i += 3) { v[i] = v[0]; v[i + 2] = v[2]; } } return clip; };
  const mixer = new THREE.AnimationMixer(model);
  const aWalk = mixer.clipAction(inPlace(walk.animations[0])), aIdle = mixer.clipAction(inPlace(idle.animations[0]));
  aWalk.play(); aIdle.play(); aWalk.setEffectiveWeight(0); aIdle.setEffectiveWeight(1);
  let w = 0;
  const rig = {
    real: true, root, head, hair,
    update(dt, speed) {
      const target = speed > 0.3 ? 1 : 0;
      w += (target - w) * (1 - Math.exp(-8 * dt));
      aWalk.setEffectiveWeight(w); aIdle.setEffectiveWeight(1 - w);
      aWalk.timeScale = Math.max(0.6, Math.min(2.4, speed / 1.25));
      mixer.update(dt);
    },
  };
  return rig;
}
