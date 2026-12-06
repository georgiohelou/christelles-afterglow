// Rooftop birthday set, neon sign reveal and fireworks.
import * as THREE from 'three';
import { GLOW, glowSprite, mat } from './world.js';

export function buildRooftop(scene, hotel) {
  const H = hotel.h + 0.9;                     // walkable deck height
  const g = new THREE.Group(); g.position.set(hotel.x, 0, hotel.z); scene.add(g);
  const hw = hotel.w / 2 - 1.5, hd = hotel.d / 2 - 1.5;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, 0.2, hd * 2), mat(0x8a5f55, 0.45, 0.05));
  deck.position.y = H - 0.1; deck.receiveShadow = true; g.add(deck);
  // inlaid gold lines
  for (let i = -3; i <= 3; i++) { const l = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, 0.01, 0.05), mat(0xffd08a, 0.3, 0.8)); l.position.set(0, H + 0.005, i * 4); g.add(l); }
  // glass balustrade with gold rail
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xffd6ee, roughness: 0.05, transmission: 0.0, transparent: true, opacity: 0.18, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide });
  const goldM = mat(0xffd08a, 0.25, 0.9);
  const edges = [[0, -hd, hw * 2, 0], [0, hd, hw * 2, 0], [-hw, 0, hd * 2, Math.PI / 2], [hw, 0, hd * 2, Math.PI / 2]];
  for (const [x, z, len, r] of edges) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(len, 1.1), glass); p.position.set(x, H + 0.55, z); p.rotation.y = r; g.add(p);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.06, 0.08), goldM); rail.position.set(x, H + 1.12, z); rail.rotation.y = r; g.add(rail);
  }
  // lounge furniture
  const cushion = mat(0xf3e4d2, 0.8, 0); const pinkC = mat(0xe76aa8, 0.7, 0);
  for (const s of [-1, 1]) {
    const sofa = new THREE.Mesh(new THREE.BoxGeometry(5, 0.55, 1.6), cushion); sofa.position.set(s * 7, H + 0.28, 4); sofa.rotation.y = s * 0.2; g.add(sofa);
    const back = new THREE.Mesh(new THREE.BoxGeometry(5, 0.7, 0.35), cushion); back.position.set(s * 7, H + 0.7, 4.75); back.rotation.y = s * 0.2; g.add(back);
    for (const k of [-1.5, 0, 1.5]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.2), k ? pinkC : mat(0xffd08a, 0.4, 0.4)); p.position.set(s * 7 + k, H + 0.75, 4.5); p.rotation.y = s * 0.2; p.rotation.x = -0.25; g.add(p); }
    const planter = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.5, 0.9, 16), mat(0xf0d8c8, 0.5, 0.1)); planter.position.set(s * (hw - 1.2), H + 0.45, -hd + 1.4); g.add(planter);
  }
  // table + cake
  const table = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 0.08, 36), mat(0xfff2e4, 0.3, 0.1)); table.position.set(0, H + 0.95, 7); g.add(table);
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.4, 0.95, 16), goldM); leg.position.set(0, H + 0.47, 7); g.add(leg);
  const cloth = new THREE.Mesh(new THREE.CylinderGeometry(1.32, 1.45, 0.4, 36, 1, true), mat(0xffe2ef, 0.8, 0, { side: THREE.DoubleSide })); cloth.position.set(0, H + 0.78, 7); g.add(cloth);
  const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.38, 32), mat(0xfff5ee, 0.6, 0)); tier1.position.set(0, H + 1.18, 7); g.add(tier1);
  const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.3, 32), mat(0xffc6df, 0.6, 0)); tier2.position.set(0, H + 1.52, 7); g.add(tier2);
  for (const [y, r] of [[1.02, 0.505], [1.38, 0.345]]) { const rib = new THREE.Mesh(new THREE.TorusGeometry(r, 0.018, 6, 40), goldM); rib.rotation.x = Math.PI / 2; rib.position.set(0, H + y, 7); g.add(rib); }
  const flames = [];
  for (let i = 0; i < 7; i++) {
    const a = i / 7 * Math.PI * 2;
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 6), mat(0xffe0a0, 0.4, 0)); c.position.set(Math.cos(a) * 0.22, H + 1.75, 7 + Math.sin(a) * 0.22); g.add(c);
    const f = glowSprite(0xffb35a, 0.28, 0); f.position.set(c.position.x, H + 1.88, c.position.z); g.add(f); flames.push(f);
  }
  const candleLight = new THREE.PointLight(0xffb070, 0, 9, 2); candleLight.position.set(0, H + 2.2, 7); g.add(candleLight);
  // balloons
  const balloons = [];
  const bCols = [0xffcf7a, 0xff7ac0, 0xfff1e0, 0xffcf7a, 0xff9ad2, 0xffcf7a, 0xd98cff];
  bCols.forEach((c, i) => {
    const m = new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.15, metalness: c === 0xffcf7a ? 0.85 : 0.1, clearcoat: 1 });
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 16), m); b.scale.y = 1.18;
    const bx = -2.6 + (i % 3) * 0.6 - 0.6, bz = 6.0 + Math.floor(i / 3) * 0.6 - 0.6, by = H + 2.0 + (i % 4) * 0.3;
    b.position.set(bx, by, bz); g.add(b);
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, by - H - 1.0, 4), mat(0xffffff, 0.5, 0)); s.position.set((bx - 1.6) / 2, (by + H + 1.0) / 2 - 0.4, (bz + 6.6) / 2); g.add(s);
    balloons.push({ m: b, y: by, ph: i * 0.8 });
  });
  // string lights between four masts
  const masts = [[-hw + 1, -hd + 1], [hw - 1, -hd + 1], [hw - 1, hd - 1], [-hw + 1, hd - 1]];
  for (const [x, z] of masts) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 4.2, 8), goldM); m.position.set(x, H + 2.1, z); g.add(m); }
  const bulbPos = [];
  const spans = [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2], [1, 3]];
  for (const [a, b] of spans) {
    const A = masts[a], B = masts[b]; const len = Math.hypot(B[0] - A[0], B[1] - A[1]); const n = Math.round(len / 1.1);
    for (let i = 0; i <= n; i++) { const t = i / n; bulbPos.push([A[0] + (B[0] - A[0]) * t, H + 4.1 - Math.sin(t * Math.PI) * 1.1, A[1] + (B[1] - A[1]) * t]); }
  }
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), bulbPos.length);
  const o = new THREE.Object3D(); const dim = new THREE.Color(0.12, 0.08, 0.06);
  bulbPos.forEach(([x, y, z], i) => { o.position.set(x, y, z); o.updateMatrix(); bulbs.setMatrixAt(i, o.matrix); bulbs.setColorAt(i, dim); });
  g.add(bulbs);
  const lights = [new THREE.PointLight(0xffc890, 0, 22, 1.6), new THREE.PointLight(0xff88cc, 0, 22, 1.6)];
  lights[0].position.set(0, H + 4, -4); lights[1].position.set(0, H + 4, 8); lights.forEach(l => g.add(l));

  // neon sign on the south edge, facing the bay
  const sign = makeNeonSign();
  sign.mesh.position.set(0, H + 6.4, hd - 0.4); sign.mesh.rotation.y = Math.PI; g.add(sign.mesh);
  for (const s of [-1, 1]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 6.2, 0.2), mat(0x2a1d30, 0.3, 0.8)); post.position.set(s * 9, H + 3.1, hd - 0.2); g.add(post); }
  const signGlow = new THREE.PointLight(0xff5fc0, 0, 30, 1.5); signGlow.position.set(0, H + 5, hd - 4); g.add(signGlow);

  const state = { lit: 0, signT: 0 };
  return {
    H, group: g, origin: new THREE.Vector3(hotel.x, H, hotel.z), hd,
    toWorld: (x, z) => new THREE.Vector3(hotel.x + x, H, hotel.z + z),
    reset() { state.lit = 0; state.signT = 0; sign.draw(0); bulbPos.forEach((_, i) => bulbs.setColorAt(i, dim)); bulbs.instanceColor.needsUpdate = true; flames.forEach(f => f.material.opacity = 0); candleLight.intensity = 0; lights.forEach(l => l.intensity = 0); signGlow.intensity = 0; },
    update(dt, t, phase) {
      // phase: {lights:0..1, sign:0..1}
      const target = Math.floor(phase.lights * bulbPos.length);
      if (target !== state.lit) {
        const warm = [new THREE.Color(2.2, 1.6, 0.9), new THREE.Color(2.2, 1.0, 1.6), new THREE.Color(2.2, 1.8, 1.3)];
        for (let i = 0; i < bulbPos.length; i++) bulbs.setColorAt(i, i < target ? warm[i % 3] : dim);
        bulbs.instanceColor.needsUpdate = true; state.lit = target;
      }
      lights[0].intensity = lights[1].intensity = phase.lights * 30;
      candleLight.intensity = phase.lights * (6 + Math.sin(t * 17) * 1.2 + Math.sin(t * 7.3) * 0.8);
      flames.forEach((f, i) => { f.material.opacity = phase.lights; f.scale.setScalar(0.26 + Math.sin(t * 20 + i) * 0.03); });
      balloons.forEach(b => { b.m.position.y = b.y + Math.sin(t * 1.4 + b.ph) * 0.08; b.m.rotation.z = Math.sin(t * 0.9 + b.ph) * 0.08; });
      if (Math.abs(phase.sign - state.signT) > 0.002) { state.signT = phase.sign; sign.draw(phase.sign); }
      const flicker = phase.sign >= 1 ? (Math.sin(t * 40) > 0.97 ? 0.75 : 1) : 1;
      sign.mesh.material.color.setScalar(1.15 * flicker);
      signGlow.intensity = phase.sign * 40 * flicker;
    },
  };
}

function makeNeonSign() {
  const W = 2048, Hh = 640;
  const c = document.createElement('canvas'); c.width = W; c.height = Hh;
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(19, 5.94), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  function draw(p) {
    g.clearRect(0, 0, W, Hh);
    // dark backing panel
    g.fillStyle = 'rgba(10,3,16,0.9)'; roundRect(g, 30, 30, W - 60, Hh - 60, 60); g.fill();
    g.lineWidth = 8; g.strokeStyle = `rgba(255,140,210,${0.25 + 0.75 * Math.min(1, p * 3)})`; g.shadowColor = '#ff4fbf'; g.shadowBlur = 40 * Math.min(1, p * 3); roundRect(g, 46, 46, W - 92, Hh - 92, 50); g.stroke();
    g.save();
    // reveal sweep left → right
    g.beginPath(); g.rect(0, 0, 60 + (W - 120) * Math.min(1, p * 1.15), Hh); g.clip();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'italic 500 128px "Playfair Display", Georgia, serif';
    neonText(g, 'Happy Birthday,', W / 2, 205, '#ffb3e4', '#ff2fa8');
    g.font = 'italic 600 205px "Playfair Display", Georgia, serif';
    neonText(g, 'Christelle', W / 2, 410, '#ffe0a0', '#ff9a1f');
    g.restore();
    if (p > 0.85) {
      const a = Math.min(1, (p - 0.85) / 0.15);
      g.globalAlpha = a; g.font = '700 46px "DM Sans", Arial'; g.letterSpacing = '18px';
      neonText(g, '✦  MAFIA PRINCESS  ·  DEC 7  ✦', W / 2, 545, '#c9f2ff', '#62d6ff');
      g.globalAlpha = 1;
    }
    tex.needsUpdate = true;
  }
  draw(0);
  return { mesh, draw };
}
function neonText(g, s, x, y, core, glow) {
  g.shadowColor = glow; g.shadowBlur = 60; g.fillStyle = glow; g.fillText(s, x, y);
  g.shadowBlur = 24; g.fillText(s, x, y);
  g.shadowBlur = 8; g.fillStyle = core; g.fillText(s, x, y);
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

// ---------------- Fireworks ----------------
export class Fireworks {
  constructor(scene, onBurst) {
    this.scene = scene; this.onBurst = onBurst; this.items = []; this.rockets = [];
    this.palette = [[1, 0.6, 0.15], [1, 0.18, 0.6], [0.3, 0.75, 1], [1, 0.85, 0.5], [0.75, 0.3, 1]];
    this.flashes = [0, 1].map(() => { const l = new THREE.PointLight(0xffffff, 0, 170, 1.3); /* not added to the scene (shader cost) */ return { l, t: 9 }; });
    this.fi = 0;
  }
  launch(from, to, color) {
    const s = glowSprite(0xffd9a0, 1.2, 0.9); s.position.copy(from); this.scene.add(s);
    this.rockets.push({ s, from: from.clone(), to: to.clone(), t: 0, dur: 1.0 + Math.random() * 0.4, color });
  }
  burst(pos, color) {
    const N = 320;
    const geo = new THREE.BufferGeometry();
    const p = new Float32Array(N * 3), v = new Float32Array(N * 3), c = new Float32Array(N * 3);
    const col = color || this.palette[(Math.random() * this.palette.length) | 0];
    const col2 = this.palette[(Math.random() * this.palette.length) | 0];
    const speed = 18 + Math.random() * 9;
    for (let i = 0; i < N; i++) {
      const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      const sp = speed * (0.85 + Math.random() * 0.15) * (i % 5 === 0 ? 0.55 : 1);
      v[i * 3] = r * Math.cos(th) * sp; v[i * 3 + 1] = u * sp; v[i * 3 + 2] = r * Math.sin(th) * sp;
      p[i * 3] = pos.x; p[i * 3 + 1] = pos.y; p[i * 3 + 2] = pos.z;
      const cc = i % 5 === 0 ? col2 : col;
      c[i * 3] = cc[0] * 0.8; c[i * 3 + 1] = cc[1] * 0.8; c[i * 3 + 2] = cc[2] * 0.8;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
    const m = new THREE.PointsMaterial({ size: 2.7, map: GLOW, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false });
    const pts = new THREE.Points(geo, m); pts.frustumCulled = false; this.scene.add(pts);
    const fl = this.flashes[this.fi++ % this.flashes.length]; fl.l.color.setRGB(col[0], col[1], col[2]); fl.l.position.copy(pos); fl.t = 0;
    this.items.push({ pts, v, t: 0, life: 2.6 + Math.random() * 0.6 });
    this.onBurst && this.onBurst(pos);
  }
  update(dt) {
    for (const f of this.flashes) { f.t += dt; f.l.intensity = Math.max(0, 300 * (1 - f.t * 2.2)); }
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i]; r.t += dt / r.dur;
      const e = 1 - Math.pow(1 - Math.min(1, r.t), 2);
      r.s.position.lerpVectors(r.from, r.to, e); r.s.position.x += Math.sin(r.t * 20) * 0.15;
      if (r.t >= 1) { this.scene.remove(r.s); this.burst(r.to, r.color); this.rockets.splice(i, 1); }
    }
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i]; it.t += dt;
      const a = it.pts.geometry.attributes.position.array, v = it.v;
      const drag = Math.exp(-1.6 * dt);
      for (let k = 0; k < v.length; k += 3) {
        v[k] *= drag; v[k + 1] = v[k + 1] * drag - 6.5 * dt; v[k + 2] *= drag;
        a[k] += v[k] * dt; a[k + 1] += v[k + 1] * dt; a[k + 2] += v[k + 2] * dt;
      }
      it.pts.geometry.attributes.position.needsUpdate = true;
      const f = it.t / it.life;
      it.pts.material.opacity = Math.max(0, 1 - f * f) * (0.85 + Math.random() * 0.15);
      it.pts.material.size = 2.7 * (1 - f * 0.4);
      if (it.t > it.life) { this.scene.remove(it.pts); it.pts.geometry.dispose(); it.pts.material.dispose(); this.items.splice(i, 1); }
    }
  }
  clear() { for (const it of this.items) { this.scene.remove(it.pts); } for (const r of this.rockets) this.scene.remove(r.s); this.items = []; this.rockets = []; }
}
