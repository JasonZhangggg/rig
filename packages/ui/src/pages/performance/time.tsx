// The one time choice every Performance page shares: the last minute, or a longer stretch of the past. It carries over from one part to the next.
import { arrowKeys } from "../../components/modal";

/**
 * How far back. The last minute, five minutes and hour are the live readings, the rest what Rig logged. A stretch is the
 * exact one an answer in Ask cited.
 */
export type Span = "1m" | "5m" | "1h" | "night" | "day" | "week" | "month" | "stretch";
export interface Time {
  span: Span;
  /** The day picked, as its local midnight. The newest logged one unless said. */
  day?: number;
  cited?: { from: number; to: number; at?: number };
  /** The whole PC's week as every sensor, in place of its story. */
  sensors?: boolean;
}

/** A page as it reads, not one of its past. */
export const isNow = (s: Span) => s === "1m" || s === "5m";
const SPANS: [Span, string][] = [["1m", "1 min"], ["5m", "5 min"], ["1h", "Hour"], ["night", "Last night"], ["day", "Day"], ["week", "Week"], ["month", "Month"]];

export function TimeSwitch({ at, onPick, nowOnly, list }: { at: Span; onPick: (s: Span) => void; /** The page has nothing kept from before, and why. */ nowOnly?: string | false; /** The page is a list of what runs, which has no last minutes. */ list?: boolean }) {
  const on = isNow(at) ? (list ? "1m" : at) : nowOnly ? "1m" : at, shown = list ? SPANS.filter(([k]) => k !== "5m") : SPANS, first = shown.some(([k]) => k === on) ? on : "1m";
  return (
    <div className="sp-switch pf-when" role="radiogroup" aria-label="When" onKeyDown={arrowKeys("radio")}>
      {shown.map(([k, word]) => <button key={k} type="button" role="radio" aria-checked={on === k} tabIndex={first === k ? 0 : -1} disabled={!!nowOnly && !isNow(k)} title={nowOnly && !isNow(k) ? nowOnly : undefined} onClick={() => onPick(k)}>{list && k === "1m" ? "Live" : word}</button>)}
    </div>
  );
}
