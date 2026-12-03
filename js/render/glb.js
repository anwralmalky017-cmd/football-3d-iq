// Minimal GLB reader: returns one BufferGeometry per named mesh node (for the head: Head, Eyes, HairCap).
// Supports float positions/normals/uvs and unsigned int or short indices, tightly packed or strided.
import * as THREE from '../../vendor/three.module.min.js';

const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const READERS = { 5123: ['getUint16', 2], 5125: ['getUint32', 4], 5126: ['getFloat32', 4] };

function readAccessor(json, bin, index) {
  const a = json.accessors[index];
  const bv = json.bufferViews[a.bufferView];
  const [getter, bytes] = READERS[a.componentType];
  const n = SIZES[a.type];
  const stride = bv.byteStride || n * bytes;
  const base = (bv.byteOffset || 0) + (a.byteOffset || 0);
  const view = new DataView(bin);
  const out = new Float32Array(a.count * n);
  const isIndex = a.type === 'SCALAR' && a.componentType !== 5126;
  const outArr = isIndex ? new Uint32Array(a.count) : out;
  for (let i = 0; i < a.count; i++) {
    for (let k = 0; k < n; k++) {
      const v = view[getter](base + i * stride + k * bytes, true);
      if (isIndex) outArr[i] = v; else out[i * n + k] = v;
    }
  }
  return { data: outArr, size: n };
}

export function parseGlb(buffer) {
  const dv = new DataView(buffer);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('bad glb');
  const total = Math.min(dv.getUint32(8, true), buffer.byteLength);
  let off = 12, json = null, bin = null;
  while (off + 8 <= total) {
    const len = dv.getUint32(off, true);
    const type = dv.getUint32(off + 4, true);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, off + 8, len)));
    else if (type === 0x004e4942) bin = buffer.slice(off + 8, off + 8 + len);
    off += 8 + len;
  }
  if (!json || !bin) throw new Error('glb missing chunks');
  const geos = {};
  for (const node of json.nodes || []) {
    if (node.mesh === undefined || !node.name) continue;
    const mesh = json.meshes[node.mesh];
    const prim = mesh.primitives[0];
    const attr = prim.attributes;
    const geo = new THREE.BufferGeometry();
    const pos = readAccessor(json, bin, attr.POSITION);
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos.data, 3));
    if (attr.NORMAL !== undefined) geo.setAttribute('normal', new THREE.Float32BufferAttribute(readAccessor(json, bin, attr.NORMAL).data, 3));
    if (attr.TEXCOORD_0 !== undefined) geo.setAttribute('uv', new THREE.Float32BufferAttribute(readAccessor(json, bin, attr.TEXCOORD_0).data, 2));
    if (prim.indices !== undefined) geo.setIndex(new THREE.BufferAttribute(readAccessor(json, bin, prim.indices).data, 1));
    geo.computeBoundingBox();
    geos[node.name] = geo;
  }
  return geos;
}

export async function loadGlb(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('glb http ' + res.status);
  return parseGlb(await res.arrayBuffer());
}
