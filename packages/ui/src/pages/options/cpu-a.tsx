// Option A, Live: the last five minutes of its clock, power and heat against their limits, then the boost table and each core.
import { formatTemp, inUse, type CoreNow } from "@rig/core";
import { useTempUnit } from "../../state";
import { Doors, PartSheet, useFigure, type SheetProps } from "../../components/sheet";
import { cols, Lanes, LoadStrip, readingOf, SpecGrid, U, type LaneDef } from "./cpu-kit";
import { ghz, useCpu } from "./cpu-now";

export const CpuLive = (props: SheetProps) => <PartSheet {...props}><Live {...props} /></PartSheet>;

function Live({ part }: SheetProps) {
  const c = useCpu({ part }), { now, rows, steps, on } = c, unit = useTempUnit();
  const pl1 = useFigure("cpu.pl1").num, ppt = useFigure("cpu.ppt").num, short = useFigure("cpu.pl2").num, pl2 = short ?? ppt, base = useFigure("cpu.baseMhz").num, boost = useFigure("cpu.boostMhz").num;
  const clock = readingOf(rows, "cpu.clock.now", "cpu.clock.cores"), watts = readingOf(rows, "cpu.power.package"), heat = readingOf(rows, "cpu.temp.package");
  const top = Math.max(steps[0]?.mhz ?? 0, boost ?? 0, now.mhz ?? 0), lim = on ? steps[on - 1] : undefined;
  const lanes: LaneDef[] = [
    ...(clock && now.mhz !== undefined ? [{ row: clock, name: "Clock", value: ghz(now.mhz), unit: "GHz", under: on ? `${on} ${on === 1 ? "core" : "cores"} in use` : undefined, height: 172, from: 2000, foot: "2.00", to: top * 1.03,
      marks: base ? [{ at: base, words: <>{ghz(base)} base</> }] : [], ...(lim ? { allowed: { points: c.allowed, words: <>{ghz(lim.mhz)} allowed</> } } : {}) }] : []),
    ...(watts && now.watts !== undefined ? [{ row: watts, name: "Power", value: now.watts.toFixed(1), unit: "W", height: 96, to: (pl2 ?? pl1 ?? now.watts) * 1.05,
      marks: [...(pl2 ? [{ at: pl2, words: `${pl2} W short limit` }] : []), ...(pl1 ? [{ at: pl1, words: `${pl1} W long limit`, limit: true }] : [])] }] : []),
    ...(heat && now.temp !== undefined ? [{ row: heat, name: "Heat", value: formatTemp(now.temp, unit, { mark: "none" }), unit: c.deg, look: now.temp >= c.hot, height: 72, from: 20, to: Math.max(105, c.tj ?? 0), marks: c.tj ? [{ at: c.tj, words: `${formatTemp(c.tj, unit)} limit`, limit: true }] : [] }] : []),
  ];
  return (
    <div className="oc">
      <Lanes lanes={lanes} held={c.held} />
      {steps.length > 0 && (
        <section className="oc-steps" data-fact="cpu.turboRatios"><div className="oc-h"><h2>Boost by cores in use</h2><span>GHz</span></div>
          <ol style={cols(steps.length)}>{steps.map((s) => <li key={s.cores} className={s.cores === on ? "is-on" : undefined}><span>{s.cores} {s.cores === 1 ? "core" : "cores"}</span><b>{ghz(s.mhz)}</b><i>{s.cores === on && c.runs ? `${ghz(c.runs)} now` : ""}</i></li>)}</ol>
        </section>
      )}
      <Cores cores={c.cores} load={c.load} deg={c.deg} />
      <SpecGrid title="Specs" items={[["cpu.baseMhz", "Base clock"], ["cpu.boostMhz", "Max boost"], ["cpu.multiplier", "Multiplier"], ["cpu.busMhz", "Bus speed"], ["cpu.tdp", "Base power"], ["cpu.tau", "Burst time"], ["cpu.memory", "Made for"], ["cpu.pcie", "PCI Express"], ["cpu.cores", "Cores"], ["cpu.threads", "Threads"], ["cpu.codeName", "Code name"], ["cpu.socket", "Socket"], ["cpu.process", "Technology"], ["cpu.microcode", "Microcode"], ["cpu.virtualization", "Virtualization"], ["cpu.unlocked", "Overclocking"]]} />
      <Doors groups={["cache", "features", "kinds", "die", "id", "flags", "security", "firmware"]} />
    </div>
  );
}

/** A row for each core: what it does now, and how busy it was, on the lanes' own clock. */
function Cores({ cores, load, deg }: { cores: readonly CoreNow[]; load: readonly (readonly { t: number; v: number | null }[])[]; deg: string }) {
  const unit = useTempUnit();
  if (!cores.length) return null;
  return (
    <section className="oc-cores" aria-label="Cores">
      <div className="oc-core is-head"><h2>Cores</h2><span>GHz</span><span>{deg}</span><span>Load</span><span className="left">Load, last 5 minutes</span></div>
      {cores.map((k, i) => (
        <div key={k.label} className="oc-core"><span className="n">{k.label}</span><b>{k.mhz === undefined ? "–" : ghz(k.mhz)}</b><b>{k.temp === undefined ? "–" : formatTemp(k.temp, unit, { mark: "none" })}</b><b className={inUse(k) ? "is-now" : undefined}>{k.load === undefined ? "–" : <U v={k.load} u="%" />}</b>{load[i] ? <LoadStrip points={load[i]} /> : <span />}</div>
      ))}
    </section>
  );
}
