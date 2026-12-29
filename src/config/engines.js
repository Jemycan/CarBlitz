/**
 * What each car sounds like, as facts about its engine. audio/engine.js builds the note from them.
 *
 *   layout   cylinders and firing rhythm, a key of LAYOUTS
 *   idle     revs per minute at rest, and `redline` at the limiter
 *   pipe     length of the exhaust in metres: longer is deeper
 *   open     how little the silencer takes away, 0 (limousine) .. 1 (straight pipes)
 *   turbo    how much the turbo whistles, 0..1
 *   crackle  how readily it pops when the throttle closes, 0..1
 *   blower   a supercharger's whine, 0..1
 *   diesel   clatters
 *   motor    electric: pole pairs, which set the pitch of the whine
 */

/** Crank angles (720 = one full cycle) at which the cylinders of each exhaust bank fire. */
const evenly = (cylinders, from = 0) =>
  Array.from({ length: cylinders }, (_, i) => from + (i * 720) / cylinders);

export const LAYOUTS = {
  inline4: [evenly(4)],
  boxer4: [
    [0, 360],
    [180, 540],
  ], // unequal pipes: the off-beat rally rumble
  inline6: [evenly(6)],
  v6: [evenly(3), evenly(3, 120)],
  flat6: [evenly(3), evenly(3, 120)],
  v8cross: [
    [0, 270, 450, 540],
    [90, 180, 360, 630],
  ], // the uneven banks that make a big V8 burble
  v8flat: [evenly(4), evenly(4, 90)],
  v10: [evenly(5), evenly(5, 72)],
  v12: [evenly(6), evenly(6, 60)],
  w16: [evenly(8), evenly(8, 45)],
};

export const ENGINES = {
  vortex: { layout: 'v10', idle: 950, redline: 8700, pipe: 1.9, open: 0.75, crackle: 0.5 },
  kaiju: { layout: 'boxer4', idle: 900, redline: 7200, pipe: 2.6, open: 0.65, turbo: 1, crackle: 1 },
  ronin: { layout: 'v6', idle: 850, redline: 7100, pipe: 2.5, open: 0.6, turbo: 1, crackle: 0.8 },
  comet: { layout: 'flat6', idle: 900, redline: 8900, pipe: 1.7, open: 0.7, crackle: 0.5 },
  brawler: { layout: 'v8cross', idle: 720, redline: 6400, pipe: 3.1, open: 0.75, blower: 0.7, crackle: 0.7 },
  baron: { layout: 'v12', idle: 620, redline: 6200, pipe: 3.4, open: 0.15, crackle: 0 },
  nomad: { layout: 'v8cross', idle: 650, redline: 5200, pipe: 3.4, open: 0.25, crackle: 0.1 },
  tundra: { layout: 'v8cross', idle: 680, redline: 6000, pipe: 3.2, open: 0.55, turbo: 0.7, crackle: 0.5 },
  seraph: { layout: 'v12', idle: 1000, redline: 9200, pipe: 1.6, open: 0.9, crackle: 0.7 },
  pocket: { layout: 'inline4', idle: 850, redline: 6900, pipe: 2.7, open: 0.4, crackle: 0.5 },
  drifter: { layout: 'inline6', idle: 850, redline: 7300, pipe: 2.8, open: 0.75, turbo: 1, crackle: 1 },
  roadster: { layout: 'inline4', idle: 950, redline: 8200, pipe: 2, open: 0.6, crackle: 0.6 },
  classic: { layout: 'v12', idle: 800, redline: 6900, pipe: 2.6, open: 0.7, crackle: 0.6 },
  estate: { layout: 'v8cross', idle: 700, redline: 6600, pipe: 3, open: 0.5, turbo: 0.8, crackle: 0.6 },
  dune: { layout: 'v8cross', idle: 850, redline: 7000, pipe: 2, open: 1, crackle: 1 },
  volt: { motor: 4, redline: 15000 },
  apexlm: { layout: 'v8flat', idle: 1300, redline: 8300, pipe: 1.5, open: 0.9, turbo: 0.8, crackle: 0.8 },
  halo: { motor: 5, redline: 19000 },
  tempest: { layout: 'v8flat', idle: 1000, redline: 8300, pipe: 1.7, open: 0.85, turbo: 1, crackle: 1 },
  meridian: { layout: 'w16', idle: 750, redline: 6900, pipe: 2.6, open: 0.55, turbo: 1, crackle: 0.6 },
  car: { layout: 'inline4', idle: 780, redline: 6000, pipe: 3.2, open: 0.1 },
  bus: { layout: 'inline6', idle: 600, redline: 2500, pipe: 3.6, open: 0.25, diesel: 1 },
};

export const engineOf = id => ENGINES[id] || ENGINES.vortex;
