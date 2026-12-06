// Rooftop finale set v2 — "04 Sky Lounge".
// A lifelike luxury rooftop bar (real CC0 / CC-BY models + PBR textures + procedural
// set dressing) that is a drop-in replacement for fx.js buildRooftop():
//   const rooftop = await buildRooftop2(scene, world.hotel);
// Same return shape: { H, group, origin, hd, toWorld, reset(), update(dt, t, phase) }.
// Local frame: group sits at (hotel.x, 0, hotel.z); -z = north (the bay), +z = south (neon sign).
// Kept clear: Christelle's walk path x∈[-1.3, 1.3], z∈[-hd+2.6, +2] (local).
// Real-time lights: exactly 4 PointLights (2 festoon fills, cake candles, neon sign spill).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const BASE = './assets/rooftop/';
const DRACO_PATH = 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/';

// ---------------------------------------------------------------- helpers
let _rng = 1234567;
const rnd = () => ((_rng = (_rng * 16807) % 2147483647) / 2147483647);
const rr = (a, b) => a + (b - a) * rnd();

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.75)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function flameTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 84, 2, 32, 74, 46);
  gr.addColorStop(0, 'rgba(255,250,225,1)'); gr.addColorStop(0.25, 'rgba(255,205,110,0.95)');
  gr.addColorStop(0.6, 'rgba(255,120,30,0.35)'); gr.addColorStop(1, 'rgba(255,80,0,0)');
  g.fillStyle = gr; g.beginPath(); g.moveTo(32, 6); g.bezierCurveTo(56, 60, 52, 120, 32, 122); g.bezierCurveTo(12, 120, 8, 60, 32, 6); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function makeTex(loader, file, { srgb = false, repeat = [1, 1] } = {}) {
  const t = loader.load(BASE + 'tex/' + file);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// lathe from [r, y] pairs
const lathe = (pts, seg = 32) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);

// ---------------------------------------------------------------- neon sign
// Free-standing neon script (no billboard panel): glass tubes that are visible but unlit at p=0,
// switch on letter by letter with an ignition flicker as p goes 0→1, and auto-fit their line width
// so the text can never be clipped whatever font ends up being used.
export const SIGN_LINES = [
  { text: 'Happy Birthday,', font: 'italic 500 {px}px "Playfair Display", Georgia, serif', px: 150, y: 175, max: 0.78, core: '#ffe3f4', glow: '#ff2fa8' },
  { text: 'Christelle', font: 'italic 600 {px}px "Playfair Display", Georgia, serif', px: 236, y: 395, max: 0.9, core: '#fff1d6', glow: '#ff9a1f' },
  { text: '✦  DEC 7  ·  ALL FOR YOU  ✦', font: '700 {px}px "DM Sans", Arial, sans-serif', px: 50, y: 570, max: 0.62, core: '#e6faff', glow: '#45cfff', spacing: 14 },
];
export function makeNeonSign(lines = SIGN_LINES, worldW = 19, worldH = 5.94) {
  const W = 2048, Hh = 640;
  const c = document.createElement('canvas'); c.width = W; c.height = Hh;
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(worldW, worldH), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthWrite: false, side: THREE.FrontSide, fog: false }));
  let layout = null, lastP = 0;
  function doLayout() {
    layout = lines.map(L => {
      let px = L.px; g.letterSpacing = (L.spacing || 0) + 'px';
      g.font = L.font.replace('{px}', px);
      let w = g.measureText(L.text).width;
      if (w > W * L.max) { px = Math.floor(px * W * L.max / w); g.font = L.font.replace('{px}', px); w = g.measureText(L.text).width; }
      const chars = []; const x0 = (W - w) / 2;
      for (let i = 0; i < L.text.length; i++) chars.push({ ch: L.text[i], x: x0 + g.measureText(L.text.slice(0, i)).width });
      g.letterSpacing = '0px';
      return { ...L, px, w, x0, chars, font: L.font.replace('{px}', px) };
    });
  }
  function draw(p) {
    lastP = p; if (!layout) doLayout();
    g.clearRect(0, 0, W, Hh);
    g.textAlign = 'left'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineCap = 'round';
    const total = layout.reduce((n, L) => n + L.chars.length, 0); let k = 0;
    for (const L of layout) {
      g.font = L.font; g.letterSpacing = (L.spacing || 0) + 'px';
      // unlit glass tubes (always visible)
      g.shadowBlur = 0; g.lineWidth = 5; g.strokeStyle = 'rgba(255,225,240,0.32)'; g.fillStyle = 'rgba(255,235,245,0.10)';
      g.strokeText(L.text, L.x0, L.y); g.fillText(L.text, L.x0, L.y);
      // lit letters: tube ignition spreads across the whole sign
      for (const C of L.chars) {
        const on = Math.min(1, Math.max(0, p * (total + 6) - k)); k++;
        if (on <= 0 || C.ch === ' ') continue;
        const a = on < 1 ? (Math.sin(on * 40) > 0 ? 1 : 0.35) * on : 1;
        g.globalAlpha = a;
        g.shadowColor = L.glow; g.shadowBlur = 70; g.fillStyle = L.glow; g.fillText(C.ch, C.x, L.y);
        g.shadowBlur = 26; g.fillText(C.ch, C.x, L.y);
        g.shadowBlur = 6; g.fillStyle = L.core; g.fillText(C.ch, C.x, L.y);
        g.shadowBlur = 0; g.lineWidth = 3; g.strokeStyle = L.glow; g.strokeText(C.ch, C.x, L.y);
        g.globalAlpha = 1;
      }
      g.letterSpacing = '0px';
    }
    tex.needsUpdate = true;
  }
  // re-layout once the web fonts are really available (canvas does not trigger font loads by itself)
  if (document.fonts && document.fonts.load) {
    Promise.all(lines.map(L => document.fonts.load(L.font.replace('{px}', 64), L.text).catch(() => {})))
      .then(() => { layout = null; draw(lastP); });
  }
  draw(0);
  // world-space line centres (for raceway rails)
  const rowsY = lines.map(L => (0.5 - L.y / Hh) * worldH);
  const rowsW = () => (layout || []).map(L => L.w / W * worldW);
  return { mesh, draw, rowsY, rowsW };
}

// ---------------------------------------------------------------- main builder
export async function buildRooftop2(scene, hotel, opts = {}) {
  _rng = 1234567;
  const H = hotel.h + 0.9;
  const g = new THREE.Group(); g.name = 'rooftop2'; g.position.set(hotel.x, 0, hotel.z); scene.add(g);
  const hw = hotel.w / 2 - 1.5, hd = hotel.d / 2 - 1.5;
  const GLOW = glowTexture(), FLAME = flameTexture();
  const texL = new THREE.TextureLoader();
  const base = opts.base || BASE;

  // ---------- loaders (all models load in parallel; any failure just skips that prop)
  const draco = new DRACOLoader().setDecoderPath(DRACO_PATH);
  const gltf = new GLTFLoader().setDRACOLoader(draco);
  const files = ['modern_arm_chair_01', 'coffee_table_round_01', 'side_table_01', 'potted_plant_01', 'potted_plant_02',
    'strawberry_chocolate_cake', 'wine_bottles_01', 'Lantern_01', 'ac_condenser_twin', 'ac_condenser_unit'];
  const loaded = await Promise.allSettled([
    ...files.map(f => gltf.loadAsync(base + f + '.glb')),
    gltf.loadAsync('./assets/models/palm_coconut.glb'),
  ]);
  const M = {};
  files.concat(['palm']).forEach((f, i) => {
    if (loaded[i].status === 'fulfilled') {
      const sc = loaded[i].value.scene;
      sc.traverse(o => {
        if (!o.isMesh) return;
        o.castShadow = true; o.receiveShadow = true;
        const m = o.material;
        if (m && m.alphaTest === 0 && m.transparent && /leaves|frond|Mat_?2|Tree_2/i.test(m.name || '')) { m.transparent = false; m.alphaTest = 0.4; }
      });
      M[f] = sc;
    } else console.warn('[rooftop2] failed to load', f, loaded[i].reason);
  });
  const place = (key, x, z, { s = 1, ry = 0, y = 0, parent = g } = {}) => {
    if (!M[key]) return null;
    const o = M[key].clone(); o.position.set(x, H + y, z); o.rotation.y = ry; o.scale.setScalar(s); parent.add(o); return o;
  };
  const face = (x, z, tx, tz) => Math.atan2(tx - x, tz - z);   // yaw so a +z-facing model looks at (tx,tz)

  // ---------- materials
  const deckRep = 1 / 2.4;
  const deckMap = makeTex(texL, 'wood_floor_deck_Diffuse.webp', { srgb: true, repeat: [deckRep, deckRep] });
  const deckNor = makeTex(texL, 'wood_floor_deck_nor_gl.webp', { repeat: [deckRep, deckRep] });
  const deckRgh = makeTex(texL, 'wood_floor_deck_Rough.webp', { repeat: [deckRep, deckRep] });
  [deckMap, deckNor, deckRgh].forEach(t => { t.rotation = Math.PI / 2; });
  const deckM = new THREE.MeshStandardMaterial({ map: deckMap, normalMap: deckNor, roughnessMap: deckRgh, color: 0xbfae9f, roughness: 1, normalScale: new THREE.Vector2(0.8, 0.8), envMapIntensity: 0.6 });
  const linenMap = makeTex(texL, 'rough_linen_Diffuse.webp', { srgb: true, repeat: [2, 2] });
  const linenNor = makeTex(texL, 'rough_linen_nor_gl.webp', { repeat: [2, 2] });
  const fabric = (color) => new THREE.MeshStandardMaterial({ map: linenMap, normalMap: linenNor, color, roughness: 0.95, normalScale: new THREE.Vector2(0.6, 0.6) });
  const cushionM = fabric(0xf2e9dc), cushion2M = fabric(0xe6d6c2);
  const pillowMs = [fabric(0xc8694a), fabric(0xe9b4ad), fabric(0xc9a24e), fabric(0x7d8a6a)];
  const teakMap = makeTex(texL, 'wood_floor_deck_Diffuse.webp', { srgb: true, repeat: [0.6, 0.6] });
  const teakM = new THREE.MeshStandardMaterial({ map: teakMap, color: 0xa87650, roughness: 0.55 });
  const terrMap = makeTex(texL, 'terrazzo_tiles_Diffuse.webp', { srgb: true, repeat: [0.35, 0.35] });
  const stoneM = new THREE.MeshStandardMaterial({ map: terrMap, color: 0xf3e7da, roughness: 0.6 });
  const marbleMap = makeTex(texL, 'marble_01_Diffuse.webp', { srgb: true, repeat: [1, 1] });
  const marbleM = new THREE.MeshPhysicalMaterial({ map: marbleMap, roughnessMap: makeTex(texL, 'marble_01_Rough.webp'), roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.1 });
  const bronzeM = new THREE.MeshStandardMaterial({ color: 0xb08a5b, metalness: 1, roughness: 0.3 });
  const goldM = new THREE.MeshStandardMaterial({ color: 0xe8c27a, metalness: 1, roughness: 0.2 });
  const steelM = new THREE.MeshStandardMaterial({ color: 0x1c1b1f, metalness: 0.7, roughness: 0.45 });
  const chromeM = new THREE.MeshStandardMaterial({ color: 0xe8e8ec, metalness: 1, roughness: 0.08 });
  const plasterM = new THREE.MeshStandardMaterial({ color: 0xefe6dc, roughness: 0.92 });
  const planterM = new THREE.MeshStandardMaterial({ color: 0x3a3532, roughness: 0.75, metalness: 0.05 });
  const soilM = new THREE.MeshStandardMaterial({ color: 0x2a1d14, roughness: 1 });
  const leatherM = new THREE.MeshStandardMaterial({ color: 0x6b3f28, roughness: 0.5 });
  const glassM = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.22, envMapIntensity: 1.4, specularIntensity: 1, depthWrite: false, side: THREE.DoubleSide });
  const balGlassM = new THREE.MeshPhysicalMaterial({ color: 0xdfeee9, roughness: 0.02, metalness: 0.1, transparent: true, opacity: 0.16, envMapIntensity: 1.6, depthWrite: false, side: THREE.DoubleSide });

  const add = (geo, mat, x, y, z, { ry = 0, rx = 0, rz = 0, parent = g, shadow = true } = {}) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = shadow; m.receiveShadow = true; parent.add(m); return m;
  };
  const rbox = (w, h, d, r = 0.04, seg = 3) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));

  const fluteGeo = lathe([[0, 0], [0.035, 0], [0.036, 0.004], [0.004, 0.01], [0.004, 0.11], [0.018, 0.125], [0.027, 0.17], [0.03, 0.235], [0.029, 0.235], [0.026, 0.17], [0.017, 0.128], [0, 0.118]], 20);
  const fizzGeo = lathe([[0, 0.12], [0.016, 0.128], [0.025, 0.17], [0.027, 0.2], [0, 0.2]], 16);
  const fizzM = new THREE.MeshPhysicalMaterial({ color: 0xf4d27c, roughness: 0.05, transparent: true, opacity: 0.8, emissive: 0x6b4c10, emissiveIntensity: 0.3 });
  const flames = [];   // { s: sprite, base }
  // ================================================================ structure
  // pool cut-out in the deck (east side)
  const pool = { x0: 5.6, x1: 12.0, z0: -3.4, z1: 8.6 };
  // podium slab covering the whole hotel roof (hides the old flat roof)
  {
    const rw = (hotel.w / 2 - hw), rd = (hotel.d / 2 - hd), ph = H - hotel.h;
    add(new THREE.BoxGeometry(hotel.w, ph, rd), stoneM, 0, hotel.h + ph / 2 - 0.005, -hd - rd / 2, { shadow: false });
    add(new THREE.BoxGeometry(hotel.w, ph, rd), stoneM, 0, hotel.h + ph / 2 - 0.005, hd + rd / 2, { shadow: false });
    add(new THREE.BoxGeometry(rw, ph, hd * 2), stoneM, -hw - rw / 2, hotel.h + ph / 2 - 0.005, 0, { shadow: false });
    add(new THREE.BoxGeometry(rw, ph, hd * 2), stoneM, hw + rw / 2, hotel.h + ph / 2 - 0.005, 0, { shadow: false });
  }
  {
    const sh = new THREE.Shape();
    sh.moveTo(-hw, -hd); sh.lineTo(hw, -hd); sh.lineTo(hw, hd); sh.lineTo(-hw, hd); sh.closePath();
    const hole = new THREE.Path();
    // shape y ↦ -z after the -90° x rotation
    hole.moveTo(pool.x0 - 0.35, -(pool.z1 + 0.35)); hole.lineTo(pool.x1 + 0.35, -(pool.z1 + 0.35));
    hole.lineTo(pool.x1 + 0.35, -(pool.z0 - 0.35)); hole.lineTo(pool.x0 - 0.35, -(pool.z0 - 0.35)); hole.closePath();
    sh.holes.push(hole);
    const deck = add(new THREE.ShapeGeometry(sh), deckM, 0, H, 0, { rx: -Math.PI / 2, shadow: false });
    deck.receiveShadow = true;
  }
  // stone ledge ring outside the balustrade (1.5 m) + coping lip
  add(new THREE.BoxGeometry(hotel.w + 0.3, 0.14, 0.35), stoneM, 0, H + 0.02, -hotel.d / 2, { shadow: false });
  add(new THREE.BoxGeometry(hotel.w + 0.3, 0.14, 0.35), stoneM, 0, H + 0.02, hotel.d / 2, { shadow: false });
  add(new THREE.BoxGeometry(0.35, 0.14, hotel.d + 0.3), stoneM, -hotel.w / 2, H + 0.02, 0, { shadow: false });
  add(new THREE.BoxGeometry(0.35, 0.14, hotel.d + 0.3), stoneM, hotel.w / 2, H + 0.02, 0, { shadow: false });
  // low planting strip (rosemary / lavender hedge) on the ledge, outside the glass
  {
    const hedgeGeo = new THREE.IcosahedronGeometry(0.32, 1);
    const pos = [];
    for (const [x0, z0, x1, z1] of [[-hotel.w / 2 + 0.7, -hotel.d / 2 + 0.7, hotel.w / 2 - 0.7, -hotel.d / 2 + 0.7],
      [-hotel.w / 2 + 0.7, -hotel.d / 2 + 0.7, -hotel.w / 2 + 0.7, hotel.d / 2 - 0.7], [hotel.w / 2 - 0.7, -hotel.d / 2 + 0.7, hotel.w / 2 - 0.7, hotel.d / 2 - 0.7]]) {
      const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / 0.42);
      for (let i = 0; i <= n; i++) pos.push([x0 + (x1 - x0) * i / n + rr(-0.1, 0.1), z0 + (z1 - z0) * i / n + rr(-0.1, 0.1)]);
    }
    const hedge = new THREE.InstancedMesh(hedgeGeo, new THREE.MeshStandardMaterial({ color: 0x4d6b3c, roughness: 0.95, flatShading: true }), pos.length);
    const o = new THREE.Object3D(), c = new THREE.Color();
    pos.forEach(([x, z], i) => { o.position.set(x, H + 0.15, z); o.scale.set(rr(0.8, 1.2), rr(0.55, 0.85), rr(0.8, 1.2)); o.rotation.y = rr(0, 6); o.updateMatrix(); hedge.setMatrixAt(i, o.matrix); hedge.setColorAt(i, c.setHSL(rr(0.24, 0.3), rr(0.3, 0.45), rr(0.22, 0.32))); });
    g.add(hedge);
    // lavender spikes
    const lav = new THREE.InstancedMesh(new THREE.ConeGeometry(0.012, 0.16, 4), new THREE.MeshStandardMaterial({ color: 0x7d68a8, roughness: 0.9 }), pos.length * 5);
    let k = 0; pos.forEach(([x, z]) => { for (let j = 0; j < 5; j++) { o.position.set(x + rr(-0.25, 0.25), H + 0.3 + rr(0, 0.1), z + rr(-0.25, 0.25)); o.scale.setScalar(rr(0.7, 1.2)); o.rotation.set(rr(-0.2, 0.2), 0, rr(-0.2, 0.2)); o.updateMatrix(); lav.setMatrixAt(k++, o.matrix); } });
    g.add(lav);
  }

  // ---------- frameless glass balustrade: bronze base shoe, toughened glass panes, bronze cap rail
  {
    const panel = 1.48, ph = 1.1;
    const paneGeo = new THREE.BoxGeometry(panel - 0.02, ph, 0.02);
    const sides = [[-hw, -hd, hw, -hd], [hw, -hd, hw, hd], [hw, hd, -hw, hd], [-hw, hd, -hw, -hd]];
    const panes = [];
    for (const [x0, z0, x1, z1] of sides) {
      const len = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(len / panel), ry = Math.atan2(z1 - z0, x1 - x0);
      const midX = (x0 + x1) / 2, midZ = (z0 + z1) / 2;
      add(new THREE.BoxGeometry(len + 0.1, 0.12, 0.12), bronzeM, midX, H + 0.06, midZ, { ry: -ry });
      add(new THREE.BoxGeometry(len + 0.1, 0.05, 0.09), bronzeM, midX, H + ph + 0.12, midZ, { ry: -ry });
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n; panes.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, -ry, len / n]);
      }
    }
    const inst = new THREE.InstancedMesh(paneGeo, balGlassM, panes.length); const o = new THREE.Object3D();
    panes.forEach(([x, z, ry, w], i) => { o.position.set(x, H + 0.12 + ph / 2, z); o.rotation.set(0, ry, 0); o.scale.set(w / panel, 1, 1); o.updateMatrix(); inst.setMatrixAt(i, o.matrix); });
    inst.renderOrder = 2; g.add(inst);
  }

  // ================================================================ pool (infinity edge to the east)
  const emissives = [];   // { mat, color, k } switched on with phase.lights
  {
    const pw = pool.x1 - pool.x0, pd = pool.z1 - pool.z0, cx = (pool.x0 + pool.x1) / 2, cz = (pool.z0 + pool.z1) / 2;
    const tileM = new THREE.MeshStandardMaterial({ map: terrMap, color: 0x9fd3d6, roughness: 0.4, side: THREE.BackSide, emissive: 0x0b6f86, emissiveIntensity: 0 });
    emissives.push({ mat: tileM, k: 0.9 });
    add(new THREE.BoxGeometry(pw, 0.84, pd), tileM, cx, H - 0.42, cz, { shadow: false });
    const water = new THREE.MeshPhysicalMaterial({ color: 0x2aa3b6, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.72, envMapIntensity: 1.6, clearcoat: 1, clearcoatRoughness: 0.03, emissive: 0x0a6d84, emissiveIntensity: 0.05 });
    emissives.push({ mat: water, k: 0.35, base: 0.05 });
    const wGeo = new THREE.PlaneGeometry(pw, pd, 48, 96);
    const wMesh = add(wGeo, water, cx, H - 0.12, cz, { rx: -Math.PI / 2, shadow: false }); wMesh.receiveShadow = false;
    g.userData.water = wMesh;
    // coping in stone, with the east side flush (infinity overflow)
    for (const [w, d, x, z] of [[pw + 0.7, 0.35, cx, pool.z0 - 0.175], [pw + 0.7, 0.35, cx, pool.z1 + 0.175], [0.35, pd, pool.x0 - 0.175, cz]])
      add(rbox(w, 0.08, d, 0.02, 2), stoneM, x, H + 0.03, z, { shadow: false });
    add(new THREE.BoxGeometry(0.35, 0.02, pd), new THREE.MeshPhysicalMaterial({ color: 0x1f6f7a, roughness: 0.05, transparent: true, opacity: 0.8 }), pool.x1 + 0.175, H - 0.11, cz, { shadow: false });
    // underwater light pucks
    const puck = new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false });
    emissives.push({ mat: puck, color: new THREE.Color(1.2, 3.2, 3.6), basic: true });
    for (let i = 0; i < 4; i++) add(new THREE.CircleGeometry(0.09, 16), puck, pool.x0 + 0.01, H - 0.4, pool.z0 + 1.5 + i * 3, { ry: Math.PI / 2, shadow: false });
    // chrome ladder
    for (const dz of [-0.25, 0.25]) {
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -0.8, 0.12), new THREE.Vector3(0, 0.1, 0.12), new THREE.Vector3(0, 0.55, 0.05), new THREE.Vector3(0, 0.45, -0.3), new THREE.Vector3(0, 0.0, -0.32)]);
      add(new THREE.TubeGeometry(curve, 24, 0.022, 8), chromeM, pool.x0 + 0.05, H, pool.z0 + 2 + dz, { ry: Math.PI / 2 });
    }
  }
  // two teak sun loungers beside the pool (between path and pool)
  function lounger(x, z, ry) {
    const lg = new THREE.Group(); lg.position.set(x, H, z); lg.rotation.y = ry; g.add(lg);
    add(rbox(0.72, 0.08, 2.0, 0.02), teakM, 0, 0.3, 0.05, { parent: lg });
    for (const sx of [-0.3, 0.3]) for (const sz of [-0.8, 0.85]) add(new THREE.BoxGeometry(0.06, 0.28, 0.06), teakM, sx, 0.14, sz, { parent: lg });
    add(rbox(0.68, 0.09, 1.35, 0.04), cushionM, 0, 0.385, 0.35, { parent: lg });
    add(rbox(0.68, 0.09, 0.7, 0.04), cushionM, 0, 0.55, -0.55, { rx: -0.55, parent: lg });
    add(rbox(0.5, 0.12, 0.28, 0.06), pillowMs[1], 0, 0.78, -0.72, { rx: -0.55, parent: lg });
    // folded towel
    add(rbox(0.5, 0.05, 0.32, 0.02), fabric(0xffffff), 0, 0.455, 0.85, { parent: lg });
  }
  lounger(3.4, 0.6, Math.PI); lounger(3.4, 3.6, Math.PI);
  place('side_table_01', 3.4, 2.1, { s: 0.9 });

  // ================================================================ modern outdoor sofas
  function sofa(x, z, ry, len = 2.6, depth = 0.98) {
    const sg = new THREE.Group(); sg.position.set(x, H, z); sg.rotation.y = ry; g.add(sg);
    const n = Math.max(2, Math.round((len - 0.3) / 0.78)), inner = len - 0.3;
    add(rbox(len, 0.26, depth, 0.03), teakM, 0, 0.2, 0, { parent: sg });                // plinth frame
    add(rbox(len - 0.1, 0.04, depth - 0.1, 0.01), steelM, 0, 0.05, 0, { parent: sg, shadow: false });   // recessed kick
    for (const sx of [-1, 1]) add(rbox(0.15, 0.62, depth, 0.04), teakM, sx * (len / 2 - 0.075), 0.37, 0, { parent: sg });   // arms
    add(rbox(len, 0.5, 0.14, 0.04), teakM, 0, 0.55, -depth / 2 + 0.07, { parent: sg });   // back panel
    for (let i = 0; i < n; i++) {
      const cx = -inner / 2 + (i + 0.5) * inner / n, w = inner / n - 0.025;
      add(rbox(w, 0.2, depth - 0.18, 0.07, 4), i % 2 ? cushionM : cushion2M, cx, 0.43, 0.04, { parent: sg });
      add(rbox(w, 0.52, 0.22, 0.09, 4), cushionM, cx, 0.74, -depth / 2 + 0.25, { rx: -0.14, parent: sg });
    }
    // throw pillows
    const pp = [[-inner / 2 + 0.3, 0], [-inner / 2 + 0.62, 1], [inner / 2 - 0.3, 2], [inner / 2 - 0.62, 0]];
    pp.forEach(([px, mi], i) => { const p = add(rbox(0.46, 0.44, 0.15, 0.07, 4), pillowMs[(mi + i) % 4], px, 0.72, -depth / 2 + 0.43, { rx: -0.32, rz: (i % 2 ? 0.08 : -0.06), parent: sg }); p.scale.set(1, 1, 1.1); });
    return sg;
  }
  function chairAt(x, z, tx, tz) { return place('modern_arm_chair_01', x, z, { ry: face(x, z, tx, tz) }); }

  // ---------- north lounge — two conversation pits facing the bay
  for (const s of [-1, 1]) {
    const cx = s * 7.4, cz = -10.4;
    sofa(cx, cz + 1.9, Math.PI, 2.8);
    place('coffee_table_round_01', cx, cz, { s: 0.9 });
    chairAt(cx - 2.0, cz - 0.7, cx, cz); chairAt(cx + 2.0, cz - 0.7, cx, cz);
    place('side_table_01', cx + s * 1.75, cz + 1.9, { s: 0.85, ry: 0.2 });
    // outdoor rug
    add(rbox(4.8, 0.012, 3.6, 0.005, 1), new THREE.MeshStandardMaterial({ map: linenMap, color: 0xcbb8a0, roughness: 1 }), cx, H + 0.006, cz + 0.3, { shadow: false });
  }

  // ---------- south lounge under the sign: long banquette + fire table
  sofa(-2.3, 13.2, Math.PI, 3.6); sofa(2.3, 13.2, Math.PI, 3.6);
  // fire table (linear burner with glass beads)
  const fireTable = new THREE.Group(); fireTable.position.set(0, H, 10.9); g.add(fireTable);
  add(rbox(2.6, 0.42, 0.95, 0.03), stoneM, 0, 0.21, 0, { parent: fireTable });
  const beadM = new THREE.MeshStandardMaterial({ color: 0x2a2026, roughness: 0.2, metalness: 0.3, emissive: 0xff6a1a, emissiveIntensity: 0 });
  emissives.push({ mat: beadM, k: 0.9 });
  add(new THREE.BoxGeometry(1.8, 0.02, 0.22), beadM, 0, 0.43, 0, { parent: fireTable, shadow: false });
  chairAt(-2.6, 10.2, 0, 10.9); chairAt(2.6, 10.2, 0, 10.9);

  // ================================================================ bar + pergola (west)
  const bar = { x: -9.4, z0: 1.2, z1: 8.8 };
  {
    const len = bar.z1 - bar.z0, cz = (bar.z0 + bar.z1) / 2;
    // counter body clad in fluted bronze
    add(rbox(0.62, 1.04, len, 0.02), new THREE.MeshStandardMaterial({ color: 0x2b2222, roughness: 0.6 }), bar.x, H + 0.52, cz);
    const flute = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.035, 0.96, 10, 1, false, 0, Math.PI), bronzeM, Math.floor(len / 0.075));
    const o = new THREE.Object3D();
    for (let i = 0; i < flute.count; i++) { o.position.set(bar.x + 0.31, H + 0.52, bar.z0 + 0.04 + i * 0.075); o.rotation.set(0, 0, 0); o.updateMatrix(); flute.setMatrixAt(i, o.matrix); }
    flute.castShadow = true; g.add(flute);
    add(rbox(0.82, 0.06, len + 0.2, 0.015), marbleM, bar.x + 0.08, H + 1.07, cz);
    // LED strip under the top
    const led = new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false });
    emissives.push({ mat: led, color: new THREE.Color(3.2, 1.9, 0.9), basic: true });
    add(new THREE.BoxGeometry(0.02, 0.02, len), led, bar.x + 0.47, H + 1.02, cz, { shadow: false });
    // back bar: walnut cabinet + backlit onyx panel + shelves of bottles
    const bx = -12.55;
    add(rbox(0.55, 0.95, len, 0.02), new THREE.MeshStandardMaterial({ color: 0x3b2a20, roughness: 0.55 }), bx, H + 0.475, cz);
    add(rbox(0.6, 0.04, len + 0.05, 0.01), marbleM, bx + 0.02, H + 0.97, cz);
    const onyx = new THREE.MeshStandardMaterial({ map: marbleMap, color: 0xffd9a8, roughness: 0.3, emissive: 0xffb060, emissiveMap: marbleMap, emissiveIntensity: 0 });
    emissives.push({ mat: onyx, k: 2.2 });
    add(new THREE.BoxGeometry(0.05, 1.7, len - 0.4), onyx, bx - 0.25, H + 1.85, cz, { shadow: false });
    for (let sh = 0; sh < 3; sh++) {
      const y = H + 1.22 + sh * 0.55;
      add(new THREE.BoxGeometry(0.32, 0.03, len - 0.4), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transparent: true, opacity: 0.35 }), bx - 0.05, y, cz, { shadow: false });
      if (M.wine_bottles_01) for (let k = 0; k < Math.floor((len - 0.8) / 0.75); k++) {
        place('wine_bottles_01', bx - 0.05, bar.z0 + 0.55 + k * 0.75, { y: y - H + 0.015, ry: -Math.PI / 2 + (rnd() < 0.5 ? 0 : Math.PI), s: 1 });
      }
    }
    // bar-top dressing: champagne bucket, flutes, lantern, glasses
    champagneSet(bar.x + 0.05, H + 1.1, cz - 1.4, 3);
    place('Lantern_01', bar.x + 0.05, cz + 1.8, { y: 1.1, s: 1.3 });
    // bar stools (leather seat, chrome stem, low back)
    for (let i = 0; i < 6; i++) barStool(bar.x + 0.95, bar.z0 + 0.7 + i * (len - 1.4) / 5, -Math.PI / 2);
    // pergola: black steel frame + teak louvres, bougainvillea over the top
    const px0 = -13.1, px1 = -7.4, pz0 = bar.z0 - 1.2, pz1 = bar.z1 + 1.2, ph = 3.3;
    for (const x of [px0, px1]) for (const z of [pz0, pz1]) add(new THREE.BoxGeometry(0.14, ph, 0.14), steelM, x, H + ph / 2, z);
    for (const x of [px0, px1]) add(new THREE.BoxGeometry(0.16, 0.26, pz1 - pz0 + 0.3), steelM, x, H + ph - 0.13, (pz0 + pz1) / 2);
    const nL = Math.floor((pz1 - pz0) / 0.32);
    const louv = new THREE.InstancedMesh(new THREE.BoxGeometry(px1 - px0 + 0.4, 0.18, 0.05), teakM, nL);
    for (let i = 0; i < nL; i++) { o.position.set((px0 + px1) / 2, H + ph + 0.02, pz0 + 0.16 + i * 0.32); o.rotation.set(0.25, 0, 0); o.updateMatrix(); louv.setMatrixAt(i, o.matrix); }
    louv.castShadow = true; g.add(louv);
    bougainvillea([[px0, pz0, px1, pz0], [px1, pz0, px1, pz1], [px0, pz1, px1, pz1], [px0, pz0, px0, pz1]], H + ph + 0.15, [[px1, pz0], [px1, pz1], [px0, pz1]]);
    // pendant globes under the pergola (emissive)
    const pend = new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false });
    emissives.push({ mat: pend, color: new THREE.Color(3.0, 2.0, 1.1), basic: true });
    for (let i = 0; i < 4; i++) {
      const z = bar.z0 + 0.5 + i * (len - 1) / 3;
      add(new THREE.CylinderGeometry(0.006, 0.006, 1.2, 4), steelM, bar.x - 0.1, H + ph - 0.6, z, { shadow: false });
      add(new THREE.SphereGeometry(0.16, 20, 14), pend, bar.x - 0.1, H + ph - 1.32, z, { shadow: false });
      add(new THREE.SphereGeometry(0.2, 20, 14), glassM, bar.x - 0.1, H + ph - 1.32, z, { shadow: false });
    }
  }

  function barStool(x, z, ry) {
    const sg = new THREE.Group(); sg.position.set(x, H, z); sg.rotation.y = ry; g.add(sg);
    add(new THREE.CylinderGeometry(0.22, 0.24, 0.025, 28), chromeM, 0, 0.0125, 0, { parent: sg });
    add(new THREE.CylinderGeometry(0.028, 0.028, 0.66, 12), chromeM, 0, 0.35, 0, { parent: sg });
    add(new THREE.TorusGeometry(0.17, 0.012, 8, 28), chromeM, 0, 0.3, 0, { rx: Math.PI / 2, parent: sg });
    add(rbox(0.42, 0.08, 0.4, 0.035, 3), leatherM, 0, 0.72, 0, { parent: sg });
    add(rbox(0.4, 0.2, 0.06, 0.025, 3), leatherM, 0, 0.86, -0.18, { rx: -0.15, parent: sg });
  }

  // ---------- bougainvillea: bracts in magenta/fuchsia + leaves, clumped along pergola edges and draped down posts
  function bougainvillea(edges, y, posts) {
    const bractGeo = new THREE.CircleGeometry(0.022, 5); bractGeo.scale(1, 0.8, 1); bractGeo.translate(0, 0.018, 0);
    const leafGeo = new THREE.CircleGeometry(0.03, 6); leafGeo.scale(0.55, 1, 1); leafGeo.translate(0, 0.028, 0);
    const pts = [];
    for (const [x0, z0, x1, z1] of edges) {
      const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / 0.5);
      for (let i = 0; i <= n; i++) {
        const t = i / n, cx = x0 + (x1 - x0) * t, cz = z0 + (z1 - z0) * t;
        const r = rr(0.25, 0.45), drop = rnd() < 0.3 ? rr(0.4, 1.0) : 0.15;
        for (let k = 0; k < 110; k++) { const u = rnd(), v = rnd(); const rad = r * Math.sqrt(u); pts.push([cx + Math.cos(v * 6.28) * rad, y + rr(-drop, 0.2) * (1 - rad / r * 0.5), cz + Math.sin(v * 6.28) * rad]); }
      }
    }
    for (const [x, z] of posts) for (let k = 0; k < 500; k++) { const yy = rr(H + 0.3, y); pts.push([x + rr(-0.28, 0.28) * (1 + (y - yy) * 0.1), yy, z + rr(-0.28, 0.28)]); }
    const nB = pts.length, nL = Math.floor(nB * 1.0);
    const bract = new THREE.InstancedMesh(bractGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, side: THREE.DoubleSide }), nB);
    const leaf = new THREE.InstancedMesh(leafGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, side: THREE.DoubleSide }), nL);
    const o = new THREE.Object3D(), c = new THREE.Color();
    pts.forEach(([x, yy, z], i) => {
      o.position.set(x, yy, z); o.rotation.set(rr(0, 6.28), rr(0, 6.28), rr(0, 6.28)); o.scale.setScalar(rr(0.8, 1.3)); o.updateMatrix();
      bract.setMatrixAt(i, o.matrix); bract.setColorAt(i, c.setHSL(rr(0.89, 0.95), rr(0.65, 0.85), rr(0.32, 0.48)));
      if (i < nL) { o.position.x += rr(-0.12, 0.12); o.position.y += rr(-0.1, 0.05); o.rotation.set(rr(0, 6.28), rr(0, 6.28), rr(0, 6.28)); o.updateMatrix(); leaf.setMatrixAt(i, o.matrix); leaf.setColorAt(i, c.setHSL(rr(0.25, 0.33), rr(0.4, 0.6), rr(0.1, 0.18))); }
    });
    bract.castShadow = leaf.castShadow = true; g.add(bract, leaf);
  }

  // ================================================================ champagne, flutes, candles
  function champagneSet(x, y, z, flutes = 2) {
    const sg = new THREE.Group(); sg.position.set(x, y, z); g.add(sg);
    // brushed-steel bucket with ice
    add(lathe([[0.0, 0], [0.1, 0], [0.11, 0.01], [0.13, 0.22], [0.135, 0.235], [0.128, 0.235], [0.12, 0.03], [0, 0.03]]), chromeM, 0, 0, 0, { parent: sg });
    const ice = new THREE.InstancedMesh(new THREE.BoxGeometry(0.035, 0.035, 0.035), new THREE.MeshPhysicalMaterial({ color: 0xe9f6ff, roughness: 0.1, transparent: true, opacity: 0.7 }), 14);
    const o = new THREE.Object3D(); for (let i = 0; i < 14; i++) { const a = rr(0, 6.28), r = rr(0.04, 0.1); o.position.set(Math.cos(a) * r, 0.2 + rr(0, 0.03), Math.sin(a) * r); o.rotation.set(rr(0, 3), rr(0, 3), 0); o.updateMatrix(); ice.setMatrixAt(i, o.matrix); }
    sg.add(ice);
    // bottle: dark green glass, gold foil
    const bot = new THREE.Group(); bot.position.set(0.02, 0.05, 0); bot.rotation.z = -0.32; sg.add(bot);
    add(lathe([[0, 0], [0.042, 0], [0.045, 0.01], [0.045, 0.2], [0.04, 0.24], [0.02, 0.29], [0.016, 0.33], [0.016, 0.36], [0, 0.36]], 20),
      new THREE.MeshPhysicalMaterial({ color: 0x0f2a18, roughness: 0.12, clearcoat: 1, metalness: 0.2 }), 0, 0, 0, { parent: bot });
    add(lathe([[0.0175, 0.27], [0.024, 0.255], [0.019, 0.29], [0.018, 0.37], [0, 0.375]], 16), goldM, 0, 0, 0, { parent: bot });
    add(new THREE.CylinderGeometry(0.046, 0.046, 0.07, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0xf3ead6, roughness: 0.6 }), 0, 0.13, 0, { parent: bot });
    for (let i = 0; i < flutes; i++) flute(sg, 0.22 + i * 0.1, 0, (i % 2 ? 0.08 : -0.06));
  }
  function flute(parent, x, y, z) { add(fluteGeo, glassM, x, y, z, { parent, shadow: false }); add(fizzGeo, fizzM, x, y, z, { parent, shadow: false }); }

  function pillarCandles(x, y, z, n = 3) {
    const cm = new THREE.MeshStandardMaterial({ color: 0xf7efe1, roughness: 0.55, emissive: 0xffa040, emissiveIntensity: 0 });
    emissives.push({ mat: cm, k: 0.12 });
    for (let i = 0; i < n; i++) {
      const h = [0.2, 0.14, 0.1][i % 3], a = i * 2.1, cx = x + Math.cos(a) * 0.07 * (i ? 1 : 0), cz = z + Math.sin(a) * 0.07 * (i ? 1 : 0);
      add(new THREE.CylinderGeometry(0.035, 0.035, h, 20), cm, cx, y + h / 2, cz, { shadow: false });
      addFlame(cx, y + h + 0.028, cz, 0.05);
    }
  }
  function addFlame(x, y, z, s) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: FLAME, color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
    sp.scale.set(s * 0.5, s, 1); sp.position.set(x, y, z); g.add(sp);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: 0xffa14a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    halo.scale.setScalar(s * 5); halo.position.set(x, y, z); g.add(halo);
    flames.push({ s: sp, h: halo, base: s, ph: rnd() * 10 });
  }

  // coffee-table dressing
  for (const s of [-1, 1]) {
    const cx = s * 7.4, cz = -10.4, ty = H + 0.44;
    if (s < 0) champagneSet(cx + 0.2, ty, cz - 0.15, 2); else { pillarCandles(cx - 0.25, ty, cz + 0.1, 3); flute(g, cx + 0.25, ty, cz - 0.2); flute(g, cx + 0.35, ty, cz - 0.05); }
    place('Lantern_01', cx - 0.35 * s, cz + 0.25, { y: 0.44, s: 1.25 });
  }
  pillarCandles(-0.6, H + 0.42, 10.9, 3); pillarCandles(0.7, H + 0.42, 10.9, 2);
  // lanterns along the path edge on the deck
  for (const z of [-6, -1.5]) for (const s of [-1, 1]) { place('Lantern_01', s * 2.0, z, { s: 2.2 }); addFlame(s * 2.0, H + 0.2, z, 0.08); }

  // ================================================================ birthday cake table (by the north balustrade, right of her path)
  const cake = { x: 2.7, z: -12.2 };
  const cakeG = new THREE.Group(); cakeG.position.set(cake.x, H, cake.z); g.add(cakeG);
  {
    add(new THREE.CylinderGeometry(0.06, 0.32, 0.04, 24), bronzeM, 0, 0.02, 0, { parent: cakeG });
    add(new THREE.CylinderGeometry(0.05, 0.05, 0.92, 12), bronzeM, 0, 0.48, 0, { parent: cakeG });
    add(new THREE.CylinderGeometry(0.62, 0.62, 0.03, 48), marbleM, 0, 0.95, 0, { parent: cakeG });
    // draped linen cloth with folds
    const cl = new THREE.CylinderGeometry(0.64, 0.74, 0.62, 96, 8, true);
    const p = cl.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), t = (0.31 - y) / 0.62;
      const k = 1 + t * (0.045 * Math.sin(a * 18) + 0.02 * Math.sin(a * 7 + 1.3));
      p.setXYZ(i, x * k, y, z * k);
    }
    cl.computeVertexNormals();
    add(cl, new THREE.MeshStandardMaterial({ map: linenMap, normalMap: linenNor, color: 0xfff6ee, roughness: 0.9, side: THREE.DoubleSide }), 0, 0.65, 0, { parent: cakeG });
    add(new THREE.CylinderGeometry(0.645, 0.645, 0.012, 64), new THREE.MeshStandardMaterial({ map: linenMap, color: 0xfff6ee, roughness: 0.9 }), 0, 0.966, 0, { parent: cakeG });
    // gold cake stand
    const top = 0.972;
    add(lathe([[0, 0], [0.16, 0], [0.16, 0.01], [0.05, 0.03], [0.035, 0.12], [0.05, 0.14], [0.33, 0.15], [0.34, 0.165], [0, 0.165]], 48), goldM, 0, top, 0, { parent: cakeG });
    // bottom tier: white fondant + pearl piping + blush ribbon
    const fondant = new THREE.MeshPhysicalMaterial({ color: 0xfbf5ee, roughness: 0.55, sheen: 0.4, sheenColor: 0xffffff });
    const t1y = top + 0.165;
    add(lathe([[0, 0], [0.27, 0], [0.285, 0.015], [0.285, 0.2], [0.272, 0.215], [0, 0.215]], 64), fondant, 0, t1y, 0, { parent: cakeG });
    add(new THREE.CylinderGeometry(0.288, 0.288, 0.045, 64, 1, true), fabric(0xe7a9b6), 0, t1y + 0.055, 0, { parent: cakeG });
    const pearlM = new THREE.MeshPhysicalMaterial({ color: 0xfff8f0, roughness: 0.2, metalness: 0.1, clearcoat: 1, iridescence: 0.4 });
    const pearl = new THREE.InstancedMesh(new THREE.SphereGeometry(0.011, 10, 8), pearlM, 160); const o = new THREE.Object3D();
    for (let i = 0; i < 160; i++) { const a = (i % 80) / 80 * Math.PI * 2, r = i < 80 ? 0.288 : 0.274, yy = i < 80 ? 0.008 : 0.212; o.position.set(Math.cos(a) * r, t1y + yy, Math.sin(a) * r); o.updateMatrix(); pearl.setMatrixAt(i, o.matrix); }
    cakeG.add(pearl);
    // top tier: the real strawberry-chocolate cake (Poly Haven), scaled to a party cake
    const t2y = t1y + 0.215;
    if (M.strawberry_chocolate_cake) { const ck = M.strawberry_chocolate_cake.clone(); ck.scale.setScalar(1.75); ck.position.set(0, t2y, 0); cakeG.add(ck); }
    else add(new THREE.CylinderGeometry(0.2, 0.2, 0.14, 48), new THREE.MeshStandardMaterial({ color: 0x4a2618, roughness: 0.6 }), 0, t2y + 0.07, 0, { parent: cakeG });
    // gold "C" topper is too kitsch — slim spiral candles instead
    const cM = [0xf6c5d6, 0xfff2da, 0xe8c27a];
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * Math.PI * 2 + 0.2, r = 0.135, x = Math.cos(a) * r, z = Math.sin(a) * r, h = 0.13;
      add(new THREE.CylinderGeometry(0.008, 0.008, h, 8), new THREE.MeshStandardMaterial({ color: cM[i % 3], roughness: 0.5 }), x, t2y + 0.12 + h / 2, z, { parent: cakeG, shadow: false });
      addFlame(cake.x + x, H + t2y + 0.12 + h + 0.022, cake.z + z, 0.045);
    }
    // plates, cake knife, flutes
    for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + 0.6; add(lathe([[0, 0], [0.1, 0], [0.11, 0.008], [0.115, 0.014], [0.105, 0.012], [0, 0.006]], 32), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.15, clearcoat: 1 }), Math.cos(a) * 0.48, top, Math.sin(a) * 0.48, { parent: cakeG, shadow: false }); }
    for (let i = 0; i < 3; i++) { const a = 2.4 + i * 0.25; flute(cakeG, Math.cos(a) * 0.5, top, Math.sin(a) * 0.5); }
    add(new THREE.BoxGeometry(0.26, 0.004, 0.025), chromeM, 0.36, top + 0.004, 0.05, { ry: 0.4, parent: cakeG, shadow: false });
  }
  const candleLight = new THREE.PointLight(0xffaa66, 0, 7, 2); candleLight.position.set(cake.x, H + 1.7, cake.z + 0.2); /* not added: shader cost */

  // ================================================================ balloons (latex + foil), tied with curling ribbon
  const balloons = [];
  const latexGeo = (() => {
    const pts = []; const R = 0.22;
    for (let i = 0; i <= 28; i++) {
      const th = i / 28 * Math.PI; let r = Math.sin(th) * R, y = -Math.cos(th) * R * 1.18;
      if (th < 0.9) { const k = th / 0.9; r *= 0.35 + 0.65 * Math.pow(k, 0.7); y -= (1 - k) * 0.05; }
      pts.push([Math.max(r, 0.0), y]);
    }
    pts[0] = [0.0, pts[0][1]];
    const body = lathe(pts, 40);
    const knot = lathe([[0, -0.36], [0.018, -0.35], [0.022, -0.335], [0.01, -0.315], [0.008, -0.30], [0, -0.30]], 12);
    knot.translate(0, 0.045, 0);
    return mergeGeometries([body, knot]);
  })();
  const starGeo = (() => {
    const s = new THREE.Shape(); const n = 5;
    for (let i = 0; i <= n * 2; i++) { const a = i / (n * 2) * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.13 : 0.3; const x = Math.cos(a) * r, y = Math.sin(a) * r; i ? s.lineTo(x, y) : s.moveTo(x, y); }
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.05, bevelSegments: 6, curveSegments: 4 });
    geo.translate(0, 0, -0.01); geo.computeVertexNormals(); return geo;
  })();
  const latexM = (c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.25, sheen: 0.5, sheenColor: new THREE.Color(c).lerp(new THREE.Color(1, 1, 1), 0.5), transmission: 0, thickness: 0.1 });
  const foilM = (c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.12, metalness: 1, clearcoat: 0.5 });
  const ribbonM = new THREE.MeshStandardMaterial({ color: 0xf1e1c8, metalness: 0.6, roughness: 0.3 });
  function balloonCluster(ax, az, ay, specs) {
    // weight
    add(lathe([[0, 0], [0.06, 0], [0.065, 0.03], [0.045, 0.09], [0.02, 0.1], [0, 0.1]], 20), goldM, ax, ay, az);
    specs.forEach((sp, i) => {
      const mesh = new THREE.Mesh(sp.star ? starGeo : latexGeo, sp.foil ? foilM(sp.c) : latexM(sp.c));
      mesh.castShadow = true; mesh.scale.setScalar(sp.s || 1);
      const pos = new THREE.Vector3(ax + sp.dx, ay + sp.h, az + sp.dz); mesh.position.copy(pos);
      mesh.rotation.set(rr(-0.15, 0.15), rr(0, 6.28), rr(-0.15, 0.15)); g.add(mesh);
      // ribbon from knot to weight with a lazy curl
      const knot = pos.clone().add(new THREE.Vector3(0, -0.34 * (sp.s || 1), 0)), A = new THREE.Vector3(ax, ay + 0.1, az);
      const cps = []; for (let k = 0; k <= 10; k++) { const t = k / 10; const p = A.clone().lerp(knot, t); p.x += Math.sin(t * 9 + i) * 0.03 * (1 - t); p.z += Math.cos(t * 9 + i) * 0.03 * (1 - t); cps.push(p); }
      const rib = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cps), 30, 0.003, 4), ribbonM); g.add(rib);
      // curl under the weight
      balloons.push({ m: mesh, rib, y: pos.y, ph: rnd() * 6.28, ax, az });
    });
  }
  const rose = 0xd98a8a, blush = 0xf3c0c6, champagne = 0xead7b2, ivory = 0xfaf3e8, gold = 0xe2b866, fuchsia = 0xd93f87;
  balloonCluster(cake.x + 0.95, cake.z - 0.6, H, [
    { c: gold, foil: true, dx: 0.05, dz: 0.0, h: 2.35, s: 1.05 }, { c: blush, dx: -0.32, dz: 0.12, h: 2.0 }, { c: ivory, dx: 0.3, dz: -0.18, h: 2.12 },
    { c: rose, foil: true, star: true, dx: 0.15, dz: 0.3, h: 1.75, s: 0.9 }, { c: champagne, dx: -0.1, dz: -0.34, h: 2.45 }, { c: fuchsia, dx: 0.42, dz: 0.22, h: 2.55, s: 0.95 },
    { c: blush, dx: -0.42, dz: -0.2, h: 2.6 },
  ]);
  for (const s of [-1, 1]) balloonCluster(s * 7.2, 15.2, H, [
    { c: gold, foil: true, dx: 0, dz: 0, h: 2.6, s: 1.15 }, { c: ivory, dx: -0.36, dz: 0.1, h: 2.2, s: 1.1 }, { c: blush, dx: 0.35, dz: -0.15, h: 2.35, s: 1.1 },
    { c: fuchsia, dx: 0.05, dz: 0.35, h: 2.85, s: 1.05 }, { c: champagne, foil: true, star: true, dx: -0.25, dz: -0.3, h: 2.0 },
  ]);
  balloonCluster(-8.6, 0.2, H, [{ c: ivory, dx: 0, dz: 0, h: 2.2 }, { c: rose, dx: 0.3, dz: 0.1, h: 2.4 }, { c: gold, foil: true, dx: -0.2, dz: 0.25, h: 2.55 }]);

  // ================================================================ planting: palms, olive trees, potted greens
  function planter(x, z, w, h, d) {
    add(rbox(w, h, d, 0.03), planterM, x, H + h / 2, z);
    add(new THREE.BoxGeometry(w - 0.08, 0.02, d - 0.08), soilM, x, H + h - 0.04, z, { shadow: false });
    // white pebble mulch
    const peb = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.03, 0), stoneM, 60); const o = new THREE.Object3D();
    for (let i = 0; i < 60; i++) { o.position.set(x + rr(-w / 2 + 0.08, w / 2 - 0.08), H + h - 0.025, z + rr(-d / 2 + 0.08, d / 2 - 0.08)); o.rotation.set(rr(0, 3), rr(0, 3), 0); o.scale.setScalar(rr(0.6, 1.3)); o.updateMatrix(); peb.setMatrixAt(i, o.matrix); }
    g.add(peb);
  }
  const palmAt = (x, z, height) => {
    planter(x, z, 1.15, 0.85, 1.15);
    if (!M.palm) return;
    const p = M.palm.clone(); const k = height / 7.65; p.scale.setScalar(k); p.position.set(x, H + 0.8, z); p.rotation.y = rr(0, 6.28); g.add(p);
  };
  palmAt(-12.3, -5.0, 5.2); palmAt(12.6, -5.0, 5.6); palmAt(-12.4, 11.2, 4.6);
  // olive-like trees in big terracotta bowls at the north corners and by the lounge
  for (const [x, z, s] of [[-12.3, -15.3, 1.9], [12.3, -15.3, 1.9], [-4.4, -13.2, 1.45], [5.2, -14.4, 1.35]]) place('potted_plant_01', x, z, { s, ry: rr(0, 6.28) });
  for (const [x, z, s] of [[-10.4, 9.9, 1.4], [-6.8, 0.0, 1.25], [4.6, 13.8, 1.35], [-4.6, 13.8, 1.35], [3.4, -2.2, 1.15]]) place('potted_plant_02', x, z, { s, ry: rr(0, 6.28) });

  // ================================================================ back-of-house: stair/lift bulkhead (SW) + screened HVAC (SE)
  {
    const bx = -11.75, bz = 14.6, bw = 3.5, bd = 3.8, bh = 3.2;
    add(new THREE.BoxGeometry(bw, bh, bd), plasterM, bx, H + bh / 2, bz);
    add(new THREE.BoxGeometry(bw + 0.4, 0.18, bd + 0.4), stoneM, bx, H + bh + 0.09, bz);
    // glazed bronze door on the north face
    add(new THREE.BoxGeometry(1.3, 2.3, 0.08), bronzeM, bx + 0.4, H + 1.15, bz - bd / 2 - 0.02);
    add(new THREE.BoxGeometry(1.1, 2.1, 0.02), new THREE.MeshPhysicalMaterial({ color: 0x20262a, roughness: 0.05, metalness: 0.3, clearcoat: 1 }), bx + 0.4, H + 1.15, bz - bd / 2 - 0.065);
    const sconce = new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false });
    emissives.push({ mat: sconce, color: new THREE.Color(3.4, 2.3, 1.3), basic: true });
    for (const dx of [-0.55, 1.35]) { add(new THREE.BoxGeometry(0.12, 0.42, 0.08), sconce, bx + dx, H + 2.0, bz - bd / 2 - 0.05, { shadow: false }); }
    // small brass plaque
    add(new THREE.BoxGeometry(0.5, 0.12, 0.01), goldM, bx - 0.55, H + 1.5, bz - bd / 2 - 0.01);
    // roof vents on the bulkhead
    for (const dx of [-0.8, 0.8]) add(new THREE.CylinderGeometry(0.18, 0.18, 0.5, 16), steelM, bx + dx, H + bh + 0.43, bz + 0.6);
  }
  {
    const sx0 = 9.6, sz = 12.4;
    // timber louvre screen hiding the plant
    const nS = 26; const scr = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 2.2, 0.12), teakM, nS + 16); const o = new THREE.Object3D();
    for (let i = 0; i < nS; i++) { o.position.set(sx0 - 0.1 + i * 0.15, H + 1.1, sz); o.rotation.set(0, 0.5, 0); o.updateMatrix(); scr.setMatrixAt(i, o.matrix); }
    for (let i = 0; i < 16; i++) { o.position.set(sx0 - 0.15, H + 1.1, sz + 0.2 + i * 0.22); o.rotation.set(0, Math.PI / 2 + 0.5, 0); o.updateMatrix(); scr.setMatrixAt(nS + i, o.matrix); }
    scr.castShadow = true; g.add(scr);
    add(new THREE.BoxGeometry(4.0, 0.08, 0.2), steelM, sx0 + 1.85, H + 2.24, sz);
    // concrete plinths + condensers
    add(new THREE.BoxGeometry(3.6, 0.2, 3.4), new THREE.MeshStandardMaterial({ color: 0x8e8a86, roughness: 0.95 }), sx0 + 1.95, H + 0.1, sz + 1.9);
    for (let i = 0; i < 3; i++) place('ac_condenser_unit', sx0 + 0.8 + i * 1.05, sz + 1.3, { y: 0.3, s: 1.45, ry: Math.PI });
    for (let i = 0; i < 2; i++) { const o2 = place('ac_condenser_twin', sx0 + 1.2 + i * 1.6, sz + 3.0, { y: 0.55, s: 2.2, ry: 0 }); }
    // duct runs
    add(new THREE.BoxGeometry(0.5, 0.4, 3.2), new THREE.MeshStandardMaterial({ color: 0xb9bbbe, metalness: 0.8, roughness: 0.4 }), 13.0, H + 0.4, sz + 1.8);
  }

  // ================================================================ festoon string lights (real bulbs: glass globe + filament glow + socket)
  const mastPos = [];
  for (const s of [-1, 1]) for (const z of [-15.7, -7.6, 0.0, 8.0]) mastPos.push([s * 12.95, z]);
  mastPos.push([-8.6, 12.0], [8.6, 12.0]);
  const mastH = 4.4;
  for (const [x, z] of mastPos) {
    add(new THREE.CylinderGeometry(0.05, 0.07, mastH, 10), steelM, x, H + mastH / 2, z);
    add(new THREE.CylinderGeometry(0.16, 0.18, 0.06, 16), steelM, x, H + 0.03, z);
    add(new THREE.SphereGeometry(0.07, 10, 8), steelM, x, H + mastH + 0.02, z);
  }
  const W = (s, i) => mastPos[(s < 0 ? 0 : 4) + i];
  const spans = [];
  for (let i = 0; i < 3; i++) { spans.push([W(-1, i), W(1, i + 1)], [W(1, i), W(-1, i + 1)]); spans.push([W(-1, i), W(-1, i + 1)], [W(1, i), W(1, i + 1)]); }
  spans.push([W(-1, 0), W(1, 0)]);
  spans.push([W(-1, 3), mastPos[8]], [W(1, 3), mastPos[9]], [mastPos[8], mastPos[9]], [W(-1, 3), mastPos[9]], [W(1, 3), mastPos[8]]);
  const bulbs = [], wireGeos = [];
  for (const [A, B] of spans) {
    const len = Math.hypot(B[0] - A[0], B[1] - A[1]), sag = 0.35 + len * 0.035, n = Math.max(3, Math.round(len / 0.75));
    const pts = [];
    for (let i = 0; i <= 40; i++) { const t = i / 40; pts.push(new THREE.Vector3(A[0] + (B[0] - A[0]) * t, H + mastH - 0.12 - Math.sin(t * Math.PI) * sag, A[1] + (B[1] - A[1]) * t)); }
    wireGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.008, 4));
    for (let i = 1; i < n; i++) { const t = i / n; bulbs.push(new THREE.Vector3(A[0] + (B[0] - A[0]) * t, H + mastH - 0.12 - Math.sin(t * Math.PI) * sag - 0.13, A[1] + (B[1] - A[1]) * t)); }
  }
  const wire = new THREE.Mesh(mergeGeometries(wireGeos), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 })); g.add(wire);
  // order the bulbs as a ripple from where Christelle starts
  bulbs.sort((a, b) => Math.hypot(a.x, a.z - 0.5) - Math.hypot(b.x, b.z - 0.5));
  const NB = bulbs.length;
  const globeGeo = lathe([[0.0, -0.065], [0.03, -0.06], [0.05, -0.04], [0.058, -0.01], [0.055, 0.02], [0.04, 0.045], [0.017, 0.06], [0.016, 0.07], [0, 0.07]], 16);
  const socketGeo = mergeGeometries([new THREE.CylinderGeometry(0.019, 0.019, 0.07, 10).translate(0, 0.105, 0), new THREE.CylinderGeometry(0.004, 0.004, 0.08, 4).translate(0, 0.17, 0)]);
  const filGeo = new THREE.SphereGeometry(0.018, 8, 6); filGeo.scale(1, 1.6, 1);
  const globeM = new THREE.MeshPhysicalMaterial({ color: 0xfff3e0, roughness: 0.05, transparent: true, opacity: 0.35, emissive: 0xffd9a0, emissiveIntensity: 0, depthWrite: false });
  const filM = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const globeI = new THREE.InstancedMesh(globeGeo, globeM, NB), socketI = new THREE.InstancedMesh(socketGeo, steelM, NB), filI = new THREE.InstancedMesh(filGeo, filM, NB);
  const o3 = new THREE.Object3D(); const dimC = new THREE.Color(0.05, 0.04, 0.03);
  bulbs.forEach((p, i) => { o3.position.copy(p); o3.updateMatrix(); globeI.setMatrixAt(i, o3.matrix); socketI.setMatrixAt(i, o3.matrix); filI.setMatrixAt(i, o3.matrix); filI.setColorAt(i, dimC); });
  globeI.renderOrder = 3; g.add(socketI, filI, globeI);
  // per-bulb halos (additive point sprites)
  const haloGeo = new THREE.BufferGeometry().setFromPoints(bulbs);
  const haloCol = new Float32Array(NB * 3); haloGeo.setAttribute('color', new THREE.BufferAttribute(haloCol, 3));
  const halos = new THREE.Points(haloGeo, new THREE.PointsMaterial({ size: 0.75, map: GLOW, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }));
  halos.frustumCulled = false; g.add(halos);
  const warmC = [new THREE.Color(3.4, 2.3, 1.15), new THREE.Color(3.2, 2.0, 1.0), new THREE.Color(3.5, 2.5, 1.4)];
  const lightsFill = [new THREE.PointLight(0xffc489, 0, 24, 1.6), new THREE.PointLight(0xffb983, 0, 24, 1.6)];
  lightsFill[0].position.set(-1.5, H + 3.4, -9.5); lightsFill[1].position.set(-3.5, H + 3.4, 6.0); lightsFill.forEach(l => { l.userData.persistLight = true; g.add(l); });   // main.js moves these to the scene root so the light count never changes at the finale (no shader recompile)

  // ================================================================ neon sign on its steel frame (south edge, facing north)
  const sign = makeNeonSign();
  sign.mesh.position.set(0, H + 6.4, hd - 0.4); sign.mesh.rotation.y = Math.PI; sign.mesh.renderOrder = 5; g.add(sign.mesh);
  // open steel structure: two masts, top truss, and slim black raceways behind each line of tubes
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(0.22, 9.7, 0.22), steelM, s * 9.2, H + 4.85, hd - 0.1);
    add(new THREE.BoxGeometry(0.6, 0.1, 0.6), steelM, s * 9.2, H + 0.05, hd - 0.1);
    add(new THREE.BoxGeometry(0.08, 3.2, 0.08), steelM, s * 9.2, H + 1.45, hd - 0.95, { rx: 0.5 });
  }
  add(new THREE.BoxGeometry(18.6, 0.14, 0.14), steelM, 0, H + 9.55, hd - 0.1);
  add(new THREE.BoxGeometry(18.6, 0.1, 0.1), steelM, 0, H + 3.2, hd - 0.1);
  const raceM = new THREE.MeshStandardMaterial({ color: 0x141016, metalness: 0.6, roughness: 0.4 });
  const fitRaceways = () => {
    const ws = sign.rowsW();
    sign.rowsY.forEach((y, i) => {
      const w = (ws[i] || 12) * 0.92;
      for (const dy of [-0.18, 0.18]) {
        const r = add(new THREE.BoxGeometry(w, 0.07, 0.1), raceM, 0, H + 6.4 + y + dy * (i === 1 ? 2.2 : i === 0 ? 1.4 : 0.6), hd - 0.3);
        r.userData.raceway = true;
      }
      for (const s of [-1, 1]) add(new THREE.BoxGeometry(Math.max(0.1, (18.4 - w) / 2), 0.05, 0.05), steelM, s * (w / 2 + (18.4 - w) / 4), H + 6.4 + y, hd - 0.2).userData.raceway = true;
    });
  };
  fitRaceways();
  const signGlow = new THREE.PointLight(0xff5fc0, 0, 30, 1.5); signGlow.position.set(0, H + 5, hd - 4); /* not added: shader cost */

  // ---------------------------------------------------------------- state / API
  g.traverse(o => { if (o.isMesh && o.material && o.material.isMeshStandardMaterial && o.material.envMapIntensity === 1) o.material.envMapIntensity = 0.8; });
  const state = { lit: -1, signT: -1, L: -1 };
  function setLights(L) {
    const target = Math.floor(L * NB + 1e-6);
    if (target !== state.lit) {
      for (let i = 0; i < NB; i++) {
        const on = i < target, c = on ? warmC[i % 3] : dimC;
        filI.setColorAt(i, c);
        const hk = on ? 0.32 : 0; haloCol[i * 3] = c.r * hk; haloCol[i * 3 + 1] = c.g * hk; haloCol[i * 3 + 2] = c.b * hk;
      }
      filI.instanceColor.needsUpdate = true; haloGeo.attributes.color.needsUpdate = true; state.lit = target;
    }
    if (L !== state.L) {
      state.L = L;
      globeM.emissiveIntensity = L * 0.6;
      for (const e of emissives) {
        if (e.basic) e.mat.color.copy(e.color).multiplyScalar(L);
        else e.mat.emissiveIntensity = (e.base || 0) + L * e.k;
      }
    }
  }
  const api = {
    H, group: g, origin: new THREE.Vector3(hotel.x, H, hotel.z), hd, hw,
    toWorld: (x, z) => new THREE.Vector3(hotel.x + x, H, hotel.z + z),
    cake: new THREE.Vector3(hotel.x + cake.x, H + 1.4, hotel.z + cake.z),
    reset() {
      state.signT = 0; sign.draw(0); setLights(0);
      flames.forEach(f => { f.s.material.opacity = 0; f.h.material.opacity = 0; });
      candleLight.intensity = 0; lightsFill.forEach(l => l.intensity = 0); signGlow.intensity = 0;
    },
    update(dt, t, phase) {
      const L = Math.max(0, Math.min(1, phase.lights || 0)), S = Math.max(0, Math.min(1, phase.sign || 0));
      setLights(L);
      lightsFill[0].intensity = lightsFill[1].intensity = L * 26;
      candleLight.intensity = L * (2.6 + Math.sin(t * 17) * 0.5 + Math.sin(t * 7.3) * 0.35);
      for (const f of flames) {
        const fl = 1 + Math.sin(t * 19 + f.ph) * 0.08 + Math.sin(t * 31 + f.ph * 2) * 0.05;
        f.s.material.opacity = L; f.s.scale.set(f.base * 0.5, f.base * fl, 1);
        f.h.material.opacity = L * 0.55 * fl;
      }
      for (const b of balloons) { const sw = Math.sin(t * 1.3 + b.ph); b.m.position.y = b.y + sw * 0.05; b.m.rotation.z = Math.sin(t * 0.8 + b.ph) * 0.07; b.m.rotation.y += dt * 0.05; }
      if (Math.abs(S - state.signT) > 0.002) { state.signT = S; sign.draw(S); }
      const flicker = S >= 1 ? (Math.sin(t * 40) > 0.97 ? 0.75 : 1) : 1;
      sign.mesh.material.color.setScalar(1.6 * flicker);
      signGlow.intensity = S * 40 * flicker;
      // gentle water ripple
      const w = g.userData.water;
      if (w) { const p = w.geometry.attributes.position; for (let i = 0; i < p.count; i += 1) { const x = p.getX(i), y = p.getY(i); p.setZ(i, Math.sin(x * 3.1 + t * 1.3) * 0.006 + Math.sin(y * 2.3 - t * 1.1) * 0.006); } p.needsUpdate = true; w.geometry.computeVertexNormals(); }
    },
  };
  api.reset();
  return api;
}
