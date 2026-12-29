/**
 * Traffic light timing.
 */

export const signalState = (axis, t) => {
  const q = (axis ? t + 14 : t) % 28;
  return q < 10 ? 2 : q < 12.5 ? 1 : 0;
};
