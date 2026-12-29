/**
 * Speeds and distances in the units the player chose.
 */
import { save } from '../core/save.js';

export const speedUnit = () => (save.unit === 'mph' ? 2.23694 : 3.6);

/** "1.4 miles" or "850 m". `short` keeps to feet and metres, for jumps. */
export function distanceText(metres, short) {
  if (save.unit === 'mph') {
    const feet = metres * 3.2808;
    if (short) return `${Math.round(feet)} ft`;
    return feet < 1000 ? `${Math.round(feet / 50) * 50} ft` : `${(metres / 1609.34).toFixed(1)} mi`;
  }
  if (short) return `${Math.round(metres)} m`;
  return metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`;
}
