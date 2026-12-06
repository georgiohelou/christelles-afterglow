// Performance helpers: static batching of top-level meshes and layer assignment for cheap props.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const CELL = 90; // metres; merged batches stay spatially local so frustum culling still works

function cleanGeometry(geo, matrix) {
  // stay indexed: expanding to non-indexed tripled the vertex data and made the first-frame upload stall the GPU
  let g = geo.clone();
  if (!g.index) { const n = g.attributes.position.count, idx = new Uint32Array(n); for (let i = 0; i < n; i++) idx[i] = i; g.setIndex(new THREE.BufferAttribute(idx, 1)); }
  for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
  for (const name of Object.keys(g.attributes)) { const a = g.attributes[name]; if (a.isInterleavedBufferAttribute || a.normalized || !(a.array instanceof Float32Array)) { const out = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent ? a.getComponent(i, k) : [a.getX, a.getY, a.getZ, a.getW][k].call(a, i); g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize)); } }
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (!(g.index.array instanceof Uint32Array)) g.setIndex(new THREE.BufferAttribute(Uint32Array.from(g.index.array), 1));
  g.clearGroups();
  g.applyMatrix4(matrix);
  return g;
}
function subGeometry(geo, group) {
  const g = geo.clone();
  if (geo.index) { const idx = geo.index.array.slice(group.start, group.start + group.count); g.setIndex(new THREE.BufferAttribute(idx, 1)); }
  else { /* non-indexed: keep the range */
    const out = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(geo.attributes)) out.setAttribute(k, new THREE.BufferAttribute(a.array.slice(group.start * a.itemSize, (group.start + group.count) * a.itemSize), a.itemSize));
    return out;
  }
  g.clearGroups();
  return g;
}

// Merge plain, static, top-level meshes that share a material (and cell). Returns stats.
export function batchStatic(scene, { skip = () => false } = {}) {
  const buckets = new Map();
  const removed = [];
  let before = 0;
  for (const o of [...scene.children]) {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || !o.visible) continue;
    if (o.userData.dynamic || skip(o)) continue;
    if (o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) continue;    // reflectors / custom passes
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (mats.some(m => !m || m.isShaderMaterial || m.isRawShaderMaterial)) continue;
    o.updateMatrixWorld(true);
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const c = o.geometry.boundingSphere.center.clone().applyMatrix4(o.matrixWorld);
    const cell = Math.floor(c.x / CELL) + ',' + Math.floor(c.z / CELL);
    const parts = Array.isArray(o.material) && o.geometry.groups.length
      ? o.geometry.groups.map(gr => [o.material[gr.materialIndex], subGeometry(o.geometry, gr)])
      : [[mats[0], o.geometry]];
    for (const [m, g] of parts) {
      const key = [m.uuid, cell, o.castShadow, o.receiveShadow, o.layers.mask, o.renderOrder].join('|');
      if (!buckets.has(key)) buckets.set(key, { m, cast: o.castShadow, recv: o.receiveShadow, layers: o.layers.mask, ro: o.renderOrder, geos: [] });
      buckets.get(key).geos.push(cleanGeometry(g, o.matrixWorld));
    }
    removed.push(o); before++;
  }
  let after = 0;
  for (const b of buckets.values()) {
    const merged = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, b.m);
    mesh.castShadow = b.cast; mesh.receiveShadow = b.recv; mesh.layers.mask = b.layers; mesh.renderOrder = b.ro;
    mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    mesh.userData.batched = true;
    scene.add(mesh); after++;
  }
  for (const o of removed) scene.remove(o);
  return { before, after };
}

// Put cheap visual dressing on layer 2: the main camera renders it, but the water-reflection camera and the
// shadow camera (both layer 0 only) skip it.
export function moveToDetailLayer(objects) {
  for (const root of objects) root.traverse(o => { o.layers.set(2); });
}
