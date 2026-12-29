/**
 * Country junction signs: a direction board with road names on every approach, and a give-way
 * or stop sign where the smaller road meets the bigger one.
 */
import * as THREE from 'three';
import { boxPart, cylinderPart, mergeParts, vertexColorMaterial } from '../render/geometry.js';
import { litMaterial } from '../render/materials.js';
import { uniforms } from '../render/uniforms.js';
import { terrainHeight } from '../world/heightfield.js';
import { junctions } from '../world/junctions.js';
import { addObstacle } from '../world/obstacles.js';
import { inJumpLane } from '../world/ramps.js';
import { pointOnRoad, roads } from '../world/road-network.js';

const BOARD = { width: 4.2, height: 1.05, base: 2.1 };
const ROW = 64; // atlas pixels per name
const COLOURS = { road: '#0d5a33', track: '#7a1030', dirt: '#6b4420', street: '#1c3f8f' };

export function makeSignposts(scene) {
  const names = roads.filter(R => R.kind !== 'street');
  const atlas = paintAtlas(names);
  const boards = [];
  const posts = [];
  for (const J of junctions) {
    for (const arm of J.arms) {
      const others = J.roads.map(q => q[0]).filter(R => R !== arm.R);
      const place = approachPoint(arm, Math.max(...arm.cut) + 16, 2.4 + BOARD.width / 2);
      if (!place || inJumpLane(place.x, place.z)) continue;
      const { x, y, z, yaw } = place;
      others.slice(0, 2).forEach((R, row) => {
        const v = names.indexOf(R);
        const lift = y + BOARD.base + row * (BOARD.height + 0.08) + BOARD.height / 2;
        boards.push(boardGeometry(v, names.length).rotateY(yaw).translate(x, lift, z));
      });
      const tall = BOARD.base + others.length * (BOARD.height + 0.08);
      for (const side of [-1.5, 1.5]) {
        posts.push(
          cylinderPart(0.055, 0.055, tall, 6, side, tall / 2, -0.06, '#7d8184')
            .rotateY(yaw)
            .translate(x, y, z),
        );
      }
      addObstacle({ t: 0, x, z, r: 0.5, y: y + 3 });
      if (arm.minor && arm.R.kind !== 'dirt') posts.push(...giveWay(arm));
    }
  }
  const board = new THREE.MeshStandardMaterial({ map: atlas, emissiveMap: atlas, roughness: 0.55 });
  board.emissive.set('#ffffff');
  board.onBeforeRender = () => (board.emissiveIntensity = 0.03 + uniforms.uNight.value * 0.35);
  litMaterial(board, 'signboard');
  for (const [parts, material] of [
    [boards, board],
    [posts, vertexColorMaterial({ metalness: 0.3, roughness: 0.6 })],
  ]) {
    const mesh = new THREE.Mesh(mergeParts(parts), material);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

/** A spot on the driver's right, `distance` metres before the junction, facing them. */
function approachPoint(arm, distance, beside) {
  const room = arm.dir > 0 ? arm.R.len - arm.s : arm.s;
  if (!arm.R.closed && room < distance + 5) return null;
  const p = pointOnRoad(arm.R, arm.s + arm.dir * distance, arm.dir * (arm.R.hw + beside));
  return {
    x: p.x,
    y: terrainHeight(p.x, p.z) - 0.1,
    z: p.z,
    yaw: Math.atan2(p.tx * arm.dir, p.tz * arm.dir),
  };
}

function giveWay(arm) {
  const place = approachPoint(arm, Math.max(...arm.cut) + 1.5, 1.6);
  if (!place) return [];
  const { x, y, z, yaw } = place;
  const plate = (r, depth, colour) =>
    cylinderPart(r, r, 0.04, 8, 0, 0, 0, colour, Math.PI / 2, Math.PI / 8).translate(0, 2.35, depth);
  return [
    cylinderPart(0.045, 0.045, 2.6, 6, 0, 1.3, -0.05, '#8b8f92'),
    plate(0.42, 0, '#f2f2ee'),
    plate(0.38, 0.012, '#b5141a'),
    boxPart(0.46, 0.13, 0.02, 0, 2.35, 0.04, '#f2f2ee'),
  ].map(g => g.rotateY(yaw).translate(x, y, z));
}

function boardGeometry(row, rows) {
  const g = new THREE.PlaneGeometry(BOARD.width, BOARD.height).toNonIndexed();
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (row + 1 - uv.getY(i)) / rows);
  return g;
}

/** One row per road: its name in white on the colour of its kind, with a border. */
function paintAtlas(names) {
  const canvas = document.createElement('canvas');
  canvas.width = ROW * 4;
  canvas.height = ROW * names.length;
  const g = canvas.getContext('2d');
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  names.forEach((R, i) => {
    g.fillStyle = R.id === 'highway' ? '#124a9c' : COLOURS[R.kind];
    g.fillRect(0, i * ROW, canvas.width, ROW);
    g.strokeStyle = '#fff';
    g.lineWidth = 3;
    g.strokeRect(4, i * ROW + 4, canvas.width - 8, ROW - 8);
    g.fillStyle = '#fff';
    g.font = '700 31px "Avenir Next Condensed","Arial Narrow",sans-serif';
    g.fillText(R.name, canvas.width / 2, i * ROW + ROW / 2 + 2, canvas.width - 28);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
