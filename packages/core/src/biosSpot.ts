// The board's BIOS tab, beyond the version: how old the BIOS is, and where its own controls are on the board.
import type { BiosSpots, BoardShape } from "./build";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export interface BiosSpot {
  /** A line to show only when the BIOS is old enough that a newer one is likely out. */
  age?: string;
  flash?: NonNullable<BiosSpots["flash"]>;
  clear?: NonNullable<BiosSpots["clear"]>;
}

/** Months between a BIOS date as Windows gives it ("Mar 2026", "Mar 4, 2026") and now, or undefined when it can't be read. */
export function biosMonths(date: string | undefined, now: Date): number | undefined {
  const m = date?.match(/\b([A-Z][a-z]{2})[a-z]*\.?\s+(?:\d{1,2},\s+)?(\d{4})\b/);
  const i = m ? MONTHS.indexOf(m[1]) : -1;
  if (!m || i < 0) return undefined;
  const months = (now.getFullYear() - Number(m[2])) * 12 + now.getMonth() - i;
  return months >= 0 ? months : undefined;
}

/**
 * What the BIOS tab adds under the version. A BIOS a year old or more gets one calm line, since makers keep adding
 * fixes and support for newer processors; a newer one says nothing. The controls come from Rig's record of the board.
 */
export function biosSpot(board: BoardShape, date: string | undefined, now = new Date()): BiosSpot {
  const months = biosMonths(date, now);
  let age: string | undefined;
  if (months !== undefined && months >= 12) {
    const m = date!.match(/\b([A-Z][a-z]{2})/)!;
    const year = date!.match(/\d{4}/)![0];
    const years = Math.floor(months / 12);
    age = `It's from ${LONG[MONTHS.indexOf(m[1])]} ${year}, over ${years === 1 ? "a year" : `${years} years`} ago. Board makers keep adding fixes and support for newer processors, so a newer one is likely out.`;
  }
  return { ...(age ? { age } : {}), ...(board.bios?.flash ? { flash: board.bios.flash } : {}), ...(board.bios?.clear ? { clear: board.bios.clear } : {}) };
}
