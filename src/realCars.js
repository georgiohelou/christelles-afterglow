// Realistic car models (Sketchfab via Objaverse, CC BY 4.0 — see CREDITS.md) normalised for the game:
// length ~4.6 m, nose toward +z, wheels on the ground, body repainted with clearcoat paint.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

const loader = new GLTFLoader();
const draco = new DRACOLoader(); draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/');
loader.setDRACOLoader(draco);
export { loader as gltfLoader };

const cache = new Map();
export function loadGLB(path) { if (!cache.has(path)) cache.set(path, loader.loadAsync(path)); return cache.get(path); }

// flip: rotate 180° if the model's nose points to -z after loading
const MODELS = {
  marina_gt: { file: '../fleet/marina_gt.glb', length: 4.85, flip: false },
  riviera_s: { file: '../fleet/riviera_s.glb', length: 4.6, flip: false },
  nocturne: { file: '../fleet/nocturne.glb', length: 4.65, flip: false },
  byblos_limousine: { file: '../fleet/byblos_limousine.glb', length: 5.3, flip: false },
  corniche_coupe: { file: '../fleet/corniche_coupe.glb', length: 4.7, flip: false },
  cedar_saloon: { file: '../fleet/cedar_saloon.glb', length: 4.95, flip: false },
  car038: { file: 'car038.glb', length: 4.7, flip: false },
  car039: { file: 'car039.glb', length: 4.6, flip: false },
  car040: { file: 'car040.glb', length: 4.5, flip: false },
};

export function normalise(object, length, flip = false) {
  object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object);
  const size = box.getSize(new THREE.Vector3());
  const inner = new THREE.Group(); inner.add(object);
  const alongX = size.x > size.z;
  const s = length / (alongX ? size.x : size.z);
  const c = box.getCenter(new THREE.Vector3());
  object.position.sub(new THREE.Vector3(c.x, box.min.y, c.z));
  inner.scale.setScalar(s);
  inner.rotation.y = (alongX ? -Math.PI / 2 : 0) + (flip ? Math.PI : 0);
  const outer = new THREE.Group(); outer.add(inner);
  return outer;
}

export async function makeRealCar(kind, color, opts = {}) {
  const spec = MODELS[kind];
  const gltf = await loadGLB('./assets/models/' + spec.file);
  const model = gltf.scene.clone(true);
  const paint = new THREE.MeshPhysicalMaterial({ name: 'paint', color, roughness: 0.28, metalness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04, sheen: 0.25, sheenColor: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.3), envMapIntensity: 1.6 });
  const car_paint_list = [];
  model.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    const n = (o.material.name || '').toLowerCase();
    if (n === 'paint') {   // fleet models: recolour their own paint (keeps side/normal conventions the model relies on)
      const m = o.material.clone(); m.color.set(color); m.metalness = 0.12; m.roughness = 0.28;
      if (m.isMeshPhysicalMaterial) { m.clearcoat = 1; m.clearcoatRoughness = 0.04; }
      m.name = 'paint'; o.material = m; car_paint_list.push(m);
    }
    else if (n.includes('body_color')) o.material = paint;
    else if (n === 'headlight') { o.material = o.material.clone(); o.material.emissive?.set(0xfff1dc); o.material.emissiveIntensity = 2.2; }
    else if (n === 'taillight') { o.material = o.material.clone(); o.material.emissive?.set(0xff1030); o.material.emissiveIntensity = 2.0; }
    else if (n.includes('stoplight')) o.material = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.04, 0.12), toneMapped: false });
    else if (o.material.isMeshStandardMaterial) { o.material = o.material.clone(); o.material.envMapIntensity = 1.4; }
  });
  const wheels = [];
  model.traverse(o => { if (/^Empty_FL_Wheels|^wheel_(FL|FR|RL|RR|F|R)$/.test(o.name)) wheels.push(o); });
  const car = normalise(model, spec.length, spec.flip);
  const box = new THREE.Box3().setFromObject(car); const sz = box.getSize(new THREE.Vector3());
  // soft contact shadow
  const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 64, 6, 32, 64, 64); grd.addColorStop(0, 'rgba(0,0,0,0.7)'); grd.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = grd; g.fillRect(0, 0, 64, 128);
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(sz.x * 1.4, sz.z * 1.15), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  sh.rotation.x = -Math.PI / 2; sh.position.y = 0.03; car.add(sh);
  car.userData = { wheels, spec: { r: 0.36, L: sz.z }, paint, real: true };
  if (window.__boostEnv) window.__boostEnv(car);
  return car;
}
