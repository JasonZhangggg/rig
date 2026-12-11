// A page's lede: one sentence that carries its numbers, each set semibold and, where it means something, in its status
// color; beside it a short quiet list of the facts that support it. Pages lead with this instead of a row of equal
// cards. Lede.css holds the type; the entrance runs once, on mount, and not at all with reduced motion.
import { Fragment, useState, type ReactNode } from "react";

/** What a number's color says: terracotta needs a look, ochre is worth knowing, sage is fine. Plain ink otherwise. */
export type Tone = "look" | "know" | "good";
const TONE: Record<Tone, string> = { look: " n-look", know: " n-know", good: " n-good" };
const SIZE = { page: "lede-page", section: "lede-section" } as const;
/** The least time between two flashes of one number, so a reading that wavers doesn't shimmer. */
const SETTLE_MS = 5000;

/**
 * A number inside a sentence. With `tick`, a live reading: when it moves by `step` or more, or its color changes, its
 * digits come in faint and settle, at most once in a few seconds, so a change worth seeing is seen. A reading that
 * only wavers by a degree or a few rpm stays still.
 */
export function N({ children, tone, tick, step = 1 }: { children: ReactNode; tone?: Tone | false | null; tick?: number; step?: number }) {
  const [seen, setSeen] = useState(() => ({ base: tick, tone: tone || null, n: 0, at: 0 }));
  if (tick !== undefined) {
    const toned = (tone || null) !== seen.tone;
    const moved = seen.base === undefined || Math.abs(tick - seen.base) >= step;
    if (moved || toned) {
      const now = Date.now();
      const flash = seen.base !== undefined && (toned || now - seen.at >= SETTLE_MS);
      setSeen({ base: tick, tone: tone || null, n: seen.n + (flash ? 1 : 0), at: flash ? now : seen.at });
    }
  }
  return (
    <b className={`n${tone ? TONE[tone] : ""}`}>
      {seen.n === 0 ? children : <span key={seen.n} className="live-tick">{children}</span>}
    </b>
  );
}

/** The sentence. `size` "page" for a page's own lede, "section" for one that leads a card or a part of a page. */
export function Lede({ children, size = "page", className }: { children: ReactNode; size?: "page" | "section"; className?: string }) {
  return <p className={`lede ${SIZE[size]}${className ? ` ${className}` : ""}`}>{children}</p>;
}

export interface Fact {
  key?: string;
  label: ReactNode;
  value: ReactNode;
  /** A short line after the value, quieter still. */
  note?: ReactNode;
  tone?: Tone | false | null;
  tick?: number;
  step?: number;
}

/** The supporting facts, as a quiet list of names and values, never as cards. */
export function Facts({ facts, label, className }: { facts: Fact[]; label?: string; className?: string }) {
  if (!facts.length) return null;
  return (
    <dl className={`facts${className ? ` ${className}` : ""}`} aria-label={label}>
      {facts.map((f, i) => (
        <div key={f.key ?? i} className="fact">
          <dt>{f.label}</dt>
          <dd>
            <N tone={f.tone} tick={f.tick} step={f.step}>{f.value}</N>
            {f.note && <span className="fact-note">{f.note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A lede beside its facts: the sentence takes the room, the facts a narrow column at its right (under it on a phone). */
export function LedeBlock({ children, facts, factsLabel, className }: { children: ReactNode; facts?: Fact[]; factsLabel?: string; className?: string }) {
  const has = !!facts?.length;
  return (
    <div className={`lede-block${has ? " has-facts" : ""}${className ? ` ${className}` : ""}`}>
      {children}
      {has && <Facts facts={facts!} label={factsLabel} />}
    </div>
  );
}

/** A figure with a unit: "47°C", "2.6 TB", "6%", "12 h", "751 rpm". A bare number like a model's "4070" isn't one. */
const MEASURE = /(\d[\d,]*(?:\.\d+)?\s?(?:°C|°F|°|%|TB|GB|MB|rpm|GHz|MHz|MT\/s|W|h|min|yr)(?![\w]))/;

/**
 * A plain sentence with each measured figure in it set as a number. With `bare`, counts set off by "about" are too
 * ("Room for about 4 more big games").
 */
export function numbered(text: string, opts: { tone?: Tone | false | null; bare?: boolean } = {}): ReactNode {
  const re = opts.bare ? new RegExp(`${MEASURE.source}|(?<=about )(\\d+)`, "g") : new RegExp(MEASURE.source, "g");
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    out.push(<N key={at} tone={opts.tone}>{m[0]}</N>);
    last = at + m[0].length;
  }
  if (!out.length) return text;
  if (last < text.length) out.push(text.slice(last));
  return <>{out.map((p, i) => <Fragment key={i}>{p}</Fragment>)}</>;
}
