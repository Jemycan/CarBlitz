/**
 * How much the world streaks past. Only speed straight ahead does it: the picture stays sharp while
 * the view turns, while the player looks around, and in a slide.
 */
import { vec3 } from '../core/dom.js';
import { clamp, damp, smoothstep } from '../core/math.js';
import { BLUR_DEFAULT, save } from '../core/save.js';
import { game } from './state.js';

const SHUTTER = 0.6 / 60; // seconds of movement in one picture, with the slider at its default
const TURNING = [0.1, 0.4]; // radians a second: full streaks below, none above
const AHEAD = [0.93, 0.99]; // how squarely the view faces the way the car goes
const SLOW = [12, 30]; // metres a second

const look = vec3();
const lastLook = vec3();
const streak = vec3();
let steady = 0;

/** Returns the streaks' strength, 0..1, and how far the car travels while the shutter is open. */
export function speedBlur(dt) {
  const { v } = game.player;
  game.camera.getWorldDirection(look);
  const turning = look.angleTo(lastLook) / dt;
  lastLook.copy(look);
  const ahead = v.speed > 1 ? look.dot(v.v) / v.speed : 0;
  const target =
    (1 - smoothstep(...TURNING, turning)) * smoothstep(...AHEAD, ahead) * smoothstep(...SLOW, v.speed);
  steady = target < steady ? damp(steady, target, 25, dt) : damp(steady, target, 3, dt); // sharp at once, soft slowly
  const strength = steady * (save.blur / BLUR_DEFAULT);
  return { strength: clamp(strength), streak: streak.copy(v.v).multiplyScalar(SHUTTER * strength) };
}
