// The processor's cores: side by side as they are now, or a row each with everything a core says, now, on average or at the highest.
import { useMemo, useState } from "react";
import { coreSensors, coresMore, coresNow, formatTemp, type CoreNow, type CoresMore, type Reading, type SensorRow, type UnitFacts } from "@rig/core";
import { arrowKeys } from "../../components/modal";
import { copy, menuOn } from "../../components/Menu";
import { useKept } from "../../nav";
import { MiniTable, SensorDetail, useSensorWords } from "../../components/sheet";
import { useApp, useTempUnit } from "../../state";
import { cpuHotFrom } from "../../heatWords";
import { useWidth } from "../logs/Lanes";

const ghz = (mhz: number) => (mhz / 1000).toFixed(2);
/** A core's column is at least this wide, beside the names of the rows. */
const COL = 50, NAMES = 116;

const useCpuReadings = () => { const { pc } = useApp(); return useMemo(() => (pc.readings ?? []).filter((r) => r.part === "cpu"), [pc.readings]); };

/** Every core now, a column each, in as many rows of them as the page needs. */
export function Cores({ unit }: { unit?: UnitFacts }) {
  const { pc } = useApp(), degrees = useTempUnit(), readings = useCpuReadings(), hot = cpuHotFrom(pc), [box, w] = useWidth<HTMLDivElement>(720);
  const cores = useMemo(() => coresNow(unit, readings), [unit, readings]).filter((c) => c.load !== undefined || c.mhz !== undefined || c.temp !== undefined);
  const kinds = [...new Set(cores.map((c) => c.kind))], most = Math.max(4, Math.min(12, Math.floor((w - NAMES) / COL)));
  // As many in each row of a kind as in the next, so the columns stand under each other.
  const sets = kinds.flatMap((kind) => { const mine = cores.filter((c) => c.kind === kind), size = Math.ceil(mine.length / Math.ceil(mine.length / most)); return Array.from({ length: Math.ceil(mine.length / size) }, (_, i) => ({ kind, size, cores: mine.slice(i * size, (i + 1) * size) })); });
  const row = (key: string, name: string, of: (c: CoreNow) => string | undefined, set: CoreNow[], blank: string[], look?: (c: CoreNow) => boolean) =>
    (set.some((c) => of(c) !== undefined) ? [{ key, cells: [name, ...set.map((c) => { const text = of(c); return text === undefined ? null : { text, look: look?.(c) }; }), ...blank] }] : []);
  return (
    <section className="sp-table" aria-label="Cores" ref={box}>
      <div className="sp-h"><h2>Cores</h2></div>
      {cores.length > 0 && sets.map((s) => {
        const blank = Array.from({ length: s.size - s.cores.length }, () => "");
        return (
          <div key={s.cores[0].label} className="pf-cores">
            <MiniTable label={`${kinds.length > 1 ? `${s.kind}s` : "Cores"} now`} cols={[{ name: kinds.length > 1 ? `${s.kind}s` : "" }, ...s.cores.map((c) => ({ name: c.label.replace(/^.* (?=\d+$)/, "") })), ...blank.map((name) => ({ name }))]} rows={[
              ...row("load", "Usage, %", (c) => (c.load === undefined ? undefined : String(c.load)), s.cores, blank),
              ...row("clock", "Clock, GHz", (c) => (c.mhz === undefined ? undefined : ghz(c.mhz)), s.cores, blank),
              ...row("temp", `Temperature, ${degrees === "f" ? "°F" : "°C"}`, (c) => (c.temp === undefined ? undefined : formatTemp(c.temp, degrees, { mark: "none" })), s.cores, blank, (c) => c.temp! >= hot),
            ]} />
          </div>
        );
      })}
    </section>
  );
}

type Row = { label: string; of: (Reading[] | undefined)[] };
export interface CoreRows { rows: Row[]; more: CoresMore; drawn: ReadonlySet<string> }
/** Each core's own sensors, and all those the two tables of cores speak for, which the list of the rest leaves out. */
export function useCoreSensors(unit: UnitFacts | undefined): CoreRows {
  const readings = useCpuReadings();
  return useMemo(() => {
    const cores = coreSensors(unit, readings), rows = cores.map((c) => ({ label: c.label, of: [c.load.length ? c.load : undefined, c.clock && [c.clock], c.temp && [c.temp]] }));
    const more = coresMore(unit, readings);
    return { rows, more, drawn: new Set([...rows.flatMap((r) => r.of.flatMap((s) => (s?.length === 1 ? [s[0].id] : []))), ...more.ids]) };
  }, [unit, readings]);
}

const asRow = (r: Reading): SensorRow => ({ id: r.id, label: r.name, reading: r });
type Mode = "now" | "average" | "highest";
/** Every core on a row of its own, with all it says: now, on average or at its highest since Rig opened. A figure opens its sensor. */
export function EveryCore({ cores: { rows, more }, sensors }: { cores: CoreRows; /** The part's sensors, for what one means. */ sensors: readonly SensorRow[] }) {
  const { stats, last, traces, say: write, unit } = useSensorWords(), degrees = useTempUnit(), [open, setOpen] = useState<string | null>(null), [at, setAt] = useKept<Mode>("cores.show", "now");
  const cols = [0, 1, 2].filter((i) => rows.some((r) => r.of[i])), picked = open ? sensors.find((s) => s.reading?.id === open) : undefined;
  if (!rows.length || !cols.length) return null;
  const names = ["Usage", "Clock", "Temperature"], units = ["%", "GHz", degrees === "f" ? "°F" : "°C"], modes: Mode[] = traces ? ["now", "average", "highest"] : ["now", "highest"], mode = modes.includes(at) ? at : "now";
  const say = [(v: number) => String(Math.round(v)), ghz, (v: number) => formatTemp(v, degrees, { mark: "none" })];
  const of = (r: Reading) => { const s = stats(asRow(r)); return mode === "now" ? r.value : mode === "average" ? s.av : s.hi; };
  // A core's two threads share its usage: together now and on average, and the busier of them at the highest.
  const both = (rs: readonly Reading[]) => { const vs = rs.map(of).filter((v): v is number => v != null && Number.isFinite(v)); return !vs.length ? null : mode === "highest" ? Math.max(...vs) : vs.reduce((a, b) => a + b, 0) / vs.length; };
  const extra = more.cols.map((name, i) => { const r = more.rows.flatMap((x) => x.of[i])[0]; return { name, unit: r && unit(asRow(r)) }; });
  const head = (name: string, u?: string) => <th key={name} scope="col">{name}{u && <small>{u}</small>}</th>;
  return (
    <section className="sp-table" aria-label="Every core">
      <div className="sp-h"><h2>Every core</h2>
        <div className="sp-switch" role="radiogroup" aria-label="Which figures" onKeyDown={arrowKeys("radio")}>{modes.map((m) => <button key={m} type="button" role="radio" aria-checked={m === mode} tabIndex={m === mode ? 0 : -1} onClick={() => setAt(m)}>{m === "now" ? (last ? "Last" : "Now") : m === "average" ? "Average" : "Highest"}</button>)}</div>
      </div>
      <div className="pf-every">
        <table className="ps-table" aria-label="Every core">
          <thead><tr><td />{cols.map((i) => head(names[i], units[i]))}{extra.map((c) => head(c.name, c.unit))}</tr></thead>
          <tbody>{rows.map((r) => {
            const mine = more.rows.find((x) => x.label === r.label), cells = [
              ...cols.map((i) => { const rs = r.of[i] ?? [], v = both(rs); return { name: names[i], of: rs.length === 1 ? rs : [], text: v === null ? "–" : say[i](v), unit: units[i] }; }),
              ...extra.map((c, i) => { const rs = mine?.of[i] ?? []; return { name: c.name, of: rs, text: rs.length ? rs.map((x) => write(asRow(x), of(x))).join(" ") : "–", unit: c.unit }; })];
            return (
              <tr key={r.label} {...menuOn(r.label, () => [...cells.flatMap((c) => c.of.map((x, k) => ({ label: `${c.name} chart${c.of.length > 1 ? `, thread ${k + 1}` : ""}`, run: () => setOpen(x.id) }))), "line", { label: "Copy", run: () => copy(`${r.label}: ${cells.map((c) => `${c.name.toLowerCase()} ${c.text}${c.unit ? ` ${c.unit}` : ""}`).join(", ")}`) }])}>
                <th scope="row">{r.label}</th>
                {cells.map((c) => <td key={c.name}>{c.of.length ? c.of.map((x, k) => { const v = c.of.length === 1 ? c.text : write(asRow(x), of(x)); return <button key={x.id} type="button" aria-haspopup="dialog" aria-label={`${r.label} ${c.name.toLowerCase()}${c.of.length > 1 ? `, thread ${k + 1}` : ""}, ${v}`} onClick={() => setOpen(x.id)}>{v}</button>; }) : c.text}</td>)}
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      {picked && <SensorDetail row={picked} onClose={() => setOpen(null)} />}
    </section>
  );
}
