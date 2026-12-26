// The processor's cores: side by side as they are now, or each with its average and highest since Rig opened.
import { useMemo, useState } from "react";
import { coreSensors, coresMore, coresNow, formatTemp, type CoreNow, type CoresMore, type Reading, type SensorRow, type UnitFacts } from "@rig/core";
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
/** Every core with its usage, clock and temperature: now, on average and at the highest. Under them what else each core says, now. A figure now opens its sensor. */
export function EveryCore({ cores: { rows, more }, sensors }: { cores: CoreRows; /** The part's sensors, for what one means. */ sensors: readonly SensorRow[] }) {
  const { stats, last, traces, say: write, unit } = useSensorWords(), degrees = useTempUnit(), [open, setOpen] = useState<string | null>(null);
  const cols = [0, 1, 2].filter((i) => rows.some((r) => r.of[i])), picked = open ? sensors.find((s) => s.reading?.id === open) : undefined;
  if (!rows.length || !cols.length) return null;
  const names = ["Usage, %", "Clock, GHz", `Temperature, ${degrees === "f" ? "°F" : "°C"}`], short = ["usage", "clock", "temperature"];
  const say = [(v: number) => String(Math.round(v)), ghz, (v: number) => formatTemp(v, degrees, { mark: "none" })];
  const mean = (vs: (number | null | undefined)[]) => { const known = vs.filter((v): v is number => v != null); return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null; };
  return (
    <section className="sp-table" aria-label="Every core">
      <div className="sp-h"><h2>Every core</h2><span>{traces ? "Since Rig opened" : "Highest today"}</span></div>
      <div className="pf-every">
        <table className="ps-table" aria-label="Every core">
          <thead>
            <tr><td />{cols.map((i) => [traces && <td key={`a${i}`} className="av" />, <th key={i} scope="colgroup" colSpan={2}>{names[i]}</th>])}</tr>
            <tr><td />{cols.map((i) => [<th key={`n${i}`} scope="col" className="now">{last ? "Last" : "Now"}</th>, traces && <th key={`a${i}`} scope="col" className="av">Average</th>, <th key={`h${i}`} scope="col">Highest</th>])}</tr>
          </thead>
          <tbody>{rows.map((r) => (
            <tr key={r.label}><th scope="row">{r.label}</th>{cols.map((i) => {
              const of = r.of[i] ?? [], at = of.map((x) => stats({ id: x.id, label: x.name, reading: x })), now = mean(of.map((x) => x.value)), av = mean(at.map((s) => s.av)), hi = Math.max(...at.map((s) => s.hi ?? -Infinity)), cell = (v: number | null) => (v === null || !Number.isFinite(v) ? "–" : say[i](v));
              return [<td key={`n${i}`} className="now">{of.length === 1 && now !== null ? <button type="button" aria-haspopup="dialog" aria-label={`${r.label} ${short[i]}, ${cell(now)}`} onClick={() => setOpen(of[0].id)}>{cell(now)}</button> : cell(now)}</td>, traces && <td key={`a${i}`} className="av">{cell(av)}</td>, <td key={`h${i}`}>{cell(hi)}</td>];
            })}</tr>
          ))}</tbody>
        </table>
        {more.cols.length > 0 && (
          <table className="ps-table pf-each" aria-label="More of each core">
            <thead><tr><td />{more.cols.map((name, i) => { const r = more.rows.flatMap((x) => x.of[i])[0], u = r && unit(asRow(r)); return <th key={name} scope="col">{name}{u && `, ${u}`}</th>; })}</tr></thead>
            <tbody>{more.rows.map((r) => (
              <tr key={r.label}><th scope="row">{r.label}</th>{r.of.map((of, i) => (
                <td key={more.cols[i]}>{of.length ? of.map((x) => { const v = write(asRow(x), x.value); return <button key={x.id} type="button" aria-haspopup="dialog" aria-label={`${r.label} ${more.cols[i].toLowerCase()}, ${v}`} onClick={() => setOpen(x.id)}>{v}</button>; }) : "–"}</td>
              ))}</tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {picked && <SensorDetail row={picked} onClose={() => setOpen(null)} />}
    </section>
  );
}
