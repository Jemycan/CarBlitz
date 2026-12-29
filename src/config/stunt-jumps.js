/**
 * Stunt jumps. Each ramp stands beside its road, a wheel's width from the edge, so it can be taken in
 * a race as well as when exploring. To add one, add a line; the exact spot is worked out from the land.
 *
 *   road     id from config/roads.js
 *   at       roughly where, as a share of the road's length
 *   size     key of RAMP_SIZES
 */
export const STUNT_JUMPS = [
  { road: 'highway', at: 0.08, size: 'big', name: 'Southern Send-off' },
  { road: 'highway', at: 0.3, size: 'big', name: 'Coastline Leap' },
  { road: 'highway', at: 0.62, size: 'big', name: 'Grand Tour Gap' },
  { road: 'highway', at: 0.88, size: 'big', name: 'Lighthouse Launch' },
  { road: 'circuit', at: 0.45, size: 'small', name: 'Silverlake Hop' },
  { road: 'runway', at: 0.4, size: 'huge', name: 'Cleared for Take-off' },
  { road: 'pass', at: 0.3, size: 'small', name: 'Frostfang Flight' },
  { road: 'pass', at: 0.7, size: 'small', name: 'Avalanche Alley' },
  { road: 'skyline', at: 0.35, size: 'small', name: 'Skyline Drop' },
  { road: 'switchback', at: 0.5, size: 'small', name: 'Hairpin Hurdle' },
  { road: 'palm', at: 0.35, size: 'big', name: 'Palm Reader' },
  { road: 'palm', at: 0.75, size: 'small', name: 'Beach Bounce' },
  { road: 'rally', at: 0.15, size: 'small', name: 'Red Mesa Rise' },
  { road: 'rally', at: 0.5, size: 'big', name: 'Dust Devil' },
  { road: 'rally', at: 0.8, size: 'small', name: 'Cactus Jack' },
  { road: 'canyon', at: 0.25, size: 'small', name: 'Timber Toss' },
  { road: 'canyon', at: 0.7, size: 'big', name: 'Treetop Express' },
  { road: 'dunes', at: 0.3, size: 'big', name: 'Camel Hump' },
  { road: 'dunes', at: 0.7, size: 'huge', name: 'Sea of Air' },
  { road: 'scorpion', at: 0.5, size: 'small', name: 'Scorpion Sting' },
  { road: 'jungle', at: 0.5, size: 'small', name: 'Vine Swinger' },
  { road: 'frontier', at: 0.5, size: 'big', name: 'Frontier Flyer' },
  { road: 'orchard', at: 0.5, size: 'small', name: 'Apple Cart' },
];

/** Metres: width, length and height of the ramp, and how far a car must fly to complete the jump. */
export const RAMP_SIZES = {
  small: { w: 6, l: 12, h: 2.3, target: 30 },
  big: { w: 6.6, l: 17, h: 3.6, target: 60 },
  huge: { w: 8, l: 25, h: 5.6, target: 95 },
};
