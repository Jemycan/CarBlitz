/**
 * Helpers for building vertex-coloured meshes from simple shapes.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { litMaterial } from './materials.js';

/** A copy without shared vertices, or the geometry itself if it has none. */
export const flattened = g => (g.index ? g.toNonIndexed() : g);

export const boxPart = (w, h, d, x, y, z, c, rx = 0, ry = 0, rz = 0) =>
  paintGeometry(new THREE.BoxGeometry(w, h, d).rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z), c);

export const cylinderPart = (r0, r1, h, n, x, y, z, c, rx = 0, rz = 0) =>
  paintGeometry(new THREE.CylinderGeometry(r0, r1, h, n).rotateX(rx).rotateZ(rz).translate(x, y, z), c);

export function paintGeometry(g, c) {
  g = flattened(g);
  const n = g.attributes.position.count;
  const k = new THREE.Color(c);
  const a = new Float32Array(n * 3);

  for (let i = 0; i < n; i++) k.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

export const mergeParts = a => mergeGeometries(a);

export const vertexColorMaterial = (o = {}) =>
  litMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, ...o }), 'vc');

function dropArray() {
  this.array = new this.array.constructor(0);
}

/**
 * Lets go of the main-memory copy of static geometry once the graphics card holds its own. Only for
 * meshes whose vertices are never read or changed again.
 */
export function releaseAfterUpload(geometry) {
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  for (const attribute of [...Object.values(geometry.attributes), geometry.index]) {
    if (attribute && !attribute.isInterleavedBufferAttribute) attribute.onUpload(dropArray);
  }
}
