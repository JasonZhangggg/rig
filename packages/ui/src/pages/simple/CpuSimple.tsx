// The processor's figures and chart: how fast it runs against what it allows, and what keeps it from more.
import { useMemo, useRef } from "react";
import { coresBusy, coresNow, cpuOverclock, formatTemp, slowsAt, turboSteps, type CpuNow, type SensorRow } from "@rig/core";
import { useFact, useFigure, useSheet, useTraces, type SheetProps } from "../../components/sheet";
import { useApp, useTempUnit } from "../../state";
import { cpuHotFrom, lastOnly } from "../../heatWords";
import { useCpuNow } from "../cpu/useCpuNow";
import { Charts, metricOf } from "./Charts";
import { scaleTo } from "./chartScale";
import { Figs, Stock, useHeld, useSeries } from "./pieces";

const ghz = (mhz: number) => (mhz / 1000).toFixed(2);
/** At rest it gives a reason too, and it means nothing: there just isn't more work. */
const WORKS = 50;
/** How long a clock Windows leaves out stands as it last was, in ms. */
const MISSED = 10_000;

export function CpuSimple({ part, unit }: SheetProps) {
  const { pc } = useApp(), degrees = useTempUnit(), { now: read, rows } = useCpuNow(part, unit), kept = useTraces();
  const at = (id: string) => rows.find((r) => r.id === id && r.reading?.value != null);
  // Windows leaves its clock out of a reading now and then. The last one it gave stands for it, so the page keeps its chart.
  const seen = useRef<SensorRow | undefined>(undefined), clock = at("cpu.clock.now") ?? seen.current;
  seen.current = clock;
  const line = read.average || !clock ? undefined : kept?.get(clock.reading!.id)?.points;
  const had = line?.filter((p) => p.v !== null && p.t >= line.at(-1)!.t - MISSED).at(-1)?.v;
  const now: CpuNow = had == null ? read : { ...read, mhz: had, average: true };
  const cores = useMemo(() => coresNow(unit, (pc.readings ?? []).filter((r) => r.part === "cpu")), [unit, pc.readings]);
  const ratios = useFigure("cpu.turboRatios").text, bus = useFact("cpu.busMhz").num ?? 100, steps = useMemo(() => turboSteps(ratios, bus), [ratios, bus]);
  const over = useMemo(() => cpuOverclock(unit, steps), [unit, steps]);
  // Fast and small cores together have one average clock and two sets of limits, so that clock is held against neither.
  const alike = new Set(cores.map((c) => c.kind)).size < 2, busy = coresBusy(cores), on = busy === undefined || !steps.length ? undefined : Math.min(steps.length, busy);
  const allowed = alike && on !== undefined ? steps[on - 1] : undefined;
  const rated = useFigure("cpu.boostMhz").num, limit = slowsAt(useSheet().unit), pl1 = useFigure("cpu.pl1").num, ppt = useFigure("cpu.ppt").num, tdp = useFigure("cpu.tdp").num;
  const temp = (c: number) => formatTemp(c, degrees, { mark: "none" }), mark = degrees === "f" ? "°F" : "°C";
  const past = !!over && now.mhz !== undefined && now.mhz > over.stock, last = lastOnly(pc);
  const by = heldBy(now, rows);
  return (
    <>
      <Figs label={last ? "At the last reading" : "Now"} of={[
        now.mhz !== undefined && { name: now.average ? "Clock" : "Fastest core", row: clock, value: ghz(now.mhz), unit: "GHz", ...(past ? { was: ghz(over.stock) } : {}),
          under: over ? (past ? <>{over.times > over.stockTimes && <Stock was={`${over.stockTimes}x`} />}{over.times}x, overclocked</> : <>of <Stock was={ghz(over.stock)} />{ghz(over.set)} GHz, overclocked</>)
            : allowed ? `of ${ghz(allowed.mhz)} GHz (${allowed.times}x) allowed` : rated ? `${ghz(rated)} GHz rated boost` : undefined },
        now.load !== undefined && { name: "Usage", row: at("cpu.load.total"), value: Math.round(now.load), unit: "%" },
        now.temp !== undefined && { name: "Temperature", row: at("cpu.temp.package"), value: temp(now.temp), unit: mark, look: !last && now.temp >= cpuHotFrom(pc), under: limit !== undefined && `limit ${temp(limit)}${mark}` },
        now.watts !== undefined && { name: "Power", row: at("cpu.power.package"), value: Math.round(now.watts), unit: "W", under: pl1 ?? ppt ? `limit ${Math.round((pl1 ?? ppt)!)} W` : tdp !== undefined && `${Math.round(tdp)} W base` },
        !!by && { name: "Held back by", row: at("cpu.limits"), value: by, look: now.hold?.look },
      ]} />
      <CpuChart now={now} rows={rows} allowed={allowed} top={alike && steps[0] && !over ? steps[0].mhz : undefined} stock={over?.stock} limit={limit} pl1={pl1 ?? ppt} clock={clock} heat={at("cpu.temp.package")} load={at("cpu.load.total")} by={by} />
    </>
  );
}

/** What holds it back, in a word or two. "Nothing" only where the processor says so: its limits on current and voltage can't be told from its watts. */
function heldBy(now: CpuNow, rows: readonly SensorRow[]): string | undefined {
  if (now.hold) return now.hold.place === "power" ? "Power limit" : now.says === "Slowed down by the board" ? "The board" : "Heat";
  const said = rows.find((r) => r.id === "cpu.limits")?.reading?.text;
  return now.load !== undefined && said !== undefined && (now.load < WORKS || /^(none|idle)$/i.test(said)) ? "Nothing" : undefined;
}

function CpuChart({ now, rows, allowed, top, stock, limit, pl1, clock, heat, load, by }: {
  now: CpuNow; rows: readonly SensorRow[]; allowed?: { cores: number; mhz: number }; /** With one core busy. */ top?: number; stock?: number; limit?: number; /** The most watts it's let use for long. */ pl1?: number;
  clock?: SensorRow; heat?: SensorRow; load?: SensorRow; by?: string;
}) {
  const kept = useTraces(), degrees = useTempUnit(), warm = (c: number) => (degrees === "f" ? c * 1.8 + 32 : c), at = (id: string) => rows.find((r) => r.id === id);
  const clocks = useSeries(clock, (v) => v / 1000), loads = useSeries(load);
  const atLong = pl1 !== undefined && now.watts !== undefined && now.watts <= pl1 * 1.05 && now.watts >= pl1 * 0.9;
  const held = useHeld(at("cpu.limits"), loads, WORKS, atLong ? `${Math.round(pl1)} W ` : "");
  const mhz = now.average ? now.mhz : undefined, lost = mhz !== undefined && allowed && now.hold && allowed.mhz - mhz >= 100 ? allowed.mhz : undefined;
  const levels = [
    ...(stock !== undefined ? [{ at: stock / 1000, words: "stock, 1 core busy" }] : top !== undefined && top !== allowed?.mhz ? [{ at: top / 1000, words: "with 1 core busy" }] : []),
    ...(allowed && allowed.mhz !== stock ? [{ at: allowed.mhz / 1000, words: `with ${allowed.cores} ${allowed.cores === 1 ? "core" : "cores"} busy` }] : []),
  ];
  return <Charts part="cpu" of={[
    !!clocks && mhz !== undefined && { id: "cpu.clock.now", title: "Clock", unit: "GHz", points: clocks, now: mhz / 1000, say: (v) => v.toFixed(2), levels, scale: scaleTo(Math.max(1, ...levels.map((l) => l.at), clocks.reduce((m, p) => Math.max(m, p.v ?? 0), mhz / 1000))),
      held, gap: lost && by ? { to: lost / 1000, fig: ghz(lost - mhz), words: `lost to ${by === "The board" ? "the board" : by.toLowerCase()}` } : undefined },
    metricOf(heat, kept, degrees, "Temperature", { levels: limit === undefined ? [] : [{ at: warm(limit), words: "limit" }], held }),
    metricOf(load, kept, degrees, "Usage", { held }),
    metricOf(at("cpu.power.package"), kept, degrees, "Power", { levels: pl1 === undefined ? [] : [{ at: pl1, words: "limit" }], held }),
    metricOf(at("cpu.volt.core"), kept, degrees),
  ]} />;
}
