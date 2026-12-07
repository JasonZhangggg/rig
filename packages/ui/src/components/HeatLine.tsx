// A temperature on one thin line from cool to past the limit: where the part usually sits inked on it in its hue, a
// single moment as a tick, and the reading as a dot riding along it. No key and no words: the sentence above says what
// the numbers are, and this is the picture of them.
import type { CSSProperties } from "react";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface HeatBand { from: number; to: number; quiet?: boolean }

export function HeatLine({ now, limit, lo, hi, bands = [], ticks = [], hue, look, text }: {
  /** The reading the dot rides at: the live temperature, or a game's hottest moment. */
  now: number;
  limit?: number;
  lo: number; hi: number;
  bands?: HeatBand[];
  /** Single moments, as a short upright mark: the week's hottest, a game's typical. */
  ticks?: number[];
  hue?: string;
  /** Needs a look: the dot takes the status color. */
  look?: boolean;
  /** The whole line in a sentence, for a screen reader. */
  text: string;
}) {
  const pct = (c: number) => ((clamp(c, lo, hi) - lo) / (hi - lo)) * 100;
  return (
    <div className={`hl${look ? " is-look" : ""}`} style={{ "--hue": hue } as CSSProperties} role="img" aria-label={text}>
      <div className="hl-track" aria-hidden="true">
        {bands.map((b) => <i key={`${b.from}-${b.to}`} className={`hl-band${b.quiet ? " quiet" : ""}`} style={{ left: `${pct(b.from)}%`, width: `${Math.max(1.2, pct(b.to) - pct(b.from))}%` }} />)}
        {limit != null && <i className="hl-past" style={{ left: `${pct(limit)}%` }} />}
        {ticks.map((t) => <i key={t} className="hl-tick" style={{ left: `${pct(t)}%` }} />)}
        <div className="hl-dot" style={{ transform: `translateX(${pct(now)}%)` }}><i /></div>
      </div>
    </div>
  );
}
