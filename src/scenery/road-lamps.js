/**
 * Lamps along every road outside the city, which has its own. Tall steel ones on tarmac, short
 * wooden ones on dirt trails. A car that hits one hard enough knocks it down and it goes dark.
 */
import * as THREE from 'three';
import { boxPart, cylinderPart, mergeParts, vertexColorMaterial } from '../render/geometry.js';
import { addLight, lampNear, setLightOn } from '../render/lights.js';
import { uniforms } from '../render/uniforms.js';
import { limitDistance } from '../render/visibility.js';
import { forecourtHeight } from '../world/fuel-stations.js';
import { terrainHeight } from '../world/heightfield.js';
import { addObstacle } from '../world/obstacles.js';
import { inJumpLane } from '../world/ramps.js';
import { distanceToOtherRoads, roads } from '../world/road-network.js';

const STEEL = '#55595c';
const WOOD = '#6b4a2e';

/**
 *   every  metres between lamps, which take turns on either side of the road
 *   aside  metres from the edge of the road, behind any guard rail
 *   arm    how far the lamp reaches out over the road
 *   kg     weight, and `need` the speed in m/s it takes to knock it down
 */
const KINDS = {
  steel: {
    every: 44,
    aside: 2.9,
    arm: 3.6,
    height: 8,
    reach: 30,
    light: [118, 88, 56],
    kg: 150,
    need: 5,
    shape: [
      cylinderPart(0.06, 0.11, 8, 8, 0, 4, 0, STEEL),
      boxPart(3.7, 0.08, 0.1, 1.8, 8, 0, STEEL),
      boxPart(0.8, 0.1, 0.28, 3.6, 7.95, 0, '#777'),
    ],
    glow: [0.7, 0.04, 0.22],
  },
  wood: {
    every: 62,
    aside: 2.4,
    arm: 1.1,
    height: 5,
    reach: 21,
    light: [44, 30, 16],
    kg: 60,
    need: 4,
    shape: [
      cylinderPart(0.08, 0.11, 5.2, 6, 0, 2.6, 0, WOOD),
      boxPart(1.3, 0.09, 0.09, 0.6, 5, 0, WOOD),
      boxPart(0.3, 0.08, 0.3, 1.1, 4.92, 0, '#2c2c2c'),
    ],
    glow: [0.2, 0.18, 0.2],
  },
};

const CLUSTER = 260; // metres of island drawn, or skipped, as one
const SEEN_FROM = 900;
const UNEVEN = 2.6; // metres the ground beside the road may be above or below it
const APART = 24; // least distance to a lamp that is already there
const FALL = { angle: 1.52, pull: 5.5, back: 40 }; // radians, 1/s2, and seconds until it stands again

/** Where a lamp beside sample `i` would stand, or null if there is no room for one. */
function findSpot(R, i, side, kind) {
  const offset = side * (R.hw + kind.aside);
  const x = R.x[i] + R.tz[i] * offset;
  const z = R.z[i] - R.tx[i] * offset;
  const y = terrainHeight(x, z);
  if (y < 0.3 || Math.abs(y - R.y[i]) > UNEVEN) return null;
  if (distanceToOtherRoads(R, x, z) < 1.2 || inJumpLane(x, z)) return null;
  if (forecourtHeight(x, z, 2) !== null) return null;
  const [inX, inZ] = [-R.tz[i] * side, R.tx[i] * side]; // toward the road
  const over = { x: x + inX * kind.arm, z: z + inZ * kind.arm };
  if (lampNear(over.x, over.z, APART)) return null;
  return { x, y, z, over, yaw: Math.atan2(-inZ, inX) };
}

function findSpots(kind, wanted) {
  const spots = [];
  for (const R of roads.filter(wanted)) {
    const stride = Math.max(1, Math.round(kind.every / R.step));
    let side = 1;
    for (let i = Math.floor(stride / 2); i < R.n; i += stride) {
      const spot = findSpot(R, i, side, kind) || findSpot(R, i, -side, kind);
      side = -side;
      if (!spot) continue;
      spot.lightId = addLight(
        spot.over.x,
        spot.y + kind.height - 0.3,
        spot.over.z,
        kind.reach,
        kind.light,
        1,
      );
      spots.push(spot);
    }
  }
  return spots;
}

const glowMaterial = () =>
  new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      attribute float lit;
      varying float vLit;
      void main(){
        vLit=lit;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }
    `,
    fragmentShader: `
      uniform float uLamp;
      varying float vLit;
      void main(){
        gl_FragColor=vec4(mix(vec3(.4),vec3(26.,19.,11.),uLamp*vLit),1.);
      }
    `,
  });

export function makeRoadLamps(scene) {
  const falling = [];
  const post = vertexColorMaterial({ metalness: 0.3, roughness: 0.6 });
  const glow = glowMaterial();
  const up = new THREE.Vector3(0, 1, 0);
  const [turn, lean, axis] = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Vector3()];
  const [matrix, place, one] = [new THREE.Matrix4(), new THREE.Vector3(), new THREE.Vector3(1, 1, 1)];

  /** Draws lamp `spot` leaning `angle` radians toward (dx, dz). */
  const pose = (spot, angle = 0, dx = 0, dz = 1) => {
    turn.setFromAxisAngle(up, spot.yaw);
    if (angle) turn.premultiply(lean.setFromAxisAngle(axis.set(dz, 0, -dx), angle));
    matrix.compose(place.set(spot.x, spot.y - 0.1, spot.z), turn, one);
    for (const mesh of spot.meshes) {
      mesh.setMatrixAt(spot.index, matrix);
      mesh.instanceMatrix.needsUpdate = true;
    }
  };

  const setLit = (spot, on) => {
    const { lit } = spot.meshes[1].geometry.attributes;
    lit.setX(spot.index, on);
    lit.needsUpdate = true;
    setLightOn(spot.lightId, on);
  };

  const build = (kind, spots) => {
    const shape = mergeParts(kind.shape);
    const bulb = new THREE.BoxGeometry(...kind.glow).translate(kind.arm, kind.height - 0.13, 0);
    const clusters = new Map();
    for (const spot of spots) {
      const key = `${Math.floor(spot.x / CLUSTER)},${Math.floor(spot.z / CLUSTER)}`;
      if (!clusters.has(key)) clusters.set(key, []);
      clusters.get(key).push(spot);
    }
    for (const group of clusters.values()) {
      const bulbs = bulb.clone();
      bulbs.setAttribute(
        'lit',
        new THREE.InstancedBufferAttribute(new Float32Array(group.length).fill(1), 1),
      );
      const meshes = [
        new THREE.InstancedMesh(shape, post, group.length),
        new THREE.InstancedMesh(bulbs, glow, group.length),
      ];
      group.forEach((spot, index) => {
        Object.assign(spot, { meshes, index });
        pose(spot);
        const { x, y, z } = spot;
        const { kg, need } = kind;
        const obstacle = { t: 0, x, z, r: 0.16, y: y + 3, smash: 'lamp', kg, need };
        obstacle.knock = velocity => {
          const speed = Math.hypot(velocity.x, velocity.z) || 1;
          falling.push({
            spot,
            obstacle,
            dx: velocity.x / speed,
            dz: velocity.z / speed,
            angle: 0,
            spin: 0.5 + speed * 0.06,
            age: 0,
          });
          setLit(spot, 0);
        };
        addObstacle(obstacle);
      });
      meshes[0].castShadow = meshes[0].receiveShadow = true;
      for (const mesh of meshes) {
        mesh.computeBoundingSphere();
        scene.add(mesh);
        limitDistance(mesh, mesh.boundingSphere, SEEN_FROM);
      }
    }
  };

  build(
    KINDS.steel,
    findSpots(KINDS.steel, R => R.kind !== 'dirt'),
  );
  build(
    KINDS.wood,
    findSpots(KINDS.wood, R => R.kind === 'dirt'),
  );

  return {
    update(dt, player) {
      for (let i = falling.length - 1; i >= 0; i--) {
        const f = falling[i];
        f.age += dt;
        if (f.angle < FALL.angle) {
          f.spin += Math.sin(f.angle + 0.1) * FALL.pull * dt;
          f.angle = Math.min(FALL.angle, f.angle + f.spin * dt);
          pose(f.spot, f.angle, f.dx, f.dz);
        } else if (f.age > FALL.back && Math.hypot(f.spot.x - player.x, f.spot.z - player.z) > 200) {
          f.obstacle.dead = 0;
          pose(f.spot);
          setLit(f.spot, 1);
          falling.splice(i, 1);
        }
      }
    },
  };
}
