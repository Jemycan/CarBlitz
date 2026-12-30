/**
 * Holds 60 frames a second by drawing fewer pixels for the upscaler to rebuild, which is hard to
 * notice. Shadows, grass and contact shading never switch off while driving, because that is not. On
 * machines that still cannot keep up, two effects of the air go, then a slice of the output size.
 * Judged on typical frames, so one hitch never costs quality.
 */
import { QUALITY } from '../config/quality.js';
import { lerp } from '../core/math.js';
import { save } from '../core/save.js';
import { resize } from './settings.js';
import { game } from './state.js';

const JUDGE_EVERY = 1000; // milliseconds
const SETTLE = 2500; // after a screen change, a pause or a jump across the island, while things load
const STRIKES = 2; // slow judgements in a row before anything is given up, so a stutter costs nothing
const RECOVER_AFTER = 4000; // steady time before asking for more
const FORGIVE_AFTER = 45000; // how long a size that proved too much is left alone, doubled each time it does so again
const FORGIVE_AT_MOST = 600000;
const LATE = 19; // milliseconds; a frame this long missed its place in 60 a second
const SMALLER_OUTPUT = 0.85; // the last resort, because it softens everything
const SCALE = { soft: 0.55, spare: 0.1, step: 0.05 };
/** The share of the picture drawn that extras are given up for, and the least that is ever drawn. */
const softLimit = () => Math.min(SCALE.soft, QUALITY[save.q].scale);
const floor = () => softLimit() - SCALE.spare;

/** Given up in this order, and returned in reverse. */
const EXTRAS = [
  () => QUALITY[save.q].vol && { off: () => (game.post.vol = false), on: () => (game.post.vol = true) },
  () => QUALITY[save.q].god && { off: () => (game.post.god = false), on: () => (game.post.god = true) },
];

const frameTimes = [];
let judgedAt = 0;
let steadySince = 0;
let settleUntil = 0;
let strikes = 0;
let lastMode = '';
const tooMuch = { scale: 9, at: 0, wait: FORGIVE_AFTER }; // the size that last proved too much
let onTrial = false; // a larger size was just tried: one slow judgement is enough to take it back

export function resetGovernor() {
  tooMuch.scale = 9;
  tooMuch.wait = FORGIVE_AFTER;
  onTrial = false;
  settle(performance.now());
}

/** Ignores the next moments, while shaders and textures warm up. */
function settle(now) {
  frameTimes.length = 0;
  strikes = 0;
  settleUntil = steadySince = now + SETTLE;
}

export function governFrameRate(ms, now) {
  if (ms > 250 || document.hidden || !(document.hasFocus() || game.alwaysAwake) || game.mode !== lastMode) {
    lastMode = game.mode;
    settle(now);
  }
  if (now < settleUntil) return;
  frameTimes.push(ms);
  game.frameTime = lerp(game.frameTime, Math.min(ms, 60), 0.05);
  if (now - judgedAt < JUDGE_EVERY || frameTimes.length < 30) return;
  judgedAt = now;

  const sorted = frameTimes.splice(0).sort((a, b) => a - b);
  const typical = sorted[sorted.length >> 1];
  const late = sorted.filter(t => t > LATE).length / sorted.length;
  if (late > 0.08 || typical > 17.6) {
    steadySince = now;
    if (++strikes < STRIKES && !onTrial) return;
    strikes = 0;
    if (onTrial) tooMuch.wait = Math.min(FORGIVE_AT_MOST, tooMuch.wait * 2);
    Object.assign(tooMuch, { scale: game.post.scale, at: now });
    if (onTrial) {
      onTrial = false;
      lower(1);
      return;
    }
    lower(typical > 20 || late > 0.3 ? 2 : 1);
    return;
  }
  strikes = 0;
  onTrial = false;
  if (now - tooMuch.at > tooMuch.wait) tooMuch.scale = 9;
  if (late < 0.03 && now - steadySince > RECOVER_AFTER) {
    steadySince = now;
    raise();
  }
}

function lower(steps) {
  const { scale, eco } = game.post;
  const soft = softLimit();
  if (scale > soft) return setScale(Math.max(soft, scale - SCALE.step * steps));
  if (eco < EXTRAS.length) {
    EXTRAS[eco]()?.off?.();
    game.post.eco = eco + 1;
    return;
  }
  if (scale > floor() + 0.001) setScale(Math.max(floor(), scale - SCALE.step * steps));
  else if (game.outputShare === 1) setOutput(SMALLER_OUTPUT);
}

function raise() {
  const { scale, eco } = game.post;
  const best = QUALITY[save.q].best;
  if (game.outputShare < 1) return setOutput(1);
  const soft = softLimit();
  if (scale < soft) return setScale(Math.min(soft, scale + SCALE.step));
  if (eco > 0) {
    game.post.eco = eco - 1;
    EXTRAS[eco - 1]()?.on?.();
    return;
  }
  const next = Math.min(best, scale + SCALE.step);
  if (next > scale && next < tooMuch.scale - 0.01) {
    setScale(next);
    onTrial = true;
  }
}

function setOutput(share) {
  game.outputShare = share;
  resize();
}

function setScale(n) {
  game.post.scale = Math.round(n * 100) / 100;
  game.post.resize();
}
