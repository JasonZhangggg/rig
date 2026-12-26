// A part's one large chart, whose title is a menu of what it can draw. What's picked is kept for Back.
import { useContext, useEffect, useId, useState } from "react";
import { mhzDigits, type SensorRow, type SensorTraces, type SensorType, type TempUnit } from "@rig/core";
import { arrowKeys, fitMenu, focusFirstItem, openedBy } from "../../components/modal";
import { useMenu } from "../../components/useMenu";
import { useKept } from "../../nav";
import { BigChart, type BigChartProps } from "./BigChart";
import { ChartCtx } from "./pick";

export interface Metric extends BigChartProps { id: string }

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
type Drawn = Pick<Metric, "unit" | "say" | "from" | "to" | "fill" | "least" | "ticks"> & { as?: (v: number) => number };
/** How each kind of sensor is drawn: the unit it's said in, and a scale that doesn't make mountains of its flicker. */
const KINDS: Partial<Record<SensorType, Drawn>> = {
  load: { unit: "%", say: whole, from: 0, to: 100, fill: true }, level: { unit: "%", say: whole, from: 0, to: 100, fill: true }, control: { unit: "%", say: whole, from: 0, to: 100, fill: true },
  fan: { unit: "rpm", say: whole, from: 0 }, power: { unit: "W", say: whole, from: 0, least: 10 }, clock: { unit: "MHz", say: (v) => mhzDigits(v), least: 400 },
  voltage: { unit: "V", say: digits(3), least: 0.1 }, current: { unit: "A", say: digits(1), from: 0, least: 1 }, data: { unit: "GB", say: digits(1), from: 0 },
  throughput: { unit: "MB/s", as: (v) => v / 1e6, say: digits(1), from: 0, least: 1 }, energy: { unit: "Wh", as: (v) => v / 1000, say: digits(1) }, timespan: { unit: "h", as: (v) => v / 3600, say: digits(1), from: 0 },
  humidity: { unit: "%", say: whole, from: 0, to: 100 }, frequency: { unit: "Hz", say: digits(1) }, conductivity: { unit: "µS/cm", say: whole }, flow: { unit: "L/h", say: whole, from: 0 }, noise: { unit: "dBA", say: whole }, factor: { unit: "", say: digits(1) },
};
const heat = (unit: TempUnit): Drawn => ({ unit: unit === "f" ? "°F" : "°C", as: unit === "f" ? (c) => c * 1.8 + 32 : undefined, say: whole, least: unit === "f" ? 72 : 40, ticks: 6 });

/** A sensor as the chart draws it, or null where only its newest reading is known (the website). `more` is what the page knows of it: its limit, what held it back. */
export function metricOf(row: SensorRow | undefined, traces: SensorTraces | null, degrees: TempUnit, title?: string, more: Partial<BigChartProps> = {}): Metric | null {
  const r = row?.reading, trace = r?.value == null || r.text !== undefined ? undefined : traces?.get(r.id), kind = r && (r.type === "temperature" ? heat(degrees) : KINDS[r.type]);
  if (!trace || !kind || r?.value == null) return null;
  const { as = (v: number) => v, ...drawn } = kind, points = trace.points.map((p) => ({ t: p.t, v: p.v === null ? null : as(p.v) })), now = as(r.value), all = [now, ...points.flatMap((p) => p.v ?? [])];
  // With no limit to hold a temperature against, it stands in what's usual of any part: a room's to 60°C, or as far as it goes.
  const usual = r.type === "temperature" && !more.levels?.length ? { from: Math.min(as(20), Math.floor(Math.min(...all) / 10) * 10), to: Math.max(as(60), Math.ceil(Math.max(...all) / 10) * 10), ticks: 4 } : {};
  return { id: row!.id, title: title ?? row!.label, ...drawn, ...usual, points, now, ...more };
}
