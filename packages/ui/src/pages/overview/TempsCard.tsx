import type { CSSProperties } from "react";
import { graphicsWord, tempMark, type PC, type DayTemps, type TempSubject, type WeekTemps } from "@rig/core";
import { useTemp, useTempUnit } from "../../state";
import { useTip, type TipContent } from "../../components/Tip";
import { CardHead, EmptyNote, longWeekday, useGrowOnce, weekday, type LegendMark } from "./parts";

export type TempsStyle = "caps" | "rows" | "big";
type Series = "idle" | "typical" | "peak";

export interface TempsOptions {
  style?: TempsStyle;
  /** Days to show, the newest last. */
  days?: number;
  show?: Partial<Record<Series, boolean>>;
  figure?: boolean;
  /** Names each row or mark where it sits: Peak, Gaming, Idle. */
  names?: boolean;
  /** A small tile: the hottest figure over a strip of the days' peaks. */
  compact?: boolean;
  /** A narrow tile: the pills name their rows under the days, not beside them. */
  narrow?: boolean;
}

/** `gpu`: the graphics part's name, "Graphics" on a laptop. */
const labelsOf = (subject: TempSubject, gpu: string): Record<Series, string> =>
  subject === "gpu" ? { idle: `${gpu}, idle`, typical: `${gpu}, gaming`, peak: `${gpu}, peak` } : { idle: "Idle processor", typical: "Busy processor", peak: "Peak processor" };

const columns: Record<TempSubject, Record<Series, string>> = { gpu: { idle: "Idle", typical: "Gaming", peak: "Peak" }, cpu: { idle: "Idle", typical: "Busy", peak: "Peak" } };
const marks: Record<Series, LegendMark> = { idle: "c", typical: "a", peak: "b" };
const ALL: Series[] = ["idle", "typical", "peak"];

/** Days within this many degrees of the hottest sit level with it, so a degree's wobble never reads as a misaligned column. */
const LEVEL_DEG = 2;
/** How many degrees cooler than that a day must be to drop the whole way. */
const DROP_DEG = 20;
/** 0 sits level with the hottest day, 1 drops as far as the stylesheet lets the column spare. */
const dropOf = (top: number, v: number) => Math.min(1, Math.max(0, top - v - LEVEL_DEG) / DROP_DEG);

const hasReadings = (d: DayTemps, series: Series[]) => series.some((s) => d[s] != null);
const leadOf = (series: Series[]): Series => (series.includes("peak") ? "peak" : series.includes("typical") ? "typical" : "idle");

function describe(days: DayTemps[], l: Record<Series, string>, series: Series[], temp: ReturnType<typeof useTemp>) {
  return days.map((d) => {
    const figures = series.filter((s) => d[s] != null).map((s) => `${l[s]} ${temp(d[s])}`);
    return `${longWeekday(d.day)}: ${figures.length ? figures.join(", ") : "no readings"}`;
  }).join(". ");
}

interface ChartProps { days: DayTemps[]; subject: TempSubject; names: Record<Series, string>; series: Series[]; peak: number | null; grow: boolean; keyed: boolean }

const keyColor: Record<Series, string> = { idle: "var(--s-c)", typical: "var(--s-mark-a)", peak: "var(--s-b)" };

/** One day's card: the day, then each figure shown, idle to peak. */
function useDayTip({ days, subject, series, peak }: Pick<ChartProps, "days" | "subject" | "series" | "peak">) {
  const t = useTip();
  const temp = useTemp();
  const last = days.length - 1;
  const tip = (d: DayTemps, i: number): TipContent => {
    const rows = series.filter((s) => d[s] != null).map((s) => ({ name: columns[subject][s], value: temp(d[s], { mark: "degree" }), color: keyColor[s] }));
    const hottest = d.peak != null && d.peak === peak && series.includes("peak");
    return { title: i === last ? "Today" : longWeekday(d.day), rows, note: !rows.length ? "No readings this day" : hottest ? `The hottest of the ${days.length} days` : undefined };
  };
  return { on: (d: DayTemps, i: number) => t.on(tip(d, i)), node: t.node };
}

/** One column per day: a thin track holding peak, typical and idle as capsules, the cooler days lower. Missing figures leave a gap. */
function CapsuleChart({ days, subject, names, series, peak, grow, keyed }: ChartProps) {
  const temp = useTemp();
  const tip = useDayTip({ days, subject, series, peak });
  const bare = (v: number) => temp(v, { mark: "none" });
  const lead = leadOf(series);
  const tops = days.map((d) => d[lead]).filter((v): v is number => v != null);
  const top = tops.length ? Math.max(...tops) : 0;
  const last = days.length - 1;
  const order = (["peak", "typical", "idle"] as Series[]).filter((s) => series.includes(s));
  // Each row is named once, beside the first day that has every row, at that day's height: no key to look up.
  const first = keyed ? days.find((d) => order.every((s) => d[s] != null)) : undefined;
  const most = Math.max(0, ...days.map((d) => dropOf(top, d[lead] ?? top)));
  return (
    <div className={`pl-caps${grow ? " grow" : ""}${first ? " keyed" : ""}`} role="img" aria-label={describe(days, names, series, temp)} style={{ "--n": days.length, "--rows": order.length, "--most": most.toFixed(3) } as CSSProperties}>
      {first && (
        <div className="pl-cap-col pl-cap-key" aria-hidden="true" style={{ "--lift": dropOf(top, first[lead] ?? top).toFixed(3) } as CSSProperties}>
          <i className="pl-cap-lift" />
          <div className="pl-cap-stack">{order.flatMap((s, k) => [...(k ? [<i key={`dot${k}`} />] : []), <span key={s} className={`pl-cap-name ${marks[s]}`}>{columns[subject][s]}</span>])}</div>
        </div>
      )}
      {days.map((d, i) => {
        const caps = order.flatMap((s) => (d[s] != null ? [<span key={s} className={`pl-cap ${marks[s]}${s === "peak" && d.peak === peak ? " top" : ""}`}>{bare(d[s]!)}</span>] : []));
        const lift = dropOf(top, d[lead] ?? top);
        return (
          <div key={d.day} className={`pl-cap-col${i === last ? " today" : ""}`} style={{ "--i": i, "--lift": lift.toFixed(3) } as CSSProperties} {...tip.on(d, i)}>
            <i className="pl-cap-lift" aria-hidden="true" />
            {hasReadings(d, series) && <div className="pl-cap-stack">{caps.flatMap((c, k) => (k ? [<i key={`dot${k}`} />, c] : [c]))}</div>}
            <small>{weekday(d.day)}</small>
          </div>
        );
      })}
      {tip.node}
    </div>
  );
}

/**
 * One row per day, the way a weather app lists a forecast: the day's coolest figure, a track with the day's range on a
 * scale all the days share, and its hottest figure. A dot on the range marks the middle figure when all three show.
 */
function RangeRows({ days, subject, names, series, peak, grow, keyed }: ChartProps) {
  const temp = useTemp();
  const tip = useDayTip({ days, subject, series, peak });
  const deg = (v: number) => temp(v, { mark: "degree" });
  const all = days.flatMap((d) => series.map((s) => d[s])).filter((v): v is number => v != null);
  const lo = Math.min(...all), span = Math.max(1, Math.max(...all) - lo);
  const at = (c: number) => ((c - lo) / span) * 100;
  const last = days.length - 1;
  const ends = series.length > 1 ? [series[0], series[series.length - 1]] : [null, series[0]];
  const middle = series.length === 3 ? series[1] : null;
  return (
    <div className={`pl-fc${grow ? " grow" : ""}`} role="img" aria-label={describe(days, names, series, temp)}>
      {keyed && (
        <div className="pl-fc-row pl-fc-head" aria-hidden="true">
          <span />
          <span className="pl-fc-lo">{ends[0] ? columns[subject][ends[0]] : ""}</span>
          <span className="pl-fc-key">{middle && <><i />{columns[subject][middle]}</>}</span>
          <span className="pl-fc-hi">{columns[subject][ends[1]!]}</span>
        </div>
      )}
      {days.map((d, i) => {
        const shown = series.map((s) => d[s]).filter((v): v is number => v != null);
        const from = Math.min(...shown), to = Math.max(...shown);
        const mid = middle ? d[middle] : null;
        const hot = d.peak != null && d.peak === peak && series.includes("peak");
        return (
          <div key={d.day} className={`pl-fc-row${i === last ? " today" : ""}${hot ? " top" : ""}`} style={{ "--i": i } as CSSProperties} {...tip.on(d, i)}>
            <span className="pl-fc-day">{i === last ? "Today" : weekday(d.day)}</span>
            <span className="pl-fc-lo">{shown.length > 1 ? deg(from) : ""}</span>
            <span className="pl-fc-track">
              {shown.length > 0 && <i className="pl-fc-range" style={{ left: `${at(from)}%`, width: `${at(to) - at(from)}%` }} />}
              {mid != null && shown.length === 3 && <i className="pl-fc-dot" style={{ left: `${at(mid)}%` }} />}
            </span>
            <span className="pl-fc-hi">{shown.length ? deg(to) : "–"}</span>
          </div>
        );
      })}
      {tip.node}
    </div>
  );
}

/** Each day's lead figure large, with the others small under it. */
function BigNumbers({ days, subject, names, series, peak, grow }: ChartProps) {
  const temp = useTemp();
  const tip = useDayTip({ days, subject, series, peak });
  const lead = leadOf(series);
  const rest = series.filter((s) => s !== lead);
  const last = days.length - 1;
  const vals = days.map((d) => d[lead]).filter((v): v is number => v != null);
  const lo = Math.min(...vals) - 10, hi = Math.max(...vals);
  return (
    <div className={`pl-big${grow ? " grow" : ""}`} role="img" aria-label={describe(days, names, series, temp)} style={{ "--n": days.length } as CSSProperties}>
      {days.map((d, i) => (
        <div key={d.day} className={`pl-big-day${i === last ? " today" : ""}`} style={{ "--i": i } as CSSProperties} {...tip.on(d, i)}>
          <small>{weekday(d.day)}</small>
          <i className={`pl-big-bar${lead === "peak" && d.peak != null && d.peak === peak ? " top" : ""}`}><i style={{ height: d[lead] == null ? 0 : `${Math.max(6, ((d[lead]! - lo) / Math.max(1, hi - lo)) * 100)}%` }} /></i>
          <b className={lead === "peak" && d.peak != null && d.peak === peak ? "top" : undefined}>{d[lead] == null ? "–" : temp(d[lead], { mark: "degree" })}</b>
          {rest.map((s) => <span key={s}><i className={marks[s]} />{d[s] == null ? "–" : temp(d[s], { mark: "degree" })}</span>)}
        </div>
      ))}
      {tip.node}
    </div>
  );
}

/** A strip of the days' lead figures for a small tile, the hottest day marked. */
function PeakStrip({ days, subject, names, series, peak }: ChartProps) {
  const temp = useTemp();
  const tip = useDayTip({ days, subject, series, peak });
  const lead = leadOf(series);
  const vals = days.map((d) => d[lead]).filter((v): v is number => v != null);
  const lo = Math.min(...vals) - 8, hi = Math.max(...vals);
  return (
    <div className="pl-strip" role="img" aria-label={describe(days, names, [lead], temp)}>
      {days.map((d, i) => (
        <span key={d.day} className={d[lead] != null && d[lead] === peak ? "top" : undefined} {...tip.on(d, i)}>
          <b>{d[lead] == null ? "" : temp(d[lead], { mark: "none" })}</b>
          <span className="pl-strip-track"><i style={{ height: d[lead] == null ? 0 : `${Math.max(8, ((d[lead]! - lo) / Math.max(1, hi - lo)) * 100)}%` }} /></span>
          <small>{weekday(d.day).slice(0, 1)}<span>{weekday(d.day).slice(1, 2)}</span></small>
        </span>
      ))}
      {tip.node}
    </div>
  );
}

const charts: Record<TempsStyle, (p: ChartProps) => JSX.Element> = { caps: CapsuleChart, rows: RangeRows, big: BigNumbers };

/** The week's temperatures per day. `temps` is null while history loads. */
export function TempsCard({ temps, name, style = "caps", days: count = 7, show, figure = true, names: keyed = true, compact = false, narrow = false, kind, limits }: { temps: WeekTemps | null; name: string; kind?: PC["kind"]; limits?: Partial<Record<TempSubject, number>> } & TempsOptions) {
  const grow = useGrowOnce(`home-temps-${style}`);
  const temp = useTemp();
  const unit = useTempUnit();
  const subject = temps?.subject ?? "gpu";
  const names = labelsOf(subject, graphicsWord(kind));
  const picked = ALL.filter((s) => show?.[s] !== false);
  const series = picked.length ? picked : ["peak" as Series];
  const days = temps ? temps.days.slice(-Math.max(1, count)) : [];
  const peaks = days.map((d) => d.peak).filter((v): v is number => v != null);
  const peak = peaks.length ? Math.max(...peaks) : null;
  const any = days.some((d) => hasReadings(d, series));
  const Chart = compact ? PeakStrip : charts[style];
  // A narrow tile has no room to name the rows beside the pills, so it names them under the days instead.
  const under = keyed && narrow && !compact && style === "caps";
  const part = subject === "gpu" ? graphicsWord(kind) : "Processor";
  // Every figure is the one part's, and its limit is the yardstick for the red one.
  const limit = limits?.[subject];
  const note = compact ? `${columns[subject][leadOf(series)]} each day, ${tempMark(unit)}`
    : `${part}, ${count === 7 ? "each day" : `last ${count} days`}, ${tempMark(unit)}${limit ? ` · limit ${temp(limit, { mark: "degree" })}` : ""}`;
  return (
    <section className={`f-pane bl-temps${compact ? " compact" : ""}`} aria-busy={!temps || undefined}>
      <CardHead title={count === 7 ? "Temperatures this week" : "Temperatures, day by day"} note={note} figure={figure && any && peak != null ? { value: temp(peak, { mark: "degree" }), label: "Hottest", tone: "look" } : undefined} />
      {!temps && <div className="pl-wait" aria-hidden="true" />}
      {temps && (any ? (
        <>
          <Chart days={days} subject={subject} names={names} series={series} peak={peak} grow={grow} keyed={keyed && !under} />
          {keyed && !compact && style === "big" && <p className="pl-key">{series.map((s) => <span key={s}><i className={marks[s]} />{names[s]}</span>)}</p>}
          {under && <p className="pl-key pl-key-caps" aria-hidden="true">{[...series].reverse().map((s) => <span key={s}><i className={marks[s]} />{columns[subject][s]}</span>)}</p>}
        </>
      ) : (
        <EmptyNote>Rig is still learning this week. Each day's temperatures show up here once {name} has run for a while.</EmptyNote>
      ))}
    </section>
  );
}
