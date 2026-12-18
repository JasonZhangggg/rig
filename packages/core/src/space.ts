/**
 * Space on a drive the way File Explorer writes it. Windows counts a gigabyte as 1024³ bytes and a terabyte as
 * 1024 of those, so a drive sold as 2 TB shows 1.8 TB, and free space reads the same here as in Windows.
 * Volume sizes, free space and folder sizes from the helper are already in these units.
 */
export function spaceText(gb: number): string {
  // Like File Explorer, no number past 999: 1,000 GB and up are terabytes.
  if (gb >= 1000) return gb < 1024 ? `${(gb / 1024).toFixed(2)} TB` : `${(Math.round((gb / 1024) * 10) / 10).toFixed(1)} TB`;
  if (gb < 10) return `${(Math.round(gb * 10) / 10).toLocaleString("en-US")} GB`;
  return `${Math.round(gb).toLocaleString("en-US")} GB`;
}

/** A whole drive's size in File Explorer's units. Windows reports a disk's size in gigabytes of 10⁹ bytes, the size on its box. */
export const diskSpaceGb = (soldGb: number): number => (soldGb * 1e9) / 1024 ** 3;
