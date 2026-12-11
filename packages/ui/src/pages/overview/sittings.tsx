import type { EveningDay, EveningSession, PlayFrom } from "@rig/core";
import { useMarks, type TipContent } from "../../components/Tip";
import { clockSpan, hours, longWeekday, useLeads } from "./parts";

/*
 * What the play widget's two styles share: the week's sittings and the games that took them, a sitting's card and
 * sentence, where a click leads, and the key under the chart. The calendar (WeekCard.tsx) and the clock dials
 * (WeekDials.tsx) only draw them.
 */

const HOUR = 3_600_000;
const hourFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric" });
/** An hour of the day as a clock's label, always with its AM or PM where the viewer's clock has them: "6 PM", "12 AM". */
export const hourLabel = (h: number) => hourFmt.format(new Date(2000, 0, 1, ((h % 24) + 24) % 24));

export const whatRan = (s: EveningSession) => s.game ?? (s.kind === "background" ? "Background tasks" : "Busy");
/** Hours in tenths, and minutes under an hour, so a short sitting never reads "0 h". */
export const ranFor = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${hours(h)} h`);

/** How a sitting is drawn: the week's most played game in blue, any other game in the one grey, a background task faint. */
export type Tone = "top" | "other" | "background";

/** One sitting: where it starts and how long it ran, in hours after the day opened (`s.start`, `s.hours`), and its clock. */
export interface Sitting { s: EveningSession; name: string; tone: Tone; hot: boolean; from: number; to: number }

export interface Evening {
  day: number;
  /** The last day shown is today's, named "Today" as Home's other charts name it. */
  today: boolean;
  /** The day's sittings in the order they ran. */
  sittings: Sitting[];
  /** Hours played that day, background tasks left out. */
  played: number;
}

/** What was played over the days shown, most played first. A busy stretch with no game counts as "Busy". */
export function weekGames(days: readonly EveningDay[]): { name: string; hours: number }[] {
  const by = new Map<string, number>();
  for (const s of days.flatMap((d) => d.sessions)) if (s.kind !== "background") by.set(whatRan(s), (by.get(whatRan(s)) ?? 0) + s.hours);
  return [...by].map(([name, h]) => ({ name, hours: h })).sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name));
}

function eveningOf(d: EveningDay, top: string | undefined, today: boolean, opens: PlayFrom): Evening {
  // The hours after the day opened as a moment, the same way weekEvenings counts them.
  const at = (h: number) => d.day + (opens + h) * HOUR;
  const sittings = [...d.sessions].sort((a, b) => a.start - b.start).map((s): Sitting => {
    const name = whatRan(s);
    const tone: Tone = s.kind === "background" ? "background" : name === top ? "top" : "other";
    return { s, name, tone, hot: s.kind === "hot", from: at(s.start), to: at(s.start + s.hours) };
  });
  return { day: d.day, today, sittings, played: sittings.filter((x) => x.tone !== "background").reduce((n, x) => n + x.s.hours, 0) };
}

export const dayName = (e: Evening) => (e.today ? "Today" : longWeekday(e.day));

/** A sitting's card: the day, then what ran with its clock and hours, and the day's hours played when it had more. */
function sittingTip(e: Evening, x: Sitting, blue: string): TipContent {
  const color = x.tone === "top" ? blue : x.tone === "background" ? "var(--data-faint)" : "var(--ev-other)";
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
export const spoken = (x: Sitting) => `${x.name}${x.hot ? ", ran hot" : ""}, ${clockSpan(x.from, x.to)}, ${ranFor(x.s.hours)}`;

export const WarmMark = () => <span className="warm-mark"><svg viewBox="0 0 10 10" width="8" height="8"><path d="M5 1.5 9 8.5H1z" fill="currentColor" /></svg></span>;

/**
 * The week's days as either style draws them, the games that took them, and every sitting as one mark: hover, a tap and
 * the arrow keys show its card, stepping from one day's last sitting into the next day's first, and Enter or a click
 * opens the game, or for a background task or a busy stretch, that day in Logs on the part it kept busy. `blue` is the
 * colour the style draws the week's most played game in, for its card's swatch.
 */
export function useWeek(days: EveningDay[], opens: PlayFrom, blue: string) {
  const games = weekGames(days);
  const top = games[0]?.name;
  const evenings = days.map((d, i) => eveningOf(d, top, i === days.length - 1, opens));
  const lead = useLeads();
  const all = evenings.flatMap((e) => e.sittings.map((x) => ({ e, x })));
  const firsts = evenings.map((_, i) => evenings.slice(0, i).reduce((n, e) => n + e.sittings.length, 0));
  const marks = useMarks({
    n: all.length,
    tip: (i) => sittingTip(all[i].e, all[i].x, blue),
    onPick: (i) => {
      const { e, x } = all[i];
      if (x.s.game) lead.game(x.s.game); else lead.logs(x.tone === "background" ? "cpu" : "gpu", e.day);
    },
  });
  const background = evenings.flatMap((e) => e.sittings).filter((x) => x.tone === "background").reduce((n, x) => n + x.s.hours, 0);
  /** The props for the `k`th sitting of the `i`th day. */
  const mark = (i: number, k: number) => marks.mark(firsts[i] + k);
  const label = opens === 18 ? "What ran each evening" : "What ran each day";
  return { games, top, evenings, background, mark, marks, label };
}

/** The line under the chart names this many games with their week's hours, and counts the rest together. */
const KEY_GAMES = 3;

/**
 * The week by game in one quiet line, most played first. Only the blue game and the faint background tasks need a
 * swatch: every other game is the one grey. A line of one thing would only repeat the total.
 */
export function Key({ games, top, background }: { games: { name: string; hours: number }[]; top: string | undefined; background: number }) {
  if (games.length + Number(background > 0) < 2) return null;
  const rest = games.slice(KEY_GAMES);
  return (
    <ul className="ev-key" aria-label="Games">
      {games.slice(0, KEY_GAMES).map((g) => <li key={g.name} className={g.name === top ? "top" : undefined}>{g.name === top && <i aria-hidden="true" />}<span>{g.name}</span> <b>{ranFor(g.hours)}</b></li>)}
      {rest.length > 0 && <li><span>{rest.length} more {rest.length === 1 ? "game" : "games"}</span> <b>{ranFor(rest.reduce((n, g) => n + g.hours, 0))}</b></li>}
      {background > 0 && <li className="background"><i aria-hidden="true" /><span>Background tasks</span> <b>{ranFor(background)}</b></li>}
    </ul>
  );
}
