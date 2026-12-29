/**
 * One number for how quick a car is, so races can be filled with fair rivals.
 */
import { tuneSpec } from './tuning.js';

const PERFORMANCE_PARTS = ['engine', 'turbo', 'tyres', 'brakes', 'susp', 'weight', 'nitro'];

/** About 500 for a hot hatch, 1000 for a hypercar. Upgrades count. */
export function performanceIndex(spec, offRoad = false) {
  const power = spec.hp / spec.mass; // hp per kg
  const grip = spec.grip * (offRoad ? spec.loose || 1 : 1);
  return Math.round(260 * Math.pow(power / 0.4, 0.55) + 230 * (spec.top / 85) + 330 * (grip / 1.1) ** 2);
}

/** The same car with every performance part at `level` 0..3. */
export const withUpgrades = (car, level, looks) =>
  tuneSpec(car, Object.fromEntries(PERFORMANCE_PARTS.map(part => [part, level])), looks);

/** Picks `count` cars, upgraded as needed, whose pace is closest to `target`. */
export function matchRivals(cars, target, count, offRoad) {
  const options = [];
  for (const car of cars) {
    if (offRoad && !(car.loose > 1)) continue;
    for (const level of [0, 1, 2, 3]) {
      const score = Math.abs(performanceIndex(withUpgrades(car, level), offRoad) - target);
      options.push({ car, level, score });
    }
  }
  options.sort((a, b) => a.score - b.score);
  const picked = [];
  const timesUsed = new Map();
  // spread the grid over different models first, then allow repeats
  for (let limit = 1; picked.length < count; limit++) {
    for (const option of options) {
      if (picked.length === count) break;
      if (picked.includes(option) || (timesUsed.get(option.car) || 0) >= limit) continue;
      timesUsed.set(option.car, (timesUsed.get(option.car) || 0) + 1);
      picked.push(option);
    }
  }
  return picked;
}
