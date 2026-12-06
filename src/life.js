// LIFE IN THE STREETS — pedestrians, ambient traffic, parked cars and GTA-style carjacking.
// Characters + animations: Microsoft Rocketbox Avatar Library (MIT, (c) 2020 Microsoft).
// Cars: assets/fleet/fleet.json when present, else simplified copies of the game's car038/039/040.
// Self-contained: main.js only calls createLife(...) and life.update(dt, t). See LIFE_INTEGRATION.md.
import * as THREE_NS from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DEFAULT_VEHICLE2 } from './drive.js';

const LIFE = new URL('../assets/life/', import.meta.url).href;
const FLEET = new URL('../assets/fleet/', import.meta.url).href;
const PI = Math.PI, TAU = PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrapA = a => { a = (a + PI) % TAU; return a < 0 ? a + PI : a - PI; };
const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[(Math.random() * arr.length) | 0];
const pickW = list => { let s = 0; for (const [, w] of list) s += w; let r = Math.random() * s; for (const [v, w] of list) { if ((r -= w) <= 0) return v; } return list[0][0]; };

// ---------------------------------------------------------------- people
const PED_TYPES = [
  { file: 'Female_Adult_01', code: 'f001', sex: 'f', op: true },   // pink shirt, jeans
  { file: 'Female_Adult_03', code: 'f003', sex: 'f', op: true },   // violet top
  { file: 'Female_Adult_17', code: 'f006', sex: 'f', op: true },   // green tee, light jeans
  { file: 'Female_Party_02', code: 'f022', sex: 'f', op: true },   // evening dress
  { file: 'Sports_Female_02', code: 'f013', sex: 'f', op: true, sporty: true }, // tank top (jogger)
  { file: 'Male_Adult_01', code: 'm002', sex: 'm', op: true },     // striped polo, shorts
  { file: 'Male_Adult_08', code: 'm014', sex: 'm', op: true },     // light-blue shirt
  { file: 'Male_Adult_16', code: 'm019', sex: 'm', op: false },    // blue tee
  { file: 'Male_Adult_14', code: 'm012', sex: 'm', op: false },    // older man, grey shirt, chinos
  { file: 'Male_Adult_10', code: 'm024', sex: 'm', op: true, sporty: true },   // track jacket (jogger)
];
const CLIPS = {
  f: { walk: 'f_walk_stroll_01', walk2: 'f_walk_neutral_02', run: 'f_run_slow_01', idle: 'f_idle_neutral_01', talk: 'f_gestic_talk_relaxed_01', sit: 'f_sit_chair_idle_relaxed_01', angry: 'f_idle_angry_01' },
  m: { walk: 'm_walk_stroll_01', walk2: 'm_walk_neutral_01', run: 'm_run_slow_01', idle: 'm_idle_neutral_01', talk: 'm_gestic_talk_relaxed_01', sit: 'm_sit_chair_idle_relaxed_01', angry: 'm_idle_angry_01' },
};
// Poly Haven outdoor_table_chair_set_01 (used by marina.js): seat centres in the set's local frame + facing
const CAFE_SEATS = [{ x: 0.03, z: 0.5, face: PI + 0.243 }, { x: -0.07, z: -0.44, face: 0.268 }];

// ---------------------------------------------------------------- cars
const FALLBACK_FLEET = [
  { id: 'car039', file: LIFE + 'cars/car039_lod.glb', name: 'COUPE', cls: 'sport', length: 4.55, paint: ['body_color'] },
  { id: 'car040', file: LIFE + 'cars/car040_lod.glb', name: 'GRAN COUPE', cls: 'sport', length: 4.5, paint: ['body_color'] },
  { id: 'car038', file: LIFE + 'cars/car038_lod.glb', name: 'ROADSTER', cls: 'sport', length: 4.6, paint: ['body_color'] },
];
// realistic street palettes (weights): white/silver/grey/black dominate, a few colours
const PALETTE = {
  default: [[0xf2f1ec, 20], [0xb9bcc0, 16], [0x7b7f85, 12], [0x16171a, 16], [0x1d2b4a, 7], [0x5b1a1f, 5], [0xc8b89a, 5], [0x2f4a3a, 3], [0x8a1c1c, 4], [0x3b5f8a, 3], [0x4a4038, 3]],
  taxi: [[0xf3efe3, 5], [0xe9dcc0, 3], [0xe8b923, 2], [0xeeeeea, 3]],
  sport: [[0xf2f1ec, 6], [0x16171a, 8], [0xa30f1c, 4], [0x9fa3a8, 6], [0x1b2f5e, 4], [0xd8c7a6, 2], [0x4a4f55, 4]],
  suv: [[0xf2f1ec, 8], [0x16171a, 10], [0x7b7f85, 7], [0xb9bcc0, 6], [0x2a3640, 4], [0x5a4a3a, 3]],
  van: [[0xf4f4f2, 12], [0xb9bcc0, 4], [0x2a3d5c, 2], [0x7b7f85, 2]],
};
const CLASS_CFG = {
  sedan: { engineAccel: 11, gearTops: [13, 21, 29, 36, 42, 46] },
  taxi: { engineAccel: 10, gearTops: [12, 20, 28, 35, 40, 44] },
  hatch: { engineAccel: 11, gearTops: [13, 21, 29, 35, 40, 44], mass: 1150 },
  compact: { engineAccel: 11, gearTops: [13, 21, 29, 35, 40, 44], mass: 1150 },
  suv: { engineAccel: 10, mass: 2000, cgHeight: 0.7, gearTops: [13, 21, 29, 36, 41, 45] },
  van: { engineAccel: 8, mass: 2200, cgHeight: 0.8, gearTops: [12, 19, 26, 32, 37, 40] },
  sport: {},
};
const NICE = { sedan: 'CITY SEDAN', taxi: 'SERVICE TAXI', hatch: 'HATCHBACK', compact: 'COMPACT', suv: 'SUV', van: 'VAN', sport: 'COUPE', pickup: 'PICKUP' };

function glowTex(THREE) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32); grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,255,255,0.55)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function blobTex(THREE) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 64, 6, 32, 64, 64); grd.addColorStop(0, 'rgba(0,0,0,0.75)'); grd.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = grd; g.fillRect(0, 0, 64, 128);
  return new THREE.CanvasTexture(c);
}

export function createLife(opts) {
  const THREE = opts.THREE || THREE_NS;
  const { scene, camera } = opts;
  const getPlayer = opts.getPlayer || (() => ({ x: 0, z: 0 }));
  const getPlayerCar = opts.getPlayerCar || (() => null);
  const getCars = opts.getCars || (() => []);
  const blocked = opts.blocked || (() => false);
  const roads = { roadsX: [-110, -55, 0, 55, 110], roadsZ: [-30, 35, 100, 165], marinaDriveZ: -44.4, ...(opts.roads || {}) };
  const cafes = opts.cafes || [];
  const GY = opts.groundY ?? 0.06;
  let density = opts.density ?? 1;
  const onEvent = opts.onEvent || (() => {}); // (type, {x, z, ...}) — 'scream' | 'shout' | 'honk' | 'thud' | 'sparks' | 'alarm' | 'knockdown'
  let heat = 0;

  const loader = new GLTFLoader();
  const draco = new DRACOLoader(); draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/');
  loader.setDRACOLoader(draco);
  const texLoader = new THREE.TextureLoader();
  const tex = (f, srgb = true) => { const t = texLoader.load(LIFE + 'tex/' + f); t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };

  const group = new THREE.Group(); group.name = 'life'; scene.add(group);
  const frustum = new THREE.Frustum(), projM = new THREE.Matrix4(), sph = new THREE.Sphere();
  const camPos = new THREE.Vector3();
  const stats = { peds: 0, pedsAnimated: 0, cars: 0, parked: 0 };

  // ================================================================== walk network
  const segs = [];
  const addSeg = (ax, az, bx, bz, w, kind) => { const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz); if (len < 4) return; segs.push({ ax, az, ux: dx / len, uz: dz / len, nx: -dz / len, nz: dx / len, len, w, kind }); };
  addSeg(-184, -51.2, 184, -51.2, 1.35, 'promenade');
  if (opts.sidewalks && opts.sidewalks.length) for (const s of opts.sidewalks) addSeg(s.ax, s.az, s.bx, s.bz, s.w ?? 1.2, s.kind || 'sidewalk');
  else {
    const zTop = roads.roadsZ[0] + 7.6;
    for (const x of roads.roadsX) for (const sd of [-1, 1]) addSeg(x + sd * 8.1, zTop, x + sd * 8.1, 196, 1.15, 'sidewalk');
    for (const z of roads.roadsZ) for (const sd of [-1, 1]) { if (z === roads.roadsZ[0] && sd < 0) continue; addSeg(-184, z + sd * 7.6, 184, z + sd * 7.6, 1.15, 'sidewalk'); }
  }
  const onRoad = (x, z) => (z > roads.roadsZ[0] - 6.5 && roads.roadsX.some(rx => Math.abs(x - rx) < 6.9)) || roads.roadsZ.some(rz => Math.abs(z - rz) < 6.4) || Math.abs(z - roads.marinaDriveZ) < 5;
  const cafeBlocked = (x, z, r) => cafes.some(c => Math.abs(x - c.x) < 1.25 + r && Math.abs(z - c.z) < 1.25 + r);
  const pedBlockedW = (x, z, r) => blocked(x, z, r) || cafeBlocked(x, z, r);
  const segPos = (sg, s, lat) => [sg.ax + sg.ux * s + sg.nx * lat, sg.az + sg.uz * s + sg.nz * lat];

  // café seats
  const seats = [];
  for (const c of cafes) for (const st of CAFE_SEATS) {
    const r = c.rot || 0, cs = Math.cos(r), sn = Math.sin(r);
    seats.push({ x: c.x + st.x * cs + st.z * sn, z: c.z - st.x * sn + st.z * cs, face: st.face + r, ped: null, cafe: c });
  }

  // ================================================================== road network (lanes)
  const nodes = [];
  const DIRS = { E: [1, 0], W: [-1, 0], N: [0, -1], S: [0, 1] };
  const OPP = { E: 'W', W: 'E', N: 'S', S: 'N' };
  const addNode = (x, z, half) => { nodes.push({ x, z, half, nb: {}, off: {} }); return nodes.length - 1; };
  const link = (a, b, dir, off) => { nodes[a].nb[dir] = b; nodes[a].off[dir] = off; nodes[b].nb[OPP[dir]] = a; nodes[b].off[OPP[dir]] = off; };
  const grid = {};
  const xs = [-183, ...roads.roadsX, 183], zsAll = [...roads.roadsZ, 195];
  for (const z of roads.roadsZ) for (const x of xs) grid[x + ',' + z] = addNode(x, z, roads.roadsX.includes(x) ? 7.6 : 8);
  for (const x of roads.roadsX) grid[x + ',195'] = addNode(x, 195, 8);
  for (const z of roads.roadsZ) for (let i = 0; i < xs.length - 1; i++) link(grid[xs[i] + ',' + z], grid[xs[i + 1] + ',' + z], 'E', 3.0);
  for (const x of roads.roadsX) for (let i = 0; i < zsAll.length - 1; i++) link(grid[x + ',' + zsAll[i]], grid[x + ',' + zsAll[i + 1]], 'S', 3.25);
  const mA = addNode(-183, roads.marinaDriveZ, 8), mB = addNode(183, roads.marinaDriveZ, 8);
  link(mA, mB, 'E', 2.4);
  const edges = [];
  nodes.forEach((n, i) => { for (const d of ['E', 'S']) if (n.nb[d] != null) edges.push({ a: i, b: n.nb[d], d, off: n.off[d], marina: i === mA }); });
  const right = d => { const [dx, dz] = DIRS[d]; return [-dz, dx]; };
  const lanePt = (n, d, off, along) => { const [dx, dz] = DIRS[d], [rx, rz] = right(d); return [n.x + dx * along + rx * off, n.z + dz * along + rz * off]; };

  // ================================================================== shared assets
  const T = { ready: false, pedTpl: [], clips: { f: {}, m: {} }, sitOff: null, carTpl: [], credits: [] };
  const lightTex = glowTex(THREE), shadowTex = blobTex(THREE);
  const HEAD_C = new THREE.Color(1.3, 1.18, 0.98), TAIL_C = new THREE.Color(0.9, 0.05, 0.06), BRAKE_C = new THREE.Color(2.6, 0.14, 0.1);
  const lampMat = new THREE.MeshBasicMaterial({ map: lightTex, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false });
  // close-up lamp glows filled the screen (crash at point-blank range): fade them out within ~8 m of the camera
  lampMat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vLampD;').replace('#include <project_vertex>', '#include <project_vertex>\nvLampD = -mvPosition.z;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLampD;').replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.rgb *= smoothstep(1.5, 9.0, vLampD);');
  };
  const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false });
  const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2);
  const paintCache = new Map();
  const paintMat = hex => { if (!paintCache.has(hex)) paintCache.set(hex, new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.32, metalness: 0.45, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.3 })); return paintCache.get(hex); };

  const inPlace = clip => {
    clip.tracks = clip.tracks.filter(t => !t.name.startsWith('MotionExtractionHelper'));
    let dist = 0;
    for (const t of clip.tracks) if (t.name === 'Bip01.position') {
      const v = t.values, n = v.length / 3; dist = Math.hypot(v[(n - 1) * 3] - v[0], v[(n - 1) * 3 + 2] - v[2]);
      for (let i = 0; i < v.length; i += 3) { v[i] = v[0]; v[i + 2] = v[2]; }
    }
    clip.userData = { speed: dist / clip.duration }; return clip;
  };

  async function loadPeople() {
    const names = [...new Set([...Object.values(CLIPS.f), ...Object.values(CLIPS.m)])];
    const [models, anims] = await Promise.all([
      Promise.all(PED_TYPES.map(t => loader.loadAsync(LIFE + 'peds/' + t.file + '.glb'))),
      Promise.all(names.map(n => loader.loadAsync(LIFE + 'anim/' + n + '.glb'))),
    ]);
    const byName = {}; names.forEach((n, i) => { byName[n] = inPlace(anims[i].animations[0]); });
    for (const sx of ['f', 'm']) for (const k in CLIPS[sx]) T.clips[sx][k] = byName[CLIPS[sx][k]];
    T.pedTpl = models.map((g, i) => {
      const P = PED_TYPES[i], model = g.scene;
      const body = new THREE.MeshStandardMaterial({ map: tex(P.code + '_body_color.jpg'), normalMap: tex(P.code + '_body_normal.jpg', false), roughness: 0.78 });
      const head = new THREE.MeshStandardMaterial({ map: tex(P.code + '_head_color.jpg'), roughness: 0.6 });
      const op = P.op ? new THREE.MeshStandardMaterial({ map: tex(P.code + '_opacity_color.png'), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.6 }) : null;
      model.traverse(o => {
        if (!o.isMesh) return;
        const n = [].concat(o.material)[0].name || '';
        if (n.endsWith('_body')) o.material = body; else if (n.endsWith('_head')) o.material = head;
        else if (op) o.material = op; else o.visible = false;
        o.castShadow = false; o.receiveShadow = false;
      });
      return model;
    });
    // calibrate the seated pose: where is the pelvis relative to the model root?
    T.sitOff = {};
    for (const sx of ['f', 'm']) for (const k of ['sit']) {
      const m = SkeletonUtils.clone(T.pedTpl[sx === 'f' ? 0 : 5]);
      const mx = new THREE.AnimationMixer(m); mx.clipAction(T.clips[sx][k]).play(); mx.update(0); m.updateMatrixWorld(true);
      const p = new THREE.Vector3(); m.getObjectByName('Bip01_Pelvis').getWorldPosition(p);
      T.sitOff[sx + k] = p;
    }
  }

  function prepCar(gltf, e) {
    const root = gltf.scene; root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    root.traverse(o => { if (o.isMesh && o.visible) { o.geometry.computeBoundingBox(); box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)); } });
    const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const alongX = size.x > size.z;
    const s = (e.length || 4.5) / (alongX ? size.x : size.z);
    const M = new THREE.Matrix4().makeRotationY((alongX ? -PI / 2 : 0) + (e.flip ? PI : 0))
      .multiply(new THREE.Matrix4().makeScale(s, s, s)).multiply(new THREE.Matrix4().makeTranslation(-c.x, -box.min.y, -c.z));
    const paintNames = (e.paint || []).map(p => String(p).toLowerCase());
    const isPaint = m => { const n = (m.name || '').toLowerCase(); return paintNames.length ? paintNames.some(p => n === p || n.includes(p)) : /body|paint/.test(n); };
    const groups = new Map();
    root.traverse(o => {
      if (!o.isMesh || !o.visible) return;
      if (/^text/i.test(o.name)) return; // badge lettering
      const mats = [].concat(o.material);
      const base = o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(M, o.matrixWorld));
      const parts = mats.length > 1 && base.groups.length ? base.groups.map(gr => { const g2 = base.clone(); g2.setIndex(base.index ? Array.from(base.index.array.slice(gr.start, gr.start + gr.count)) : null); g2.clearGroups(); return [g2, mats[gr.materialIndex]]; }) : [[base, mats[0]]];
      for (const [g, m] of parts) {
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
        if (!g.index) { const idx = []; for (let i = 0; i < g.attributes.position.count; i++) idx.push(i); g.setIndex(idx); }
        if (!g.attributes.normal) g.computeVertexNormals();
        const key = m.uuid + '|' + Object.keys(g.attributes).sort().join(',');
        if (!groups.has(key)) groups.set(key, { mat: m, geos: [] });
        groups.get(key).geos.push(g);
      }
    });
    // collapse materials into a few buckets (same texture / transparency / metal-vs-matte), colour baked into vertex
    // colours, so a traffic car costs ~3-6 draw calls instead of 10-20
    const parts = [], buckets = new Map();
    for (const { mat, geos } of groups.values()) {
      const g = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
      if (!g) continue;
      const paint = isPaint(mat);
      const emissive = mat.emissive && mat.emissive.getHex() !== 0 && (mat.emissiveIntensity ?? 1) > 0;
      if (emissive && !mat.map && !mat.emissiveMap && !paint) { // lamp lenses → one unlit vertex-coloured bucket
        const n = g.attributes.position.count, cArr = new Float32Array(n * 3), c = mat.emissive.clone().multiplyScalar(Math.min(3, mat.emissiveIntensity ?? 1)).add(mat.color.clone().multiplyScalar(0.3));
        for (let i = 0; i < n; i++) { cArr[i * 3] = c.r; cArr[i * 3 + 1] = c.g; cArr[i * 3 + 2] = c.b; }
        if (g.attributes.uv) g.deleteAttribute('uv');
        g.setAttribute('color', new THREE.BufferAttribute(cArr, 3));
        if (!buckets.has('emis')) buckets.set('emis', { mat: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), geos: [], basic: true });
        buckets.get('emis').geos.push(g); continue;
      }
      mat.forceSinglePass = true;
      if (paint || !mat.isMeshStandardMaterial || emissive || mat.emissiveMap) { if (mat.isMeshStandardMaterial) mat.envMapIntensity = 1.3; parts.push({ geo: g, mat, paint }); continue; }
      const tex = mat.map || null;
      if (!tex && g.attributes.uv) g.deleteAttribute('uv');
      if (tex && !g.attributes.uv) { parts.push({ geo: g, mat, paint: false }); continue; }
      const glass = mat.transparent || mat.opacity < 1 || mat.transmission > 0;
      const key = [tex ? tex.uuid : '-', mat.normalMap ? mat.normalMap.uuid : '-', glass ? 'T' + Math.round(mat.opacity * 4) : 'O', (mat.metalness ?? 0) > 0.5 ? 'm' : 'd', mat.alphaTest > 0 ? 'a' : '', mat.side].join('|');
      const n = g.attributes.position.count, cArr = new Float32Array(n * 3), c = mat.color;
      for (let i = 0; i < n; i++) { cArr[i * 3] = c.r; cArr[i * 3 + 1] = c.g; cArr[i * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(cArr, 3));
      if (!buckets.has(key)) buckets.set(key, { mat, geos: [] });
      buckets.get(key).geos.push(g);
    }
    for (const { mat, geos } of buckets.values()) {
      const g = geos.length > 1 ? mergeGeometries(geos, false) : geos[0]; if (!g) continue;
      const m = mat.isMeshBasicMaterial ? mat : mat.clone(); m.vertexColors = true; m.forceSinglePass = true; m.color.set(0xffffff); if (!m.isMeshBasicMaterial) m.envMapIntensity = 1.3;
      parts.push({ geo: g, mat: m, paint: false });
    }
    const fb = new THREE.Box3(); for (const p of parts) { p.geo.computeBoundingBox(); fb.union(p.geo.boundingBox); }
    const sz = fb.getSize(new THREE.Vector3());
    const cls = (e.cls || e.class || 'sedan').toLowerCase();
    return { id: e.id, tris: parts.reduce((a, p) => a + (p.geo.index ? p.geo.index.count : p.geo.attributes.position.count) / 3, 0), name: (e.name || NICE[cls] || 'CAR').toUpperCase(), cls, wheelR: e.wheelRadius || 0.34, parts, L: sz.z, W: e.width || sz.x, H: e.height || sz.y, defaultColor: e.defaultColor, credit: e.credit };
  }

  async function loadCars() {
    let list = null;
    try {
      const r = await fetch(FLEET + 'fleet.json', { cache: 'no-cache' });
      if (r.ok) {
        const j = await r.json(); const arr = Array.isArray(j) ? j : (j.cars || j.fleet || j.vehicles || []);
        list = arr.filter(e => e && e.file).map(e => ({ ...e, file: /^(https?:|\/)/.test(e.file) ? e.file : FLEET + e.file, cls: e.class || e.cls, flip: !!(e.flipNose ?? e.flip), paint: [].concat(e.paint || e.paintMaterials || e.paint_materials || []) }));
      }
    } catch { /* no fleet yet */ }
    if (!list || !list.length) list = FALLBACK_FLEET;
    list = list.filter(e => !e.hero); // hero cars belong to main.js
    // traffic uses decimated copies (assets/life/cars/fleet_lod/<file>) when present; full model is swapped in on carjack
    const lodURL = e => LIFE + 'cars/fleet_lod/' + e.file.split('/').pop();
    const loadOne = e => (e.file.startsWith(FLEET) ? loader.loadAsync(lodURL(e)).catch(() => loader.loadAsync(e.file)) : loader.loadAsync(e.file)).then(g => Object.assign(prepCar(g, e), { entry: e }));
    const res = await Promise.allSettled(list.map(loadOne));
    T.carTpl = res.filter(r => r.status === 'fulfilled').map(r => r.value);
    if (!T.carTpl.length && list !== FALLBACK_FLEET) { // fleet broken → fallback
      const r2 = await Promise.allSettled(FALLBACK_FLEET.map(e => loader.loadAsync(e.file).then(g => prepCar(g, e))));
      T.carTpl = r2.filter(r => r.status === 'fulfilled').map(r => r.value);
    }
    T.credits = [...new Set(T.carTpl.map(t => t.credit).filter(Boolean))];
    if (!T.carTpl.length) console.warn('[life] no car models loaded');
  }

  const ready = Promise.all([loadPeople(), loadCars()]).then(() => { T.ready = true; }).catch(e => console.warn('[life] load failed', e));

  // ================================================================== ped instances
  let pedSeq = 0;
  function makePed(typeIdx) {
    const P = PED_TYPES[typeIdx];
    const model = SkeletonUtils.clone(T.pedTpl[typeIdx]);
    const root = new THREE.Group(); root.add(model); root.visible = false;
    const meshes = []; model.traverse(o => { if (o.isMesh) meshes.push(o); });
    const mixer = new THREE.AnimationMixer(model);
    const ped = { id: pedSeq++, type: P, sex: P.sex, root, model, meshes, mixer, act: {}, cur: null, role: null, x: 0, z: 0, heading: 0, speed: 0, animAcc: 0, shadow: false, active: false };
    return ped;
  }
  function play(p, k, fade = 0.35, timeScale = 1) {
    let a = p.act[k];
    if (!a) { a = p.act[k] = p.mixer.clipAction(T.clips[p.sex][k]); a.time = Math.random() * a.getClip().duration; }
    a.timeScale = timeScale;
    if (p.cur === k) return;
    const prev = p.cur ? p.act[p.cur] : null;
    a.reset(); a.time = Math.random() * a.getClip().duration; a.setEffectiveWeight(1); a.play();
    if (prev && fade > 0) a.crossFadeFrom(prev, fade, false); else if (prev) prev.stop();
    p.cur = k;
  }
  const walkTS = (p, k, v) => v / Math.max(0.3, T.clips[p.sex][k].userData.speed || 1.2);
  function setShadow(p, on) { if (p.shadow === on) return; p.shadow = on; for (const m of p.meshes) m.castShadow = on; }

  const pool = []; // ambient pedestrians (≤ 25)
  const drivers = []; // spare driver peds
  const fleeing = [];
  const groups = [];
  let poolTarget = 20;

  function ensurePool() {
    if (pool.length >= poolTarget) return;
    // round-robin over types, joggers are sporty types
    const idx = pool.length % PED_TYPES.length;
    const p = makePed((idx * 3 + 1) % PED_TYPES.length); pool.push(p); group.add(p.root);
  }

  function release(p) {
    if (p.seat) { p.seat.ped = null; p.seat = null; }
    if (p.grp) { const g = p.grp; p.grp = null; const i = groups.indexOf(g); if (i >= 0) groups.splice(i, 1); for (const q of g.members) if (q !== p && q.active) { q.grp = null; release(q); } }
    if (p.partner) { const q = p.partner; p.partner = null; if (q.partner === p) { q.partner = null; if (q.follow) release(q); } }
    p.follow = false; p.active = false; p.role = null; p.root.visible = false; p.dodge = 0;
  }

  // sampling a spawn point on the walk network
  function inView(x, z, r = 2) { sph.center.set(x, 1, z); sph.radius = r; return frustum.intersectsSphere(sph); }
  function sampleWalk(minR, maxR, preferKind = null) {
    const pl = getPlayer();
    for (let k = 0; k < 40; k++) {
      let sg = preferKind && Math.random() < 0.75 ? pick(segs.filter(s => s.kind === preferKind)) : pick(segs);
      // project player onto segment, sample around that projection so we stay in range
      const sp = clamp((pl.x - sg.ax) * sg.ux + (pl.z - sg.az) * sg.uz, 0, sg.len);
      const s = clamp(sp + rand(-maxR, maxR), 0.5, sg.len - 0.5), lat = rand(-sg.w, sg.w) * 0.7;
      const [x, z] = segPos(sg, s, lat);
      const d = Math.hypot(x - pl.x, z - pl.z);
      if (d < minR || d > maxR) continue;
      if (minR > 6 && d < 34 && inView(x, z)) continue; // don't pop in on screen close by
      if (pedBlockedW(x, z, 0.35) || onRoad(x, z)) continue;
      if (pool.some(q => q.active && Math.hypot(q.x - x, q.z - z) < 1.6)) continue;
      return { sg, s, lat, x, z };
    }
    return null;
  }

  function startWalker(p, at, kind) {
    Object.assign(p, { active: true, role: kind, sg: at.sg, s: at.s, lat: at.lat, latT: at.lat, dir: Math.random() < 0.5 ? 1 : -1, avoidT: 0, dodge: 0, follow: false, partner: null });
    p.speed = kind === 'jog' ? rand(2.6, 3.2) : rand(1.05, 1.4);
    p.walkKey = kind === 'jog' ? 'run' : (Math.random() < 0.6 ? 'walk' : 'walk2');
    [p.x, p.z] = segPos(p.sg, p.s, p.lat);
    p.heading = Math.atan2(-p.sg.uz * p.dir, p.sg.ux * p.dir);
    p.root.visible = true; p.cur = null; for (const k in p.act) p.act[k].stop();
    play(p, p.walkKey, 0, walkTS(p, p.walkKey, p.speed));
  }
  function startChat(members, at) {
    const g = { members, x: at.x, z: at.z, t: 0 };
    const n = members.length, base = rand(0, TAU);
    members.forEach((p, i) => {
      const a = base + i * TAU / n, r = n === 2 ? 0.5 : 0.62;
      Object.assign(p, { active: true, role: 'chat', grp: g, x: at.x + Math.cos(a) * r, z: at.z + Math.sin(a) * r, speed: 0, dodge: 0, chatT: rand(2, 6) });
      p.heading = Math.atan2(-(at.z - p.z), at.x - p.x); // face the centre
      p.root.visible = true; p.cur = null; for (const k in p.act) p.act[k].stop();
      play(p, i === 0 ? 'talk' : 'idle', 0);
    });
    groups.push(g);
  }
  function startSitter(p, seat) {
    Object.assign(p, { active: true, role: 'sit', seat, speed: 0, dodge: 0 });
    seat.ped = p;
    const k = 'sit';
    const off = T.sitOff[p.sex + k];
    // put the pelvis over the seat centre, ~0.56 m above the ground (folding chair seat 0.45 + pelvis bone)
    const ry = seat.face, cs = Math.cos(ry), sn = Math.sin(ry);
    p.x = seat.x - (off.x * cs + off.z * sn); p.z = seat.z - (-off.x * sn + off.z * cs);
    p.sitY = GY + 0.56 - off.y;
    p.heading = ry - PI / 2;
    p.root.visible = true; p.cur = null; for (const k2 in p.act) p.act[k2].stop();
    play(p, k, 0);
  }

  function manageRoles(initial) {
    const pl = getPlayer();
    const free = pool.filter(p => !p.active);
    if (!free.length) return;
    const minR = initial ? 3 : 26, maxR = initial ? 46 : 48;
    const count = r => pool.filter(p => p.active && p.role === r).length;
    // seats near the player first (sitters are calm and cheap)
    const nearSeats = seats.filter(s => !s.ped && Math.hypot(s.x - pl.x, s.z - pl.z) < 45 && (initial || Math.hypot(s.x - pl.x, s.z - pl.z) > 25 || !inView(s.x, s.z)));
    const wantSit = Math.round(density * Math.min(6, seats.filter(s => Math.hypot(s.x - pl.x, s.z - pl.z) < 45).length * 0.6));
    if (count('sit') < wantSit && nearSeats.length) {
      const seat = pick(nearSeats);
      // fill tables as couples when possible
      startSitter(free.pop(), seat);
      return;
    }
    const want = { walk: Math.round(8 * density), jog: Math.round(2 * density), chat: Math.round(4 * density), couple: Math.round(4 * density) };
    if (count('jog') < want.jog) {
      const p = free.find(q => q.type.sporty) || null;
      const at = p && sampleWalk(minR, maxR, 'promenade'); if (at) { startWalker(p, at, 'jog'); return; }
    }
    if (count('chat') < want.chat && free.length >= 2) {
      const at = sampleWalk(minR, maxR);
      if (at) { const n = free.length >= 3 && Math.random() < 0.4 ? 3 : 2; startChat(free.splice(-n, n), at); return; }
    }
    if (count('couple') < want.couple && free.length >= 2) {
      const at = sampleWalk(minR, maxR, Math.random() < 0.6 ? 'promenade' : null);
      if (at) {
        // mixed couple when we can
        const a = free.pop(); const bi = free.findIndex(q => q.sex !== a.sex); const b = free.splice(bi >= 0 ? bi : free.length - 1, 1)[0];
        startWalker(a, at, 'couple'); a.speed = rand(0.95, 1.15); play(a, 'walk', 0, walkTS(a, 'walk', a.speed)); a.walkKey = 'walk';
        startWalker(b, at, 'couple'); b.follow = true; b.partner = a; a.partner = b; b.dir = a.dir; b.speed = a.speed; b.walkKey = 'walk';
        b.lat = clamp(a.lat + (a.lat > 0 ? -0.62 : 0.62), -a.sg.w, a.sg.w); play(b, 'walk', 0, walkTS(b, 'walk', b.speed));
        return;
      }
    }
    if (count('walk') < want.walk) { const at = sampleWalk(minR, maxR); if (at) { const p = free.find(q => !q.type.sporty) || free[0]; startWalker(p, at, 'walk'); } }
  }

  // ================================================================== cars
  let carSeq = 0;
  const traffic = []; // moving
  const parked = [];  // parked meshes currently placed
  const lifeCars = []; // exported: traffic + parked (state + radius)
  const CLASS_W = { sedan: 4, suv: 3, taxi: 3, van: 1.2, hatch: 3, compact: 3, sport: 0.8, convertible: 0.25, scooter: 1.6 };
  function pickTpl() { return pickW(T.carTpl.map(t => [t, CLASS_W[t.cls] ?? 1])); }
  function pickColor(tpl) {
    const pal = PALETTE[tpl.cls] || PALETTE.default;
    if (tpl.defaultColor != null && Math.random() < 0.15) return typeof tpl.defaultColor === 'string' ? parseInt(tpl.defaultColor.replace('#', ''), 16) : tpl.defaultColor;
    return pickW(pal);
  }
  function makeCarMesh(tpl, color) {
    const g = new THREE.Group();
    const paint = paintMat(color);
    const paintMeshes = [];
    for (const pt of tpl.parts) { const m = new THREE.Mesh(pt.geo, pt.paint ? paint : pt.mat); m.castShadow = false; m.receiveShadow = false; g.add(m); if (pt.paint) paintMeshes.push(m); }
    const sh = new THREE.Mesh(shadowGeo, shadowMat); sh.scale.set(tpl.W * 1.35, 1, tpl.L * 1.12); sh.position.y = 0.035; sh.renderOrder = -1; g.add(sh);
    const hw = tpl.W * 0.36, hy = Math.min(0.75, tpl.H * 0.48);
    const lights = { head: [], tail: [] };
    // all four lamp glows in ONE mesh (vertex colours; brake lights recolour the tail quads)
    const quad = (x, y, z, w) => { const q2 = new THREE.PlaneGeometry(w, w * 0.6); if (z < 0) q2.rotateY(PI); return q2.translate(x, y, z); };
    const lg = mergeGeometries([quad(-hw, hy, tpl.L * 0.5 + 0.06, 0.8), quad(hw, hy, tpl.L * 0.5 + 0.06, 0.8), quad(-hw, hy + 0.05, -tpl.L * 0.5 - 0.06, 0.5), quad(hw, hy + 0.05, -tpl.L * 0.5 - 0.06, 0.5)], false);
    const lc = new Float32Array(lg.attributes.position.count * 3);
    for (let i = 0; i < lc.length / 3; i++) { const c = i < 8 ? HEAD_C : TAIL_C; lc[i * 3] = c.r; lc[i * 3 + 1] = c.g; lc[i * 3 + 2] = c.b; }
    lg.setAttribute('color', new THREE.BufferAttribute(lc, 3));
    const lamp = new THREE.Mesh(lg, lampMat); lamp.renderOrder = 2; g.add(lamp); lights.head.push(lamp);
    g.userData = { spec: { r: tpl.wheelR, L: tpl.L }, wheels: [], real: true, paint, life: true, lights, paintMeshes, partMeshes: g.children.filter(o => o.isMesh && tpl.parts.some(p => p.geo === o.geometry)) };
    return g;
  }
  function setBrake(car, on) {
    if (car.braking === on) return; car.braking = on;
    const a = car.mesh.userData.lights.head[0].geometry.attributes.color, c = on ? BRAKE_C : TAIL_C;
    for (let i = 8; i < a.count; i++) a.setXYZ(i, c.r, c.g, c.b); a.needsUpdate = true;
  }
  function setLightsOn(mesh, on) { const L = mesh.userData.lights; for (const s of [...L.head, ...L.tail]) s.visible = on; }

  function seatDriver(car) {
    let d = drivers.pop();
    if (!d) d = makePed((Math.random() * PED_TYPES.length) | 0);
    d.active = true; d.role = 'drive'; d.cur = null; for (const k in d.act) d.act[k].stop();
    play(d, 'sit', 0); d.mixer.update(0.01);
    const off = T.sitOff[d.sex + 'sit'];
    const moto = car.tpl.cls === 'scooter';
    const seatY = moto ? 0.72 : clamp(car.tpl.H * 0.3 - 0.06, 0.24, 0.6);
    d.root.position.set(moto ? -off.x : car.tpl.W * 0.21 - off.x, seatY - off.y + 0.1, (moto ? -0.18 : -car.tpl.L * 0.07) - off.z);
    d.root.rotation.set(0, 0, 0); d.root.scale.setScalar(0.97); d.root.visible = true;
    car.mesh.add(d.root); car.driver = d; d.animAcc = 0;
  }

  // ---- lane path buffer
  function pathReset(car, x, z) { car.px = [x]; car.pz = [z]; car.lim = [99]; car.cum = [0]; car.s = 0; car.i = 0; }
  function pathPush(car, x, z, lim) {
    const n = car.px.length - 1, d = Math.hypot(x - car.px[n], z - car.pz[n]); if (d < 0.05) return;
    car.px.push(x); car.pz.push(z); car.lim.push(lim); car.cum.push(car.cum[n] + d);
  }
  function pathLine(car, x, z, lim) { const n = car.px.length - 1, x0 = car.px[n], z0 = car.pz[n], L = Math.hypot(x - x0, z - z0), k = Math.max(1, Math.ceil(L / 3)); for (let i = 1; i <= k; i++) pathPush(car, x0 + (x - x0) * i / k, z0 + (z - z0) * i / k, lim); }
  function pathQuad(car, cx, cz, x2, z2, lim) { const n = car.px.length - 1, x0 = car.px[n], z0 = car.pz[n]; for (let i = 1; i <= 10; i++) { const t = i / 10, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t; pathPush(car, a * x0 + b * cx + c * x2, a * z0 + b * cz + c * z2, lim); } }
  function pathCubic(car, c1x, c1z, c2x, c2z, x3, z3, lim) { const n = car.px.length - 1, x0 = car.px[n], z0 = car.pz[n]; for (let i = 1; i <= 14; i++) { const t = i / 14, u = 1 - t; pushC(u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t); } function pushC(a, b, c, d) { pathPush(car, a * x0 + b * c1x + c * c2x + d * x3, a * z0 + b * c1z + c * c2z + d * z3, lim); } }
  function appendLeg(car) {
    const n = nodes[car.planNode], din = car.planDir;
    const opts2 = Object.keys(n.nb).filter(d => d !== OPP[din]);
    let dout;
    if (!opts2.length) dout = OPP[din];
    else dout = pickW(opts2.map(d => [d, d === din ? 3 : 1]));
    const last = car.px.length - 1, x0 = car.px[last], z0 = car.pz[last];
    if (dout === OPP[din]) { // U-turn at the end of the road
      const [dx, dz] = DIRS[din], off = n.off[dout] ?? 3;
      const [ex, ez] = lanePt(n, dout, off, n.half);
      const R = off * 1.1;
      pathCubic(car, x0 + dx * R, z0 + dz * R, ex + dx * R, ez + dz * R, ex, ez, 3.5);
    } else if (dout === din) {
      const [ex, ez] = lanePt(n, dout, n.off[dout], n.half); pathLine(car, ex, ez, car.vmax);
    } else {
      const [ex, ez] = lanePt(n, dout, n.off[dout], n.half);
      const horiz = din === 'E' || din === 'W';
      const cx = horiz ? ex : x0, cz = horiz ? z0 : ez;
      const [rx, rz] = right(din), isRight = DIRS[dout][0] === rx && DIRS[dout][1] === rz;
      pathQuad(car, cx, cz, ex, ez, isRight ? 4.6 : 6.2);
    }
    const nx = n.nb[dout], nn = nodes[nx];
    const [qx, qz] = lanePt(nn, OPP[dout], -n.off[dout], nn.half); // entry point of next node, my lane
    pathLine(car, qx, qz, car.vmax);
    car.planNode = nx; car.planDir = dout;
  }
  function pathEnsure(car) {
    let guard = 0;
    while (car.cum[car.cum.length - 1] - car.s < 60 && guard++ < 6) appendLeg(car);
    if (car.i > 40) { const k = car.i - 2, cut = car.cum[k]; car.px.splice(0, k); car.pz.splice(0, k); car.lim.splice(0, k); car.cum.splice(0, k); for (let j = 0; j < car.cum.length; j++) car.cum[j] -= cut; car.s -= cut; car.i -= k; }
  }
  function pathAt(car, s, out) {
    let i = car.i; while (i < car.cum.length - 2 && car.cum[i + 1] < s) i++;
    const a = car.cum[i], b = car.cum[i + 1] ?? a + 1, t = clamp((s - a) / Math.max(1e-6, b - a), 0, 1);
    const x0 = car.px[i], z0 = car.pz[i], x1 = car.px[i + 1] ?? x0, z1 = car.pz[i + 1] ?? z0;
    out.x = x0 + (x1 - x0) * t; out.z = z0 + (z1 - z0) * t; out.h = Math.atan2(-(z1 - z0), x1 - x0); out.lim = car.lim[i + 1] ?? car.vmax; out.i = i;
    return out;
  }

  function spawnTraffic(initial) {
    if (!T.carTpl.length) return null;
    const pl = getPlayer(), minR = initial ? 12 : 55, maxR = initial ? 95 : 115;
    for (let k = 0; k < 40; k++) {
      const e = pick(edges);
      const fwd = Math.random() < 0.5;
      const from = nodes[fwd ? e.a : e.b], to = nodes[fwd ? e.b : e.a], d = fwd ? e.d : OPP[e.d];
      const len = Math.hypot(to.x - from.x, to.z - from.z);
      if (len < 20) continue;
      const along = rand(from.half + 4, len - to.half - 4);
      const [x, z] = lanePt(from, d, e.off, along);
      const dist = Math.hypot(x - pl.x, z - pl.z);
      if (dist < minR || dist > maxR) continue;
      if (!initial && dist < 80 && inView(x, z, 3)) continue;
      if (traffic.some(c => Math.hypot(c.state.x - x, c.state.z - z) < 12)) continue;
      const pc = getPlayerCar(); if (pc && Math.hypot(pc.state.x - x, pc.state.z - z) < 12) continue;
      const tpl = pickTpl(), color = pickColor(tpl);
      const mesh = makeCarMesh(tpl, color);
      const car = { id: carSeq++, kind: 'traffic', tpl, mesh, color, name: tpl.name, radius: Math.max(2.2, tpl.L * 0.5), length: tpl.L, width: tpl.W, parked: false,
        state: { x, z, heading: 0, vx: 0, vz: 0 }, v: rand(7, 10), vmax: e.marina ? rand(11.5, 14) : rand(9, 12.5), lat: 0, latT: 0, wait: 0, blocker: null, braking: false };
      pathReset(car, x, z);
      const [qx, qz] = lanePt(to, OPP[d], -e.off, to.half); pathLine(car, qx, qz, car.vmax);
      car.planNode = fwd ? e.b : e.a; car.planDir = d;
      pathEnsure(car);
      seatDriver(car);
      group.add(mesh); traffic.push(car);
      placeTraffic(car, 0);
      return car;
    }
    return null;
  }
  const tmpP = { x: 0, z: 0, h: 0, lim: 0, i: 0 };
  function placeTraffic(car) {
    const p = pathAt(car, car.s, tmpP); car.i = p.i;
    const sh = Math.sin(p.h), ch = Math.cos(p.h);
    const x = p.x + sh * car.lat, z = p.z + ch * car.lat; // right = (sin h, cos h)
    const st = car.state;
    st.vx = Math.cos(p.h) * car.v; st.vz = -Math.sin(p.h) * car.v;
    // gentle yaw smoothing so polyline corners never snap
    st.heading = st.heading + wrapA(p.h - st.heading) * (car.placed ? 0.5 : 1);
    st.x = x; st.z = z; car.placed = true;
    car.mesh.position.set(x, 0, z); car.mesh.rotation.set(0, st.heading + PI / 2, 0);
  }
  function removeTraffic(car, keepMesh = false) {
    const i = traffic.indexOf(car); if (i >= 0) traffic.splice(i, 1);
    if (car.driver) { const d = car.driver; car.driver = null; car.mesh.remove(d.root); d.active = false; d.root.visible = false; drivers.push(d); }
    if (!keepMesh) group.remove(car.mesh);
  }

  // obstacles ahead (cars as 3-point capsules)
  const obs = [];
  function gatherObstacles(pc, pl) {
    obs.length = 0;
    const capsule = (st, L, ref, r, mov, isTraffic) => { const fx = Math.cos(st.heading), fz = -Math.sin(st.heading), h = Math.max(0.6, L * 0.5 - 0.9); for (const k of [-1, 0, 1]) obs.push({ x: st.x + fx * h * k, z: st.z + fz * h * k, r, ref, moving: mov, traffic: isTraffic }); };
    for (const c of traffic) capsule(c.state, c.length, c, 1.0, c.v > 0.5, true);
    if (pc) capsule(pc.state, 4.6, pc, 1.05, Math.hypot(pc.state.vx, pc.state.vz) > 0.5, false);
    else obs.push({ x: pl.x, z: pl.z, r: 0.55, ref: 'player', moving: true, ped: true });
    for (const c of getCars()) if (c !== pc && c.state && !c.mesh?.userData?.life) capsule(c.state, 4.6, c, 1.05, Math.hypot(c.state.vx || 0, c.state.vz || 0) > 0.5, false);
    for (const p of pool) if (p.active && p.role !== 'sit') obs.push({ x: p.x, z: p.z, r: 0.45, ref: p, moving: true, ped: true });
    for (const p of fleeing) obs.push({ x: p.x, z: p.z, r: 0.45, ref: p, moving: true, ped: true });
    for (const p of extras) obs.push({ x: p.x, z: p.z, r: 0.5, ref: p, moving: p.role !== 'down', ped: true });
    for (const c of wrecks) capsule(c.state, c.length, c, 1.05, Math.hypot(c.phys.vx, c.phys.vz) > 0.5, false);
  }
  const look = { x: 0, z: 0, h: 0, lim: 0, i: 0 };
  function driveTraffic(car, dt) {
    pathEnsure(car);
    if (car.panicT > 0) car.panicT -= dt;
    let vt = car.vmax * (car.panicT > 0 ? 1.45 : 1), obstD = Infinity, hit = null;
    const lat = car.lat;
    const saveI = car.i;
    for (let k = 1; k <= 13; k++) {
      const d = k * 2;
      const p = pathAt(car, car.s + d, look);
      vt = Math.min(vt, Math.sqrt(p.lim * p.lim + 2 * 3.2 * Math.max(0, d - 2)));
      if (obstD < Infinity) continue;
      const px = p.x + Math.sin(p.h) * lat, pz = p.z + Math.cos(p.h) * lat;
      for (const o of obs) {
        if (o.ref === car) continue;
        const rr = 1.0 + o.r + 0.12;
        if (Math.abs(o.x - px) > rr || Math.abs(o.z - pz) > rr) continue;
        if ((o.x - px) ** 2 + (o.z - pz) ** 2 < rr * rr) {
          // deadlock tie-break: two traffic cars waiting on each other → lower id goes
          if (o.traffic && o.ref.blocker === car && car.id < o.ref.id) continue;
          obstD = d; hit = o; break;
        }
      }
    }
    car.i = saveI;
    car.blocker = hit && hit.traffic ? hit.ref : null;
    if (hit) {
      const gap = hit.ped ? 3.2 : 4.4;
      vt = Math.min(vt, obstD <= gap ? 0 : Math.sqrt(2 * 4.5 * (obstD - gap)) * 0.9);
    }
    // overtake static non-traffic obstacles (parked hero cars, stopped player car)
    if (hit && !hit.traffic && !hit.moving && car.v < 0.6) { car.wait += dt; if (car.wait > (hit.ped ? 4 : 1.6)) { car.latT = car.planDir && edgesOffFor(car) ? -2 * edgesOffFor(car) : -4.8; car.passRef = hit; } }
    else if (!hit) car.wait = Math.max(0, car.wait - dt);
    if (car.latT && car.passRef) { // back in lane once the obstacle is behind
      const fx = Math.cos(car.state.heading), fz = -Math.sin(car.state.heading);
      const o = car.passRef; if ((o.x - car.state.x) * fx + (o.z - car.state.z) * fz < -5.5 || car.wait > 14) { car.latT = 0; car.passRef = null; car.wait = 0; }
    }
    car.lat += clamp(car.latT - car.lat, -1.6 * dt, 1.6 * dt);
    const dv = vt - car.v;
    car.v = Math.max(0, car.v + clamp(dv, -9 * dt, 2.4 * dt));
    setBrake(car, dv < -0.4 || car.v < 0.2);
    car.s += car.v * dt;
    placeTraffic(car);
  }
  function edgesOffFor(car) { const n = nodes[car.planNode]; return n.off[OPP[car.planDir]] ?? 3; }

  // ---- parked cars: deterministic slots, meshes only near the player
  const slots = [];
  {
    let seed = 1337; const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const e of edges) {
      if (e.marina) continue;
      const a = nodes[e.a], b = nodes[e.b], len = Math.hypot(b.x - a.x, b.z - a.z), [dx, dz] = DIRS[e.d];
      for (const sd of [1, -1]) {
        if (e.d === 'E' && sd < 0 && a.z === roads.roadsZ[0]) continue; // no north kerb on the first road
        const curb = e.d === 'E' ? 5.25 : 5.75;
        const hd = sd > 0 ? e.d : OPP[e.d]; // right-hand kerb of each direction
        for (let s = a.half + 6; s < len - b.half - 6; s += 5.6 + R() * 4) {
          if (R() > 0.5) continue;
          const [rx, rz] = right(e.d);
          const x = a.x + dx * s + rx * curb * sd, z = a.z + dz * s + rz * curb * sd;
          const [hx, hz] = DIRS[hd];
          slots.push({ x, z, x0: x, z0: z, inX: -rx * sd, inZ: -rz * sd, curb, edge: e.d === 'E' ? 6.0 : 6.5, heading: Math.atan2(-hz, hx), car: null, taken: false, tplI: (R() * 1000) | 0, colR: R() });
        }
      }
    }
  }
  let slotsChecked = false;
  // parked cars are drawn with one InstancedMesh per template part (paint colour per instance):
  // ~26 parked cars cost only (#parts per model) draw calls in total.
  const PCAP = 32, inst = new Map(), mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3(), yAx = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  const instPaint = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.45, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.3 });
  let shadowInst = null;
  function instFor(tpl) {
    if (inst.has(tpl)) return inst.get(tpl);
    const meshes = tpl.parts.map(pt => { const m = new THREE.InstancedMesh(pt.geo, pt.paint ? instPaint : pt.mat, PCAP); m.count = 0; m.userData.paint = pt.paint; if (pt.paint) m.setColorAt(0, col.set(0xffffff)); group.add(m); return m; });
    const rec = { meshes, n: 0 }; inst.set(tpl, rec); return rec;
  }
  function slotColor(tpl, s) {
    const pal = PALETTE[tpl.cls] || PALETTE.default; let acc = 0; const tot = pal.reduce((a, [, w]) => a + w, 0);
    for (const [h, w] of pal) { acc += w / tot; if (s.colR <= acc) return h; }
    return pal[0][0];
  }
  // parked cars use only a few cheap everyday models (each model = its part count in draw calls)
  let parkList = null;
  function parkTpl(s) {
    if (!parkList) {
      const everyday = T.carTpl.filter(t => ['sedan', 'suv', 'taxi', 'van', 'hatch', 'compact'].includes(t.cls)).sort((a, b) => a.tris * a.parts.length - b.tris * b.parts.length).slice(0, 4);
      const moto = T.carTpl.filter(t => t.cls === 'scooter').slice(0, 1);
      parkList = everyday.length ? [...everyday, ...moto] : T.carTpl.slice(0, 4);
    }
    const PW = { sedan: 4, suv: 3, hatch: 3, compact: 3, taxi: 1.2, van: 1, scooter: 2 }, w = t => PW[t.cls] ?? 1;
    const tot = parkList.reduce((a, t) => a + w(t), 0); let r = (s.tplI % 1000) / 1000 * tot;
    for (const t of parkList) { if ((r -= w(t)) <= 0) return t; } return parkList[0];
  }
  function updateParked() {
    if (!T.carTpl.length) return;
    if (!slotsChecked) { slotsChecked = true; for (const s of slots) if (blocked(s.x, s.z, 1.0)) s.taken = true; }
    if (!shadowInst) { shadowInst = new THREE.InstancedMesh(shadowGeo, shadowMat, 64); shadowInst.frustumCulled = false; shadowInst.renderOrder = -1; group.add(shadowInst); }
    const pl = getPlayer();
    const near = slots.filter(s => !s.taken && Math.abs(s.x - pl.x) < 95 && Math.abs(s.z - pl.z) < 95).map(s => [s, Math.hypot(s.x - pl.x, s.z - pl.z)]).filter(([, d]) => d < 75).sort((a, b) => a[1] - b[1]).slice(0, Math.round(18 * Math.max(0.3, density))).map(([s]) => s);
    parked.length = 0;
    for (const rec of inst.values()) rec.n = 0;
    let ns = 0;
    for (const s of near) {
      const tpl = parkTpl(s);
      const rec = instFor(tpl); if (rec.n >= PCAP) continue;
      if (!s.car || s.car.tpl !== tpl) s.car = { id: carSeq++, kind: 'parked', tpl, mesh: null, parked: true, radius: Math.max(2.2, tpl.L * 0.5), length: tpl.L, width: tpl.W, name: tpl.name, color: slotColor(tpl, s), slot: s, state: { x: s.x, z: s.z, heading: s.heading, vx: 0, vz: 0 } };
      const c = s.car; parked.push(c);
      { const sh = Math.max(0, s.curb - (s.edge - tpl.W * 0.5 - 0.12)); s.x = s.x0 + s.inX * sh; s.z = s.z0 + s.inZ * sh; c.state.x = s.x; c.state.z = s.z; } // wide vans stay off the pavement
      q.setFromAxisAngle(yAx, s.heading + PI / 2); pos.set(s.x, 0, s.z); mtx.compose(pos, q, one);
      for (const m of rec.meshes) { m.setMatrixAt(rec.n, mtx); if (m.userData.paint) m.setColorAt(rec.n, col.set(c.color)); }
      rec.n++;
      if (ns < 64) { shadowInst.setMatrixAt(ns++, mtx.clone().multiply(new THREE.Matrix4().makeScale(tpl.W * 1.35, 1, tpl.L * 1.12)).setPosition(s.x, 0.035, s.z)); }
    }
    for (const rec of inst.values()) for (const m of rec.meshes) { m.count = rec.n; m.visible = rec.n > 0; m.instanceMatrix.needsUpdate = true; if (rec.n) m.computeBoundingSphere(); if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    shadowInst.count = ns; shadowInst.instanceMatrix.needsUpdate = true;
  }

  // ================================================================== carjacking
  function cfgFor(tpl) { return { ...DEFAULT_VEHICLE2, ...(CLASS_CFG[tpl.cls] || CLASS_CFG.sedan), halfLength: tpl.L * 0.5, halfWidth: tpl.W * 0.5 }; }
  function handOver(c) {
    const st = c.state;
    const out = { name: c.name, kind: c.tpl.cls, model: c.tpl.id, color: c.color, mesh: c.mesh, cfg: cfgFor(c.tpl), state: { x: st.x, z: st.z, heading: st.heading, vx: 0, vz: 0 }, wheelSpin: 0, fromLife: true };
    setLightsOn(c.mesh, true); c.braking = true; setBrake(c, false);
    c.mesh.visible = true;
    if (c.mesh.parent !== scene) { scene.attach(c.mesh); }
    const e = c.tpl.entry;
    if (e && e.file.startsWith(FLEET)) loader.loadAsync(e.file).then(g => { // swap the decimated body for the full model
      const full = prepCar(g, e), ud = c.mesh.userData;
      for (const m of ud.partMeshes || []) c.mesh.remove(m);
      ud.partMeshes = full.parts.map(pt => { const m = new THREE.Mesh(pt.geo, pt.paint ? ud.paint : pt.mat); m.castShadow = true; c.mesh.add(m); return m; });
    }).catch(() => {});
    return out;
  }
  function tryCarjack(player) {
    if (!T.ready || !player) return null;
    let best = null, bd = 3.0;
    for (const c of traffic) {
      const h = c.state.heading, fx = Math.cos(h), fz = -Math.sin(h); // left of the car = (-sin h, -cos h)
      const dxp = c.state.x + (-Math.sin(h)) * (c.width * 0.5 + 0.35) - fx * c.length * 0.05, dzp = c.state.z + (-Math.cos(h)) * (c.width * 0.5 + 0.35) - fz * c.length * 0.05;
      const d = Math.hypot(player.x - dxp, player.z - dzp); if (d < bd) { bd = d; best = c; }
    }
    for (const c of parked) { const d = Math.hypot(player.x - c.state.x, player.z - c.state.z) - c.length * 0.3; if (d < bd) { bd = d; best = c; } }
    for (const c of wrecks) { const d = Math.hypot(player.x - c.state.x, player.z - c.state.z) - c.length * 0.3; if (d < bd && Math.hypot(c.phys.vx, c.phys.vz) < 2) { bd = d; best = c; } }
    if (!best) return null;
    if (best.kind === 'traffic') {
      const d = best.driver; best.driver = null;
      removeTraffic(best, true);
      if (d) startFlee(d, best);
    } else if (best.kind === 'wreck') {
      wrecks.splice(wrecks.indexOf(best), 1);
      if (best.driver) { const d = best.driver; best.driver = null; startFlee(d, best); }
    } else {
      best.slot.taken = true; best.slot.car = null;
      best.mesh = makeCarMesh(best.tpl, best.color);
      best.mesh.position.set(best.state.x, 0, best.state.z); best.mesh.rotation.set(0, best.state.heading + PI / 2, 0); group.add(best.mesh);
      updateParked();
    }
    best.v = 0;
    return handOver(best);
  }
  function startFlee(d, car) {
    const h = car.state.heading, lx = -Math.sin(h), lz = -Math.cos(h);
    const wp = new THREE.Vector3(); d.root.getWorldPosition(wp);
    car.mesh.remove(d.root); group.add(d.root); d.root.scale.setScalar(1);
    d.role = 'flee'; d.t = 0; d.car = car; d.panicFlee = false;
    d.x = car.state.x + lx * (car.width * 0.5 + 0.2); d.z = car.state.z + lz * (car.width * 0.5 + 0.2);
    d.fromX = wp.x; d.fromZ = wp.z;
    d.heading = h + PI / 2; // facing out of the door
    d.cur = null; for (const k in d.act) d.act[k].stop();
    play(d, 'angry', 0, 1.2);
    d.root.position.set(d.fromX, GY, d.fromZ); d.root.visible = true; d.active = true;
    fleeing.push(d);
  }
  function updateFlee(d, dt, pl) {
    d.t += dt;
    let tilt = 0, y = GY;
    if (d.t < 0.55) { // yanked out of the seat: slide sideways + stumble
      const k = d.t / 0.55, e = 1 - (1 - k) * (1 - k);
      d.root.position.set(d.fromX + (d.x - d.fromX) * e, GY + Math.sin(k * PI) * 0.12, d.fromZ + (d.z - d.fromZ) * e);
      tilt = Math.sin(k * PI) * 0.35; y = null;
    } else if (d.panicFlee && d.t < 3.6) { d.t = 3.6; onEvent('scream', { x: d.x, z: d.z });
    } else if (d.t < 1.3) { // stumble back a step
      const k = (d.t - 0.55) / 0.75; tilt = Math.sin(k * PI * 2) * 0.18 * (1 - k);
      const h = d.heading; d.x += Math.cos(h) * dt * 1.4; d.z -= Math.sin(h) * dt * 1.4;
    } else if (d.t < 3.6) { // turn round and shake fists at the thief
      const want = Math.atan2(-(pl.z - d.z), pl.x - d.x); d.heading += wrapA(want - d.heading) * (1 - Math.exp(-6 * dt));
      if (d.cur !== 'angry') play(d, 'angry', 0.2, 1.25);
    } else { // storm off, jogging
      if (d.cur !== 'run') play(d, 'run', 0.3, walkTS(d, 'run', 3.4));
      const want = Math.atan2(-(d.z - pl.z), d.x - pl.x);
      d.heading += wrapA(want - d.heading) * (1 - Math.exp(-3 * dt));
      const nx = d.x + Math.cos(d.heading) * 3.4 * dt, nz = d.z - Math.sin(d.heading) * 3.4 * dt;
      if (!blocked(nx, nz, 0.3)) { d.x = nx; d.z = nz; } else d.heading += 1.2 * dt * 3;
      if (d.t > 14 || Math.hypot(d.x - pl.x, d.z - pl.z) > 60) { group.remove(d.root); d.root.visible = false; d.active = false; d.root.rotation.set(0, 0, 0); fleeing.splice(fleeing.indexOf(d), 1); drivers.push(d); return; }
    }
    if (y !== null) d.root.position.set(d.x, GY, d.z);
    d.root.rotation.set(0, d.heading + PI / 2, 0); d.root.rotateX(-tilt);
    d.mixer.update(dt);
  }

  // ================================================================== per-frame
  let frame = 0, initialised = false, parkT = 0, lastAx = null, lastAz = 0;
  const tmpV = new THREE.Vector3();
  function update(dt, t) {
    if (!T.ready) return;
    dt = Math.min(dt, 0.05); frame++;
    camera.updateMatrixWorld(); projM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(projM);
    camera.getWorldPosition(camPos);
    const pl = getPlayer(), pc = getPlayerCar();
    const ax = pc ? pc.state.x : pl.x, az = pc ? pc.state.z : pl.z;

    // ---- populate
    if (!initialised) { initialised = true; for (let i = 0; i < poolTarget; i++) ensurePool(); for (let i = 0; i < 40; i++) manageRoles(true); for (let i = 0; i < Math.round(12 * density); i++) spawnTraffic(true); updateParked(); }
    if (lastAx !== null && Math.hypot(ax - lastAx, az - lastAz) > 40) { // teleport / respawn: refill around the new spot
      for (const p of pool) if (p.active) release(p);
      for (let i = 0; i < 40; i++) manageRoles(true);
      for (const c of traffic.slice()) if (Math.hypot(c.state.x - ax, c.state.z - az) > 110) removeTraffic(c);
      for (let i = traffic.length; i < Math.round(12 * density); i++) spawnTraffic(true);
      updateParked();
    }
    lastAx = ax; lastAz = az;
    if (frame % 6 === 0) manageRoles(false);
    if (frame % 20 === 0 && traffic.length < Math.round(12 * density)) spawnTraffic(false);
    parkT += dt; if (parkT > 1) { parkT = 0; updateParked(); }

    // ---- traffic
    gatherObstacles(pc, pl);
    for (let i = traffic.length - 1; i >= 0; i--) {
      const c = traffic[i];
      const d = Math.hypot(c.state.x - ax, c.state.z - az);
      if (d > 135 || (d > 70 && traffic.length > Math.round(12 * density) && !inView(c.state.x, c.state.z, 3))) { removeTraffic(c); continue; }
      driveTraffic(c, dt);
      const vis = d < 95; c.mesh.visible = vis;
      if (c.driver) {
        const dd = Math.hypot(c.state.x - camPos.x, c.state.z - camPos.z);
        c.driver.root.visible = dd < 32;
        if (dd < 25 && (c.driver.animAcc += dt) > 0.1) { c.driver.mixer.update(c.driver.animAcc); c.driver.animAcc = 0; }
      }
    }

    // ---- pedestrians
    const pcSpeed = pc ? Math.hypot(pc.state.vx, pc.state.vz) : 0;
    let animated = 0, active = 0;
    for (const p of pool) {
      if (!p.active) continue;
      const dPl = Math.hypot(p.x - ax, p.z - az);
      if (dPl > 55 && p.role !== 'down' && !(p.follow && p.partner && p.partner.active)) { if (!inView(p.x, p.z) || dPl > 70) { release(p); continue; } }
      active++;
      if (p.role === 'walk' || p.role === 'jog' || p.role === 'couple') stepWalker(p, dt, pl, pc, pcSpeed);
      else if (p.role === 'chat') stepChat(p, dt, pc, pcSpeed);
      else if (p.role === 'down') stepDown(p, dt);
      else if (p.role === 'panic') stepPanic(p, dt, pc, pcSpeed);
      if (heat >= 3 && !pc && p.role !== 'down' && p.role !== 'panic' && Math.hypot(p.x - pl.x, p.z - pl.z) < 9 && Math.random() < dt * 0.5 * Math.min(4, heat - 2)) startPanic(p, pl.x, pl.z, rand(2.5, 4.5));
      if (!p.active) continue;
      // car danger dodge for everyone standing on the pavement
      if (p.dodge > 0) {
        p.dodge -= dt; const nx = p.x + p.dvx * dt, nz = p.z + p.dvz * dt; if (!blocked(nx, nz, 0.25)) { p.x = nx; p.z = nz; }
        if (p.dodge <= 0) { if (p.sg) { const rx = p.x - p.sg.ax, rz = p.z - p.sg.az; p.s = clamp(rx * p.sg.ux + rz * p.sg.uz, 0, p.sg.len); p.lat = p.latT = clamp(rx * p.sg.nx + rz * p.sg.nz, -p.sg.w * 1.4, p.sg.w * 1.4); } if (p.role === 'panic') play(p, 'run', 0.2, walkTS(p, 'run', p.pspeed)); else if (p.role === 'down') {} else if (p.walkKey && p.role !== 'chat') play(p, p.walkKey, 0.3, walkTS(p, p.walkKey, p.speed)); else play(p, 'idle', 0.3); }
      }
      // place
      if (p.role !== 'down') { const y = p.role === 'sit' ? p.sitY : GY; p.root.position.set(p.x, y, p.z); p.root.rotation.set(0, p.heading + PI / 2, 0); }
      const dc = Math.hypot(p.x - camPos.x, p.z - camPos.z);
      p.root.visible = dc < 50;
      setShadow(p, dc < 18);
      if (p.root.visible && inView(p.x, p.z, 1.4)) {
        p.animAcc += dt;
        const every = dc < 20 ? 1 : (dc < 35 ? 2 : 3);
        if ((frame + p.id) % every === 0) { p.mixer.update(p.animAcc); p.animAcc = 0; }
        animated++;
      } else p.animAcc = Math.min(p.animAcc + dt, 1);
    }
    for (let i = fleeing.length - 1; i >= 0; i--) updateFlee(fleeing[i], dt, pc ? pc.state : pl);
    for (let i = extras.length - 1; i >= 0; i--) { const p = extras[i]; if (p.role === 'down') stepDown(p, dt); else stepPanic(p, dt, pc, pcSpeed); if (p.role !== 'down' && p.active) { p.root.position.set(p.x, GY, p.z); p.root.rotation.set(0, p.heading + PI / 2, 0); } if (p.active) p.mixer.update(dt); }
    for (let i = wrecks.length - 1; i >= 0; i--) stepWreck(wrecks[i], dt, ax, az);
    stepFx(dt);
    heat = Math.max(0, heat - dt * 0.04);
    stats.peds = active; stats.pedsAnimated = animated; stats.cars = traffic.length; stats.parked = parked.length;
    // exported list
    lifeCars.length = 0; for (const c of traffic) lifeCars.push(c); for (const c of parked) lifeCars.push(c); for (const c of wrecks) lifeCars.push(c);
  }

  function dangerDodge(p, pc, pcSpeed) {
    if (!pc || pcSpeed < 2.5 || p.dodge > 0) return;
    const h = pc.state.heading, fx = Math.cos(h), fz = -Math.sin(h);
    const rx = p.x - pc.state.x, rz = p.z - pc.state.z, along = rx * fx + rz * fz, lat = rx * Math.sin(h) + rz * Math.cos(h);
    if (along > 0 && along < 2.5 + pcSpeed * (heat >= 3 ? 0.6 : 0.4) && Math.abs(lat) < 1.9) {
      if (p.noDodgeT > 0 && p.noDodgeT > performance.now()) return;
      if (Math.random() > (heat >= 3 ? 0.85 : 0.6)) { p.noDodgeT = performance.now() + 1500; return; } // froze like a deer in headlights
      const sgn = lat >= 0 ? 1 : -1;
      p.dvx = Math.sin(h) * sgn * 4.2; p.dvz = Math.cos(h) * sgn * 4.2; p.dodge = 0.75;
      p.heading = Math.atan2(-p.dvz, p.dvx);
      play(p, 'run', 0.12, walkTS(p, 'run', 4));
    }
  }
  function stepWalker(p, dt, pl, pc, pcSpeed) {
    dangerDodge(p, pc, pcSpeed);
    if (p.dodge > 0) return;
    const sg = p.sg;
    if (p.follow && p.partner && p.partner.active) { // couple: mirror the leader
      const L = p.partner; p.dir = L.dir; p.s = L.s; p.sg = L.sg; p.speed = L.speed;
      if (Math.abs(p.lat - L.lat) < 0.5) p.latT = clamp(L.lat + (L.lat > 0 ? -0.62 : 0.62), -sg.w * 1.2, sg.w * 1.2);
    } else {
      p.s += p.dir * p.speed * dt;
      if (p.s < 0.3 || p.s > sg.len - 0.3) { p.dir *= -1; p.s = clamp(p.s, 0.3, sg.len - 0.3); }
    }
    const fx = sg.ux * p.dir, fz = sg.uz * p.dir;
    // obstacle ahead (lamp posts, benches, palm pots)
    p.avoidT -= dt;
    if (!p.follow && p.avoidT <= 0 && frameParity(p)) {
      const ahx = p.x + fx * 0.9, ahz = p.z + fz * 0.9;
      if (pedBlockedW(ahx, ahz, 0.28)) {
        const alt = p.lat > 0 ? -sg.w * 0.75 : sg.w * 0.75; const [tx, tz] = segPos(sg, p.s + p.dir * 0.9, alt);
        if (!pedBlockedW(tx, tz, 0.28)) { p.latT = alt; p.avoidT = 1.2; } else { p.dir *= -1; p.avoidT = 1.5; }
      }
      // other people / player in the way: sidestep
      const others = pool;
      for (const q of others) {
        if (q === p || !q.active || q === p.partner) continue;
        const rx = q.x - p.x, rz = q.z - p.z; if (Math.abs(rx) > 1.6 || Math.abs(rz) > 1.6) continue;
        const along = rx * fx + rz * fz; if (along < 0) continue;
        const side = rx * sg.nx + rz * sg.nz;
        if (Math.abs(side) < 0.6) { p.latT = clamp(p.lat + (side > 0 ? -0.7 : 0.7), -sg.w, sg.w); p.avoidT = 0.8; break; }
      }
      if (!pc) { const rx = pl.x - p.x, rz = pl.z - p.z, along = rx * fx + rz * fz, side = rx * sg.nx + rz * sg.nz; if (along > 0 && along < 2.2 && Math.abs(side) < 0.7) { p.latT = clamp(p.lat + (side > 0 ? -0.8 : 0.8), -sg.w * 1.2, sg.w * 1.2); p.avoidT = 0.9; } }
    }
    p.lat += clamp(p.latT - p.lat, -0.9 * dt, 0.9 * dt);
    const nx = sg.ax + sg.ux * p.s + sg.nx * p.lat, nz = sg.az + sg.uz * p.s + sg.nz * p.lat;
    const vx = nx - p.x, vz = nz - p.z;
    p.x = nx; p.z = nz;
    if (vx * vx + vz * vz > 1e-6) p.heading += wrapA(Math.atan2(-vz, vx) - p.heading) * (1 - Math.exp(-7 * dt));
  }
  const frameParity = p => ((frame + p.id) & 1) === 0;
  function stepChat(p, dt, pc, pcSpeed) {
    dangerDodge(p, pc, pcSpeed);
    if (p.dodge > 0) return;
    p.chatT -= dt;
    if (p.chatT <= 0) { p.chatT = rand(3, 7); play(p, p.cur === 'talk' ? 'idle' : 'talk', 0.6); }
  }

  function setDensity(d) {
    density = clamp(d, 0, 1);
    const wantCars = Math.round(12 * density);
    while (traffic.length > wantCars) removeTraffic(traffic[traffic.length - 1]);
    const wantPeds = Math.round(20 * density);
    let act = pool.filter(p => p.active);
    for (let i = act.length - 1; i >= wantPeds; i--) release(act[i]);
  }
  // capsule test against life cars, same convention as main.js carPoints()/hitsCar()
  function hitsTraffic(st, minDist = 2.05) {
    const pts = s => { const fx = Math.cos(s.heading), fz = -Math.sin(s.heading); return [[s.x + fx * 1.55, s.z + fz * 1.55], [s.x, s.z], [s.x - fx * 1.55, s.z - fz * 1.55]]; };
    const mine = pts(st);
    for (const c of lifeCars) {
      if (Math.abs(c.state.x - st.x) > 7 || Math.abs(c.state.z - st.z) > 7) continue;
      if (c.phys && c.shoveT > 0) continue;
      if (c.tpl?.cls === 'scooter') continue;   // bikes are handled by collidePlayerCar (they get knocked away, never block)
      for (const [ax2, az2] of mine) for (const [bx, bz] of pts(c.state)) if (Math.hypot(ax2 - bx, az2 - bz) < minDist) return c;
    }
    return null;
  }


  // ================================================================== mayhem: shots, melee, crashes (no gore: comedic tumbles + gold stars)
  const extras = [];  // drivers / fleeing peds that got knocked down (not part of the ambient pool)
  const wrecks = [];  // stalled, shoved or abandoned cars (2D physics, takeable with E)
  const starTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.translate(32, 32); g.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 11 : 28, a = i * PI / 5 - PI / 2; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.fillStyle = '#ffd45a'; g.shadowColor = '#fff2b0'; g.shadowBlur = 8; g.fill(); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const starMat = new THREE.SpriteMaterial({ map: starTex, color: new THREE.Color(1.6, 1.3, 0.7), transparent: true, depthWrite: false, toneMapped: false });
  const sparkMat = new THREE.SpriteMaterial({ map: lightTex, color: new THREE.Color(3, 1.6, 0.5), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false });
  const sparks = [];
  for (let i = 0; i < 14; i++) { const sp = new THREE.Sprite(sparkMat); sp.visible = false; sp.scale.setScalar(0.18); group.add(sp); sparks.push({ sp, vx: 0, vy: 0, vz: 0, t: 0 }); }
  let sparkI = 0;
  function emitSparks(x, y, z, n = 7) {
    for (let i = 0; i < n; i++) { const s2 = sparks[sparkI++ % sparks.length]; s2.sp.position.set(x, y, z); s2.vx = rand(-3, 3); s2.vy = rand(0.5, 3.5); s2.vz = rand(-3, 3); s2.t = rand(0.18, 0.4); s2.sp.visible = true; }
    onEvent('sparks', { x, y, z });
  }
  function stepFx(dt) { for (const s2 of sparks) if (s2.sp.visible) { s2.t -= dt; s2.vy -= 12 * dt; s2.sp.position.x += s2.vx * dt; s2.sp.position.y = Math.max(0.05, s2.sp.position.y + s2.vy * dt); s2.sp.position.z += s2.vz * dt; s2.sp.scale.setScalar(0.06 + s2.t * 0.4); if (s2.t <= 0) s2.sp.visible = false; } }
  function starsFor(p, on) {
    if (on && !p.stars) { p.stars = [0, 1, 2].map(() => { const sp = new THREE.Sprite(starMat); sp.scale.setScalar(0.16); group.add(sp); return sp; }); }
    if (p.stars) for (const sp of p.stars) sp.visible = on;
  }
  function detachSocial(p) {
    if (p.seat) { p.seat.ped = null; p.seat = null; }
    if (p.grp) { const g = p.grp; p.grp = null; g.members = g.members.filter(q => q !== p); if (g.members.length < 2) { const i = groups.indexOf(g); if (i >= 0) groups.splice(i, 1); for (const q of g.members) q.grp = null; } }
    if (p.partner) { const q = p.partner; p.partner = null; if (q.partner === p) q.partner = null; q.follow = false; }
    p.follow = false; p.dodge = 0;
  }
  // knock a person over along (dx, dz). strength ~ impact speed (m/s). light = stagger only.
  function knock(p, dx, dz, strength, { melee = false, light = false, srcX = null, srcZ = null } = {}) {
    if (p.role === 'down') { p.kd.v = Math.max(p.kd.v, strength * 0.5); return; }
    if (p.role === 'flee') { const i = fleeing.indexOf(p); if (i >= 0) fleeing.splice(i, 1); extras.push(p); p.extra = true; }
    detachSocial(p);
    const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    p.role = 'down';
    p.kd = { t: 0, dx, dz, v: light ? Math.min(1.2, strength * 0.4) : Math.min(9, strength * 0.55), hop: light ? 0 : Math.min(0.6, strength * 0.05), maxAng: light ? 0.45 : PI / 2,
      dur: light ? 0.45 : (melee ? rand(1.4, 2.0) : rand(2.6, 3.6)), spin: light ? 0 : rand(-1, 1) * Math.min(6, strength * 0.4), spinA: 0,
      face: Math.atan2(dz, -dx), sx: srcX ?? p.x - dx * 5, sz: srcZ ?? p.z - dz * 5, light };
    play(p, light ? 'idle' : 'angry', 0.1, 1.4);
    onEvent(light ? 'shout' : 'knockdown', { x: p.x, z: p.z, strength });
  }
  const headP = new THREE.Vector3();
  function stepDown(p, dt) {
    const k = p.kd; k.t += dt;
    if (k.v > 0) { const nx = p.x + k.dx * k.v * dt, nz = p.z + k.dz * k.v * dt; if (!blocked(nx, nz, 0.3)) { p.x = nx; p.z = nz; } else k.v = 0; k.v = Math.max(0, k.v - 7 * dt); }
    const fall = k.light ? 0.22 : 0.4;
    let ang, y = GY;
    if (k.t < fall) { const e = k.t / fall; ang = k.maxAng * e * e; y += Math.sin(e * PI) * k.hop; }
    else if (k.t < fall + k.dur) { ang = k.maxAng; y += k.light ? 0 : 0.1; }
    else if (k.t < fall + k.dur + (k.light ? 0.3 : 0.75)) { const e = (k.t - fall - k.dur) / (k.light ? 0.3 : 0.75); ang = k.maxAng * (1 - e * e * (3 - 2 * e)); y += (k.light ? 0 : 0.1) * (1 - e); }
    else { starsFor(p, false); p.root.rotation.set(0, p.heading + PI / 2, 0); startPanic(p, k.sx, k.sz, k.light ? rand(2, 3.5) : rand(6, 9)); return; }
    k.spinA += k.spin * dt; k.spin *= Math.exp(-3 * dt);
    p.root.position.set(p.x, y, p.z);
    p.root.rotation.set(0, k.face + PI / 2 + k.spinA, 0); p.root.rotateX(-ang);
    p.heading = k.face + k.spinA;
    const showStars = !k.light && k.t > fall && k.t < fall + k.dur;
    starsFor(p, showStars);
    if (showStars) {
      const hb = p.model.getObjectByName('Bip01_Head'); if (hb) hb.getWorldPosition(headP); else headP.set(p.x, 0.4, p.z);
      p.stars.forEach((sp, i) => { const a = k.t * 4 + i * TAU / 3; sp.position.set(headP.x + Math.cos(a) * 0.24, headP.y + 0.22 + Math.sin(k.t * 6 + i) * 0.03, headP.z + Math.sin(a) * 0.24); });
    }
  }
  function startPanic(p, sx, sz, dur) {
    if (p.role === 'down') return;
    detachSocial(p);
    p.role = 'panic'; p.panicT = dur; p.psx = sx; p.psz = sz; p.jit = rand(-0.6, 0.6); p.pspeed = rand(3.4, 4.3); p.ret = null;
    play(p, 'run', 0.15, walkTS(p, 'run', p.pspeed));
  }
  function nearestSeg(x, z) {
    let best = null, bd = Infinity;
    for (const sg of segs) { const s2 = clamp((x - sg.ax) * sg.ux + (z - sg.az) * sg.uz, 0, sg.len), lat = clamp((x - sg.ax) * sg.nx + (z - sg.az) * sg.nz, -sg.w, sg.w); const [px, pz] = segPos(sg, s2, lat); const d = Math.hypot(px - x, pz - z); if (d < bd) { bd = d; best = { sg, s: s2, lat, x: px, z: pz, d }; } }
    return best;
  }
  function stepPanic(p, dt, pc, pcSpeed) {
    if (p.ret) { // calm down: walk back onto the nearest pavement, then carry on strolling
      const dx = p.ret.x - p.x, dz = p.ret.z - p.z, d = Math.hypot(dx, dz);
      if (d < 0.15) { if (p.extra) return retireExtra(p); startWalker(p, p.ret, 'walk'); return; }
      p.heading += wrapA(Math.atan2(-dz, dx) - p.heading) * (1 - Math.exp(-6 * dt));
      p.x += dx / d * Math.min(d, 1.3 * dt); p.z += dz / d * Math.min(d, 1.3 * dt);
      return;
    }
    dangerDodge(p, pc, pcSpeed);
    p.panicT -= dt;
    if (p.dodge > 0) return;
    const away = Math.atan2(-(p.z - p.psz), p.x - p.psx) + p.jit;
    p.heading += wrapA(away - p.heading) * (1 - Math.exp(-5 * dt));
    const sp = p.pspeed * (p.panicT < 1 ? 0.6 : 1);
    const nx = p.x + Math.cos(p.heading) * sp * dt, nz = p.z - Math.sin(p.heading) * sp * dt;
    if (!pedBlockedW(nx, nz, 0.3)) { p.x = nx; p.z = nz; } else p.jit += (p.id % 2 ? 1 : -1) * 2.5 * dt;
    if (p.panicT <= 0) {
      if (p.extra) return retireExtra(p);
      const ns = nearestSeg(p.x, p.z);
      if (!ns || ns.d > 25) { release(p); return; }
      p.ret = ns; const wk = Math.random() < 0.5 ? 'walk' : 'walk2'; p.walkKey = wk; play(p, wk, 0.4, walkTS(p, wk, 1.3));
    }
  }
  function retireExtra(p) {
    const i = extras.indexOf(p); if (i >= 0) extras.splice(i, 1);
    starsFor(p, false); group.remove(p.root); p.root.visible = false; p.active = false; p.extra = false; p.role = null; p.root.rotation.set(0, 0, 0); drivers.push(p);
  }
  function spreadPanic(x, z, r, dur, except = null) {
    let n = 0;
    for (const p of pool) if (p.active && p !== except && p.role !== 'down' && Math.hypot(p.x - x, p.z - z) < r) { startPanic(p, x, z, dur * rand(0.75, 1.25)); n++; }
    for (const c of traffic) if (Math.hypot(c.state.x - x, c.state.z - z) < r * 1.7) c.panicT = 10;
    if (n) onEvent('scream', { x, z, count: n });
  }

  // ---- wrecks: stalled / shoved / abandoned cars with simple 2D rigid-body motion
  const massOf = tpl => tpl.cls === 'scooter' ? 180 : tpl.cls === 'van' ? 2300 : tpl.cls === 'suv' ? 1900 : 1400;
  function toWreck(c, { vx = 0, vz = 0, w = 0, bail = 'angry' } = {}) {
    if (c.kind === 'traffic') { const d = c.driver; c.driver = null; removeTraffic(c, true); c.driver = d; setBrake(c, true); }
    else if (c.kind === 'parked') { c.slot.taken = true; c.slot.car = null; c.mesh = makeCarMesh(c.tpl, c.color); setLightsOn(c.mesh, false); c.mesh.position.set(c.state.x, 0, c.state.z); c.mesh.rotation.set(0, c.state.heading + PI / 2, 0); group.add(c.mesh); updateParked(); }
    if (c.kind !== 'wreck') { c.kind = 'wreck'; c.phys = { vx: 0, vz: 0, w: 0 }; c.bail = bail; c.idle = 0; wrecks.push(c); }
    c.phys.vx += vx; c.phys.vz += vz; c.phys.w += w; c.mesh.visible = true;
    return c;
  }
  function stepWreck(c, dt, ax, az) {
    const P = c.phys, st = c.state;
    const v = Math.hypot(P.vx, P.vz);
    if (c.shoveT > 0) c.shoveT -= dt;
    if (v > 0.01) {
      const dec = Math.min(v, (c.bail === 'panic' ? 3.2 : 5.5) * dt), k = (v - dec) / v; P.vx *= k; P.vz *= k;
      const nx = st.x + P.vx * dt, nz = st.z + P.vz * dt;
      if (blocked(nx, nz, Math.min(c.width, 1.6) * 0.55)) { P.vx *= -0.25; P.vz *= -0.25; P.w *= 0.5; if (v > 3) onEvent('thud', { x: st.x, z: st.z, strength: v }); }
      else { st.x = nx; st.z = nz; }
    }
    st.heading += P.w * dt; P.w *= Math.exp(-2.4 * dt); if (Math.abs(P.w) < 0.01) P.w = 0;
    st.vx = P.vx; st.vz = P.vz;
    c.mesh.position.set(st.x, 0, st.z); c.mesh.rotation.set(0, st.heading + PI / 2, 0);
    if (c.driver && Math.hypot(P.vx, P.vz) < (c.bail === 'panic' ? 4 : 0.4)) { c.idle += dt; if (c.idle > (c.bail === 'panic' ? 0 : 0.6)) { const d = c.driver; c.driver = null; startFlee(d, c); d.panicFlee = c.bail === 'panic'; if (!d.panicFlee) onEvent('honk', { x: st.x, z: st.z }); } }
    if (c.driver) { const dd = Math.hypot(st.x - camPos.x, st.z - camPos.z); c.driver.root.visible = dd < 32; }
    const d = Math.hypot(st.x - ax, st.z - az);
    c.mesh.visible = d < 95;
    if (d > 120 && !inView(st.x, st.z, 3)) { wrecks.splice(wrecks.indexOf(c), 1); if (c.driver) { const dr = c.driver; c.driver = null; c.mesh.remove(dr.root); dr.active = false; dr.root.visible = false; drivers.push(dr); } group.remove(c.mesh); }
  }

  // ---- ray test (shots): peds as vertical capsules, cars as oriented boxes; nearest wins
  function rayCapsule(o, d, x, z, r, y0, y1, maxT) {
    const ox = o.x - x, oz = o.z - z, a = d.x * d.x + d.z * d.z;
    if (a < 1e-8) return -1;
    const b = ox * d.x + oz * d.z, cc = ox * ox + oz * oz - r * r, disc = b * b - a * cc;
    if (disc < 0) return -1;
    const t = (-b - Math.sqrt(disc)) / a;
    if (t < 0 || t > maxT) return -1;
    const y = o.y + d.y * t; return y >= y0 && y <= y1 ? t : -1;
  }
  function rayCar(o, d, c, maxT) {
    const h = c.state.heading, fx = Math.cos(h), fz = -Math.sin(h), rx = Math.sin(h), rz = Math.cos(h);
    const px = o.x - c.state.x, pz = o.z - c.state.z;
    const O = [px * fx + pz * fz, o.y, px * rx + pz * rz], D = [d.x * fx + d.z * fz, d.y, d.x * rx + d.z * rz];
    const lo = [-c.length / 2, 0.05, -c.width / 2], hi = [c.length / 2, c.tpl.H * 0.95, c.width / 2];
    let t0 = 0, t1 = maxT;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(D[i]) < 1e-8) { if (O[i] < lo[i] || O[i] > hi[i]) return null; continue; }
      let a = (lo[i] - O[i]) / D[i], b = (hi[i] - O[i]) / D[i]; if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) return null;
    }
    return { t: t0, u: O[0] + D[0] * t0, y: O[1] + D[1] * t0, w: O[2] + D[2] * t0 };
  }
  function hitTest(origin, dir, maxDist = 120) {
    const d = dir.clone().normalize();
    let best = null;
    const consider = (kind, target, t) => { if (t >= 0 && (!best || t < best.distance)) best = { kind, target, distance: t }; };
    for (const p of [...pool, ...fleeing, ...extras]) {
      if (!p.active || !p.root.visible) continue;
      if (Math.abs(p.x - origin.x) > maxDist + 1 || Math.abs(p.z - origin.z) > maxDist + 1) continue;
      const down = p.role === 'down' && p.kd && !p.kd.light && p.kd.t > 0.3;
      if (down) continue; // already on the ground
      const y0 = p.role === 'sit' ? 0.3 : 0.05, y1 = p.role === 'sit' ? 1.35 : 1.8;
      consider('ped', p, rayCapsule(origin, d, p.x, p.z, 0.3, y0, y1, maxDist));
    }
    for (const c of [...traffic, ...parked, ...wrecks]) {
      if (Math.abs(c.state.x - origin.x) > maxDist + 4 || Math.abs(c.state.z - origin.z) > maxDist + 4) continue;
      const r = rayCar(origin, d, c, maxDist); if (!r) continue;
      // through the side window near the driver's seat → hits the driver
      const isDriver = c.driver && r.y > c.tpl.H * 0.45 && Math.abs(r.u + c.length * 0.07) < 0.7 && r.w < 0.1;
      consider(isDriver ? 'driver' : 'car', c, r.t);
    }
    if (!best) return null;
    best.point = origin.clone().addScaledVector(d, best.distance);
    best.origin = origin.clone(); best.dir = d;
    return best;
  }
  // targets for combat's melee/shot assist: standing pedestrians within 35 m of Christelle
  function aimTargets() {
    const pl = getPlayer?.(); const out = [];
    for (const p of [...pool, ...fleeing, ...extras]) {
      if (!p.active || p.role === 'down') continue;
      if (pl && Math.hypot(p.x - pl.x, p.z - pl.z) > 35) continue;
      out.push({ x: p.x, z: p.z, y: 1.2, ref: p });
    }
    return out;
  }
  function meleeTest(origin, forward, range = 1.6, halfAngle = 0.7) {
    const fl = Math.hypot(forward.x, forward.z) || 1, fx = forward.x / fl, fz = forward.z / fl, out = [];
    for (const p of [...pool, ...fleeing, ...extras]) {
      if (!p.active || p.role === 'down') continue;
      const rx = p.x - origin.x, rz = p.z - origin.z, dist = Math.hypot(rx, rz);
      if (dist > range + 0.3 || dist < 1e-3) continue;
      if (Math.acos(clamp((rx * fx + rz * fz) / dist, -1, 1)) > halfAngle) continue;
      out.push({ kind: 'ped', target: p, point: new THREE.Vector3(p.x, 1.25, p.z), distance: dist, origin: origin.clone() });
    }
    for (const c of [...traffic, ...wrecks]) {
      if (!c.driver || (c.v ?? Math.hypot(c.phys?.vx || 0, c.phys?.vz || 0)) > 2.5) continue;
      const h = c.state.heading, dx = c.state.x - Math.sin(h) * (c.width * 0.5 + 0.3), dz = c.state.z - Math.cos(h) * (c.width * 0.5 + 0.3);
      const rx = dx - origin.x, rz = dz - origin.z, dist = Math.hypot(rx, rz);
      if (dist > range + 0.6) continue;
      if (dist > 0.3 && Math.acos(clamp((rx * fx + rz * fz) / dist, -1, 1)) > halfAngle + 0.3) continue;
      out.push({ kind: 'driver', target: c, point: new THREE.Vector3(dx, 1.1, dz), distance: dist, origin: origin.clone() });
    }
    return out.sort((a, b) => a.distance - b.distance);
  }
  function onShot(hit) {
    if (!hit || !hit.target) return;
    const o = hit.origin || hit.point, melee = !!hit.melee;
    const dir = hit.dir || new THREE.Vector3(hit.point.x - o.x, 0, hit.point.z - o.z).normalize();
    heat += melee ? 0.5 : 1;
    if (hit.kind === 'ped') {
      const p = hit.target;
      knock(p, dir.x, dir.z, melee ? 3.5 : 5, { melee, srcX: o.x, srcZ: o.z });
      spreadPanic(p.x, p.z, melee ? 9 : 25, melee ? 5 : 10, p);
    } else if (hit.kind === 'driver' || hit.kind === 'car') {
      const c = hit.target;
      if (melee) { // knock on the window: the driver climbs out, furious
        toWreck(c, { bail: 'angry' }); c.idle = 1; spreadPanic(c.state.x, c.state.z, 6, 4);
        return;
      }
      emitSparks(hit.point.x, hit.point.y, hit.point.z, 8);
      if (c.kind === 'parked') { onEvent('alarm', { x: c.state.x, z: c.state.z }); spreadPanic(c.state.x, c.state.z, 18, 8); return; }
      const v = c.kind === 'traffic' ? c.v : 0, h = c.state.heading;
      if (c.kind === 'traffic') toWreck(c, { vx: Math.cos(h) * v, vz: -Math.sin(h) * v, bail: 'panic' });
      else if (c.kind === 'wreck' && c.driver) c.bail = 'panic';
      spreadPanic(c.state.x, c.state.z, 25, 10);
    }
  }

  // ---- player car vs life: shove cars (2D impulse), knock people aside. Call with the candidate next state.
  function collidePlayerCar(st, prev = null, size = {}) {
    const hl = size.halfLength ?? 2.3, hw = size.halfWidth ?? 1.0;
    const h = st.heading, fx = Math.cos(h), fz = -Math.sin(h), rx = Math.sin(h), rz = Math.cos(h);
    const vpx = st.vx || 0, vpz = st.vz || 0, vp = Math.hypot(vpx, vpz);
    let res = null;
    // people
    for (const p of [...pool, ...fleeing, ...extras]) {
      if (!p.active || (p.hitCool || 0) > performance.now()) continue;
      const dx = p.x - st.x, dz = p.z - st.z; if (Math.abs(dx) > 4 || Math.abs(dz) > 4) continue;
      const u = dx * fx + dz * fz, w = dx * rx + dz * rz;
      if (Math.abs(u) > hl + 0.3 || Math.abs(w) > hw + 0.3) continue;
      const side = w >= 0 ? 1 : -1;
      p.hitCool = performance.now() + 1500;
      if (vp > 3.2) {
        const kx = vpx / vp + rx * side * 0.6, kz = vpz / vp + rz * side * 0.6;
        knock(p, kx, kz, vp, { srcX: st.x, srcZ: st.z });
        spreadPanic(p.x, p.z, 18, 8, p); heat += 1;
      } else {
        p.x = st.x + fx * u + rx * (hw + 0.45) * side; p.z = st.z + fz * u + rz * (hw + 0.45) * side; // nudge out
        if (p.role !== 'down') knock(p, rx * side, rz * side, 2, { light: true, srcX: st.x, srcZ: st.z });
      }
      res = { hitPed: true, impact: vp, target: p };
    }
    // cars (2D SAT between oriented boxes)
    for (const c of [...traffic, ...parked, ...wrecks]) {
      const ox = c.state.x - st.x, oz = c.state.z - st.z; if (Math.abs(ox) > 7.5 || Math.abs(oz) > 7.5) continue;
      const ch = c.state.heading, cfx = Math.cos(ch), cfz = -Math.sin(ch), crx = Math.sin(ch), crz = Math.cos(ch);
      const cl = c.length / 2, cw = c.width / 2;
      let minO = Infinity, nx = 0, nz = 0;
      for (const [ax2, az2] of [[fx, fz], [rx, rz], [cfx, cfz], [crx, crz]]) {
        const ra = hl * Math.abs(fx * ax2 + fz * az2) + hw * Math.abs(rx * ax2 + rz * az2);
        const rb = cl * Math.abs(cfx * ax2 + cfz * az2) + cw * Math.abs(crx * ax2 + crz * az2);
        const dist = ox * ax2 + oz * az2, o2 = ra + rb + 0.12 - Math.abs(dist);
        if (o2 <= 0) { minO = -1; break; }
        if (o2 < minO) { minO = o2; const sg = dist >= 0 ? 1 : -1; nx = ax2 * sg; nz = az2 * sg; }
      }
      if (minO < 0) continue;
      const cvx = c.kind === 'traffic' ? c.state.vx : (c.phys ? c.phys.vx : 0), cvz = c.kind === 'traffic' ? c.state.vz : (c.phys ? c.phys.vz : 0);
      let vc = (vpx - cvx) * nx + (vpz - cvz) * nz;
      if (c.tpl.cls === 'scooter' && vp > 1) vc = Math.max(vc, 2.5);   // bikes always get knocked over, even at a crawl
      if (vc < 0.4) { res = res || { hitCar: true, impact: 0, target: c, dvx: 0, dvz: 0 }; continue; }
      const mP = 1500, mO = massOf(c.tpl), e = 0.2;
      const J = (1 + e) * vc / (1 / mP + 1 / mO);
      if (vc < 2.2 && c.kind === 'traffic' && c.tpl.cls !== 'scooter') { // gentle bump: the other driver brakes and leans on the horn
        c.v = 0; onEvent('honk', { x: c.state.x, z: c.state.z });
        res = { hitCar: true, impact: vc, target: c, dvx: -nx * vc * 0.6, dvz: -nz * vc * 0.6 };
        continue;
      }
      const I = mO * (c.length * c.length + c.width * c.width) / 12;
      const rcx = -ox, rcz = -oz; // from other centre toward the player centre (contact side)
      const wImp = (rcz * nx * J - rcx * nz * J) / I * 0.8;
      toWreck(c, { vx: nx * J / mO, vz: nz * J / mO, w: wImp, bail: 'angry' });
      c.shoveT = 0.35;
      c.state.x += nx * (minO + 0.05); c.state.z += nz * (minO + 0.05);
      if (c.kind === 'wreck' && c.tpl.cls !== 'scooter') onEvent('alarm', { x: c.state.x, z: c.state.z });
      onEvent('thud', { x: st.x + nx * hl, z: st.z + nz * hl, strength: vc });
      if (vc > 6) emitSparks(st.x + nx * hl, 0.6, st.z + nz * hl, 6);
      heat += vc > 6 ? 1 : 0.3;
      spreadPanic(c.state.x, c.state.z, vc > 6 ? 16 : 7, 6);
      res = { hitCar: true, impact: vc, target: c, dvx: -nx * J / mP, dvz: -nz * J / mP };
    }
    return res;
  }

  // on-foot blocking: is (x,z) inside any life car (radius r for the walker)?
  function pedBlocked(x, z, r = 0.4) {
    for (const c of lifeCars) {
      if (Math.abs(c.state.x - x) > 4 || Math.abs(c.state.z - z) > 4) continue;
      const h = c.state.heading, fx = Math.cos(h), fz = -Math.sin(h), rx = x - c.state.x, rz = z - c.state.z;
      if (Math.abs(rx * fx + rz * fz) < c.length * 0.5 + r && Math.abs(rx * Math.sin(h) + rz * Math.cos(h)) < c.width * 0.5 + r) return true;
    }
    return false;
  }

  return {
    ready, update, setDensity, tryCarjack, hitsTraffic, pedBlocked, hitTest, meleeTest, aimTargets, onShot, collidePlayerCar,
    get heat() { return heat; },
    cars: lifeCars, peds: pool, traffic, parked, stats,
    get credits() { return ['Character models and animations from the Microsoft Rocketbox Avatar Library, MIT License, (c) 2020 Microsoft', ...T.credits]; },
    _debug: { segs, nodes, seats, slots, T, fleeing, extras, wrecks, knock, spreadPanic },
  };
}
