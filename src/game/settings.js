/**
 * Applies weather, graphics quality and window size.
 */
import { CAMERAS } from '../config/cameras.js';
import { QUALITY } from '../config/quality.js';
import { weatherChoices, weatherOf } from '../config/weather.js';
import { byId, show } from '../core/dom.js';
import { save, writeSave } from '../core/save.js';
import { applyEngineDamage, repairCar } from './crash.js';
import { resetGovernor } from './frame-governor.js';
import { game } from './state.js';
import { CHANNELS, DEFAULT_LEVEL } from '../audio/sound.js';

export function setWeather(w) {
  save.wx = w;
  byId('sw').value = w;
  game.cloudTarget = weatherOf(w).cloud;
  writeSave();
}

export function setQuality(q, first) {
  save.q = q;
  const o = QUALITY[q];
  game.post.u.uAO.value = o.ao;
  game.post.god = o.god;
  game.post.vol = !!o.vol;
  game.grass.setDensity(o.grass);
  game.scatter.setNear(o.near);
  game.post.surroundings.setSize(o.around);
  const s = game.sky.sun.shadow;
  if (s.mapSize.x !== o.sh) {
    s.mapSize.set(o.sh, o.sh);
    s.map?.dispose();
    s.map = null;
  }

  game.post.scale = o.scale;
  game.post.eco = 0;
  game.outputShare = 1;
  resetGovernor();
  if (!first) {
    writeSave();
    resize();
  }
}

export function resize() {
  const w = innerWidth;
  const h = innerHeight;

  if (!w || !h) return;
  const { px, most } = QUALITY[save.q];
  const pr = Math.min(devicePixelRatio || 1, px, Math.sqrt((most * 1e6) / (w * h))) * game.outputShare;
  game.renderer.setPixelRatio(pr);
  game.renderer.setSize(w, h, false);
  game.camera.aspect = w / h;
  game.camera.updateProjectionMatrix();
  game.post.setSize((w * pr) | 0, (h * pr) | 0);
}

/** The part of the day each time button on the pause menu stands for, by the hour it starts. */
const PARTS_OF_DAY = [
  { from: 5.5, hour: 7.2 },
  { from: 9, hour: 13 },
  { from: 17, hour: 18.4 },
  { from: 20, hour: 22 },
];
const partOfDay = time => (PARTS_OF_DAY.findLast(part => time >= part.from) || PARTS_OF_DAY.at(-1)).hour;

/** Weather and time buttons on the pause menu: the ones that match the world now are lit. */
export function showQuickSettings() {
  document.querySelectorAll('#pwx button').forEach(b => {
    b.classList.toggle('on', b.dataset.weather === save.wx);
  });
  const now = partOfDay(game.sky.time);
  document.querySelectorAll('#ptm button').forEach(b => {
    b.classList.toggle('on', +b.dataset.hour === now);
  });
}

function bindQuickSettings() {
  byId('pwx').innerHTML = weatherChoices()
    .map(([id, name]) => `<button data-weather="${id}">${name}</button>`)
    .join('');
  byId('pwx').onclick = ({ target }) => {
    const { weather } = target.dataset;
    if (!weather) return;
    game.sound.click();
    setWeather(weather);
    showQuickSettings();
  };
  byId('ptm').onclick = ({ target }) => {
    if (!target.dataset.hour) return;
    game.sound.click();
    game.sky.time = +target.dataset.hour;
    showQuickSettings();
  };
}

/** A 0..1 range input with its value written beside it as a percentage. */
function slider(id, value, set) {
  const input = byId(id);
  const label = byId(`${id}o`);
  const write = v => {
    label.textContent = v > 0 ? `${Math.round(v * 100)}%` : 'Off';
  };
  input.value = value;
  write(value);
  input.oninput = () => {
    write(+input.value);
    set(+input.value);
    writeSave();
  };
}

/** One slider for everything, then one for each channel in audio/sound.js. */
function bindVolume() {
  byId('svs').innerHTML = [['master', { name: 'Everything' }], ...Object.entries(CHANNELS)]
    .map(
      ([id, { name }]) =>
        `<label>${name}<span class="rg"><input type="range" id="v-${id}" min="0" max="1" step=".05"><output id="v-${id}o"></output></span></label>`,
    )
    .join('');
  slider('v-master', save.vol, v => {
    save.vol = v;
    game.sound.setLevel('master', v);
    game.sound.preview('engine');
  });
  game.sound.setLevel('master', save.vol);
  for (const id in CHANNELS) {
    const level = save.levels[id] ?? DEFAULT_LEVEL;
    game.sound.setLevel(id, level);
    slider(`v-${id}`, level, v => {
      save.levels[id] = v;
      game.sound.setLevel(id, v);
      game.sound.preview(id);
    });
  }
}

/** Real minutes for one whole day and night. */
const DAY_LENGTHS = [
  [20, '20 minutes'],
  [40, '40 minutes'],
  [60, '1 hour'],
  [120, '2 hours'],
  [240, '4 hours'],
  [1440, '24 hours, like real life'],
  [0, 'Forever, time stands still'],
];

const fill = (id, choices) =>
  byId(id).replaceChildren(...choices.map(([value, label]) => new Option(label, value)));

function showHour() {
  const minutes = Math.floor(game.sky.time * 60);
  byId('sto').textContent = `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

/** Brings the settings screen up to date with things that also change elsewhere. */
export function showSettings() {
  byId('st').value = game.sky.time;
  byId('sc').value = save.camera;
  byId('sw').value = save.wx;
  showHour();
}

export function bindSettings() {
  bindQuickSettings();
  const s = (id, v, f) => {
    byId(id).value = v;
    byId(id).oninput = e => {
      f(e.target.value);
      writeSave();
    };
  };

  s('sq', save.q, v => setQuality(v));
  s('st', game.sky.time, v => {
    game.sky.time = +v;
    showHour();
  });
  fill('sf', DAY_LENGTHS);
  s('sf', save.dayMinutes, v => (save.dayMinutes = +v));
  fill(
    'sc',
    CAMERAS.map(({ id, name }) => [id, name]),
  );
  s('sc', save.camera, v => (save.camera = v));
  fill('sw', weatherChoices());
  s('sw', save.wx, setWeather);
  slider('sm', save.blur, v => (save.blur = v));
  s('sd', save.dmg, v => {
    save.dmg = +v;
    if (!+v) repairCar();
    applyEngineDamage();
  });
  s('sk', save.showClock, v => {
    save.showClock = +v;
    show('hc', +v);
  });
  show('hc', +save.showClock);
  s('sb', save.showControlsButton, v => {
    save.showControlsButton = +v;
    show('kbtn', +v);
  });
  show('kbtn', +save.showControlsButton);
  s('smu', save.music, v => (save.music = +v));
  s('sl', save.line, v => (save.line = +v));
  s('sa', save.assist, v => {
    save.assist = +v;
    game.player.v.assist = +v;
  });
  s('su', save.unit, v => (save.unit = v));
  bindVolume();
}
