/**
 * Short messages at the bottom of the screen, over the game and every menu.
 */
import { byId, show } from '../core/dom.js';

let timer = 0;

export function toast(text, seconds = 2.4) {
  byId('msg').textContent = text;
  show('msg', 1);
  clearTimeout(timer);
  timer = setTimeout(() => show('msg', 0), seconds * 1000);
}

export function clearToast() {
  clearTimeout(timer);
  show('msg', 0);
}
