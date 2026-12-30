/**
 * The trailer on the main menu. The video is a file of its own, fetched only when someone presses play,
 * so it never slows the game's loading. The game stands still and silent while it runs.
 */
import { byId } from '../core/dom.js';
import { game } from '../game/state.js';

const FILE = 'carblitz-trailer.mp4';

const video = () => byId('trv');

export function bindTrailer(close) {
  video().addEventListener('ended', close);
}

export function playTrailer() {
  const player = video();
  if (!player.getAttribute('src')) player.src = FILE;
  player.volume = Math.min(1, game.sound.vol);
  player.currentTime = 0;
  game.sound.sleep(true);
  player.play().catch(() => {}); // refused by the browser: its own play button is there
}

export function stopTrailer() {
  video().pause();
  game.sound.sleep(false);
}
