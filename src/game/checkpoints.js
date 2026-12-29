/**
 * Splits a race into stages. Nothing marks them on the road; passing one pays a little, and the share
 * of them passed is shown as progress.
 */
import { REWARDS } from '../config/rewards.js';
import { save, writeSave } from '../core/save.js';
import { game } from './state.js';

const SPACING = 300; // metres between checkpoints, roughly

/** Distance of every checkpoint from the start, in road samples. The last is the finish. */
export function placeCheckpoints(road, length) {
  const count = Math.max(4, Math.round((length * road.step) / SPACING));
  return Array.from({ length: count }, (_, i) => Math.round(((i + 1) * length) / count));
}

/** Checkpoints passed so far. Worked out from distance, so rewinding needs no special care. */
const checkpointsPassed = race => {
  const n = race.checkpoints.findIndex(at => at > game.player.progress);
  return n < 0 ? race.checkpoints.length : n;
};

export function updateCheckpoints() {
  const { race } = game;
  if (!race || race.done || game.mode !== 'race') return;
  const passed = checkpointsPassed(race);
  const paidFor = race.stagesPaid || 0;
  if (passed <= paidFor) return;
  race.stagesPaid = passed;
  if (passed === race.checkpoints.length) return; // the prize covers the last one
  const money = REWARDS.checkpoint * (passed - paidFor);
  save.cr += money;
  race.checkpointMoney = (race.checkpointMoney || 0) + money;
  writeSave();
}

/** Share of the race driven, 0..1. */
export const raceProgress = race => Math.min(1, Math.max(0, game.player.progress / race.length));
