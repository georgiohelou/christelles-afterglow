// Christelle v2 — glam look.
// Body/suit + skeleton + animations: Microsoft Rocketbox "Business_Female_04" (MIT, (c) 2020 Microsoft).
// Head/face (slimmer oval, fair skin, grey-green eyes): Microsoft Rocketbox "Female_Adult_08" (MIT), bound to the
// same Bip01 skeleton. Long wavy hair, makeup, suit fabric, gold jewellery and heels are generated in code.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const base = './assets/char/', base2 = './assets/char2/';
const Q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
// Canvas → DataTexture: pixels are copied to CPU memory right after drawing, so a GPU-process reset / 2D-canvas
// context loss in the full game cannot blank the texture (CanvasTextures re-read the canvas on every re-upload).
const canvasData = c => {
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height);
  const t = new THREE.DataTexture(new Uint8Array(d.data.buffer.slice(0)), c.width, c.height, THREE.RGBAFormat);
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
};
const texFrom = (src, srgb = true) => { const t = src instanceof HTMLCanvasElement ? canvasData(src) : new THREE.Texture(src); t.needsUpdate = true; t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
const canvasOf = (img, W = img.width, H = img.height) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, W, H); return [c, g]; };
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
// bind-pose geometry → world transform of a skinned mesh (identical for all bones in the bind pose)
function bindXform(mesh) {
  if (mesh.userData.bindX) return mesh.userData.bindX;
  const sk = mesh.skeleton, M = new THREE.Matrix4().copy(mesh.matrixWorld).multiply(mesh.bindMatrixInverse).multiply(sk.bones[0].matrixWorld).multiply(sk.boneInverses[0]).multiply(mesh.bindMatrix);
  return (mesh.userData.bindX = M);
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------------------------------------------------------
// HEAD TEXTURE: recolour the scalp hair to dark chocolate/auburn, porcelain skin, glam makeup.
// Coordinates are in the 2048² Female_Adult_08 head UV layout.
// Which head triangles are hair? Sample the original A08 texture at each triangle's corners + centroid:
// hair islands are dark brown (luma < ~95), skin is light. Eyeball / mouth islands are excluded.
function hairTriangles(geo, img, bindM) {
  if (hairTriangles.cache) return hairTriangles.cache;
  const P = geo.attributes.position, vv = new THREE.Vector3();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  const W = c.width, d = g.getImageData(0, 0, W, W).data, U = geo.attributes.uv, I = geo.index.array;
  const lum = (u, v) => { const x = Math.min(W - 1, Math.max(0, Math.round(u * W))), y = Math.min(W - 1, Math.max(0, Math.round(v * W))), i = (y * W + x) * 4; return 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; };
  let probe = 0; for (let i = 0; i < d.length; i += 4097) probe += d[i] + d[i + 1];
  const blank = probe === 0; if (blank) console.warn('[christelle2] canvas readback blank; hair mask from geometry');
  const out = new Uint8Array(I.length / 3);
  for (let t = 0; t < I.length; t += 3) {
    if (blank) { let hair = 0, chest = false; for (let k = 0; k < 3; k++) { vv.fromBufferAttribute(P, I[t + k]).applyMatrix4(bindM); if (vv.y < 1.5 && vv.z > -0.03 && Math.abs(vv.x) < 0.1) chest = true; if (vv.y > 1.705 || (vv.y > 1.45 && vv.z < -0.04)) hair++; } out[t / 3] = chest ? 2 : hair === 3 ? 1 : 0; continue; }
    let su = 0, sv = 0, dark = 0;
    for (let k = 0; k < 3; k++) { const u = U.getX(I[t + k]), v = U.getY(I[t + k]); su += u; sv += v; if (lum(u, v) < 95) dark++; }
    su /= 3; sv /= 3; if (lum(su, sv) < 95) dark += 2;
    const px = su * W, py = sv * W;
    if (Math.hypot(px - 538, py - 1908) < 160 || (px < 330 && py > 1300)) continue;
    let chest = false; for (let k = 0; k < 3; k++) { vv.fromBufferAttribute(P, I[t + k]).applyMatrix4(bindM); if (vv.y < 1.5 && vv.z > -0.02 && Math.abs(vv.x) < 0.09) chest = true; }
    out[t / 3] = chest ? 2 : (dark >= 3 ? 1 : 0);      // 2 = neck/chest skin (never hair)
  }
  return (hairTriangles.cache = out);
}
function paintHead(img, geo, bindM) {
  const [c, g] = canvasOf(img);
  const W = c.width, d = g.getImageData(0, 0, W, W), p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    let r = p[i], gg = p[i + 1], b = p[i + 2];
    const lum = 0.3 * r + 0.59 * gg + 0.11 * b;
    const x = (i / 4) % W, y = Math.floor(i / 4 / W);
    const inEye = x < 700 && y > 1700;                     // eyeball / mouth islands
    // hair = dark & not reddish-skin
    const skinness = (r - b) / (r + 1);
    const hairW = inEye ? 0 : smooth(120, 80, lum) * smooth(0.62, 0.45, skinness + (lum > 100 ? 0.1 : 0));
    if (hairW > 0) {
      const t = Math.pow(Math.min(1, lum / 125), 1.25);
      const hr = 16 + t * 42, hg = 9 + t * 22, hb = 6 + t * 14;   // deep chocolate → auburn sheen
      r = r + (hr - r) * hairW; gg = gg + (hg - gg) * hairW; b = b + (hb - b) * hairW;
    }
    // porcelain-warm skin: lift and slightly desaturate skin pixels
    const skinW = (1 - hairW) * (inEye ? 0 : smooth(90, 150, lum));
    if (skinW > 0) {
      const l2 = Math.min(255, lum * 1.1 + 18);
      const tr = l2 * 1.04 + 6, tg = l2 * 0.9 + 4, tb = l2 * 0.8 + 2;
      r = r + (tr - r) * 0.55 * skinW; gg = gg + (tg - gg) * 0.55 * skinW; b = b + (tb - b) * 0.55 * skinW;
    }
    p[i] = Math.min(255, r); p[i + 1] = Math.min(255, gg); p[i + 2] = Math.min(255, b);
  }
  g.putImageData(d, 0, 0);
  const cx = 1027;
  // ---- scalp: A08 relied on hair cards, so its upper forehead/temples are bare. Paint hair above a natural hairline ----
  const hair = document.createElement('canvas'); hair.width = hair.height = W;
  const rough = document.createElement('canvas'); rough.width = rough.height = W;   // white where hair → high roughness
  {
    const h = hair.getContext('2d', { willReadFrequently: true });
    h.fillStyle = 'rgb(19,10,7)'; h.fillRect(0, 0, W, W);
    seed = 77; h.lineCap = 'round';
    for (let i = 0; i < 9000; i++) {
      const x0 = rnd() * W, y0 = rnd() * W, len = 60 + rnd() * 160, t = Math.pow(rnd(), 1.7);
      const dir = (x0 - cx) / 520;                          // strands sweep away from the part, toward the sides
      h.strokeStyle = `rgba(${22 + t * 62 | 0},${12 + t * 36 | 0},${8 + t * 24 | 0},${0.35 + rnd() * 0.5})`; h.lineWidth = 1 + rnd() * 2.2;
      h.beginPath(); h.moveTo(x0, y0); h.quadraticCurveTo(x0 + dir * len * 0.5, y0 - len * 0.3, x0 + dir * len, y0 - len * 0.2 + (rnd() - 0.5) * 20); h.stroke();
    }
    // mask = everything above/outside the hairline in the face island, soft-edged
    const m = document.createElement('canvas'); m.width = m.height = W; const mg = m.getContext('2d', { willReadFrequently: true });
    mg.fillStyle = '#fff'; mg.fillRect(cx - 420, 0, 840, 1000);
    mg.filter = 'blur(7px)'; mg.globalCompositeOperation = 'destination-out'; mg.fillStyle = '#000';
    const half = [[0, 352], [90, 358], [180, 374], [255, 400], [305, 442], [335, 500], [352, 580], [360, 680], [366, 800], [370, 900]];
    mg.beginPath(); half.forEach(([dx, y], i) => (i ? mg.lineTo(cx + dx, y) : mg.moveTo(cx + dx, y)));
    mg.lineTo(cx + 370, 1100); mg.lineTo(cx - 370, 1100);
    for (let i = half.length - 1; i >= 0; i--) mg.lineTo(cx - half[i][0], half[i][1]);
    mg.closePath(); mg.fill();
    mg.filter = 'none'; rough.getContext('2d', { willReadFrequently: true }).drawImage(m, 0, 0); mg.globalCompositeOperation = 'source-in'; mg.drawImage(hair, 0, 0);
    // fine baby hairs breaking up the hairline
    g.drawImage(m, 0, 0);
    g.lineCap = 'round';
    for (let i = 0; i < 260; i++) {
      const t = rnd(), k = Math.min(half.length - 2, Math.floor(t * (half.length - 1))), f = t * (half.length - 1) - k;
      const dx = half[k][0] + (half[k + 1][0] - half[k][0]) * f, y = half[k][1] + (half[k + 1][1] - half[k][1]) * f, sd = rnd() < 0.5 ? -1 : 1;
      g.strokeStyle = `rgba(40,22,15,${0.25 + rnd() * 0.35})`; g.lineWidth = 0.8 + rnd();
      const L = 8 + rnd() * 14; g.beginPath(); g.moveTo(cx + sd * dx, y + 6); g.lineTo(cx + sd * (dx + (rnd() - 0.3) * 6), y - L); g.stroke();
    }
  }
  const soft = (px, fn) => { g.save(); g.filter = `blur(${px}px)`; fn(); g.restore(); };
  const blob = (x, y, rx, ry, col, a, op = 'source-over') => {
    g.save(); g.globalCompositeOperation = op; g.translate(x, y); g.scale(1, ry / rx);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx); gr.addColorStop(0, `rgba(${col},${a})`); gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rx, 0, Math.PI * 2); g.fill(); g.restore();
  };
  // the rest of A08's hair volume (back/sides/curtain): repaint whole UV islands by 3D position, not by colour
  if (geo) {
    const P = geo.attributes.position, U = geo.attributes.uv, I = geo.index.array, v = new THREE.Vector3();
    const triHair = hairTriangles(geo, img, bindM);
    const m = document.createElement('canvas'); m.width = m.height = W; const mg = m.getContext('2d', { willReadFrequently: true });
    mg.fillStyle = mg.strokeStyle = '#fff'; mg.lineWidth = 4; mg.lineJoin = 'round';
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t], b = I[t + 1], c3 = I[t + 2];
      if (triHair[t / 3] !== 1) continue;
      const ux = U.getX(a) * W, uy = U.getY(a) * W;
      if (Math.hypot(ux - 538, uy - 1908) < 160 || (ux < 330 && uy > 1300)) continue;   // never the eyeball / mouth islands
      mg.beginPath(); mg.moveTo(ux, uy); mg.lineTo(U.getX(b) * W, U.getY(b) * W); mg.lineTo(U.getX(c3) * W, U.getY(c3) * W); mg.closePath(); mg.fill(); mg.stroke();
    }
    rough.getContext('2d', { willReadFrequently: true }).drawImage(m, 0, 0); mg.globalCompositeOperation = 'source-in'; mg.drawImage(hair, 0, 0);
    g.drawImage(m, 0, 0);
    // neck/chest skin: any dark texel there (island edge bleed) becomes porcelain skin — no dark crescent at the neckline
    const cm = document.createElement('canvas'); cm.width = cm.height = W; const cg = cm.getContext('2d', { willReadFrequently: true }); cg.fillStyle = cg.strokeStyle = '#fff'; cg.lineWidth = 6; cg.lineJoin = 'round';
    for (let t = 0; t < I.length; t += 3) { if (triHair[t / 3] !== 2) continue; const a = I[t], b = I[t + 1], c3 = I[t + 2]; cg.beginPath(); cg.moveTo(U.getX(a) * W, U.getY(a) * W); cg.lineTo(U.getX(b) * W, U.getY(b) * W); cg.lineTo(U.getX(c3) * W, U.getY(c3) * W); cg.closePath(); cg.fill(); cg.stroke(); }
    const md = cg.getImageData(0, 0, W, W).data, dd = g.getImageData(0, 0, W, W), q = dd.data;
    for (let i = 0; i < q.length; i += 4) { if (!md[i + 3]) continue; const l = 0.3 * q[i] + 0.59 * q[i + 1] + 0.11 * q[i + 2]; if (l < 150) { const k = smooth(150, 90, l); q[i] += (232 - q[i]) * k; q[i + 1] += (196 - q[i + 1]) * k; q[i + 2] += (178 - q[i + 2]) * k; } }
    g.putImageData(dd, 0, 0);
  }
  // contour + blush: soft rose on the cheekbones, shade under them for definition
  for (const s of [-1, 1]) {
    blob(cx + s * 205, 705, 120, 70, '150,80,70', 0.16, 'multiply');      // hollow under the cheekbone
    blob(cx + s * 175, 660, 85, 52, '232,120,120', 0.32);                  // blush
    blob(cx + s * 145, 540, 75, 42, '120,70,75', 0.22, 'multiply');        // lid shadow (soft taupe-rose)
    blob(cx + s * 175, 532, 40, 24, '90,45,45', 0.22, 'multiply');         // outer-V depth
  }
  // eyes: mirrored about the face centre. Outer corner (830,590), lid top (882,553), inner corner (935,585).
  for (const s of [-1, 1]) {
    const X = x => cx + s * (cx - x);
    // eyeliner: a tapered stroke built from overlapping arcs, plus a soft wing; drawn blurred so the edge is soft
    soft(1.4, () => {
      g.strokeStyle = 'rgba(18,8,8,0.92)'; g.lineCap = 'round';
      for (let k = 0; k < 7; k++) {
        const w = 2 + k * 0.9, off = k * 0.6;
        g.lineWidth = w; g.beginPath();
        g.moveTo(X(928 - k * 6), 583 - off * 0.3);
        g.bezierCurveTo(X(905), 556 - off, X(860), 552 - off, X(832), 586 - off);
        g.stroke();
      }
      // wing
      g.fillStyle = 'rgba(18,8,8,0.9)'; g.beginPath();
      g.moveTo(X(846), 571); g.quadraticCurveTo(X(826), 580, X(804), 566); g.quadraticCurveTo(X(826), 588, X(842), 588); g.closePath(); g.fill();
    });
    // lashes: fine curved hairs along the lid, longer to the outside
    g.strokeStyle = 'rgba(15,8,8,0.85)'; g.lineCap = 'round';
    for (let k = 0; k <= 22; k++) {
      const t = k / 22, bx = 930 - t * 96, by = 583 - Math.sin(t * Math.PI) * 30 + (t > 0.85 ? (t - 0.85) * 20 : 0);
      const L = 6 + t * 10;
      g.lineWidth = 1.6; g.beginPath(); g.moveTo(X(bx), by); g.quadraticCurveTo(X(bx - 3 - t * 4), by - L * 0.7, X(bx - 6 - t * 9), by - L); g.stroke();
    }
    // lower lash line, very soft
    soft(1.5, () => { g.strokeStyle = 'rgba(60,30,30,0.45)'; g.lineWidth = 2; g.beginPath(); g.moveTo(X(920), 596); g.quadraticCurveTo(X(880), 606, X(838), 594); g.stroke(); });
    // brows: fuller, darker, softly arched; feathered with many fine hair strokes
    const browPt = t => { // inner (t=0) → outer (t=1)
      const x = 975 - t * 170, y = 528 - Math.sin(Math.min(1, t / 0.68) * Math.PI * 0.5) * 30 + Math.max(0, t - 0.68) * 52;
      return [x, y];
    };
    soft(2.2, () => {
      g.fillStyle = 'rgba(34,18,13,0.8)'; g.beginPath();
      for (let k = 0; k <= 20; k++) { const [x, y] = browPt(k / 20); const th = 11 * (1 - k / 20) + 4; k ? g.lineTo(X(x), y - th) : g.moveTo(X(x), y - th); }
      for (let k = 20; k >= 0; k--) { const [x, y] = browPt(k / 20); const th = 9 * (1 - k / 20) + 3; g.lineTo(X(x), y + th); }
      g.closePath(); g.fill();
    });
    g.lineWidth = 1.3; seed = 11 + s;
    for (let k = 0; k < 140; k++) {
      const t = rnd(), [x, y] = browPt(t), th = 9 * (1 - t) + 2, oy = (rnd() * 2 - 1) * th;
      g.strokeStyle = `rgba(${28 + rnd() * 20},${14 + rnd() * 10},${10 + rnd() * 8},${0.5 + rnd() * 0.4})`;
      const ang = t < 0.25 ? -1.2 : -0.35; const len = 9 + rnd() * 8;
      g.beginPath(); g.moveTo(X(x), y + oy); g.lineTo(X(x - Math.cos(ang) * len), y + oy + Math.sin(ang) * len * (t < 0.25 ? 1 : 0.4)); g.stroke();
    }
  }
  // lips: deep classic red, full shape with cupid's bow, soft edge, satin highlight
  soft(2.2, () => {
    g.fillStyle = 'rgba(176,10,34,1)'; g.beginPath();
    g.moveTo(cx - 110, 838);
    g.bezierCurveTo(cx - 80, 812, cx - 42, 784, cx - 15, 791); g.quadraticCurveTo(cx, 800, cx + 15, 791);
    g.bezierCurveTo(cx + 42, 784, cx + 80, 812, cx + 110, 838);
    g.bezierCurveTo(cx + 72, 898, cx - 72, 898, cx - 110, 838); g.closePath(); g.fill();
  });
  soft(2, () => { g.strokeStyle = 'rgba(60,0,10,0.7)'; g.lineWidth = 4; g.beginPath(); g.moveTo(cx - 104, 838); g.bezierCurveTo(cx - 50, 845, cx + 50, 845, cx + 104, 838); g.stroke(); });
  blob(cx + 8, 862, 34, 9, '255,200,205', 0.35);
  // irises: a touch more green-grey
  blob(538, 1908, 36, 36, '120,150,120', 0.25, 'overlay');
  blob(524, 1893, 9, 9, '255,255,255', 0.9);
  // roughness map (G channel): skin 0.5, painted hair 0.85
  const rc = document.createElement('canvas'); rc.width = rc.height = W; const rg = rc.getContext('2d', { willReadFrequently: true });
  rg.fillStyle = 'rgb(0,128,0)'; rg.fillRect(0, 0, W, W);
  const tint = document.createElement('canvas'); tint.width = tint.height = W; const tg = tint.getContext('2d', { willReadFrequently: true });
  tg.drawImage(rough, 0, 0); tg.globalCompositeOperation = 'source-in'; tg.fillStyle = 'rgb(0,220,0)'; tg.fillRect(0, 0, W, W);
  rg.drawImage(tint, 0, 0);
  c.roughCanvas = rc;
  return c;
}


// ---------------------------------------------------------------------------------------------------------------
// HAIR: long, voluminous, glossy chocolate waves built from ~120 alpha-textured cards in 4 layers.
function strandTexture() {
  const W = 512, H = 1024, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true });
  seed = 1234;
  // semi-opaque underlayer so cards read as a mass, with feathered sides
  const under = g.createLinearGradient(0, 0, W, 0);
  under.addColorStop(0, 'rgba(26,12,8,0)'); under.addColorStop(0.18, 'rgba(26,12,8,0.75)'); under.addColorStop(0.82, 'rgba(26,12,8,0.75)'); under.addColorStop(1, 'rgba(26,12,8,0)');
  g.fillStyle = under; g.fillRect(0, 0, W, H * 0.86);
  const vfade = g.createLinearGradient(0, H * 0.7, 0, H * 0.9); vfade.addColorStop(0, 'rgba(26,12,8,0.75)'); vfade.addColorStop(1, 'rgba(26,12,8,0)');
  g.fillStyle = vfade; g.save(); g.beginPath(); g.rect(0, H * 0.7, W, H * 0.2); g.clip(); g.globalCompositeOperation = 'destination-out'; g.restore();
  g.lineCap = 'round';
  for (let i = 0; i < 1400; i++) {
    const u = rnd(), x0 = u * W;
    const edge = Math.min(u, 1 - u);                         // 0 at card edge
    const end = H * (0.78 + rnd() * 0.22) * (0.75 + 0.25 * smooth(0, 0.2, edge));
    const tone = Math.pow(rnd(), 1.6), au = rnd() < 0.32;     // mostly deep chocolate, a few auburn strands
    const r = 20 + tone * (au ? 100 : 64), gg = 10 + tone * (au ? 36 : 38), b = 7 + tone * (au ? 20 : 26);
    const a = (0.45 + rnd() * 0.5) * (0.35 + 0.65 * smooth(0, 0.16, edge));
    const w = 0.8 + rnd() * 2.2, ph = rnd() * 6.28, drift = (rnd() - 0.5) * 18;
    const xs = y => x0 + drift * (y / end) + Math.sin(y / 90 + ph) * 3;
    g.strokeStyle = `rgba(${r | 0},${gg | 0},${b | 0},${a})`; g.lineWidth = w;
    g.beginPath(); g.moveTo(xs(0), 0); for (let y = 8; y <= end * 0.82; y += 8) g.lineTo(xs(y), y); g.stroke();
    g.strokeStyle = `rgba(${r | 0},${gg | 0},${b | 0},${a * 0.55})`; g.lineWidth = w * 0.6;
    g.beginPath(); g.moveTo(xs(end * 0.8), end * 0.8); for (let y = end * 0.8; y <= end; y += 8) g.lineTo(xs(y), y); g.stroke();
  }
  // soft roots: fade alpha over the first few percent so card starts melt into the scalp
  g.save(); g.beginPath(); g.rect(0, 0, W, H * 0.07); g.clip(); g.globalCompositeOperation = 'destination-in';
  const rf = g.createLinearGradient(0, 0, 0, H * 0.07); rf.addColorStop(0, 'rgba(0,0,0,0.15)'); rf.addColorStop(1, 'rgba(0,0,0,1)');
  g.fillStyle = rf; g.fillRect(0, 0, W, H * 0.07); g.restore();
  const t = canvasData(c); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function surfaceTables(bodyMesh) {
  // back / front surface of the torso in bind pose, for draping the hair (arms excluded).
  const geo = bodyMesh.geometry, P = geo.attributes.position, SI = geo.attributes.skinIndex, SW = geo.attributes.skinWeight;
  const names = bodyMesh.skeleton.bones.map(b => b.name), M = bindXform(bodyMesh), v = new THREE.Vector3();
  const Y0 = 0.85, NY = 75, X0 = -0.3, NX = 30;                // 1 cm in y, 2 cm in x
  const zmin = new Float32Array(NY * NX).fill(9), zmax = new Float32Array(NY * NX).fill(-9);
  for (let i = 0; i < P.count; i++) {
    let best = 0, bw = 0; for (let k = 0; k < 4; k++) { const w = SW.getComponent(i, k); if (w > bw) { bw = w; best = SI.getComponent(i, k); } }
    if (/Arm|Forearm|Hand|Finger/.test(names[best])) continue;
    v.fromBufferAttribute(P, i).applyMatrix4(M);
    const iy = Math.floor((v.y - Y0) / 0.01), ix = Math.floor((v.x - X0) / 0.02);
    if (iy < 0 || iy >= NY || ix < 0 || ix >= NX) continue;
    const j = iy * NX + ix; zmin[j] = Math.min(zmin[j], v.z); zmax[j] = Math.max(zmax[j], v.z);
  }
  const look = (arr, y, x, fb) => {
    const iy = Math.max(0, Math.min(NY - 1, Math.floor((y - Y0) / 0.01)));
    let best = fb;
    for (let dx = 0; dx < NX; dx++) for (const sg of [1, -1]) {
      const ix = Math.floor((x - X0) / 0.02) + sg * dx; if (ix < 0 || ix >= NX) continue;
      // take the extreme over a ±2 cm band in y for smoothness
      let e = null; for (let dy = -2; dy <= 2; dy++) { const yy = iy + dy; if (yy < 0 || yy >= NY) continue; const val = arr[yy * NX + ix]; if (Math.abs(val) < 5) e = e === null ? val : (arr === zmin ? Math.min(e, val) : Math.max(e, val)); }
      if (e !== null) return e;
    }
    return best;
  };
  return { back: (y, x) => look(zmin, y, x, -0.12), front: (y, x) => look(zmax, y, x, 0.1) };
}

function buildHair(model, headMesh, bodyMesh, bone) {
  // ---- scalp sampler: ray-cast the (bind-pose) head mesh from outside toward the skull centre ----
  const C = new THREE.Vector3(0, 1.625, -0.05);
  const scalpGeo = headMesh.geometry.clone(); scalpGeo.applyMatrix4(bindXform(headMesh));
  const scalp = new THREE.Mesh(scalpGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); scalp.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  const rawR = dir => {
    ray.set(C.clone().addScaledVector(dir, 0.4), dir.clone().negate()); ray.far = 0.4;
    const hit = ray.intersectObject(scalp, false)[0];
    return hit ? 0.4 - hit.distance : 0.1;
  };
  const surf = (dir, h) => { // smoothed scalp radius along dir (unit) + h: max of the hit and a 9-tap blur (no lumps, no poke-through)
    const a = new THREE.Vector3(0, 1, 0).cross(dir); if (a.lengthSq() < 1e-6) a.set(1, 0, 0); a.normalize();
    const b = new THREE.Vector3().crossVectors(dir, a).normalize();
    let sum = 0, mx = 0, n = 0;
    for (const [u, v] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) {
      const d = dir.clone().addScaledVector(a, u * 0.16).addScaledVector(b, v * 0.16).normalize(), r = rawR(d); sum += r; n++; if (!u && !v) mx = r;
    }
    return C.clone().addScaledVector(dir, Math.max(mx, sum / n) + h);
  };
  const dirA = (phi, e) => new THREE.Vector3(Math.sin(phi) * Math.cos(e), Math.sin(e), -Math.cos(phi) * Math.cos(e));
  const S = surfaceTables(bodyMesh);
  const D = Math.PI / 180;

  // ---- skeleton: Head + spring "sway" bones hung from the upper spine ----
  const spine2 = bone('Bip01_Spine2'), headB = bone('Bip01_Head');
  const mkBone = (name, parent, worldPos) => { const b = new THREE.Bone(); b.name = name; parent.add(b); parent.updateMatrixWorld(true); b.position.copy(parent.worldToLocal(worldPos.clone())); b.updateMatrixWorld(true); return b; };
  const swayB1 = mkBone('c2_HairSwayBack', spine2, new THREE.Vector3(0, 1.5, -0.13));
  const swayB2 = mkBone('c2_HairSwayBack2', swayB1, new THREE.Vector3(0, 1.25, -0.17));
  const swayF = mkBone('c2_HairSwayFront', spine2, new THREE.Vector3(0, 1.5, -0.02));
  const bones = [headB, swayB1, swayB2, swayF, spine2];

  const pos = [], uv = [], col = [], sIdx = [], sW = [], idx = [], tan = [];
  const tmp = new THREE.Vector3();
  const addCard = (pts, opt) => {
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const N = opt.segs || 70, P = curve.getSpacedPoints(N), len = curve.getLength();
    const base = pos.length / 3, ACROSS = 5;
    let along = 0, prevW = null;
    for (let i = 0; i <= N; i++) {
      const p = P[i], s = i / N;
      if (i) along += P[i].distanceTo(P[i - 1]);
      const T = curve.getTangentAt(Math.min(0.999, s));
      // outward normal of the hair mass: from the skull centre on the head, from the body axis below it
      const onHead = smooth(opt.exitY - 0.06, opt.exitY + 0.03, p.y);
      const Oh = p.clone().sub(C).normalize(), Ob = new THREE.Vector3(p.x, 0, p.z - (opt.front ? -0.02 : -0.03)).normalize();
      const O = Ob.lerp(Oh, onHead).normalize();
      // width direction: rotation-minimising transport of the previous frame, gently pulled toward T×O (no flips)
      const ideal = new THREE.Vector3().crossVectors(T, O); const il = ideal.length(); ideal.normalize();
      let Wv;
      if (!prevW) Wv = ideal.clone();
      else {
        Wv = prevW.clone().addScaledVector(T, -prevW.dot(T)).normalize();
        if (ideal.dot(Wv) < 0) ideal.negate();
        Wv.lerp(ideal, 0.25 * Math.min(1, il * 1.5)).addScaledVector(T, 0).normalize();
        Wv.addScaledVector(T, -Wv.dot(T)).normalize();
      }
      prevW = Wv.clone();
      const tw = Q.get("notw") ? 0 : Math.sin(along * 30 + opt.phase) * 0.12 * smooth(0.05, 0.25, s);   // twist with the wave → glossy bands
      Wv = Wv.clone().applyAxisAngle(T, tw);
      const Nn = new THREE.Vector3().crossVectors(Wv, T).normalize();
      if (Q.get('dbgw') && base === 0 && i % 4 === 0) console.log('DBG', i, 'p', p.toArray().map(v => v.toFixed(3)).join(','), 'T', T.toArray().map(v => v.toFixed(2)).join(','), 'O', O.toArray().map(v => v.toFixed(2)).join(','), 'W', Wv.toArray().map(v => v.toFixed(2)).join(','));
      const wid = opt.width * (0.38 + 0.62 * smooth(0, 0.22, s)) * (1 - 0.45 * smooth(0.7, 1, s));
      // weights
      const yb = p.y; let w = [0, 0, 0, 0, 0];
      if (!opt.front) { const a = smooth(opt.exitY + 0.02, opt.exitY - 0.12, yb), b2 = smooth(1.36, 1.12, yb); w = [1 - a, a * (1 - b2), a * b2, 0, 0]; }
      else { const a = smooth(opt.exitY + 0.02, opt.exitY - 0.12, yb); w = [1 - a, 0, 0, a * 0.8, a * 0.2]; }
      const shade = opt.shade * (0.55 + 0.45 * smooth(0, 0.35, s)) * (1 - 0.3 * onHead);   // darker over the scalp (self-shadowed roots)
      for (let k = 0; k < ACROSS; k++) {
        const f = k / (ACROSS - 1) * 2 - 1;
        tmp.copy(p).addScaledVector(Wv, f * wid * 0.5).addScaledVector(Nn, (1 - f * f) * wid * 0.12);
        pos.push(tmp.x, tmp.y, tmp.z); tan.push(Wv.x, Wv.y, Wv.z, 1); uv.push(opt.u0 + (f * 0.5 + 0.5) * opt.du, s);
        if (opt.dbgCol) col.push(...opt.dbgCol); else col.push(shade, shade * 0.97, shade * 0.95);
        const order = [0, 1, 2, 3, 4].sort((x, y) => w[y] - w[x]).slice(0, 4);
        sIdx.push(...order); sW.push(...order.map(o => w[o]));
      }
    }
    for (let i = 0; i < N; i++) for (let k = 0; k < ACROSS - 1; k++) { const a = base + i * ACROSS + k; idx.push(a, a + ACROSS, a + 1, a + 1, a + ACROSS, a + ACROSS + 1); }
  };

  seed = 99;
  const layers = [
    { n: 30, h: 0.003, width: 0.085, shade: 0.55, len: 0.0, spread: 0.0 },
    { n: 34, h: 0.007, width: 0.075, shade: 0.72, len: 0.02, spread: 0.015 },
    { n: 34, h: 0.011, width: 0.07, shade: 0.88, len: 0.04, spread: 0.03 },
    { n: 26, h: 0.011, width: 0.06, shade: 1.0, len: 0.05, spread: 0.035 },
    { n: 34, h: 0.011, width: 0.07, shade: 0.7, len: 0.03, spread: 0.01, crown: true },   // dense crown from the part, framing the face
    // (a separate behind-the-ear curtain layer was tried and removed: it looped out into a 'bun' with spiky edges)   // curtain over/behind the ears   // swept back from the hairline
  ];
  const partX = 0.012;
  layers.forEach((L, li) => {
    const nMax = Q.get('hairn') ? +Q.get('hairn') : 999;
    for (let c = 0; c < Math.min(nMax, L.n); c++) {
      const sgn = c % 2 ? 1 : -1;
      const q = (Math.floor(c / 2) + 0.5 + (rnd() - 0.5) * 0.6) / Math.ceil(L.n / 2);   // 0 back … 1 front
      let phi0 = sgn * (0.06 + q * (Math.PI - 0.62));
      if (L.crown) phi0 = sgn * (1.05 + q * 1.5);
      if (L.side) phi0 = sgn * (1.3 + q * 0.45);
      const aphi = Math.abs(phi0), front = !L.top && !L.side && aphi > 1.62;
      // root on the part line (front hairline → crown), slightly off-centre parting
      const th = (48 + 92 * (1 - aphi / Math.PI)) * D;
      const th2 = L.crown ? th - 10 * D * smooth(1.8, 2.5, aphi) : th;   // crown cards start right at the front hairline
      const rootDir = new THREE.Vector3(partX + sgn * 0.006, Math.sin(th2), Math.cos(th2)).normalize();
      // exit: nape for the back, behind the ear for the sides, temple/cheek for face-framing locks
      let exitDir;
      if (L.side) exitDir = dirA(sgn * (1.45 + 0.12 * q), -30 * D);
      else if (!front) exitDir = dirA(sgn * Math.min(aphi, 1.42), (-40 + 14 * smooth(0.6, 1.5, aphi)) * D);
      else exitDir = dirA(sgn * (1.72 + 0.15 * smooth(1.6, 2.4, aphi)), -12 * D);
      let keys = [rootDir, exitDir];
      if (L.top) keys = [dirA(sgn * (Math.PI - 0.12 - q * 0.75), 40 * D), new THREE.Vector3(sgn * 0.3 * q, 1, -0.2).normalize(), dirA(sgn * 0.4 * q, 25 * D), (exitDir = dirA(sgn * 0.55 * q, -34 * D))];
      const pts = [];
      const NS = 7 * (keys.length - 1);
      for (let i = 0; i <= NS; i++) {
        const t = i / NS, seg = Math.min(keys.length - 2, Math.floor(t * (keys.length - 1))), f = t * (keys.length - 1) - seg;
        const d = keys[seg].clone().lerp(keys[seg + 1], f).normalize();   // great-circle-ish path over the skull
        pts.push(surf(d, L.h * (L.top ? 0.7 + 0.3 * t : 0.4 + 0.6 * t) + 0.002));
      }
      const exit = pts[pts.length - 1], exitY = exit.y;
      const phase = phi0 * 1.1 + li * 0.5 + rnd() * 0.5, amp = (0.022 + rnd() * 0.008) * (front ? 1.4 : 1), lam = 0.16 + rnd() * 0.02;
      const tipY = (front ? 1.13 : 1.02) - L.len - rnd() * 0.07 + (aphi > 1.2 && !front ? 0.04 : 0);
      const ex = exit.x, raw = [];
      const zbS = (y, x) => { let a = 0; for (let k = -3; k <= 3; k++) a += S.back(y + k * 0.015, x); return a / 7; };
      const zfS = (y, x) => { let a = -9; for (let k = -2; k <= 2; k++) a = Math.max(a, S.front(y + k * 0.015, x)); return a; };
      for (let y = exitY - 0.03; y > tipY; y -= 0.025) {
        const fall = exitY - y;
        let x, z;
        if (L.side) {
          const ramp = smooth(0, 0.45, fall);
          x = ex + (sgn * (0.15 + 0.02 * q + L.spread) - ex) * ramp;
          z = Math.min(exit.z - 0.015 * ramp, zbS(y, x) - 0.03);
        } else if (!front) {
          const ramp = smooth(0, 0.45, fall);
          const spread = 0.09 + 0.1 * smooth(1.52, 1.22, y) - 0.02 * smooth(1.2, 1.0, y) + L.spread;
          const sx = Math.sin(sgn * Math.min(aphi, 1.42));
          x = ex + (sx * spread - ex) * ramp;
          const zb = zbS(y, x) - 0.025 - L.h * 1.2 - 0.008 * Math.cos(aphi);
          z = Math.min(exit.z - 0.01 * ramp, zb);
        } else {
          const tx = sgn * (0.125 + L.spread * 0.6 + 0.02 * smooth(1.42, 1.2, y));
          x = ex + (tx - ex) * smooth(0, 0.26, fall);
          const zf = zfS(y, x) + 0.025 + L.h * 1.2;
          z = exit.z + (zf - exit.z) * smooth(0.03, 0.3, fall);
        }
        raw.push([x, y, z, fall]);
      }
      // smooth the envelope, then add the S-waves
      for (let i = 0; i < raw.length; i++) {
        let sx = 0, sz = 0, n = 0; for (let k = -2; k <= 2; k++) { const r = raw[Math.max(0, Math.min(raw.length - 1, i + k))]; sx += r[0]; sz += r[2]; n++; }
        let [x, y, z, fall] = raw[i]; x = i < 2 ? x : sx / n; z = i < 2 ? z : sz / n;
        if (!front) z = Math.min(z, raw[i][2] + 0.01);
        const grow = smooth(0.1, 0.38, fall);   // waves start below the head, so nothing lumps out behind the ears
        const ph = fall / lam * 6.283 + phase;
        const lat = new THREE.Vector3(-(z + 0.03), 0, x).normalize();     // tangent around the body axis
        const outv = new THREE.Vector3(x, 0, z + 0.03).normalize();
        const wl = Math.sin(ph) * amp * 0.55 * grow, wd = (0.5 + 0.5 * Math.cos(ph)) * amp * grow;
        x += lat.x * wl + outv.x * wd; z += lat.z * wl + outv.z * wd;
        pts.push(new THREE.Vector3(x, y, z));
      }
      if (Q.get('dbgpts') && li === 1 && c < 2) console.log('DBG', c, phi0.toFixed(2), pts.map(p => p.toArray().map(v => v.toFixed(3)).join(',')).join(' | '));
      addCard(pts, { dbgCol: Q.get('haircol') ? (front ? [0, 1, 1] : [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, 0, 1], [1, 1, 1]][li]) : null, width: L.width * (0.85 + rnd() * 0.3) * (front ? 0.7 : 1), shade: L.shade * 0.85 * (0.9 + rnd() * 0.2), exitY, front, phase, u0: rnd() * 0.5, du: 0.5 });
    }
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(sIdx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sW, 4));
  geo.setIndex(idx); geo.computeVertexNormals();
  geo.setAttribute('tangent', new THREE.Float32BufferAttribute(tan, 4));
  // taper the lower hair toward the spine so the waves fall long and narrow instead of spreading into a cape
  {
    geo.computeBoundingBox(); const bb = geo.boundingBox, P = geo.attributes.position;
    const top = bb.max.y, bot = bb.min.y, cx = (bb.min.x + bb.max.x) / 2, h = top - bot;
    if (h > 0.3 && h < 1.5) {
      const y0 = top - h * 0.3;   // below roughly shoulder height
      for (let i = 0; i < P.count; i++) { const y = P.getY(i); if (y >= y0) continue; const t = Math.min(1, (y0 - y) / (y0 - bot)); const k = 1 - 0.3 * t * t * (3 - 2 * t); P.setX(i, cx + (P.getX(i) - cx) * k); }
      P.needsUpdate = true; geo.computeBoundingSphere();
    }
  }
  const mat = new THREE.MeshPhysicalMaterial({
    map: strandTexture(), vertexColors: true, color: 0xffffff, side: THREE.DoubleSide,
    alphaTest: 0.32, alphaToCoverage: true, roughness: 0.5, metalness: 0, envMapIntensity: 0.32,
    anisotropy: 0.8, anisotropyRotation: Math.PI / 2, specularIntensity: 0.24, specularColor: new THREE.Color(0xd8a888),
    sheen: 0.12, sheenRoughness: 0.4, sheenColor: new THREE.Color(0x5a3420),
  });
  if (Q.get('hairdbg')) { mat.map = null; mat.alphaTest = 0; mat.wireframe = Q.get('hairdbg') === 'w'; }
  const mesh = Q.get('hairplain') ? new THREE.Mesh(geo, mat) : new THREE.SkinnedMesh(geo, mat); mesh.name = 'c2_hair';
  mesh.castShadow = true; mesh.frustumCulled = false;
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: mat.map, alphaTest: 0.4 });
  model.add(mesh); model.updateMatrixWorld(true);
  if (mesh.isSkinnedMesh) mesh.bind(new THREE.Skeleton(bones), new THREE.Matrix4());
  return { mesh, swayB1, swayB2, swayF };
}

// ---------------------------------------------------------------------------------------------------------------
// SUIT: warm ivory fabric with a fine twill detail normal, sheen; shoes repainted as champagne-gold/nude heels;
// wide-leg trousers flared toward the hem.
function weaveNormal() {
  const N = 128, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d', { willReadFrequently: true });
  const d = g.createImageData(N, N), H = (x, y) => Math.sin((x + y) / N * Math.PI * 2 * 10) * 0.6 + Math.sin((x - y * 0.5) / N * Math.PI * 2 * 22) * 0.25;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = H(x + 1, y) - H(x - 1, y), dy = H(x, y + 1) - H(x, y - 1), n = new THREE.Vector3(-dx, -dy, 2.2).normalize(), i = (y * N + x) * 4;
    d.data[i] = (n.x * 0.5 + 0.5) * 255; d.data[i + 1] = (n.y * 0.5 + 0.5) * 255; d.data[i + 2] = (n.z * 0.5 + 0.5) * 255; d.data[i + 3] = 255;
  }
  g.putImageData(d, 0, 0);
  const t = canvasData(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; return t;
}
function dominant(geo, i, names) { const SI = geo.attributes.skinIndex, SW = geo.attributes.skinWeight; let b = 0, bw = -1; for (let k = 0; k < 4; k++) { const w = SW.getComponent(i, k); if (w > bw) { bw = w; b = SI.getComponent(i, k); } } return names[b]; }

function dressBody(bodyMesh, bodyImg, bone) {
  const geo = bodyMesh.geometry, P = geo.attributes.position, UV = geo.attributes.uv, I = geo.index.array;
  const names = bodyMesh.skeleton.bones.map(b => b.name), M = bindXform(bodyMesh), Mi = M.clone().invert();
  const wp = i => new THREE.Vector3().fromBufferAttribute(P, i).applyMatrix4(M);
  // shoe triangles (feet below the ankle)
  const isShoeV = new Uint8Array(P.count);
  for (let i = 0; i < P.count; i++) { const n = dominant(geo, i, names); if (/Foot|Toe/.test(n) && wp(i).y < 0.125) isShoeV[i] = 1; }
  const [c, g] = canvasOf(bodyImg); const S = c.width;
  // warm the ivory: lift greys toward cream
  const d = g.getImageData(0, 0, S, S), p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i], gg = p[i + 1], b = p[i + 2], sat = (Math.max(r, gg, b) - Math.min(r, gg, b)) / 255;
    if (sat < 0.14) { const l = (r + gg + b) / 3; const L2 = 70 + l * 0.8; p[i] = Math.min(255, L2 * 1.06 + 8); p[i + 1] = Math.min(255, L2 * 1.0 + 4); p[i + 2] = Math.min(255, L2 * 0.9); }
  }
  g.putImageData(d, 0, 0);
  // metal/rough map: G = roughness, B = metalness
  const mr = document.createElement('canvas'); mr.width = mr.height = S; const mg = mr.getContext('2d', { willReadFrequently: true });
  mg.fillStyle = 'rgb(0,158,0)'; mg.fillRect(0, 0, S, S);
  const tri = (ctx, a, b, cc) => { ctx.beginPath(); ctx.moveTo(UV.getX(a) * S, UV.getY(a) * S); ctx.lineTo(UV.getX(b) * S, UV.getY(b) * S); ctx.lineTo(UV.getX(cc) * S, UV.getY(cc) * S); ctx.closePath(); ctx.fill(); ctx.stroke(); };
  g.save(); g.fillStyle = g.strokeStyle = 'rgb(222,176,122)'; g.lineWidth = 3; g.lineJoin = 'round';
  mg.fillStyle = mg.strokeStyle = 'rgb(0,80,170)'; mg.lineWidth = 3; mg.lineJoin = 'round';
  for (let t = 0; t < I.length; t += 3) if (isShoeV[I[t]] && isShoeV[I[t + 1]] && isShoeV[I[t + 2]]) { tri(g, I[t], I[t + 1], I[t + 2]); tri(mg, I[t], I[t + 1], I[t + 2]); }
  g.restore();
  // wide-leg flare: push lower-leg trouser vertices away from the shin axis, growing toward the hem
  const pos = P.array.slice(), v = new THREE.Vector3();
  for (const side of ['L', 'R']) {
    const knee = bone(`Bip01_${side}_Calf`).getWorldPosition(new THREE.Vector3()), ankle = bone(`Bip01_${side}_Foot`).getWorldPosition(new THREE.Vector3());
    for (let i = 0; i < P.count; i++) {
      if (isShoeV[i]) continue; const n = dominant(geo, i, names); if (!new RegExp(`${side}_(Calf|Foot|Thigh)`).test(n)) continue;
      v.copy(wp(i)); if (v.y > 0.62 || v.y < 0.06) continue;
      const t = (knee.y - v.y) / (knee.y - ankle.y), ax = knee.clone().lerp(ankle, Math.max(0, Math.min(1.2, t)));
      const out = new THREE.Vector3(v.x - ax.x, 0, v.z - ax.z); const r = out.length(); if (r < 1e-4) continue; out.divideScalar(r);
      const push = 0.04 * smooth(0.58, 0.14, v.y) * (out.z > 0 ? 1.0 : 0.75);
      v.addScaledVector(out, push).applyMatrix4(Mi); pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
    }
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.computeBoundingSphere();
  const mrTex = texFrom(mr, false);
  const mat = new THREE.MeshPhysicalMaterial({
    map: texFrom(c), normalMap: new THREE.TextureLoader().load(base + 'f020_body_normal.png', t => { t.flipY = false; }),
    roughnessMap: mrTex, metalnessMap: mrTex, roughness: 1, metalness: 1,
    sheen: 0.8, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xfff2e2),
  });
  mat.normalMap.flipY = false;
  const weave = weaveNormal();
  mat.onBeforeCompile = sh => {
    sh.uniforms.weaveMap = { value: weave };
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec3 wn = texture2D( weaveMap, vNormalMapUv * 90.0 ).xyz * 2.0 - 1.0; normal = normalize( normal + tbn * vec3( wn.xy * 0.22, 0.0 ) ); }`)
      .replace('void main() {', 'uniform sampler2D weaveMap;\nvoid main() {');
  };
  bodyMesh.material = mat;
}

// ---------------------------------------------------------------------------------------------------------------
// GOLD JEWELLERY
const GOLD = () => new THREE.MeshPhysicalMaterial({ color: 0xf5c66e, metalness: 1, roughness: 0.2, clearcoat: 0.4, clearcoatRoughness: 0.15, emissive: 0x2a1800, emissiveIntensity: 0.25 });
function chain(curve, count, R, r, mat, closed) {
  const geo = new THREE.TorusGeometry(R, r, 6, 12); geo.scale(1.45, 1, 1);
  const im = new THREE.InstancedMesh(geo, mat, count); im.castShadow = true;
  const m = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < count; i++) {
    const t = closed ? i / count : i / (count - 1), p = curve.getPointAt(t), T = curve.getTangentAt(t);
    let Z = new THREE.Vector3().crossVectors(T, up); if (Z.lengthSq() < 1e-6) Z.set(1, 0, 0); Z.normalize();
    if (i % 2) Z.applyAxisAngle(T, Math.PI / 2);
    const Y = new THREE.Vector3().crossVectors(Z, T).normalize();
    m.makeBasis(T, Y, Z).setPosition(p); im.setMatrixAt(i, m);
  }
  return im;
}
function crossSection(meshes, y, cz, band = 0.012) {
  // polar max radius of skin/suit vertices around (0, y, cz) — 48 bins
  const R = new Float32Array(48).fill(0), v = new THREE.Vector3();
  for (const { mesh, filter } of meshes) {
    const P = mesh.geometry.attributes.position, M = bindXform(mesh);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(M); if (Math.abs(v.y - y) > band || (filter && !filter(i, v))) continue;
      const a = Math.atan2(v.x, v.z - cz), k = ((Math.round(a / (Math.PI * 2) * 48) % 48) + 48) % 48, r = Math.hypot(v.x, v.z - cz);
      R[k] = Math.max(R[k], r);
    }
  }
  if (Q.get('dbgbelt')) { const P = meshes[0].mesh.geometry.attributes.position, M = bindXform(meshes[0].mesh); let lo = 9, hi = -9, n = 0; for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(M); lo = Math.min(lo, v.y); hi = Math.max(hi, v.y); if (Math.abs(v.y - y) < band) n++; } console.log('DBG cs', lo.toFixed(3), hi.toFixed(3), n, M.elements.map(e => e.toFixed(2)).join(' ')); }
  for (let k = 0; k < 48; k++) if (!R[k]) R[k] = (R[(k + 47) % 48] + R[(k + 1) % 48]) / 2 || 0.12;
  return a => { const f = ((a / (Math.PI * 2) * 48) % 48 + 48) % 48, k = Math.floor(f), w = f - k; return R[k % 48] * (1 - w) + R[(k + 1) % 48] * w; };
}

function addJewellery(model, bodyMesh, headMesh, bone) {
  const gold = GOLD(), parts = { springs: [] };
  const names = bodyMesh.skeleton.bones.map(b => b.name);
  const notArm = i => !/Arm|Forearm|Hand|Finger/.test(dominant(bodyMesh.geometry, i, names));
  const put = (obj, boneName) => { model.add(obj); model.updateMatrixWorld(true); bone(boneName).attach(obj); };

  // ---- chain belt at the high waist: chunky curb chain + finer swag chain + medallion + hanging tail ----
  const yb = 1.035, cz = -0.005, rad = crossSection([{ mesh: bodyMesh, filter: notArm }], yb, cz, 0.045);
  const ring = (dy, off, sag) => { const pts = []; for (let k = 0; k < 64; k++) { const a = k / 64 * Math.PI * 2, front = Math.max(0, Math.cos(a)); pts.push(new THREE.Vector3(Math.sin(a) * (rad(a) + off + sag * 0.3 * front * front), yb + dy - sag * front * front, cz + Math.cos(a) * (rad(a) + off + sag * 0.3 * front * front))); } return new THREE.CatmullRomCurve3(pts, true, 'centripetal'); };
  const belt = new THREE.Group();
  const BO = +(Q.get('beltoff') || 0); if (Q.get('dbgbelt')) console.log('DBG belt', [0, 1.57, 3.14, 4.71].map(a => rad(a).toFixed(3)).join(','));
  const c1 = ring(0, 0.016 + BO, 0.012); belt.add(chain(c1, Math.round(c1.getLength() / 0.0115), 0.0062, 0.0021, gold, true));
  const c2 = ring(-0.016, 0.018, 0.045); belt.add(chain(c2, Math.round(c2.getLength() / 0.008), 0.0042, 0.0013, gold, true));
  const front = c1.getPointAt(0);
  const coin = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.019, 0], [0.023, 0.002], [0.023, 0.005], [0.019, 0.006], [0.016, 0.0045], [0.006, 0.006], [0, 0.0065]].map(([x, y]) => new THREE.Vector2(x, y)), 32), gold);
  coin.rotation.x = Math.PI / 2; coin.position.copy(front).add(new THREE.Vector3(0, -0.006, 0.004)); belt.add(coin);
  const boss = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0022, 8, 24), gold); boss.position.copy(coin.position).add(new THREE.Vector3(0, 0, 0.007)); belt.add(boss);
  put(belt, 'Bip01_Spine');
  // hanging tail on a spring pivot (her right hip)
  const tailPivot = new THREE.Group(); const tp = c1.getPointAt(0.93); tailPivot.position.copy(tp);
  const tailPts = []; for (let k = 0; k <= 10; k++) tailPts.push(new THREE.Vector3(Math.sin(k * 0.5) * 0.004, -k * 0.026, 0.006 + k * 0.001));
  const tail = chain(new THREE.CatmullRomCurve3(tailPts), 30, 0.005, 0.0016, gold, false); tailPivot.add(tail);
  const drop = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.008, 0.01], [0.009, 0.022], [0.005, 0.034], [0.0015, 0.04], [0, 0.041]].map(([x, y]) => new THREE.Vector2(x, y)), 16), gold);
  drop.rotation.x = Math.PI; drop.position.set(0, -0.26 - 0.002, 0.016); tailPivot.add(drop);
  put(tailPivot, 'Bip01_Pelvis'); parts.springs.push({ obj: tailPivot, k: 60, d: 6, amp: 1.6 });

  // ---- wrists: cuff + bangles on the right, gold watch on the left ----
  for (const side of ['L', 'R']) {
    const hand = bone(`Bip01_${side}_Hand`), fore = bone(`Bip01_${side}_Forearm`);
    const ph = hand.getWorldPosition(new THREE.Vector3()), pf = fore.getWorldPosition(new THREE.Vector3());
    const axis = ph.clone().sub(pf).normalize(), wrist = ph.clone().addScaledVector(axis, -0.012);
    // wrist radius from the body mesh around that point
    let rs = 0, n = 0; const P = bodyMesh.geometry.attributes.position, v = new THREE.Vector3(), BX = bindXform(bodyMesh);
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(BX); const dv = v.clone().sub(wrist), along = dv.dot(axis); if (Math.abs(along) > 0.008) continue; const rr = dv.addScaledVector(axis, -along).length(); if (rr < 0.06) { rs += rr; n++; } }
    const wr = n ? rs / n : 0.027;
    const thumb = bone(`Bip01_${side}_Finger0`).getWorldPosition(new THREE.Vector3()).sub(ph); thumb.addScaledVector(axis, -thumb.dot(axis)).normalize();
    let back = new THREE.Vector3().crossVectors(axis, thumb).normalize(); if (back.x * (side === 'L' ? 1 : -1) < 0) back.negate();
    const g = new THREE.Group(); const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis);
    g.position.copy(wrist); g.quaternion.copy(q);
    const backL = back.clone().applyQuaternion(q.clone().invert());
    if (side === 'L') {
      const band = new THREE.Mesh(new THREE.TorusGeometry(wr + 0.004, 0.0042, 8, 40), gold); band.scale.z = 1.6; g.add(band);
      const caseM = new THREE.Mesh(new THREE.CylinderGeometry(0.0135, 0.0135, 0.0065, 32), gold);
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.011, 32), new THREE.MeshPhysicalMaterial({ color: 0xf3e6cc, roughness: 0.25, clearcoat: 1 }));
      const wg = new THREE.Group(); wg.add(caseM); face.rotation.x = -Math.PI / 2; face.position.y = 0.0034; wg.add(face);
      for (let h = 0; h < 2; h++) { const hand_ = new THREE.Mesh(new THREE.BoxGeometry(0.0012, 0.0006, h ? 0.009 : 0.006), gold); hand_.position.set(0, 0.0038, (h ? 0.0045 : 0.003) * -1); hand_.rotation.y = h ? 0.6 : 2.2; hand_.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), hand_.rotation.y); wg.add(hand_); }
      wg.position.copy(backL.clone().multiplyScalar(wr + 0.006)); wg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), backL); g.add(wg);
    } else {
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(wr + 0.005, wr + 0.005, 0.018, 40, 1, true, 0, Math.PI * 1.75), new THREE.MeshPhysicalMaterial({ color: 0xf5c66e, metalness: 1, roughness: 0.18, side: THREE.DoubleSide, emissive: 0x2a1800, emissiveIntensity: 0.25 }));
      cuff.rotation.x = Math.PI / 2; g.add(cuff);
      for (const dz of [-0.016, -0.022]) { const b = new THREE.Mesh(new THREE.TorusGeometry(wr + 0.006, 0.0016, 6, 40), gold); b.position.z = dz; g.add(b); }
    }
    put(g, `Bip01_${side}_Forearm`);
  }

  // ---- earrings: stud + short chain + teardrop, hung from the ear-lobe ----
  {
    const P = headMesh.geometry.attributes.position, M = bindXform(headMesh), v = new THREE.Vector3();
    for (const sd of [-1, 1]) {
      let maxX = 0; const cand = [];
      for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(M); if (v.y < 1.54 || v.y > 1.61 || v.z < -0.08 || v.z > 0.03 || v.x * sd < 0.05) continue; cand.push(v.clone()); maxX = Math.max(maxX, v.x * sd); }
      const ear = cand.filter(c => c.x * sd > maxX - 0.012); let lobe = ear.reduce((a, b) => (b.y < a.y ? b : a), ear[0] || new THREE.Vector3(sd * 0.075, 1.56, -0.03));
      if (Q.get('dbgear')) console.log('DBG ear', sd, lobe.toArray().map(x => x.toFixed(3)).join(','), 'maxX', maxX.toFixed(3));
      const e = new THREE.Group(); e.position.copy(lobe).add(new THREE.Vector3(sd * 0.002, 0.004, 0.0));
      const stud = new THREE.Mesh(new THREE.SphereGeometry(0.0035, 12, 8), gold); e.add(stud);
      const link = chain(new THREE.CatmullRomCurve3([new THREE.Vector3(0, -0.002, 0), new THREE.Vector3(0, -0.016, 0)]), 4, 0.0022, 0.0007, gold, false); e.add(link);
      const tear = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.0035, 0.003], [0.0075, 0.012], [0.008, 0.019], [0.006, 0.025], [0, 0.028]].map(([x, y]) => new THREE.Vector2(x, y)), 18), gold);
      tear.rotation.x = Math.PI; tear.position.y = -0.018; tear.scale.z = 0.45; e.add(tear);
      put(e, 'Bip01_Head');
    }
  }

  // ---- necklace: fine chain draped from the neck onto the décolleté, with a small pendant ----
  {
    const neckC = new THREE.Vector3(0, 0, -0.045), ray = new THREE.Raycaster();
    const skinGeo = headMesh.geometry.clone(); skinGeo.applyMatrix4(bindXform(headMesh));
    const skin = new THREE.Mesh(skinGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); skin.updateMatrixWorld(true);
    const pts = [];
    for (let k = 0; k < 48; k++) {
      const a = k / 48 * Math.PI * 2, fr = Math.max(0, Math.cos(a)), y = 1.455 - 0.06 * Math.pow(fr, 1.6);
      const o = new THREE.Vector3(0, y, neckC.z), dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      ray.set(o.clone().addScaledVector(dir, 0.3), dir.clone().negate()); ray.far = 0.3;
      const hit = ray.intersectObject(skin, false)[0]; const r = hit ? 0.3 - hit.distance : 0.07;
      pts.push(o.addScaledVector(dir, r + 0.0025));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    const neck = new THREE.Group();
    neck.add(chain(curve, Math.round(curve.getLength() / 0.0042), 0.0021, 0.0006, gold, true));
    const pend = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.0045, 0.003], [0.0065, 0.009], [0.004, 0.015], [0, 0.017]].map(([x, y]) => new THREE.Vector2(x, y)), 16), gold);
    pend.rotation.x = Math.PI; pend.scale.z = 0.4; pend.position.copy(pts[0]).add(new THREE.Vector3(0, -0.003, 0.002)); neck.add(pend);
    put(neck, 'Bip01_Spine2');
  }
  return parts;
}

// ---------------------------------------------------------------------------------------------------------------
export async function loadChristelle2() {
  const L = new GLTFLoader();
  const [g, a08, walk, idle, jog, run, headImg, opImg, bodyImg] = await Promise.all([
    L.loadAsync(base + 'christelle_base.glb'), L.loadAsync(base2 + 'head_a08.glb'), L.loadAsync(base + 'walk.glb'), L.loadAsync(base + 'idle.glb'),
    L.loadAsync(base2 + 'jog.glb'), L.loadAsync(base2 + (Q.get('runclip') || 'run_fast.glb')),
    loadImg(base2 + 'a08_head_color.jpg'), loadImg(base2 + 'a08_opacity.png'), loadImg(base + 'body_ivory.png'),
  ]);
  const root = new THREE.Group();
  const model = g.scene; root.add(model);
  model.updateMatrixWorld(true);
  let bodyMesh = null; const drop = [];
  model.traverse(o => { if (!o.isMesh) return; const n = [].concat(o.material)[0].name; o.userData.part = n; if (n === 'f020_body') bodyMesh = o; else drop.push(o); });
  drop.forEach(o => o.parent.remove(o));
  const skel = bodyMesh.skeleton, boneBy = {}; skel.bones.forEach(b => (boneBy[b.name] = b));
  const bone = n => boneBy[n] || model.getObjectByName(n);

  // ---- head swap: Female_Adult_08 head + lashes, re-bound to this skeleton (identical Bip01 bind pose) ----
  const headMat = new THREE.MeshPhysicalMaterial({ normalMap: new THREE.TextureLoader().load(base2 + 'a08_head_normal.png', t => { t.flipY = false; }), roughness: 0.55, sheen: 0.12, sheenColor: new THREE.Color(0xffc8b8), sheenRoughness: 0.7 });
  headMat.normalMap.flipY = false; headMat.normalScale.set(0.8, 0.8);
  const opTex = texFrom(opImg);
  let headMesh = null, lashMesh = null;
  a08.scene.updateMatrixWorld(true);
  a08.scene.traverse(o => {
    if (!o.isSkinnedMesh) return;
    const n = [].concat(o.material)[0].name;
    if (n === 'f008_body') return;
    const bones = o.skeleton.bones.map(b => bone(b.name));
    if (n !== 'f008_head') { // keep only the eyelash cards; drop A08's straight hair cards
      const G = o.geometry.clone(), U = G.attributes.uv, I = G.index.array, keep = [];
      for (let t = 0; t < I.length; t += 3) {
        let u = 0, v = 0; for (let k = 0; k < 3; k++) { u += U.getX(I[t + k]) / 3; v += U.getY(I[t + k]) / 3; }
        if (u > 0.64 && u < 0.87 && v > 0.6 && v < 0.97) keep.push(I[t], I[t + 1], I[t + 2]);
      }
      G.setIndex(keep); o.geometry = G;
    }
    const m = new THREE.SkinnedMesh(o.geometry, n === 'f008_head' ? headMat : new THREE.MeshStandardMaterial({ map: opTex, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.6, color: 0x222222 }));
    m.name = 'c2_' + n; m.castShadow = true; m.frustumCulled = false;
    model.add(m); m.bind(new THREE.Skeleton(bones, o.skeleton.boneInverses), bodyMesh.bindMatrix);
    if (n === 'f008_head') headMesh = m; else lashMesh = m;
  });
  // neck/chest normals: A08's lower chest was never meant to be seen and some of its normals point inward (renders black
  // under the neckline). Recompute them there from the geometry.
  {
    const G = headMesh.geometry, P = G.attributes.position, BX = bindXform(headMesh), v = new THREE.Vector3();
    const C2 = G.clone(); C2.deleteAttribute('normal'); C2.computeVertexNormals();
    const Nn = G.attributes.normal, Nc = C2.attributes.normal; let fixed = 0;
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(BX); if (!(v.y < 1.5 && v.z > -0.03 && Math.abs(v.x) < 0.1)) continue;
      const a = new THREE.Vector3().fromBufferAttribute(Nn, i), b = new THREE.Vector3().fromBufferAttribute(Nc, i);
      if (a.dot(b) < 0.5) { a.copy(b); fixed++; }
      // the décolleté just under the neckline curls under the top: bias its normals forward/up so it reads as lit skin
      if (v.y < 1.46 && v.z > 0.0) { const w = smooth(1.46, 1.40, v.y); const fwd = new THREE.Vector3(0, 0.55, 1).normalize().applyMatrix4(new THREE.Matrix4().extractRotation(BX).invert()); a.lerp(fwd, 0.75 * w).normalize(); }
      Nn.setXYZ(i, a.x, a.y, a.z);
    }
    Nn.needsUpdate = true; if (Q.get('dbgneck')) console.log('DBG chest normals fixed', fixed);
  }
  // flatten A08's own hair volume (a low bun-like bulge at the back of the head) onto a smooth skull ellipsoid,
  // so the card groom that rides on it stays round instead of lumping out behind the ears
  {
    const G = headMesh.geometry, P = G.attributes.position, I = G.index.array, BX = bindXform(headMesh), BXi = BX.clone().invert(), v = new THREE.Vector3();
    const tri = hairTriangles(G, headImg, BX), isH = new Uint8Array(P.count);
    for (let t = 0; t < I.length; t += 3) if (tri[t / 3] === 1) { isH[I[t]] = isH[I[t + 1]] = isH[I[t + 2]] = 1; }
    const Cc = new THREE.Vector3(0, 1.625, -0.05), R = new THREE.Vector3(0.1, 0.118, 0.118); let moved = 0;
    for (let i = 0; i < P.count; i++) {
      if (!isH[i]) continue; v.fromBufferAttribute(P, i).applyMatrix4(BX); if (v.y < 1.5 || v.z > 0.02) continue;
      const d = v.clone().sub(Cc), e = Math.hypot(d.x / R.x, d.y / R.y, d.z / R.z);
      if (e > 1) { v.copy(Cc).addScaledVector(d, 1 / e); v.applyMatrix4(BXi); P.setXYZ(i, v.x, v.y, v.z); moved++; }
    }
    P.needsUpdate = true; G.computeBoundingSphere(); if (Q.get('dbgneck')) console.log('DBG bun verts flattened', moved);
  }
  // décolleté gap filler: A08's chest ends just above Business_Female_04's neckline, leaving dark slivers between them.
  // Copies of the head's chest triangles, dropped 3 and 5.5 cm and set a few mm behind, close it with the same skin.
  for (const [dy, dz] of [[0.03, 0.005], [0.055, 0.009]]) {
    const G = headMesh.geometry, P = G.attributes.position, I = G.index.array, BX = bindXform(headMesh), BXi = BX.clone().invert(), v = new THREE.Vector3();
    const keep = [], pos = P.array.slice();
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(BX); v.y -= dy; v.z -= dz; v.applyMatrix4(BXi); pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z; }
    for (let t = 0; t < I.length; t += 3) {
      let ok = true; for (let k = 0; k < 3; k++) { v.fromBufferAttribute(P, I[t + k]).applyMatrix4(BX); if (!(v.y < 1.49 && v.z > -0.01 && Math.abs(v.x) < 0.14)) ok = false; }
      if (ok) keep.push(I[t], I[t + 1], I[t + 2]);
    }
    const FG = G.clone(); FG.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); FG.setIndex(keep);
    const filler = new THREE.SkinnedMesh(FG, headMat); filler.name = 'c2_decollete'; filler.frustumCulled = false;
    model.add(filler); filler.bind(headMesh.skeleton, headMesh.bindMatrix);
  }
  // dark scalp shell: hair-region triangles of the head (by original texture), inflated 2 mm, so no light scalp texture can show between cards
  {
    const G = headMesh.geometry, P = G.attributes.position, N = G.attributes.normal, I = G.index.array, BX = bindXform(headMesh), v = new THREE.Vector3();
    const triHair = hairTriangles(G, headImg, BX), keep = [];
    for (let t = 0; t < I.length; t += 3) if (triHair[t / 3] === 1) keep.push(I[t], I[t + 1], I[t + 2]);
    const SG = G.clone(); const sp = SG.attributes.position.array.slice();
    for (let i = 0; i < P.count; i++) for (let k = 0; k < 3; k++) sp[i * 3 + k] += N.array[i * 3 + k] * 0.002;
    SG.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); SG.setIndex(keep);
    const shell = new THREE.SkinnedMesh(SG, new THREE.MeshStandardMaterial({ color: 0x1a0d08, roughness: 0.8 }));
    shell.name = 'c2_scalp'; shell.frustumCulled = false; model.add(shell); shell.bind(headMesh.skeleton, headMesh.bindMatrix);
  }
  { const hc = paintHead(headImg, headMesh.geometry, bindXform(headMesh)); headMat.map = texFrom(hc);
    if (Q.get('uvdbg')) { const u = document.createElement('canvas'); u.width = u.height = 256; const ug = u.getContext('2d', { willReadFrequently: true }); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { ug.fillStyle = `rgb(${x * 16},${y * 16},${(x + y) % 2 ? 255 : 0})`; ug.fillRect(x * 16, y * 16, 16, 16); } headMat.map = texFrom(u); headMat.map.magFilter = THREE.NearestFilter; }
    headMat.roughnessMap = texFrom(hc.roughCanvas, false); headMat.roughness = 1; headMat.needsUpdate = true; }

  // ---- body: suit material ----
  dressBody(bodyMesh, bodyImg, bone);
  bodyMesh.castShadow = true; bodyMesh.frustumCulled = false;

  const head = bone('Bip01_Head');
  { const dn = Q.get('dbgneck'); if (dn === '1') headMesh.visible = false; if (dn === '2') bodyMesh.visible = false; if (dn === '3') { headMesh.receiveShadow = bodyMesh.receiveShadow = false; } if (dn === '4') headMat.map = null; if (dn === '5') headMat.side = THREE.DoubleSide; if (dn === '6') headMat.normalMap = null; if (dn === '7' && lashMesh) lashMesh.visible = false; if (dn === '10') headMat.flatShading = true; if (dn === '11') headMesh.material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }); if (dn === '12') headMesh.material = new THREE.MeshBasicMaterial({ color: 0xffffff }); if (dn === '8') { const sc = model.getObjectByName('c2_scalp'); if (sc) sc.visible = false; } }
  const H = buildHair(model, headMesh, bodyMesh, bone);
  const hair = H.mesh;
  const J = addJewellery(model, bodyMesh, headMesh, bone);
  if (Q.get('dbgneck') === '9') hair.visible = false;

  // ---- animation: idle + phase-synchronised walk / jog / run, each played at the rate that matches ground speed ----
  const bip = model.getObjectByName('Bip01'), bipParent = bip.parent; bipParent.updateMatrixWorld(true);
  const natural = clip => { // metres per second of the clip's own root motion (before it is removed)
    const t = clip.tracks.find(k => k.name === 'Bip01.position'); if (!t) return 1;
    const v = t.values, n = v.length / 3 - 1, d = new THREE.Vector3(v[n * 3] - v[0], v[n * 3 + 1] - v[1], v[n * 3 + 2] - v[2]);
    d.transformDirection ? 0 : 0; const len = d.length(); d.applyMatrix4(new THREE.Matrix4().extractRotation(bipParent.matrixWorld));
    const sc = new THREE.Vector3().setFromMatrixScale(bipParent.matrixWorld).x;
    return Math.hypot(d.x, d.z) * sc / (t.times[t.times.length - 1] - t.times[0] || 1) || len;
  };
  const inPlace = clip => { for (const t of clip.tracks) if (t.name === 'Bip01.position') { const v = t.values; for (let i = 0; i < v.length; i += 3) { v[i] = v[0]; v[i + 2] = v[2]; } } return clip; };
  const mixer = new THREE.AnimationMixer(model);
  const loco = [walk, jog, run].map(G => { const clip = G.animations[0], nat = natural(clip); return { clip: inPlace(clip), nat }; });
  if (!(loco[0].nat > 0.4 && loco[0].nat < 2.5)) loco[0].nat = 1.25;
  if (!(loco[1].nat > 1.5 && loco[1].nat < 5)) loco[1].nat = 3.0;
  if (!(loco[2].nat > 2.5 && loco[2].nat < 9)) loco[2].nat = 4.5;
  if (Q.get('dbganim')) console.log('DBG natural speeds', loco.map(l => l.nat.toFixed(2) + '@' + l.clip.duration.toFixed(2)).join(' '));
  loco.forEach(l => { l.action = mixer.clipAction(l.clip); l.action.play(); l.action.setEffectiveWeight(0); l.action.timeScale = 0; });
  const aIdle = mixer.clipAction(inPlace(idle.animations[0])); aIdle.play();
  // seated pose (riding a motorcycle): the Rocketbox chair-sit clip, loaded in the background
  let aSit = null, seated = false;
  L.loadAsync('./assets/life/anim/f_sit_chair_idle_relaxed_01.glb').then(g => { const cl = g.animations[0]; cl.tracks = cl.tracks.filter(t => !t.name.startsWith('MotionExtractionHelper')); aSit = mixer.clipAction(inPlace(cl)); aSit.play(); aSit.setEffectiveWeight(0); }).catch(() => {});
  let phase = 0; const wts = [1, 0, 0, 0];   // idle, walk, jog, run
  // ---- secondary motion: springs on the hair and the belt tail, driven by the upper body's acceleration ----
  const spine2 = bone('Bip01_Spine2'), pelvisB = bone('Bip01_Pelvis');
  const sp = { pPrev: null, vPrev: new THREE.Vector3(), ax: 0, az: 0, vx: 0, vz: 0, bx: 0, bz: 0, vbx: 0, vbz: 0, tx: 0, tz: 0, vtx: 0, vtz: 0 };
  const rest = { b1: H.swayB1.quaternion.clone(), b2: H.swayB2.quaternion.clone(), f: H.swayF.quaternion.clone() };
  const tail = J.springs[0], tailRest = tail.obj.quaternion.clone();
  const qx = new THREE.Quaternion(), qz = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
  const rig = {
    real: true, root, head, hair,
    setSeated(v) { seated = !!v && !!aSit; },
    get canSit() { return !!aSit; },
    update(dt, speed) {
      dt = Math.min(dt, 0.05);
      if (aSit) { const sw = aSit.getEffectiveWeight(), t = seated ? 1 : 0; aSit.setEffectiveWeight(sw + (t - sw) * (1 - Math.exp(-12 * dt))); }
      if (seated) speed = 0;
      const s = Math.max(0, speed);
      // target blend weights along the speed axis
      const tgt = [0, 0, 0, 0];
      if (s < 0.3) tgt[0] = 1;
      else if (s < loco[0].nat) { const k = smooth(0.3, loco[0].nat * 0.8, s); tgt[0] = 1 - k; tgt[1] = k; }
      else if (s < loco[1].nat) { const k = (s - loco[0].nat) / (loco[1].nat - loco[0].nat); tgt[1] = 1 - k; tgt[2] = k; }
      else if (s < loco[2].nat) { const k = (s - loco[1].nat) / (loco[2].nat - loco[1].nat); tgt[2] = 1 - k; tgt[3] = k; }
      else tgt[3] = 1;
      const kk = 1 - Math.exp(-8 * dt);
      for (let i = 0; i < 4; i++) wts[i] += (tgt[i] - wts[i]) * kk;
      aIdle.setEffectiveWeight(wts[0] * (aSit ? 1 - aSit.getEffectiveWeight() : 1));
      // shared gait phase: cycles/sec = speed / (natural speed · duration) for the blended gait
      let lw = 0, rate = 0;
      loco.forEach((l, i) => { lw += wts[i + 1]; rate += wts[i + 1] * (Math.max(s, 0.6) / l.nat) / l.clip.duration; });
      if (lw > 1e-3) phase = (phase + dt * rate / lw) % 1;
      const notSit = aSit ? 1 - aSit.getEffectiveWeight() : 1;
      loco.forEach((l, i) => { l.action.setEffectiveWeight(wts[i + 1] * notSit); l.action.time = phase * l.clip.duration; });
      mixer.update(dt);
      // springs
      model.updateMatrixWorld(true);
      const p = spine2.getWorldPosition(new THREE.Vector3());
      if (!sp.pPrev) sp.pPrev = p.clone();
      const v = p.clone().sub(sp.pPrev).divideScalar(Math.max(dt, 1e-3)); sp.pPrev.copy(p);
      const a = v.clone().sub(sp.vPrev).divideScalar(Math.max(dt, 1e-3)); sp.vPrev.copy(v);
      const inv = new THREE.Quaternion(); root.getWorldQuaternion(inv).invert();
      const vl = v.clone().applyQuaternion(inv), al = a.clone().clampLength(0, 30).applyQuaternion(inv);
      // hair: streams back with forward speed, lags behind accelerations, bounces with the gait
      const tX = THREE.MathUtils.clamp(0.05 * vl.z + 0.012 * al.z, -0.3, 0.5), tZ = THREE.MathUtils.clamp(-0.015 * al.x - 0.04 * vl.x, -0.3, 0.3);
      sp.vx += ((tX - sp.ax) * 70 - sp.vx * 9) * dt; sp.ax += sp.vx * dt;
      sp.vz += ((tZ - sp.az) * 70 - sp.vz * 9) * dt; sp.az += sp.vz * dt;
      sp.vbx += ((sp.ax * 1.2 - sp.bx) * 45 - sp.vbx * 7) * dt; sp.bx += sp.vbx * dt;
      sp.vbz += ((sp.az * 1.2 - sp.bz) * 45 - sp.vbz * 7) * dt; sp.bz += sp.vbz * dt;
      // rotate about the character's right (pitch) and forward (roll) axes, expressed in each bone's parent frame
      const rq = root.getWorldQuaternion(new THREE.Quaternion());
      const swing = (b, restQ, ang1, ang2) => {
        const pq = b.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
        const ax = X.clone().applyQuaternion(rq).applyQuaternion(pq), az = Z.clone().applyQuaternion(rq).applyQuaternion(pq);
        b.quaternion.copy(restQ).premultiply(qx.setFromAxisAngle(ax, ang1)).premultiply(qz.setFromAxisAngle(az, ang2));
      };
      swing(H.swayB1, rest.b1, sp.ax, sp.az);
      swing(H.swayB2, rest.b2, sp.bx - sp.ax * 0.3, sp.bz - sp.az * 0.3);
      swing(H.swayF, rest.f, sp.ax * 0.4, sp.az * 0.5);
      // belt tail pendulum
      const ttX = THREE.MathUtils.clamp(0.02 * al.z + 0.03 * vl.z, -0.6, 0.6), ttZ = THREE.MathUtils.clamp(-0.02 * al.x, -0.6, 0.6);
      sp.vtx += ((ttX - sp.tx) * 60 - sp.vtx * 5) * dt; sp.tx += sp.vtx * dt;
      sp.vtz += ((ttZ - sp.tz) * 60 - sp.vtz * 5) * dt; sp.tz += sp.vtz * dt;
      swing(tail.obj, tailRest, sp.tx, sp.tz);
    },
  };
  return rig;
}
