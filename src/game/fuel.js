/**
 * Burning fuel, running dry and filling up. Each car keeps its own level (0..1) in the save.
 */
import { FUEL } from '../config/fuel.js';
import { save, writeSave } from '../core/save.js';
import { game } from './state.js';
import { toast } from '../ui/toast.js';
import { fuelStations, toForecourt } from '../world/fuel-stations.js';

const PUMP_REACH = { along: 10, out: 6 }; // half size of the area under the canopy, metres

let warned = 1; // the level at which the last warning was given
let filling = false;
let paid = 0;
let owed = 0;

export const tankOf = car => car.tank || FUEL.tank;

export const loadFuel = () => {
  game.player.v.fuel = save.fuel?.[game.player.v.c.id] ?? 1;
  warned = 1;
};

const storeFuel = () => {
  (save.fuel ||= {})[game.player.v.c.id] = game.player.v.fuel;
  writeSave();
};

/** A splash from a can, so being towed never leaves anyone stranded. */
export function emergencyFuel() {
  const { v } = game.player;
  v.fuel = Math.max(v.fuel, 0.08);
}

export function nearestStation(x, z) {
  let best = null;
  for (const s of fuelStations) {
    const distance = Math.hypot(s.x - x, s.z - z);
    if (!best || distance < best.distance) best = { ...s, distance };
  }
  return best;
}

export function updateFuel(dt) {
  const { v } = game.player;
  if (game.race) return; // the race crew fills the tank, and races are short
  if (atPump(v)) fill(v, dt);
  else {
    if (filling) stopFilling();
    burn(v, dt);
  }
  warn(v);
}

/** Called before physics: an empty car can only crawl. */
export function limitEmptyCar(v) {
  if (v.fuel > 0 || game.race) return;
  v.in.n = 0;
  v.in.t = v.speed < FUEL.limpSpeed ? Math.min(v.in.t, 0.4) : 0;
}

function burn(v, dt) {
  const kilowatts = (v.P / 1000) * v.thr * (v.nos ? FUEL.nitro : 1);
  const litres = (FUEL.idle + kilowatts * FUEL.perKilowatt) * dt;
  v.fuel = Math.max(0, v.fuel - litres / tankOf(v.c));
}

function atPump(v) {
  if (v.speed > 1 || v.in.t > 0.1) return false;
  return fuelStations.some(s => {
    if (Math.abs(s.y - v.p.y) > 6) return false;
    const { along, out } = toForecourt(s, v.p.x, v.p.z);
    return Math.abs(along) < PUMP_REACH.along && Math.abs(out + 2) < PUMP_REACH.out;
  });
}

function fill(v, dt) {
  const broke = save.cr < 1;
  const limit = broke ? FUEL.reserve : 1;
  if (v.fuel >= limit) {
    if (filling) stopFilling();
    return;
  }
  if (!filling) {
    filling = true;
    paid = owed = 0;
  }
  const litres = Math.min(FUEL.fillRate * dt, (limit - v.fuel) * tankOf(v.c));
  v.fuel = Math.min(1, v.fuel + litres / tankOf(v.c));
  if (!broke) {
    owed += litres * FUEL.price;
    const whole = Math.min(save.cr, Math.floor(owed));
    owed -= whole;
    paid += whole;
    save.cr -= whole;
  }
  toast(`${v.c.cyl ? 'Filling up' : 'Charging'}: ${Math.floor(v.fuel * 100)}%, ${paid} CR`, 0.4);
}

function stopFilling() {
  filling = false;
  warned = 1;
  game.sound.chime([659, 988]);
  toast(
    `${game.player.v.fuel > 0.995 ? 'Full tank' : `${Math.round(game.player.v.fuel * 100)}% full`}. ${paid} CR.`,
    2.4,
  );
  storeFuel();
}

function warn(v) {
  for (const [level, text] of [
    [0, 'Out of fuel. Crawl to a pump, or press T for a splash from a can.'],
    [0.05, 'Nearly empty'],
    [FUEL.low, 'Low fuel. The nearest pump is marked on your map.'],
  ]) {
    if (v.fuel > level || warned <= level) continue;
    warned = level;
    toast(text, 4);
    game.sound.chime([440, 330]);
    storeFuel();
    return;
  }
}
