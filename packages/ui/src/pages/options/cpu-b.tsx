// Option B, Sheet: everything on one screen, in framed groups as CPU-Z has them, with what it does now inside the same groups.
import { formatTemp, isTable, kbWords, type FactTable } from "@rig/core";
import { useTempUnit } from "../../state";
import { PartSheet, useFact, useFigure, type SheetProps } from "../../components/sheet";
import { Bar, Box, Facts, Lead, MoreLine, readingOf } from "./cpu-kit";
import { ghz, useCpu } from "./cpu-now";

export const CpuBoxes = (props: SheetProps) => <PartSheet {...props}><Boxes {...props} /></PartSheet>;

function Boxes({ part }: SheetProps) {
  const c = useCpu({ part }), { now, rows, steps, on, cores } = c, unit = useTempUnit(), deg = (v: number) => formatTemp(v, unit, { mark: "none" });
  const pl1 = useFigure("cpu.pl1").num, pl2 = useFigure("cpu.pl2").num, ppt = useFigure("cpu.ppt").num, tau = useFigure("cpu.tau").text, limit = pl1 ?? ppt;
  const base = useFigure("cpu.baseMhz"), boost = useFigure("cpu.boostMhz"), volts = readingOf(rows, "cpu.volt.core"), bus = readingOf(rows, "cpu.clock.bus"), inCores = readingOf(rows, "cpu.power.cores");
  const rest = <colgroup><col className="n" />{(steps.length ? steps : cores).map((_, i) => <col key={i} />)}</colgroup>, level = useFact("cpu.level").text;
  return (
    <div className="oc-boxes is-cpu">
      <Box title="Clock" area="clock">
        {now.mhz !== undefined && <Lead value={ghz(now.mhz)} unit="GHz" of={on ? `of ${ghz(steps[on - 1].mhz)} allowed` : undefined} bar={on ? now.mhz / steps[on - 1].mhz : undefined} />}
        <Facts items={[base.num !== undefined && { name: "Base", value: `${ghz(base.num)} GHz`, said: base.said, id: "cpu.baseMhz" }, boost.num !== undefined && { name: "Max boost", value: `${ghz(boost.num)} GHz`, said: boost.said, id: "cpu.boostMhz" }, ["cpu.multiplier", "Multiplier"], bus && { name: "Bus speed", value: `${bus.reading!.value!.toFixed(1)} MHz` }, volts && { name: "Voltage", value: `${volts.reading!.value!.toFixed(3)} V` }]} />
      </Box>
      <Box title="Power" area="power">
        {now.watts !== undefined && <Lead value={now.watts.toFixed(1)} unit="W" of={limit ? `of ${limit} W limit` : undefined} bar={limit ? now.watts / limit : undefined} />}
        <Facts items={[pl1 !== undefined && { name: "Long limit (PL1)", value: `${pl1} W`, id: "cpu.pl1" }, pl2 !== undefined && { name: "Short limit (PL2)", value: `${pl2} W`, id: "cpu.pl2" }, tau && { name: "Burst time", value: tau, id: "cpu.tau" }, inCores && { name: "All cores", value: `${inCores.reading!.value!.toFixed(1)} W` }, ["cpu.tdp", "Base power"]]} />
      </Box>
      <Box title="Heat and load" area="heat">
        {now.temp !== undefined && <Lead value={deg(now.temp)} unit={c.deg} look={now.temp >= c.hot} of={c.tj ? `of ${formatTemp(c.tj, unit)} limit` : undefined} bar={c.tj ? now.temp / c.tj : undefined} />}
        <Facts items={[c.held && { name: "Held back by", value: /^none$/i.test(c.held.reading!.text!) ? "Nothing" : c.held.reading!.text }, now.load !== undefined && { name: "Load", value: `${Math.round(now.load)}%` }, on !== undefined && { name: "Cores in use", value: `${on} of ${cores.length}` }, ["cpu.tjOffset", "Limit offset"], ["cpu.powerLock", "Limits locked"]]} />
      </Box>
      {steps.length > 0 && (
        <Box title="Boost by cores in use" area="boost">
          <table className="oc-grid" data-fact="cpu.turboRatios">{rest}<tbody>
            <tr className="h"><th scope="row">Cores in use</th>{steps.map((s) => <td key={s.cores} className={s.cores === on ? "is-on" : undefined}>{s.cores}</td>)}</tr>
            <tr className="v"><th scope="row">GHz</th>{steps.map((s) => <td key={s.cores} className={s.cores === on ? "is-on" : undefined}>{ghz(s.mhz)}</td>)}</tr>
            <tr><th scope="row">Multiplier</th>{steps.map((s) => <td key={s.cores} className={s.cores === on ? "is-on" : undefined}>{s.times}x</td>)}</tr>
          </tbody></table>
        </Box>
      )}
      {cores.length > 0 && (
        <Box title="Cores now" area="cores">
          <table className="oc-grid">{rest}<tbody>
            <tr className="h"><th scope="row">Core</th>{cores.map((k, i) => <td key={k.label}>{i + 1}</td>)}</tr>
            <tr className="v"><th scope="row">GHz</th>{cores.map((k) => <td key={k.label}>{k.mhz === undefined ? "–" : ghz(k.mhz)}</td>)}</tr>
            <tr><th scope="row">Load</th>{cores.map((k) => <td key={k.label}>{k.load === undefined ? "–" : <>{k.load}%<Bar at={k.load / 100} /></>}</td>)}</tr>
            <tr><th scope="row">{c.deg}</th>{cores.map((k) => <td key={k.label} className={k.temp !== undefined && k.temp >= c.hot ? "is-look" : undefined}>{k.temp === undefined ? "–" : deg(k.temp)}</td>)}</tr>
          </tbody></table>
        </Box>
      )}
      <Box title="Chip" area="chip"><Facts items={[["cpu.codeName", "Code name"], ["cpu.socket", "Socket"], ["cpu.process", "Technology"], ["cpu.released", "Released"], ["cpu.signature", "CPUID"], ["cpu.microcode", "Microcode"]]} /></Box>
      <Box title="Caches and lanes" area="cache"><Caches /></Box>
      <Box title="Cores and features" area="also"><Facts items={[["cpu.cores", "Cores"], ["cpu.threads", "Threads"], ["cpu.unlocked", "Overclocking"], ["cpu.virtualization", "Virtualization"], level && { name: "Level", value: level, id: "cpu.level" }, { name: "Has", value: <Has /> }]} /></Box>
      <div style={{ gridArea: "more" }}><MoreLine skip={["chip", "clocks", "limits", "cache"]} /></div>
    </div>
  );
}

const col = (t: FactTable, name: string) => t.cols.indexOf(name);
function Caches() {
  const t = useFact("cpu.caches").value;
  if (!isTable(t)) return null;
  const [name, count, kb, ways] = ["Cache", "Count", "KB", "Ways"].map((n) => col(t, n));
  return <Facts items={[...t.rows.map((r) => ({ name: String(r[name]), value: `${Number(r[count]) > 1 ? `${r[count]} × ` : ""}${kbWords(Number(r[kb]))}`, said: r[ways] ? `${r[ways]}-way` : undefined })), ["cpu.memory", "Made for"], ["cpu.pcie", "PCIe"]]} />;
}
/** The four people look for by name. */
const NAMES: Record<string, string> = { AVX2: "AVX2", "AVX-512F": "AVX-512", "AES-NI": "AES" };
function Has() {
  const t = useFact("cpu.features").value;
  if (!isTable(t)) return null;
  const has = t.rows.filter((r) => r[col(t, "Here")] === "Yes").map((r) => String(r[col(t, "Feature")]));
  return <>{Object.keys(NAMES).filter((n) => has.includes(n)).map((n) => NAMES[n]).join(", ") || "None of these"}</>;
}
