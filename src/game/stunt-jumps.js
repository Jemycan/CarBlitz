/**
 * Notices when the player takes a stunt ramp, measures the flight and pays for a clean landing.
 */
import { REWARDS } from '../config/rewards.js';
import { save, writeSave } from '../core/save.js';
import { game } from './state.js';
import { toast } from '../ui/toast.js';
import { distanceText } from '../ui/units.js';
import { rampAt, ramps, toRamp } from '../world/ramps.js';

const LEAST_SPEED = 8; // metres a second on the ramp
const SETTLE = 0.45; // seconds on the wheels before a landing counts
const LONGEST = 12; // seconds; a car still tumbling by then has not landed

let jump = null; // { ramp, from, flown, spin, flip, landedFor, time }

export const jumpsDone = () => ramps.filter(ramp => save.jumps[ramp.id]).length;

const measure = metres => distanceText(metres, true);

export function cancelJump() {
  jump = null;
}

export function updateStuntJumps(dt) {
  const { v } = game.player;
  if (!jump) {
    const ramp = v.grounded > 0 && v.speed > LEAST_SPEED && rampAt(v.p.x, v.p.z);
    if (ramp && v.v.x * ramp.sx + v.v.z * ramp.sz > LEAST_SPEED) {
      jump = { ramp, from: null, flown: 0, spin: 0, flip: 0, landedFor: 0, time: 0 };
    }
    return;
  }
  const { ramp } = jump;
  jump.time += dt;
  if (!jump.from) {
    // still on the deck, or slipped off the side of it
    const { along, across } = toRamp(ramp, v.p.x, v.p.z);
    if (along > ramp.l / 2 - 1.5) jump.from = v.p.clone();
    else if (Math.abs(across) > ramp.w / 2 + 1.5 || along < -ramp.l / 2 - 2 || v.speed < 4) jump = null;
    return;
  }
  if (jump.time > LONGEST) {
    jump = null;
    return;
  }
  if (v.grounded === 0) {
    jump.landedFor = 0;
    jump.flown = Math.hypot(v.p.x - jump.from.x, v.p.z - jump.from.z);
    jump.spin += v.w.dot(v.up) * dt;
    jump.flip += v.w.dot(v.left) * dt;
    return;
  }
  jump.landedFor += dt;
  if (jump.landedFor > SETTLE) finish(v.up.y > 0.6 && v.grounded > 2);
}

/** What the car did in the air besides fly. */
function trickOf({ spin, flip }) {
  const turns = Math.round(Math.abs(spin) / Math.PI) * 180;
  if (Math.abs(flip) > 4.5) return flip > 0 ? 'Front flip' : 'Backflip';
  return turns >= 180 ? `${turns} spin` : '';
}

function finish(clean) {
  const { ramp, flown } = jump;
  const trick = trickOf(jump);
  jump = null;
  if (flown < 6) return;
  if (!clean) {
    toast(`${ramp.name}: ${measure(flown)}. Land on your wheels to complete it.`, 3);
    return;
  }
  if (flown < ramp.target) {
    toast(`${ramp.name}: ${measure(flown)}. Reach ${measure(ramp.target)} to complete it.`, 3);
    return;
  }
  const best = save.jumps[ramp.id] || 0;
  const { first, again, trickBonus, all } = REWARDS.stuntJump;
  let pay = (best ? again : first) + (trick ? trickBonus : 0);
  save.jumps[ramp.id] = Math.max(best, Math.round(flown));
  const done = jumpsDone();
  if (!best && done === ramps.length) pay += all;
  save.cr += pay;
  game.player.v.nitro = Math.min(1, game.player.v.nitro + 0.35);
  writeSave();
  const extras = [trick, best ? flown > best && 'New best' : `${done} of ${ramps.length} jumps done`];
  toast(
    `${ramp.name}: ${measure(flown)}. ${extras.filter(Boolean).join('. ')}. +${pay.toLocaleString()} CR`,
    4,
  );
  game.sound.chime([784, 988, 1175, 1568]);
}
