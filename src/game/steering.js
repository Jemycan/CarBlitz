/**
 * Turns a key, which is either down or up, into the smooth turn of a steering wheel.
 */
import { damp, lerp, smoothstep } from '../core/math.js';

/** How quickly the wheel follows the keys, per second: when parking, and flat out. */
const TURN_IN = [11, 5.5];
const LET_GO = [14, 8];
const FAST = [12, 55]; // m/s between which it calms down

/** The next wheel position, -1..1, on its way from `now` to `wanted`. */
export function easeSteering(now, wanted, car, dt) {
  const calm = smoothstep(FAST[0], FAST[1], car.speed);
  const letGo = !wanted || now * wanted < 0; // crossing over starts with letting go
  return damp(now, wanted, lerp(...(letGo ? LET_GO : TURN_IN), calm), dt);
}
