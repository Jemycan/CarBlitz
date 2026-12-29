/**
 * Racing line: the smoothest path along a road, and how fast a given car can take each part of it.
 */
import { clamp } from '../core/math.js';
import { SURFACE, SURFACE_INFO } from '../world/constants.js';
import { biomeChannel } from '../world/heightfield.js';

export const GRAVITY = 10.4; // matches vehicles/physics.js
const DOWNFORCE = 0.0011;
const FULL_DOWNFORCE = 80; // m/s; the physics adds no more beyond this
/** Acceleration pressing a car onto the road at a given speed, m/s². */
export const pressing = (speed, grip) => GRAVITY + DOWNFORCE * grip * Math.min(speed, FULL_DOWNFORCE) ** 2;

const MARGIN = 1.55; // metres kept between the line and the road edge
const SLIPPERY_MARGIN = 2; // dirt and snow, where cars drift wide
const lines = new Map();

/**
 * Offsets from the centreline (+ = left), chosen to bend as little as possible: out wide before a
 * corner, in at the apex, out wide again. Coarse strides shape whole corners, fine ones polish.
 */
export function racingLine(R) {
  if (lines.has(R)) return lines.get(R);
  const { n, w } = R;
  const offset = new Float32Array(n);
  const grip = gripOf(R);
  const limit = Float32Array.from(grip, g => R.hw - (g < 1 ? SLIPPERY_MARGIN : MARGIN));
  const x = i => R.x[i] + R.tz[i] * offset[i];
  const z = i => R.z[i] - R.tx[i] * offset[i];

  for (const [stride, rounds] of [
    [14, 160],
    [8, 160],
    [4, 160],
    [2, 120],
  ]) {
    for (let round = 0; round < rounds; round++) {
      for (let i = 0; i < n; i++) {
        const a = w(i - 2 * stride);
        const b = w(i - stride);
        const c = w(i + stride);
        const d = w(i + 2 * stride);
        if (!R.closed && (i < 2 * stride || i >= n - 2 * stride)) continue;
        const mx = (4 * (x(b) + x(c)) - x(a) - x(d)) / 6 - R.x[i];
        const mz = (4 * (z(b) + z(c)) - z(a) - z(d)) / 6 - R.z[i];
        const target = mx * R.tz[i] - mz * R.tx[i];
        offset[i] = clamp(offset[i] + (target - offset[i]) * 0.5, -limit[i], limit[i]);
      }
    }
  }
  for (let round = 0; round < 6; round++) {
    for (let i = 0; i < n; i++) offset[i] = (offset[w(i - 1)] + 2 * offset[i] + offset[w(i + 1)]) / 4;
  }

  const curve = curveOf(R, x, z);
  const line = { offset, curve, bend: curve.map(Math.abs), crest: crestOf(R), grip };
  lines.set(R, line);
  return line;
}

/** Signed curvature of the line itself, 1/m. Positive bends to the left. */
function curveOf(R, x, z) {
  const curve = new Float32Array(R.n);
  for (let i = 0; i < R.n; i++) {
    const a = R.w(i - 3);
    const b = R.w(i + 3);
    const ux = x(i) - x(a);
    const uz = z(i) - z(a);
    const vx = x(b) - x(i);
    const vz = z(b) - z(i);
    const lu = Math.hypot(ux, uz);
    const lv = Math.hypot(vx, vz);
    if (lu < 1 || lv < 1) continue;
    curve[i] = -Math.asin(clamp((ux * vz - uz * vx) / lu / lv, -1, 1)) / ((lu + lv) / 2);
  }
  return curve;
}

/** How sharply the road falls away, 1/m. Too fast over these and the car takes off. */
function crestOf(R) {
  const reach = 6;
  const span = (reach * R.step) ** 2;
  return Float32Array.from(R.y, (y, i) =>
    Math.max(0, -(R.y[R.w(i + reach)] + R.y[R.w(i - reach)] - 2 * y) / span),
  );
}

function gripOf(R) {
  return Float32Array.from(R.x, (x, i) => {
    if (R.kind === 'dirt') return SURFACE_INFO[SURFACE.DIRT].mu * 1.14;
    if (biomeChannel(x, R.z[i], 1) > 0.6) return SURFACE_INFO[SURFACE.ICE].mu * 1.14;
    return SURFACE_INFO[SURFACE.ASPHALT].mu * 1.2;
  });
}

/**
 * Fastest sensible speed at every sample for one car, in m/s. Corners are limited by tyre grip
 * plus downforce, and each braking zone is worked backwards from the corner it serves.
 */
export function speedProfile(R, car) {
  const { bend, crest, grip } = racingLine(R);
  const { n, w } = R;
  const speed = new Float32Array(n);
  const capacity = new Float32Array(n);
  const loose = R.kind === 'dirt' ? car.loose || 1 : 1;
  for (let i = 0; i < n; i++) {
    capacity[i] = (grip[i] < 1 ? 0.84 : 0.9) * grip[i] * car.grip * loose;
    const aero = capacity[i] * DOWNFORCE * car.grip;
    const free = bend[i] - aero;
    let corner = free > 1e-5 ? Math.sqrt((capacity[i] * GRAVITY) / free) : car.top;
    if (corner > FULL_DOWNFORCE) {
      const hold = 0.9 * capacity[i] * pressing(FULL_DOWNFORCE, car.grip); // room for error when flat out
      corner = Math.sqrt(hold / Math.max(bend[i], 1e-5));
    }
    const hump = Math.sqrt(GRAVITY / Math.max(crest[i], 1e-5));
    speed[i] = Math.min(car.top, corner, hump);
  }
  for (let pass = 0; pass < (R.closed ? 2 : 1); pass++) {
    for (let i = n - 1; i >= 0; i--) {
      const j = w(i + 1);
      if (j === i) continue;
      const v = speed[j];
      const hold = capacity[j] * pressing(v, car.grip);
      const used = Math.min(0.95, (v * v * bend[j]) / hold);
      const braking = 0.74 * hold * Math.sqrt(1 - used * used) * Math.min(1.12, car.brk || 1);
      speed[i] = Math.min(speed[i], Math.sqrt(v * v + 2 * braking * R.step));
    }
  }
  return speed;
}
