import type { CSSProperties } from "react";
import { graphicsWord, tempMark, toUnit, type PC, type DayTemps, type TempSubject, type WeekTemps } from "@rig/core";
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
}

/** `gpu`: the graphics part's name, "Graphics" on a laptop. */
const labelsOf = (subject: TempSubject, gpu: string): Record<Series, string> =>
  subject === "gpu" ? { idle: "Idle processor", typical: `${gpu}, gaming`, peak: `${gpu}, peak` } : { idle: "Idle processor", typical: "Busy processor", peak: "Peak processor" };

const columns: Record<TempSubject, Record<Series, string>> = { gpu: { idle: "Idle", typical: "Gaming", peak: "Peak" }, cpu: { idle: "Idle", typical: "Busy", peak: "Peak" } };
const marks: Record<Series, LegendMark> = { idle: "c", typical: "a", peak: "b" };
const ALL: Series[] = ["idle", "typical", "peak"];

/** Gridlines every this many degrees of the viewer's unit. */
const STEP = 10;
/** Cooler days sit lower, 9 px per degree, squeezed so the coolest day drops no more than this. The stylesheet scales it to the tile. */
const MAX_LIFT = 90;
const PX_PER_DEG = 9;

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
  const low = tops.length ? Math.min(...tops) : top;
  const perDeg = Math.min(PX_PER_DEG, MAX_LIFT / Math.max(1, top - low));
  const last = days.length - 1;
  const order = (["peak", "typical", "idle"] as Series[]).filter((s) => series.includes(s));
  // Each row is named once, beside the first day that has every row, at that day's height: no key to look up.
  const first = keyed ? days.find((d) => order.every((s) => d[s] != null)) : undefined;
  return (
    <div className={`pl-caps${grow ? " grow" : ""}${first ? " keyed" : ""}`} role="img" aria-label={describe(days, names, series, temp)} style={{ "--n": days.length } as CSSProperties}>
      {first && (
        <div className="pl-cap-col pl-cap-key" aria-hidden="true" style={{ "--lift": (((top - (first[lead] ?? low)) * perDeg) / MAX_LIFT).toFixed(3) } as CSSProperties}>
          <div className="pl-cap-stack">{order.flatMap((s, k) => [...(k ? [<i key={`dot${k}`} />] : []), <span key={s} className={`pl-cap-name ${marks[s]}`}>{columns[subject][s]}</span>])}</div>
        </div>
      )}
      {days.map((d, i) => {
        const caps = order.flatMap((s) => (d[s] != null ? [<span key={s} className={`pl-cap ${marks[s]}${s === "peak" && d.peak === peak ? " top" : ""}`}>{bare(d[s]!)}</span>] : []));
        const lift = ((top - (d[lead] ?? low)) * perDeg) / MAX_LIFT;
        return (
          <div key={d.day} className={`pl-cap-col${i === last ? " today" : ""}`} style={{ "--i": i, "--lift": lift.toFixed(3) } as CSSProperties} {...tip.on(d, i)}>
            {hasReadings(d, series) && <div className="pl-cap-stack">{caps.flatMap((c, k) => (k ? [<i key={`dot${k}`} />, c] : [c]))}</div>}
            <small>{weekday(d.day)}</small>
          </div>
        );
      })}
      {tip.node}
    </div>
  );
}

/** One row per day: a line from idle to peak on a shared scale, with the figures in columns beside it. */
function RangeRows({ days, subject, names, series, peak, grow }: ChartProps) {
  const temp = useTemp();
  const unit = useTempUnit();
  const bare = (v: number | null) => (v == null ? "" : temp(v, { mark: "none" }));
  const all = days.flatMap((d) => series.map((s) => d[s])).filter((v): v is number => v != null).map((v) => toUnit(v, unit));
  const lo = Math.floor((Math.min(...all) - 1) / STEP) * STEP;
  const hi = Math.ceil((Math.max(...all) + 1) / STEP) * STEP;
  const at = (c: number) => ((toUnit(c, unit) - lo) / (hi - lo)) * 100;
  const ticks = Array.from({ length: (hi - lo) / STEP + 1 }, (_, k) => lo + k * STEP);
  const last = days.length - 1;
  return (
    <div className={`pl-rt${grow ? " grow" : ""}`} role="img" aria-label={describe(days, names, series, temp)} style={{ "--ticks": ticks.length - 1, "--cols": series.length } as CSSProperties}>
      <div className="pl-rt-row pl-rt-head">
        <span />
        <span className="pl-rt-scale">{ticks.map((t) => <span key={t}>{t}°</span>)}</span>
        {series.map((s) => <span key={s}>{columns[subject][s]}</span>)}
      </div>
      {days.map((d, i) => {
        const shown = series.map((s) => d[s]).filter((v): v is number => v != null);
        const from = Math.min(...shown), to = Math.max(...shown);
        return (
          <div key={d.day} className={`pl-rt-row${i === last ? " today" : ""}`} style={{ "--i": i } as CSSProperties}>
            <span className="pl-rt-day">{weekday(d.day)}</span>
            <span className="pl-rt-plot">
              {shown.length > 1 && <i className="pl-rt-range" style={{ left: `${at(from)}%`, width: `${at(to) - at(from)}%` }} />}
              {series.map((s) => d[s] != null && <i key={s} className={`pl-rt-mark ${marks[s]}`} style={{ left: `${at(d[s]!)}%` }} />)}
            </span>
            {series.map((s) => <span key={s} className={`pl-rt-n${s === "peak" ? " b" : ""}${s === "peak" && d.peak != null && d.peak === peak ? " top" : ""}`}>{bare(d[s])}</span>)}
          </div>
        );
      })}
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
          <b className={lead === "peak" && d.peak != null && d.peak === peak ? "top" : undefined}>{d[lead] == null ? "" : temp(d[lead], { mark: "degree" })}</b>
          {rest.map((s) => <span key={s}><i className={marks[s]} />{d[s] == null ? "" : temp(d[s], { mark: "degree" })}</span>)}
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
          <i style={{ height: d[lead] == null ? 0 : `${Math.max(8, ((d[lead]! - lo) / Math.max(1, hi - lo)) * 100)}%` }} />
          <small>{weekday(d.day).slice(0, 2)}</small>
        </span>
      ))}
      {tip.node}
    </div>
  );
}

const charts: Record<TempsStyle, (p: ChartProps) => JSX.Element> = { caps: CapsuleChart, rows: RangeRows, big: BigNumbers };

/** The week's temperatures per day. `temps` is null while history loads. */
export function TempsCard({ temps, name, style = "caps", days: count = 7, show, figure = true, names: keyed = true, compact = false, kind }: { temps: WeekTemps | null; name: string; kind?: PC["kind"] } & TempsOptions) {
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
  const part = subject === "gpu" ? graphicsWord(kind) : "Processor";
  const note = compact ? `${columns[subject][leadOf(series)]} each day, ${tempMark(unit)}` : `${part}${subject === "gpu" && series.includes("idle") ? " and idle processor" : ""}, ${count === 7 ? "each day" : `last ${count} days`}, ${tempMark(unit)}`;
  return (
    <section className={`f-pane bl-temps${compact ? " compact" : ""}`} aria-busy={!temps || undefined}>
      <CardHead title={count === 7 ? "Temperatures this week" : "Temperatures, day by day"} note={note} figure={figure && any && peak != null ? { value: temp(peak), label: "Hottest", tone: "look" } : undefined} />
      {!temps && <div className="pl-wait" aria-hidden="true" />}
      {temps && (any ? (
        <>
          <Chart days={days} subject={subject} names={names} series={series} peak={peak} grow={grow} keyed={keyed} />
          {keyed && !compact && style !== "caps" && <p className="pl-key">{series.map((s) => <span key={s}><i className={marks[s]} />{names[s]}</span>)}</p>}
        </>
      ) : (
        <EmptyNote>Rig is still learning this week. Each day's temperatures show up here once {name} has run for a while.</EmptyNote>
      ))}
    </section>
  );
}
