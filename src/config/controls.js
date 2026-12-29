/**
 * Every control, grouped as the controls screen shows them. The keys themselves are read in game/input.js.
 * Each row is [keyboard keys, gamepad button, what it does].
 */
export const CONTROLS = [
  {
    title: 'Driving',
    rows: [
      ['W / ↑', 'RT', 'Accelerate'],
      ['S / ↓', 'LT', 'Brake, then reverse'],
      ['A D / ← →', 'Left stick', 'Steer'],
      ['Space', 'A', 'Handbrake. Hold it into a sharp turn to drift, then hold the gas'],
      ['Shift', 'B', 'Nitro'],
      ['R', 'X', 'Hold to rewind time'],
      ['T', '', 'Repair and go back to the road'],
    ],
  },
  {
    title: 'Car',
    rows: [
      ['L', '', 'Headlights'],
      ['H', '', 'Horn. Cars make room and people hurry out of the way'],
      ['C', 'Y', 'Change camera: near, medium, far, first person, cinematic'],
      ['B', '', 'Look behind'],
      ['Drag mouse', 'Right stick', 'Look around'],
      ['Stop at a pump', '', 'Fill up with fuel'],
    ],
  },
  {
    title: 'Island',
    rows: [
      ['M', 'Back', 'Map. Click anywhere for a route, or fast travel'],
      ['Enter', '', 'Start the race you are parked at'],
      ['V', '', 'Save a replay clip of the last few seconds'],
      ['Esc', 'Start', 'Pause: garage, races, settings, main menu'],
      ['K / Tab', 'D-pad up', 'Show or hide these controls'],
    ],
  },
];
