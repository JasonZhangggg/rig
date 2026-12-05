import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { eventTitle, type PCEvent } from "@rig/core";
import { Row } from "../../components/Rows";
import { useTip, type TipContent } from "../../components/Tip";
import { useActions, useData, useStillPC } from "../../state";
import { serious, type Highlight } from "./summary";
import { clock, clockSec, dayName, kindWord, shortDay } from "./words";
import { dateText } from "../../dateText";

const DAYS = 30;

/** Midnight at the start of a moment's day, and of the day after. */
export const dayStart = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const nextDay = (t: number) => { const d = new Date(t); d.setDate(d.getDate() + 1); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const onDay = (e: PCEvent, day: number) => e.t >= day && e.t < nextDay(day);

/** What the counts can pick: one thing that went wrong (its key), the minor entries, or everything (null). */
export type EventPick = string | null;
export const MINOR = "minor";

/** The page at a glance: one big count per thing that went wrong and when it last happened, then the minor entries and all of them. Each is a filter over the list. */
export function Counters({ groups, events, pick, onPick, all = true }: { groups: Highlight[]; events: PCEvent[]; pick: EventPick; onPick: (p: EventPick) => void; /** Show a tile for every event, when nothing else in view clears the pick. */ all?: boolean }) {
  const minor = events.filter((e) => !serious(e));
  const items = [
    ...groups.map((g) => ({ key: g.key as EventPick, n: g.events.length, label: g.short, last: g.last, tone: g.key.startsWith("app:") ? "" : " look" })),
    ...(minor.length ? [{ key: MINOR as EventPick, n: minor.length, label: "Minor", last: Math.max(...minor.map((e) => e.t)), tone: " quiet" }] : []),
    ...(all ? [{ key: null as EventPick, n: events.length, label: "All", last: null, tone: " quiet" }] : []),
  ];
  return (
    <div className="lg-tiles" role="group" aria-label="Show only">
      {items.map((it) => (
        <button key={it.key ?? "all"} type="button" className={`lg-tile${it.tone}`} aria-pressed={pick === it.key} onClick={() => onPick(pick === it.key ? null : it.key)}>
          <span className="lg-tile-n num">{it.n}</span>
          <span className="lg-tile-label">{it.label}</span>
          {it.last != null && <span className="lg-tile-when">Last {lastWhen(it.last)}</span>}
        </button>
      ))}
    </div>
  );
}

/** "today", "yesterday" or "Nov 10": when a kind of event last happened. */
const lastWhen = (t: number) => { const d = dayName(t); return d === "Today" || d === "Yesterday" ? d.toLowerCase() : shortDay(t); };

/** One Windows event: when and what, with what Windows wrote behind Details and a button that asks about it. */
export function EventRow({ e, seconds, fresh }: { e: PCEvent; seconds?: boolean; fresh?: boolean }) {
  const { ask } = useActions();
  const pc = useStillPC();
  const data = useData("answering");
  const title = eventTitle(e);
  const question = `Windows logged "${title}" on ${pc.name} on ${shortDay(e.t)} at ${clock(e.t)} (${e.source}, event ${e.id}). What does it mean, and should I do anything?`;
  return (
    <Row fresh={fresh} name={title} title={title} time={seconds ? clockSec(e.t) : clock(e.t)} at={new Date(e.t).toISOString()}
      mark={serious(e) ? "look" : "dot"} markLabel={kindWord(e.kind)}
      meta={`${kindWord(e.kind)}, logged by ${e.source}.`}
      details={<>
        {e.message && <p className="muted">{e.message}</p>}
        <p className="faint ev-src">{e.source} · event {e.id}</p>
      </>}
      action={<button type="button" className="btn sm" aria-label={`Ask about this event: ${title}`} disabled={data.answering} onClick={() => ask(question, { fresh: true })}>Ask</button>} />
  );
}

/** One thing the strip marks: when, whether it was a problem, and what it was called. */
export interface StripItem { t: number; key: string; bad: boolean; title: string }

/** Thirty days at a glance: one column per day, one dot per entry. Each day is a button that filters the list to it. */
export function Strip({ items: events, day, onDay: pickDay }: { items: StripItem[]; day: number | null; onDay: (d: number | null) => void }) {
  const days = useMemo(() => {
    const today = dayStart(Date.now());
    return Array.from({ length: DAYS }, (_, i) => {
      const d = new Date(today); d.setDate(d.getDate() - (DAYS - 1 - i));
      const from = d.getTime();
      return { from, list: events.filter((e) => e.t >= from && e.t < nextDay(from)) };
    });
  }, [events]);
  const selected = days.findIndex((d) => d.from === day);
  const [cursor, setCursor] = useState<number | null>(null);
  const t = useTip();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  // A tap is a pick, not a hover: on touch the card would cover the list it just filtered.
  const touched = useRef(false);
  const tabbable = cursor ?? (selected >= 0 ? selected : DAYS - 1);
  /** The day's date and up to three of its entries, each with its time, or how many times it came up that day. */
  const tipOf = (d: (typeof days)[number]): TipContent => {
    const title = dateText(new Date(d.from), { weekday: "short", month: "short", day: "numeric" });
    if (!d.list.length) return { title, note: "Nothing logged" };
    const seen = new Map<string, StripItem[]>();
    for (const e of d.list) (seen.get(e.title) ?? seen.set(e.title, []).get(e.title)!).push(e);
    const shown = [...seen].slice(0, 3);
    const rest = d.list.length - shown.reduce((n, [, l]) => n + l.length, 0);
    return {
      title,
      rows: shown.map(([name, l]) => ({ name, value: l.length === 1 ? clock(l[0].t) : `${l.length} times` })),
      note: rest > 0 ? `and ${rest} more` : undefined,
    };
  };

  // One tab stop for the whole strip; the arrow keys walk the days.
  const move = (ev: KeyboardEvent, i: number) => {
    const to = ev.key === "ArrowLeft" ? i - 1 : ev.key === "ArrowRight" ? i + 1 : ev.key === "Home" ? 0 : ev.key === "End" ? DAYS - 1 : null;
    if (to == null) return;
    ev.preventDefault();
    const n = Math.max(0, Math.min(DAYS - 1, to));
    setCursor(n);
    refs.current[n]?.focus();
  };

  return (
    <div className={`ev-strip${selected >= 0 ? " picked" : ""}`} role="group" aria-label="Last 30 days" ref={(el) => { if (el && !el.dataset.scrolled) { el.dataset.scrolled = "1"; el.scrollLeft = el.scrollWidth; } }}>
      {days.map((d, i) => {
        const n = d.list.length;
        return (
          <button
            key={d.from}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            className="ev-day"
            tabIndex={i === tabbable ? 0 : -1}
            aria-pressed={i === selected}
            aria-label={`${shortDay(d.from)}, ${n === 0 ? "nothing logged" : n === 1 ? `1 entry: ${d.list[0].title}` : `${n} entries`}`}
            onClick={() => pickDay(i === selected ? null : d.from)}
            onKeyDown={(ev) => move(ev, i)}
            onPointerDown={(ev) => { touched.current = ev.pointerType !== "mouse"; }}
            onFocus={(ev) => { setCursor(i); if (!touched.current) t.show(ev.currentTarget, tipOf(d)); }}
            onBlur={() => { touched.current = false; t.hide(); }}
            onPointerEnter={(ev) => { if (ev.pointerType === "mouse") t.show(ev.currentTarget, tipOf(d)); }}
            onPointerLeave={(ev) => { if (ev.pointerType === "mouse") t.hide(); }}
          >
            <span className="ev-dots">{d.list.slice(0, 4).map((e) => <i key={e.key} className={e.bad ? "bad" : ""} />)}</span>
            <span className="ev-tick">{i === DAYS - 1 ? "Today" : i % 7 === 1 ? shortDay(d.from) : ""}</span>
          </button>
        );
      })}
      {t.node}
    </div>
  );
}
