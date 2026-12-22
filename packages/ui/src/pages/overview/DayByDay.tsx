import type { CSSProperties } from "react";
import { graphicsWord, type DayTemps, type EveningDay, type PC, type WeekEvenings, type WeekTemps } from "@rig/core";
import { useTemp } from "../../state";
import { useMarks, type TipContent } from "../../components/Tip";
import { Warm } from "../../components/common";
import { CardHead, EmptyNote, hours, longWeekday, useGrowOnce, useLeads, weekday, WeekWait, type UnreadWeek } from "./parts";

export interface DayByDayOptions {
  /** Days to show, the newest last. */
  days?: number;
  /** What ran each evening, under its day. */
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
  /** What ran most that evening and the evening's hours in all. */
  ran: { what: string; hours: number; background: boolean } | null;
  hot: boolean;
}

function ranOf(d: EveningDay | undefined): Day["ran"] {
  const by = new Map<string, number>();
  for (const s of d?.sessions ?? []) {
    const what = s.game ?? (s.kind === "background" ? "Background task" : "Busy");
    by.set(what, (by.get(what) ?? 0) + s.hours);
  }
  if (!by.size) return null;
  const played = (d?.sessions ?? []).filter((s) => s.kind !== "background");
  const [what] = [...by].filter(([w]) => !played.length || w !== "Background task").sort((a, b) => b[1] - a[1])[0];
  const sum = (played.length ? played : d!.sessions).reduce((n, s) => n + s.hours, 0);
  return { what, hours: sum, background: !played.length };
}

function join(temps: WeekTemps, evenings: WeekEvenings | null, count: number): Day[] {
  return temps.days.slice(-Math.max(1, count)).map((t) => {
    const e = evenings?.days.find((d) => d.day === t.day);
    const shown = [t.idle, t.typical, t.peak].filter((v): v is number => v != null);
    return {
      day: t.day, temps: t, ran: ranOf(e), hot: !!e?.sessions.some((s) => s.kind === "hot"),
      lo: shown.length ? Math.min(...shown) : null, hi: shown.length ? Math.max(...shown) : null,
    };
  });
}

/**
 * Home's week: a row per day with what ran that evening as a bar as long as its hours, the game's name written beside
 * it, and the hottest the graphics card (or processor) got at the row's end. A bar is one flat color: the needs-a-look
 * color for an evening that ran hot, the calm data color for the rest, grey for a background task. `temps` is null
 * while history loads.
 */
export function DayByDay({ unread, temps, evenings, name, kind, days: count = 7, games = true, figure = true, summary = true, compact = false }: { temps: WeekTemps | null; evenings: WeekEvenings | null; unread?: UnreadWeek; name: string; kind?: PC["kind"] } & DayByDayOptions) {
  const grow = useGrowOnce("home-daybyday");
  const temp = useTemp();
  const lead = useLeads();
  const days = temps ? join(temps, evenings, count) : [];
  const read = days.filter((d) => d.hi != null);
  const max = Math.max(...read.map((d) => d.hi!));
  const top = read.find((d) => d.hi === max);
  const longest = Math.max(1, ...days.map((d) => d.ran?.hours ?? 0));
  const part = temps?.subject === "cpu" ? "processor" : graphicsWord(kind).toLowerCase();
  const last = days.length - 1;
  const played = days.flatMap((d) => (d.ran && !d.ran.background ? [d.ran] : []));
  const sum = played.reduce((n, r) => n + r.hours, 0);
  const by = new Map<string, number>();
  for (const r of played) by.set(r.what, (by.get(r.what) ?? 0) + r.hours);
  const most = [...by].sort((a, b) => b[1] - a[1])[0]?.[0];
  const dayName = (d: Day, i: number) => (i === last ? "Today" : longWeekday(d.day));
  const tip = (d: Day, i: number): TipContent => ({
    title: dayName(d, i),
    rows: [
      ...(d.temps.peak != null ? [{ name: "Hottest", value: temp(d.temps.peak, { mark: "degree" }), color: d.hot ? "var(--s-b)" : "var(--s-mark-a)" }] : []),
      ...(d.temps.typical != null ? [{ name: temps?.subject === "cpu" ? "When busy" : "In games", value: temp(d.temps.typical, { mark: "degree" }) }] : []),
      ...(d.temps.idle != null ? [{ name: "At rest", value: temp(d.temps.idle, { mark: "degree" }) }] : []),
      ...(d.ran ? [{ name: d.ran.what, value: `${hours(d.ran.hours)} h` }] : []),
    ],
    note: d.hi == null ? "No readings this day" : d.hot ? "Ran hot" : undefined,
  });
  const said = (d: Day, i: number) => [
    `${dayName(d, i)}:`,
    d.hi == null ? "no readings." : d.lo === d.hi ? `${temp(d.hi)}.` : `from ${temp(d.lo)} at rest to ${temp(d.hi)} at its hottest.`,
    d.ran ? `${d.ran.what}, ${hours(d.ran.hours)} hours${d.hot ? ", ran hot" : ""}.` : "Nothing ran in the evening.",
  ].join(" ");
  // Each day is a row, so its card sits beside the pointer rather than over the day above. A day opens Logs on that day.
  const m = useMarks({ n: days.length, tip: (i) => tip(days[i], i), side: "beside", onPick: (i) => lead.logs(temps?.subject ?? "gpu", days[i].day) });
  return (
    <section className={`f-pane bl-days${compact ? " compact" : ""}`} aria-busy={(!temps && !unread) || undefined}>
      <CardHead
        title="This week, day by day"
        note={games && !compact ? `What ran each evening, and the hottest the ${part} got that day` : `The hottest the ${part} got each day`}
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
                  ) : <i className="dd-none">{i === last ? "Nothing yet" : "Nothing ran"}</i>}
                </span>
                <b className="dd-hi" aria-hidden="true">{d.hi != null ? <>{temp(d.hi, { mark: "degree" })}{d.hot && <Warm />}</> : "–"}</b>
              </li>
            ))}
          </ol>
          {summary && !compact && sum > 0 && <p className="dd-sum"><b>{hours(sum)} h</b> played this week{most && by.size > 1 ? <>, most of it in {most}</> : most ? <>, all of it in {most}</> : null}.</p>}
          {m.node}
        </>
      ) : (
        <EmptyNote>Rig is still learning this week. Each day's temperatures, and what ran on {name}, show up here soon.</EmptyNote>
      ))}
    </section>
  );
}
