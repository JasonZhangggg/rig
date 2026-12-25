// Option C, Compare: what it's rated for, what this PC allows, what it does now and the most it has done, a row for each.
import { formatTemp, type TurboStep } from "@rig/core";
import { useTempUnit } from "../../state";
import { Doors, PartSheet, useFigure, type SheetProps } from "../../components/sheet";
import { U, useSeen, VsTable, type VsRow } from "./cpu-kit";
import { ghz, useCpu } from "./cpu-now";

export const CpuCompare = (props: SheetProps) => <PartSheet {...props}><Compare {...props} /></PartSheet>;

/** Steps that allow the same clock stand together: "5 to 8 cores". */
const together = (steps: readonly TurboStep[]) => steps.reduce<{ from: number; to: number; mhz: number }[]>((out, s) => { const was = out[out.length - 1]; if (was?.mhz === s.mhz) was.to = s.cores; else out.push({ from: s.cores, to: s.cores, mhz: s.mhz }); return out; }, []);
const pct = (n: number) => `${Math.round(n * 100)}%`;

function Compare({ part }: SheetProps) {
  const c = useCpu({ part }), { now, rows, steps, on } = c, unit = useTempUnit(), seen = useSeen(rows), t = (v: number) => <U v={formatTemp(v, unit, { mark: "none" })} u={c.deg} />;
  const base = useFigure("cpu.baseMhz").num, boost = useFigure("cpu.boostMhz").num, tdp = useFigure("cpu.tdp").num, pl1 = useFigure("cpu.pl1").num, pl2 = useFigure("cpu.pl2").num, ppt = useFigure("cpu.ppt").num, made = useFigure("cpu.memory").text, madeMts = Number(/DDR\d-(\d+)/.exec(made ?? "")?.[1]) || undefined;
  const may = on ? steps[on - 1].mhz : undefined, at = c.runs, short = may && at ? (may - at) / 1000 : undefined, reason = c.held?.reading?.text, held = reason && !/^none$/i.test(reason) ? reason : undefined;
  const topW = seen("cpu.power.package"), topT = seen("cpu.temp.package"), long = pl1 ?? ppt;
  const w = (v: number, d = 0) => <U v={v.toFixed(d)} u="W" />;
  return (
    <div className="oc">
      {at !== undefined && (
        <section className="oc-gap" aria-label="Clock now against what it may do">
          <div className="is-now"><h2>Clock now</h2><b>{ghz(at)}<small>GHz</small></b></div>
          {may && <div><h2>Allowed, {on} {on === 1 ? "core" : "cores"} in use</h2><b>{ghz(may)}<small>GHz</small></b></div>}
          <div className="is-why"><h2>Held back by</h2><b>{held ?? "Nothing"}</b>{held && /power/i.test(held) && long && now.watts !== undefined && <span>{Math.round(now.watts)} of {long} W</span>}</div>
        </section>
      )}
      <VsTable label="Processor, rated against now" cols={[<>Rated<small>looked up</small></>, "Set to", "Now", <>Highest<small>since opened</small></>]} groups={[
        { title: "Clock by cores in use, GHz", notes: ["", "", "", "last 5 min"], rows: [
          base !== undefined && at !== undefined && { key: "base", name: "Base", cells: [ghz(base), null, ghz(at), null], say: `${Math.abs((at - base) / 1000).toFixed(2)} ${at >= base ? "over" : "under"}` },
          ...together(steps).map((s): VsRow => {
          const here = on !== undefined && on >= s.from && on <= s.to, most = Math.max(0, ...[...c.seen].filter(([n]) => n >= s.from && n <= s.to).map(([, v]) => v));
          return { key: String(s.from), on: here, name: s.from === s.to ? `${s.from} ${s.from === 1 ? "core" : "cores"}` : `${s.from} to ${s.to} cores`, cells: [s.from === 1 && boost ? ghz(boost) : null, ghz(s.mhz), here && at ? ghz(at) : null, most ? ghz(most) : null],
            ...(here && short !== undefined && at ? { say: short > .03 ? `${short.toFixed(2)} under` : "All of it", share: at / s.mhz } : { say: <small>{steps[s.from - 1].times}x</small> }) };
        })] },
        { title: "Power, heat, memory", rows: [
          long !== undefined && now.watts !== undefined && { key: "pl1", name: pl1 ? "Long power" : "Socket power", cells: [tdp ? w(tdp) : null, w(long), w(now.watts, 1), topW ? w(topW, 1) : null], say: now.hold?.place === "power" ? `${pct(now.watts / long)}, at its limit` : `${pct(now.watts / long)} of its limit`, share: now.watts / long },
          pl2 !== undefined && now.watts !== undefined && { key: "pl2", name: "Short power", cells: [null, w(pl2), w(now.watts, 1), topW ? w(topW, 1) : null], say: `${pct(now.watts / pl2)} of its limit`, share: now.watts / pl2 },
          c.tj !== undefined && now.temp !== undefined && { key: "heat", name: "Heat", cells: [null, t(c.tj), t(now.temp), topT !== undefined ? t(topT) : null], say: `${Math.round(unit === "f" ? (c.tj - now.temp) * 1.8 : c.tj - now.temp)}° to spare`, share: now.temp / c.tj, look: now.temp >= c.hot },
          madeMts !== undefined && c.memory !== undefined && { key: "ram", name: "Memory speed", cells: [<U key="r" v={madeMts} u="MT/s" />, <U key="s" v={c.memory} u="MT/s" />, <U key="n" v={c.memory} u="MT/s" />, null], say: c.memory > madeMts ? `${c.memory - madeMts} over` : c.memory < madeMts ? `${madeMts - c.memory} under` : "As rated" },
        ] },
      ]} />
      <Doors groups={["chip", "clocks", "limits", "cache", "features", "kinds", "die", "id", "flags", "security", "firmware"]} />
    </div>
  );
}
