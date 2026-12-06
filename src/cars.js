// Original stylized car models built from extruded side profiles.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x1a1426, roughness: 0.05, metalness: 0.6, clearcoat: 1, envMapIntensity: 1.6 });
const tireMat = new THREE.MeshStandardMaterial({ color: 0x111014, roughness: 0.85 });
const trimMat = new THREE.MeshStandardMaterial({ color: 0x15121a, roughness: 0.35, metalness: 0.5 });
const chrome = new THREE.MeshStandardMaterial({ color: 0xdedbe6, roughness: 0.15, metalness: 1 });
const goldRim = new THREE.MeshStandardMaterial({ color: 0xffcf7a, roughness: 0.2, metalness: 1 });
const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.05, 1.85), toneMapped: false });
const tailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 0.03, 0.1), toneMapped: false });
const seatMat = new THREE.MeshStandardMaterial({ color: 0xc9a27e, roughness: 0.6 });

const SPECS = {
  sport:  { L: 4.6, W: 2.0, belt: 0.82, axle: 1.45, r: 0.37, body: [[-2.3, 0.3], [2.28, 0.3], [2.34, 0.48], [2.22, 0.66], [1.1, 0.8], [-1.6, 0.86], [-2.28, 0.86], [-2.34, 0.55]],
            cabin: [[1.05, 0.8], [0.25, 1.2], [-0.75, 1.22], [-1.75, 0.86]], wing: true },
  cabrio: { L: 4.5, W: 1.98, belt: 0.84, axle: 1.42, r: 0.36, body: [[-2.25, 0.3], [2.22, 0.3], [2.28, 0.5], [2.15, 0.68], [0.95, 0.82], [-1.7, 0.88], [-2.22, 0.88], [-2.28, 0.55]],
            cabin: null },
  tourer: { L: 5.0, W: 2.1, belt: 0.95, axle: 1.62, r: 0.4, body: [[-2.5, 0.32], [2.46, 0.32], [2.52, 0.55], [2.4, 0.84], [1.3, 0.98], [-2.0, 1.0], [-2.46, 0.98], [-2.52, 0.6]],
            cabin: [[1.25, 0.98], [0.55, 1.5], [-1.55, 1.52], [-2.15, 1.0]] },
};

function profileShape(pts, axle, r) {
  // bottom edge runs rear -> front with wheel arches cut in
  const s = new THREE.Shape();
  const [x0, y0] = pts[0];
  s.moveTo(x0, y0);
  const ar = r + 0.08;
  s.lineTo(-axle - ar, y0); s.absarc(-axle, y0 + 0.06, ar, Math.PI, 0, true);
  s.lineTo(axle - ar, y0); s.absarc(axle, y0 + 0.06, ar, Math.PI, 0, true);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  s.closePath();
  return s;
}
function extrude(shape, width, bevel, mat, taper = null) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 6, curveSegments: 20 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2);   // profile x (front) -> +z
  if (taper) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) * (1 - Math.max(0, y - taper[0]) * taper[1])); } }
  // weld + smooth so the clearcoat flows over rounded edges instead of faceting
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  const sm = mergeVertices(g, 1e-4); sm.computeVertexNormals();
  const m = new THREE.Mesh(sm, mat); m.castShadow = true; m.receiveShadow = true; return m;
}

function wheel(r, gold) {
  const g = new THREE.Group();
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.26, 28), tireMat); tire.rotation.z = Math.PI / 2; g.add(tire);
  const rimMat = gold ? goldRim : chrome;
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.68, r * 0.68, 0.28, 24), trimMat); rim.rotation.z = Math.PI / 2; g.add(rim);
  for (let i = 0; i < 5; i++) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.3, r * 1.25, 0.06), rimMat);
    sp.rotation.x = i / 5 * Math.PI * 2; g.add(sp);
  }
  const lip = new THREE.Mesh(new THREE.TorusGeometry(r * 0.68, 0.025, 6, 28), rimMat); lip.rotation.y = Math.PI / 2; lip.position.x = 0.14; g.add(lip);
  const lip2 = lip.clone(); lip2.position.x = -0.14; g.add(lip2);
  return g;
}

export function makeCarModel(kind, color, opts = {}) {
  const S = SPECS[kind];
  const g = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({ color, roughness: 0.28, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.4 });
  const body = extrude(profileShape(S.body, S.axle, S.r), S.W, 0.16, paint, [0.45, 0.32]); g.add(body);
  if (S.cabin) {
    const cs = new THREE.Shape(); S.cabin.forEach(([x, y], i) => i ? cs.lineTo(x, y) : cs.moveTo(x, y)); cs.closePath();
    const cabin = extrude(cs, S.W * 0.86, 0.08, glassMat, [S.belt, 0.55]); g.add(cabin);
    // roof panel in body colour
    const [a, b] = [S.cabin[1], S.cabin[2]];
    const roof = new THREE.Mesh(new THREE.BoxGeometry(S.W * 0.6, 0.05, Math.abs(a[0] - b[0]) * 0.92), paint);
    roof.position.set(0, (a[1] + b[1]) / 2 + 0.06, (a[0] + b[0]) / 2); g.add(roof);
    // B-pillar

  } else {
    // cabrio: raked windscreen, seats, roll hoops
    const ws = new THREE.Mesh(new THREE.BoxGeometry(S.W * 0.86, 0.5, 0.05), glassMat); ws.position.set(0, S.belt + 0.25, 0.85); ws.rotation.x = -0.6; g.add(ws);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(S.W * 0.88, 0.04, 0.06), chrome); frame.position.set(0, S.belt + 0.46, 0.7); g.add(frame);
    for (const s of [-1, 1]) {
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.65, 0.18), seatMat); seat.position.set(s * 0.45, S.belt + 0.2, -0.55); seat.rotation.x = -0.18; g.add(seat);
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.03, 6, 16, Math.PI), chrome); hoop.position.set(s * 0.45, S.belt + 0.08, -1.0); g.add(hoop);
    }
    const tub = new THREE.Mesh(new THREE.BoxGeometry(S.W * 0.8, 0.1, 1.9), seatMat); tub.position.set(0, S.belt - 0.02, -0.2); g.add(tub);
  }
  if (S.wing) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(S.W * 0.85, 0.05, 0.32), paint); wing.position.set(0, 1.02, -S.L / 2 + 0.25); wing.rotation.x = 0.08; g.add(wing);
    for (const s of [-0.55, 0.55]) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.18, 0.1), trimMat); st.position.set(s, 0.93, -S.L / 2 + 0.28); g.add(st); }
  }
  // lights: slim LED bars
  const front = S.body[2][0] + 0.1, rear = S.body[0][0] - 0.13;
  for (const s of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.035, 0.05), headMat); hl.position.set(s * (S.W / 2 - 0.36), S.body[2][1] + 0.02, front - 0.02); hl.rotation.y = s * 0.12; g.add(hl);
  }
  const drl = new THREE.Mesh(new THREE.BoxGeometry(S.W * 0.5, 0.02, 0.05), headMat); drl.position.set(0, S.body[2][1] - 0.05, front + 0.03); g.add(drl);
  const tl = new THREE.Mesh(new THREE.BoxGeometry(S.W * 0.86, 0.06, 0.06), tailMat); tl.position.set(0, S.body[0][1] + 0.42, rear); g.add(tl);
  for (const sd of [-1, 1]) { const tl2 = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.06), tailMat); tl2.position.set(sd * (S.W / 2 - 0.3), S.body[0][1] + 0.42, rear); g.add(tl2); }
  const diff = new THREE.Mesh(new THREE.BoxGeometry(S.W * 0.8, 0.14, 0.1), trimMat); diff.position.set(0, 0.38, rear + 0.04); g.add(diff);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(S.W * 0.55, 0.14, 0.06), trimMat); grille.position.set(0, 0.42, front); g.add(grille);
  const sill = new THREE.Mesh(new THREE.BoxGeometry(S.W + 0.02, 0.08, S.L * 0.55), trimMat); sill.position.set(0, 0.34, 0); g.add(sill);
  for (const s of [-1, 1]) { const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.11), trimMat); mirror.position.set(s * (S.W / 2 + 0.06), S.belt + 0.1, 0.75); g.add(mirror); }
  // wheels
  const wheels = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const w = wheel(S.r, opts.goldRims);
    w.position.set(sx * (S.W / 2 - 0.13), S.r, sz * S.axle);
    g.add(w); wheels.push(w);
  }
  // soft contact shadow
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(S.W * 1.35, S.L * 1.15), new THREE.MeshBasicMaterial({ map: contactShadowTex(), transparent: true, depthWrite: false, opacity: 0.85 }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.04; g.add(shadow);
  if (opts.underglow) {
    const ug = new THREE.Mesh(new THREE.PlaneGeometry(S.W * 2.2, S.L * 1.5), new THREE.MeshBasicMaterial({ map: contactShadowTex(true), color: opts.underglow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.22 }));
    ug.rotation.x = -Math.PI / 2; ug.position.y = 0.05; g.add(ug);
  }
  g.userData = { wheels, spec: S, paint };
  return g;
}

let _shadowTex = null, _glowTex = null;
function contactShadowTex(glow = false) {
  if (glow && _glowTex) return _glowTex;
  if (!glow && _shadowTex) return _shadowTex;
  const c = document.createElement('canvas'); c.width = 64; c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 64, 4, 32, 64, 64);
  const col = glow ? '255,255,255' : '0,0,0';
  grd.addColorStop(0, `rgba(${col},${glow ? 0.9 : 0.75})`); grd.addColorStop(0.55, `rgba(${col},${glow ? 0.35 : 0.45})`); grd.addColorStop(1, `rgba(${col},0)`);
  g.fillStyle = grd; g.fillRect(0, 0, 64, 128);
  const t = new THREE.CanvasTexture(c);
  if (glow) _glowTex = t; else _shadowTex = t;
  return t;
}
