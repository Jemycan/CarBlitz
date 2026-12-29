/**
 * What can be chosen before a race. Each choice is [value, label]; `null` leaves the world as it is.
 */
import { weatherChoices } from './weather.js';

export const RACE_WEATHER = [[null, 'Now'], ...weatherChoices()];

export const RACE_HOURS = [
  [null, 'Now'],
  [7.2, 'Dawn'],
  [13, 'Day'],
  [18.4, 'Dusk'],
  [22, 'Night'],
];

export const RACE_LAPS = [1, 2, 3, 5];
