import type { FanReading, FanTrend } from "@rig/core";
import { useMarks, useTip, type TipContent } from "../../components/Tip";
import { CardHead, EmptyNote, clockSpan, dayOf, longWeekday, useBox, useLeads, weekday, WeekWait, type UnreadWeek } from "./parts";

export type FansStyle = "dots" | "bars" | "rings";

export interface FansOptions {
  style?: FansStyle;
  /** Days of history to chart, four six-hour slices a day. */
  days?: number;
  live?: boolean;
  /** No reading is coming in, so the speeds are from the last one. */
  last?: boolean;
  /** Writes the top speed of these days over the column that reached it. */
  top?: boolean;
  /** Fans left out, by label. */
  off?: readonly string[];
  compact?: boolean;
}

/** A fan past this share of its scale (see load) is working hard enough to mark. */
const BUSY = 0.75;
const ROWS = 6;

interface Headline { fan: FanReading; dir?: "up"; tone: "warn" | "plain" }

// A fan's own top speed isn't reported, so the dial and rings measure against the fastest it has gone, and never less
// than 2,000 rpm, so a slow fan at its usual speed doesn't read as flat out.
const load = (f: FanReading) => f.rpm / Math.max(2000, f.max);
/** Its speed against the fastest Rig has seen it spin, said in words; Windows doesn't give a fan's rated top speed. */
const ofSeen = (f: FanReading) => `${Math.round((f.rpm / Math.max(1, f.max)) * 100)}% of the fastest Rig has seen`;

/**
 * The fastest fan now, as Logs counts it; a fan past BUSY of its scale is marked. The slowest isn't shown: which
 * fan it is changes with every reading and says nothing about the week.
 */
function headlines(fans: readonly FanReading[]): Headline[] {
  const sorted = [...fans].sort((a, b) => b.rpm - a.rpm);
  if (!sorted.length) return [];
  return [{ fan: sorted[0], tone: load(sorted[0]) > BUSY ? "warn" : "plain", dir: sorted.length > 1 ? "up" : undefined }];
}

const thousands = new Intl.NumberFormat(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat();
const rpmParts = (rpm: number): [string, string] => (rpm >= 1000 ? [thousands.format(rpm / 1000), "k"] : [whole.format(Math.round(rpm)), ""]);

/** The last `slices` columns of a trend, scaled again to the fastest of them. */
export function recent(trend: FanTrend, slices: number): FanTrend {
  const columns = trend.columns.slice(-slices);
  const rpms = columns.map((c) => c.rpm).filter((v): v is number => v != null);
  const scale = rpms.length ? Math.max(...rpms) : null;
  return { scale, columns: columns.map((c) => ({ ...c, level: c.rpm == null || !scale ? null : c.rpm / scale })) };
}

function Stat({ fan, dir, tone, last }: Headline & { last?: boolean }) {
  return (
    <div className={`pl-stat ${tone}`}>
      <b>{whole.format(Math.round(fan.rpm))}<small> rpm</small></b>
      <span>{fan.label}{dir && (last ? ", fastest at the last reading" : ", fastest now")}</span>
    </div>
  );
}

/**
 * What the chart covers, by the readings it has: "last 4 days" only when they go back that far, else since the day they
 * start, or today. A PC Rig has watched for an hour has an hour of readings, not four days.
 */
export function covered(trend: FanTrend, now = Date.now()): string {
  const first = trend.columns.findIndex((c) => c.rpm != null);
  if (first <= 0) return `last ${Math.round(trend.columns.length / 4)} days`;
  const from = trend.columns[first].from;
  return dayOf(from) === dayOf(now) ? "today" : `since ${longWeekday(from)}`;
}

const describe = (trend: FanTrend) => `Fastest fan every six hours ${covered(trend).replace(/^last/, "over the last")}, up to ${whole.format(trend.scale ?? 0)} rpm.`;
const lit = (level: number | null, rpm: number | null) => (level == null || !rpm ? 0 : Math.max(1, Math.round(level * ROWS)));

const SLICE_MS = 6 * 3_600_000;

/** A slice's card: its day and its six hours in words, and its fastest fan. */
function sliceTip(trend: FanTrend, c: number): TipContent {
  const col = trend.columns[c];
  const title = `${longWeekday(col.from)}, ${clockSpan(col.from, col.from + SLICE_MS)}`;
  if (col.rpm == null) return { title, note: "No reading" };
  const still = c === trend.columns.length - 1;
  return {
    title,
    rows: [{ name: "Fastest fan", value: `${whole.format(col.rpm)} rpm` }],
    note: still ? "So far" : col.rpm === trend.scale ? "The fastest of these days" : undefined,
  };
}

/** The slice with the week's top speed: the first that reached the scale. */
const topOf = (trend: FanTrend) => trend.columns.findIndex((c) => c.rpm != null && c.rpm === trend.scale);

/**
 * The top speed, written once over the column that reached it, so the chart needs no line under it. Near either edge it
 * lines up with that edge rather than run past it.
 */
function TopSpeed({ trend }: { trend: FanTrend }) {
  const n = trend.columns.length, c = topOf(trend);
  if (c < 0 || trend.scale == null) return null;
  const mid = (c + 0.5) / n;
  const at = mid < 0.15 ? { left: `${(c / n) * 100}%` } : mid > 0.85 ? { right: `${((n - c - 1) / n) * 100}%` } : { left: `${mid * 100}%`, translate: "-50% 0" };
  return <div className="pl-top" aria-hidden="true"><b style={at}>{whole.format(trend.scale)} rpm</b></div>;
}

/** Pixels a short day name and Now each take on the axis, with room to tell them apart. */
const DAY_PX = 30;
const NOW_PX = 30;

/** Under the columns, so they can be read without counting: each day's short name where it starts, and Now under the last. */
function Days({ trend }: { trend: FanTrend }) {
  const n = trend.columns.length;
  const [axis, box] = useBox<HTMLDivElement>();
  const days = trend.columns.flatMap((col, c) => {
    const d = new Date(col.from);
    return d.getHours() === 0 && d.getMinutes() === 0 ? [{ c, name: weekday(col.from) }] : [];
  });
  // A day's name needs room before the next one, and the last before Now: in a narrow tile some days go unnamed rather than run together.
  const per = box ? box.w / n : Infinity;
  const starts = days.filter(({ c }, i) => {
    const next = days[i + 1]?.c;
    return next == null ? c < n - 2 && (n - c) * per >= DAY_PX + NOW_PX : (next - c) * per >= DAY_PX;
  });
  return (
    <div className="pl-axis" aria-hidden="true" ref={axis}>
      {starts.map(({ c, name }) => <span key={c} style={{ left: `${(c / n) * 100}%` }}>{name}</span>)}
      <span className="now">Now</span>
    </div>
  );
}

/** One column of dots per six-hour slice, lit up to its fan speed. Slices without a reading stay dark. */
function DotMatrix({ trend }: { trend: FanTrend }) {
  const m = useSlices(trend);
  // Once its box is measured the grid spreads over all of it, columns and rows each evenly spaced, so a bigger card gets
  // a bigger chart rather than a band of empty room above it. The dots grow with the spacing, to a point.
  const [ref, box] = useBox<HTMLDivElement>();
  const n = trend.columns.length;
  const fill = box != null && box.w > 40 && box.h > 40;
  const w = fill ? box.w : n * 18, h = fill ? box.h : ROWS * 18;
  const gx = w / n, gy = h / ROWS;
  const r = fill ? Math.max(3, Math.min(11, Math.min(gx, gy) * 0.3)) : 4.6;
  // The busiest slice is in the data ink, and the last, now, is the one column in blue.
  const now = trend.columns.length - 1;
  const peak = trend.columns.reduce((best, col, c) => (col.rpm ?? -1) > (trend.columns[best]?.rpm ?? -1) ? c : best, 0);
  return (
    <div className="pl-dots-box" ref={ref} data-fill={fill ? "" : undefined}>
      <svg className="pl-dots" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMax meet" role="img" aria-label={describe(trend)} {...m.groupProps}>
        {trend.columns.map((col, c) => {
          const on = lit(col.level, col.rpm);
          return (
            <g key={c} className={[c === peak && "peak", c === now && "now"].filter(Boolean).join(" ") || undefined} {...m.mark(c)}>
              <rect x={c * gx} y={0} width={gx} height={h} className="pl-hit" />
              {Array.from({ length: ROWS }, (_, k) => {
                const band = k >= on ? "off" : k >= ROWS - 2 ? "b" : k >= 2 ? "a" : "c";
                return <circle key={k} cx={c * gx + gx / 2} cy={h - k * gy - gy / 2} r={r} className={`pl-dot ${band}`} />;
              })}
            </g>
          );
        })}
        {m.node}
      </svg>
    </div>
  );
}

/** The slices as one Tab stop: the arrow keys step through them, and Enter or a click opens that day's fans in Logs. */
function useSlices(trend: FanTrend) {
  const lead = useLeads();
  return useMarks({ n: trend.columns.length, tip: (c) => sliceTip(trend, c), onPick: (c) => lead.logs("fans", dayOf(trend.columns[c].from)) });
}

/** One bar per six-hour slice, as tall as its fastest fan. Slices without a reading keep only a tick on the baseline. */
function SliceBars({ trend }: { trend: FanTrend }) {
  const m = useSlices(trend);
  return (
    <div className="pl-bars" role="img" aria-label={describe(trend)} {...m.groupProps}>
      {trend.columns.map((col, c) => {
        const on = lit(col.level, col.rpm);
        const band = !on ? "off" : on > ROWS - 2 ? "b" : on > 2 ? "a" : "c";
        return (
          <span key={c} className={`${band}${c === trend.columns.length - 1 ? " now" : ""}`} {...m.mark(c)}>
            <i style={{ height: on ? `${Math.max(6, (col.level ?? 0) * 100)}%` : undefined }} />
          </span>
        );
      })}
      {m.node}
    </div>
  );
}

/**
 * A small card's dial: the fan working hardest against its scale, on an arc that opens at the bottom, with the
 * speed in the middle. The arc turns to the needs-a-look color once the fan is working hard.
 */
function Dial({ fan, tone, last }: Headline & { last?: boolean }) {
  const r = 52, sweep = 270, c = 2 * Math.PI * r, arc = (c * sweep) / 360;
  const share = Math.min(1, Math.max(0, load(fan)));
  const end = ((135 + sweep * share) * Math.PI) / 180;
  return (
    <div className={`pl-dial ${tone}`}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle cx="60" cy="60" r={r} className="tr" strokeDasharray={`${arc} ${c}`} transform="rotate(135 60 60)" />
        <circle cx="60" cy="60" r={r} className="vl" strokeDasharray={`${arc * share} ${c}`} transform="rotate(135 60 60)" />
        <circle cx={60 + r * Math.cos(end)} cy={60 + r * Math.sin(end)} r="5" className="kn" />
      </svg>
      <div className="pl-stat">
        <b>{whole.format(Math.round(fan.rpm))}</b>
        <small>rpm</small>
      </div>
      <span className="pl-dial-says">{fan.label}, fastest {last ? "at the last reading" : "now"}<span className="sr-only">, {ofSeen(fan)}</span></span>
    </div>
  );
}

/** A ring per fan, filled to its share of its scale. */
function Rings({ fans }: { fans: readonly FanReading[] }) {
  const t = useTip();
  const c = 2 * Math.PI * 30;
  return (
    <ul className="pl-rings">
      {fans.map((f) => {
        const share = Math.min(1, load(f));
        const [value, unit] = rpmParts(f.rpm);
        return (
          <li key={f.label} className={share > BUSY ? "warn" : undefined} {...t.on({
            title: f.label,
            rows: [{ name: "Now", value: `${whole.format(f.rpm)} rpm` }, { name: "Fastest seen", value: `${whole.format(f.max)} rpm` }],
          })}>
            <span className="pl-ring">
              <svg viewBox="0 0 72 72" aria-hidden="true">
                <circle cx="36" cy="36" r="30" className="tr" />
                <circle cx="36" cy="36" r="30" className="vl" strokeDasharray={`${c * share} ${c}`} transform="rotate(-90 36 36)" />
              </svg>
              <b>{value}{unit && <small>{unit}</small>}</b>
            </span>
            <span>{f.label}<span className="sr-only">, {whole.format(f.rpm)} rpm, fastest seen {whole.format(f.max)} rpm</span></span>
          </li>
        );
      })}
      {t.node}
    </ul>
  );
}

/** Live speeds of the busiest and quietest fans, over the recent trend. `trend` is null while history loads. */
export function FansCard({ unread, fans, trend: full, style = "dots", days = 4, live = true, last, top = true, off = [], compact = false, word = "PC" }: { fans: readonly FanReading[] | undefined; trend: FanTrend | null; unread?: UnreadWeek; word?: string } & FansOptions) {
  const shown = (fans ?? []).filter((f) => !off.includes(f.label));
  const stats = headlines(shown);
  const trend = full && recent(full, days * 4);
  const rings = style === "rings" && !compact;
  // While history loads the chart's room is kept, so the page doesn't grow under the reader when it arrives.
  const loading = !full && !rings && !compact;
  const note = rings ? (last ? "Each fan's speed at the last reading" : "Each fan's speed now") : trend?.scale != null && !compact ? `Fastest fan every six hours, ${covered(trend)}` : undefined;
  const empty = <EmptyNote ghost={!!fans?.length}>{fans?.length ? "Rig is still learning how fast the fans run. Their week shows up here soon." : `This ${word} doesn't report fan speeds, so there's nothing to show here.`}</EmptyNote>;
  return (
    <section className={`f-pane bl-fans${compact ? " compact" : ""}`} aria-busy={(loading && !unread) || undefined}>
      <CardHead title="Fans" note={note} />
      {live && !compact && !rings && stats.length > 0 && <div className="pl-stats">{stats.map((s) => <Stat key={s.fan.label} {...s} last={last} />)}</div>}
      {loading && <WeekWait unread={unread} />}
      {rings
        ? (shown.length ? <Rings fans={shown} /> : empty)
        : !compact && trend && (trend.scale != null
          ? <>
            {top && <TopSpeed trend={trend} />}
            {style === "bars" ? <SliceBars trend={trend} /> : <DotMatrix trend={trend} />}
            <Days trend={trend} />
          </>
          : empty)}
      {compact && (stats.length ? <Dial {...stats[0]} last={last} /> : empty)}
    </section>
  );
}
