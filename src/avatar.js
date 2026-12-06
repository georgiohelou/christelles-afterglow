// Stylized Christelle: ivory waistcoat + wide-leg suit, blazer draped over the shoulders,
// gold chain belt and jewellery, long dark waves, red lips. Built from primitives, fully original.
import * as THREE from 'three';

const M = {
  ivory: new THREE.MeshPhysicalMaterial({ color: 0xe6d6bf, roughness: 0.62, metalness: 0.0, sheen: 0.6, sheenColor: new THREE.Color(0xfff3e2), sheenRoughness: 0.5 }),
  ivoryInner: new THREE.MeshStandardMaterial({ color: 0xd9c9b3, roughness: 0.8, side: THREE.BackSide }),
  cream: new THREE.MeshStandardMaterial({ color: 0xfff6ea, roughness: 0.5 }),
  skin: new THREE.MeshPhysicalMaterial({ color: 0xf1c7b1, roughness: 0.55, sheen: 0.4, sheenColor: new THREE.Color(0xffd7c8) }),
  blush: new THREE.MeshStandardMaterial({ color: 0xec9e95, roughness: 0.6, transparent: true, opacity: 0.55 }),
  hair: new THREE.MeshStandardMaterial({ color: 0x2c140f, roughness: 0.42, metalness: 0.05 }),
  hairHi: new THREE.MeshStandardMaterial({ color: 0x55281b, roughness: 0.35, metalness: 0.08 }),
  gold: new THREE.MeshStandardMaterial({ color: 0xffc966, roughness: 0.22, metalness: 1.0, emissive: 0x4a2a00, emissiveIntensity: 0.35 }),
  lips: new THREE.MeshPhysicalMaterial({ color: 0xb5102b, roughness: 0.25, clearcoat: 0.8 }),
  nails: new THREE.MeshStandardMaterial({ color: 0xc0122c, roughness: 0.3 }),
  eyeWhite: new THREE.MeshStandardMaterial({ color: 0xf8f1ec, roughness: 0.3 }),
  iris: new THREE.MeshStandardMaterial({ color: 0x4a3b2c, roughness: 0.2 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x1a0f12, roughness: 0.5 }),
  shoe: new THREE.MeshStandardMaterial({ color: 0xe8d8c0, roughness: 0.3, metalness: 0.1 }),
};

function lathe(points, mat, segs = 28) {
  return new THREE.Mesh(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segs), mat);
}
export function tube(points, radius, mat, seg = 24, radial = 6) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  return new THREE.Mesh(new THREE.TubeGeometry(curve, seg, radius, radial, false), mat);
}
export function hairShell() {
  // a long, voluminous, wavy mass that sits behind the shoulders
  const U = 44, V = 46, a0 = 1.62;
  const pos = [], idx = [], uvs = [];
  for (let j = 0; j <= V; j++) {
    const v = j / V;
    for (let i = 0; i <= U; i++) uvs.push(i / U, 1 - v);
    for (let i = 0; i <= U; i++) {
      const u = i / U; const a = -a0 + u * a0 * 2;
      const len = 0.98 - Math.pow(Math.abs(a) / a0, 2) * 0.22 + Math.sin(a * 6.0) * 0.05;
      const y = 0.11 - v * len;
      const swell = Math.sin(Math.min(1, v * 1.7) * Math.PI * 0.5);
      const wave = Math.sin(v * 13.0 + a * 2.2) * 0.042 * v + Math.sin(v * 7.0 - a * 4.0) * 0.02 * v + Math.sin(a * 16.0 + v * 6.0) * 0.012 * (0.3 + v);
      const rx = 0.124 + swell * 0.13 + wave - Math.pow(Math.max(0, v - 0.88) / 0.12, 2) * 0.04;
      const rz = 0.12 + swell * 0.13 + wave * 0.9;
      pos.push(Math.sin(a) * rx, y, -Math.cos(a) * rz - swell * 0.04);
    }
  }
  for (let j = 0; j < V; j++) for (let i = 0; i < U; i++) {
    const p = j * (U + 1) + i; idx.push(p, p + U + 1, p + 1, p + 1, p + U + 1, p + U + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: hairTexture(), color: 0xffffff, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide }));
  return m;
}
function hairTexture() {
  // flowing strands with soft highlights, painted in sweeping S-curves
  const c = document.createElement('canvas'); c.width = 512; c.height = 512; const g = c.getContext('2d');
  g.fillStyle = '#2a120d'; g.fillRect(0, 0, 512, 512);
  let seed = 3; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 520; i++) {
    const x0 = r() * 560 - 24, w = 1 + r() * 3.2, ph = r() * 6.28;
    const light = r();
    g.strokeStyle = light > 0.8 ? 'rgba(120,62,40,.55)' : light > 0.5 ? 'rgba(78,36,24,.6)' : 'rgba(12,5,4,.55)';
    g.lineWidth = w; g.beginPath();
    for (let y = 0; y <= 512; y += 8) { const x = x0 + Math.sin(y / 512 * 15.0 + ph * 0.2) * 14 * (y / 512) + Math.sin(y / 40 + ph) * 2; y ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  }
  // broad sheen band
  const gr = g.createLinearGradient(0, 0, 0, 512); gr.addColorStop(0.0, 'rgba(160,80,50,0)'); gr.addColorStop(0.2, 'rgba(160,80,50,.18)'); gr.addColorStop(0.32, 'rgba(160,80,50,0)'); gr.addColorStop(0.6, 'rgba(160,80,50,.12)'); gr.addColorStop(0.7, 'rgba(160,80,50,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.x = 2; t.anisotropy = 8;
  return t;
}
export function ribbon(pts, width, side, color) {
  // a wavy lock of hair: a curved strip that is slightly domed across its width
  const curve = new THREE.CatmullRomCurve3(pts);
  const N = 48, pos = [], idx = [];
  const P = curve.getSpacedPoints(N);
  for (let i = 0; i <= N; i++) {
    const p = P[i], T = curve.getTangentAt(i / N);
    const out = new THREE.Vector3(p.x, 0, p.z).normalize();
    const sideV = new THREE.Vector3().crossVectors(T, out).normalize();
    const taper = 1 - Math.pow(i / N, 3) * 0.6;
    const w = width * taper * 0.5;
    for (const k of [-1, 0, 1]) {
      const q = p.clone().addScaledVector(sideV, k * w).addScaledVector(out, (k === 0 ? 0.012 : 0) * taper);
      pos.push(q.x, q.y, q.z);
    }
  }
  for (let i = 0; i < N; i++) for (let k = 0; k < 2; k++) { const a = i * 3 + k; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.06, side: THREE.DoubleSide }));
}

function faceTexture() {
  const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#f0c3ad'; g.fillRect(0, 0, W, H);
  const cx = 256;
  // soft contour + blush
  const blob = (x, y, rx, ry, col, a) => { const gr = g.createRadialGradient(x, y, 0, x, y, rx); gr.addColorStop(0, col.replace('A', a)); gr.addColorStop(1, col.replace('A', 0)); g.fillStyle = gr; g.save(); g.translate(x, y); g.scale(1, ry / rx); g.translate(-x, -y); g.beginPath(); g.arc(x, y, rx, 0, Math.PI * 2); g.fill(); g.restore(); };
  for (const s of [-1, 1]) blob(cx + s * 92, 300, 46, 30, 'rgba(236,128,128,A)', 0.42);
  for (const s of [-1, 1]) blob(cx + s * 120, 260, 70, 90, 'rgba(190,110,100,A)', 0.18);
  // eyes
  for (const s of [-1, 1]) {
    const ex = cx + s * 64, ey = 246;
    blob(ex + s * 6, ey - 20, 52, 24, 'rgba(150,70,80,A)', 0.42);          // rosy eyeshadow
    g.save(); g.translate(ex, ey); g.scale(s, 1);
    g.beginPath(); g.moveTo(-36, 4); g.bezierCurveTo(-20, -22, 18, -24, 38, -4); g.bezierCurveTo(22, 14, -16, 16, -36, 4); g.closePath();
    g.fillStyle = '#fbf3ee'; g.fill();
    g.save(); g.clip();
    const ir = g.createRadialGradient(2, -3, 2, 2, -3, 17); ir.addColorStop(0, '#2a1a10'); ir.addColorStop(0.25, '#6b5233'); ir.addColorStop(0.8, '#4a3a22'); ir.addColorStop(1, '#1d120a');
    g.fillStyle = ir; g.beginPath(); g.arc(2, -3, 17, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#0d0806'; g.beginPath(); g.arc(2, -3, 7, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,.95)'; g.beginPath(); g.arc(-4, -9, 4.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(60,30,30,.25)'; g.fillRect(-40, -30, 80, 16);
    g.restore();
    // liner with a wing, lashes
    g.strokeStyle = '#120808'; g.lineCap = 'round';
    g.lineWidth = 6; g.beginPath(); g.moveTo(-37, 5); g.bezierCurveTo(-20, -24, 18, -26, 40, -5); g.lineTo(54, -16); g.stroke();
    g.lineWidth = 2.2; for (let i = 0; i < 7; i++) { const t = 0.2 + i * 0.12; const x = -37 + t * 77, y = -20 + Math.pow(t - 0.5, 2) * 40; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 3 + t * 6, y - 8 - t * 4); g.stroke(); }
    g.lineWidth = 1.6; g.strokeStyle = 'rgba(40,20,20,.6)'; g.beginPath(); g.moveTo(-30, 9); g.bezierCurveTo(-10, 16, 18, 14, 34, 1); g.stroke();
    g.strokeStyle = 'rgba(120,60,60,.4)'; g.lineWidth = 2; g.beginPath(); g.moveTo(-30, -26); g.bezierCurveTo(-10, -38, 18, -38, 36, -22); g.stroke();
    // brow
    g.fillStyle = '#2a1510'; g.beginPath(); g.moveTo(-40, -52); g.bezierCurveTo(-18, -70, 14, -72, 46, -58); g.bezierCurveTo(16, -64, -14, -62, -38, -46); g.closePath(); g.fill();
    g.restore();
  }
  // nose shading
  g.strokeStyle = 'rgba(170,95,80,.45)'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx - 10, 302); g.quadraticCurveTo(cx, 310, cx + 10, 302); g.stroke();
  blob(cx - 14, 270, 10, 30, 'rgba(180,100,90,A)', 0.25);
  // lips (painted under the sculpted ones so edges read)
  g.fillStyle = '#b0122c'; g.beginPath(); g.moveTo(cx - 36, 352); g.quadraticCurveTo(cx - 18, 336, cx, 344); g.quadraticCurveTo(cx + 18, 336, cx + 36, 352); g.quadraticCurveTo(cx, 378, cx - 36, 352); g.fill();
  g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.ellipse(cx + 6, 360, 9, 3, 0, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function limb(len, r1, r2, mat) {
  // cylinder hanging down from its pivot
  const g = new THREE.CylinderGeometry(r1, r2, len, 12, 1); g.translate(0, -len / 2, 0);
  return new THREE.Mesh(g, mat);
}

export function makeAvatar() {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);          // leans for poses
  const hips = new THREE.Group(); hips.position.y = 1.0; body.add(hips);

  // ---------- legs: high-waisted, wide-leg trousers ----------
  const legs = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.095, 0.0, 0); hips.add(pivot);
    const thigh = limb(0.98, 0.1, 0.17, M.ivory); pivot.add(thigh);
    // crease line
    const crease = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.9, 0.006), M.cream); crease.position.set(0, -0.5, 0.13); crease.rotation.x = -0.05; pivot.add(crease);
    const shoe = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), M.shoe); shoe.scale.set(0.9, 0.5, 2.1); shoe.position.set(0, -0.97, 0.12); pivot.add(shoe);
    const heel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.07, 6), M.gold); heel.position.set(0, -0.965, -0.06); pivot.add(heel);
    legs.push(pivot);
  }
  const pelvis = lathe([[0.0, -0.12], [0.165, -0.12], [0.178, -0.02], [0.16, 0.08], [0.148, 0.16]], M.ivory); pelvis.scale.z = 0.68; hips.add(pelvis);

  // ---------- torso: fitted waistcoat with deep V and gold buttons ----------
  const spine = new THREE.Group(); spine.position.y = 0.14; hips.add(spine);
  const vest = lathe([[0.15, 0.0], [0.135, 0.08], [0.14, 0.2], [0.165, 0.33], [0.18, 0.42], [0.175, 0.48], [0.14, 0.52], [0.0, 0.53]], M.ivory);
  vest.scale.z = 0.7; spine.add(vest);
  // décolleté: skin V set into the front of the vest
  const vShape = new THREE.Shape(); vShape.moveTo(-0.085, 0.53); vShape.lineTo(0.085, 0.53); vShape.lineTo(0, 0.27); vShape.lineTo(-0.085, 0.53);
  const vMesh = new THREE.Mesh(new THREE.ExtrudeGeometry(vShape, { depth: 0.02, bevelEnabled: false }), M.skin);
  vMesh.position.z = 0.102; vMesh.rotation.x = -0.12; spine.add(vMesh);
  for (const s of [-1, 1]) {  // vest lapel edges
    const e = tube([[s * 0.088, 0.535, 0.112], [s * 0.05, 0.42, 0.125], [0, 0.27, 0.125]], 0.006, M.ivory, 10, 5); spine.add(e);
  }
  for (const y of [0.22, 0.15, 0.08]) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), M.gold); b.position.set(0, y, 0.105); spine.add(b); }
  // shoulders + upper chest skin
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.13, 18, 12), M.skin); chest.scale.set(1.0, 0.5, 0.75); chest.position.set(0, 0.5, 0.01); spine.add(chest);
  // gold chain belt with medallion and dangling chain
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.152, 0.011, 6, 40), M.gold); belt.rotation.x = Math.PI / 2; belt.scale.y = 0.72; belt.position.y = 0.0; spine.add(belt);
  const belt2 = belt.clone(); belt2.position.y = -0.02; belt2.rotation.z = 0.08; spine.add(belt2);
  const medal = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.01, 18), M.gold); medal.rotation.x = Math.PI / 2; medal.position.set(-0.04, -0.01, 0.112); spine.add(medal);
  const dangle = tube([[-0.04, -0.02, 0.112], [-0.055, -0.15, 0.13], [-0.06, -0.3, 0.135], [-0.055, -0.42, 0.13]], 0.007, M.gold, 16, 5); spine.add(dangle);
  const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.06, 8), M.gold); tassel.position.set(-0.055, -0.45, 0.13); tassel.rotation.x = Math.PI; spine.add(tassel);

  // ---------- blazer draped over the shoulders (open cape silhouette) ----------
  const open = 1.2;
  const capeGeo = new THREE.CylinderGeometry(0.175, 0.31, 0.88, 36, 8, true, open, Math.PI * 2 - open * 2);
  const cp = capeGeo.attributes.position;
  for (let i = 0; i < cp.count; i++) { // soft folds
    const x = cp.getX(i), z = cp.getZ(i), y = cp.getY(i);
    const a = Math.atan2(x, z); const t = (0.44 - y) / 0.88;
    const f = 1 + Math.sin(a * 6) * 0.05 * t * t;
    cp.setX(i, x * f); cp.setZ(i, z * f);
  }
  capeGeo.computeVertexNormals();
  const cape = new THREE.Mesh(capeGeo, M.ivory); cape.scale.z = 0.74; cape.position.y = 0.1; spine.add(cape);
  const capeIn = new THREE.Mesh(capeGeo, M.ivoryInner); capeIn.scale.set(0.985, 1, 0.73); capeIn.position.y = 0.1; spine.add(capeIn);
  const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(0.23, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), M.ivory);
  shoulderCap.scale.set(0.9, 0.26, 0.7); shoulderCap.position.y = 0.53; spine.add(shoulderCap);
  for (const s of [-1, 1]) { // blazer lapels falling down the front edges
    const lap = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.46, 0.012), M.ivory);
    lap.position.set(s * 0.125, 0.32, 0.135); lap.rotation.set(-0.14, s * -0.7, s * 0.22); spine.add(lap);
  }

  // ---------- arms (bare, under the drape) ----------
  const arms = [];
  for (const s of [-1, 1]) {
    const shoulder = new THREE.Group(); shoulder.position.set(s * 0.165, 0.47, 0); spine.add(shoulder);
    const upper = limb(0.29, 0.042, 0.036, M.skin); shoulder.add(upper);
    const elbow = new THREE.Group(); elbow.position.y = -0.29; shoulder.add(elbow);
    const fore = limb(0.26, 0.034, 0.028, M.skin); elbow.add(fore);
    const hand = new THREE.Group(); hand.position.y = -0.27; elbow.add(hand);
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 8), M.skin); palm.scale.set(0.6, 1.25, 0.9); palm.position.y = -0.035; hand.add(palm);
    const nail = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), M.nails); nail.position.set(0, -0.085, 0.012); hand.add(nail);
    const bangle = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.008, 6, 20), M.gold); bangle.rotation.x = Math.PI / 2; bangle.position.y = 0.01; hand.add(bangle);
    if (s === 1) { const watch = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.03), M.gold); watch.position.set(0.0, 0.03, 0.03); hand.add(watch); }
    shoulder.rotation.z = s * 0.1;
    arms.push({ shoulder, elbow, hand, side: s });
  }

  // ---------- neck, jewellery ----------
  const neck = limb(0.1, 0.042, 0.048, M.skin); neck.position.y = 0.62; spine.add(neck);
  const chain = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.005, 6, 30), M.gold); chain.position.set(0, 0.535, 0.03); chain.rotation.x = Math.PI / 2 - 0.5; spine.add(chain);
  const chain2 = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.004, 6, 30), M.gold); chain2.position.set(0, 0.5, 0.05); chain2.rotation.x = Math.PI / 2 - 0.7; spine.add(chain2);

  // ---------- head ----------
  const head = new THREE.Group(); head.position.y = 0.72; head.scale.setScalar(1.14); spine.add(head);
  const skullGeo = new THREE.SphereGeometry(0.105, 48, 36);
  {
    const p = skullGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const t = Math.max(0, -y / 0.105);                    // 0 at equator → 1 at chin
      const narrow = 1 - 0.38 * Math.pow(t, 1.4);
      x *= narrow; z *= 1 - 0.12 * t;
      if (z > 0) z += 0.012 * Math.pow(t, 2) * (z / 0.105); // chin forward
      y *= y < 0 ? 1.12 : 1.0;
      p.setXYZ(i, x * 0.9, y, z * 0.98);
    }
    skullGeo.computeVertexNormals();
  }
  const faceMat = new THREE.MeshPhysicalMaterial({ map: faceTexture(), roughness: 0.55, sheen: 0.35, sheenColor: new THREE.Color(0xffd9c8) });
  const skull = new THREE.Mesh(skullGeo, faceMat); skull.position.y = 0.06; head.add(skull);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 10), M.skin); nose.scale.set(0.75, 1.1, 1); nose.position.set(0, 0.04, 0.094); head.add(nose);
  const lipU = new THREE.Mesh(new THREE.SphereGeometry(0.015, 16, 10), M.lips); lipU.scale.set(1.5, 0.4, 0.4); lipU.position.set(0, 0.0, 0.087); head.add(lipU);
  const lipL = new THREE.Mesh(new THREE.SphereGeometry(0.014, 16, 10), M.lips); lipL.scale.set(1.35, 0.5, 0.42); lipL.position.set(0, -0.013, 0.084); head.add(lipL);
  for (const s of [-1, 1]) {
    // gold drop earrings
    const stud = new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 6), M.gold); stud.position.set(s * 0.094, 0.04, 0.0); head.add(stud);
    const drop = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.045, 10), M.gold); drop.rotation.x = Math.PI; drop.position.set(s * 0.096, 0.005, 0.0); head.add(drop);
  }

  // ---------- hair: long, voluminous dark waves ----------
  const hairGroup = new THREE.Group(); head.add(hairGroup);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.12, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.5), M.hair);
  cap.scale.set(1.0, 1.12, 1.06); cap.position.set(0, 0.075, -0.012); cap.rotation.x = -0.42; hairGroup.add(cap);
  hairGroup.add(hairShell());
  const strands = [];
  for (const sd of [-1, 1]) for (let k = 0; k < 3; k++) {
    const pts = [];
    for (let j = 0; j <= 14; j++) {
      const t = j / 14;
      const y = 0.12 - t * (0.66 + k * 0.05);
      const out = Math.sin(Math.min(1, t * 1.5) * Math.PI * 0.5);
      const wave = Math.sin(t * 10 + k * 1.7) * 0.026 * t;
      pts.push(new THREE.Vector3(sd * (0.085 + k * 0.02 + out * (0.07 - k * 0.01) + wave), y, -0.01 - k * 0.03 + out * (0.075 - k * 0.012) + Math.cos(t * 10 + k) * 0.012 * t));
    }
    const rb = ribbon(pts, 0.085 - k * 0.008, sd, k === 1 ? 0x4a2216 : 0x2c140f);
    hairGroup.add(rb); strands.push(rb);
  }
  // side-swept fringe framing the face
  const fringe = tube([[-0.07, 0.175, 0.07], [-0.01, 0.19, 0.085], [0.06, 0.17, 0.08], [0.105, 0.12, 0.05], [0.118, 0.05, 0.02]], 0.026, M.hair, 24, 10); hairGroup.add(fringe);
  const fringe2 = tube([[-0.1, 0.14, 0.03], [-0.118, 0.06, 0.02], [-0.122, -0.04, 0.005]], 0.022, M.hairHi, 16, 8); hairGroup.add(fringe2);

  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });

  const rig = { root, body, hips, spine, legs, arms, head, hairGroup, phase: 0, pose: 'idle', lean: 0, t: 0 };
  return rig;
}

// speed in m/s; pose: 'idle' | 'walk' | 'lean' | 'admire'
export function animateAvatar(rig, dt, speed, pose = 'auto') {
  rig.t += dt;
  const moving = speed > 0.3;
  const p = pose === 'auto' ? (moving ? 'walk' : 'idle') : pose;
  const run = Math.min(1, speed / 8);
  const k = 1 - Math.exp(-10 * dt);
  const lerp = (o, prop, v) => { o[prop] += (v - o[prop]) * k; };
  if (p === 'walk') {
    rig.phase += dt * (5.4 + speed * 0.75);
    const sw = Math.sin(rig.phase);
    const amp = 0.45 + run * 0.35;
    lerp(rig.legs[0].rotation, 'x', sw * amp); lerp(rig.legs[1].rotation, 'x', -sw * amp);
    for (const a of rig.arms) { lerp(a.shoulder.rotation, 'x', -sw * amp * 0.75 * a.side * -1); lerp(a.shoulder.rotation, 'z', a.side * 0.12); lerp(a.elbow.rotation, 'x', -0.25 - run * 0.6); }
    rig.hips.position.y = 1.0 + Math.abs(Math.cos(rig.phase)) * 0.035 * (1 + run);
    lerp(rig.hips.rotation, 'y', sw * 0.09);
    lerp(rig.spine.rotation, 'y', -sw * 0.12);
    lerp(rig.spine.rotation, 'x', 0.05 + run * 0.12);
    lerp(rig.body.rotation, 'x', 0);
    lerp(rig.hairGroup.rotation, 'x', 0.12 + run * 0.2 + Math.sin(rig.phase * 2) * 0.03);
    lerp(rig.head.rotation, 'y', 0);
  } else if (p === 'lean') {
    // leaning back against the car, one hand resting on the body, head turned over her shoulder
    lerp(rig.body.rotation, 'x', -0.1);
    lerp(rig.legs[0].rotation, 'x', 0.22); lerp(rig.legs[1].rotation, 'x', 0.05);
    lerp(rig.legs[0].rotation, 'z', -0.06); lerp(rig.legs[1].rotation, 'z', 0.1);
    const [L, Rr] = rig.arms;
    lerp(L.shoulder.rotation, 'x', 0.12); lerp(L.shoulder.rotation, 'z', -0.12); lerp(L.elbow.rotation, 'x', -0.35);
    lerp(Rr.shoulder.rotation, 'x', 0.42); lerp(Rr.shoulder.rotation, 'z', 0.12); lerp(Rr.elbow.rotation, 'x', -0.08);
    rig.hips.position.y = 0.985 + Math.sin(rig.t * 1.3) * 0.004;
    lerp(rig.hips.rotation, 'y', 0.12); lerp(rig.spine.rotation, 'y', -0.1); lerp(rig.spine.rotation, 'x', 0.02);
    lerp(rig.head.rotation, 'y', -0.16 + Math.sin(rig.t * 0.4) * 0.04); lerp(rig.head.rotation, 'x', -0.04);
    lerp(rig.hairGroup.rotation, 'x', 0.03 + Math.sin(rig.t * 1.1) * 0.02);
  } else {
    // idle / admire
    const admire = p === 'admire';
    for (const l of rig.legs) { lerp(l.rotation, 'x', 0); lerp(l.rotation, 'z', 0); }
    lerp(rig.legs[1].rotation, 'z', 0.05);
    for (const a of rig.arms) { lerp(a.shoulder.rotation, 'x', admire && a.side < 0 ? 0.0 : 0.05); lerp(a.shoulder.rotation, 'z', a.side * 0.1); lerp(a.elbow.rotation, 'x', admire && a.side < 0 ? -1.6 : -0.12); }
    rig.hips.position.y = 1.0 + Math.sin(rig.t * 1.6) * 0.005;
    lerp(rig.hips.rotation, 'y', 0.06); lerp(rig.spine.rotation, 'y', -0.04); lerp(rig.spine.rotation, 'x', admire ? -0.08 : 0);
    lerp(rig.body.rotation, 'x', 0);
    lerp(rig.head.rotation, 'x', admire ? -0.22 : 0); lerp(rig.head.rotation, 'y', admire ? 0 : Math.sin(rig.t * 0.5) * 0.15);
    lerp(rig.hairGroup.rotation, 'x', 0.02 + Math.sin(rig.t * 1.2) * 0.02);
  }
}
