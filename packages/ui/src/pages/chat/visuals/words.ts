import type { CSSProperties } from "react";
import type { Span } from "@rig/core";
import { dateText } from "../../../dateText";
import { timeRange } from "../../games/words";

const DAY = 864e5;
const dayStart = (t: number) => new Date(t).setHours(0, 0, 0, 0);
export const clock = (t: number) => dateText(t, { hour: "numeric", minute: "2-digit" });

/** "Today", "Yesterday" or "Wed, Dec 30". */
export function dayName(t: number, now = Date.now()): string {
  const ago = Math.round((dayStart(now) - dayStart(t)) / DAY);
  return ago === 0 ? "Today" : ago === 1 ? "Yesterday" : dateText(t, { weekday: "short", month: "short", day: "numeric" });
}

/** When something is from: "Yesterday, 8:10 – 9:55 PM", a whole day by its name, or its days when it runs over more than a night. */
export function when(s: Span, now = Date.now()): string {
  const long = s.to - s.from > 20 * 36e5;
  if (long && s.from === dayStart(s.from) && s.to <= dayStart(s.from + 1.1 * DAY)) return dayName(s.from, now);
  if (s.to - s.from > 1.5 * DAY) {
    const end = dayName(s.to, now);
    return `${dateText(s.from, { month: "short", day: "numeric" })} to ${/^(Today|Yesterday)$/.test(end) ? end.toLowerCase() : dateText(s.to, { month: "short", day: "numeric" })}`;
  }
  if (long) return `${dayName(s.from, now)}, ${clock(s.from)} to ${dayName(s.to, now).replace(/^(Today|Yesterday)$/, (d) => d.toLowerCase())}, ${clock(s.to)}`;
  return `${dayName(s.from, now)}, ${timeRange(s.from, s.to)}`;
}

/** How much of its track a bar fills, as the custom property the stylesheet reads. Never past the end. */
export const share = (v: number, of: number) => ({ "--w": `${of > 0 ? Math.min(100, Math.max(0, (v / of) * 100)).toFixed(1) : 0}%` }) as CSSProperties;
