/**
 * Everything that pays credits. Raise or lower the numbers here to change how fast players earn.
 */
export const REWARDS = {
  startingCredits: 15000,
  racePrizes: [14000, 10500, 8500, 7000, 5500, 4500, 3800, 3200], // by place, for a full-length race
  fullLength: 6, // kilometres
  shortest: 0.55, // least share of the prize, for short races
  firstWin: 10000, // once for every event
  checkpoint: 150,
  perKilometre: 200, // just for driving around
  perSkillPoint: 0.8,
  cashCase: 3000,
  allCashCases: 100000,
  stuntJump: { first: 4000, again: 400, trickBonus: 1000, all: 100000 },
  speedCamera: { base: 1200, perMetrePerSecond: 90 }, // for a new best at that camera
};
