import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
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

/**
 * One stretch of an evening's bar: a game's hours that evening, every sitting added up, or the background tasks.
 * `top` is the week's most played game, the chart's one blue.
 */
interface Part { name: string; game: string | null; hours: number; hot: boolean; background: boolean; top: boolean }

/** One sitting in an evening, as the card gives it: the part it adds to, from when to when, and for how long. */
interface Sitting { part: Part; from: number; to: number; hours: number }

interface Evening {
  day: number;
  /** The last evening shown is today's, named "Today" as Home's other charts name it. */
  today: boolean;
  /** Games longest first, then the background tasks, the order they sit in the bar and are named in its words. */
  parts: Part[];
  played: number;
  /** The evening's sittings in the order they ran, for the card: the bar adds them up and has no clock. */
  sittings: Sitting[];
}

/** What was played over the days shown, most played first. A busy stretch with no game counts as "Busy". */
function weekGames(days: readonly EveningDay[]): { name: string; hours: number }[] {
  const by = new Map<string, number>();
  for (const s of days.flatMap((d) => d.sessions)) if (s.kind !== "background") by.set(whatRan(s), (by.get(whatRan(s)) ?? 0) + s.hours);
  return [...by].map(([name, h]) => ({ name, hours: h })).sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name));
}

function eveningOf(d: EveningDay, top: string | undefined, today: boolean): Evening {
  const by = new Map<string, Part>();
  for (const s of d.sessions) {
    const background = s.kind === "background";
    const name = whatRan(s);
    const was = by.get(name) ?? { name, game: s.game, hours: 0, hot: false, background, top: !background && name === top };
    by.set(name, { ...was, hours: was.hours + s.hours, hot: was.hot || s.kind === "hot" });
  }
  const parts = [...by.values()].sort((a, b) => Number(a.background) - Number(b.background) || b.hours - a.hours);
  // The hours past 6 PM as a moment, the same way weekEvenings counts them.
  const at = (h: number) => d.day + (18 + h) * HOUR;
  return {
    day: d.day,
    today,
    parts,
    played: parts.filter((p) => !p.background).reduce((n, p) => n + p.hours, 0),
    sittings: [...d.sessions].sort((a, b) => a.start - b.start).map((s) => ({ part: by.get(whatRan(s))!, from: at(s.start), to: at(s.start + s.hours), hours: s.hours })),
  };
}

/** The evening in words: its hours, the game that took most of it, and how many more there were. The card names them. */
function saidOf(e: Evening): { hours: string; what: string; hot: boolean; quiet: boolean } {
  const games = e.parts.filter((p) => !p.background);
  const shown = games.length ? games : e.parts;
  const what = shown.length === 1 ? shown[0].name : `${shown[0].name} and ${shown.length - 1} more`;
  return { hours: ranFor(games.length ? e.played : e.parts[0].hours), what, hot: games.some((p) => p.hot), quiet: !games.length };
}

/**
 * A part's card: the evening, then each sitting in the order it ran with its clock and hours, the pointed part's marked,
 * and the hours played in all when more than one game shared the evening.
 */
function partTip(e: Evening, k: number): TipContent {
  const p = e.parts[k];
  const color = (q: Part) => (q.top ? "var(--hi)" : q.background ? "var(--data-faint)" : "var(--game-c)");
  const games = e.parts.filter((q) => !q.background).length;
  return {
    title: e.today ? "Today" : longWeekday(e.day),
    rows: [
      ...e.sittings.map((s) => ({ name: `${s.part.name}, ${clockSpan(s.from, s.to)}`, value: ranFor(s.hours), color: color(s.part), on: e.parts.length > 1 && s.part === p })),
      ...(games > 1 ? [{ name: "Played", value: ranFor(e.played) }] : []),
    ],
    note: p.hot ? "Ran hot" : undefined,
  };
}

const spoken = (p: Part) => `${p.name}${p.hot ? ", ran hot" : ""}, ${ranFor(p.hours)}`;

/** "Ran hot" in words after the warm mark, the one way every Home chart says it. */
const RanHot = () => <span className="ev-hot"><span className="warm-mark"><svg viewBox="0 0 10 10" width="8" height="8"><path d="M5 1.5 9 8.5H1z" fill="currentColor" /></svg></span>ran hot</span>;

/** The line under the rows names this many games with their week's hours, and counts the rest together. */
const KEY_GAMES = 3;

/** Room between a bar and its words, and between the bar and a background tail, in CSS pixels. */
const GAP = 10, TAIL_GAP = 3;
/** Where the longest evening's bar would take less of the lane than this, the words go over the bars instead. */
const LEAST_BAR = 0.45;

/**
 * How much of the lane every bar gives up so the longest evening's words still fit whole after it, or "above" when
 * that would leave the bars too short. Bars share one scale, so the room is the most any one row needs.
 */
function fitOf(lane: number, rows: { f: number; tail: boolean; words: number }[]): number | "above" {
  let room = 0;
  for (const r of rows) {
    if (!r.f) continue;
    const need = lane - (lane - GAP - (r.tail ? TAIL_GAP : 0) - r.words) / r.f;
    room = Math.max(room, need);
  }
  return room > lane * (1 - LEAST_BAR) ? "above" : Math.ceil(room);
}

/**
 * One row per evening, read as a sentence: the day, a bar as long as the hours played (every evening on one scale,
 * split by game, longest first), then the hours and what took them in words. No clock: the card says when.
 */
function Evenings({ days, grow }: { days: EveningDay[]; grow: boolean }) {
  const games = weekGames(days);
  const top = games[0]?.name;
  const evenings = days.map((d, i) => eveningOf(d, top, i === days.length - 1));
  const lead = useLeads();
  const all = evenings.flatMap((e) => e.parts.map((_, k) => ({ e, k })));
  const firsts = evenings.map((_, i) => evenings.slice(0, i).reduce((n, e) => n + e.parts.length, 0));
  const m = useMarks({
    n: all.length,
    tip: (i) => partTip(all[i].e, all[i].k),
    // A game opens its page; a background task or a busy stretch opens that evening in Logs, on the part it kept busy.
    onPick: (i) => {
      const { e, k } = all[i], p = e.parts[k];
      if (p.game) lead.game(p.game); else lead.logs(p.background ? "cpu" : "gpu", e.day);
    },
  });
  const background = evenings.flatMap((e) => e.parts).filter((p) => p.background).reduce((n, p) => n + p.hours, 0);
  const rest = games.slice(KEY_GAMES);
  const longest = Math.max(...evenings.map((e) => e.parts.reduce((n, p) => n + p.hours, 0)));

  // The words' widths and the lane's, measured, set how much of the lane the bars give up: px, "above", or null
  // before anything measures. Words over the bars may wrap, so their widths are read while they sit after the bars, on
  // one line, and kept for when they don't.
  const [list, box] = useBox<HTMLUListElement>();
  const said = useRef<(HTMLElement | null)[]>([]);
  const [fit, setFit] = useState<number | "above" | null>(null);
  const widths = useRef<{ key: string; w: number[] } | null>(null);
  const key = evenings.map((e) => (e.parts.length ? saidOf(e).what : "")).join("|");
  useLayoutEffect(() => {
    // Measured before the first paint, so the bars never jump to their length; the list's box measures it again.
    const lane = list.current?.querySelector<HTMLElement>(".ev-lane")?.clientWidth;
    if (!lane) return;
    if (fit !== "above") widths.current = { key, w: evenings.map((_, i) => said.current[i]?.scrollWidth ?? 0) };
    else if (widths.current?.key !== key) { setFit(null); return; }
    const w = widths.current.w;
    setFit(fitOf(lane, evenings.map((e, i) => ({ f: e.parts.reduce((n, p) => n + p.hours, 0) / longest, tail: e.parts.some((p) => p.background) && e.played > 0, words: w[i] }))));
  // The list's size and the words in it are all that move the fit.
  }, [box, key, longest, fit]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={`ev${grow ? " grow" : ""}`} data-fit={fit === "above" ? "above" : "end"}
      style={typeof fit === "number" ? ({ "--room": `${fit}px` } as CSSProperties) : undefined}>
      <ul className="ev-rows" aria-label="What ran each evening" ref={list} {...m.groupProps}>
        {evenings.map((e, i) => {
          const words = e.parts.length ? saidOf(e) : null;
          const played = e.parts.filter((p) => !p.background), tail = e.parts.find((p) => p.background);
          const first = m.mark(firsts[i]);
          const leads = { onPointerEnter: first.onPointerEnter, onPointerDown: first.onPointerDown, onPointerLeave: first.onPointerLeave, onClick: first.onClick };
          return (
            <li key={e.day} className="ev-row" style={{ "--i": i } as CSSProperties}>
              <span className="ev-day">{e.today ? "Today" : weekday(e.day)}</span>
              <span className="ev-lane">
                {words ? (
                  <>
                    {played.length > 0 && (
                      <span className="ev-bar" style={{ "--f": e.played / longest } as CSSProperties}>
                        {played.map((p, k) => (
                          <span key={p.name} className={`ev-part${p.top ? " top" : ""}${p.hot ? " hot" : ""}`} style={{ flexGrow: p.hours }} {...(k ? m.mark(firsts[i] + k) : first)}>
                            <span className="sr-only">{spoken(p)}</span>
                          </span>
                        ))}
                      </span>
                    )}
                    {tail && (
                      <span className="ev-part background" style={{ "--f": tail.hours / longest } as CSSProperties} {...m.mark(firsts[i] + played.length)}>
                        <span className="sr-only">{spoken(tail)}</span>
                      </span>
                    )}
                    {/* The sentence answers the pointer as the evening's first part does, so the words are a way in too. */}
                    <span className={`ev-said${words.quiet ? " quiet" : ""}`} aria-hidden="true" ref={(el) => { said.current[i] = el; }} {...leads}>
                      <b>{words.hours}</b>
                      <span className="ev-what">{words.what}</span>
                      {words.hot && <RanHot />}
                    </span>
                  </>
                ) : <span className="ev-none">{e.today ? "Nothing yet" : "Nothing ran"}</span>}
              </span>
            </li>
          );
        })}
      </ul>
      {/* The week by game in one quiet line, most played first. Only the blue game and the faint tail need a swatch: every
          other game is the one grey and is named on its rows. A line of one thing would only repeat the total. */}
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
