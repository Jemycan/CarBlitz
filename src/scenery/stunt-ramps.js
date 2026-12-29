/**
 * What a stunt jump looks like: a steel deck with glowing chevrons, solid sides and two pennants at the lip.
 */
import * as THREE from 'three';
import {
  boxPart,
  mergeParts,
  paintGeometry,
  releaseAfterUpload,
  vertexColorMaterial,
} from '../render/geometry.js';
import { litMaterial } from '../render/materials.js';
import { uniforms } from '../render/uniforms.js';
import { deckHeight, ramps } from '../world/ramps.js';

const SLICES = 10; // straight pieces that make up the curve
const PINK = '#ff2e7e';
const WHITE = '#eef0f3';
const STEEL = '#343a44';

/** Flat facets given as corners, three or four each, wound so they face outwards. */
function facets(list) {
  const position = [];
  for (const [a, b, c, d] of list) position.push(...a, ...b, ...c, ...(d ? [...a, ...c, ...d] : []));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute(new Float32Array((position.length / 3) * 2), 2),
  );
  geometry.computeVertexNormals();
  return geometry;
}

function bodyOf({ w, l, h }) {
  const at = (share, side, lift = 0) => [
    (side * w) / 2,
    share <= 0 ? lift : deckHeight(h, share) + lift,
    (share - 0.5) * l,
  ];
  const ground = (share, side) => [(side * w) / 2, -1.2, (share - 0.5) * l];
  const deck = [];
  const sides = [];
  const trim = [];
  for (let k = 0; k < SLICES; k++) {
    const [a, b] = [k / SLICES, (k + 1) / SLICES];
    deck.push([at(a, -1), at(b, -1), at(b, 1), at(a, 1)]);
    sides.push([ground(a, 1), at(a, 1), at(b, 1), ground(b, 1)]);
    sides.push([ground(b, -1), at(b, -1), at(a, -1), ground(a, -1)]);
    for (const side of [-1, 1]) {
      const lean = -Math.atan((deckHeight(h, b) - deckHeight(h, a)) / (l / SLICES));
      const [, y0, z0] = at(a, side);
      const [, y1, z1] = at(b, side);
      const length = Math.hypot(y1 - y0, z1 - z0) + 0.05;
      trim.push(boxPart(0.16, 0.22, length, (side * w) / 2, (y0 + y1) / 2, (z0 + z1) / 2, PINK, lean));
    }
  }
  const back = [ground(1, -1), ground(1, 1), at(1, 1), at(1, -1)];
  return [
    paintGeometry(facets(deck), STEEL),
    paintGeometry(facets([...sides, back]), WHITE),
    ...trim,
    boxPart(w, 0.24, 0.16, 0, h, l / 2, PINK),
    ...[-1, 1].flatMap(side => [
      boxPart(0.1, h + 3.4, 0.1, side * (w / 2 + 0.35), (h + 3.4) / 2, l / 2, WHITE),
      boxPart(0.05, 0.75, 1.5, side * (w / 2 + 0.35), h + 2.95, l / 2 - 0.8, PINK),
    ]),
  ];
}

/** Arrows up the middle of the deck, a finger above it. */
function chevronsOf({ w, l, h }) {
  const LIFT = 0.03;
  const reach = w * 0.34;
  const point = (x, z) => [x, deckHeight(h, Math.max(0, z / l + 0.5)) + LIFT, z];
  const list = [];
  for (const share of [0.22, 0.42, 0.62, 0.82]) {
    const z = (share - 0.5) * l;
    const [thick, sweep] = [l * 0.05, l * 0.075];
    for (const side of [-1, 1]) {
      const tip = [point(0, z + sweep), point(0, z + sweep - thick)];
      const tail = [point(side * reach, z), point(side * reach, z - thick)];
      list.push(side > 0 ? [tail[1], tip[1], tip[0], tail[0]] : [tail[0], tip[0], tip[1], tail[1]]);
    }
  }
  return facets(list);
}

export function makeStuntRamps(scene) {
  const matrix = new THREE.Matrix4();
  const steel = vertexColorMaterial({ metalness: 0.25, roughness: 0.6, side: THREE.DoubleSide });
  const glow = new THREE.MeshStandardMaterial({
    color: PINK,
    emissive: PINK,
    roughness: 0.5,
    side: THREE.DoubleSide,
  });
  glow.onBeforeRender = () => (glow.emissiveIntensity = 0.35 + uniforms.uNight.value * 0.5);
  litMaterial(glow, 'chevrons');
  for (const ramp of ramps) {
    matrix.makeRotationY(Math.atan2(ramp.sx, ramp.sz)).setPosition(ramp.x, ramp.y, ramp.z);
    for (const [geometry, material] of [
      [mergeParts(bodyOf(ramp)), steel],
      [chevronsOf(ramp), glow],
    ]) {
      const mesh = new THREE.Mesh(geometry.applyMatrix4(matrix), material);
      mesh.geometry.computeBoundingSphere();
      mesh.castShadow = material === steel;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      releaseAfterUpload(mesh.geometry);
      scene.add(mesh);
    }
  }
}
