/**
 * The races screen, and the card that opens for a picked race: difficulty, laps, weather and time.
 */
import { DIFFICULTIES, difficultyOf } from '../config/difficulty.js';
import { EVENTS } from '../config/events.js';
import { RACE_HOURS, RACE_LAPS, RACE_WEATHER } from '../config/race-options.js';
import { byId, element } from '../core/dom.js';
import { save, writeSave } from '../core/save.js';
import { bestTimeKey, formatTime, kilometresOf, prizeFor, startRace } from '../game/race.js';
import { game } from '../game/state.js';
import { roadById } from '../world/road-network.js';

/** The race being set up. */
const setup = { event: EVENTS[0], laps: 1, weather: null, hour: null };

const chosenEvent = () => ({ ...setup.event, laps: setup.laps });

const bestOf = event => {
  const best = save.best[bestTimeKey(event)];
  return best ? `Best ${formatTime(best)}` : 'Not raced yet';
};

/** The shape of a road as a small drawing. */
function trackIcon(road) {
  const xs = Array.from(road.x).slice(0, road.n);
  const zs = Array.from(road.z).slice(0, road.n);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const scale = 88 / Math.max(x1 - x0, z1 - z0);
  let path = '';
  for (let i = 0; i < road.n; i += 4) {
    path += `${i ? 'L' : 'M'}${(6 + (xs[i] - x0) * scale).toFixed(1)} ${(6 + (zs[i] - z0) * scale).toFixed(1)}`;
  }
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${path}${road.closed ? 'Z' : ''}"/></svg>`;
}

export function showRaceMenu() {
  byId('evg').replaceChildren(
    ...EVENTS.map(event => {
      const road = roadById[event.road];
      const card = element('button', 'ev', undefined, () => {
        game.sound.start();
        game.sound.click();
        openRaceSetup(event);
      });
      card.style.background = event.colour;
      card.innerHTML = trackIcon(road);
      card.append(
        element('b', '', road.name),
        element('span', '', `${event.type}, ${kilometresOf(event).toFixed(1)} km`),
        element('span', '', bestOf(event)),
      );
      return card;
    }),
  );
}

/** Opens the card for one race. `game.openPanel` is filled in by modes.js. */
export function openRaceSetup(event) {
  Object.assign(setup, { event, laps: event.laps ?? 1, weather: null, hour: null });
  game.openPanel('setup');
}

export function showRaceSetup() {
  const event = chosenEvent();
  const road = roadById[event.road];
  const kilometres = kilometresOf(event);
  byId('rsn').textContent = road.name;
  byId('rsd').textContent = `${event.type}, ${kilometres.toFixed(1)} km. ${bestOf(event)}.`;

  options(
    'diffs',
    Object.entries(DIFFICULTIES).map(([id, { name }]) => [id, name]),
    save.difficulty,
    id => {
      save.difficulty = id;
      writeSave();
    },
  );
  const level = difficultyOf(save.difficulty);
  byId('diffa').textContent = `${level.about} Win ${prizeFor(1, kilometres, level).toLocaleString()} CR.`;

  document.querySelectorAll('#rset .laps').forEach(e => e.classList.toggle('hide', !road.closed));
  options(
    'slaps',
    RACE_LAPS.map(n => [n, String(n)]),
    setup.laps,
    n => (setup.laps = n),
  );
  options('swx', RACE_WEATHER, setup.weather, w => (setup.weather = w));
  options('shr', RACE_HOURS, setup.hour, h => (setup.hour = h));
}

/** Fills a row with one button per [value, label]. */
function options(id, choices, chosen, pick) {
  byId(id).replaceChildren(
    ...choices.map(([value, label]) => {
      const button = element('button', value === chosen ? 'on' : '', label, () => {
        pick(value);
        game.sound.click();
        showRaceSetup();
      });
      button.setAttribute('aria-pressed', value === chosen);
      return button;
    }),
  );
}

/** The Start race button. */
export function startChosenRace() {
  startRace(chosenEvent(), { weather: setup.weather, hour: setup.hour });
}
