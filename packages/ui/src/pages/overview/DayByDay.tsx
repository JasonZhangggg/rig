import type { CSSProperties } from "react";
import { graphicsWord, type DayTemps, type EveningDay, type PC, type WeekEvenings, type WeekTemps } from "@rig/core";
import { useTemp } from "../../state";
import { useTip, type TipContent } from "../../components/Tip";
import { Warm } from "../../components/common";
import { CardHead, EmptyNote, hours, longWeekday, useGrowOnce, weekday } from "./parts";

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

/** Where the bar's color turns, in °C: sand while cool, brass through a game's usual warmth, rust only when it ran hot. */
const COOL = 48, WARM = 68, HIGH = 80, HOT = 89;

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
 * Home's week: a bar per day from the PC at rest up to the hottest its graphics card (or processor) got, with what ran
 * that evening under it. The bars share one scale and one run of color, so a hot day stands taller and turns rust at
 * its top; an ordinary day stays sand and brass. `temps` is null while history loads.
 */
export function DayByDay({ temps, evenings, name, kind, days: count = 7, games = true, figure = true, summary = true, compact = false }: { temps: WeekTemps | null; evenings: WeekEvenings | null; name: string; kind?: PC["kind"] } & DayByDayOptions) {
  const grow = useGrowOnce("home-daybyday");
  const temp = useTemp();
  const t = useTip();
  const days = temps ? join(temps, evenings, count) : [];
  const read = days.filter((d) => d.hi != null);
  const min = Math.min(...read.map((d) => d.lo!)), max = Math.max(...read.map((d) => d.hi!));
  const span = Math.max(1, max - min);
  const at = (v: number) => (v - min) / span;
  const top = read.find((d) => d.hi === max);
  const part = temps?.subject === "cpu" ? "processor" : graphicsWord(kind).toLowerCase();
  const last = days.length - 1;
  const stop = (c: number) => `${(at(c) * 100).toFixed(1)}%`;
  const run = `linear-gradient(to top, var(--dd-cool) ${stop(COOL)}, var(--s-a) ${stop(WARM)}, var(--s-a) ${stop(HIGH)}, var(--s-b) ${stop(HOT)})`;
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
  return (
    <section className={`f-pane bl-days${compact ? " compact" : ""}`} aria-busy={!temps || undefined}>
      <CardHead
        title="This week, day by day"
        note={`From at rest to the hottest the ${part} got each day${games && !compact ? ", and what ran that evening" : ""}`}
        figure={figure && top ? { value: temp(top.hi, { mark: "degree" }), label: `Hottest, ${days.indexOf(top) === last ? "today" : longWeekday(top.day)}`, tone: top.hot ? "look" : undefined } : undefined}
      />
      {!temps && <div className="pl-wait" aria-hidden="true" />}
      {temps && (read.length ? (
        <>
          <ol className={`dd${grow ? " grow" : ""}`} style={{ "--n": days.length, "--dd-run": run } as CSSProperties}>
            {days.map((d, i) => {
              const lo = d.lo == null ? 0 : at(d.lo), hi = d.hi == null ? 0 : at(d.hi), h = hi - lo;
              // The color run spans the whole scale, so each bar shows the stretch of it that its own temperatures cover.
              const place = { "--lo": lo.toFixed(4), "--h": h.toFixed(4) } as CSSProperties;
              const bar = { backgroundSize: `100% ${h > 0.02 ? (100 / h).toFixed(1) : 5000}%`, backgroundPositionY: `${h < 0.98 ? (((1 - hi) / (1 - h)) * 100).toFixed(1) : 0}%` } as CSSProperties;
              return (
                <li key={d.day} className={`dd-day${i === last ? " today" : ""}${d.hot ? " hot" : ""}${d === top ? " top" : ""}`} style={{ "--i": i } as CSSProperties} {...t.on(tip(d, i))}>
                  <span className="sr-only">{said(d, i)}</span>
                  <span className="dd-plot" aria-hidden="true">
                    {d.hi != null && (
                      <span className="dd-rail">
                        <span className="dd-span" style={place}>
                          <i className="dd-bar" style={bar} />
                          <b className="dd-hi">{temp(d.hi, { mark: "degree" })}{d.hot && <Warm />}</b>
                          {d.lo !== d.hi && <span className="dd-lo">{temp(d.lo, { mark: "degree" })}</span>}
                        </span>
                      </span>
                    )}
                  </span>
                  <span className="dd-name" aria-hidden="true">{i === last ? "Today" : weekday(d.day)}</span>
                  {games && !compact && (
                    <span className={`dd-ran${d.ran?.background ? " bg" : ""}`} aria-hidden="true">
                      {d.ran ? <><b>{d.ran.background ? "Background" : d.ran.what}</b><small>{hours(d.ran.hours)} h</small></> : <i>–</i>}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
          {summary && !compact && sum > 0 && <p className="dd-sum"><b>{hours(sum)} h</b> played this week{most && by.size > 1 ? <>, most of it in {most}</> : most ? <>, all of it in {most}</> : null}.</p>}
          {t.node}
        </>
      ) : (
        <EmptyNote>Rig is still learning this week. Each day's temperatures, and what ran on {name}, show up here soon.</EmptyNote>
      ))}
    </section>
  );
}
