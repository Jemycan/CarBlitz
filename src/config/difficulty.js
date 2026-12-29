/**
 * Race difficulty. Harder races pay more.
 *
 *   skill    share of their car's limit the rivals drive at
 *   field    how quick their cars are compared with yours
 *   wait     how much a rival eases off for every metre ahead of you (keeps the race close)
 *   chase    how much a rival speeds up for every metre behind you
 *   nitro    whether rivals carry nitro
 *   prize    multiplier on the prize money
 */
export const DIFFICULTIES = {
  easy: {
    name: 'Easy',
    about: 'Slower rivals with no nitro, who wait for you. Normal prize money.',
    skill: 0.8,
    field: 0.93,
    wait: 0.0005,
    chase: 0.00004,
    nitro: false,
    prize: 1,
  },
  normal: {
    name: 'Normal',
    about: 'Cars as quick as yours. Pays 25% more.',
    skill: 0.9,
    field: 1,
    wait: 0.00025,
    chase: 0.00014,
    nitro: true,
    prize: 1.25,
  },
  hard: {
    name: 'Hard',
    about: 'Rivals drive close to the limit and use nitro. Pays 60% more.',
    skill: 0.98,
    field: 1.04,
    wait: 0.00014,
    chase: 0.0002,
    nitro: true,
    prize: 1.6,
  },
  legend: {
    name: 'Legend',
    about: 'Faster cars, no mistakes, no waiting. Pays double.',
    skill: 1.04,
    field: 1.09,
    wait: 0.00004,
    chase: 0.00026,
    nitro: true,
    prize: 2,
  },
};

export const difficultyOf = id => DIFFICULTIES[id] || DIFFICULTIES.normal;
