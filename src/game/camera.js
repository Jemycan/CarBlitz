/**
 * Places the camera: the views in config/cameras.js, and hands over to showroom-camera.js in the menus.
 */
import { cameraOf } from '../config/cameras.js';
import { vec3 } from '../core/dom.js';
import { clamp, damp, lerp, smoothstep } from '../core/math.js';
import { save } from '../core/save.js';
import { SHOWROOM_FOV, updateShowroomCamera } from './showroom-camera.js';
import { game } from './state.js';
import { SURFACE_INFO } from '../world/constants.js';
import { terrainHeight } from '../world/heightfield.js';
import { obstaclesAt } from '../world/obstacles.js';

const WALL_GAP = 0.4; // metres the camera keeps from a building

/** Share of the way from `a` to `b` that is clear of buildings, 0..1. */
function clearShare(a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  let clear = 1;
  for (const t of [0, 0.5, 1]) {
    for (const o of obstaclesAt(a.x + dx * t, a.z + dz * t) || []) {
      if (o.t !== 2 || o.dead || o.y < b.y) continue;
      const px = a.x - o.x;
      const pz = a.z - o.z;
      const ax = px * o.c - pz * o.s;
      const az = px * o.s + pz * o.c;
      // scraping along a wall puts the car itself inside the gap; that says nothing about the view behind it
      if (Math.abs(ax) < o.a + WALL_GAP && Math.abs(az) < o.b + WALL_GAP) continue;
      // the line in the building's own axes, cut by two pairs of walls
      let enter = 0;
      let leave = 1;
      for (const [from, step, half] of [
        [ax, dx * o.c - dz * o.s, o.a + WALL_GAP],
        [az, dx * o.s + dz * o.c, o.b + WALL_GAP],
      ]) {
        const inverse = 1 / (step || 1e-6);
        const one = (-half - from) * inverse;
        const two = (half - from) * inverse;
        enter = Math.max(enter, Math.min(one, two));
        leave = Math.min(leave, Math.max(one, two));
      }
      if (enter < leave) clear = Math.min(clear, enter);
    }
  }
  return clear;
}

export const scratchA = vec3();

export const scratchB = vec3();

/** Forgets the last picture, so nothing smears across a change of view. */
function forgetLastFrame() {
  game.post.has = 0;
  game.post.kept = 0;
}

/** Starts the next picture from scratch, so nothing smears or zooms across a change of view. */
export function cutCamera() {
  forgetLastFrame();
  updateCamera(0.016, true);
}

const SPOT = { ahead: 34, aside: 7.5, up: [0.9, 3.4], leaveAt: 48, longest: 9 };
const spot = { at: vec3(), age: 1e9, side: 1 };

/** Stands beside the road ahead, swings with the car as it passes, then moves on. Returns the zoom. */
function roadsideView(car, v, dt, snap) {
  spot.age += dt;
  const passed = spot.at.distanceTo(car) > SPOT.leaveAt;
  const hidden = spot.age > 1.5 && clearShare(car, spot.at) < 0.98;
  if (snap || passed || hidden || spot.age > SPOT.longest) {
    const heading = v.speed > 3 ? scratchB.copy(v.v).normalize() : scratchB.copy(v.fwd);
    const ahead = clamp(v.speed * 1.5, 9, SPOT.ahead);
    for (let attempt = 0; attempt < 6; attempt++) {
      spot.side = -spot.side;
      const reach = ahead * (1 - attempt * 0.12);
      const aside = SPOT.aside * spot.side * (1 - attempt * 0.1);
      spot.at.set(
        car.x + heading.x * reach + heading.z * aside,
        0,
        car.z + heading.z * reach - heading.x * aside,
      );
      spot.at.y = Math.max(terrainHeight(spot.at.x, spot.at.z), 0) + lerp(...SPOT.up, Math.random());
      spot.at.y = Math.max(spot.at.y, car.y - 1);
      if (clearShare(car, spot.at) >= 0.98) break;
    }
    if (!snap) forgetLastFrame();
    spot.age = 0;
  }
  game.camera.position.copy(spot.at);
  game.lookTarget.copy(car);
  game.lookTarget.y += 0.3;
  game.camera.up.set(0, 1, 0);
  game.camera.lookAt(game.lookTarget);
  game.chasePosition.copy(car).addScaledVector(v.fwd, -7);
  return clamp((Math.atan(4.2 / spot.at.distanceTo(car)) * 360) / Math.PI, 16, 58);
}

export function updateCamera(dt, snap) {
  if (game.fixedCamera) {
    game.camera.up.set(0, 1, 0);
    game.camera.position.set(...game.fixedCamera.p);
    game.camera.lookAt(...game.fixedCamera.t);
    game.camera.fov = game.fixedCamera.f || 45;
    game.camera.updateProjectionMatrix();
    game.camera.updateMatrixWorld();
    return;
  }

  const v = game.player.v;
  const c = v.c;
  const view = cameraOf(save.camera);
  const base = scratchA.copy(v.p).addScaledVector(v.v, game.stepRemainder);

  base.y += 0.1;
  game.orbit.t = Math.max(0, game.orbit.t - dt);
  const sp = v.speed;
  let tf = 58 + smoothstep(10, 85, sp) * 17 + v.nosGlow * 10;
  if (
    game.mode === 'title' ||
    game.mode === 'garage' ||
    game.mode === 'results' ||
    (['settings', 'controls'].includes(game.mode) && game.previousMode === 'title')
  ) {
    if (updateShowroomCamera(base, v, dt)) forgetLastFrame();
    tf = SHOWROOM_FOV;
  } else if (view.roadside) {
    tf = roadsideView(base, v, dt, snap);
    snap = true; // cuts and zooms are already smooth
  } else if (view.mounted) {
    game.camera.position
      .copy(base)
      .addScaledVector(v.up, c.gh.roof.reduce((m, q) => Math.max(m, q[1]), 0) - c.hcg + 0.02)
      .addScaledVector(v.fwd, c.gh.ws + 0.35);
    game.camera.up.copy(v.up);
    game.lookTarget.copy(game.camera.position).addScaledVector(v.fwd, 10).addScaledVector(v.up, -0.35);
    game.camera.lookAt(game.lookTarget);
    tf += 6;
    game.chasePosition.copy(base).addScaledVector(v.fwd, -7);
  } else {
    const D = view.follow.back + (c.truck ? 1 : 0) + smoothstep(0, 80, sp) * 0.7 + v.nosGlow * 0.7;
    const Hh = view.follow.up + (c.truck ? 0.5 : 0);

    scratchB.copy(v.fwd);
    if (sp > 5 && v.vl > 0) {
      scratchB.lerp(scratchB.copy(v.v).normalize().multiplyScalar(0.45).addScaledVector(v.fwd, 0.55), 1);
    }

    scratchB.y *= 0.55;
    scratchB.normalize();
    if (game.keys.KeyB) scratchB.multiplyScalar(-1);
    const y0 = Math.atan2(scratchB.x, scratchB.z);
    game.player.cy =
      snap ||
      game.player.cy === undefined ||
      Math.abs(Math.atan2(Math.sin(y0 - game.player.cy), Math.cos(y0 - game.player.cy))) > 2
        ? y0
        : game.player.cy +
          Math.atan2(Math.sin(y0 - game.player.cy), Math.cos(y0 - game.player.cy)) * (1 - Math.exp(-7 * dt));
    game.player.cp = snap ? scratchB.y : damp(game.player.cp || 0, scratchB.y, 4, dt);
    const yaw = game.player.cy + (game.orbit.t > 0 ? game.orbit.a - Math.PI : 0);
    if (game.orbit.t <= 0) game.orbit.a = Math.PI;
    game.player.chy =
      snap || Math.abs((game.player.chy || 0) - base.y) > 6 ? base.y : damp(game.player.chy, base.y, 16, dt);
    game.camera.position.set(
      base.x - Math.sin(yaw) * D,
      game.player.chy + Hh - game.player.cp * D * 0.8 + (game.orbit.t > 0 ? game.orbit.e * 3 : 0),
      base.z - Math.cos(yaw) * D,
    );
    // in front of a wall: pull in quickly, ease back out. Never closer than the car's own tail
    const clear = clearShare(base, game.camera.position);
    const room0 = Math.max(clear, Math.min(1, (c.L + 0.9) / D));
    game.cameraRoom = snap ? room0 : damp(game.cameraRoom, room0, room0 < game.cameraRoom ? 14 : 3, dt);
    if (game.cameraRoom < 0.999) {
      const room = game.cameraRoom;
      game.camera.position.x = lerp(base.x, game.camera.position.x, room);
      game.camera.position.z = lerp(base.z, game.camera.position.z, room);
      game.camera.position.y += (1 - room) * 1.5;
    }
    const gh = Math.max(terrainHeight(game.camera.position.x, game.camera.position.z), 0) + 0.7;
    if (game.camera.position.y < gh) game.camera.position.y = gh;
    game.lookTarget.copy(base);
    game.lookTarget.y = game.player.chy + view.follow.look;
    game.lookTarget.addScaledVector(scratchB, 2.5);
    game.camera.up.set(0, 1, 0);
    game.camera.lookAt(game.lookTarget);
  }

  const rough = v.grounded ? v.W.reduce((m, w) => Math.max(m, SURFACE_INFO[w.s].bump), 0) * sp * 0.012 : 0;

  game.shake = damp(game.shake, 0, 6, dt);
  const k =
    game.mode === 'title' || game.mode === 'garage' || view.roadside
      ? 0
      : game.shake * 0.22 + rough * 0.25 + smoothstep(55, 110, sp) * 0.012;

  const t = performance.now() * 0.001;

  if (k > 0) {
    game.camera.position.x += Math.sin(t * 47) * k;
    game.camera.position.y += Math.sin(t * 59 + 2) * k;
    game.camera.rotateZ(Math.sin(t * 38) * k * 0.1);
  }

  game.jolt.multiplyScalar(snap ? 0 : Math.exp(-7 * dt));
  if (game.mode === 'free' || game.mode === 'race') {
    const loose = view.mounted ? 0.25 : view.roadside ? 0 : 1; // the driver's own view is strapped in
    game.camera.position.addScaledVector(game.jolt, loose);
  }

  game.fieldOfView = snap ? tf : damp(game.fieldOfView, tf, 4, dt);
  game.camera.fov = game.fieldOfView;
  game.camera.updateProjectionMatrix();
  game.camera.updateMatrixWorld();
}
