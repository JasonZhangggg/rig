// A temperature on one thin line from cool to past the limit: where the part usually sits inked on it, a
// single moment as a tick, and the reading as a dot riding along it. No key and no words: the sentence above says what
// the numbers are, and this is the picture of them. Its card, under the pointer or on Tab, names each in figures.
import { useTemp } from "../state";
import { useTip, type TipRow } from "./Tip";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface HeatBand { from: number; to: number; quiet?: boolean }

export function HeatLine({ now, limit, limitName = "Slows down at", guess, lo, hi, bands = [], ticks = [], look, text, nowName = "Now", tickName = "Hottest this week", hidden }: {
  /** The reading the dot rides at: the live temperature, or a game's hottest moment. */
  now: number;
  limit?: number;
  /** What the limit is called in the card (limitName in limits.ts). */
  limitName?: string;
  /** The limit is only usual for parts like it. */
  guess?: boolean;
  lo: number; hi: number;
  bands?: HeatBand[];
  /** Single moments, as a short upright mark: the week's hottest, a game's typical. */
  ticks?: number[];
  /** Needs a look: the dot takes the status color. */
  look?: boolean;
  /** The whole line in a sentence, for a screen reader. */
  text: string;
  /** What the dot and the ticks are, in the card. */
  nowName?: string;
  tickName?: string;
  /** Folded out of sight: no Tab stop, nothing read out. */
  hidden?: boolean;
}) {
  const pct = (c: number) => ((clamp(c, lo, hi) - lo) / (hi - lo)) * 100;
  const temp = useTemp();
  const tip = useTip();
  const span = (a: number, b: number) => (Math.round(a) === Math.round(b) ? temp(b) : `${temp(a, { mark: "none" })} to ${temp(b)}`);
  const rows: TipRow[] = [
    { name: nowName, value: temp(now) },
    ...bands.map((b) => ({ name: b.quiet ? "Usual at rest" : "Usual when busy", value: span(b.from, b.to) })),
    ...ticks.map((t) => ({ name: tickName, value: temp(t) })),
    ...(limit != null ? [{ name: limitName, value: `${guess ? "about " : ""}${temp(limit)}` }] : []),
  ];
  return (
    <div className={`hl${look ? " is-look" : ""}`} role="img" aria-label={text} aria-hidden={hidden || undefined} tabIndex={hidden ? -1 : 0} {...tip.on({ rows })}>
      <div className="hl-track" aria-hidden="true">
        {bands.map((b) => <i key={`${b.from}-${b.to}`} className={`hl-band${b.quiet ? " quiet" : ""}`} style={{ left: `${pct(b.from)}%`, width: `${Math.max(1.2, pct(b.to) - pct(b.from))}%` }} />)}
        {limit != null && <i className="hl-past" style={{ left: `${pct(limit)}%` }} />}
        {ticks.map((t) => <i key={t} className="hl-tick" style={{ left: `${pct(t)}%` }} />)}
        <div className="hl-dot" style={{ transform: `translateX(${pct(now)}%)` }}><i /></div>
      </div>
      {tip.node}
    </div>
  );
}
