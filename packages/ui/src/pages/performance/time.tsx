// The one time choice every Performance page shares: now, or a stretch of the past. It carries over from one part to the next.
import { arrowKeys } from "../../components/modal";

/**
 * How far back. Now (the last 5 minutes) and the hour are the live readings, the rest what Rig logged. A stretch is the
 * exact one an answer in Ask cited.
 */
export type Span = "5m" | "1h" | "night" | "day" | "week" | "month" | "stretch";
export interface Time {
  span: Span;
  /** The day picked, as its local midnight. The newest logged one unless said. */
  day?: number;
  cited?: { from: number; to: number; at?: number };
  /** The whole PC's week as every sensor, in place of its story. */
  sensors?: boolean;
}

const SPANS: [Span, string][] = [["5m", "Now"], ["1h", "Hour"], ["night", "Last night"], ["day", "Day"], ["week", "Week"], ["month", "Month"]];

export function TimeSwitch({ at, onPick, nowOnly }: { at: Span; onPick: (s: Span) => void; /** The page has nothing kept from before. */ nowOnly?: boolean }) {
  const on = nowOnly ? "5m" : at, first = SPANS.some(([k]) => k === on) ? on : "5m";
  return (
    <div className="sp-switch pf-when" role="radiogroup" aria-label="When" onKeyDown={arrowKeys("radio")}>
      {SPANS.map(([k, word]) => <button key={k} type="button" role="radio" aria-checked={on === k} tabIndex={first === k ? 0 : -1} disabled={nowOnly && k !== "5m"} title={nowOnly && k !== "5m" ? "Rig only sees what apps use now" : undefined} onClick={() => onPick(k)}>{word}</button>)}
    </div>
  );
}
