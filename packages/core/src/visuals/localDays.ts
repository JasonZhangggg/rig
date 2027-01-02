// The person's own days: a chat answered by the server runs in another time zone than the PC it's about.

import { viewerOffset, type UtcOffset } from "../insights";

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;

/** Minutes ahead of UTC in a named zone at a moment. The runtime's own zone without a name, or with one it doesn't know. */
export function offsetIn(timeZone: string | undefined): UtcOffset {
  if (!timeZone) return viewerOffset;
  let f: Intl.DateTimeFormat;
  try { f = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }); } catch { return viewerOffset; }
  return (t) => {
    const p = Object.fromEntries(f.formatToParts(t).map((x) => [x.type, Number(x.value)]));
    return Math.round(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) / MIN) - Math.floor(t / MIN);
  };
}

/** When each of the last `n` days starts, oldest first, today being the last. `hour`: the local hour a day starts at. */
export function lastDays(n: number, now: number, timeZone: string | undefined, hour = 0): number[] {
  const offset = offsetIn(timeZone), today = Math.floor((now + offset(now) * MIN) / DAY);
  return Array.from({ length: n }, (_, i) => {
    const wall = (today - n + 1 + i) * DAY + hour * HOUR;
    return wall - offset(wall - offset(wall) * MIN) * MIN;
  });
}
