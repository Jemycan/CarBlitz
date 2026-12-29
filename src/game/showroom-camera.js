/**
 * The slow walk round the car on the title screen, in the garage and after a race.
 *
 * Before it moves, it works out from which directions the whole car can be seen. It only ever stands
 * in those. When something is about to get in the way it cuts to where the view opens up again on
 * the far side, and carries on from there until it has come back round.
 */
import { byId, vec3 } from '../core/dom.js';
import { clamp } from '../core/math.js';
import { game } from './state.js';
import { terrainHeight } from '../world/heightfield.js';
import { obstaclesAt } from '../world/obstacles.js';

export const SHOWROOM_FOV = 36;

const TURN = 0.1; // radians a second
const STEPS = 90; // directions tested around the car
const STEP = (Math.PI * 2) / STEPS;
const LOOK_AHEAD = 0.14; // radians
const WORTH_CUTTING_TO = 5; // steps; a narrower gap would only mean another cut straight away
const LENS_ROOM = 0.45; // metres kept free around the line of sight
const GRASS = 0.75; // metres the view keeps above the ground, so tall grass never hides the car
const TITLE_HEIGHT = 0.13; // radians above the horizon

/** Tried in turn until enough of the circle is clear: [least height above the horizon, share of the distance]. */
const STANDPOINTS = [
  [0, 1],
  [0.3, 1],
  [0.3, 0.8],
  [0.55, 0.9],
  [0.85, 0.8],
];
const ENOUGH = STEPS * 0.35;

const eye = vec3();
const end = vec3();
const view = { key: '', clear: new Uint8Array(STEPS), height: 0, distance: 0 };
let lastAngle = 0;
let direction = 1;

/**
 * Where to stand so the whole car fits in the part of the screen the menus leave free: how far
 * back, and how far to slide so the car lands in the middle of that part.
 */
function framing(halfLength) {
  const tall = Math.tan((SHOWROOM_FOV * Math.PI) / 360); // half the view's height, one metre away
  const wide = tall * (innerWidth / innerHeight);
  let left = 0;
  let below = 0;
  if (game.mode === 'garage') {
    const panel = byId('gar').getBoundingClientRect();
    if (panel.width < innerWidth * 0.6) left = panel.right / innerWidth;
    else below = clamp(1 - panel.top / innerHeight, 0, 0.7);
  } else if (game.mode === 'title' && innerWidth > 820) left = 0.36;
  const room = Math.min(wide * (1 - left), tall * 2.1 * (1 - below));
  const distance = (halfLength * 1.12) / (room * 0.88) + halfLength * 0.75;
  return { distance, right: left * wide * distance, up: below * tall * distance };
}

/** The camera's place for one direction, `right` metres to the side so the menu does not cover the car. */
function standAt(car, bearing, height, distance, right) {
  const [sin, cos] = [Math.sin(bearing), Math.cos(bearing)];
  const flat = Math.cos(height) * distance;
  eye.set(
    car.x + sin * flat - cos * right,
    car.y + Math.sin(height) * distance + 0.1,
    car.z + cos * flat + sin * right,
  );
  eye.y = Math.max(eye.y, terrainHeight(eye.x, eye.z) + GRASS, 0.4);
  return eye;
}

/** How far an obstacle spreads: leaves reach much further than the trunk a car would hit. */
const spreadOf = (o, car) => {
  const solid = o.r + LENS_ROOM;
  return o.crown && Math.hypot(car.x - o.x, car.z - o.z) > o.crown ? Math.max(solid, o.crown) : solid;
};

/** Does the line from `a` to `b` pass through an obstacle? */
function crosses(o, a, b, car) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const over = t => a.y + (b.y - a.y) * t > o.y + 0.2;
  if (o.t === 0) {
    const t = clamp(((o.x - a.x) * dx + (o.z - a.z) * dz) / (dx * dx + dz * dz));
    return !over(t) && Math.hypot(a.x + dx * t - o.x, a.z + dz * t - o.z) < spreadOf(o, car);
  }
  if (o.t === 1) {
    const [ex, ez] = [o.bx - o.ax, o.bz - o.az];
    const det = dx * ez - dz * ex;
    if (Math.abs(det) < 1e-6) return false;
    const t = ((o.ax - a.x) * ez - (o.az - a.z) * ex) / det;
    const s = ((o.ax - a.x) * dz - (o.az - a.z) * dx) / det;
    const slack = LENS_ROOM / Math.hypot(ex, ez);
    return t >= 0 && t <= 1.08 && s >= -slack && s <= 1 + slack && !over(t);
  }
  // a box: cut the line by its two pairs of sides, in its own axes
  let enter = 0;
  let leave = 1;
  const [px, pz] = [a.x - o.x, a.z - o.z];
  for (const [from, step, half] of [
    [px * o.c - pz * o.s, dx * o.c - dz * o.s, o.a + LENS_ROOM],
    [px * o.s + pz * o.c, dx * o.s + dz * o.c, o.b + LENS_ROOM],
  ]) {
    const inverse = 1 / (step || 1e-6);
    const [one, two] = [(-half - from) * inverse, (half - from) * inverse];
    enter = Math.max(enter, Math.min(one, two));
    leave = Math.min(leave, Math.max(one, two));
  }
  return enter < leave && !over(enter);
}

function lineIsClear(a, b, car) {
  const far = Math.hypot(b.x - a.x, b.z - a.z);
  const hops = Math.ceil(far / 3);
  for (let i = 0; i <= hops; i++) {
    const t = i / hops;
    const [x, z] = [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t];
    const above = Math.min(far * t * 0.1 - 0.1, GRASS); // the car itself flattens the grass around it
    if (terrainHeight(x, z) + above > a.y + (b.y - a.y) * t) return false;
    for (const o of obstaclesAt(x, z) || []) if (!o.dead && crosses(o, a, b, car)) return false;
  }
  return true;
}

/** Parts of the car that must all be in sight: [share of its half length, share of its half width]. */
const IN_SIGHT = [
  [0, 0],
  [0.9, 0.8],
  [0.9, -0.8],
  [-0.9, 0.8],
  [-0.9, -0.8],
];

function seesCar(car, v, from) {
  for (const [along, across] of IN_SIGHT) {
    end
      .copy(car)
      .addScaledVector(v.fwd, v.c.L * along)
      .addScaledVector(v.left, v.c.hw * across);
    if (!lineIsClear(end, from, car)) return false;
  }
  return true;
}

/** Marks every direction the car can be seen from, standing higher or nearer when hemmed in. */
function survey(car, v, heading, wanted, frame) {
  const key = [car.x, car.z, heading * 20, frame.distance, frame.right, wanted * 40, v.c.L * 9]
    .map(Math.round)
    .join();
  if (key === view.key) return;
  view.key = key;
  let most = -1;
  const clear = new Uint8Array(STEPS);
  for (const [least, share] of STANDPOINTS) {
    const height = Math.max(wanted, least);
    let count = 0;
    for (let i = 0; i < STEPS; i++) {
      const from = standAt(car, heading + i * STEP, height, frame.distance * share, frame.right * share);
      count += clear[i] = seesCar(car, v, from) ? 1 : 0;
    }
    if (count > most) {
      most = count;
      view.clear.set(clear);
      view.height = height;
      view.share = share;
    }
    if (count >= ENOUGH) return;
  }
}

const slot = angle => ((Math.round(angle / STEP) % STEPS) + STEPS) % STEPS;
const isClear = angle => view.clear[slot(angle)] === 1;

/** Next direction, going the way the camera turns, with room to keep turning. */
function nextOpening(from) {
  let fallback = null;
  for (let i = 1; i <= STEPS; i++) {
    const angle = from + direction * i * STEP;
    if (!isClear(angle)) continue;
    fallback ??= angle;
    let run = 1;
    while (run < WORTH_CUTTING_TO && isClear(angle + direction * run * STEP)) run++;
    if (run >= WORTH_CUTTING_TO) return angle;
  }
  return fallback;
}

/** Moves the orbit on and places the camera. Returns true when it cut to another angle. */
export function updateShowroomCamera(car, v, dt) {
  const { orbit, camera } = game;
  const dragged = orbit.t > 0;
  const moved = orbit.a - lastAngle;
  if (dragged && Math.abs(moved) > 1e-4) direction = Math.sign(moved);
  else if (!dragged) direction = 1;

  const heading = Math.atan2(v.fwd.x, v.fwd.z);
  const frame = framing(v.c.L);
  survey(car, v, heading, game.mode === 'garage' ? clamp(orbit.e, 0.06, 0.6) : TITLE_HEIGHT, frame);

  if (!dragged) orbit.a += dt * TURN;
  let cut = false;
  const ahead = dragged ? orbit.a : orbit.a + direction * LOOK_AHEAD;
  if (!isClear(orbit.a) || !isClear(ahead)) {
    const opening = nextOpening(isClear(orbit.a) ? ahead : orbit.a);
    if (opening !== null) {
      cut = Math.abs(opening - orbit.a) > STEP * 1.5;
      orbit.a = opening;
    }
  }
  lastAngle = orbit.a;

  const { share, height } = view;
  const at = standAt(car, heading + orbit.a, height, frame.distance * share, 0);
  camera.position.copy(at);
  game.chasePosition.copy(at);
  game.lookTarget.copy(car);
  game.lookTarget.y += 0.05;
  camera.up.set(0, 1, 0);
  camera.lookAt(game.lookTarget);
  camera.translateX(-frame.right * share);
  camera.translateY(-frame.up * share);
  camera.position.y = Math.max(
    camera.position.y,
    terrainHeight(camera.position.x, camera.position.z) + GRASS,
  );
  return cut;
}
