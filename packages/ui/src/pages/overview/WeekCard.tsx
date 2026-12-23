import { useEffect, useLayoutEffect, useReducer, useRef, useState, type CSSProperties } from "react";
import type { EveningDay, PlayFrom, WeekEvenings } from "@rig/core";
import { CardHead, EmptyNote, clockSpan, hours, useBox, useGrowOnce, weekday, WeekWait, type UnreadWeek } from "./parts";
import { Key, WarmMark, hourLabel, hoursPlayed, ranFor, spoken, useWeek, weekGames } from "./sittings";
import { Dials } from "./WeekDials";

/** How the week draws: a calendar of blocks, or a clock dial a day. Dashboards saved in an older style load as the calendar (layout.ts). */
export type PlayStyle = "calendar" | "clock";

export interface EveningsOptions {
  days?: number;
  background?: boolean;
  total?: boolean;
  /** A small tile: the hours in all and the games that took them. */
  compact?: boolean;
  style?: PlayStyle;
}

/** A game's initials ("BG" for Baldur's Gate 3), so the badge stays two letters at most. */
export const initials = (game: string) => game.split(/[\s-]+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

/** A background task shorter than this is left off the chart: a few minutes of an update isn't worth a mark. */
const SLIVER = 1 / 3;

/** The calendar's clock covers at least six hours. */
const MIN_HOURS = 6;
/** The fewest pixels between two named hours in the gutter, and the steps between named hours. */
const LABEL_PX = 22;
const LABEL_STEPS = [1, 2, 3, 6];

/**
 * The hours the calendar's clock runs, after the day opened: from the hour the earliest sitting started to the hour the
 * latest ended, at least six hours long. The evening always starts at 6 PM, and so does a whole day with nothing before it.
 */
function clockRange(days: readonly EveningDay[], opens: PlayFrom): { from: number; span: number } {
  const all = days.flatMap((d) => d.sessions);
  const length = 30 - opens;
  let from = Math.min(18 - opens, ...all.map((s) => Math.floor(s.start + 1e-9)));
  let to = Math.max(from + MIN_HOURS, ...all.map((s) => Math.ceil(s.start + s.hours - 1e-9)));
  if (to > length) { to = length; from = Math.min(from, length - MIN_HOURS); }
  return { from, span: to - from };
}

/**
 * Words that don't fit whole are hidden rather than cut. A block's name comes first, and without it nothing else shows;
 * after it each line (the clock, the hours, "ran hot") shows where it fits whole, and one that doesn't makes way for the
 * next. "ran hot" goes under its block where it found no room inside and the day has room before the next sitting;
 * "Nothing ran" only where the column is wide enough. Returns how many names show.
 */
function fitIn(root: HTMLElement): number {
  const cut = (el: Element, on: boolean) => el.toggleAttribute("data-cut", on);
  for (const el of root.querySelectorAll("[data-cut]")) cut(el, false);
  let named = 0;
  for (const col of root.querySelectorAll<HTMLElement>(".ev-col")) {
    const colBox = col.getBoundingClientRect();
    // Nothing is laid out (a test's page, a tile not shown yet): leave the words as they are.
    if (!colBox.height) continue;
    const blocks = [...col.querySelectorAll<HTMLElement>(".ev-s")];
    for (const [k, b] of blocks.entries()) {
      // Words written down the block may run out of room on any side, so every side is checked.
      const box = b.getBoundingClientRect();
      let name = false, hotInside = false;
      for (const line of b.querySelectorAll<HTMLElement>(".ev-line")) {
        const first = line.classList.contains("name");
        if (!first && !name) { cut(line, true); continue; }
        const r = line.getBoundingClientRect();
        const fits = r.bottom <= box.bottom - 2 && r.left >= box.left + 2 && r.right <= box.right + 0.5
          && line.scrollWidth <= line.clientWidth + 0.5 && line.scrollHeight <= line.clientHeight + 0.5;
        cut(line, !fits);
        if (first && fits) { name = true; named++; }
        if (line.classList.contains("hot")) hotInside = fits;
      }
      const after = b.nextElementSibling?.classList.contains("ev-hot") ? b.nextElementSibling as HTMLElement : null;
      if (!after) continue;
      if (hotInside) { cut(after, true); continue; }
      const r = after.getBoundingClientRect();
      const next = blocks[k + 1]?.getBoundingClientRect().top ?? colBox.bottom;
      const below = r.bottom <= next - 1 && r.bottom <= colBox.bottom + 0.5;
      cut(after, !below);
      if (below) cut(after.lastElementChild!, after.scrollWidth > after.clientWidth + 0.5);
    }
    const none = col.querySelector<HTMLElement>(".ev-none");
    if (none) cut(none, none.scrollWidth > none.clientWidth + 0.5);
  }
  return named;
}

/**
 * Names go across their blocks, or down them all where that names more sittings: narrow columns of tall blocks, as on
 * a phone. Measured after every render, before the paint.
 */
function fitWords(root: HTMLElement) {
  root.removeAttribute("data-down");
  const across = fitIn(root);
  if (across === root.querySelectorAll(".ev-line.name").length) return;
  root.setAttribute("data-down", "");
  if (fitIn(root) > across) return;
  root.removeAttribute("data-down");
  fitIn(root);
}

const HOUR = 3_600_000;

/** The time now, again each minute, for the calendar's now line. */
function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/**
 * The week as a calendar: a column a day under its weekday and date, the clock running down from the day's first hour,
 * and each sitting a block placed when it started and as tall as it ran, named inside with its clock and hours where
 * they fit. A line marks now in today's column. Under each column, that day's hours played.
 */
function Calendar({ days, opens, grow }: { days: EveningDay[]; opens: PlayFrom; grow: boolean }) {
  const { games, top, evenings, background, mark, marks, label } = useWeek(days, opens, "var(--hi)");
  const { from, span } = clockRange(days, opens);
  const now = useNow();

  // The clock's labels thin out where an hour is short, keeping round hours, and the words are fitted again whenever the
  // grid's size changes or the web font arrives.
  const [col, box] = useBox<HTMLSpanElement>();
  const step = box ? (LABEL_STEPS.find((n) => (box.h / span) * n >= LABEL_PX) ?? LABEL_STEPS.at(-1)!) : 1;
  const root = useRef<HTMLDivElement>(null);
  const [, fontsIn] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { void document.fonts?.ready.then(fontsIn); }, []);
  useLayoutEffect(() => { if (root.current) fitWords(root.current); });

  return (
    <div className={`ev${grow ? " grow" : ""}`} ref={root} style={{ "--span": span, "--days": evenings.length } as CSSProperties}>
      <div className="ev-grid">
        <ol className="ev-hours" aria-hidden="true">
          {Array.from({ length: span + 1 }, (_, h) => (opens + from + h) % step
            ? <li key={h} style={{ "--y": h / span } as CSSProperties} />
            : <li key={h} className="tick" style={{ "--y": h / span } as CSSProperties}><span>{hourLabel(opens + from + h)}</span></li>)}
        </ol>
        <ul className="ev-days" aria-label={label} {...marks.groupProps}>
          {evenings.map((e, i) => {
            const day = e.today ? "Today" : weekday(e.day);
            const nowAt = e.today ? ((now - e.day) / HOUR - opens - from) / span : -1;
            return (
              <li key={e.day} className={`ev-day${e.today ? " today" : ""}`} style={{ "--i": i } as CSSProperties}>
                <span className="ev-name">
                  <span className="ev-wd" data-short={weekday(e.day).slice(0, 2)}><span>{day}</span></span>{" "}
                  <span className="ev-date">{new Date(e.day).getDate()}</span>
                </span>
                <span className="ev-col" ref={i ? undefined : col}>
                  {e.sittings.map((x, k) => {
                    const start = x.s.start - from;
                    const y = start / span, h = (Math.min(span, start + x.s.hours) - start) / span;
                    return [
                      <span key={x.from} className={`ev-s ${x.tone}${x.hot ? " hot" : ""}`} style={{ "--y": y, "--h": h } as CSSProperties} {...mark(i, k)}>
                        <span className="sr-only">{spoken(x)}</span>
                        {x.tone !== "background" && (
                          <span className="ev-in" aria-hidden="true">
                            <span className="ev-line name">{x.name}</span>
                            <span className="ev-line">{clockSpan(x.from, x.to)}</span>
                            <span className="ev-line">{ranFor(x.s.hours)}</span>
                            {x.hot && <span className="ev-line hot"><WarmMark />ran hot</span>}
                          </span>
                        )}
                      </span>,
                      x.hot && <span key={`${x.from}-hot`} className="ev-hot" aria-hidden="true" style={{ "--y": y + h } as CSSProperties}><WarmMark /><span>ran hot</span></span>,
                    ];
                  })}
                  {!e.sittings.length && <span className="ev-none">{e.today ? "Nothing yet" : "Nothing ran"}</span>}
                  {nowAt >= 0 && nowAt <= 1 && <span className="ev-now" aria-hidden="true" style={{ "--y": nowAt } as CSSProperties} />}
                </span>
                <span className={`ev-sum${e.played ? "" : " none"}`}>{e.played ? ranFor(e.played) : <span aria-hidden="true">–</span>}</span>
              </li>
            );
          })}
        </ul>
      </div>
      <Key games={games} top={top} background={background} />
      {marks.node}
    </div>
  );
}

/** The games that took the week, longest first: the most played in the chart's blue, the rest in its grey. */
function Games({ days }: { days: EveningDay[] }) {
  return (
    <ul className="pl-games">
      {weekGames(days).slice(0, 3).map((p, i) => <li key={p.name}><i className={i ? undefined : "top"} aria-hidden="true">{initials(p.name) || p.name[0]}</i><span>{p.name}</span><b>{hours(p.hours)} h</b></li>)}
    </ul>
  );
}

/** Worked out when asked: at load, sittings.tsx can still be waiting on this file. */
const sixPm = () => hourLabel(18);

/** What the card says over the chart, and when nothing ran. Evenings count from 6 PM; the whole day from 6 AM. */
function words(opens: PlayFrom, count: number, name: string, recorded: boolean) {
  const week = count === 7;
  if (opens === 18) {
    return {
      title: week ? "Evenings this week" : "Evenings",
      note: week ? `After ${sixPm()}` : `After ${sixPm()}, last ${count} days`,
      empty: recorded
        ? `Nothing ran on ${name} after ${sixPm()} ${week ? "this week" : "these days"}.`
        : `Rig is still learning this week. Evenings you play or leave ${name} working show up here.`,
    };
  }
  return {
    title: "When you played",
    note: week ? "This week" : `Last ${count} days`,
    empty: recorded
      ? `Nothing ran on ${name} ${week ? "this week" : "these days"}.`
      : `Rig is still learning this week. When you play or leave ${name} working, it shows up here.`,
  };
}

/** When the week was played. `week` is null while history loads; `recorded` says whether the PC has any history this week. */
export function WeekCard({ unread, week, recorded, name, days: count = 7, background = true, total = true, compact = false, style = "calendar" }: { week: WeekEvenings | null; recorded: boolean; unread?: UnreadWeek; name: string } & EveningsOptions) {
  const grow = useGrowOnce("home-evenings");
  const opens = week?.opens ?? 18;
  const days = (week?.days ?? []).slice(-Math.max(1, count)).map((d) => ({ ...d, sessions: d.sessions.filter((s) => s.kind !== "background" || (background && s.hours >= SLIVER)) }));
  const any = days.some((d) => d.sessions.length);
  const sum = hoursPlayed(days);
  const said = words(opens, count, name, recorded);
  const Chart = style === "clock" ? Dials : Calendar;
  return (
    <section className={`f-pane bl-week${compact ? " compact" : ""}`} aria-busy={(!week && !unread) || undefined}>
      <CardHead title={said.title} note={said.note} figure={(total || compact) && any ? { value: `${hours(sum)} h`, label: "Played" } : undefined} />
      {!week && <WeekWait unread={unread} />}
      {week && (any ? (
        compact ? <Games days={days} /> : <Chart days={days} opens={opens} grow={grow} />
      ) : <EmptyNote>{said.empty}</EmptyNote>)}
    </section>
  );
}
