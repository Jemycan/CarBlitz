/**
 * Island dimensions and driving surfaces.
 */

export const SIZE = 5120;

export const GRID = 1281;

export const CELL = SIZE / (GRID - 1);

export const HALF = SIZE / 2;

export const SURFACE = { ASPHALT: 0, DIRT: 1, GRASS: 2, SAND: 3, SNOW: 4, ROCK: 5, ICE: 6 };

export const SURFACE_INFO = [
  // grip, rolling drag, roughness (m), name
  { mu: 1.0, drag: 0, bump: 0, name: 'Asphalt' },
  { mu: 0.74, drag: 0.25, bump: 0.022, name: 'Dirt' },
  { mu: 0.64, drag: 0.9, bump: 0.035, name: 'Grass' },
  { mu: 0.58, drag: 1.7, bump: 0.03, name: 'Sand' },
  { mu: 0.46, drag: 1.2, bump: 0.03, name: 'Snow' },
  { mu: 0.8, drag: 0.5, bump: 0.05, name: 'Rock' },
  { mu: 0.66, drag: 0.1, bump: 0.004, name: 'Snowy road' },
];

export const CITY = { x: 0, z: 0, r: 330 };

export const KERB_HEIGHT = 0.16;

/** Side of the square around the player in which wheel tracks are kept, metres. */
export const TRACK_AREA = 102.4;
