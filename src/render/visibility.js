/**
 * Keeps work off the graphics card for things the camera cannot see.
 *
 *   ViewCone        "is this circle in view, or about to be?"
 *   splitByView     one instanced mesh that draws a short list for the camera and a longer one for shadows
 *   scatterChunks   many copies of one shape, split into cells that are culled on their own
 */
import * as THREE from 'three';

const LOOK_AHEAD = 0.16; // radians outside the picture that still count, so nothing pops in on a turn

const forward = new THREE.Vector3();

export class ViewCone {
  update(camera) {
    camera.getWorldDirection(forward);
    this.x = camera.position.x;
    this.z = camera.position.z;
    this.heading = Math.atan2(forward.x, forward.z);
    const halfHeight = Math.tan((camera.fov * Math.PI) / 360);
    // looking steeply up or down shows more of the horizon's circle
    const steep = Math.abs(forward.y);
    this.half = steep > 0.7 ? Math.PI : Math.atan(halfHeight * camera.aspect) / Math.sqrt(1 - steep * steep);
    this.half += LOOK_AHEAD;
    return this;
  }

  /** True when a circle on the ground is inside the picture. */
  sees(x, z, radius) {
    const dx = x - this.x;
    const dz = z - this.z;
    const distance = Math.hypot(dx, dz);
    if (distance < radius * 1.2) return true;
    let turn = Math.abs(Math.atan2(dx, dz) - this.heading);
    if (turn > Math.PI) turn = 2 * Math.PI - turn;
    return turn < this.half + Math.asin(Math.min(1, radius / distance));
  }
}

let everything = false;

/** While on, meshes split by view draw all they have: for pictures taken in other directions. */
export const drawEverything = on => (everything = on);

/**
 * Fill the mesh with what the camera sees first and what only casts shadows after it, then call
 * the returned function with both counts.
 */
export function splitByView(mesh) {
  let inView = 0;
  let all = 0;
  mesh.onBeforeShadow = () => (mesh.count = all);
  mesh.onBeforeRender = () => (mesh.count = everything ? all : inView);
  return (seen, total) => {
    inView = seen;
    all = total;
    mesh.count = total;
    mesh.visible = total > 0;
  };
}

const limited = [];

/** `matrices` placed as separate instanced meshes per `cell` metres, hidden beyond `far` metres. */
export function scatterChunks(
  scene,
  geometry,
  material,
  matrices,
  { cell = 260, far = 900, castShadow = true } = {},
) {
  const cells = new Map();
  for (const m of matrices) {
    const key = `${Math.floor(m.elements[12] / cell)},${Math.floor(m.elements[14] / cell)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(m);
  }
  for (const group of cells.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, group.length);
    group.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    scene.add(mesh);
    limitDistance(mesh, mesh.boundingSphere, far);
  }
}

/** Hides `object` while the camera is more than `far` metres from its bounding sphere. */
export function limitDistance(object, { center, radius }, far) {
  limited.push({ object, x: center.x, z: center.z, reach: far + radius });
}

let next = 0;

/** Checks a slice of the distance-limited objects each frame. */
export function updateVisibility(camera, all = false) {
  const count = all ? limited.length : Math.ceil(limited.length / 8);
  for (let i = 0; i < count; i++) {
    const q = limited[next++ % limited.length];
    q.object.visible = Math.hypot(q.x - camera.position.x, q.z - camera.position.z) < q.reach;
  }
  next %= limited.length || 1;
}
