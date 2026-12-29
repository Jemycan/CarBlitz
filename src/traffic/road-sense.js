/**
 * What drivers work out about the road ahead: bends, vehicles cutting across, people stepping out,
 * and whether there is room to pass something slow or stopped.
 *
 * Positions across the road are metres right of the centre line, as the driver sees it.
 */
const BEND_GRIP = 3; // m/s2 of cornering that still feels comfortable
const EASY_BRAKING = 2;
const LOOK_AT_BENDS = [0, 8, 18, 32, 50]; // metres ahead

/** Fastest comfortable speed for the bends coming up. */
export function bendSpeed(R, s, dir) {
  let slowest = Infinity;
  for (const ahead of LOOK_AT_BENDS) {
    const bend = Math.abs(R.k[R.w(Math.floor((s + dir * ahead) / R.step))]);
    if (bend > 1e-3) slowest = Math.min(slowest, Math.sqrt(BEND_GRIP / bend + 2 * EASY_BRAKING * ahead));
  }
  return slowest;
}

/** Metres to where vehicle `v` will cut across car `c`, or Infinity if they will miss each other. */
export function cutsAcross(c, v, fx, fz) {
  if (v.speed < 4) return Infinity;
  const [ux, uz] = [v.v.x / v.speed, v.v.z / v.speed];
  const square = fx * uz - fz * ux;
  if (Math.abs(square) < 0.45) return Infinity;
  const [dx, dz] = [v.p.x - c.p.x, v.p.z - c.p.z];
  const ahead = (dx * uz - dz * ux) / square;
  if (ahead < c.L + 1 || ahead > 40) return Infinity; // already in its way, or far off
  const seconds = ((c.p.x + fx * ahead - v.p.x) * ux + (c.p.z + fz * ahead - v.p.z) * uz) / v.speed;
  if (seconds < -(v.c.L + 1) / v.speed || seconds > 2.4) return Infinity;
  if ((ahead + c.L + 2) / Math.max(c.sp, 2) < seconds - 0.7) return Infinity; // gone before it arrives
  return ahead - v.c.hw - 1;
}

/** Metres along a car's turn to the first person standing on it or about to, or Infinity. */
export function personOnTurn(c, people, pointOnTurn) {
  const { length, progress } = c.turn;
  for (let ahead = 2; ahead <= 9; ahead += 1.75) {
    const at = pointOnTurn(c.turn, Math.min(1, progress + (c.L + ahead) / length));
    const seconds = Math.min(1.6, ahead / Math.max(c.sp, 2.5));
    for (const p of people) {
      const now = Math.hypot(p.x - at.x, p.z - at.z);
      const soon = Math.hypot(p.x + p.vx * seconds - at.x, p.z + p.vz * seconds - at.z);
      if (Math.min(now, soon) < c.spec.hw + 0.7) return ahead - 1;
    }
  }
  return Infinity;
}

const place = {};

/** Where something is as car `c` sees it: metres ahead, and metres right of the centre line. */
export function placeOf(c, q, fx, fz) {
  const mine = c.offset + c.dodge;
  if (q.st === 'lane' && !q.turn && q.R === c.R) {
    let ahead = (q.s - c.s) * c.dir;
    if (c.R.closed) ahead -= Math.round(ahead / c.R.len) * c.R.len;
    place.ahead = ahead;
    place.right = (q.dir === c.dir ? 1 : -1) * (q.offset + q.dodge);
    return place;
  }
  const { x, z } = q.p || q;
  place.ahead = (x - c.p.x) * fx + (z - c.p.z) * fz;
  place.right = mine - ((x - c.p.x) * fz - (z - c.p.z) * fx);
  return place;
}

const lengthOf = q => q.L ?? q.c?.L ?? 0.3;
const widthOf = q => q.spec?.hw ?? q.c?.hw ?? 0.3;
const forwardSpeed = (q, fx, fz) => {
  if (q.st === 'lane') return (Math.sin(q.yaw) * fx + Math.cos(q.yaw) * fz) * q.sp;
  return q.v ? q.v.x * fx + q.v.z * fz : 0;
};

/**
 * Where to drive to get past `q`, in metres right of the centre line, or null while there is no
 * safe way. `others` is everything else on the road, `room` the distance to the next junction.
 */
export function wayPast(c, q, others, room) {
  const [fx, fz] = [Math.sin(c.yaw), Math.cos(c.yaw)];
  const { ahead, right } = placeOf(c, q, fx, fz);
  const [qx, qz] = q.fwd ? [q.fwd.x, q.fwd.z] : [Math.sin(q.yaw), Math.cos(q.yaw)];
  const aligned = Math.abs(qx * fx + qz * fz);
  const halfWidth = widthOf(q) * aligned + lengthOf(q) * Math.sqrt(Math.max(0, 1 - aligned * aligned));
  const apart = halfWidth + c.spec.hw + 0.6;
  const edge = c.R.hw - c.spec.hw - 0.15;
  const speed = Math.max(forwardSpeed(q, fx, fz), 0);
  const pace = speed > 2 ? c.cruise - speed : 4; // how much faster it goes by
  const distance = (ahead + lengthOf(q) + c.L + 8) * (1 + speed / pace);
  if (distance > room) return null;

  const isFree = lane =>
    others.every(o => {
      if (o === c || o === q || o.on === false || o.on === 0) return true;
      const at = placeOf(c, o, fx, fz);
      if (Math.abs(at.right - lane) > widthOf(o) + c.spec.hw + 0.35) return true;
      const along = forwardSpeed(o, fx, fz);
      const seconds = distance / Math.max(c.sp, 4);
      const nearest = at.ahead + Math.min(0, along) * seconds - lengthOf(o);
      const behind = at.ahead < 0 && along > c.sp + 1 ? 30 : 0; // about to come past itself
      return at.ahead < -(c.L + lengthOf(o) + 2 + behind) || nearest > distance;
    });
  return (
    [right - apart, right + apart]
      .filter(lane => Math.abs(lane) <= edge)
      .sort((a, b) => Math.abs(a - c.offset) - Math.abs(b - c.offset))
      .find(isFree) ?? null
  );
}

/** Has car `c` left `q` behind? */
export function isPast(c, q) {
  const at = placeOf(c, q, Math.sin(c.yaw), Math.cos(c.yaw));
  return at.ahead < -(c.L + lengthOf(q) + 1.5) || at.ahead > 60;
}
