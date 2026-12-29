/**
 * Race events and the rivals who enter them. To add a race, add an entry.
 *
 *   road     id from config/roads.js. A loop is raced in laps, an open road as a sprint
 *   laps     ignored for sprints
 *   title    shown on the start banner
 */
export const EVENTS = [
  { road: 'circuit', laps: 2, type: 'Circuit race', title: 'SILVERLAKE CIRCUIT', colour: '#c8102e' },
  { road: 'city', laps: 3, type: 'Street race', title: 'DOWNTOWN RING', colour: '#1238ff' },
  { road: 'rally', laps: 1, type: 'Desert rally', title: 'RED MESA RALLY', colour: '#c8500f' },
  { road: 'pass', laps: 1, type: 'Snowy mountain road', title: 'FROSTFANG PASS', colour: '#0e7fb8' },
  { road: 'canyon', laps: 1, type: 'Forest rally', title: 'TIMBER RIDGE', colour: '#16703a' },
  { road: 'highway', laps: 1, type: 'Whole-island endurance', title: 'ISLAND GRAND TOUR', colour: '#8a2ad1' },
  { road: 'bowl', laps: 3, type: 'Off-road scramble', title: 'DUST BOWL', colour: '#a8741a' },
  { road: 'switchback', type: 'Hill climb', title: 'SWITCHBACK HILL', colour: '#3b6e2e' },
  { road: 'palm', type: 'Coast sprint', title: 'PALM COAST SPRINT', colour: '#0a8f7c' },
  { road: 'skyline', type: 'Alpine sprint', title: 'SKYLINE DRIVE', colour: '#3f6fb5' },
  { road: 'dunes', type: 'Off-road raid', title: 'DUNE SEA RAID', colour: '#b5532a' },
  { road: 'runway', type: 'Drag race', title: 'AIRFIELD DRAG', colour: '#444b57' },
];

export const RIVAL_NAMES = ['Mika', 'Dede', 'Juno', 'Tariq', 'Sol', 'Wren', 'Kaz'];

/** Samples kept clear at each end of a sprint, for the grid and for stopping. */
const RUN_UP = 24;
const RUN_OFF = 24;

/** Where an event starts, and how many centreline samples long it is. */
export function courseOf(event, road) {
  if (road.closed) return { start: 0, length: road.n * event.laps };
  return { start: RUN_UP, length: road.n - RUN_UP - RUN_OFF };
}
