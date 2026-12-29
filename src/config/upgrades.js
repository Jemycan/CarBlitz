/**
 * Garage catalogue: performance upgrades and cosmetic parts, with prices.
 */

export const UPGRADES = [
  ['engine', 'Engine', 'More power and top speed', 2600],
  ['turbo', 'Turbo', 'Harder pull at speed', 2200],
  ['tyres', 'Tyres', 'More grip everywhere', 1800],
  ['brakes', 'Brakes', 'Shorter stops', 1200],
  ['susp', 'Suspension', 'Flatter and lower in corners', 1500],
  ['weight', 'Weight', 'Lighter body, quicker to turn', 2000],
  ['nitro', 'Nitro', 'Longer, stronger boost', 1600],
  ['armor', 'Bodywork', 'Takes harder knocks', 1100],
];

export const upgradeCost = (c, k, lv) =>
  Math.round((UPGRADES.find(u => u[0] === k)[3] * (1 + lv * 0.9) * (1 + c.hp / 1400)) / 50) * 50;

// each choice: [label, price]
export const LOOKS = {
  wing: [
    'Rear wing',
    [
      ['Standard', 0],
      ['None', 0],
      ['Lip', 600],
      ['Street', 1200],
      ['Race', 2400],
    ],
  ],
  rims: [
    'Wheels',
    [
      ['Standard', 0],
      ['Twin five', 800],
      ['Seven spoke', 900],
      ['Five spoke', 900],
      ['Ten spoke', 1100],
      ['Off-road', 1100],
      ['Nine spoke', 1500],
    ],
  ],
  rimc: [
    'Wheel colour',
    [
      ['Standard', 0],
      ['Black', 300],
      ['White', 300],
      ['Gold', 500],
      ['Bronze', 500],
      ['Red', 400],
    ],
  ],
  fin: [
    'Paint finish',
    [
      ['Gloss', 0],
      ['Metallic', 700],
      ['Matte', 900],
      ['Chrome', 3000],
      ['Pearl', 1800],
    ],
  ],
  liv: [
    'Livery',
    [
      ['None', 0],
      ['Centre stripes', 500],
      ['Side stripe', 500],
      ['Two tone', 900],
      ['Camo', 1400],
    ],
  ],
  tint: [
    'Window tint',
    [
      ['Standard', 0],
      ['Light', 200],
      ['Limo', 400],
    ],
  ],
  ride: [
    'Ride height',
    [
      ['Standard', 0],
      ['Lowered', 700],
      ['Slammed', 1100],
      ['Raised', 700],
    ],
  ],
  glow: [
    'Underglow',
    [
      ['Off', 0],
      ['Pink', 900],
      ['Blue', 900],
      ['Green', 900],
      ['Violet', 900],
      ['White', 900],
    ],
  ],
};
