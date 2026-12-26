// A part's one large chart, whose title is a menu of what it can draw. What's picked is kept for Back.
import { useContext, useEffect, useId, useState } from "react";
import { mhzDigits, type SensorRow, type SensorTraces, type SensorType, type TempUnit } from "@rig/core";
import { arrowKeys, fitMenu, focusFirstItem, openedBy } from "../../components/modal";
import { useMenu } from "../../components/useMenu";
import { useKept } from "../../nav";
import { BigChart, type BigChartProps } from "./BigChart";
import { scaleAround, scaleTo } from "./chartScale";
import { ChartCtx } from "./pick";

export interface Metric extends BigChartProps { id: string; title: string }

export function Charts({ part, of, first }: { part: string; /** What it can draw. One it can't draw now isn't there. */ of: readonly (Metric | null | false | undefined)[]; /** The one it opens on. */ first?: string }) {
  const all = of.filter((m): m is Metric => !!m && m.points.some((p) => p.v !== null)), on = useContext(ChartCtx), own = useKept<string | null>(`chart:${part}`, null), [picked, pick] = on ? [on.picked, on.pick] : own, at = all.find((m) => m.id === picked) ?? all.find((m) => m.id === first) ?? all[0];
  const drawn = at?.id, drew = on?.drew;
  useEffect(() => { if (drawn) drew?.(drawn); }, [drawn, drew]);
  if (!at) return null;
  const { id, ...chart } = at;
  return <BigChart key={id} {...chart} place={on?.place} menu={<ChartMenu of={all} at={at} onPick={pick} />} draw={all.length > 1 ? all.map((m) => ({ label: m.title, on: m.id === at.id, run: () => pick(m.id) })) : undefined} />;
}

/** A chart's title as a button, and under it what else it can show. */
export function ChartMenu({ of, at, onPick }: { of: readonly { id: string; title: string }[]; at: { id: string; title: string }; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false), [how, setHow] = useState(""), box = useMenu(open, () => setOpen(false)), id = useId();
  const show = (el: HTMLDivElement | null) => { fitMenu(el); const on = el?.querySelector<HTMLElement>('[aria-checked="true"]'); if (on) on.focus(); else focusFirstItem(el); };
  if (of.length < 2) return <h2>{at.title}</h2>;
  return (
    <div className="sp-menu" ref={box}>
      <h2><button type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={(e) => { setHow(openedBy(e)); setOpen(!open); }}>{at.title}<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 8 4 4 4-4" /></svg></button></h2>
      {open && (
        <div className={`sh-menu${how}`} data-side="start" role="menu" id={id} aria-label="Show" ref={show} onKeyDown={arrowKeys("menuitem")}>
          {of.map((m) => <button key={m.id} type="button" role="menuitemradio" aria-checked={m.id === at.id} onClick={() => { onPick(m.id); setOpen(false); box.current?.querySelector("button")?.focus(); }}>{m.title}</button>)}
        </div>
      )}
    </div>
  );
}

const whole = (v: number) => Math.round(v).toLocaleString("en-US"), digits = (n: number) => (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: n, maximumFractionDigits: n });
type Drawn = Pick<Metric, "unit" | "say"> & { as?: (v: number) => number; /** 0 to 100, always. */ share?: true; /** It never comes near 0. */ around?: true; /** It has no most, and goes from nothing to a lot in a moment: its scale is that of what's on screen. */ bursts?: true; /** The least its scale goes up to, so idling isn't drawn as mountains. */ least?: number };
/** How each kind of sensor is drawn: the unit it's said in, and what its scale goes to. */
const KINDS: Partial<Record<SensorType, Drawn>> = {
  load: { unit: "%", say: whole, share: true }, level: { unit: "%", say: whole, share: true }, control: { unit: "%", say: whole, share: true }, humidity: { unit: "%", say: whole, share: true },
  fan: { unit: "rpm", say: whole, least: 1000 }, power: { unit: "W", say: whole, least: 10 }, clock: { unit: "MHz", say: (v) => mhzDigits(v), least: 1000 },
  voltage: { unit: "V", say: digits(3), around: true }, current: { unit: "A", say: digits(1), least: 1 }, data: { unit: "GB", say: digits(1), least: 1 },
  throughput: { unit: "MB/s", as: (v) => v / 1e6, say: digits(1), least: 1, bursts: true }, energy: { unit: "Wh", as: (v) => v / 1000, say: digits(1) }, timespan: { unit: "h", as: (v) => v / 3600, say: digits(1) },
  frequency: { unit: "Hz", say: digits(1), around: true }, conductivity: { unit: "µS/cm", say: whole }, flow: { unit: "L/h", say: whole }, noise: { unit: "dBA", say: whole, least: 50 }, factor: { unit: "", say: digits(1) },
};
const heat = (unit: TempUnit): Drawn => ({ unit: unit === "f" ? "°F" : "°C", as: unit === "f" ? (c) => c * 1.8 + 32 : undefined, say: whole, least: unit === "f" ? 200 : 100 });

/** A sensor as the chart draws it, or null where only its newest reading is known (the website). `more` is what the page knows of it: its limit, what held it back. */
export function metricOf(row: SensorRow | undefined, traces: SensorTraces | null, degrees: TempUnit, title?: string, more: Partial<BigChartProps> = {}): Metric | null {
  const r = row?.reading, trace = r?.value == null || r.text !== undefined ? undefined : traces?.get(r.id), kind = r && (r.type === "temperature" ? heat(degrees) : KINDS[r.type]);
  if (!trace || !kind || r?.value == null) return null;
  const { as = (v: number) => v, share, around, bursts, least = 0, unit, say } = kind, points = trace.points.map((p) => ({ t: p.t, v: p.v === null ? null : as(p.v) })), now = as(r.value), all = [now, ...points.flatMap((p) => p.v ?? [])];
  // The highest since Rig opened counts too, so the scale steps up once and stays. One wild reading a sensor gave doesn't.
  const high = Math.max(...all, least, ...(more.levels ?? []).map((l) => l.at)), peak = as(trace.max), scale = bursts ? undefined : share ? { from: 0, to: 100, ticks: [0, 25, 50, 75, 100] } : around ? scaleAround(Math.min(...all), Math.max(...all)) : scaleTo(peak > high && peak < high * 2 ? peak : high);
  return { id: row!.id, title: title ?? row!.label, unit, say, scale, least, points, now, ...more };
}
