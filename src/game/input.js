/**
 * Keyboard, mouse, touch and gamepad input.
 */
import { CAMERAS, cameraOf } from '../config/cameras.js';
import { byId, show } from '../core/dom.js';
import { clamp } from '../core/math.js';
import { save, writeSave } from '../core/save.js';
import { toast } from '../ui/toast.js';
import { cutCamera } from './camera.js';
import { openScreen, runAction, setMode } from './modes.js';
import { resetCar } from './player.js';
import { nearEvent } from './race.js';
import { openRaceSetup } from '../ui/race-menu.js';
import { easeSteering } from './steering.js';
import { game } from './state.js';

// input
export function bindInput() {
  const G = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'];
  addEventListener('keydown', e => {
    if (/SELECT|INPUT/.test(e.target.tagName) && e.code !== 'Escape') return;
    if (G.includes(e.code) && ['free', 'race', 'count', 'controls'].includes(game.mode)) e.preventDefault();
    if (e.repeat) return;
    game.keys[e.code] = 1;
    handleKey(e.code);
  });
  addEventListener('keyup', e => (game.keys[e.code] = 0));
  addEventListener('blur', () => {
    game.keys = {};
  });
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a) {
      game.sound.start();
      game.sound.click();
      runAction(a);
    }
  });
  // browsers keep a page silent until the player does something
  for (const kind of ['pointerdown', 'pointerup', 'keydown']) {
    addEventListener(kind, () => game.sound.running || game.sound.start(), { capture: true });
  }
  document.addEventListener('visibilitychange', () => {
    if (game.mode !== 'trailer') game.sound.sleep(document.hidden);
  });
  document.addEventListener('pointerover', e => {
    const b = e.target.closest?.('[data-a]');
    if (b && !b.contains(e.relatedTarget)) game.sound.hover();
  });
  document.querySelectorAll('#touch button').forEach(b => {
    b.onpointerdown = e => {
      e.preventDefault();
      game.keys[b.dataset.k] = 1;
    };

    b.onpointerup = b.onpointercancel = b.onpointerleave = () => (game.keys[b.dataset.k] = 0);
  });
  // a pinch on the trackpad would magnify the page itself
  addEventListener('wheel', e => e.ctrlKey && e.preventDefault(), { passive: false });
  addEventListener('gesturestart', e => e.preventDefault());
  if (matchMedia('(pointer:coarse)').matches) show('touch', 1);
  let dn = false;
  byId('gl').addEventListener('pointerdown', e => {
    dn = true;
    byId('gl').setPointerCapture(e.pointerId);
  });
  byId('gl').addEventListener('pointerup', () => (dn = false));
  byId('gl').addEventListener('pointermove', e => {
    if (!dn) return;
    game.orbit.a -= e.movementX * 0.006;
    game.orbit.e = clamp(game.orbit.e + e.movementY * 0.004, -0.05, 1.3);
    game.orbit.t = 1.6;
  });
}

function handleKey(c) {
  const g = game.mode === 'free' || game.mode === 'race' || game.mode === 'count';
  if (c === 'KeyK' || c === 'Tab') {
    if (game.mode === 'controls') runAction('back');
    else if (g || game.mode === 'pause') openScreen('controls');
    return;
  }

  if (c === 'KeyM' && game.mode === 'map') {
    runAction('back');
    return;
  }

  if (c === 'Escape') {
    if (g) {
      setMode('pause');
    } else if (game.mode === 'pause') runAction('free');
    else if (game.mode !== 'title' && game.mode !== 'results') runAction('back');
    return;
  }

  if (game.mode === 'garage' && (c === 'ArrowLeft' || c === 'ArrowRight')) {
    runAction(c === 'ArrowLeft' ? 'prev' : 'next');
    return;
  }

  if (!g) return;
  if (c === 'KeyC') nextCamera();
  if (c === 'KeyH') {
    game.sound.playerHorn();
    game.traffic.hearHorn(game.player.v);
  }
  if (c === 'KeyV') {
    runAction('clip');
    return;
  }

  if (c === 'KeyL') game.headlights = game.headlights === 1 ? 0 : 1;
  if (c === 'KeyM') openScreen('map');
  if (c === 'KeyT' && game.mode !== 'count') resetCar();
  if (c === 'Enter' && game.mode === 'free') {
    const e = nearEvent();
    if (e) openRaceSetup(e);
  }
}

function nextCamera() {
  const next = CAMERAS[(CAMERAS.indexOf(cameraOf(save.camera)) + 1) % CAMERAS.length];
  save.camera = next.id;
  writeSave();
  cutCamera();
  toast(next.name, 1.2);
}

const padState = {};

export function readInput(dt) {
  const I = game.player.v.in;
  const k = (...a) => (a.some(c => game.keys[c]) ? 1 : 0);

  let t = k('KeyW', 'ArrowUp');
  let b = k('KeyS', 'ArrowDown');
  let s = k('KeyA', 'ArrowLeft') - k('KeyD', 'ArrowRight');
  let h = k('Space');
  let n = k('ShiftLeft', 'ShiftRight');
  let rw = k('KeyR');
  const gp = navigator.getGamepads?.()[0] || [...(navigator.getGamepads?.() || [])].find(Boolean);
  if (gp) {
    const x = gp.axes[0] || 0;
    const B = i => gp.buttons[i]?.value || 0;

    if (Math.abs(x) > 0.1) s = -Math.sign(x) * Math.pow((Math.abs(x) - 0.1) / 0.9, 1.5);
    t = Math.max(t, B(7));
    b = Math.max(b, B(6));
    h = Math.max(h, B(0));
    n = Math.max(n, B(1));
    rw = Math.max(rw, B(2));
    for (const [i, c] of [
      [3, 'KeyC'],
      [9, 'Escape'],
      [8, 'KeyM'],
      [12, 'KeyK'],
    ]) {
      const d = B(i) > 0.5;
      if (d && !padState[i]) handleKey(c);
      padState[i] = d;
    }

    if (Math.abs(gp.axes[2]) > 0.2) {
      game.orbit.a -= gp.axes[2] * dt * 3;
      game.orbit.t = 1;
    }
  }

  I.t = t;
  I.b = b;
  I.s = Math.abs(s) === 1 || (s === 0 && !gp) ? easeSteering(I.s, s, game.player.v, dt) : s;
  I.h = h > 0.5 ? 1 : 0;
  I.n = n > 0.5 ? 1 : 0;
  return rw > 0.5;
}
