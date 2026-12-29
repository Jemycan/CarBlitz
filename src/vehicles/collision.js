/**
 * Bodywork contacts: a car against the scenery, and a car against another car.
 *
 * Against scenery the car is a rounded rectangle: three large discs down the middle and a small one
 * in each corner. Discs roll over the seam between two neighbouring walls, where flat edges would
 * catch. Two cars meet as plain rectangles.
 */
import * as THREE from 'three';
import { clamp } from '../core/math.js';
import { obstaclesAt } from '../world/obstacles.js';
import { rampAt } from '../world/ramps.js';

const CORNER = 0.28; // radius of a car's corners, metres
const BARRIER = 0.12; // half thickness of a guard rail
const PASSES = 4;
const CAR_REACH = 30; // square of the distance beyond which two cars cannot touch

const vec = () => new THREE.Vector3();
const centre = vec();
const normal = vec();
const at = vec();
const arm = vec();
const slip = vec();
const push = vec();
const velocity = vec();

/** Velocity of a point fixed to the car. */
const pointVelocity = (v, point, out) => out.copy(v.w).cross(arm.copy(point).sub(v.p)).add(v.v);

/** How much a push along `n` at `point` turns the car as well as moving it. */
const inverseMass = (v, point, n) => {
  const turn = (point.x - v.p.x) * n.z - (point.z - v.p.z) * n.x;
  return 1 / v.m + (turn * turn) / v.I.y;
};

/** The harder the hit, the more metal folds and the less the car springs back. */
const bounciness = speed => clamp(0.2 - speed * 0.009, 0.03, 0.2);

/** Metal slides along a wall in a graze and digs in when it is crushed. */
const scrapeGrip = speed => clamp(0.1 + speed * 0.014, 0.1, 0.36);

// ---- scenery

/** Closest point of an obstacle to (x, z): writes the way out to `normal`, returns the distance. */
function distanceTo(o, x, z) {
  let dx = x - o.x;
  let dz = z - o.z;
  if (o.t === 0) {
    const d = Math.hypot(dx, dz) || 1e-3;
    normal.set(dx / d, 0, dz / d);
    return d - o.r;
  }
  if (o.t === 1) {
    const ex = o.bx - o.ax;
    const ez = o.bz - o.az;
    const t = clamp(((x - o.ax) * ex + (z - o.az) * ez) / (ex * ex + ez * ez));
    dx = x - o.ax - ex * t;
    dz = z - o.az - ez * t;
    const d = Math.hypot(dx, dz) || 1e-3;
    normal.set(dx / d, 0, dz / d);
    return d - BARRIER;
  }
  const lx = dx * o.c - dz * o.s;
  const lz = dx * o.s + dz * o.c;
  let ux = lx - clamp(lx, -o.a, o.a);
  let uz = lz - clamp(lz, -o.b, o.b);
  let d = Math.hypot(ux, uz);
  if (d > 1e-4) {
    ux /= d;
    uz /= d;
  } else {
    // inside the box: leave by the nearest face
    const px = o.a - Math.abs(lx);
    const pz = o.b - Math.abs(lz);
    ux = px < pz ? Math.sign(lx) || 1 : 0;
    uz = px < pz ? 0 : Math.sign(lz) || 1;
    d = -Math.min(px, pz);
  }
  normal.set(ux * o.c + uz * o.s, 0, -ux * o.s + uz * o.c);
  return d;
}

/** Pushes a car out of anything solid it is touching. Again if that pushed it into something else. */
export function collideWithScenery(v) {
  const near = obstaclesAt(v.p.x, v.p.z);
  if (!near) return;
  for (let pass = 0; pass < PASSES; pass++) {
    const { x, z } = v.p;
    touchAll(v, near);
    if (Math.hypot(v.p.x - x, v.p.z - z) < 0.02) return;
  }
}

function touchAll(v, near) {
  const { hw, L, hcg } = v.c;
  const wide = hw * 0.98;
  const deck = rampAt(v.p.x, v.p.z);
  for (const o of near) {
    if (o.dead || v.p.y - hcg > o.y || (deck && o.ramp === deck)) continue;
    if (o.t === 1 && Math.abs(v.p.y - o.y) > 2.6) continue;
    for (const along of [0, L - wide, wide - L]) touch(v, o, along, 0, wide);
    if (o.t === 0 && o.r < 0.3) continue; // too thin to need the corners
    for (const along of [L - CORNER, CORNER - L]) {
      for (const side of [wide - CORNER, CORNER - wide]) touch(v, o, along, side, CORNER);
    }
    if (o.t === 2) touchEdges(v, o, wide);
  }
}

/** One disc of the car's outline against one obstacle. */
function touch(v, o, along, side, radius) {
  if (o.dead) return;
  centre.copy(v.p).addScaledVector(v.fwd, along).addScaledVector(v.left, side);
  const depth = radius - distanceTo(o, centre.x, centre.z);
  if (depth <= 0) return;
  at.copy(centre).addScaledVector(normal, -radius);
  if (o.smash && knockDown(v, o, along)) return;
  settle(v, depth, o.t === 1);
}

/** The corner of a building reaching into the car's flank, between the discs. */
function touchEdges(v, o, wide) {
  for (const i of [-1, 1]) {
    for (const j of [-1, 1]) {
      const x = o.x + i * o.a * o.c + j * o.b * o.s;
      const z = o.z - i * o.a * o.s + j * o.b * o.c;
      const dx = x - v.p.x;
      const dz = z - v.p.z;
      const along = dx * v.fwd.x + dz * v.fwd.z;
      const side = dx * v.left.x + dz * v.left.z;
      if (Math.abs(along) > v.c.L - CORNER || Math.abs(side) >= wide) continue;
      normal.copy(v.left).multiplyScalar(-Math.sign(side) || 1);
      normal.y = 0;
      normal.normalize();
      at.set(x, v.p.y, z);
      settle(v, wide - Math.abs(side), false);
    }
  }
}

/** Breakable things give way if hit fast enough. Returns true when there is nothing left to hit. */
function knockDown(v, o, along) {
  if (v.speed <= (o.need || 3)) return !o.need;
  o.dead = 1;
  if (!o.kg) {
    v.v.multiplyScalar(0.985);
  } else {
    const sideways = normal.dot(v.left);
    const share = Math.min(0.3, (o.kg / v.m) * (1 + 6 / v.speed));
    v.v.multiplyScalar(1 - share);
    v.w.y += (along * sideways > 0 ? 1 : -1) * share * 1.2 * Math.min(1, Math.abs(sideways) + 0.15);
    if (o.kg > 60) v.onHit?.(v.speed * 0.32, at.setY(v.p.y), false, normal);
  }
  v.onSmash?.(o);
  return true;
}

/** Moves the car back to the surface and takes out the speed it hit with. */
function settle(v, depth, rail) {
  v.p.addScaledVector(normal, depth);
  at.y = v.p.y;
  pointVelocity(v, at, velocity);
  const closing = -velocity.dot(normal);
  if (closing <= 0) return;
  // a bumper sits below the centre of mass, so a hard stop throws the tail up
  at.y -= clamp(closing * 0.012, 0, 0.2);
  const strength = ((1 + (rail ? 0.08 : bounciness(closing))) * closing) / inverseMass(v, at, normal);
  push.copy(normal).multiplyScalar(strength);
  slip.copy(velocity).addScaledVector(normal, closing).setY(0);
  const sliding = slip.length();
  if (sliding > 0.1) {
    const grip = rail ? 0.16 : scrapeGrip(closing);
    push.addScaledVector(slip, -Math.min(strength * grip, sliding * v.m * 0.3) / sliding);
  }
  v.impulse(push, at);
  v.absorb(closing);
  v.onHit?.(closing, at, false, normal);
}

// ---- car against car

const contact = { force: 0, at: vec(), normal: vec() };
const corner = vec();

/** Depth of overlap of two cars along a horizontal axis. */
function overlapAlong(A, B, x, z) {
  const reach = v =>
    Math.abs(v.fwd.x * x + v.fwd.z * z) * v.c.L * 0.97 +
    Math.abs(v.left.x * x + v.left.z * z) * v.c.hw * 0.97;
  return reach(A) + reach(B) - Math.abs((A.p.x - B.p.x) * x + (A.p.z - B.p.z) * z);
}

/** Adds the corners of A that lie inside B to `sum`, and returns how many there were. */
function cornersInside(A, B, sum) {
  let count = 0;
  for (const i of [-1, 1]) {
    for (const j of [-1, 1]) {
      corner
        .copy(A.p)
        .addScaledVector(A.fwd, i * A.c.L)
        .addScaledVector(A.left, j * A.c.hw);
      const dx = corner.x - B.p.x;
      const dz = corner.z - B.p.z;
      if (Math.abs(dx * B.fwd.x + dz * B.fwd.z) > B.c.L * 1.02) continue;
      if (Math.abs(dx * B.left.x + dz * B.left.z) > B.c.hw * 1.02) continue;
      sum.add(corner);
      count++;
    }
  }
  return count;
}

const speedA = vec();
const speedB = vec();
const away = vec();

/**
 * Separates two cars and shares out their momentum. Returns the contact, or null.
 * The same object is reused, so copy anything you want to keep.
 */
export function collideCars(A, B) {
  const dx = A.p.x - B.p.x;
  const dz = A.p.z - B.p.z;
  if (dx * dx + dz * dz > CAR_REACH || Math.abs(A.p.y - B.p.y) > 1.6) return null;
  let depth = Infinity;
  for (const axis of [A.fwd, A.left, B.fwd, B.left]) {
    const l = Math.hypot(axis.x, axis.z);
    if (l < 0.3) continue; // standing on its nose or lying on its side
    const overlap = overlapAlong(A, B, axis.x / l, axis.z / l);
    if (overlap <= 0) return null;
    if (overlap < depth) {
      depth = overlap;
      contact.normal.set(axis.x / l, 0, axis.z / l);
    }
  }
  if (depth === Infinity) return null;
  const n = contact.normal;
  if (n.x * dx + n.z * dz < 0) n.negate();

  const total = A.m + B.m;
  A.p.addScaledVector(n, ((depth * B.m) / total) * 0.6);
  B.p.addScaledVector(n, ((-depth * A.m) / total) * 0.6);

  const point = contact.at.set(0, 0, 0);
  const count = cornersInside(A, B, point) + cornersInside(B, A, point);
  if (count) point.multiplyScalar(1 / count);
  else point.copy(A.p).add(B.p).multiplyScalar(0.5);
  point.y = (A.p.y + B.p.y) / 2;

  pointVelocity(A, point, speedA).sub(pointVelocity(B, point, speedB));
  const closing = -speedA.dot(n);
  contact.force = Math.max(0, closing);
  if (closing <= 0) return contact;

  const strength =
    ((1 + bounciness(closing)) * closing) / (inverseMass(A, point, n) + inverseMass(B, point, n));
  push.copy(n).multiplyScalar(strength);
  slip.copy(speedA).addScaledVector(n, closing).setY(0);
  const sliding = slip.length();
  if (sliding > 0.1) {
    const limit = (sliding * 0.3) / (1 / A.m + 1 / B.m);
    push.addScaledVector(slip, -Math.min(strength * scrapeGrip(closing), limit) / sliding);
  }
  point.y -= clamp((closing - 8) * 0.012, 0, 0.18);
  // a big one unloads both cars' springs
  const lift = clamp((closing - 12) * 0.004, 0, 0.05) * strength;
  A.impulse(away.copy(push).setY(lift), point);
  B.impulse(away.copy(push).negate().setY(lift), point);
  A.absorb(closing);
  B.absorb(closing);
  return contact;
}
