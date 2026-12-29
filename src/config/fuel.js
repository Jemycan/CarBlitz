/**
 * Fuel use, prices and where the stations are.
 */
export const FUEL = {
  tank: 60, // litres, unless a car sets its own `tank`
  idle: 0.003, // litres a second with the engine ticking over
  perKilowatt: 0.00021, // litres a second for every kilowatt being used
  nitro: 1.7, // how much thirstier the engine is on nitro
  price: 4, // credits a litre
  fillRate: 9, // litres a second at the pump
  low: 0.15, // share of a tank at which the warning comes on
  reserve: 0.25, // a player with no credits is still given this much
  limpSpeed: 13, // m/s an empty car can still crawl at
};

/** `at` is the preferred place along the road, 0..1. The closest level ground is used. */
export const FUEL_STATIONS = [
  { road: 'highway', at: 0.12, name: 'Grand Tour North' },
  { road: 'highway', at: 0.42, name: 'Grand Tour East' },
  { road: 'highway', at: 0.8, name: 'Grand Tour West' },
  { road: 'ns', at: 0.3, name: 'Meridian Services' },
  { road: 'ew', at: 0.24, name: 'Equator West' },
  { road: 'ew', at: 0.72, name: 'Red Mesa Fuel' },
  { road: 'pass', at: 0.2, name: 'Frostfang Fuel' },
  { road: 'palm', at: 0.8, name: 'Palm Coast Fuel' },
];
