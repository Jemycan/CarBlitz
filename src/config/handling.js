/**
 * How each type of car behaves on the road. 1 is an ordinary car.
 *
 *   turn     how quickly the wheels and the car answer the steering
 *   reach    how much grip a full turn of the wheel asks for
 *   balance  above 0 the nose runs wide at the limit, below 0 the tail steps out
 *   roll     how far the body leans, dives and squats
 *   bounce   how long the springs take to settle after a bump
 *   drift    how easily a slide is started and held
 *   punch    extra pull from low revs
 *   wet      share of dry grip that is left on a soaked road
 *   spin     how much the driven wheels may spin when power is used in a bend, 0..1.
 *            Lower also catches a slide sooner
 *   float    m/s at which the tyres start to ride up on standing water
 */
const STYLES = {
  road: { label: 'Easy, forgiving', turn: 1, reach: 1, balance: 0.02, roll: 1, bounce: 1, drift: 1, punch: 0, spin: 0.6, wet: 0.74, float: 18 }, // prettier-ignore
  supercar: { label: 'Sharp, planted, quick to react', turn: 1.14, reach: 1.05, balance: 0.01, roll: 0.7, bounce: 0.8, drift: 0.95, punch: 0, spin: 1, wet: 0.73, float: 15 }, // prettier-ignore
  sports: { label: 'Sharp, engine in the back, lively on the throttle', turn: 1.16, reach: 1.05, balance: 0.012, roll: 0.75, bounce: 0.8, drift: 1, punch: 0, spin: 0.35, wet: 0.75, float: 15 }, // prettier-ignore
  hypercar: { label: 'Glued to a dry road, nervous in rain', turn: 1.22, reach: 1.08, balance: 0, roll: 0.5, bounce: 0.7, drift: 0.8, punch: 0, spin: 0.8, wet: 0.68, float: 14 }, // prettier-ignore
  racer: { label: 'Huge dry grip on slick tyres, terrible in rain', turn: 1.34, reach: 1.12, balance: 0.015, roll: 0.3, bounce: 0.6, drift: 0.65, punch: 0, spin: 0.2, wet: 0.62, float: 12 }, // prettier-ignore
  lightweight: { label: 'Darts into corners, easily unsettled', turn: 1.36, reach: 1.08, balance: -0.005, roll: 0.95, bounce: 0.95, drift: 1.1, punch: 0, spin: 0.25, wet: 0.75, float: 15 }, // prettier-ignore
  hatch: { label: 'Nimble, pulls wide under power', turn: 1.26, reach: 1, balance: 0.045, roll: 1.2, bounce: 1, drift: 0.7, punch: 0.1, spin: 1, wet: 0.77, float: 18 }, // prettier-ignore
  rally: { label: 'Sure-footed in rain, mud and snow', turn: 1.16, reach: 1.05, balance: 0, roll: 1.15, bounce: 1.05, drift: 1.15, punch: 0.1, spin: 1, wet: 0.87, float: 23 }, // prettier-ignore
  drift: { label: 'Tail-happy, holds long slides', turn: 1.22, reach: 1.12, balance: -0.04, roll: 1.05, bounce: 0.9, drift: 1.35, punch: 0.1, spin: 0.45, wet: 0.73, float: 16 }, // prettier-ignore
  muscle: { label: 'Heavy nose, big torque, loves wheelspin', turn: 0.94, reach: 0.95, balance: -0.015, roll: 1.4, bounce: 1.3, drift: 1.25, punch: 0.45, spin: 0.25, wet: 0.69, float: 16 }, // prettier-ignore
  classic: { label: 'Soft and lively on narrow tyres', turn: 0.98, reach: 1.05, balance: -0.012, roll: 1.5, bounce: 1.4, drift: 1.2, punch: 0.1, spin: 0.3, wet: 0.69, float: 20 }, // prettier-ignore
  saloon: { label: 'Heavy, smooth and stable', turn: 0.94, reach: 0.97, balance: 0.035, roll: 1.25, bounce: 1.1, drift: 0.85, punch: 0.15, spin: 1, wet: 0.8, float: 20 }, // prettier-ignore
  electric: { label: 'Instant pull, low and heavy', turn: 0.98, reach: 1, balance: 0.02, roll: 0.75, bounce: 0.85, drift: 0.85, punch: 0.6, spin: 1, wet: 0.75, float: 18 }, // prettier-ignore
  truck: { label: 'Slow to turn, leans a lot, shrugs off mud', turn: 0.82, reach: 0.95, balance: 0.04, roll: 1.9, bounce: 1.5, drift: 0.9, punch: 0.25, spin: 1, wet: 0.83, float: 26 }, // prettier-ignore
};

const STYLE_OF = {
  vortex: 'supercar',
  comet: 'sports',
  seraph: 'hypercar',
  tempest: 'hypercar',
  meridian: 'hypercar',
  halo: 'electric',
  volt: 'electric',
  apexlm: 'racer',
  roadster: 'lightweight',
  pocket: 'hatch',
  kaiju: 'rally',
  ronin: 'drift',
  drifter: 'drift',
  brawler: 'muscle',
  classic: 'classic',
  baron: 'saloon',
  estate: 'saloon',
  nomad: 'truck',
  tundra: 'truck',
  dune: 'truck',
};

export const handlingOf = car => STYLES[STYLE_OF[car.id]] || STYLES.road;
