/**
 * Which screen is showing, and what every button does.
 */
import { CARS } from '../config/cars.js';
import { byId, show } from '../core/dom.js';
import { canSave, save, writeSave } from '../core/save.js';
import { repairCar } from './crash.js';
import { fastTravel } from './navigation.js';
import { makePlayer } from './player.js';
import { showQuickSettings, showSettings } from './settings.js';
import { startFreeRoam, startRace } from './race.js';
import { game } from './state.js';
import { recordClip } from '../replay/clip.js';
import { showGarage } from '../ui/garage.js';
import { playTrailer, stopTrailer } from '../ui/trailer.js';
import { openRaceSetup, showRaceMenu, showRaceSetup, startChosenRace } from '../ui/race-menu.js';
import { clearToast, toast } from '../ui/toast.js';
import { mapAction, openWorldMap, pickedEvent } from '../ui/world-map.js';
import { roadById } from '../world/road-network.js';

/** What has been saved, under the title menu. */
export function showProgress() {
  const cars = save.own.length;
  byId('kept').textContent = canSave()
    ? `Saved game: ${save.cr.toLocaleString()} CR, ${cars} ${cars === 1 ? 'car' : 'cars'}`
    : 'This browser is blocking saves, so progress will be lost when you close the game.';
}

export function setMode(m) {
  if (game.mode === 'trailer' && m !== 'trailer') stopTrailer();
  game.mode = m;
  const g = m === 'free' || m === 'race' || m === 'count';
  show('hud', g);
  show('title', m === 'title');
  show('pau', m === 'pause');
  if (m === 'pause') {
    showQuickSettings();
    byId('pw').textContent = game.race
      ? roadById[game.race.event.road].name
      : `${save.cr.toLocaleString()} CR`;
  }

  if (m === 'title') showProgress();
  show('trl', m === 'trailer');
  show('over', !g && m !== 'title' && m !== 'pause' && m !== 'trailer');
  for (const [id, k] of [
    ['gar', 'garage'],
    ['set', 'settings'],
    ['kys', 'controls'],
    ['res', 'results'],
    ['wm', 'map'],
    ['clip', 'replay'],
  ]) {
    show(id, m === k);
  }
  show('evs', m === 'events');
  show('rset', m === 'setup');
  if (m === 'events') showRaceMenu();
  if (m === 'garage') showGarage();
  if (m === 'setup') showRaceSetup();

  document.querySelectorAll('.race').forEach(e => e.classList.toggle('hide', !game.race));
  document.querySelectorAll('.free').forEach(e => e.classList.toggle('hide', !!game.race));
  document.querySelectorAll('.inr').forEach(e => e.classList.toggle('hide', !game.race));
  document.querySelectorAll('.inf').forEach(e => e.classList.toggle('hide', !!game.race));
  if (m === 'pause') {
    setTimeout(() => byId('pau').querySelector('.go').focus({ preventScroll: true }));
  }

  if (g) {
    byId('gl').focus({ preventScroll: true });
  }
}

const SHOWROOM_SPACE = 11; // metres kept free around the car in the garage

export function openScreen(m) {
  clearToast();
  if (['title', 'pause', 'free'].includes(game.mode)) game.previousMode = game.mode;
  else if (m === 'controls') game.previousMode = game.mode;
  else if (game.mode === 'race') game.previousMode = 'pause';
  if (m === 'garage') {
    game.garageIndex = Math.max(
      0,
      CARS.findIndex(q => q.id === game.player.v.c.id),
    );
    game.garageTab = 0;
    game.tryingOn = null;
    game.orbit.a = 0.7;
    game.orbit.e = 0.16;
    game.traffic.clearAround(game.player.v.p, SHOWROOM_SPACE);
  }

  setMode(m);
  if (m === 'map') openWorldMap();
}

game.openPanel = m => {
  // from the list, Back returns to the list; from a start line it returns to the road
  game.setupReturn = game.mode;
  setMode(m);
};

export function runAction(a) {
  if (game.mode === 'garage' && a === 'back') {
    game.tryingOn = null;
    makePlayer();
  }

  if (a === 'home') {
    if (game.race) startFreeRoam();
    game.previousMode = 'title';
    game.orbit.a = 0.7;
    setMode('title');
    return;
  }

  if (a === 'trailer') {
    openScreen('trailer');
    playTrailer();
    return;
  }

  if (a === 'quit') {
    startFreeRoam();
    setMode('free');
    return;
  }

  if (a === 'restart') {
    startRace(game.race.event);
    return;
  }

  if (a === 'pause') {
    if (['free', 'race', 'count'].includes(game.mode)) setMode('pause');
    return;
  }

  if (a === 'fix') {
    repairCar();
    toast('Repaired', 1.6);
    setMode(game.race ? 'race' : 'free');
    return;
  }

  if (a.startsWith('map-')) {
    mapAction(a);
    return;
  }

  if (a === 'travel') {
    fastTravel();
    setMode('free');
    return;
  }

  if (a === 'race-here') {
    openRaceSetup(pickedEvent());
    return;
  }

  if (a === 'clip') {
    recordClip();
    return;
  }

  if (a === 'clipx') {
    game.clipStop = true;
    if (!game.clipBusy) setMode('pause');
    return;
  }

  if (a === 'free') {
    if (game.mode === 'pause' && game.race) setMode(game.race.countdown > 0 ? 'count' : 'race');
    else {
      if (game.mode === 'results') {
        startFreeRoam();
      }

      setMode('free');
    }
  } else if (a === 'events') {
    if (game.mode === 'pause' && game.race) {
      startFreeRoam();
      setMode('free');
    } else openScreen('events');
  } else if (['garage', 'settings', 'controls', 'map'].includes(a)) {
    openScreen(a);
    if (a === 'settings') showSettings();
  } else if (a === 'back') {
    setMode(game.mode === 'setup' ? game.setupReturn : game.previousMode);
  } else if (a === 'start') {
    startChosenRace();
  } else if (a === 'again') {
    startRace(game.race.event);
  } else if (a === 'prev' || a === 'next') {
    game.tryingOn = null;
    game.garageIndex = (game.garageIndex + (a === 'next' ? 1 : CARS.length - 1)) % CARS.length;
    showGarage();
  } else if (a === 'pick') {
    const c = CARS[game.garageIndex];
    if (!save.own.includes(c.id)) {
      if (save.cr < c.price) return;
      save.cr -= c.price;
      save.own.push(c.id);
      game.sound.purchase(true);
    }

    save.car = c.id;
    game.tryingOn = null;
    writeSave();
    makePlayer();
    setMode(game.previousMode === 'pause' && game.race ? 'pause' : 'free');
  }
}
