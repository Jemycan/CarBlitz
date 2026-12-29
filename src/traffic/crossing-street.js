/**
 * How people on foot judge moving cars: whether it is safe to step off the kerb, and how to get
 * round cars standing in the way.
 */

const TOO_SOON = 2.8; // seconds: nobody steps out if a car will be there before this
const PASSED = -0.4; // seconds: a car this far past the line no longer matters

/**
 * The first moving thing that would reach somebody's path too soon, or null.
 * The path runs from (x, z) for `reach` metres along (dirX, dirZ).
 * `movers` are { x, z, vx, vz } from trafficNear.
 */
export function carComing(movers, x, z, dirX, dirZ, reach, soon = TOO_SOON) {
  for (const m of movers) {
    const speed = Math.hypot(m.vx, m.vz);
    if (speed < 1.5) continue;
    const ux = m.vx / speed;
    const uz = m.vz / speed;
    const square = dirX * uz - dirZ * ux; // how squarely the car crosses the path
    if (Math.abs(square) < 0.3) continue;
    const dx = m.x - x;
    const dz = m.z - z;
    const along = (dx * uz - dz * ux) / square;
    if (along < -1 || along > reach + 1) continue;
    const seconds = ((x + dirX * along - m.x) * ux + (z + dirZ * along - m.z) * uz) / speed;
    if (seconds > PASSED && seconds < soon) return m;
  }
  return null;
}

/** Everything on wheels, as plain positions and velocities, reusing the objects in `out`. */
export function listMovers(cars, vehicles, out) {
  let n = 0;
  const add = (x, z, vx, vz) => {
    const m = (out[n++] ||= {});
    m.x = x;
    m.z = z;
    m.vx = vx;
    m.vz = vz;
  };
  for (const c of cars) {
    if (!c.on || c.st === 'park') continue;
    if (c.st === 'loose') add(c.p.x, c.p.z, c.vx, c.vz);
    else add(c.p.x, c.p.z, Math.sin(c.yaw) * c.sp, Math.cos(c.yaw) * c.sp);
  }
  for (const v of vehicles) add(v.p.x, v.p.z, v.v.x, v.v.z);
  out.length = n;
  return out;
}

const CLEARANCE = 0.4;

/** Moves `p` out of any traffic car it has walked into, by the shortest way. */
export function stepRoundCars(p, cars) {
  for (const c of cars) {
    if (!c.on) continue;
    const dx = p.x - c.p.x;
    const dz = p.z - c.p.z;
    if (Math.abs(dx) > 8 || Math.abs(dz) > 8) continue;
    const fx = Math.sin(c.yaw);
    const fz = Math.cos(c.yaw);
    const ahead = dx * fx + dz * fz;
    const beside = dx * fz - dz * fx;
    const inEnd = c.L + CLEARANCE - Math.abs(ahead);
    const inSide = c.spec.hw + CLEARANCE - Math.abs(beside);
    if (inEnd <= 0 || inSide <= 0) continue;
    const endways = inEnd < inSide;
    const push = (endways ? inEnd * Math.sign(ahead) : inSide * Math.sign(beside)) * 0.35;
    p.x += endways ? fx * push : fz * push;
    p.z += endways ? fz * push : -fx * push;
  }
}

/** Knocked-about traffic cars, in the shape of a physics vehicle, so that people treat them alike. */
export function looseCars(cars) {
  const found = [];
  for (const c of cars) {
    const speed = Math.hypot(c.vx, c.vz);
    if (!c.on || c.st !== 'loose' || speed < 1.5) continue;
    const [fx, fz] = [Math.sin(c.yaw), Math.cos(c.yaw)];
    found.push({
      p: c.p,
      v: { x: c.vx, z: c.vz, multiplyScalar() {} },
      w: { y: c.w },
      fwd: { x: fx, z: fz },
      left: { x: fz, z: -fx },
      speed,
      m: 1400,
      c: { L: c.L, hw: c.spec.hw },
    });
  }
  return found;
}
