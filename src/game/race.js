/**
 * Races: grid, countdown, ranking and results.
 */
import { Driver } from '../ai/driver.js';
import { CARS } from '../config/cars.js';
import { EVENTS, courseOf } from '../config/events.js';
import { byId } from '../core/dom.js';
import { difficultyOf } from '../config/difficulty.js';
import { REWARDS } from '../config/rewards.js';
import { weatherOf } from '../config/weather.js';
import { save, writeSave } from '../core/save.js';
import { setMode } from './modes.js';
import { setWeather } from './settings.js';
import { game } from './state.js';
import { leaveWreck } from './wreck.js';
import { placeCheckpoints } from './checkpoints.js';
import { makeCarModel } from '../vehicles/car-model.js';
import { matchRivals, performanceIndex, withUpgrades } from '../vehicles/performance.js';
import { applyLooks } from '../vehicles/tuning.js';
import { roadById } from '../world/road-network.js';

const CRUISE_ROADS = ['highway', 'ns', 'ew', 'pinewood', 'mesa', 'highway', 'palm'];
const ROW_LENGTH = 2; // samples between cars on the grid

/** Leaves any race and sends the other named drivers off around the island. */
export function startFreeRoam(first) {
  leaveWreck();
  restoreConditions();
  game.race = null;
  game.history.length = 0;
  if (first) game.player.v.place(2.6, 178, Math.PI, 0);
  rivals().forEach((c, i) => {
    c.road = roadById[CRUISE_ROADS[i]];
    c.d = new Driver(c.v, c.road, 1);
    c.v.boost = 1;
    c.cruise = 19 + i * 2.2;
    placeRoamingCar(c);
  });
  game.playerDriver = null;
  game.player.v.in.h = 0;
  game.player.v.cmd = null;
  game.sound.chime([]);
}

/** Puts a cruising car somewhere on its road, out of the player's sight. */
export function placeRoamingCar(c) {
  const { d: driver, road } = c;
  const here = game.player.v.p;
  for (let tries = 0; tries < 30; tries++) {
    const i = (Math.random() * road.n) | 0;
    const distance = Math.hypot(road.x[i] - here.x, road.z[i] - here.z);
    if (distance < 220 || (distance > 1000 && tries < 24) || !driver.isClear(i)) continue;
    driver.i = i;
    driver.dir = Math.random() < 0.5 ? 1 : -1;
    const side = -driver.dir * road.hw * 0.4;
    driver.lane = driver.shift = side;
    c.v.place(
      road.x[i] + road.tz[i] * side,
      road.z[i] - road.tx[i] * side,
      Math.atan2(road.tx[i] * driver.dir, road.tz[i] * driver.dir),
      14,
    );
    return;
  }
}

const rivals = () => game.cars.filter(c => !c.me);

/** One best time for each road and number of laps. The usual number of laps keeps the plain key. */
export function bestTimeKey({ road, laps }) {
  const usual = EVENTS.find(event => event.road === road).laps;
  return laps === usual || !roadById[road].closed ? road : `${road}x${laps}`;
}

export const kilometresOf = event => {
  const road = roadById[event.road];
  return (courseOf(event, road).length * road.step) / 1000;
};

/** Weather and time picked for a race. What they replace comes back when the race is over. */
function applyConditions({ weather, hour }) {
  if (weather == null && hour == null) return;
  game.beforeRace ||= { weather: save.wx, hour: game.sky.time };
  setConditions(weather, hour);
}

function restoreConditions() {
  if (!game.beforeRace) return;
  setConditions(game.beforeRace.weather, game.beforeRace.hour);
  game.beforeRace = null;
}

function setConditions(weather, hour) {
  if (hour != null) game.sky.time = hour;
  if (weather == null) return;
  setWeather(weather);
  game.sky.cloud = game.cloudTarget; // already overhead and on the road, not on its way
  game.wetness = weatherOf(weather).rain;
}

export function startRace(event, conditions = {}) {
  leaveWreck();
  applyConditions(conditions);
  const R = roadById[event.road];
  const { start, length } = courseOf(event, R);
  const difficulty = difficultyOf(save.difficulty);
  game.race = {
    event,
    R,
    start,
    length,
    difficulty,
    checkpoints: placeCheckpoints(R, length),
    time: 0,
    countdown: 4.2,
    lastBeep: 9,
    bays: [0, 0], // cars cooling down on each side of the road
    done: false,
  };
  fillGrid(R.kind === 'dirt', difficulty.field);

  const others = rivals();
  const grid = [...others.slice(0, 5), game.player, ...others.slice(5)];
  grid.forEach((c, place) => {
    const i = R.w(start - 3 - place * ROW_LENGTH);
    const side = (place % 2 ? -1 : 1) * R.hw * 0.42;
    c.v.place(R.x[i] + R.tz[i] * side, R.z[i] - R.tx[i] * side, Math.atan2(R.tx[i], R.tz[i]));
    const skill = difficulty.skill * (1.02 - (place % 7) * 0.012);
    c.d = new Driver(c.v, R, skill, 0.25 + ((place * 5) % 7) / 9);
    c.d.i = i;
    c.d.hold = true;
    c.lastSample = i;
    c.progress = -3 - place * ROW_LENGTH; // samples past the start line
    c.finishedAt = 0;
    c.v.nitro = c.me || difficulty.nitro ? 1 : 0;
    c.v.boost = 1;
  });
  game.playerDriver = game.player.d;
  game.player.v.cmd = null;
  game.history.length = 0;
  game.effects.clear();
  game.skill = { p: 0, m: 1, t: 0, n: '', air: 0 };
  game.chasePosition.copy(game.player.v.p).addScaledVector(game.player.v.fwd, -9);
  setMode('count');
}

/** Gives every rival a car `share` as quick as the player's, with upgrades and parts to match. */
function fillGrid(offRoad, share) {
  const target = performanceIndex(game.player.v.c, offRoad) * share;
  const field = matchRivals(CARS, target, rivals().length, offRoad);
  rivals().forEach((c, i) => {
    const { car, level } = field[i];
    const looks = { wing: car.truck ? 0 : (i * 3) % 5, rims: (i * 2) % 7, rimc: i % 6, liv: i % 4 };
    const spec = withUpgrades(car, level, looks);
    game.scene.remove(c.g);
    c.g.userData.dispose?.();
    c.v.setSpec(spec);
    c.g = makeCarModel(spec, c.paint);
    applyLooks(c.g, spec, looks);
    game.scene.add(c.g);
  });
}

/** Counts how far each car has gone, and notices when one crosses the line. */
export function trackProgress(dt) {
  const { race } = game;
  const { n } = race.R;
  for (const c of game.cars) {
    c.d.locate();
    let moved = c.d.i - c.lastSample;
    if (race.R.closed) moved -= Math.round(moved / n) * n;
    c.progress += moved;
    c.lastSample = c.d.i;
    if (!c.finishedAt && c.progress >= race.length) {
      c.finishedAt = race.time;
      sendToCoolDown(c);
      if (c.me) finishRace();
    }
  }
  if (game.mode !== 'count') race.time += dt;
}

/** Shares the finishers out between the two sides of the road, each to the side it is already on if there is room. */
function sendToCoolDown(c) {
  const { bays } = game.race;
  let side = c.d.lateral >= 0 ? 1 : 0;
  if (bays[side] > bays[1 - side] + 1) side = 1 - side;
  c.d.finish(side ? 1 : -1, bays[side]++);
}

function finishRace() {
  const { race } = game;
  race.done = true;
  const position = ranking().indexOf(game.player) + 1;
  const kilometres = (race.length * race.R.step) / 1000;
  const prize = prizeFor(position, kilometres, race.difficulty);
  const key = race.event.road;
  const timeKey = bestTimeKey(race.event);
  const best = save.best[timeKey];
  const isBest = !best || race.time < best;
  if (isBest) save.best[timeKey] = race.time;
  const won = (save.won ||= {});
  const bonus = position === 1 && !won[key] ? REWARDS.firstWin : 0;
  if (position === 1) won[key] = 1;
  save.cr += prize + bonus;
  writeSave();
  game.sound.chime(position === 1 ? [523, 659, 784, 1046] : [440, 554, 659]);
  setTimeout(() => {
    if (game.race !== race) return;
    showResults(position, { prize, bonus, checkpoints: race.checkpointMoney || 0 }, isBest, best);
  }, 1800);
}

/** Prize money for a finishing place, in credits. */
export function prizeFor(position, kilometres, difficulty) {
  const { racePrizes, fullLength, shortest } = REWARDS;
  const share = Math.max(shortest, kilometres / fullLength) * difficulty.prize;
  return Math.round((racePrizes[position - 1] * share) / 100) * 100;
}

function showResults(position, { prize, bonus, checkpoints }, isBest, best) {
  const ordinal = ['st', 'nd', 'rd'][position - 1] || 'th';
  byId('rh').textContent = position === 1 ? 'You won' : `You finished ${position}${ordinal}`;
  const extras = [
    checkpoints && `${checkpoints.toLocaleString()} along the way`,
    bonus && `${bonus.toLocaleString()} for your first win here`,
  ].filter(Boolean);
  byId('rp').textContent =
    `${(prize + bonus + checkpoints).toLocaleString()} CR earned${extras.length ? ` (${extras.join(', ')})` : ''}. ${isBest ? 'New personal best.' : 'Your best is ' + formatTime(best) + '.'}`;
  byId('rt').replaceChildren(
    ...ranking().map((c, i) => {
      const row = document.createElement('tr');
      if (c.me) row.className = 'me';
      for (const text of [
        i + 1,
        c.name,
        c.v.c.name,
        c.finishedAt ? formatTime(c.finishedAt) : 'Still racing',
      ]) {
        const cell = document.createElement('td');
        cell.textContent = text;
        row.append(cell);
      }
      return row;
    }),
  );
  setMode('results');
}

export const formatTime = t => `${(t / 60) | 0}:${(t % 60).toFixed(1).padStart(4, '0')}`;

/** Cars in race order: finishers by time, then the rest by distance covered. */
export const ranking = () =>
  [...game.cars].sort((a, b) => {
    if (a.finishedAt && b.finishedAt) return a.finishedAt - b.finishedAt;
    if (a.finishedAt || b.finishedAt) return a.finishedAt ? -1 : 1;
    return b.progress - a.progress;
  });

/** Start line of an event: { x, z, tx, tz }. */
export function startOf(event) {
  const R = roadById[event.road];
  const { start } = courseOf(event, R);
  return { x: R.x[start], z: R.z[start], tx: R.tx[start], tz: R.tz[start] };
}

/** The event whose start line the player is beside, if any. */
export const nearEvent = () =>
  EVENTS.find(event => {
    const { x, z } = startOf(event);
    return Math.hypot(x - game.player.v.p.x, z - game.player.v.p.z) < 45;
  });
