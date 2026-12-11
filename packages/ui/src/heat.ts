/**
 * How near a part runs to the temperature where it slows itself down, from 0 (cool) to 1 (at its limit). Heat is read
 * against each part's own limit, so 49° on a graphics card that slows at 88° is cool: up to 60% of the limit is cool,
 * and 95% and over is as hot as it gets. A part with no known limit is read against 90°.
 */
export function heatLevel(temp: number, limit?: number) {
  return Math.min(1, Math.max(0, (temp / (limit || 90) - 0.6) / 0.35));
}
