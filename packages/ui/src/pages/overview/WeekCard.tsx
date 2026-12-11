import { useEffect, useLayoutEffect, useReducer, useRef, type CSSProperties } from "react";
import type { EveningDay, EveningSession, WeekEvenings } from "@rig/core";
import { useMarks, type TipContent } from "../../components/Tip";
import { CardHead, EmptyNote, clockSpan, hours, longWeekday, useBox, useGrowOnce, useLeads, weekday } from "./parts";

/** The evenings draw one way; dashboards saved with the old "pills" or "thin" style load as it (layout.ts). */
export interface EveningsOptions {
  days?: number;
  background?: boolean;
  total?: boolean;
  /** A small tile: the hours in all and the games that took them. */
  compact?: boolean;
}

const HOUR = 3_600_000;
const sixPm = new Intl.DateTimeFormat(undefined, { hour: "numeric" }).format(new Date(2000, 0, 1, 18));

/** A game's initials ("BG" for Baldur's Gate 3), so the badge stays two letters at most. */
export const initials = (game: string) => game.split(/[\s-]+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

const whatRan = (s: EveningSession) => s.game ?? (s.kind === "background" ? "Background tasks" : "Busy");
/** Hours in tenths, and minutes under an hour, so a short evening never reads "0 h". */
const ranFor = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${hours(h)} h`);

/** A background task shorter than this is left off the chart: a few minutes of an update isn't worth a mark. */
const SLIVER = 1 / 3;

/** The evening's clock runs from 6 PM to the latest sitting's end, at least six hours and at most twelve. */
const MIN_HOURS = 6, MAX_HOURS = 12;
/** The fewest pixels between two named hours in the gutter, and the steps between named hours. */
const LABEL_PX = 22;
const LABEL_STEPS = [1, 2, 3];

const hourFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric" });
/** An hour of the evening for the gutter: "6 PM" where it starts and "12 AM" at midnight, the bare hour between. */
const clock = (h: number) => (h === 18 || h === 24 ? hourFmt.format(new Date(2000, 0, 1, h % 24)) : hourFmt.formatToParts(new Date(2000, 0, 1, h % 24)).find((x) => x.type === "hour")?.value ?? "");

/** How a sitting is drawn: the week's most played game in blue, any other game in the one grey, a background task faint. */
type Tone = "top" | "other" | "background";

/** One sitting on the evening's clock: where it starts and how long it ran, in hours after 6 PM, and its clock. */
interface Sitting { s: EveningSession; name: string; tone: Tone; hot: boolean; from: number; to: number }

interface Evening {
  day: number;
  /** The last evening shown is today's, named "Today" as Home's other charts name it. */
  today: boolean;
  sittings: Sitting[];
  /** Hours played that evening, background tasks left out. */
  played: number;
}

/** What was played over the days shown, most played first. A busy stretch with no game counts as "Busy". */
function weekGames(days: readonly EveningDay[]): { name: string; hours: number }[] {
  const by = new Map<string, number>();
  for (const s of days.flatMap((d) => d.sessions)) if (s.kind !== "background") by.set(whatRan(s), (by.get(whatRan(s)) ?? 0) + s.hours);
  return [...by].map(([name, h]) => ({ name, hours: h })).sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name));
}

function eveningOf(d: EveningDay, top: string | undefined, today: boolean): Evening {
  // The hours past 6 PM as a moment, the same way weekEvenings counts them.
  const at = (h: number) => d.day + (18 + h) * HOUR;
  const sittings = [...d.sessions].sort((a, b) => a.start - b.start).map((s): Sitting => {
    const name = whatRan(s);
    const tone: Tone = s.kind === "background" ? "background" : name === top ? "top" : "other";
    return { s, name, tone, hot: s.kind === "hot", from: at(s.start), to: at(s.start + s.hours) };
  });
  return { day: d.day, today, sittings, played: sittings.filter((x) => x.tone !== "background").reduce((n, x) => n + x.s.hours, 0) };
}

const dayName = (e: Evening) => (e.today ? "Today" : longWeekday(e.day));

/** A sitting's card: the evening, then what ran with its clock and hours, and the evening's hours played when it had more. */
function sittingTip(e: Evening, x: Sitting): TipContent {
  const color = x.tone === "top" ? "var(--ev-top)" : x.tone === "background" ? "var(--data-faint)" : "var(--ev-other)";
  const more = e.sittings.some((y) => y !== x && y.tone !== "background");
  return {
    title: dayName(e),
    rows: [
      { name: `${x.name}, ${clockSpan(x.from, x.to)}`, value: ranFor(x.s.hours), color },
      ...(more && x.tone !== "background" ? [{ name: "Played", value: ranFor(e.played) }] : []),
    ],
    note: x.hot ? "Ran hot" : undefined,
  };
}

/** What a screen reader hears for a sitting: what ran, whether it ran hot, when, and for how long. */
const spoken = (x: Sitting) => `${x.name}${x.hot ? ", ran hot" : ""}, ${clockSpan(x.from, x.to)}, ${ranFor(x.s.hours)}`;

const WarmMark = () => <span className="warm-mark"><svg viewBox="0 0 10 10" width="8" height="8"><path d="M5 1.5 9 8.5H1z" fill="currentColor" /></svg></span>;

/** The line under the grid names this many games with their week's hours, and counts the rest together. */
const KEY_GAMES = 3;

/**
 * Words that don't fit whole are hidden rather than cut: a block's name, then its hours, then "ran hot", each only where
 * it and everything before it fit inside the block; "ran hot" under a block only where the evening has room before the
 * next sitting; "Nothing ran" only where the column is wide enough. Returns how many names show.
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
      const after = b.nextElementSibling?.classList.contains("ev-hot") ? b.nextElementSibling as HTMLElement : null;
      let below = false;
      if (after) {
        const r = after.getBoundingClientRect();
        const next = blocks[k + 1]?.getBoundingClientRect().top ?? colBox.bottom;
        below = r.bottom <= next - 1 && r.bottom <= colBox.bottom + 0.5;
        cut(after, !below);
        if (below) cut(after.lastElementChild!, after.scrollWidth > after.clientWidth + 0.5);
      }
      // Words written down the block may run out of room on any side, so every side is checked.
      const box = b.getBoundingClientRect();
      let gone = false;
      for (const line of b.querySelectorAll<HTMLElement>(".ev-line")) {
        if (line.classList.contains("hot") && below) { cut(line, true); continue; }
        if (!gone) {
          const r = line.getBoundingClientRect();
          gone = r.bottom > box.bottom - 2 || r.left < box.left + 2 || r.right > box.right + 0.5
            || line.scrollWidth > line.clientWidth + 0.5 || line.scrollHeight > line.clientHeight + 0.5;
          if (!gone && line.classList.contains("name")) named++;
        }
        cut(line, gone);
      }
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

/**
 * The week as a calendar: a column an evening, the clock running down from 6 PM, and each sitting a block placed when it
 * started and as tall as it ran, named inside where its name fits. Under each column, that evening's hours played.
 */
function Evenings({ days, grow }: { days: EveningDay[]; grow: boolean }) {
  const games = weekGames(days);
  const top = games[0]?.name;
  const evenings = days.map((d, i) => eveningOf(d, top, i === days.length - 1));
  const lead = useLeads();
  // Every sitting in the week, in order, so the arrow keys step from one evening's last into the next one's first.
  const all = evenings.flatMap((e) => e.sittings.map((x) => ({ e, x })));
  const firsts = evenings.map((_, i) => evenings.slice(0, i).reduce((n, e) => n + e.sittings.length, 0));
  const m = useMarks({
    n: all.length,
    tip: (i) => sittingTip(all[i].e, all[i].x),
    // A game opens its page; a background task or a busy stretch opens that evening in Logs, on the part it kept busy.
    onPick: (i) => {
      const { e, x } = all[i];
      if (x.s.game) lead.game(x.s.game); else lead.logs(x.tone === "background" ? "cpu" : "gpu", e.day);
    },
  });
  const background = evenings.flatMap((e) => e.sittings).filter((x) => x.tone === "background").reduce((n, x) => n + x.s.hours, 0);
  const rest = games.slice(KEY_GAMES);
  const end = Math.max(0, ...days.flatMap((d) => d.sessions.map((s) => s.start + s.hours)));
  const span = Math.min(MAX_HOURS, Math.max(MIN_HOURS, Math.ceil(end - 1e-9)));

  // The clock's labels thin out where an hour is short, and the words are fitted again whenever the grid's size changes
  // or the web font arrives.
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
          {Array.from({ length: span + 1 }, (_, h) => (
            <li key={h} style={{ "--y": h / span } as CSSProperties}>{h % step ? null : <span>{clock(18 + h)}</span>}</li>
          ))}
        </ol>
        <ul className="ev-days" aria-label="What ran each evening" {...m.groupProps}>
          {evenings.map((e, i) => (
            <li key={e.day} className={`ev-day${e.today ? " today" : ""}`} style={{ "--i": i } as CSSProperties}>
              <span className="ev-name" data-short={(e.today ? "Today" : weekday(e.day)).slice(0, 1)}><span>{e.today ? "Today" : weekday(e.day)}</span></span>
              <span className="ev-col" ref={i ? undefined : col}>
                {e.sittings.map((x, k) => {
                  const y = x.s.start / span, h = (Math.min(span, x.s.start + x.s.hours) - x.s.start) / span;
                  return [
                    <span key={x.from} className={`ev-s ${x.tone}${x.hot ? " hot" : ""}`} style={{ "--y": y, "--h": h } as CSSProperties} {...m.mark(firsts[i] + k)}>
                      <span className="sr-only">{spoken(x)}</span>
                      {x.tone !== "background" && (
                        <span className="ev-in" aria-hidden="true">
                          <span className="ev-line name">{x.name}</span>
                          <span className="ev-line">{ranFor(x.s.hours)}</span>
                          {x.hot && <span className="ev-line hot"><WarmMark />ran hot</span>}
                        </span>
                      )}
                    </span>,
                    x.hot && <span key={`${x.from}-hot`} className="ev-hot" aria-hidden="true" style={{ "--y": y + h } as CSSProperties}><WarmMark /><span>ran hot</span></span>,
                  ];
                })}
                {!e.sittings.length && <span className="ev-none">{e.today ? "Nothing yet" : "Nothing ran"}</span>}
              </span>
              <span className={`ev-sum${e.played ? "" : " none"}`}>{e.played ? ranFor(e.played) : <span aria-hidden="true">–</span>}</span>
            </li>
          ))}
        </ul>
      </div>
      {/* The week by game in one quiet line, most played first. Only the blue game and the faint background tasks need a
          swatch: every other game is the one grey and is named on its blocks. A line of one thing would only repeat the total. */}
      {games.length + Number(background > 0) > 1 && (
        <ul className="ev-key" aria-label="Games">
          {games.slice(0, KEY_GAMES).map((g) => <li key={g.name} className={g.name === top ? "top" : undefined}>{g.name === top && <i aria-hidden="true" />}<span>{g.name}</span> <b>{ranFor(g.hours)}</b></li>)}
          {rest.length > 0 && <li><span>{rest.length} more {rest.length === 1 ? "game" : "games"}</span> <b>{ranFor(rest.reduce((n, g) => n + g.hours, 0))}</b></li>}
          {background > 0 && <li className="background"><i aria-hidden="true" /><span>Background tasks</span> <b>{ranFor(background)}</b></li>}
        </ul>
      )}
      {m.node}
    </div>
  );
}

/** The games that took the evenings, longest first: the most played in the chart's blue, the rest in its grey. */
function Games({ days }: { days: EveningDay[] }) {
  return (
    <ul className="pl-games">
      {weekGames(days).slice(0, 3).map((p, i) => <li key={p.name}><i className={i ? undefined : "top"} aria-hidden="true">{initials(p.name) || p.name[0]}</i><span>{p.name}</span><b>{hours(p.hours)} h</b></li>)}
    </ul>
  );
}

/** The week's evenings. `week` is null while history loads; `recorded` says whether the PC has any history this week. */
export function WeekCard({ week, recorded, name, days: count = 7, background = true, total = true, compact = false }: { week: WeekEvenings | null; recorded: boolean; name: string } & EveningsOptions) {
  const grow = useGrowOnce("home-evenings");
  const days = (week?.days ?? []).slice(-Math.max(1, count)).map((d) => ({ ...d, sessions: d.sessions.filter((s) => s.kind !== "background" || (background && s.hours >= SLIVER)) }));
  const any = days.some((d) => d.sessions.length);
  const sum = days.flatMap((d) => d.sessions).filter((s) => s.kind !== "background").reduce((n, s) => n + s.hours, 0);
  return (
    <section className={`f-pane bl-week${compact ? " compact" : ""}`} aria-busy={!week || undefined}>
      <CardHead title={count === 7 ? "Evenings this week" : "Evenings"} note={count === 7 ? `After ${sixPm}` : `After ${sixPm}, last ${count} days`} figure={(total || compact) && any ? { value: `${hours(sum)} h`, label: "Played" } : undefined} />
      {!week && <div className="pl-wait" aria-hidden="true" />}
      {week && (any ? (
        compact ? <Games days={days} /> : <Evenings days={days} grow={grow} />
      ) : (
        <EmptyNote>{recorded
          ? `Nothing ran on ${name} after ${sixPm} ${count === 7 ? "this week" : "these days"}.`
          : `Rig is still learning this week. Evenings you play or leave ${name} working show up here.`}</EmptyNote>
      ))}
    </section>
  );
}
