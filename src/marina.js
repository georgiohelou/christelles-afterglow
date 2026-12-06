// Waterfront dressing for the opening area: sleek yachts, stone balustrade with glowing pillar lamps,
// classic street lamps (Poly Haven, CC0), flower beds, café terraces and distant hills.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { glowSprite, GLOW, rng } from './world.js';
const LAYOUT_PIER_X = -81; // world.js LAYOUT.pierX (literal to avoid a circular-import TDZ)

const R = rng(707);
const loader = new GLTFLoader();
const load = p => loader.loadAsync(p).then(g => g.scene).catch(e => { console.warn('asset failed', p, e); return null; });

function yachtHull(L, W, H) {
  const g = new THREE.BoxGeometry(L, H, W, 48, 6, 12);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const t = x / L + 0.5;                                   // 0 stern → 1 bow
    const bow = Math.max(0, (t - 0.55) / 0.45);
    const taper = Math.sqrt(Math.max(0, 1 - bow * bow));
    const yy = Math.min(1, Math.max(0, (y / H) + 0.5));      // 0 keel → 1 deck
    z *= taper * (0.5 + 0.5 * Math.pow(yy, 0.6));            // V-shaped hull
    y += Math.pow(bow, 2) * H * 0.55 * yy;                   // sheer line rises to the bow
    if (t < 0.03) x -= (1 - yy) * 0.3;                       // raked transom
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

function makeYacht(scale = 1, accent = 0x1c2238) {
  const g = new THREE.Group();
  const white = new THREE.MeshPhysicalMaterial({ color: 0xf6f1ee, roughness: 0.18, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.08 });
  const dark = new THREE.MeshPhysicalMaterial({ color: accent, roughness: 0.05, metalness: 0.4, clearcoat: 1 });
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.15, 0.7), toneMapped: false });
  const hull = new THREE.Mesh(yachtHull(16, 4.6, 2.2), white); hull.position.y = 0.6; g.add(hull);
  const stripe = new THREE.Mesh(yachtHull(16.05, 4.65, 0.3), dark); stripe.position.y = 0.9; g.add(stripe);
  // superstructure: rounded, raked deckhouses with wrap-around tinted glass
  const deck = (l, h, w, x, y, rake) => {
    const geo = new RoundedBoxGeometry(l, h, w, 4, Math.min(h, w) * 0.35);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) { const yy = p.getY(i) / h + 0.5; p.setX(i, p.getX(i) - yy * rake * (p.getX(i) > 0 ? 1 : 0.3)); }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, white); m.position.set(x, y, 0); g.add(m);
    const band = new THREE.Mesh(geo, dark); band.scale.set(1.004, 0.45, 1.01); band.position.set(x, y + h * 0.06, 0); g.add(band);
    for (const s of [-1, 1]) { const win = new THREE.Mesh(new THREE.PlaneGeometry(l * 0.5, h * 0.16), glow); win.position.set(x - l * 0.08, y + h * 0.06, s * (w * 0.507)); win.rotation.y = s > 0 ? 0 : Math.PI; g.add(win); }
  };
  deck(10.5, 1.6, 4.0, -1.2, 2.25, 1.6);
  deck(7.0, 1.3, 3.4, -2.0, 3.65, 1.4);
  deck(3.2, 0.9, 2.8, -2.8, 4.75, 0.9);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.2, 8), white); mast.position.set(-2.6, 6.6, 0); g.add(mast);
  const light = glowSprite(0xffd9a0, 2.2, 0.9); light.position.set(-2.6, 8.2, 0); g.add(light);
  for (let k = 0; k < 8; k++) { const port = glowSprite(0xffc88a, 0.7, 0.85); port.position.set(-5 + k * 1.3, 1.25, (k % 2 ? 1 : -1) * 2.25); g.add(port); }
  g.scale.setScalar(scale);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}

function balusterGeo() {
  const pts = [[0.07, 0], [0.07, 0.06], [0.05, 0.1], [0.045, 0.2], [0.075, 0.38], [0.05, 0.56], [0.04, 0.64], [0.06, 0.7], [0.06, 0.76]];
  return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 12);
}

function decoTexture(seed, wall, neon) {
  // streamline-moderne facade: pastel stucco, ribbon windows with warm interiors, neon line under each band
  const r = rng(seed);
  const c = document.createElement('canvas'); c.width = 512; c.height = 512; const g = c.getContext('2d');
  const e = document.createElement('canvas'); e.width = 512; e.height = 512; const ge = e.getContext('2d');
  g.fillStyle = wall; g.fillRect(0, 0, 512, 512); ge.fillStyle = '#000'; ge.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.04})`; g.fillRect(r() * 512, r() * 512, 2, 2); }
  for (let f = 0; f < 4; f++) {
    const y = f * 128 + 34;
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(0, y - 14, 512, 6);
    for (let x = 0; x < 512; x += 64) {
      const lit = r() > 0.25;
      const warm = r() > 0.3 ? [255, 200, 140] : [255, 160, 200];
      g.fillStyle = '#2a1e2c'; g.fillRect(x + 4, y, 56, 58);
      if (lit) {
        const grd = ge.createLinearGradient(0, y, 0, y + 58); grd.addColorStop(0, `rgba(${warm},0.55)`); grd.addColorStop(1, `rgba(${warm},0.95)`);
        ge.fillStyle = grd; ge.fillRect(x + 6, y + 2, 52, 54);
        g.fillStyle = `rgb(${warm.map(v => v * 0.8 | 0)})`; g.fillRect(x + 6, y + 2, 52, 54);
        g.fillStyle = 'rgba(40,20,30,0.5)'; g.fillRect(x + 6 + r() * 30, y + 2, 10 + r() * 14, 54);
      }
      g.fillStyle = 'rgba(255,255,255,0.7)'; g.fillRect(x + 31, y, 2, 58);
    }
    g.fillStyle = neon; g.fillRect(0, y + 72, 512, 5); ge.fillStyle = neon; ge.fillRect(0, y + 71, 512, 7);
  }
  const mk = cv => { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
  return new THREE.MeshStandardMaterial({ map: mk(c), emissive: 0xffffff, emissiveMap: mk(e), emissiveIntensity: 1.4, roughness: 0.55, metalness: 0.0 });
}

export async function buildMarina(scene, world) {
  const out = { yachts: [], updaters: [] };
  // ---- remove the old boxy yachts ----
  for (const y of world.yachts) scene.remove(y);
  world.yachts.length = 0;
  const spots = [[-112, -68, 1.0, 0.25], [-96, -77, 1.15, -0.2], [-58, -70, 1.05, 0.12], [-36, -82, 1.3, -0.1], [-8, -68, 0.95, 0.3], [40, -118, 1.9, -0.25], [-150, -110, 1.6, 0.4]];
  let yachtProto = null;
  try {
    const { loadGLB, normalise } = await import('./realCars.js');
    const g = await loadGLB('./assets/models/yacht.glb');
    yachtProto = normalise(g.scene, 30);
    yachtProto.traverse(m => { if (m.isMesh) { m.castShadow = true; if (m.material) m.material.envMapIntensity = 1.2; } });
  } catch (e) { console.warn('yacht model failed', e); }
  spots.forEach(([x, z, s, r], i) => {
    let y;
    if (yachtProto) { y = yachtProto.clone(); y.scale.setScalar(s * 0.85); y.position.set(x, -0.35 - 1.6 * s, z); y.rotation.y = r + Math.PI / 2; }
    else { y = makeYacht(s, [0x1c2238, 0x2a1630, 0x182a33][i % 3]); y.position.set(x, -0.35, z); y.rotation.y = r; }
    for (let k = 0; k < 6; k++) { const port = glowSprite(0xffc88a, 1.0, 0.8); port.position.set(x + (k - 2.5) * 3 * s, 1.0, z + (k % 2 ? 1 : -1) * 2.6 * s); scene.add(port); }
    y.userData.phase = i * 1.7; y.userData.baseY = y.position.y;
    scene.add(y); world.yachts.push(y);
  });

  // ---- stone balustrade along the water: pillars every 6m with glowing lamp panels ----
  const stone = new THREE.MeshStandardMaterial({ color: 0xd8c3bb, roughness: 0.7 });
  const zRail = -52.6;
  const rail = new THREE.Mesh(new THREE.BoxGeometry(372, 0.14, 0.42), stone); rail.position.set(0, 1.0, zRail); rail.castShadow = true; scene.add(rail);
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(372, 0.18, 0.5), stone); plinth.position.set(0, 0.1, zRail); scene.add(plinth);
  const bg = balusterGeo(); const xs = [];
  for (let x = -185; x < 185; x += 0.3) if (Math.abs(x + 81) > 4.6) xs.push(x);
  const bal = new THREE.InstancedMesh(bg, stone, xs.length); const o = new THREE.Object3D();
  xs.forEach((x, i) => { o.position.set(x, 0.18, zRail); o.updateMatrix(); bal.setMatrixAt(i, o.matrix); }); bal.castShadow = true; scene.add(bal);
  const pillarGeo = new THREE.BoxGeometry(0.62, 1.35, 0.62);
  const panelMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 1.35, 0.8), toneMapped: false });
  for (let x = -183; x < 184; x += 6) {
    if (Math.abs(x + 81) < 5) continue;
    const p = new THREE.Mesh(pillarGeo, stone); p.position.set(x, 0.67, zRail); p.castShadow = true; scene.add(p);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.1, 0.75), stone); cap.position.set(x, 1.38, zRail); scene.add(cap);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.42), panelMat); panel.position.set(x, 0.75, zRail + 0.315); scene.add(panel);
    const gl = glowSprite(0xffc98a, 1.6, 0.55); gl.position.set(x, 0.75, zRail + 0.5); scene.add(gl);
  }

  // ---- flower beds with bougainvillea-like blooms along the promenade ----
  const bush = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 10, 8), new THREE.MeshStandardMaterial({ color: 0x24402c, roughness: 0.8 }), 120);
  const bloom = new THREE.InstancedMesh(new THREE.SphereGeometry(0.042, 6, 4), new THREE.MeshStandardMaterial({ color: 0xff3fa0, roughness: 0.6, emissive: 0x5a0a30, emissiveIntensity: 0.4 }), 2800);
  let bi = 0, fi = 0;
  for (let x = -180; x < 180; x += 3) {
    if (Math.abs(x + 81) < 6 || bi >= 120) continue;
    const bx = x + R() * 1.5, bz = -51.9 + R() * 0.3, s = 0.45 + R() * 0.3;
    o.position.set(bx, 0.3 * s, bz); o.scale.set(s * 2.2, s * 0.9, s * 1.1); o.rotation.set(0, R() * 3, 0); o.updateMatrix(); bush.setMatrixAt(bi++, o.matrix);
    for (let k = 0; k < 22 && fi < 2800; k++) { const a = R() * 6.28, rr = 0.5 * s; o.position.set(bx + Math.cos(a) * rr * 2.0, 0.3 * s + R() * 0.45 * s, bz + Math.sin(a) * rr * 1.0); o.scale.setScalar(0.8 + R() * 0.8); o.updateMatrix(); bloom.setMatrixAt(fi++, o.matrix); }
  }
  bush.count = bi; bloom.count = fi; scene.add(bush, bloom);

  // ---- classic street lamps (Poly Haven street_lamp_02, CC0) along the promenade ----
  const lamp = await load('./assets/props/street_lamp_02/street_lamp_02.gltf');
  if (lamp) {
    const box = new THREE.Box3().setFromObject(lamp); const h = box.max.y - box.min.y; const k = 5.2 / h;
    for (let x = -168; x <= 168; x += 24) {
      const l = lamp.clone(); l.scale.setScalar(k); l.position.set(x, 0, -50.6); scene.add(l);
      world.solids.push({ x, z: -50.6, hx: 0.3, hz: 0.3, h: 5, small: true });
      const gl = glowSprite(0xffcf96, 3.2, 0.8); gl.position.set(x, 5.0, -50.6); scene.add(gl);
    }
    lamp.traverse(m => { if (m.isMesh) m.castShadow = true; });
    world.hideOldPromenadeLamps?.();
  }
  // ---- café terraces in front of the waterfront row ----
  const cafe = await load('./assets/props/outdoor_table_chair_set_01/outdoor_table_chair_set_01.gltf');
  if (cafe) {
    for (const [x, z, r] of [[-37, -21.6, 0.2], [-29, -21.8, -0.3], [-21, -21.5, 0.1], [17, -21.7, 0.4], [25, -21.5, -0.2], [72, -22.0, 0.3]]) { const c = cafe.clone(); c.position.set(x, 0.06, z); c.rotation.y = r; scene.add(c); }
    const umb = new THREE.MeshStandardMaterial({ color: 0xf4ece6, roughness: 0.8, side: THREE.DoubleSide });
    for (const [x, z] of [[-33, -21.7], [-25, -21.6], [21, -21.6]]) {
      const top = new THREE.Mesh(new THREE.ConeGeometry(1.6, 0.6, 16, 1, true), umb); top.position.set(x, 2.6, z); scene.add(top);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.6, 6), umb); pole.position.set(x, 1.3, z); scene.add(pole);
    }
  }
  const planter = await load('./assets/props/potted_plant_02/potted_plant_02.gltf');
  if (planter) for (let x = -44; x < 90; x += 18) { const p = planter.clone(); p.scale.setScalar(1.6); p.position.set(x + 4.5, 0.06, -22.4); scene.add(p); }

  // ---- real palms (Sketchfab via Objaverse, CC BY 4.0), instanced per sub-mesh ----
  const { loadGLB } = await import('./realCars.js');
  const palmModels = [];
  for (const [f, h] of [['palm_pair_lod.glb', 16.5]]) {   // coconut palm dropped: its fruit read as oversized orange balls
    try { const g = await loadGLB('./assets/models/' + f); const sc = g.scene; sc.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(sc); palmModels.push({ scene: sc, k: h / (bb.max.y - bb.min.y) }); } catch (e) { console.warn('palm failed', e); }
  }
  if (palmModels.length) {
    const spots = world.palmSpots || [];
    for (let x = -172; x <= 172; x += 14) if (Math.abs(x + 81) > 7 && (x < -80 || x > -40)) spots.push([x + (R() - 0.5) * 2, -37.7, 0.9 + R() * 0.25]);   // palm median
    for (const [x, z] of spots) world.solids.push({ x, z, hx: 0.35, hz: 0.35, h: 8, small: true });
    palmModels.forEach((pm, mi) => {
      const mine = spots.filter((_, i) => i % palmModels.length === mi);
      pm.scene.traverse(mesh => {
        if (!mesh.isMesh) return;
        const chunks = new Map();
        for (const sp of mine) { const k = Math.floor(sp[0] / 100) + ':' + (sp[1] < -30 ? 'water' : Math.floor(sp[1] / 120)); if (!chunks.has(k)) chunks.set(k, []); chunks.get(k).push(sp); }
        if (mesh.material.transparent || mesh.material.alphaTest || mesh.material.map) { mesh.material.alphaTest = 0.35; mesh.material.alphaToCoverage = true; mesh.material.transparent = false; mesh.material.side = THREE.DoubleSide; }
        for (const list of chunks.values()) {
          const inst = new THREE.InstancedMesh(mesh.geometry, mesh.material, list.length);
          list.forEach(([x, z, s], i) => {
            const m = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, (x * 7.3 + z) % 6.28, 0)), new THREE.Vector3().setScalar(pm.k * s));
            inst.setMatrixAt(i, m.multiply(mesh.matrixWorld));
          });
          inst.computeBoundingSphere(); inst.castShadow = false;
          if (list[0][1] >= -30) inst.layers.set(2);   // inland palms: skip the water-reflection pass
          scene.add(inst);
        }
      });
    });
  }

  // ---- real props (Poly Haven CC0 / Sketchfab via Objaverse CC BY 4.0 — see assets/props2/CREDITS.txt) ----
  const instanceGLB = async (file, placements, { shadow = false, tint = null, detail = true } = {}) => {
    try {
      const g = await loadGLB('./assets/props2/' + file); const sc = g.scene; sc.updateMatrixWorld(true);
      const chunks = new Map();
      for (const pl of placements) { const k = Math.floor(pl[0] / 90) + ':' + Math.floor(pl[2] / 90); if (!chunks.has(k)) chunks.set(k, []); chunks.get(k).push(pl); }
      sc.traverse(mesh => {
        if (!mesh.isMesh || !placements.length) return;
        if (mesh.material.alphaTest || mesh.material.transparent) { mesh.material.alphaTest = Math.max(0.35, mesh.material.alphaTest || 0); mesh.material.alphaToCoverage = true; mesh.material.transparent = false; }
        for (const list of chunks.values()) {
          const inst = new THREE.InstancedMesh(mesh.geometry, mesh.material, list.length);
          list.forEach(([x, y, z, ry, s], i) => inst.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3().setScalar(s ?? 1)).multiply(mesh.matrixWorld)));
          inst.computeBoundingSphere();
          inst.castShadow = shadow; inst.receiveShadow = true; if (detail) inst.layers.set(2); scene.add(inst);
        }
      });
    } catch (e) { console.warn('prop failed', file, e); }
  };
  { // hide the old blob hedges, replace with magenta rose bushes + jasmine along the balustrade
    bush.count = 0; bloom.count = 0;
    const roses = [], jas = [], urns = [], benches = [], lifebuoys = [];
    for (let x = -178; x < 178; x += 2.6) { if (Math.abs(x + 81) < 6) continue; (Math.floor(x / 2.6) % 5 === 0 ? jas : roses).push([x + R() * 0.6, 0.06, -51.9 + R() * 0.25, R() * 6.28, 0.8 + R() * 0.35]); }
    for (let x = -171; x < 178; x += 12) if (Math.abs(x + 81) > 6) urns.push([x, 1.43, -52.6, 0, 0.7]);
    for (let x = -165; x < 178; x += 24) if (Math.abs(x + 81) > 8) benches.push([x + 6, 0.06, -50.6, Math.PI, 1]);
    for (let x = -159; x < 178; x += 48) if (Math.abs(x + 81) > 8) lifebuoys.push([x, 0.55, -52.95, Math.PI, 1]);
    await Promise.all([
      instanceGLB('rose_bush_lod.glb', roses), instanceGLB('jasmine_lod.glb', jas), instanceGLB('garden_urn.glb', urns),
      instanceGLB('bench_bin.glb', benches, { shadow: true }), instanceGLB('lifebuoy.glb', lifebuoys),
    ]);
    // café parasols (replace cones) and kerb bollards
    scene.children.filter(o => o.isMesh && o.geometry && o.geometry.type === 'ConeGeometry' && Math.abs(o.position.y - 2.6) < 0.01).forEach(o => scene.remove(o));
    scene.children.filter(o => o.isMesh && o.geometry && o.geometry.type === 'CylinderGeometry' && Math.abs(o.position.y - 1.3) < 0.01 && o.position.z > -23 && o.position.z < -21).forEach(o => scene.remove(o));
    await instanceGLB('cafe_umbrella.glb', [[-33, 0.06, -21.7, 0, 1], [-25, 0.06, -21.6, 0.5, 1], [21, 0.06, -21.6, 0.2, 1], [72, 0.06, -22.0, 0.8, 1]], { shadow: true });
    const bol = []; for (let x = -180; x < 180; x += 5) if (Math.abs(x + 81) > 6) bol.push([x, 0.06, -49.0, 0, 1]);
    await instanceGLB('bollard_concrete.glb', bol);
    for (const [x, , z] of bol) world.solids.push({ x, z, hx: 0.22, hz: 0.22, h: 0.9, small: true });
    for (const [x, , z] of benches) world.solids.push({ x, z, hx: 1.3, hz: 0.45, h: 0.9, small: true });
    // marina boats: sailboats + cruisers among the superyachts
    // sailboats removed: the model's sails read as flat paper triangles
    await instanceGLB('speedboat_cruiser_lod.glb', [[-75, -0.5, -60, -0.2, 1.2], [-88, -0.5, -60, 0.15, 1.2], [-20, -0.5, -60, 0.05, 1.3]], { detail: false });
    await instanceGLB('motorboat_small.glb', [[-70, -0.45, -79, 1.2, 1], [-92, -0.45, -80, -0.9, 1]], { detail: false });
    const cleats = []; for (let z = -56; z > -86; z -= 4) for (const s of [-1, 1]) cleats.push([LAYOUT_PIER_X + s * 4.3, 0.2, z, Math.PI / 2, 1]);
    await instanceGLB('mooring_bollard_lod.glb', cleats);
  }

  // ---- distant hills behind the skyline ----
  const hillGeo = new THREE.PlaneGeometry(2400, 160, 240, 1);
  const hp = hillGeo.attributes.position;
  for (let i = 0; i < hp.count; i++) { const x = hp.getX(i); if (hp.getY(i) > 0) hp.setY(i, 20 + 45 * Math.abs(Math.sin(x * 0.004) * Math.cos(x * 0.0017 + 1)) + 18 * Math.sin(x * 0.013) ** 2 - 80); else hp.setY(i, -80); }
  const hills = new THREE.Mesh(hillGeo, new THREE.MeshBasicMaterial({ color: 0x3a1f45, fog: true }));
  hills.position.set(0, 80, -560); /* replaced by skyline.js mountains */

  return out;
}

export { decoTexture };
