// Afterglow — helicopter finale: grapple up into a hovering champagne-gold helicopter over the marina,
// fly it across the bay and set it down on the Hotel 04 rooftop pad.
//
// Model: "Jet Ranger" by rtulloch (CC BY 4.0, via the Objaverse mirror) — see assets/heli/ATTRIBUTION.txt.
// Rotors are re-pivoted at load time, every material is replaced (champagne gold + ivory, no markings).
//
// Usage: see src/HELI_INTEGRATION.md
//   const heli = createHeli({ THREE, scene, camera, getRig, getPlayer, setPlayerVisible, solids, keys, onLanded, hud });
//   await heli.ready; heli.spawn(-20, 18, -75);
//   per frame:  const heliActive = heli.update(dt);   // true → skip your own on-foot update + camera this frame
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const HELI_URL = new URL('../assets/heli/jetranger.glb', import.meta.url).href;
const DRACO_PATH = 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/';
const PI = Math.PI;

export function createHeli(opts) {
  const { THREE, scene, camera } = opts;
  const keys = opts.keys || {};
  const hud = opts.hud || {};
  const getRig = opts.getRig || (() => null);
  const getPlayer = opts.getPlayer || (() => ({ x: 0, z: 0, y: 0, heading: 0 }));
  const setPlayerVisible = opts.setPlayerVisible || (v => { const r = getRig(); if (r) r.root.visible = v; });
  const solidsList = () => (typeof opts.solids === 'function' ? opts.solids() : opts.solids) || [];

  // ------------------------------------------------------------------ config
  const C = {
    spawn: { x: -20, y: 18, z: -75, heading: 0 },
    pad: { x: 82.5, z: -2.5, y: 44.9, r: 6 },
    hotel: { x: 82.5, z: 2.5 },
    hideAfterLanding: 1.0,          // s after onLanded() — the finale's fade covers it (set false to keep the heli)
    grappleRange: 35,
    bodyR: 3.2,                     // horizontal collision radius (rotor-ish)
    skidR: 1.6,                     // radius used for "what am I standing on"
    maxFwd: 28, maxBack: 10, climb: 8, sink: 7, yawRate: 1.35,
    crashSpeed: 13, crashSink: 9,
    assistR: 25, assistAlt: 20, assistSpeed: 8,     // guided-landing envelope around the pad
    respawn: { x: 82.5, y: 62, z: -50, heading: -PI / 2 },   // hovering north of the hotel, nose toward it
    bounds: { minX: -300, maxX: 300, minZ: -420, maxZ: 260, maxY: 140 },
    waterZ: -53, waterY: -0.35, pierX: -81,
    ...(opts.config || {}),
  };
  const isWater = opts.isWater || ((x, z) => z < C.waterZ && !(Math.abs(x - C.pierX) < 4.2 && z > -86.5));
  const isOnFoot = opts.isOnFoot || (() => true);
  const isAiming = opts.isAiming || (() => false);
  // the neon sign on the south edge of the roof is a real obstacle up there
  const extraSolids = opts.extraSolids || [{ x: C.hotel.x, z: C.hotel.z + 16.1, hx: 9.6, hz: 0.7, h: C.pad.y + 8 }];
  const isHotel = b => Math.abs(b.x - C.hotel.x) < 0.6 && Math.abs(b.z - C.hotel.z) < 0.6;
  const topOf = b => (isHotel(b) ? C.pad.y : b.h);

  // ------------------------------------------------------------------ helpers
  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const clamp01 = v => clamp(v, 0, 1);
  const ease = t => t * t * (3 - 2 * t);
  const damp = (k, dt) => 1 - Math.exp(-k * dt);
  const wrap = a => ((a + PI) % (2 * PI) + 2 * PI) % (2 * PI) - PI;
  const fwdOf = h => V(Math.cos(h), 0, -Math.sin(h));

  // ------------------------------------------------------------------ scene graph
  const group = new THREE.Group(); group.name = 'Helicopter'; group.rotation.order = 'YXZ'; group.visible = false;
  scene.add(group);
  const tilt = new THREE.Group(); group.add(tilt);           // pitch/roll live here so yaw stays clean
  tilt.rotation.order = 'YXZ';
  let mainRotor = null, tailRotor = null, mainBlades = null, tailBlades = null, mainDisc = null, tailDisc = null;
  let mainR = 5.4, tailR = 0.85;
  const DOOR_SIDE = -1;                                       // door on local −X (right side of the cabin)
  const doorLocal = V(DOOR_SIDE * 0.78, 1.05, 0.55);          // door sill
  const anchorLocal = V(DOOR_SIDE * 0.95, 0.12, 0.55);        // grapple hook point on the skid
  const insideLocal = V(DOOR_SIDE * 0.15, 0.55, 0.45);

  const M = {
    champagne: new THREE.MeshPhysicalMaterial({ color: 0xd6b47a, metalness: 0.88, roughness: 0.27, clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 1.1 }),
    ivory: new THREE.MeshPhysicalMaterial({ color: 0xf2e9d8, metalness: 0.08, roughness: 0.32, clearcoat: 0.9, clearcoatRoughness: 0.12 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xffcf7a, metalness: 1, roughness: 0.18, emissive: 0x3a2200, emissiveIntensity: 0.35 }),
    graphite: new THREE.MeshStandardMaterial({ color: 0x2c2a30, metalness: 0.6, roughness: 0.42 }),
    black: new THREE.MeshStandardMaterial({ color: 0x111014, metalness: 0.2, roughness: 0.6 }),
    leather: new THREE.MeshStandardMaterial({ color: 0xe6d6bd, metalness: 0, roughness: 0.7 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x2a2030, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.5, depthWrite: false, clearcoat: 1, envMapIntensity: 1.4 }),
  };
  const MAT_MAP = {
    'CD-METAL_OWHITE1': 'champagne', 'DarkBlue': 'ivory', 'SteelBlue': 'gold', 'SkyBlue': 'gold',
    'CD-METRF_LTGRAY1': 'graphite', 'CD-METAL_BLACK1': 'graphite', 'CD-MATTE_BLACK1': 'black',
    'CD-GLASS_MDGRAY1': 'glass', 'material': 'leather', 'edge_color000255': 'ivory',
  };

  function discTexture(blades) {
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    const cx = 128;
    const rg = g.createRadialGradient(cx, cx, 0, cx, cx, 128);
    rg.addColorStop(0, 'rgba(255,255,255,0)'); rg.addColorStop(0.12, 'rgba(40,36,44,0.55)'); rg.addColorStop(0.2, 'rgba(60,55,62,0.16)');
    rg.addColorStop(0.9, 'rgba(70,64,70,0.2)'); rg.addColorStop(0.97, 'rgba(255,220,160,0.35)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg; g.fillRect(0, 0, 256, 256);
    for (let b = 0; b < blades; b++) {               // two soft motion-blurred blade ghosts
      const a0 = b * 2 * PI / blades;
      for (let i = 0; i < 14; i++) {
        g.beginPath(); g.moveTo(cx, cx); g.arc(cx, cx, 126, a0 - i * 0.045, a0 - (i + 1) * 0.045, true); g.closePath();
        g.fillStyle = `rgba(30,28,34,${0.22 * (1 - i / 14)})`; g.fill();
      }
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  function glowTexture(stops) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32); stops.forEach(([o, col]) => rg.addColorStop(o, col));
    g.fillStyle = rg; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
  }
  const glowTex = glowTexture([[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.6)'], [1, 'rgba(255,255,255,0)']]);
  const makeGlow = (color, size) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    s.scale.setScalar(size); return s;
  };

  function buildFromGLTF(root) {
    root.updateMatrixWorld(true);
    const items = [];
    const all = new THREE.Box3();
    root.traverse(o => {
      if (!o.isMesh || o.isInstancedMesh) return;
      const box = new THREE.Box3().setFromObject(o);
      if (box.isEmpty()) return;
      all.union(box);
      items.push({ o, box, mat: [].concat(o.material)[0]?.name || '' });
    });
    // classify (source units are inches; Y up, nose toward +Z)
    const bucketOf = ({ box }) => {
      const c = box.getCenter(V());
      if (box.min.y >= 113 || (box.min.y >= 104 && box.max.x - box.min.x > 20)) return 'main';   // hub + blades, not the mast
      if (box.min.x >= 6.9 && c.z < -300 && c.y > 40 && c.y < 100) return 'tail';
      return 'body';
    };
    const ub = { main: new THREE.Box3(), tail: new THREE.Box3() };
    items.forEach(it => { it.bucket = bucketOf(it); if (ub[it.bucket]) ub[it.bucket].union(it.box); });
    debugItems = items.filter(it => it.box.max.y > 105).map(it => [it.bucket, it.mat, ...it.box.min.toArray(), ...it.box.max.toArray()].map(v => typeof v === 'number' ? +v.toFixed(1) : v));
    const mainPivot = ub.main.isEmpty() ? V(0, 118, -113) : V((ub.main.min.x + ub.main.max.x) / 2, ub.main.min.y + 2, (ub.main.min.z + ub.main.max.z) / 2);
    // the main hub is the mesh straddling the mast — use its centre for exact xz
    const hub = items.find(it => it.bucket === 'main' && it.box.min.x < 0 && it.box.max.x > 0 && it.box.max.x - it.box.min.x < 40);
    if (hub) { const hc = hub.box.getCenter(V()); mainPivot.x = hc.x; mainPivot.z = hc.z; }
    const tailPivot = ub.tail.isEmpty() ? V(8, 68, -338) : ub.tail.getCenter(V());
    // merge per bucket + material
    const groups = new Map();
    for (const it of items) {
      const key = it.bucket + '|' + (MAT_MAP[it.mat] || 'champagne');
      let g = it.o.geometry.clone();
      g = g.index ? g.toNonIndexed() : g;
      for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal') g.deleteAttribute(n);
      if (!g.attributes.normal) g.computeVertexNormals();
      g.applyMatrix4(it.o.matrixWorld);
      if (it.bucket === 'main') g.translate(-mainPivot.x, -mainPivot.y, -mainPivot.z);
      if (it.bucket === 'tail') g.translate(-tailPivot.x, -tailPivot.y, -tailPivot.z);
      (groups.get(key) || groups.set(key, []).get(key)).push(g);
    }
    const S = 0.0254 * 1.08;
    const model = new THREE.Group();
    model.scale.setScalar(S);
    model.position.set(-mainPivot.x * S, -all.min.y * S, -mainPivot.z * S);
    mainRotor = new THREE.Group(); mainRotor.position.copy(mainPivot); model.add(mainRotor);
    tailRotor = new THREE.Group(); tailRotor.position.copy(tailPivot); model.add(tailRotor);
    mainBlades = new THREE.Group(); mainRotor.add(mainBlades);
    tailBlades = new THREE.Group(); tailRotor.add(tailBlades);
    for (const [key, geos] of groups) {
      const [bucket, m] = key.split('|');
      const mesh = new THREE.Mesh(mergeGeometries(geos, false), M[m]);
      mesh.castShadow = m !== 'glass'; mesh.receiveShadow = true;
      if (m === 'glass') mesh.renderOrder = 2;
      (bucket === 'main' ? mainBlades : bucket === 'tail' ? tailBlades : model).add(mesh);
    }
    // radii (source units) for the blur discs
    if (!ub.main.isEmpty()) mainR = Math.max(ub.main.max.x - mainPivot.x, mainPivot.x - ub.main.min.x, ub.main.max.z - mainPivot.z, mainPivot.z - ub.main.min.z) * 1.0;
    else mainR = 200;
    tailR = ub.tail.isEmpty() ? 30 : Math.max(ub.tail.max.y - ub.tail.min.y, ub.tail.max.z - ub.tail.min.z) / 2;
    tilt.add(model);
    return { S, mainPivot, tailPivot, all };
  }

  function buildFallback() {      // used only if the GLB fails to load
    const model = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(1.2, 24, 16), M.champagne); body.scale.set(1, 0.95, 1.9); body.position.set(0, 1.5, 0.6); model.add(body);
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.35, 5.5, 12), M.ivory); boom.rotation.x = PI / 2; boom.position.set(0, 1.8, -3.6); model.add(boom);
    for (const s of [-1, 1]) { const sk = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.2, 8), M.champagne); sk.rotation.x = PI / 2; sk.position.set(s * 0.9, 0.05, 0.6); model.add(sk); }
    mainRotor = new THREE.Group(); mainRotor.position.set(0, 2.85, 0); model.add(mainRotor);
    mainBlades = new THREE.Group(); mainRotor.add(mainBlades);
    const bl = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.05, 0.3), M.graphite); mainBlades.add(bl);
    tailRotor = new THREE.Group(); tailRotor.position.set(0.25, 2.1, -6.2); model.add(tailRotor);
    tailBlades = new THREE.Group(); tailRotor.add(tailBlades);
    tailBlades.add(new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.6, 0.12), M.graphite));
    mainR = 5.3; tailR = 0.8;
    tilt.add(model);
    return { S: 1 };
  }

  function addDiscsAndLights(S) {
    mainDisc = new THREE.Mesh(new THREE.CircleGeometry(mainR, 64), new THREE.MeshBasicMaterial({ map: discTexture(2), transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0 }));
    mainDisc.rotation.x = -PI / 2; mainDisc.renderOrder = 3; mainRotor.add(mainDisc);
    tailDisc = new THREE.Mesh(new THREE.CircleGeometry(tailR, 32), new THREE.MeshBasicMaterial({ map: discTexture(2), transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0 }));
    tailDisc.rotation.y = PI / 2; tailDisc.renderOrder = 3; tailRotor.add(tailDisc);
    // nav lights in heli-local metres
    const box = new THREE.Box3().setFromObject(tilt); const inv = new THREE.Matrix4().copy(group.matrixWorld).invert(); box.applyMatrix4(inv);
    lights.red = makeGlow(0xff3040, 0.7); lights.red.position.set(0.95, 1.75, -4.1); tilt.add(lights.red);          // left (+X)
    lights.green = makeGlow(0x40ff80, 0.7); lights.green.position.set(-0.95, 1.75, -4.1); tilt.add(lights.green);   // right (−X)
    lights.strobe = makeGlow(0xffffff, 1.6); lights.strobe.position.set(0, Math.max(2.4, box.max.y - 0.6), box.min.z + 0.4); tilt.add(lights.strobe);
    lights.beacon = makeGlow(0xff4050, 1.1); lights.beacon.position.set(0, 2.55, -1.2); tilt.add(lights.beacon);
    lights.cabin = new THREE.PointLight(0xffd9a0, 1.2, 4, 2); lights.cabin.position.set(0, 1.4, 0.8); /* cabin light not added (shader cost) */
    lights.search = new THREE.SpotLight(0xfff0dc, 0, 90, 0.32, 0.6, 1.2); lights.search.position.set(0, 0.5, 2.6); /* search spot not added (shader cost) */
    lights.search.target.position.set(0, -14, 20); 
  }
  const lights = {};
  let debugItems = [];

  // ------------------------------------------------------------------ rooftop pad marker
  const pad = new THREE.Group(); pad.visible = false; scene.add(pad);
  {
    const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
    g.translate(256, 256);
    g.strokeStyle = 'rgba(255,214,140,1)'; g.lineWidth = 14; g.beginPath(); g.arc(0, 0, 232, 0, 2 * PI); g.stroke();
    g.setLineDash([22, 18]); g.lineWidth = 6; g.beginPath(); g.arc(0, 0, 196, 0, 2 * PI); g.stroke(); g.setLineDash([]);
    g.fillStyle = 'rgba(255,214,140,0.95)'; g.font = '600 230px "Playfair Display", Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('H', 0, 12);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.Mesh(new THREE.CircleGeometry(C.pad.r * 1.3, 64), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, color: new THREE.Color(1.6, 1.3, 0.9), toneMapped: false }));
    face.rotation.x = -PI / 2; face.position.y = 0.04; pad.add(face);
    const pulse = new THREE.Mesh(new THREE.RingGeometry(C.pad.r * 1.28, C.pad.r * 1.36, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.6, 0.9), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }));
    pulse.rotation.x = -PI / 2; pulse.position.y = 0.06; pad.add(pulse); pad.userData.pulse = pulse;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(C.pad.r * 0.7, C.pad.r, 60, 40, 1, true), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 }, uA: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform float uTime; uniform float uA; varying vec2 vUv; void main(){ float a=pow(1.0-vUv.y,2.2)*0.16; a*=0.8+0.2*sin(vUv.y*30.0-uTime*3.0); gl_FragColor=vec4(vec3(1.0,0.78,0.45)*a*uA, a*uA); }',
    }));
    beam.position.y = 30; pad.add(beam); pad.userData.beam = beam;
    pad.position.set(C.pad.x, C.pad.y, C.pad.z);
  }

  // ------------------------------------------------------------------ grapple props
  const launcher = new THREE.Group(); launcher.visible = false; scene.add(launcher);
  {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.07, 0.2), M.gold); launcher.add(body);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.16, 12), M.gold); barrel.rotation.x = PI / 2; barrel.position.set(0, 0.015, 0.16); launcher.add(barrel);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 6, 18), M.ivory); ring.position.set(0, 0.015, 0.24); launcher.add(ring);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.09, 0.045), M.ivory); grip.position.set(0, -0.06, -0.04); grip.rotation.x = 0.3; launcher.add(grip);
  }
  const hook = new THREE.Group(); hook.visible = false; scene.add(hook);
  {
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.18, 10), M.gold); tip.rotation.x = PI / 2; tip.position.z = 0.09; hook.add(tip);
    for (let i = 0; i < 3; i++) { const claw = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.012, 6, 12, PI * 0.8), M.gold); claw.rotation.set(0, 0, i * 2 * PI / 3); claw.position.z = -0.02; hook.add(claw); }
  }
  const lineMat = new THREE.MeshStandardMaterial({ color: 0xffe2a8, metalness: 0.7, roughness: 0.3, emissive: 0x6a4410, emissiveIntensity: 0.6 });
  let lineMesh = null;
  function drawLine(a, b, sag) {
    const mid = a.clone().lerp(b, 0.5); mid.y -= sag;
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
    const geo = new THREE.TubeGeometry(curve, 24, 0.014, 5, false);
    if (!lineMesh) { lineMesh = new THREE.Mesh(geo, lineMat); scene.add(lineMesh); } else { lineMesh.geometry.dispose(); lineMesh.geometry = geo; }
    lineMesh.visible = true;
  }
  const hideLine = () => { if (lineMesh) lineMesh.visible = false; };

  // ------------------------------------------------------------------ downwash: mist particles + ripple ring
  const NP = 260;
  const pPos = new Float32Array(NP * 3), pVel = new Float32Array(NP * 3), pLife = new Float32Array(NP), pMax = new Float32Array(NP).fill(1), pA = new Float32Array(NP), pS = new Float32Array(NP);
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3)); pGeo.setAttribute('aA', new THREE.BufferAttribute(pA, 1)); pGeo.setAttribute('aS', new THREE.BufferAttribute(pS, 1));
  const pMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uColor: { value: new THREE.Color(0.86, 0.9, 1.0) } },
    vertexShader: 'attribute float aA; attribute float aS; varying float vA; void main(){ vA=aA; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=aS*(420.0/-mv.z); gl_Position=projectionMatrix*mv; }',
    fragmentShader: 'uniform vec3 uColor; varying float vA; void main(){ vec2 d=gl_PointCoord-0.5; float r=length(d); if(r>0.5) discard; float a=smoothstep(0.5,0.0,r)*vA; gl_FragColor=vec4(uColor, a); }',
  });
  const mist = new THREE.Points(pGeo, pMat); mist.frustumCulled = false; scene.add(mist);
  for (let i = 0; i < NP; i++) pLife[i] = 99;
  const ripple = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.translate(128, 128);
    for (let i = 0; i < 7; i++) {
      const r = 30 + i * 14; g.strokeStyle = `rgba(255,255,255,${0.5 - i * 0.06})`; g.lineWidth = 3 + (i % 2) * 2; g.beginPath();
      for (let a = 0; a <= 2 * PI + 0.01; a += 0.05) { const rr = r + Math.sin(a * 9 + i * 1.7) * 3 + Math.sin(a * 23 + i) * 1.5; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    const m = new THREE.Mesh(new THREE.CircleGeometry(10, 48), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0, blending: THREE.AdditiveBlending, color: 0xcfd8ff }));
    m.rotation.x = -PI / 2; scene.add(m); return m;
  })();
  let emitAcc = 0;
  function updateDownwash(dt, surfaceY, alt, water) {
    const s = clamp01(1 - alt / 20) * rpm;
    pMat.uniforms.uColor.value.set(water ? 0xdbe6ff : 0xe8d2b8);
    emitAcc += s * (water ? 170 : 110) * dt;
    let i = 0;
    while (emitAcc >= 1) {
      emitAcc -= 1;
      while (i < NP && pLife[i] < pMax[i]) i++;
      if (i >= NP) { emitAcc = 0; break; }
      const a = Math.random() * 2 * PI, r = 1.2 + Math.random() * 2.6, sp = (6 + Math.random() * 9) * (0.5 + s);
      pPos[i * 3] = pos.x + Math.cos(a) * r; pPos[i * 3 + 1] = surfaceY + 0.15; pPos[i * 3 + 2] = pos.z + Math.sin(a) * r;
      pVel[i * 3] = Math.cos(a) * sp; pVel[i * 3 + 1] = 0.5 + Math.random() * (water ? 2.2 : 1.2); pVel[i * 3 + 2] = Math.sin(a) * sp;
      pLife[i] = 0; pMax[i] = 0.9 + Math.random() * 0.9;
    }
    const dr = Math.exp(-1.5 * dt);
    for (let k = 0; k < NP; k++) {
      if (pLife[k] >= pMax[k]) { pA[k] = 0; continue; }
      pLife[k] += dt;
      pVel[k * 3] *= dr; pVel[k * 3 + 2] *= dr; pVel[k * 3 + 1] = pVel[k * 3 + 1] * dr - 1.2 * dt;
      pPos[k * 3] += pVel[k * 3] * dt; pPos[k * 3 + 1] = Math.max(surfaceY + 0.05, pPos[k * 3 + 1] + pVel[k * 3 + 1] * dt); pPos[k * 3 + 2] += pVel[k * 3 + 2] * dt;
      const t = pLife[k] / pMax[k];
      pA[k] = Math.sin(t * PI) * 0.32; pS[k] = 1.0 + t * 2.4;
    }
    pGeo.attributes.position.needsUpdate = true; pGeo.attributes.aA.needsUpdate = true; pGeo.attributes.aS.needsUpdate = true;
    ripple.visible = s > 0.01;
    ripple.position.set(pos.x, surfaceY + 0.06, pos.z);
    ripple.rotation.z += dt * 1.4;
    ripple.scale.setScalar(0.7 + s * 0.5 + Math.sin(clock * 6) * 0.03);
    ripple.material.opacity = s * (water ? 0.42 : 0.22);
  }

  // ------------------------------------------------------------------ DOM: prompt, flight readout, fade
  const prompt = document.createElement('div');
  prompt.className = 'interaction hud heli-prompt';
  prompt.style.bottom = '150px';
  prompt.innerHTML = '<kbd>G</kbd><span>GRAPPLE</span>';
  document.body.appendChild(prompt);
  const readout = document.createElement('div');
  readout.className = 'hud heli-readout';
  Object.assign(readout.style, { position: 'fixed', zIndex: 6, left: '50%', bottom: '96px', textAlign: 'center', lineHeight: '1.7', transform: 'translateX(-50%)', padding: '9px 16px', background: 'rgba(24,12,34,.62)', border: '1px solid rgba(255,223,154,.38)', color: '#ffe7b8', font: "600 12px 'DM Sans', system-ui, sans-serif", letterSpacing: '.18em', whiteSpace: 'nowrap', opacity: 0, transition: 'opacity .4s', pointerEvents: 'none', backdropFilter: 'blur(8px)' });
  document.body.appendChild(readout);
  const fade = document.createElement('div');
  Object.assign(fade.style, { position: 'fixed', inset: 0, zIndex: 11, background: '#0b0412', opacity: 0, transition: 'opacity .55s ease', pointerEvents: 'none' });
  document.body.appendChild(fade);
  const cinematic = on => document.body.classList.toggle('cinematic', on);

  // ------------------------------------------------------------------ audio (WebAudio rotor)
  let ac = opts.audioCtx || null, aOut = null, aMaster = null, aLfo = null, aWhine = null, muted = false;
  function initAudio() {
    if (aMaster) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      aOut = opts.audioOut || ac.destination;
      aMaster = ac.createGain(); aMaster.gain.value = 0; aMaster.connect(aOut);
      const buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = buf.getChannelData(0);
      let last = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.04 * w) / 1.04; d[i] = last * 3.2 + w * 0.15; }
      const noise = ac.createBufferSource(); noise.buffer = buf; noise.loop = true;
      const bp = ac.createBiquadFilter(); bp.type = 'lowpass'; bp.frequency.value = 520; bp.Q.value = 0.8;
      const chop = ac.createGain(); chop.gain.value = 0.55;
      aLfo = ac.createOscillator(); aLfo.type = 'sawtooth'; aLfo.frequency.value = 12;
      const lfoAmt = ac.createGain(); lfoAmt.gain.value = 0.5; aLfo.connect(lfoAmt); lfoAmt.connect(chop.gain);
      noise.connect(bp); bp.connect(chop); chop.connect(aMaster);
      const thump = ac.createOscillator(); thump.type = 'sine'; thump.frequency.value = 48;
      const thG = ac.createGain(); thG.gain.value = 0.25; const thL = ac.createGain(); thL.gain.value = 0.25; aLfo.connect(thL); thL.connect(thG.gain);
      thump.connect(thG); thG.connect(aMaster);
      aWhine = ac.createOscillator(); aWhine.type = 'triangle'; aWhine.frequency.value = 900;
      const wG = ac.createGain(); wG.gain.value = 0.018; aWhine.connect(wG); wG.connect(aMaster);
      noise.start(); aLfo.start(); thump.start(); aWhine.start();
    } catch (e) { aMaster = null; }
  }
  function sfx(kind) {
    if (!aMaster || muted) return;
    const t = ac.currentTime, g = ac.createGain(); g.connect(aOut);
    if (kind === 'fire') {
      const o = ac.createOscillator(); o.type = 'square'; o.frequency.setValueAtTime(900, t); o.frequency.exponentialRampToValueAtTime(140, t + 0.18);
      g.gain.setValueAtTime(0.09, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22); o.connect(g); o.start(t); o.stop(t + 0.25);
    } else if (kind === 'clack') {
      const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(2400, t); o.frequency.exponentialRampToValueAtTime(600, t + 0.06);
      g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12); o.connect(g); o.start(t); o.stop(t + 0.15);
    } else if (kind === 'reel') {
      const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(180, t); o.frequency.linearRampToValueAtTime(420, t + 2);
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
      g.gain.setValueAtTime(0.0, t); g.gain.linearRampToValueAtTime(0.035, t + 0.2); g.gain.linearRampToValueAtTime(0.0, t + 2.1); o.connect(lp); lp.connect(g); o.start(t); o.stop(t + 2.2);
    }
  }
  function updateAudio() {
    if (!aMaster) return;
    if (ac.state === 'suspended') ac.resume?.();
    const dist = camera.position.distanceTo(pos);
    const vol = muted || !group.visible ? 0 : rpm * clamp01(1 - (dist - 14) / 140) * (active() ? 0.5 : 0.38);
    aMaster.gain.setTargetAtTime(vol, ac.currentTime, 0.12);
    aLfo.frequency.setTargetAtTime(2 + rpm * 11 + (state === 'flying' ? Math.hypot(vel.x, vel.z) * 0.04 : 0), ac.currentTime, 0.2);
    aWhine.frequency.setTargetAtTime(380 + rpm * 640, ac.currentTime, 0.3);
  }

  // ------------------------------------------------------------------ state
  let state = 'idle', ready = false, enabled = true, clock = 0, rpm = 1, rotorA = 0, tailA = 0;
  const pos = V(C.spawn.x, C.spawn.y, C.spawn.z), vel = V();
  let heading = C.spawn.heading, yawRate = 0, pitch = 0, roll = 0;
  let hoverBase = V().copy(pos), spawnHeading = heading;
  let grappleReq = false, phaseT = 0, released = false, hideTimer = null;
  let respawnT = -1, warnT = 0, boundsWarned = false, landedCalled = false;
  let camYawOff = 0, camPitchOff = 0, mouseIdle = 9;
  const camLook = V(), camInit = { done: false };
  const G = { start: V(), herPos: V(), anchor: V(), muzzle: V(), hookT: 0, hitT: 0, flight: 0.5, startHeading: 0, launched: false, hit: false };
  const active = () => ['grapple', 'boarding', 'flying', 'landing'].includes(state) || (state === 'landed' && !released);

  // input listeners (scoped: G only matters near the heli)
  const onKey = e => {
    initAudio();
    if (e.code === 'KeyG' && !e.repeat) grappleReq = true;
  };
  const onDown = e => { initAudio(); if (e.button === 0 && state === 'idle' && isAiming()) grappleReq = true; };
  const onMove = e => {
    if (!document.pointerLockElement || !(state === 'flying' || state === 'landing')) return;
    camYawOff = clamp(camYawOff - e.movementX * 0.003, -PI, PI); camPitchOff = clamp(camPitchOff + e.movementY * 0.002, -0.35, 0.5); mouseIdle = 0;
  };
  addEventListener('keydown', onKey); addEventListener('pointerdown', onDown); addEventListener('mousemove', onMove);

  // ------------------------------------------------------------------ load
  const readyP = (async () => {
    try {
      const L = new GLTFLoader(); const d = new DRACOLoader(); d.setDecoderPath(DRACO_PATH); L.setDRACOLoader(d);
      const gltf = await L.loadAsync(HELI_URL);
      buildFromGLTF(gltf.scene);
    } catch (e) { console.warn('[heli] model failed, using fallback', e); buildFallback(); }
    group.updateMatrixWorld(true);
    addDiscsAndLights();
    ready = true;
    place();
  })();

  // ------------------------------------------------------------------ collision helpers
  function allSolids() { return extraSolids.length ? solidsList().concat(extraSolids) : solidsList(); }
  function floorAt(x, z, r) {
    let f = isWater(x, z) ? C.waterY : 0, water = isWater(x, z), roof = false;
    for (const b of allSolids()) if (Math.abs(x - b.x) < b.hx + r && Math.abs(z - b.z) < b.hz + r) { const t = topOf(b); if (t > f) { f = t; water = false; roof = isHotel(b) || roof; } }
    return { y: f, water, roof };
  }
  function hitsSolid(x, z, y) {
    for (const b of allSolids()) if (Math.abs(x - b.x) < b.hx + C.bodyR && Math.abs(z - b.z) < b.hz + C.bodyR && y < topOf(b) - 0.05) return b;
    return null;
  }

  // ------------------------------------------------------------------ rig helpers
  const tmpQ = new THREE.Quaternion(), tmpQ2 = new THREE.Quaternion(), tmpA = V(), tmpB = V(), tmpC = V();
  function bones(rig) {
    if (!rig) return {};
    if (!rig.__heliBones) rig.__heliBones = { ua: rig.root.getObjectByName('Bip01_R_UpperArm'), hand: rig.root.getObjectByName('Bip01_R_Hand') };
    return rig.__heliBones;
  }
  function aimArm(rig, target, w) {
    const { ua, hand } = bones(rig);
    if (!ua || !hand || w <= 0) return;
    rig.root.updateMatrixWorld(true);
    ua.getWorldPosition(tmpA); hand.getWorldPosition(tmpB);
    const cur = tmpB.sub(tmpA).normalize(), want = tmpC.copy(target).sub(tmpA).normalize();
    tmpQ.setFromUnitVectors(cur, want); tmpQ.slerp(new THREE.Quaternion(), 1 - w);
    ua.getWorldQuaternion(tmpQ2); tmpQ2.premultiply(tmpQ);
    const pq = new THREE.Quaternion(); ua.parent.getWorldQuaternion(pq);
    ua.quaternion.copy(pq.invert().multiply(tmpQ2));
    ua.updateMatrixWorld(true);
  }
  function handPos(rig, out) {
    const { hand } = bones(rig);
    if (hand) { rig.root.updateMatrixWorld(true); return hand.getWorldPosition(out); }
    return out.set(rig.root.position.x, rig.root.position.y + 1.4, rig.root.position.z);
  }
  function placeRig(rig, p, h) { rig.root.position.copy(p); rig.root.rotation.set(0, h + PI / 2, 0); }
  const toWorld = (local, out = V()) => { group.updateMatrixWorld(true); return out.copy(local).applyMatrix4(tilt.matrixWorld); };

  // ------------------------------------------------------------------ placement / rotors / lights
  function place() {
    group.position.copy(pos);
    group.rotation.set(0, heading + PI / 2, 0);
    tilt.rotation.set(pitch, 0, roll);
    if (!ready) return;
    mainRotor.rotation.y = rotorA;
    tailRotor.rotation.x = tailA;
    const blur = clamp01((rpm - 0.55) / 0.3);
    mainBlades.visible = blur < 0.98; tailBlades.visible = blur < 0.98;
    mainDisc.material.opacity = blur * 0.85; tailDisc.material.opacity = blur * 0.8;
    mainDisc.visible = tailDisc.visible = blur > 0.01;
    const on = rpm > 0.2;
    lights.red.visible = lights.green.visible = on;
    lights.strobe.visible = on && (clock * 1.1) % 1 < 0.06;
    lights.beacon.visible = on && (clock * 1.3 + 0.4) % 1 < 0.12;
    lights.search.intensity = (state === 'flying' || state === 'landing') ? 70 : state === 'idle' || state === 'grapple' ? 35 : 0;
  }

  // ------------------------------------------------------------------ camera helpers
  function setCam(desired, look, rate, dt, fov) {
    for (const b of allSolids()) {      // keep the camera out of buildings
      if (Math.abs(desired.x - b.x) < b.hx + 0.8 && Math.abs(desired.z - b.z) < b.hz + 0.8 && desired.y < topOf(b) + 1.5) desired.y = topOf(b) + 1.5;
    }
    const fl = floorAt(desired.x, desired.z, 0).y; if (desired.y < fl + 0.8) desired.y = fl + 0.8;
    if (!camInit.done) { camera.position.copy(desired); camLook.copy(look); camInit.done = true; }
    camera.position.lerp(desired, rate >= 1 ? 1 : damp(rate, dt));
    camLook.lerp(look, rate >= 1 ? 1 : damp(rate * 1.4, dt));
    camera.lookAt(camLook);
    if (fov) { camera.fov += (fov - camera.fov) * damp(3, dt); camera.updateProjectionMatrix(); }
  }

  // ------------------------------------------------------------------ phases
  function startGrapple() {
    const rig = getRig(), P = getPlayer();
    state = 'grapple'; phaseT = 0; grappleReq = false; released = false; landedCalled = false; camInit.done = false;
    camera.position && camLook.copy(V(P.x, (P.y || 0) + 1.6, P.z));
    camInit.done = true;
    G.start.set(P.x, P.y || 0, P.z); G.herPos.copy(G.start); G.startHeading = P.heading || 0; G.launched = false; G.hit = false;
    prompt.classList.remove('show');
    if (document.pointerLockElement) document.exitPointerLock?.();
    opts.onStart?.();
    hud.subtitle?.('Hold on tight.', 2.2);
    if (rig) setPlayerVisible(true);
  }

  function updateIdle(dt) {
    pos.set(hoverBase.x + Math.sin(clock * 0.35) * 0.6, hoverBase.y + Math.sin(clock * 0.9) * 0.35, hoverBase.z + Math.cos(clock * 0.27) * 0.5);
    heading = spawnHeading + Math.sin(clock * 0.2) * 0.06;
    pitch = Math.sin(clock * 0.7) * 0.015; roll = Math.sin(clock * 0.5) * 0.02;
    rpm += (1 - rpm) * damp(1, dt);
    const P = getPlayer();
    const d = Math.hypot(pos.x - P.x, pos.y - ((P.y || 0) + 1.2), pos.z - P.z);
    const inRange = enabled && ready && isOnFoot() && d < C.grappleRange;
    prompt.classList.toggle('show', inRange && !document.body.classList.contains('cinematic'));
    if (grappleReq) {
      grappleReq = false;
      if (inRange) startGrapple();
      else if (enabled && isOnFoot() && d < C.grappleRange * 1.8) hud.toast?.('Get a little closer to the helicopter');
    }
    return false;
  }

  function updateGrapple(dt) {
    phaseT += dt;
    const t = phaseT, rig = getRig();
    // the pilot-less heli eases down a little to meet her
    const targetY = Math.max(13, G.start.y + 12.5);
    hoverBase.y += (targetY - hoverBase.y) * damp(0.8, dt);
    pos.set(hoverBase.x + Math.sin(clock * 0.35) * 0.3, hoverBase.y + Math.sin(clock * 0.9) * 0.2, hoverBase.z);
    heading += (spawnHeading - heading) * damp(1, dt); pitch *= 0.95; roll *= 0.95;
    place();
    const anchor = toWorld(anchorLocal, G.anchor);
    const toH = Math.atan2(-(anchor.z - G.start.z), anchor.x - G.start.x);
    const reelStart = 0.4 + G.flight + 0.3, reelDur = 2.3;
    let herH = G.startHeading + wrap(toH - G.startHeading) * ease(clamp01(t / 0.35));
    if (rig) {
      if (t < reelStart) G.herPos.copy(G.start);
      else {
        const k = ease(clamp01((t - reelStart) / reelDur));
        const hang = anchor.clone().add(V(0, -2.05, 0));
        G.herPos.lerpVectors(G.start, hang, k);
        G.herPos.x += Math.sin(t * 3.1) * 0.08 * Math.sin(k * PI); G.herPos.z += Math.cos(t * 2.3) * 0.06 * Math.sin(k * PI);
      }
      placeRig(rig, G.herPos, herH);
      rig.update ? rig.update(dt, 0) : null;
      aimArm(rig, anchor, ease(clamp01(t / 0.35)));
      // launcher in her hand, pointing at the anchor
      const hp = handPos(rig, V());
      launcher.visible = true; launcher.position.copy(hp); launcher.lookAt(anchor);
      G.muzzle.copy(hp).add(anchor.clone().sub(hp).normalize().multiplyScalar(0.24));
    } else G.muzzle.set(G.start.x, 1.4, G.start.z);
    if (t >= 0.4 && !G.launched) { G.launched = true; G.flight = clamp(G.muzzle.distanceTo(anchor) / 70, 0.18, 0.6); sfx('fire'); }
    if (G.launched) {
      const k = clamp01((t - 0.4) / G.flight);
      hook.visible = true;
      hook.position.lerpVectors(G.muzzle, anchor, k);
      hook.lookAt(anchor.x + (anchor.x - G.muzzle.x), anchor.y + (anchor.y - G.muzzle.y), anchor.z + (anchor.z - G.muzzle.z));
      drawLine(G.muzzle, hook.position, (1 - k) * 1.2 + (k >= 1 && t < reelStart ? 0.25 : 0.04));
      if (k >= 1 && !G.hit) { G.hit = true; sfx('clack'); sfx('reel'); }
    }
    // camera: over her shoulder looking up at the heli, then rising with her
    const d = V(anchor.x - G.herPos.x, 0, anchor.z - G.herPos.z).normalize();
    const right = V(-d.z, 0, d.x);
    const rise = clamp01((t - reelStart) / reelDur);
    const desired = G.herPos.clone().addScaledVector(d, -4.2 - rise * 3).addScaledVector(right, 1.3).add(V(0, 1.2 + rise * 0.8, 0));
    const look = G.herPos.clone().add(V(0, 1.6, 0)).lerp(anchor, 0.55 - rise * 0.3);
    setCam(desired, look, 4, dt, 50);
    if (t > reelStart + reelDur) { state = 'boarding'; phaseT = 0; cinematic(true); }
    return true;
  }

  function updateBoarding(dt) {
    phaseT += dt;
    const t = phaseT, rig = getRig();
    pos.set(hoverBase.x, hoverBase.y + Math.sin(clock * 0.9) * 0.15, hoverBase.z);
    place();
    const anchor = toWorld(anchorLocal, V()), door = toWorld(doorLocal, V()), inside = toWorld(insideLocal, V());
    if (rig) {
      const hang = anchor.clone().add(V(0, -2.05, 0));
      const sill = door.clone().add(V(0, -0.95, 0)).add(fwdOf(heading).multiplyScalar(0));
      let p;
      if (t < 1.1) p = hang.clone().lerp(sill.clone().add(V(0, 0.0, 0)), ease(t / 1.1));
      else p = sill.clone().lerp(inside.clone().add(V(0, -0.55, 0)), ease(clamp01((t - 1.1) / 0.9)));
      const inward = Math.atan2(-(inside.z - door.z), inside.x - door.x);
      placeRig(rig, p, inward);
      rig.update ? rig.update(dt, t > 1.1 ? 1.2 : 0) : null;
      if (t < 1.0) aimArm(rig, anchor.clone().add(V(0, 0.4, 0)), 1 - t);
      const hp = handPos(rig, V());
      launcher.visible = t < 0.8; launcher.position.copy(hp); launcher.lookAt(anchor);
      if (t < 0.8) { hook.position.copy(anchor); drawLine(hp, anchor, 0.02); } else { hideLine(); hook.visible = false; }
      if (t > 1.9 && rig.root.visible) setPlayerVisible(false);
    } else { hideLine(); hook.visible = false; launcher.visible = false; }
    // cinematic side shot of the door
    const out = V(Math.sin(heading + PI / 2) * DOOR_SIDE, 0, Math.cos(heading + PI / 2) * DOOR_SIDE);   // world dir of local −X
    const sideDir = toWorld(V(DOOR_SIDE, 0, 0)).sub(toWorld(V(0, 0, 0))).normalize();
    out.copy(sideDir);
    const desired = door.clone().addScaledVector(out, 8.5).addScaledVector(fwdOf(heading), 3.5).add(V(0, -0.8, 0));
    setCam(desired, door.clone().add(V(0, -0.6, 0)), 3, dt, 44);
    if (t > 2.6) {
      state = 'flying'; phaseT = 0; cinematic(false); launcher.visible = false; hideLine(); hook.visible = false;
      vel.set(0, 0, 0); pad.visible = true; camYawOff = 0;
      hud.setObjective?.('Fly to Hotel 04', 'Set her down gently on the glowing rooftop pad.');
      hud.toast?.('W/S fly · A/D turn · SPACE up · SHIFT or Q down');
    }
    return true;
  }

  function startRespawn(msg) {
    if (respawnT >= 0) return;
    respawnT = 0; fade.style.opacity = 1; hud.toast?.(msg);
  }
  function updateRespawn(dt) {
    respawnT += dt;
    if (respawnT > 0.65 && respawnT - dt <= 0.65) {
      pos.set(C.respawn.x, C.respawn.y, C.respawn.z); vel.set(0, 0, 0); heading = C.respawn.heading; yawRate = 0; pitch = roll = 0; rpm = 1;
      state = 'flying'; camInit.done = false;
    }
    if (respawnT > 0.9) fade.style.opacity = 0;
    if (respawnT > 1.6) respawnT = -1;
  }

  function fly(dt, landing) {
    const fwdIn = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    const turn = (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0);
    const up = !!keys.Space, down = !!(keys.ShiftLeft || keys.ShiftRight || keys.KeyQ);   // no Ctrl (Ctrl+W closes tabs), no C (camera toggle)
    const frozen = respawnT >= 0 && respawnT < 0.9;
    yawRate += ((frozen ? 0 : turn) * C.yawRate - yawRate) * damp(4, dt);
    heading += yawRate * dt;
    const f = fwdOf(heading), r = V(-f.z, 0, f.x);
    let vF = vel.x * f.x + vel.z * f.z, vS = vel.x * r.x + vel.z * r.z;
    const tF = frozen ? 0 : fwdIn > 0 ? fwdIn * C.maxFwd : fwdIn * C.maxBack;
    const prevVF = vF;
    vF += (tF - vF) * damp(fwdIn ? 0.85 : 0.75, dt);
    vS += (0 - vS) * damp(2, dt);
    vel.x = f.x * vF + r.x * vS; vel.z = f.z * vF + r.z * vS;
    let tY = frozen ? 0 : up ? C.climb : down ? -C.sink : 0;
    if (landing) {
      // auto-settle: drift over the pad centre and sink gently
      const dx = C.pad.x - pos.x, dz = C.pad.z - pos.z, dd = Math.hypot(dx, dz);
      const s = Math.min(5, dd * 0.8);
      if (dd > 0.05) { vel.x += (dx / dd * s - vel.x) * damp(2.5, dt); vel.z += (dz / dd * s - vel.z) * damp(2.5, dt); }
      const alt = pos.y - C.pad.y;
      tY = up ? C.climb : -(down ? 4 : alt > 6 ? 3.2 : 1.9) * (dd > 6 ? 0.4 : 1);   // centre first, then sink
    }
    vel.y += (tY - vel.y) * damp(2.2, dt);
    // visual attitude
    const accel = (vF - prevVF) / Math.max(dt, 1e-3);
    pitch += (clamp(accel * 0.03 + vF * 0.006, -0.28, 0.32) - pitch) * damp(3, dt);
    roll += (clamp(-yawRate * (0.12 + Math.abs(vF) * 0.012) + vS * 0.02, -0.4, 0.4) - roll) * damp(3, dt);
    // integrate with collision
    const nx = pos.x + vel.x * dt, nz = pos.z + vel.z * dt, ny = pos.y + vel.y * dt;
    const hs = Math.hypot(vel.x, vel.z);
    const hit = hitsSolid(nx, nz, Math.min(ny, pos.y));
    if (hit) {
      if (hs > C.crashSpeed) { startRespawn('Oof — too fast. Let’s try that again, gently.'); return; }
      if (!hitsSolid(nx, pos.z, pos.y)) { pos.x = nx; vel.z *= -0.25; }
      else if (!hitsSolid(pos.x, nz, pos.y)) { pos.z = nz; vel.x *= -0.25; }
      else { vel.x *= -0.3; vel.z *= -0.3; }
      if (warnT <= 0) { hud.toast?.('Careful — mind the buildings'); warnT = 3; }
    } else { pos.x = nx; pos.z = nz; }
    pos.y = Math.min(ny, C.bounds.maxY); if (pos.y >= C.bounds.maxY) vel.y = Math.min(0, vel.y);
    // soft world bounds
    const B = C.bounds;
    if (pos.x < B.minX || pos.x > B.maxX || pos.z < B.minZ || pos.z > B.maxZ) {
      const cx = clamp(pos.x, B.minX, B.maxX), cz = clamp(pos.z, B.minZ, B.maxZ);
      vel.x += (cx - pos.x) * 2 * dt; vel.z += (cz - pos.z) * 2 * dt; pos.x += (cx - pos.x) * damp(1.5, dt); pos.z += (cz - pos.z) * damp(1.5, dt);
      if (!boundsWarned) { boundsWarned = true; hud.toast?.('Hotel 04 is back across the bay'); }
    } else boundsWarned = false;
    // ground / water / roofs
    const fl = floorAt(pos.x, pos.z, C.skidR);
    if (pos.y <= fl.y) {
      const impact = -vel.y;
      if (fl.water) { startRespawn('Splash! Up you go again.'); return; }
      if (impact > C.crashSink) { startRespawn('Hard landing — let’s try that again.'); return; }
      pos.y = fl.y; vel.y = Math.max(0, vel.y); vel.x *= Math.exp(-5 * dt); vel.z *= Math.exp(-5 * dt);
      if (fl.roof && !landing) { state = 'landing'; pos.y = fl.y + 0.4; settleToast(); }
      else if (!fl.roof && warnT <= 0) { hud.toast?.('Not here — the pad is on the Hotel 04 roof'); warnT = 4; }
    }
  }

  let settleT = -99, spaceHeld = 0;
  function settleToast() { if (clock - settleT > 6) { settleT = clock; hud.toast?.('Settling onto the pad…'); } }
  function chaseCam(dt, close) {
    mouseIdle += dt;
    if (mouseIdle > 1.5) { camYawOff *= Math.exp(-2 * dt); camPitchOff *= Math.exp(-2 * dt); }
    const yaw = heading + camYawOff;
    const f = fwdOf(yaw);
    const sp = Math.hypot(vel.x, vel.z);
    const dist = (close ? 13 : 15) + sp * 0.14;
    const height = (close ? 6.5 : 5) + Math.max(0, vel.y) * 0.15 + camPitchOff * 10;
    const target = pos.clone().add(V(0, 1.8, 0));
    const desired = target.clone().addScaledVector(f, -dist).add(V(0, height, 0));
    const look = target.clone().addScaledVector(fwdOf(heading), close ? 2 : 7 + sp * 0.15).add(V(0, close ? -1.2 : 0, 0));
    setCam(desired, look, 3.2, dt, 52 + Math.min(10, sp * 0.3));
  }

  function updateFlying(dt) {
    if (respawnT >= 0) updateRespawn(dt);
    if (state === 'flying') {
      fly(dt, false);
      // enter auto-landing when slow and low above the roof near the pad
      const dPad = Math.hypot(pos.x - C.pad.x, pos.z - C.pad.z), alt = pos.y - C.pad.y, hs = Math.hypot(vel.x, vel.z);
      // auto-assist: within 25 m of the pad, below 20 m above it and slower than 8 m/s → guided landing
      if (respawnT < 0 && dPad < C.assistR && alt < C.assistAlt && alt > -0.2 && hs < C.assistSpeed) { state = 'landing'; spaceHeld = 0; settleToast(); }
    } else if (state === 'landing') {
      fly(dt, true);
      const alt = pos.y - C.pad.y;
      spaceHeld = keys.Space ? spaceHeld + dt : 0;
      if (spaceHeld > 0.5 && alt > 1) state = 'flying';           // hold Space to abort
      const dPad = Math.hypot(pos.x - C.pad.x, pos.z - C.pad.z);
      if (dPad > C.assistR + 8 || alt > C.assistAlt + 8) state = 'flying';
      if (pos.y <= C.pad.y + 0.02 && dPad < C.pad.r * 1.7) {
        pos.y = C.pad.y; vel.set(0, 0, 0); yawRate = 0;
        state = 'landed'; phaseT = 0; pad.userData.beam.visible = false;
      }
    }
    pos.y = Math.max(pos.y, C.waterY - 1);
    place();
    if (state === 'landing' || state === 'landed') chaseCam(dt, true); else chaseCam(dt, false);
    // readout
    const kmh = Math.hypot(vel.x, vel.z) * 3.6, fl = floorAt(pos.x, pos.z, 0).y, dPad = Math.hypot(pos.x - C.pad.x, pos.z - C.pad.z);
    readout.style.opacity = 1;
    const altPad = pos.y - C.pad.y, hs = kmh / 3.6;
    let hint = '';
    if (state === 'landing') hint = 'AUTO-LANDING · HOLD SPACE TO ABORT';
    else if (dPad < 70) hint = hs >= C.assistSpeed ? 'SLOW DOWN (S)' : altPad < 1 ? 'CLIMB ABOVE THE ROOF (SPACE)' : dPad >= C.assistR ? 'HEAD FOR THE GOLD PAD' : altPad >= C.assistAlt ? 'DESCEND (SHIFT / Q)' : '';
    else hint = 'FOLLOW THE GOLD LIGHT TO HOTEL 04';
    readout.innerHTML = `ALT ${String(Math.max(0, Math.round(pos.y - fl))).padStart(3, '0')} M  ·  ${String(Math.round(kmh)).padStart(3, '0')} KM/H  ·  PAD ${Math.round(dPad)} M` + (hint ? `<br><span style="color:#fff3dc;letter-spacing:.14em">${hint}</span>` : '');
    return true;
  }

  function updateLanded(dt) {
    phaseT += dt;
    const t = phaseT, rig = getRig();
    rpm = Math.max(0, 1 - t / 3.4);
    pitch *= Math.exp(-4 * dt); roll *= Math.exp(-4 * dt);
    place();
    readout.style.opacity = 0;
    if (t > 0.8 && !document.body.classList.contains('cinematic')) cinematic(true);
    // she steps out of the door and walks a few steps clear of the skids
    const door = toWorld(doorLocal, V());
    const out = toWorld(V(DOOR_SIDE, 0, 0)).sub(toWorld(V(0, 0, 0))); out.y = 0; out.normalize();
    const outH = Math.atan2(-out.z, out.x);
    const start = V(door.x, C.pad.y, door.z).addScaledVector(out, 0.3), end = start.clone().addScaledVector(out, 3.2);
    let her = null;
    if (rig && t > 1.6) {
      if (!rig.root.visible) setPlayerVisible(true);
      const k = clamp01((t - 1.6) / 2.2);
      her = start.clone().lerp(end, k);
      placeRig(rig, her, outH);
      rig.update ? rig.update(dt, k < 1 ? 1.3 : 0) : null;
    }
    // camera: wide, low shot across the roof toward the door
    const ang = heading + PI / 2 * DOOR_SIDE * -1;
    const focus = her ? her.clone().add(V(0, 1.4, 0)) : pos.clone().add(V(0, 1.5, 0));
    const desired = pos.clone().addScaledVector(out, 10).addScaledVector(fwdOf(heading), 6 - t * 0.6).add(V(0, 2.4 + t * 0.15, 0));
    void ang;
    setCam(desired, focus.lerp(pos.clone().add(V(0, 1.6, 0)), 0.35), 2, dt, 46);
    if (t > 4.2 && !landedCalled) {
      landedCalled = true; released = true;
      const P = getPlayer();
      if (P && her) { P.x = her.x; P.z = her.z; P.y = C.pad.y; P.heading = outH; }
      pad.visible = false;
      cinematic(false);
      opts.onLanded?.();
      if (C.hideAfterLanding !== false) hideTimer = setTimeout(() => { group.visible = false; ripple.visible = false; }, C.hideAfterLanding * 1000);
      return false;
    }
    return !released;
  }

  // ------------------------------------------------------------------ main update
  function update(dt) {
    clock += dt; warnT -= dt;
    if (!ready || !group.visible) { prompt.classList.remove('show'); return false; }
    let res = false;
    if (state === 'idle') res = updateIdle(dt);
    else if (state === 'grapple') res = updateGrapple(dt);
    else if (state === 'boarding') res = updateBoarding(dt);
    else if (state === 'flying' || state === 'landing') res = updateFlying(dt);
    else if (state === 'landed') res = released ? false : updateLanded(dt);
    if (state !== 'grapple' && state !== 'boarding' && state !== 'landed') place();
    if (state !== 'flying' && state !== 'landing') readout.style.opacity = 0;
    rotorA += rpm * rpm * 22 * dt; tailA += rpm * rpm * 70 * dt;
    // downwash
    const fl = floorAt(pos.x, pos.z, 0);
    updateDownwash(dt, fl.y, pos.y - fl.y, fl.water);
    // pad pulse
    if (pad.visible) {
      pad.userData.beam.material.uniforms.uTime.value = clock;
      // fade the light pillar as the camera closes in so it never blooms to white
      const cd = Math.hypot(camera.position.x - C.pad.x, camera.position.z - C.pad.z);
      pad.userData.beam.material.uniforms.uA.value = clamp01((cd - 15) / 60);
      const k = (clock * 0.6) % 1; pad.userData.pulse.scale.setScalar(1 + k * 0.5); pad.userData.pulse.material.opacity = (1 - k) * 0.9;
    }
    updateAudio();
    return res;
  }

  // ------------------------------------------------------------------ API
  const api = {
    ready: readyP, group,
    get state() { return state; },
    get position() { return pos; },                 // live Vector3 (same object every frame) — skid point, world space
    getPos() { return { x: pos.x, y: pos.y, z: pos.z, heading }; },
    get heading() { return heading; },
    get velocity() { return vel; },
    isActive: () => active(),
    inRange() { const P = getPlayer(); return state === 'idle' && Math.hypot(pos.x - P.x, pos.y - ((P.y || 0) + 1.2), pos.z - P.z) < C.grappleRange; },
    tryGrapple() { if (state !== 'idle') return false; grappleReq = true; return api.inRange(); },
    spawn(x = C.spawn.x, y = C.spawn.y, z = C.spawn.z, h = C.spawn.heading) {
      clearTimeout(hideTimer);
      pos.set(x, y, z); hoverBase.set(x, y, z); heading = spawnHeading = h; vel.set(0, 0, 0); rpm = 1; pitch = roll = 0;
      state = 'idle'; released = false; landedCalled = false; respawnT = -1; group.visible = true; pad.visible = false; pad.userData.beam.visible = true;
      place();
    },
    update,
    setEnabled(v) { enabled = !!v; if (!v) prompt.classList.remove('show'); },
    setMuted(v) { muted = !!v; },
    hide() { group.visible = false; pad.visible = false; prompt.classList.remove('show'); readout.style.opacity = 0; ripple.visible = false; },
    dispose() {
      removeEventListener('keydown', onKey); removeEventListener('pointerdown', onDown); removeEventListener('mousemove', onMove);
      [group, pad, launcher, hook, mist, ripple, lineMesh].forEach(o => o && scene.remove(o));
      prompt.remove(); readout.remove(); fade.remove();
    },
    // test hooks
    _debug: { config: C, items: () => debugItems, teleport(x, y, z, h = heading) { pos.set(x, y, z); vel.set(0, 0, 0); heading = h; } },
  };
  return api;
}
