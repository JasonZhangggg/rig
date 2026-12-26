import type { CSSProperties } from "react";
import { graphicsWord, type DayTemps, type EveningDay, type PC, type WeekEvenings, type WeekTemps } from "@rig/core";
import { useTemp } from "../../state";
import { useMarks, type TipContent } from "../../components/Tip";
import { Warm } from "../../components/common";
import { hoursPlayed, ranFor, weekGames } from "./sittings";
import { CardHead, EmptyNote, hours, longWeekday, useGrowOnce, useLeads, weekday, WeekWait, type UnreadWeek } from "./parts";

export interface DayByDayOptions {
  /** Days to show, the newest last. */
  days?: number;
  /** What ran each day, under its name. */
  games?: boolean;
  figure?: boolean;
  /** The line under the days: the hours played and the game that took most of them. */
  summary?: boolean;
  /** A small tile: the days alone, without what ran. */
  compact?: boolean;
}

interface Day {
  day: number;
  /** The low end: the PC at rest, or the coolest figure the day has. */
  lo: number | null;
  hi: number | null;
  temps: DayTemps;
  /** What was played most that day, the day's hours played in all, and each game's. With no game, the work that kept it busy. */
  ran: { what: string; hours: number; background: boolean; each: { name: string; hours: number }[] } | null;
  hot: boolean;
}

function ranOf(d: EveningDay | undefined): Day["ran"] {
  if (!d?.sessions.length) return null;
  const each = weekGames([d]);
  if (each.length) return { what: each[0].name, hours: hoursPlayed([d]), background: false, each };
  const [long] = [...d.sessions].sort((a, b) => b.hours - a.hours);
  const what = long.kind === "background" ? "Background task" : "Busy", hours = d.sessions.reduce((n, s) => n + s.hours, 0);
  return { what, hours, background: true, each: [{ name: what, hours }] };
}

function join(temps: WeekTemps, week: WeekEvenings | null, count: number): Day[] {
  return temps.days.slice(-Math.max(1, count)).map((t) => {
    const e = week?.days.find((d) => d.day === t.day);
    const shown = [t.idle, t.typical, t.peak].filter((v): v is number => v != null);
    return {
      day: t.day, temps: t, ran: ranOf(e), hot: !!e?.sessions.some((s) => s.kind === "hot"),
      lo: shown.length ? Math.min(...shown) : null, hi: shown.length ? Math.max(...shown) : null,
    };
  });
}

/**
 * Home's week: a row per day with what ran that day as a bar as long as its hours, the game's name written beside
 * it, and the hottest the graphics card (or processor) got at the row's end. A bar is one flat color: the needs-a-look
 * color for a day that ran hot, the calm data color for the rest, grey for a background task. `temps` is null
 * while history loads.
 */
export function DayByDay({ unread, temps, week, kind, days: count = 7, games = true, figure = true, summary = true, compact = false }: { temps: WeekTemps | null; week: WeekEvenings | null; unread?: UnreadWeek; kind?: PC["kind"] } & DayByDayOptions) {
  const grow = useGrowOnce("home-daybyday");
  const temp = useTemp();
  const lead = useLeads();
  const days = temps ? join(temps, week, count) : [];
  const read = days.filter((d) => d.hi != null);
  const max = Math.max(...read.map((d) => d.hi!));
  const top = read.find((d) => d.hi === max);
  const longest = Math.max(1, ...days.map((d) => d.ran?.hours ?? 0));
  const part = temps?.subject === "cpu" ? "processor" : graphicsWord(kind).toLowerCase();
  const last = days.length - 1;
  // The same hours and games the Games page and When you played give these days.
  const shown = (week?.days ?? []).slice(-Math.max(1, count));
  const by = weekGames(shown), sum = hoursPlayed(shown), most = by[0]?.name;
  const dayName = (d: Day, i: number) => (i === last ? "Today" : longWeekday(d.day));
  const tip = (d: Day, i: number): TipContent => ({
    title: dayName(d, i),
    rows: [
      ...(d.temps.peak != null ? [{ name: "Hottest", value: temp(d.temps.peak, { mark: "degree" }), color: d.hot ? "var(--s-b)" : "var(--s-mark-a)" }] : []),
      ...(d.temps.typical != null ? [{ name: temps?.subject === "cpu" ? "When busy" : "In games", value: temp(d.temps.typical, { mark: "degree" }) }] : []),
      ...(d.temps.idle != null ? [{ name: "At rest", value: temp(d.temps.idle, { mark: "degree" }) }] : []),
      ...(d.ran?.each ?? []).map((g) => ({ name: g.name, value: ranFor(g.hours) })),
    ],
    note: d.hi == null ? "No readings this day" : d.hot ? "Ran hot" : undefined,
  });
  const said = (d: Day, i: number) => [
    `${dayName(d, i)}:`,
    d.hi == null ? "no readings." : d.lo === d.hi ? `${temp(d.hi)}.` : `from ${temp(d.lo)} at rest to ${temp(d.hi)} at its hottest.`,
    d.ran ? `${d.ran.each.map((g) => `${g.name}, ${ranFor(g.hours)}`).join(", ")}${d.hot ? ", ran hot" : ""}.` : d.hi == null ? "" : "Nothing ran.",
  ].filter(Boolean).join(" ");
  // Each day is a row, so its card sits beside the pointer rather than over the day above. A day opens Logs on that day.
  const m = useMarks({ n: days.length, tip: (i) => tip(days[i], i), side: "beside", onPick: (i) => lead.logs(temps?.subject ?? "gpu", days[i].day) });
  return (
    <section className={`f-pane bl-days${compact ? " compact" : ""}`} aria-busy={(!temps && !unread) || undefined}>
      <CardHead
        title="This week, day by day"
        note={games && !compact ? `What ran each day, and the hottest the ${part} got that day` : `The hottest the ${part} got each day`}
        figure={figure && top ? { value: temp(top.hi, { mark: "degree" }), label: `Hottest, ${days.indexOf(top) === last ? "today" : longWeekday(top.day)}`, tone: top.hot ? "look" : undefined } : undefined}
      />
      {!temps && <WeekWait unread={unread} />}
      {temps && (read.length ? (
        <>
          <ol className={`dd${grow ? " grow" : ""}`} aria-label="Each day" {...m.groupProps}>
            {days.map((d, i) => (
              <li key={d.day} className={`dd-day${i === last ? " today" : ""}${d.hot ? " hot" : ""}${d.ran?.background ? " bg" : ""}`} style={{ "--i": i } as CSSProperties} {...m.mark(i)}>
                <span className="sr-only">{said(d, i)}</span>
                <span className="dd-name" aria-hidden="true">{i === last ? "Today" : weekday(d.day)}</span>
                <span className="dd-run" aria-hidden="true">
                  {d.ran ? (
                    <>
                      <i className="dd-bar" style={{ "--w": (d.ran.hours / longest).toFixed(4) } as CSSProperties} />
                      {games && !compact && <b>{d.ran.what}</b>}
                    </>
                  ) : <i className="dd-none">{i === last ? "Nothing yet" : d.hi == null ? "No readings" : "Nothing ran"}</i>}
                </span>
                <b className="dd-hi" aria-hidden="true">{d.hi != null ? <>{temp(d.hi, { mark: "degree" })}{d.hot && <Warm />}</> : "–"}</b>
              </li>
            ))}
          </ol>
          {summary && !compact && sum > 0 && <p className="dd-sum"><b>{hours(sum)} h</b> played {count >= 7 ? "this week" : `in the last ${count} days`}{most && by.length > 1 ? <>, most of it in {most}</> : most ? <>, all of it in {most}</> : null}.</p>}
          {m.node}
        </>
      ) : (
        <EmptyNote>No readings yet</EmptyNote>
      ))}
    </section>
  );
}
