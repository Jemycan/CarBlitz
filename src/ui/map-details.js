/**
 * What the map says about a place: { title, kind, colour, rows: [[label, value]], note }.
 */
import { difficultyOf } from '../config/difficulty.js';
import { EVENTS } from '../config/events.js';
import { FUEL } from '../config/fuel.js';
import { REWARDS } from '../config/rewards.js';
import { save } from '../core/save.js';
import { tankOf } from '../game/fuel.js';
import { bestTimeKey, formatTime, kilometresOf, prizeFor } from '../game/race.js';
import { game } from '../game/state.js';
import { distanceText } from './units.js';
import { THEME } from './theme.js';
import { biomeAt } from '../world/heightfield.js';
import { roadById } from '../world/road-network.js';

const RIVALS = 7;
const credits = n => `${n.toLocaleString()} CR`;

/** What most of a road is covered in. */
function surfaceOf(road) {
  let [snow, sand] = [0, 0];
  for (let i = 0; i < road.n; i += 8) {
    const [desert, cold] = biomeAt(road.x[i], road.z[i]);
    if (cold > 0.55) snow++;
    else if (desert > 0.55) sand++;
  }
  const samples = Math.ceil(road.n / 8);
  const base = road.kind === 'dirt' ? (sand > samples / 2 ? 'Sand and dirt' : 'Dirt') : 'Tarmac';
  return snow > samples * 0.25 ? `${base}, snow in places` : base;
}

function raceDetails(event) {
  const road = roadById[event.road];
  const kilometres = kilometresOf(event);
  const level = difficultyOf(save.difficulty);
  const best = save.best[bestTimeKey(event)];
  const rows = [
    ['Distance', distanceText(kilometres * 1000)],
    ['Route', road.closed ? `${event.laps} ${event.laps > 1 ? 'laps' : 'lap'}` : 'Start to finish'],
    ['Surface', surfaceOf(road)],
    ['Rivals', RIVALS],
    [`Win on ${level.name}`, credits(prizeFor(1, kilometres, level))],
  ];
  if (!save.won?.[event.road]) rows.push(['First win bonus', credits(REWARDS.firstWin)]);
  rows.push(['Your best', best ? formatTime(best) : 'Not raced yet']);
  return {
    title: road.name,
    kind: `Race ${EVENTS.indexOf(event) + 1}. ${event.type}`,
    colour: event.colour,
    rows,
  };
}

function jumpDetails(jump) {
  const best = save.jumps[jump.id];
  const { first, again } = REWARDS.stuntJump;
  return {
    title: jump.name,
    kind: 'Stunt jump',
    colour: THEME.accent,
    rows: [
      ['Status', best ? 'Done' : 'Not done yet'],
      best && ['Best jump', distanceText(best, true)],
      ['Pays', credits(best ? again : first)],
    ].filter(Boolean),
  };
}

function fuelDetails(station) {
  const { fuel, c: car } = game.player.v;
  const litres = Math.round((1 - fuel) * tankOf(car));
  return {
    title: station.name,
    kind: 'Fuel station',
    colour: '#ffc83d',
    rows: [
      ['Your tank', `${Math.round(fuel * 100)}%`],
      ['Price', `${FUEL.price} CR a litre`],
      ['To fill up', litres ? credits(litres * FUEL.price) : 'Already full'],
    ],
  };
}

const ROAD_KINDS = { road: 'Road', street: 'City street', track: 'Racing track', dirt: 'Off-road trail' };

export function roadDetails(road) {
  const event = EVENTS.find(e => e.road === road.id);
  const rows = [
    ['Length', distanceText(road.n * road.step)],
    ['Surface', surfaceOf(road)],
  ];
  if (event) rows.push(['Race here', `Number ${EVENTS.indexOf(event) + 1}`]);
  return { title: road.name, kind: ROAD_KINDS[road.kind], colour: '#fff', rows };
}

export function markerDetails(marker) {
  if (marker.event) return raceDetails(marker.event);
  return marker.jump ? jumpDetails(marker) : fuelDetails(marker);
}
