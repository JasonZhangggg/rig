// The processor, simply: how fast it runs against what it allows, and what keeps it from more.
import { useMemo, useRef } from "react";
import { coresBusy, coresNow, cpuOverclock, formatTemp, kbWords, isTable, slowsAt, turboSteps, type CpuNow, type SensorRow } from "@rig/core";
import { MiniTable, useFact, useFigure, useSheet, useTraces, type SheetProps } from "../../components/sheet";
import { strain } from "../../components/sheet/SensorTable";
import { useApp, useTempUnit } from "../../state";
import { cpuHotFrom, lastOnly } from "../../heatWords";
import { useCpuNow } from "../cpu/useCpuNow";
import { BigChart } from "./BigChart";
import { spansOf, type Span } from "./chartScale";
import { Figs, Stock, Strip, useSeries } from "./pieces";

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
        now.mhz !== undefined && { name: now.average ? "Clock" : "Fastest core", value: ghz(now.mhz), unit: "GHz", ...(past ? { was: ghz(over.stock) } : {}),
          under: over ? (past ? <>{over.times > over.stockTimes && <Stock was={`${over.stockTimes}x`} />}{over.times}x, overclocked</> : <>of <Stock was={ghz(over.stock)} />{ghz(over.set)} GHz, overclocked</>)
            : allowed ? `of ${ghz(allowed.mhz)} GHz (${allowed.times}x) allowed` : rated ? `${ghz(rated)} GHz rated boost` : undefined },
        now.load !== undefined && { name: "Usage", value: Math.round(now.load), unit: "%" },
        now.temp !== undefined && { name: "Temperature", value: temp(now.temp), unit: mark, look: !last && now.temp >= cpuHotFrom(pc), under: limit !== undefined && `limit ${temp(limit)}${mark}` },
        now.watts !== undefined && { name: "Power", value: Math.round(now.watts), unit: "W", under: pl1 ?? ppt ? `limit ${Math.round((pl1 ?? ppt)!)} W` : tdp !== undefined && `${Math.round(tdp)} W base` },
        !!by && { name: "Held back by", value: by, look: now.hold?.look },
      ]} />
      <CpuChart now={now} rows={rows} allowed={allowed} top={alike && steps[0] && !over ? steps[0].mhz : undefined} stock={over?.stock} limit={limit} pl1={pl1} clock={clock} heat={at("cpu.temp.package")} load={at("cpu.load.total")} by={by} />
      {steps.length > 0 && (
        <section className="sp-table" aria-label="Boost by cores in use">
          <div className="sp-h"><h2>Boost by cores in use</h2><span>GHz</span></div>
          <div className="cpu-boost" data-fact="cpu.turboRatios">
            <MiniTable label="Boost by cores in use, GHz" cols={[{ name: "Cores in use" }, ...steps.map((s) => ({ name: s.cores === on ? <>{s.cores}<span className="sr-only"> busy now</span></> : s.cores, now: s.cores === on }))]}
              rows={[
                { key: "allowed", cells: ["Allowed", ...steps.map((s, i) => ({ text: i === 0 && over ? <><Stock was={ghz(over.stock)} />{ghz(s.mhz)}</> : ghz(s.mhz) }))] },
                { key: "times", cells: ["Multiplier", ...steps.map((s, i) => ({ text: i === 0 && over && over.times > over.stockTimes ? <><Stock was={`${over.stockTimes}x`} />{s.times}x</> : `${s.times}x` }))] },
              ]} />
          </div>
        </section>
      )}
      <Chip />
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
  now: CpuNow; rows: readonly SensorRow[]; allowed?: { cores: number; mhz: number }; /** With one core busy. */ top?: number; stock?: number; limit?: number; pl1?: number;
  clock?: SensorRow; heat?: SensorRow; load?: SensorRow; by?: string;
}) {
  const kept = useTraces(), degrees = useTempUnit(), warm = (c: number) => (degrees === "f" ? c * 1.8 + 32 : c);
  const clocks = useSeries(clock, (v) => v / 1000), temps = useSeries(heat, warm), loads = useSeries(load);
  const why = rows.find((r) => r.id === "cpu.limits" && r.reading), said = why && kept?.get(why.reading!.id)?.points;
  const held = useMemo((): { spans: Span[]; words: string } | undefined => {
    if (!said || !why || !kept) return undefined;
    // Every sensor keeps the same moments, so one's place in the line is the other's.
    const words = said.map((p) => kept.words(why.reading!.id, p.v)), works = (i: number) => (loads?.[i]?.v ?? 100) >= WORKS;
    const spans = spansOf(said, (i) => works(i) && strain(words[i]) > 0), all = words.filter((w, i) => works(i) && strain(w) > 0), power = all.every((w) => /power limit|current limit/i.test(w!)), hot = all.every((w) => strain(w) === 2);
    const atLong = pl1 !== undefined && now.watts !== undefined && now.watts <= pl1 * 1.05 && now.watts >= pl1 * 0.9;
    return { spans, words: hot ? "Held back by heat" : power ? `Held at the ${atLong ? `${Math.round(pl1)} W ` : ""}power limit` : "Held back" };
  }, [said, why, kept, loads, pl1, now.watts]);
  if (clocks && now.mhz !== undefined && now.average) {
    const mhz = now.mhz, lost = allowed && now.hold && allowed.mhz - mhz >= 100 ? allowed.mhz : undefined;
    const levels = [
      ...(stock !== undefined ? [{ at: stock / 1000, words: "stock, 1 core busy" }] : top !== undefined && top !== allowed?.mhz ? [{ at: top / 1000, words: "with 1 core busy" }] : []),
      ...(allowed && allowed.mhz !== stock ? [{ at: allowed.mhz / 1000, words: `with ${allowed.cores} ${allowed.cores === 1 ? "core" : "cores"} busy` }] : []),
    ];
    return <BigChart title="Clock" unit="GHz" points={clocks} now={mhz / 1000} say={(v) => v.toFixed(2)} least={1} levels={levels}
      held={held && { ...held, under: allowed && allowed.mhz / 1000 }} gap={lost && by ? { to: lost / 1000, fig: ghz(lost - mhz), words: `lost to ${by === "The board" ? "the board" : by.toLowerCase()}` } : undefined} />;
  }
  if (temps && now.temp !== undefined) return <BigChart title="Temperature" unit={degrees === "f" ? "°F" : "°C"} points={temps} now={warm(now.temp)} say={(v) => String(Math.round(v))} least={warm(40) - warm(0)} ticks={6} levels={limit === undefined ? [] : [{ at: warm(limit), words: "limit" }]} held={held} />;
  if (loads && now.load !== undefined) return <BigChart title="Usage" unit="%" points={loads} now={now.load} say={(v) => String(Math.round(v))} from={0} to={100} fill held={held} />;
  return null;
}

function Chip() {
  const cores = useFact("cpu.cores").text, threads = useFact("cpu.threads").text, base = useFigure("cpu.baseMhz").num, socket = useFigure("cpu.socket").text, caches = useFact("cpu.caches").value;
  const kb = isTable(caches) ? caches.rows.reduce((n, r) => (/^L3/.test(String(r[caches.cols.indexOf("Cache")])) ? n + Number(r[caches.cols.indexOf("KB")]) * Number(r[caches.cols.indexOf("Count")] || 1) : n), 0) : 0;
  return <Strip label="The chip" of={[["Cores", cores, "cpu.cores"], ["Threads", threads, "cpu.threads"], ["Base clock", base === undefined ? undefined : `${ghz(base)} GHz`, "cpu.baseMhz"], ["L3 cache", kb ? kbWords(kb) : undefined, "cpu.caches"], ["Socket", socket, "cpu.socket"]]} />;
}
