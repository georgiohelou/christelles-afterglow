// Solara Bay — procedural waterfront district. All geometry and textures are generated in code.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const mat = (color, roughness = 0.7, metalness = 0.05, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

export const LAYOUT = {
  roadsX: [-110, -55, 0, 55, 110],
  roadsZ: [-30, 35, 100, 165],
  waterZ: -53,
  pierX: -81,
  bounds: { minX: -186, maxX: 186, minZ: -53, maxZ: 196 },
  sunDir: new THREE.Vector3(-0.55, 0.16, -0.82).normalize(),
};

const SKY_VERT = `varying vec3 vDir; void main(){ vDir = normalize((modelMatrix*vec4(position,1.0)).xyz - cameraPosition); gl_Position = projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.0); }`;
const SKY_FRAG = `
uniform vec3 uSun; uniform float uTime; varying vec3 vDir;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<5;i++){ v+=a*noise(p); p*=2.03; a*=0.5; } return v; }
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 horizon = vec3(1.0, 0.42, 0.30);
  vec3 low = vec3(0.95, 0.20, 0.42);
  vec3 mid = vec3(0.42, 0.07, 0.40);
  vec3 top = vec3(0.045, 0.025, 0.12);
  vec3 c = mix(horizon, low, smoothstep(-0.02, 0.10, h));
  c = mix(c, mid, smoothstep(0.08, 0.32, h));
  c = mix(c, top, smoothstep(0.28, 0.85, h));
  float sd = max(dot(d, normalize(uSun)), 0.0);
  c += vec3(1.0, 0.5, 0.3) * pow(sd, 8.0) * 0.32;
  c += vec3(1.0, 0.75, 0.5) * pow(sd, 120.0) * 0.9;
  c += vec3(1.0, 0.9, 0.75) * smoothstep(0.9985, 0.9993, sd) * 4.0;
  // streaked sunset clouds
  if (h > -0.02) {
    vec2 uv = d.xz / (h + 0.12);
    float n = fbm(vec2(uv.x*0.9 + uTime*0.004, uv.y*3.2));
    float band = smoothstep(0.52, 0.78, n) * smoothstep(0.0, 0.06, h) * (1.0 - smoothstep(0.25, 0.6, h));
    vec3 cloud = mix(vec3(1.0, 0.45, 0.55), vec3(0.45, 0.12, 0.38), smoothstep(0.05, 0.4, h));
    cloud += vec3(1.0, 0.6, 0.35) * pow(sd, 4.0) * 0.9;
    c = mix(c, cloud, band * 0.75);
  }
  // stars in the upper sky
  vec2 sp = d.xz / (h + 1.0) * 380.0;
  float st = step(0.9965, hash(floor(sp))) * smoothstep(0.35, 0.8, h);
  c += vec3(st) * 0.9;
  if (h < 0.0) c = mix(c, vec3(0.16, 0.05, 0.16), smoothstep(0.0, -0.08, h));
  gl_FragColor = vec4(c, 1.0);
}`;

export function makeSky() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uSun: { value: LAYOUT.sunDir.clone() }, uTime: { value: 0 } },
    vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
  }));
  m.frustumCulled = false;
  m.renderOrder = -10;
  return m;
}

function windowTexture(seed, palette) {
  const r = rng(seed);
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = palette.wall; g.fillRect(0, 0, 512, 512);
  // mullions
  for (let x = 0; x < 512; x += 64) { g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(x, 0, 3, 512); }
  for (let fy = 0; fy < 8; fy++) {
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, fy * 64 + 58, 512, 6);
    for (let bx = 0; bx < 8; bx++) {
      const lit = r();
      const x = bx * 64 + 9, y = fy * 64 + 12;
      if (lit > 0.42) {
        const tone = r();
        g.fillStyle = tone < 0.62 ? palette.warm : tone < 0.86 ? palette.cool : palette.accent;
        g.globalAlpha = 0.55 + r() * 0.45;
      } else { g.fillStyle = 'rgba(14,8,26,0.95)'; g.globalAlpha = 1; }
      g.fillRect(x, y, 46, 40);
      g.globalAlpha = 1;
      if (lit > 0.42 && r() > 0.6) { g.fillStyle = 'rgba(30,14,40,0.55)'; g.fillRect(x + r() * 30, y, 10 + r() * 10, 40); }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

function scaleBoxUVs(geo, w, h, d, tile = 24) {
  const uv = geo.attributes.uv;
  // face order: +x, -x, +y, -y, +z, -z (4 verts each)
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
    const k = f * 4 + i;
    uv.setXY(k, uv.getX(k) * dims[f][0] / tile, uv.getY(k) * dims[f][1] / tile);
  }
  uv.needsUpdate = true;
}

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.18, 'rgba(255,255,255,0.75)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.18)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export const GLOW = glowTexture();

export function glowSprite(color, size, opacity = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  s.scale.setScalar(size);
  return s;
}

function puddleRoughness() {
  const r = rng(77);
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = 'rgb(150,150,150)'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2600; i++) { const v = 110 + r() * 90; g.fillStyle = `rgba(${v},${v},${v},0.35)`; g.fillRect(r() * 512, r() * 512, 2, 2); }
  for (let i = 0; i < 26; i++) {
    const x = r() * 512, y = r() * 512, rad = 18 + r() * 60;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, 'rgba(10,10,10,0.95)'); grd.addColorStop(0.7, 'rgba(20,20,20,0.75)'); grd.addColorStop(1, 'rgba(20,20,20,0)');
    g.fillStyle = grd; g.beginPath(); g.ellipse(x, y, rad * (0.6 + r()), rad * 0.5, r() * 3, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

function signMaterial(lines, color, { w = 1024, h = 256, font = '600 120px "DM Sans", Arial', frame = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  const draw = () => {
    g.clearRect(0, 0, w, h);
    if (frame) { g.fillStyle = 'rgba(18,8,30,0.82)'; g.fillRect(8, 8, w - 16, h - 16); g.strokeStyle = color; g.lineWidth = 7; g.shadowColor = color; g.shadowBlur = 24; g.strokeRect(12, 12, w - 24, h - 24); }
    g.fillStyle = '#fff'; g.shadowColor = color; g.shadowBlur = 30; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
    const arr = Array.isArray(lines) ? lines : [lines];
    arr.forEach((l, i) => g.fillText(l, w / 2, h / 2 + (i - (arr.length - 1) / 2) * h * 0.38));
    g.globalCompositeOperation = 'source-atop'; g.fillStyle = color; g.globalAlpha = 0.55; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    t.needsUpdate = true;
  };
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  draw(); if (document.fonts) document.fonts.ready.then(draw);
  return new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, toneMapped: false, fog: false, color: new THREE.Color(1.25, 1.25, 1.25) });
}

export function buildWorld(scene) {
  const R = rng(20261207);
  const solids = [];   // {x,z,hx,hz,h}
  const world = { solids, lamps: [], neon: [], updaters: [] };

  // ---------- Ground, roads, sidewalks ----------
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(420, 280), mat(0x1a1220, 0.9, 0.0));
  ground.rotation.x = -Math.PI / 2; ground.position.set(0, -0.02, 87); ground.receiveShadow = true; scene.add(ground);

  const rough = puddleRoughness();
  const asphalt = new THREE.MeshStandardMaterial({ color: 0x120e17, roughness: 1, roughnessMap: rough, metalness: 0.15, envMapIntensity: 1.25 });
  const walkMat = new THREE.MeshStandardMaterial({ color: 0x33242f, roughness: 0.55, metalness: 0.05, roughnessMap: rough });
  const plane = (w, d, m, x, y, z) => {
    const g = new THREE.PlaneGeometry(w, d);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 40, uv.getY(i) * d / 40);
    const mesh = new THREE.Mesh(g, m); mesh.rotation.x = -Math.PI / 2; mesh.position.set(x, y, z); mesh.receiveShadow = true; scene.add(mesh); return mesh;
  };
  const zMin = -36, zMax = 200;
  for (const x of LAYOUT.roadsX) { plane(13, zMax - zMin, asphalt, x, 0.02, (zMin + zMax) / 2); plane(3.2, zMax - zMin, walkMat, x - 8.1, 0.06, (zMin + zMax) / 2); plane(3.2, zMax - zMin, walkMat, x + 8.1, 0.06, (zMin + zMax) / 2); }
  for (const z of LAYOUT.roadsZ) { plane(380, 12, asphalt, 0, 0.025, z); if (z !== -30) { plane(380, 3.2, walkMat, 0, 0.065, z - 7.6); } plane(380, 3.2, walkMat, 0, 0.065, z + 7.6); }

  // Road dashes (instanced)
  const dashGeo = new THREE.BoxGeometry(0.16, 0.02, 3.2);
  const dashMat = new THREE.MeshBasicMaterial({ color: 0x9c8c86 });
  const dashes = [];
  for (const x of LAYOUT.roadsX) for (let z = -22; z < zMax; z += 8) if (!LAYOUT.roadsZ.some(rz => Math.abs(rz - z) < 8)) dashes.push([x, z, 0]);
  for (const z of LAYOUT.roadsZ) for (let x = -184; x < 184; x += 8) if (!LAYOUT.roadsX.some(rx => Math.abs(rx - x) < 8.5)) dashes.push([x, z, Math.PI / 2]);
  const dashMesh = new THREE.InstancedMesh(dashGeo, dashMat, dashes.length);
  const tmp = new THREE.Object3D();
  dashes.forEach(([x, z, r], i) => { tmp.position.set(x, 0.05, z); tmp.rotation.set(0, r, 0); tmp.updateMatrix(); dashMesh.setMatrixAt(i, tmp.matrix); });
  scene.add(dashMesh);
  // Crosswalk stripes near the waterfront intersections
  const zebra = [];
  for (const x of LAYOUT.roadsX) for (let k = -5; k <= 5; k += 1.4) zebra.push([x + k, -22.6]);
  const zebraMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 0.02, 2.4), dashMat, zebra.length);
  zebra.forEach(([x, z], i) => { tmp.position.set(x, 0.05, z); tmp.rotation.set(0, 0, 0); tmp.updateMatrix(); zebraMesh.setMatrixAt(i, tmp.matrix); });
  scene.add(zebraMesh);

  // ---------- Promenade & sea wall ----------
  const promMat = new THREE.MeshStandardMaterial({ color: 0x3e2834, roughness: 0.4, metalness: 0.05, roughnessMap: rough });
  plane(380, 17, promMat, 0, 0.05, -44.5);
  const seawall = new THREE.Mesh(new THREE.BoxGeometry(380, 1.2, 1.2), mat(0xe9b9c4, 0.45, 0.1));
  seawall.position.set(0, -0.45, -53.4); scene.add(seawall);
  const railMat = mat(0xffe1b0, 0.3, 0.8);
  const rail = new THREE.Mesh(new THREE.BoxGeometry(380, 0.08, 0.08), railMat); rail.position.set(0, 1.0, -52.9); scene.add(rail);
  const postGeo = new THREE.CylinderGeometry(0.05, 0.05, 1.0, 6);
  const posts = new THREE.InstancedMesh(postGeo, railMat, 96); let pi = 0;
  for (let x = -188; x < 188 && pi < 96; x += 4) { if (Math.abs(x - LAYOUT.pierX) < 6) continue; tmp.position.set(x, 0.5, -52.9); tmp.rotation.set(0, 0, 0); tmp.updateMatrix(); posts.setMatrixAt(pi++, tmp.matrix); }
  posts.count = pi; scene.add(posts);

  // ---------- Water (planar reflection; its texture is reused for the wet streets) ----------
  const SHORE = -330;
  const water = new Reflector(new THREE.PlaneGeometry(1800, 900), {
    textureWidth: 1024, textureHeight: 512, clipBias: 0.003, multisample: 0,
    shader: {
      uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uTime: { value: 0 }, uSunX: { value: 0 } },
      vertexShader: 'uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW; void main(){ vUv = textureMatrix*vec4(position,1.0); vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }',
      fragmentShader: `
        uniform vec3 color; uniform sampler2D tDiffuse; uniform float uTime; uniform float uSunX; varying vec4 vUv; varying vec3 vW;
        void main(){
          vec3 V = normalize(cameraPosition - vW);
          float fres = 0.08 + 0.92*pow(1.0 - clamp(V.y, 0.0, 1.0), 4.0);
          vec2 p = vW.xz;
          float w1 = sin(p.x*0.31 + uTime*1.1 + sin(p.y*0.23)) + sin(p.y*0.83 - uTime*1.5 + p.x*0.07);
          float w2 = sin((p.x+p.y)*1.9 + uTime*2.6)*0.5 + sin(p.x*3.1 - p.y*2.3 + uTime*3.4)*0.3 + sin(p.y*5.3 + uTime*4.1)*0.2;
          float dist = length(cameraPosition.xz - p);
          float amp = 0.012 / (1.0 + dist*0.012);
          vec4 uv = vUv; uv.x += (w1*0.4 + w2) * amp * uv.w; uv.y += w2 * amp * 0.5 * uv.w;
          vec3 refl = texture2DProj(tDiffuse, uv).rgb;
          vec3 deep = vec3(0.012, 0.006, 0.03);
          vec3 c = mix(deep, refl, clamp(fres, 0.0, 1.0) * 0.92);
          // sun glitter path
          float width = 22.0 + (-vW.z) * 0.05;
          float col = exp(-pow((vW.x - uSunX) / width, 2.0)) * smoothstep(-40.0, -200.0, vW.z);
          float glit = smoothstep(0.7, 1.0, w2*0.5+0.5);
          c += vec3(1.0, 0.5, 0.3) * col * glit * 0.9;
          c += vec3(1.0, 0.6, 0.7) * pow(clamp(w2*0.5+0.5,0.0,1.0), 18.0) * 0.12;
          gl_FragColor = vec4(c, 1.0);
        }`,
    },
  });
  water.rotation.x = -Math.PI / 2; water.position.set(0, -0.35, -500);
  water.frustumCulled = false;
  water.material.uniforms.uSunX.value = LAYOUT.sunDir.x / -LAYOUT.sunDir.z * 250;
  scene.add(water);

  // ---------- Far skyline across the bay ----------
  const farGround = new THREE.Mesh(new THREE.PlaneGeometry(2000, 400), mat(0x140c1a, 0.95, 0));
  farGround.rotation.x = -Math.PI / 2; farGround.position.set(0, 0.6, SHORE - 200); scene.add(farGround);
  const farWall = new THREE.Mesh(new THREE.BoxGeometry(2000, 2.4, 2), mat(0x1b1024, 0.8, 0)); farWall.position.set(0, 0.5, SHORE); scene.add(farWall);
  const shoreLights = new THREE.Mesh(new THREE.BoxGeometry(2000, 0.25, 0.3), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 1.3, 0.8), toneMapped: false })); shoreLights.position.set(0, 1.9, SHORE + 1.2); scene.add(shoreLights);
  const farMats = [
    { wall: '#2a1838', warm: '#ffd59e', cool: '#9fdcff', accent: '#ff8fd8' },
    { wall: '#1e1e36', warm: '#ffe2b8', cool: '#88c8ff', accent: '#ffb38a' },
    { wall: '#361a34', warm: '#ffc98c', cool: '#c9b5ff', accent: '#ff6fb5' },
    { wall: '#24304a', warm: '#ffe6c4', cool: '#a9e4ff', accent: '#ffd0f0' },
    { wall: '#3a1830', warm: '#ffb98a', cool: '#ffd6a8', accent: '#ff7fbf' },
  ].map((p, i) => { const t = windowTexture(100 + i, p); return new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.55 + (i % 3) * 0.2, roughness: 0.35, metalness: 0.4 }); });
  const bandTex = (() => { const c = document.createElement('canvas'); c.width = 64; c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#1a1830'; g.fillRect(0, 0, 64, 256); for (let y = 0; y < 256; y += 16) { g.fillStyle = y % 48 === 0 ? '#ffcf9a' : '#7fb6ff'; g.globalAlpha = 0.35 + (y % 32) / 64; g.fillRect(0, y + 6, 64, 4); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; })();
  farMats.push(new THREE.MeshStandardMaterial({ map: bandTex, emissive: 0xffffff, emissiveMap: bandTex, emissiveIntensity: 0.7, roughness: 0.15, metalness: 0.7 }));
  const roofDark = mat(0x140c1c, 0.8, 0.1);
  const beacons = [];
  const streakX = [];
  for (let i = 0; i < 120; i++) {
    const x = -760 + i * 12.8 + (R() - 0.5) * 9;
    const z = SHORE - 14 - R() * 110;
    const core = Math.exp(-Math.pow((x + 60) / 230, 2));
    const h = 18 + R() * 30 + core * (24 + R() * 80);
    const w = 9 + R() * 11, d = 9 + R() * 11;
    const g = new THREE.BoxGeometry(w, h, d); scaleBoxUVs(g, w, h, d, 18);
    const m = farMats[Math.floor(R() * farMats.length)];
    const tower = new THREE.Mesh(g, [m, m, roofDark, roofDark, m, m]);
    tower.position.set(x, h / 2, z); scene.add(tower);
    if (h > 55 && R() > 0.45) { // setback crown
      const h2 = h * (0.18 + R() * 0.25), w2 = w * 0.62, d2 = d * 0.62;
      const g2 = new THREE.BoxGeometry(w2, h2, d2); scaleBoxUVs(g2, w2, h2, d2, 18);
      const t2 = new THREE.Mesh(g2, [m, m, roofDark, roofDark, m, m]); t2.position.set(x, h + h2 / 2, z); scene.add(t2);
    }
    if (R() > 0.45) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff3355, toneMapped: false })); b.position.set(x, h + 1.2, z); scene.add(b); beacons.push(b); }
    if (h > 105 && R() > 0.4) { const spire = new THREE.Mesh(new THREE.ConeGeometry(w * 0.18, h * 0.22, 6), roofDark); spire.position.set(x, h + h * 0.11, z); scene.add(spire); const crown = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.6, d + 0.6), new THREE.MeshBasicMaterial({ color: R() > 0.5 ? 0xff6ad5 : 0x7fe3ff, toneMapped: false })); crown.position.set(x, h - 2, z); scene.add(crown); }
    streakX.push({ x, w, h, hue: i % 3 });
  }
  // ---------- Buildings ----------
  const palettes = [
    { wall: '#4a2440', warm: '#ffd29a', cool: '#a6dcff', accent: '#ff8ed3' },
    { wall: '#2b2c48', warm: '#ffe0b0', cool: '#8fd0ff', accent: '#ffa37a' },
    { wall: '#5a3046', warm: '#ffc58a', cool: '#d1bcff', accent: '#ff7ab8' },
    { wall: '#363050', warm: '#ffd9a6', cool: '#9ee8ff', accent: '#ff9ccf' },
  ];
  const facadeMats = palettes.map((p, i) => { const t = windowTexture(7 + i, p); return new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.55, roughness: 0.32, metalness: 0.35, envMapIntensity: 0.8 }); });
  const roofMat = mat(0x2a1a2e, 0.8, 0.1);
  const trimPink = new THREE.MeshBasicMaterial({ color: 0xff6fd0, toneMapped: false });
  const trimBlue = new THREE.MeshBasicMaterial({ color: 0x7fe0ff, toneMapped: false });
  const shopMats = ['#ffbf85', '#ff8ccf', '#9fe6ff', '#ffd89a'].map((c, i) => {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64; const g = cv.getContext('2d');
    g.fillStyle = '#140b18'; g.fillRect(0, 0, 256, 64);
    for (let x = 6; x < 256; x += 42) { const lit = (x * 7 + i * 13) % 5 !== 0; g.fillStyle = lit ? c : '#2a1a2e'; g.globalAlpha = lit ? 0.85 : 1; g.fillRect(x, 14, 34, 44); g.globalAlpha = 1; g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x + 16, 14, 2, 44); }
    g.fillStyle = c; g.fillRect(0, 4, 256, 3);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.x = 4;
    return new THREE.MeshStandardMaterial({ color: 0x222222, map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 1.1, roughness: 0.2, metalness: 0.3 });
  });
  const awningMats = [0xd84a8c, 0x3c8aa8, 0xe9a040, 0x8a3aa8].map(c => mat(c, 0.6, 0.05));

  function building(x, z, w, d, h, idx, opts = {}) {
    solids.push({ x, z, hx: w / 2, hz: d / 2, h });
    const g = new THREE.BoxGeometry(w, h, d); scaleBoxUVs(g, w, h, d, 24);
    const fm = facadeMats[idx % facadeMats.length];
    const body = new THREE.Mesh(g, [fm, fm, roofMat, roofMat, fm, fm]);
    body.position.set(x, h / 2, z); body.castShadow = true; body.receiveShadow = true; scene.add(body);
    // storefront band
    const shop = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 3.2, d + 0.3), shopMats[idx % shopMats.length]);
    shop.position.set(x, 1.6, z); scene.add(shop);
    const awn = new THREE.Mesh(new THREE.BoxGeometry(w + 2.2, 0.25, d + 2.2), awningMats[idx % awningMats.length]);
    awn.position.set(x, 3.6, z); awn.castShadow = true; scene.add(awn);
    if (!opts.noTrim) {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 0.22, d + 0.5), idx % 3 === 0 ? trimPink : trimBlue);
      trim.position.set(x, h - 0.6, z); scene.add(trim);
    }
    const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.8, 0.7, d + 0.8), roofMat); cap.position.set(x, h + 0.35, z); scene.add(cap);
    if (!opts.flatRoof && R() > 0.4) { const hut = new THREE.Mesh(new THREE.BoxGeometry(w * 0.3, 3, d * 0.3), roofMat); hut.position.set(x + (R() - 0.5) * w * 0.4, h + 1.5, z + (R() - 0.5) * d * 0.4); scene.add(hut); }
    return body;
  }

  // block centres between roads
  const blocksX = [-148, -82.5, -27.5, 27.5, 82.5, 148];
  const blocksZ = [2.5, 67.5, 132.5];
  let idx = 0;
  for (const bx of blocksX) for (const bz of blocksZ) {
    const maxW = Math.abs(bx) > 140 ? 40 : 34, maxD = 44;
    if (bx === 82.5 && bz === 2.5) continue;   // Hotel Solara (landmark)
    if (bx === 27.5 && bz === 67.5) continue;  // Night Bloom park
    if (bx === -82.5 && bz === 2.5) {          // low marina club near the start, keeps the opening view open
      building(bx - 4, bz + 6, 26, 30, 12, idx++, { flatRoof: true });
      continue;
    }
    if (R() > 0.45) {
      const w = maxW * (0.75 + R() * 0.25), d = maxD * (0.75 + R() * 0.25);
      building(bx, bz, w, d, 18 + R() * 38, idx++);
    } else {
      const w = maxW * (0.8 + R() * 0.2);
      building(bx, bz - 11, w, 20, 14 + R() * 30, idx++);
      building(bx, bz + 11, w * 0.85, 20, 20 + R() * 40, idx++);
    }
  }

  // ---------- Hotel Solara: the landmark with the rooftop ----------
  const hotel = { x: 82.5, z: 2.5, w: 30, d: 36, h: 44 };
  const hb = building(hotel.x, hotel.z, hotel.w, hotel.d, hotel.h, 2, { flatRoof: true, noTrim: true });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.35, hotel.h - 4, 0.35), trimPink);
    strip.position.set(hotel.x + sx * (hotel.w / 2 + 0.2), hotel.h / 2 + 2, hotel.z + sz * (hotel.d / 2 + 0.2)); scene.add(strip);
  }
  const vSign = new THREE.Mesh(new THREE.PlaneGeometry(4, 22));
  // simple vertical lettering: draw individually
  {
    const c = document.createElement('canvas'); c.width = 180; c.height = 900; const g = c.getContext('2d');
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const draw = () => { g.clearRect(0, 0, 180, 900); g.fillStyle = 'rgba(20,8,30,.85)'; g.fillRect(6, 6, 168, 888); g.strokeStyle = '#ff8bd8'; g.lineWidth = 6; g.shadowColor = '#ff6fd0'; g.shadowBlur = 20; g.strokeRect(10, 10, 160, 880);
      g.font = '700 112px "Playfair Display", Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffe9f6';
      'SOLARA'.split('').forEach((ch, i) => g.fillText(ch, 90, 90 + i * 144)); t.needsUpdate = true; };
    draw(); document.fonts && document.fonts.ready.then(draw);
    vSign.material = new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, toneMapped: false, color: new THREE.Color(1.2, 1.2, 1.2) });
  }
  vSign.position.set(hotel.x - hotel.w / 2 + 3, 24, hotel.z - hotel.d / 2 - 1.2); vSign.rotation.y = Math.PI; scene.add(vSign);
  const entrance = new THREE.Mesh(new THREE.BoxGeometry(12, 0.3, 4), new THREE.MeshBasicMaterial({ color: 0xffd89a }));
  entrance.position.set(hotel.x, 4.2, hotel.z - hotel.d / 2 - 2.5); scene.add(entrance);
  const hotelSign = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.6), signMaterial('HOTEL SOLARA', '#ffcf8a', { font: '600 112px "Playfair Display", Georgia' }));
  hotelSign.position.set(hotel.x + 3, 6.2, hotel.z - hotel.d / 2 - 0.5); hotelSign.rotation.y = Math.PI; scene.add(hotelSign);
  world.hotel = hotel;

  // ---------- Night Bloom park ----------
  const park = { x: 27.5, z: 67.5 };
  const lawn = new THREE.Mesh(new THREE.PlaneGeometry(36, 46), mat(0x23352e, 0.85, 0));
  lawn.rotation.x = -Math.PI / 2; lawn.position.set(park.x, 0.08, park.z); lawn.receiveShadow = true; scene.add(lawn);
  const fountain = new THREE.Mesh(new THREE.CylinderGeometry(5, 5.4, 0.9, 40), mat(0xe8cfd6, 0.35, 0.1)); fountain.position.set(park.x, 0.45, park.z); scene.add(fountain);
  solids.push({ x: park.x, z: park.z, hx: 5.4, hz: 5.4, h: 1 });
  const pool = new THREE.Mesh(new THREE.CircleGeometry(4.6, 40), new THREE.MeshBasicMaterial({ color: 0x5fd7ff, transparent: true, opacity: 0.85 }));
  pool.rotation.x = -Math.PI / 2; pool.position.set(park.x, 0.92, park.z); scene.add(pool);
  const parkSign = new THREE.Mesh(new THREE.PlaneGeometry(13, 3.2), signMaterial('NIGHT / BLOOM', '#ffd784'));
  parkSign.position.set(park.x, 5.2, park.z + 22); scene.add(parkSign);
  const sPost = new THREE.Mesh(new THREE.BoxGeometry(0.3, 4, 0.3), mat(0x2a2030, 0.4, 0.6)); sPost.position.set(park.x - 5, 2, park.z + 22); scene.add(sPost);
  const sPost2 = sPost.clone(); sPost2.position.x = park.x + 5; scene.add(sPost2);
  // glowing flower beds
  const bloomCols = [0xff6fd0, 0xffd27a, 0x8fe6ff, 0xff9a7a];
  for (let i = 0; i < 60; i++) {
    const a = R() * Math.PI * 2, rr = 8 + R() * 8;
    const f = glowSprite(bloomCols[i % 4], 1.4 + R(), 0.85);
    f.position.set(park.x + Math.cos(a) * rr, 0.5, park.z + Math.sin(a) * rr * 1.3); scene.add(f);
  }
  world.park = park;

  // ---------- Signs ----------
  // signs mounted on the facade facing a road: side = 'n' (faces -z) or 'w' (faces -x) or 'e'
  const faceSign = (label, color, px, pz, side, w = 11, h = 2.8) => {
    const cands = solids.filter(b => Math.abs(px - b.x) <= b.hx + 0.01 && Math.abs(pz - b.z) <= b.hz + 30);
    if (!cands.length) return;
    let b = cands[0];
    if (side === 'n') b = cands.reduce((a, c) => (c.z - c.hz < a.z - a.hz ? c : a));
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), signMaterial(label, color));
    const y = Math.min(b.h - 3, 13);
    if (side === 'n') { m.position.set(px, y, b.z - b.hz - 0.35); m.rotation.y = Math.PI; }
    if (side === 'w') { m.position.set(b.x - b.hx - 0.35, y, pz); m.rotation.y = -Math.PI / 2; }
    if (side === 'e') { m.position.set(b.x + b.hx + 0.35, y, pz); m.rotation.y = Math.PI / 2; }
    scene.add(m);
  };
  faceSign('MARÉE', '#94dcff', -27.5, 2.5, 'n');
  faceSign('THE MOON ROOM', '#ff8bd4', -86.5, 8.5, 'n', 12, 3);
  faceSign('PALOMA', '#ffd784', 27.5, 2.5, 'n', 9, 2.6);
  faceSign('VELVET', '#ff7cd3', -27.5, 67.5, 'w', 9, 2.4);
  faceSign('LUMEN', '#94dcff', -82.5, 67.5, 'e', 9, 2.4);

  // ---------- Palms (instanced) ----------
  const palmSpots = [];
  for (let x = -176; x <= 176; x += 16) { const px = x + (R() - 0.5) * 3, sc = 0.95 + R() * 0.35; if (Math.abs(px - LAYOUT.pierX) > 8 && Math.abs(px + 62) > 7) palmSpots.push([px, -50.2, sc]); }
  for (const x of LAYOUT.roadsX) for (let z = -12; z < 196; z += 22) { palmSpots.push([x - 10.4, z, 0.8 + R() * 0.3]); palmSpots.push([x + 10.4, z + 11, 0.8 + R() * 0.3]); }
  for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; palmSpots.push([park.x + Math.cos(a) * 14, park.z + Math.sin(a) * 18, 1 + R() * 0.3]); }
  buildPalms(scene, palmSpots.filter(([x, z]) => !solids.some(b => Math.abs(x - b.x) < b.hx + 1 && Math.abs(z - b.z) < b.hz + 1)), R);

  // ---------- Street lamps (instanced poles, glow sprites, few real lights) ----------
  const lampSpots = [];
  for (let x = -172; x <= 172; x += 24) lampSpots.push([x, -51.7, 0xffc98f]);
  for (const x of LAYOUT.roadsX) for (let z = 0; z < 196; z += 26) lampSpots.push([x + 7.2, z, (z / 26) % 2 ? 0xff9ed8 : 0xffc98f]);
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.13, 6, 8); poleGeo.translate(0, 3, 0);
  const poles = new THREE.InstancedMesh(poleGeo, mat(0x261d2e, 0.35, 0.7), lampSpots.length);
  lampSpots.forEach(([x, z, c], i) => {
    tmp.position.set(x, 0, z); tmp.rotation.set(0, 0, 0); tmp.updateMatrix(); poles.setMatrixAt(i, tmp.matrix);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshBasicMaterial({ color: c, toneMapped: false }));
    bulb.position.set(x, 6.05, z); scene.add(bulb);
    const glow = glowSprite(c, 4.5, 0.55); glow.position.set(x, 6.05, z); scene.add(glow);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(4.2, 24), new THREE.MeshBasicMaterial({ map: GLOW, color: c, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }));
    pool.rotation.x = -Math.PI / 2; pool.position.set(x, 0.09, z); scene.add(pool);
    world.lamps.push({ x, z, c });
  });
  scene.add(poles);
  // a handful of real lights where the camera spends most time
  for (const [x, y, z, c, i] of [[-60, 6, -51.7, 0xffc28a, 22], [-24, 6, -51.7, 0xffc28a, 18], [7.2, 6, 0, 0xff9ed8, 16], [62.2, 6, 104, 0xffc98f, 16], [82, 6, -24, 0xffc98f, 18]]) {
    const l = new THREE.PointLight(c, i, 26, 1.8); l.position.set(x, y, z); scene.add(l);
  }

  // ---------- Pier & yachts ----------
  const deckMat = mat(0x7a4f52, 0.55, 0.02, { roughnessMap: rough });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(9, 0.35, 34), deckMat); deck.position.set(LAYOUT.pierX, 0.0, -70); deck.receiveShadow = true; scene.add(deck);
  for (const s of [-1, 1]) { const r2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 34), railMat); r2.position.set(LAYOUT.pierX + s * 4.4, 1.0, -70); scene.add(r2); }
  for (let z = -56; z > -88; z -= 8) for (const s of [-1, 1]) {
    const b = glowSprite(0xffd7a4, 2.2, 0.7); b.position.set(LAYOUT.pierX + s * 4.4, 1.3, z); scene.add(b);
  }
  const yachts = [];
  for (let i = 0; i < 5; i++) yachts.push(createYacht(scene, -118 + i * 17 + (i > 1 ? 14 : 0), -66 - (i % 2) * 14, 0.9 + R() * 0.4));
  yachts.push(createYacht(scene, 40, -120, 1.8));
  world.yachts = yachts;

  // ---------- Bridge silhouette across the bay ----------
  const bridgeMat = mat(0x22162c, 0.6, 0.4);
  const span = new THREE.Mesh(new THREE.BoxGeometry(420, 1.6, 5), bridgeMat); span.position.set(260, 14, -150); span.rotation.y = 0.35; scene.add(span);
  const bLights = new THREE.Mesh(new THREE.BoxGeometry(420, 0.3, 5.2), new THREE.MeshBasicMaterial({ color: 0xffd0a0, toneMapped: false })); bLights.position.copy(span.position); bLights.position.y = 15; bLights.rotation.y = 0.35; scene.add(bLights);

  world.water = water;
  world.beacons = beacons;
  return world;
}

function buildPalms(scene, spots, R) {
  // trunk: gently curved, ringed
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.38, 8, 8, 16);
  const pos = trunkGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) + 4; const t = y / 8;
    const ring = 1 + 0.06 * Math.sin(y * 6.5);
    pos.setX(i, pos.getX(i) * ring + t * t * 0.9); pos.setZ(i, pos.getZ(i) * ring); pos.setY(i, y);
  }
  trunkGeo.computeVertexNormals();
  // crown: merged fronds
  const fronds = [];
  for (let k = 0; k < 11; k++) {
    const g = new THREE.PlaneGeometry(1.1, 4.6, 1, 10);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) + 2.3; const t = y / 4.6;
      const width = Math.sin(Math.min(1, t * 1.15) * Math.PI) * (1 - t * 0.35);
      p.setX(i, p.getX(i) * width);
      p.setZ(i, -t * t * 2.1 + Math.abs(p.getX(i)) * 0.5);
      p.setY(i, y);
    }
    g.rotateX(-Math.PI / 2 + 0.38);
    g.rotateY(k / 11 * Math.PI * 2 + (k % 2) * 0.2);
    g.translate(0.9, 8.0, 0);
    fronds.push(g);
  }
  const crownGeo = mergeSimple(fronds);
  crownGeo.computeVertexNormals();
  const trunkMat = mat(0x6b4638, 0.85, 0);
  const leafMat = mat(0x1d3b30, 0.6, 0.02, { side: THREE.DoubleSide, emissive: 0x0a1a12, emissiveIntensity: 0.4 });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
  const crowns = new THREE.InstancedMesh(crownGeo, leafMat, spots.length);
  const o = new THREE.Object3D();
  spots.forEach(([x, z, s], i) => {
    o.position.set(x, 0, z); o.rotation.set(0, R() * Math.PI * 2, 0); o.scale.setScalar(s); o.updateMatrix();
    trunks.setMatrixAt(i, o.matrix); crowns.setMatrixAt(i, o.matrix);
  });
  trunks.castShadow = crowns.castShadow = true;
  scene.add(trunks, crowns);
}

export function mergeSimple(geos) {
  let total = 0, itotal = 0;
  for (const g of geos) { total += g.attributes.position.count; itotal += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), idx = new Uint32Array(itotal);
  let vo = 0, io = 0;
  for (const g of geos) {
    if (!g.attributes.normal) g.computeVertexNormals();
    pos.set(g.attributes.position.array, vo * 3); nor.set(g.attributes.normal.array, vo * 3);
    const n = g.attributes.position.count;
    if (g.index) { for (let i = 0; i < g.index.count; i++) idx[io + i] = g.index.array[i] + vo; io += g.index.count; }
    else { for (let i = 0; i < n; i++) idx[io + i] = vo + i; io += n; }
    vo += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

function createYacht(scene, x, z, s) {
  const g = new THREE.Group();
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-4, 0.9); hullShape.lineTo(4.6, 0.9); hullShape.quadraticCurveTo(4.2, 0.1, 3.0, -0.4); hullShape.lineTo(-3.8, -0.4); hullShape.lineTo(-4, 0.9);
  const hull = new THREE.Mesh(new THREE.ExtrudeGeometry(hullShape, { depth: 2.6, bevelEnabled: true, bevelSize: 0.25, bevelThickness: 0.3, bevelSegments: 3 }), mat(0xf6efe8, 0.25, 0.15));
  hull.position.z = -1.3; g.add(hull);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.1, 2.2), mat(0xfff6ee, 0.3, 0.1)); cabin.position.set(-0.4, 1.5, 0); g.add(cabin);
  const win = new THREE.Mesh(new THREE.BoxGeometry(4.25, 0.45, 2.25), new THREE.MeshBasicMaterial({ color: 0xffd6a0 })); win.position.set(-0.4, 1.55, 0); g.add(win);
  const top = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.8, 1.9), mat(0xfff6ee, 0.3, 0.1)); top.position.set(-0.8, 2.4, 0); g.add(top);
  const glow = glowSprite(0xffc890, 6, 0.4); glow.position.set(0, 1.6, 0); g.add(glow);
  g.scale.setScalar(s); g.position.set(x, 0, z); g.rotation.y = -0.25 + (x % 3) * 0.1; scene.add(g);
  g.userData.baseY = 0; g.userData.phase = x * 0.13;
  return g;
}
