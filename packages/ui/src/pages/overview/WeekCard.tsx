import type { CSSProperties } from "react";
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
const hourFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric" });
const sixPm = hourFmt.format(new Date(2000, 0, 1, 18));

/** The clock runs at least six hours past 6 PM and stretches to the latest sitting, up to 6 AM. */
const MIN_HOURS = 6;
const MAX_HOURS = 12;
/** The fewest pixels between two named hours, room for "6 PM" beside the next, and the steps between named hours. */
const TICK_PX = 44;
const TICK_STEPS = [1, 2, 3, 6];
/** An hour of the evening on the clock: "6 PM" where it starts, then the bare hour. */
const clock = (h: number) => (h === 18 ? sixPm : h === 24 ? hourFmt.format(new Date(2000, 0, 1, 0)) : hourFmt.formatToParts(new Date(2000, 0, 1, h % 24)).find((x) => x.type === "hour")?.value ?? "");
/** Hours after 6 PM where midnight falls: past it, the lanes are shaded as late night. */
const MIDNIGHT = 6;

/** A game's initials ("BG" for Baldur's Gate 3), so the badge stays two letters at most. */
export const initials = (game: string) => game.split(/[\s-]+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

const whatRan = (s: EveningSession) => s.game ?? (s.kind === "background" ? "Background tasks" : "Busy");
/** Hours in tenths, and minutes under an hour, so a short evening never reads "0 h". */
const ranFor = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${hours(h)} h`);

/** A background task shorter than this is left off the chart: a few minutes of an update isn't worth a mark. */
const SLIVER = 1 / 3;

/** One sitting on an evening's clock. `top` is the week's most played game, the chart's one blue. */
interface Sitting { name: string; game: string | null; start: number; hours: number; from: number; to: number; hot: boolean; background: boolean; top: boolean }

interface Evening {
  day: number;
  /** The last evening shown is today's, named "Today" as Home's other charts name it. */
  today: boolean;
  /** In the order they ran. */
  sittings: Sitting[];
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
    const background = s.kind === "background";
    return { name: whatRan(s), game: s.game, start: s.start, hours: s.hours, from: at(s.start), to: at(s.start + s.hours), hot: s.kind === "hot", background, top: !background && whatRan(s) === top };
  });
  return { day: d.day, today, sittings };
}

/** The evening in words: the hours played, the game that took most of them, and how many more there were. */
function saidOf(e: Evening): { hours: string; what: string; hot: boolean; quiet: boolean } {
  const by = new Map<string, number>();
  for (const s of e.sittings) if (!s.background) by.set(s.name, (by.get(s.name) ?? 0) + s.hours);
  const games = [...by].sort((a, b) => b[1] - a[1]);
  if (!games.length) return { hours: ranFor(e.sittings.reduce((n, s) => n + s.hours, 0)), what: "Background tasks", hot: false, quiet: true };
  const what = games.length === 1 ? games[0][0] : `${games[0][0]} and ${games.length - 1} more`;
  return { hours: ranFor(games.reduce((n, g) => n + g[1], 0)), what, hot: e.sittings.some((s) => s.hot), quiet: false };
}

/** A sitting's card: the evening, then each sitting in the order it ran with its clock and hours, the pointed one marked. */
function sittingTip(e: Evening, k: number): TipContent {
  const color = (s: Sitting) => (s.top ? "var(--hi)" : s.background ? "var(--data-faint)" : "var(--game-c)");
  const played = e.sittings.filter((s) => !s.background);
  return {
    title: e.today ? "Today" : longWeekday(e.day),
    rows: [
      ...e.sittings.map((s, j) => ({ name: `${s.name}, ${clockSpan(s.from, s.to)}`, value: ranFor(s.hours), color: color(s), on: e.sittings.length > 1 && j === k })),
      ...(new Set(played.map((s) => s.name)).size > 1 ? [{ name: "Played", value: ranFor(played.reduce((n, s) => n + s.hours, 0)) }] : []),
    ],
    note: e.sittings[k].hot ? "Ran hot" : undefined,
  };
}

const spoken = (s: Sitting) => `${s.name}${s.hot ? ", ran hot" : ""}, ${clockSpan(s.from, s.to)}, ${ranFor(s.hours)}`;

/** "Ran hot" in words after the warm mark, the one way every Home chart says it. */
const RanHot = () => <span className="ev-hot"><span className="warm-mark"><svg viewBox="0 0 10 10" width="8" height="8"><path d="M5 1.5 9 8.5H1z" fill="currentColor" /></svg></span>ran hot</span>;

/** The line under the rows names this many games with their week's hours, and counts the rest together. */
const KEY_GAMES = 3;

/**
 * One row per evening: the day, the evening in words, then its clock from 6 PM with a pill for each sitting where it
 * ran. Every evening shares the clock along the top, so the eye can run down a column and see which nights ran late.
 */
function Evenings({ days, grow }: { days: EveningDay[]; grow: boolean }) {
  const games = weekGames(days);
  const top = games[0]?.name;
  const evenings = days.map((d, i) => eveningOf(d, top, i === days.length - 1));
  const lead = useLeads();
  const all = evenings.flatMap((e) => e.sittings.map((_, k) => ({ e, k })));
  const firsts = evenings.map((_, i) => evenings.slice(0, i).reduce((n, e) => n + e.sittings.length, 0));
  const m = useMarks({
    n: all.length,
    tip: (i) => sittingTip(all[i].e, all[i].k),
    // A game opens its page; a background task or a busy stretch opens that evening in Logs, on the part it kept busy.
    onPick: (i) => {
      const { e, k } = all[i], s = e.sittings[k];
      if (s.game) lead.game(s.game); else lead.logs(s.background ? "cpu" : "gpu", e.day);
    },
  });
  const background = evenings.flatMap((e) => e.sittings).filter((s) => s.background).reduce((n, s) => n + s.hours, 0);
  const rest = games.slice(KEY_GAMES);
  const end = Math.max(0, ...evenings.flatMap((e) => e.sittings.map((s) => s.start + s.hours)));
  const axis = Math.min(MAX_HOURS, Math.max(MIN_HOURS, Math.ceil(end)));
  const [lane, box] = useBox<HTMLSpanElement>();
  // A narrow clock names every second, third or sixth hour, so "6 PM" and the hours after it never run together.
  const step = box ? (TICK_STEPS.find((n) => (box.w / axis) * n >= TICK_PX) ?? TICK_STEPS.at(-1)!) : 2;
  const marks = Array.from({ length: Math.floor(axis / step) + 1 }, (_, i) => i * step);
  const lines = [
    ...(axis > MIDNIGHT ? [<i key="late" className="ev-late" style={{ "--h": MIDNIGHT } as CSSProperties} aria-hidden="true" />] : []),
    ...marks.map((h) => <i key={h} className={h ? "ev-hr" : "ev-hr start"} style={{ "--h": h } as CSSProperties} aria-hidden="true" />),
  ];

  return (
    <div className={`ev${grow ? " grow" : ""}`} style={{ "--max": axis } as CSSProperties}>
      <span className="ev-clock" aria-hidden="true" ref={lane}>
        {marks.map((h) => <span key={h} className={h === axis ? "end" : undefined} style={{ "--h": h } as CSSProperties}>{clock(18 + h)}</span>)}
      </span>
      <ul className="ev-rows" aria-label="What ran each evening" {...m.groupProps}>
        {evenings.map((e, i) => {
          const words = e.sittings.length ? saidOf(e) : null;
          const first = m.mark(firsts[i]);
          return (
            <li key={e.day} className="ev-row" style={{ "--i": i } as CSSProperties}>
              <span className="ev-day">{e.today ? "Today" : weekday(e.day)}</span>
              {words ? (
                // The words answer the pointer as the evening's first sitting does, so they're a way in too.
                <span className={`ev-said${words.quiet ? " quiet" : ""}`} aria-hidden="true"
                  onPointerEnter={first.onPointerEnter} onPointerDown={first.onPointerDown} onPointerLeave={first.onPointerLeave} onClick={first.onClick}>
                  <b>{words.hours}</b>
                  <span className="ev-what">{words.what}</span>
                  {words.hot && <RanHot />}
                </span>
              ) : <span className="ev-none">{e.today ? "Nothing yet" : "Nothing ran"}</span>}
              <span className="ev-lane">
                {lines}
                {e.sittings.map((s, k) => (
                  <span key={s.from} className={`ev-part${s.top ? " top" : ""}${s.hot ? " hot" : ""}${s.background ? " background" : ""}`}
                    style={{ "--s": Math.min(s.start, axis), "--d": Math.max(0, Math.min(s.hours, axis - s.start)) } as CSSProperties} {...(k ? m.mark(firsts[i] + k) : first)}>
                    <span className="sr-only">{spoken(s)}</span>
                  </span>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
      {/* The week by game in one quiet line, most played first. Only the blue game and the faint background tasks need a
          swatch: every other game is the one grey. A line of one thing would only repeat the total. */}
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
