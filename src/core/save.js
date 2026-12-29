/**
 * The player's progress and settings.
 *
 * `save` is the live copy. `writeSave` stores it in this browser, where it waits for the next visit.
 */
import { DEFAULT_CAMERA, RETIRED_CAMERAS } from '../config/cameras.js';
import { REWARDS } from '../config/rewards.js';

const KEY = 'carblitz';
const OLD_KEY = 'apex-island'; // the game's first name; progress made under it still counts

export const BLUR_DEFAULT = 0.5; // motion blur slider, 0..1

export const save = {
  at: 0, // when it was last written, milliseconds
  cr: REWARDS.startingCredits,
  own: ['vortex', 'kaiju'],
  car: 'vortex',
  paint: {},
  best: {},
  q: 'high',
  wx: 'rain',
  hour: 21.6,
  dayMinutes: 60, // real minutes from one midnight to the next; 0 stops the clock
  camera: DEFAULT_CAMERA,
  difficulty: 'normal',
  blur: BLUR_DEFAULT,
  showClock: 0,
  showControlsButton: 1,
  music: 1, // in the menus
  levels: {}, // volume sliders, by channel
  line: 1,
  assist: 1,
  unit: 'mph',
  vol: 0.7,
  dmg: 2,
  up: {},
  mod: {},
  got: [],
  jumps: {}, // best distance at each completed stunt jump, metres
};

/** Settings that have since been renamed or replaced. */
function migrate(old) {
  const { mb, fps, clock, ...kept } = old;
  if (mb === 0) kept.blur = 0;
  if (clock === 0 || clock === '0') kept.dayMinutes = 0;
  kept.camera = RETIRED_CAMERAS[kept.camera] || kept.camera || DEFAULT_CAMERA;
  return kept;
}

let browserWorks = true;

function readBrowser() {
  try {
    return migrate(JSON.parse(localStorage.getItem(KEY) || localStorage.getItem(OLD_KEY) || '{}'));
  } catch {
    browserWorks = false;
    return {};
  }
}

Object.assign(save, readBrowser());

export function writeSave() {
  save.at = Date.now();
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
    browserWorks = true;
  } catch {
    browserWorks = false;
  }
}

/** False when the browser does not accept a save, for example in a private window. */
export const canSave = () => browserWorks;

addEventListener('pagehide', writeSave);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) writeSave();
});
