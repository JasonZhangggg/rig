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

/** When something is from: "Yesterday, 8:10 – 9:55 PM", or its days when it runs over more than a night. */
export function when(s: Span, now = Date.now()): string {
  if (s.to - s.from > 1.5 * DAY) return `${dateText(s.from, { month: "short", day: "numeric" })} to ${dayStart(s.to) === dayStart(now) ? "today" : dateText(s.to, { month: "short", day: "numeric" })}`;
  return `${dayName(s.from, now)}, ${timeRange(s.from, s.to)}`;
}

/** How much of its track a bar fills, as the custom property the stylesheet reads. Never past the end. */
export const share = (v: number, of: number) => ({ "--w": `${of > 0 ? Math.min(100, Math.max(0, (v / of) * 100)).toFixed(1) : 0}%` }) as CSSProperties;
