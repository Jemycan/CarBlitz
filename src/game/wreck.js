/**
 * Cars that catch fire and blow up: the player's when it has taken too much, and traffic after a very
 * hard crash. An explosion throws back everything around it and can set off the next car.
 */
import { byId } from '../core/dom.js';
import { clamp } from '../core/math.js';
import { save } from '../core/save.js';
import { cutCamera } from './camera.js';
import { burstGlass, crashCar, repairCar } from './crash.js';
import { resetCar } from './player.js';
import { game } from './state.js';
import { toast } from '../ui/toast.js';
import { snapDamage } from '../vehicles/damage.js';

const SMOKES_BELOW = 60; // health out of 100
const DARK_BELOW = 25;
const BURNS_BELOW = 12;
const FUSE = 6; // seconds from the first flames to the explosion
const REACH = 10; // metres
const BACK_AFTER = 3.6; // seconds until the player gets a car again
const FULL_DAMAGE = 2; // the damage setting that lets cars blow up

const wander = size => (Math.random() - 0.5) * size;

/** Counts down a burning car and brings the player back after an explosion. Runs with the physics. */
export function updateWreck(dt) {
  const { player } = game;
  if (+save.dmg !== FULL_DAMAGE || game.race?.done) return;
  const { hp } = player.g.userData.dmg;
  const { wreck } = game;
  if (wreck?.blown) {
    wreck.since += dt;
    if (wreck.since > BACK_AFTER) recover();
    return;
  }
  if (hp > BURNS_BELOW) {
    game.wreck = null;
    return;
  }
  if (!wreck) {
    game.wreck = { fuse: FUSE, hp, blown: false, since: 0 };
    toast('Engine on fire. Press T to repair before it blows.', FUSE);
    return;
  }
  if (hp < wreck.hp) wreck.fuse -= 2.5; // another knock while it burns
  wreck.hp = hp;
  wreck.fuse -= dt;
  if (wreck.fuse <= 0) explodePlayer();
}

/** The driver has no say once the car has gone up. */
export function cutControls() {
  if (game.wreck?.blown) Object.assign(game.player.v.in, { t: 0, b: 0, s: 0, h: 0, n: 0 });
}

/** Forgets a wreck, for example when the player winds time back to before it. */
export function clearWreck() {
  if (game.wreck?.blown) say('');
  game.wreck = null;
}

function say(word) {
  byId('big').textContent = word;
  byId('big').classList.toggle('word', !!word);
}

function explodePlayer() {
  const { player } = game;
  const { v } = player;
  game.wreck = { ...game.wreck, blown: true, since: 0 };
  const D = player.g.userData.dmg;
  const below = v.p.clone().addScaledVector(v.up, -0.5);
  crashCar(player, below.addScaledVector(v.fwd, v.c.L * 0.8), 26, v.fwd.clone().negate());
  D.hp = 0;
  D.uBrk.value = D.uBurn.value = 1;
  D.off = D.uOff.value = 0b11111; // every loose panel
  player.ds = snapDamage(D);
  v.hurt = 1;
  v.v.y += 6.2;
  v.w.x += wander(3) + 1.4;
  v.w.z += wander(4);
  game.skill.p = 0;
  say('Wrecked');
  explode(v.p, v.v, player);
}

function recover() {
  clearWreck();
  resetCar();
  cutCamera();
}

/** One explosion at `at`; `source` is the car it came from, which it does not push. */
export function explode(at, velocity, source) {
  const away = at.distanceTo(game.camera.position);
  game.effects.blast(at, velocity);
  game.sound.explosion(away);
  burstGlass(at, velocity, 20);
  throwPanels(at, velocity);
  game.shake = Math.max(game.shake, clamp(1.4 - away / 60, 0, 1.25));
  game.traffic.blast(at, REACH, source);
  for (const car of game.cars) if (car !== source) pushCar(car, at);
}

function throwPanels(at, velocity) {
  for (let i = 0; i < 16; i++) {
    const turn = Math.random() * 6.28;
    const speed = 3 + Math.random() * 9;
    const out = at.clone();
    out.set(
      velocity.x * 0.5 + Math.cos(turn) * speed,
      4 + Math.random() * 8,
      velocity.z * 0.5 + Math.sin(turn) * speed,
    );
    const size = i < 3 ? [0.9, 0.05, 0.7] : [0.1 + Math.random() * 0.4, 0.04, 0.08 + Math.random() * 0.3];
    game.debris.add(at, out, size, i % 3 ? '#0c0c0d' : '#2a2624', 14);
  }
}

function pushCar(car, at) {
  const { v } = car;
  const gap = v.p.distanceTo(at);
  if (gap > REACH) return;
  const push = v.p.clone().sub(at).setY(0).normalize();
  const force = (1 - gap / REACH) * 15;
  v.v.addScaledVector(push, force * 0.7);
  v.v.y += force * 0.22;
  if (car.me) v.onHit(force * 1.3, v.p.clone().addScaledVector(push, -v.c.hw), false, push);
}

// ---- smoke and flames

/** What a damaged engine gives off: a wisp, then black smoke, then fire. */
export function showDamage(dt) {
  if (!+save.dmg) return;
  const { v, g } = game.player;
  const { hp } = g.userData.dmg;
  if (hp >= SMOKES_BELOW) return;
  const blown = !!game.wreck?.blown;
  const engine = v.c.gh.z[1] > 0.3 ? 0.62 : -0.62; // in front or behind the driver
  const at = v.p
    .clone()
    .addScaledVector(v.fwd, v.c.L * (blown ? wander(1.5) : engine))
    .addScaledVector(v.up, 0.42);
  const dark = hp < DARK_BELOW;
  if (Math.random() < dt * (dark ? 26 : 11)) {
    const shade = dark ? 0.06 : 0.5;
    const [x, z] = [at.x + wander(0.7), at.z + wander(0.7)];
    const rising = [v.v.x * 0.55, 1.7, v.v.z * 0.55];
    game.effects.emit(x, at.y, z, ...rising, 0.2, 0.85, 1.5, shade, shade, shade, dark ? 0.5 : 0.26);
  }
  if (game.wreck) game.effects.fire(at, v.v, dt, blown ? 1.5 : 1.35 - (0.75 * game.wreck.fuse) / FUSE);
}

/** Traffic: `c` burns for a while, then goes up. */
export function burnTrafficCar(c, dt) {
  const at = {
    x: c.p.x + Math.sin(c.yaw) * c.L * 0.6,
    y: c.p.y + 0.9,
    z: c.p.z + Math.cos(c.yaw) * c.L * 0.6,
  };
  game.effects.fire(at, { x: c.vx, z: c.vz }, dt, c.burnt ? 1.3 : 0.9);
}

export function explodeTrafficCar(c) {
  const at = c.p.clone();
  at.y += 0.7;
  explode(at, at.clone().set(c.vx, 0, c.vz), c);
  game.traffic.alarm(at.x, at.z, 34);
}

/** A new race or a return to free driving starts with a sound car. */
export function leaveWreck() {
  if (game.wreck) repairCar();
}
