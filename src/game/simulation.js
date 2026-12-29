/**
 * Advances the game: countdown, rivals, fixed-step physics, rewind history.
 */
import { byId } from '../core/dom.js';
import { clamp, damp, lerp } from '../core/math.js';
import { applyEngineDamage, crashCar } from './crash.js';
import { limitEmptyCar, updateFuel } from './fuel.js';
import { readInput } from './input.js';
import { setMode } from './modes.js';
import { updateNavigation } from './navigation.js';
import { resetCar } from './player.js';
import { placeRoamingCar, trackProgress } from './race.js';
import { updateSkills } from './skills.js';
import { game } from './state.js';
import { cancelJump, updateStuntJumps } from './stunt-jumps.js';
import { clearWreck, cutControls, updateWreck } from './wreck.js';
import { uniforms } from '../render/uniforms.js';
import { setDamage } from '../vehicles/damage.js';
import { collideCars } from '../vehicles/collision.js';

export const PHYSICS_STEP = 1 / 240;

const HISTORY_STEP = 1 / 30; // seconds between rewind snapshots
const HISTORY_LENGTH = 360;

export function simulate(dt) {
  const selfDriving = game.race?.done || game.mode === 'title' || game.mode === 'results';
  let rewind = false;
  if (['free', 'race', 'count'].includes(game.mode)) {
    rewind = readInput(dt);
    cutControls();
    limitEmptyCar(game.player.v);
  } else if (!selfDriving) game.player.v.in.t = game.player.v.in.b = 0;

  if (rewind && game.history.length > 1 && game.mode !== 'count' && !game.race?.done) {
    stepBack(dt);
    return;
  }
  game.rewinding = damp(game.rewinding, 0, 10, dt);

  const onGrid = game.mode === 'count';
  if (onGrid) countDown(dt);
  if (game.race) trackProgress(dt);
  driveRivals(dt, selfDriving);
  if (onGrid) game.player.v.in.h = 1;
  stepPhysics(dt, onGrid);
  rescuePlayer(dt);
  recordHistory(dt);
  if (game.mode === 'free' || game.mode === 'race') {
    updateWreck(dt);
    if (!game.wreck?.blown) updateSkills(dt);
    updateFuel(dt);
    updateStuntJumps(dt);
    if (!game.race) updateNavigation(dt);
  }
}

/** Plays the last few seconds backwards, two snapshots a frame. */
function stepBack(dt) {
  cancelJump();
  clearWreck();
  game.rewinding = damp(game.rewinding, 1, 12, dt);
  game.stepRemainder = 0;
  for (let q = 0; q < 2 && game.history.length > 1; q++) {
    const past = game.history.pop();
    if (past.damage !== (game.player.ds || null)) {
      game.player.ds = past.damage;
      setDamage(game.player.g.userData.dmg, past.damage);
      applyEngineDamage();
    }
    if (past.world && !game.race) game.traffic.restore(past.world);
    game.cars.forEach((c, i) => {
      c.v.restore(past.cars[i]);
      if (!game.race) return;
      c.progress = past.progress[i];
      c.lastSample = c.d.i = past.samples[i];
    });
    if (game.race) game.race.time = past.time;
  }
  game.skill.p = 0;
}

function countDown(dt) {
  const { race } = game;
  race.countdown -= dt;
  const n = Math.ceil(race.countdown - 0.7);
  if (n === race.lastBeep || n < 0 || n > 3) return;
  race.lastBeep = n;
  byId('big').textContent = n || 'GO';
  game.sound.tone(n ? 440 : 880, n ? 0.22 : 0.6, 0.2, 'square');
  if (n) return;
  race.countdown = 0; // so that resuming from the pause menu goes back to racing
  for (const c of game.cars) c.d.hold = false;
  setMode('race');
  setTimeout(() => (byId('big').textContent = ''), 900);
}

function driveRivals(dt, selfDriving) {
  const drivers = game.race ? game.cars.map(c => c.d) : game.cars.map(c => c.v);
  for (const c of game.cars) {
    if (c.me) {
      if (selfDriving && c.d) c.d.update(dt, drivers, 0.85);
      else c.v.cmd = null;
    } else if (game.race) {
      // a gentle nudge that keeps the field together without anyone teleporting past
      const lead = (c.progress - game.player.progress) * game.race.R.step;
      const { wait, chase, nitro } = game.race.difficulty;
      const help = lead > 0 ? -lead * wait : -lead * chase;
      c.d.update(dt, drivers, clamp(1 + help, 0.86, 1.04));
      c.v.boost = clamp(1 + help * 1.3, 0.85, 1.07);
      if (nitro) c.v.nitro = Math.min(1, c.v.nitro + dt * 0.02);
    } else {
      c.d.update(dt, drivers, 1, c.cruise);
      if (c.v.p.distanceTo(game.player.v.p) > 1200) placeRoamingCar(c);
    }
  }
}

/** Runs the physics in fixed steps, then settles contacts between the cars. */
function stepPhysics(dt, onGrid) {
  game.stepRemainder = Math.min(game.stepRemainder + dt, 0.06);
  while (game.stepRemainder >= PHYSICS_STEP) {
    game.stepRemainder -= PHYSICS_STEP;
    for (const c of game.cars) {
      if (onGrid && c.me) {
        const t = c.v.in.t;
        c.v.in.t = 0;
        c.v.step(PHYSICS_STEP);
        c.v.rpm = lerp(c.v.rpm, 0.15 + t * 0.6, 0.05);
        c.v.thr = t;
      } else c.v.step(PHYSICS_STEP);
    }

    collideAll();
  }
}

function collideAll() {
  const { cars } = game;
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const contact = collideCars(cars[i].v, cars[j].v);
      if (!contact || contact.force <= 1.5) continue;
      const { force, at } = contact;
      for (const [car, sign] of [
        [cars[i], 1],
        [cars[j], -1],
      ]) {
        const normal = contact.normal.clone().multiplyScalar(sign);
        if (car.me) car.v.onHit(force, at, false, normal);
        else if (force > 2.6 && car.g.visible) crashCar(car, at, force, normal);
      }
    }
  }
}

/** Fishes the player out of the sea, or turns the car back over. */
function rescuePlayer(dt) {
  const { player } = game;
  if (game.wreck?.blown) return; // it gets a new car anyway
  const inTrouble = player.v.p.y < -0.9 || (player.v.up.y < 0.15 && player.v.speed < 2.5);
  player.troubleFor = inTrouble ? (player.troubleFor || 0) + dt : 0;
  if (player.troubleFor > 0.9) {
    player.troubleFor = 0;
    resetCar();
  }
}

function recordHistory(dt) {
  game.historyTimer += dt;
  if (game.historyTimer <= HISTORY_STEP || (game.mode !== 'free' && game.mode !== 'race')) return;
  game.historyTimer = 0;
  game.history.push({
    damage: game.player.ds || null,
    clock: uniforms.uTime.value,
    world: game.traffic.snapshot(),
    cars: game.cars.map(c => c.v.snap()),
    progress: game.cars.map(c => c.progress),
    samples: game.cars.map(c => c.lastSample),
    time: game.race?.time,
  });
  if (game.history.length > HISTORY_LENGTH) game.history.shift();
}
