// Every sensor a part has, now, with its lowest, average and highest since Rig opened and its last five
// minutes. Columns and decimals are fixed, so live figures move nothing. Pressing a row opens it bigger, with what it means.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ASLEEP, sensorGroups, TRACE_MS, type Reading, type SensorRow, type SensorTrace, type SensorTraces } from "@rig/core";
import { DetailSheet, useDetail } from "../DetailSheet";
import { useActions, useApp, useTempUnit } from "../../state";
import { useKept } from "../../nav";
import { lastOnly } from "../../heatWords";
import { figure, unitOf } from "./facts";
import { FilterBox } from "./Find";

export interface TableRow extends SensorRow {
  /** A heading of its own, over the kind of sensor's: "Rest of the PC". */
  under?: string;
}

const never = () => () => {};
/** The traces of the PC on screen, drawn again with each reading, or null where only the newest reading is known. */
export function useTraces(): SensorTraces | null {
  const { client } = useActions();
  const { pc } = useApp();
  const traces = client.traces?.(pc.id) ?? null;
  useSyncExternalStore(traces?.subscribe.bind(traces) ?? never, () => traces?.since ?? null);
  return traces;
}

const MIN = 60_000, HOUR = 60 * MIN;
const lengthWords = (ms: number) => { const h = Math.floor(ms / HOUR), m = Math.floor((ms % HOUR) / MIN); return h ? `${h} h${m ? ` ${m} min` : ""}` : m ? `${m} min` : "less than a minute"; };
/** Traces a person started over, so the line over the table says since when. Kept while Rig is open, as the traces are. */
const started = new WeakSet<SensorTraces>();

/** How far apart the top and bottom of a line are at least, so a sensor's own flicker isn't drawn as mountains. */
function span(v: readonly number[], type: Reading["type"]): [number, number] {
  const lo = Math.min(...v), hi = Math.max(...v);
  const least = type === "temperature" || type === "load" || type === "control" || type === "level" ? 5 : Math.max(Math.abs(hi) * 0.02, 1e-3);
  if (hi - lo >= least) return [lo, hi];
  const mid = (lo + hi) / 2, from = lo >= 0 ? Math.max(0, mid - least / 2) : mid - least / 2;
  return [from, from + least];
}

/** The last five minutes as a line, grey, scaled to its own lowest and highest. A gap in the readings is a gap in it. */
export function Spark({ trace, type, tall }: { trace: SensorTrace; type: Reading["type"]; tall?: boolean }) {
  const { points } = trace, end = points[points.length - 1]?.t ?? 0, h = tall ? 120 : 20;
  const known = points.filter((p): p is { t: number; v: number } => p.v !== null);
  if (known.length < 2) return null;
  const [lo, hi] = span(known.map((p) => p.v), type);
  const x = (t: number) => ((TRACE_MS - (end - t)) / TRACE_MS) * 100, y = (v: number) => h - 1.5 - ((v - lo) / (hi - lo)) * (h - 3);
  const runs: { t: number; v: number }[][] = [[]];
  for (const p of points) if (p.v === null) runs.push([]); else runs[runs.length - 1].push({ t: p.t, v: p.v });
  const lines = runs.filter((r) => r.length > 1).map((r) => r.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(2)} ${y(p.v).toFixed(2)}`).join(""));
  return (
    <svg className={`ps-spark${tall ? " is-tall" : ""}`} viewBox={`0 0 100 ${h}`} preserveAspectRatio="none" aria-hidden="true">
      {runs.filter((r) => r.length > 1).map((r, i) => <path key={`a${i}`} className="a" d={`${lines[i]}L${x(r[r.length - 1].t).toFixed(2)} ${h}L${x(r[0].t).toFixed(2)} ${h}Z`} />)}
      {lines.map((d, i) => <path key={i} d={d} />)}
    </svg>
  );
}

const CALM = /^(idle|none|p\d+$|pcie )/i, HEAT = /temperature|heat|hot/i;
const CELLS = 45;
/** What a words sensor said, for the part: calm, holding it back, or heat doing so. */
export const strain = (words: string | undefined): 0 | 1 | 2 => (words === undefined || CALM.test(words) ? 0 : HEAT.test(words) ? 2 : 1);
type WordsAt = (value: number | null) => string | undefined;
/** The last five minutes of a sensor that answers in words: a mark for each stretch something held it back, amber for heat. */
function Strip({ trace, words }: { trace: SensorTrace; words: WordsAt }) {
  const { points } = trace, end = points[points.length - 1]?.t ?? 0;
  const cells = Array.from({ length: CELLS }, (): "" | "on" | "hot" => "");
  for (const p of points) {
    if (p.v === null) continue;
    const i = Math.min(CELLS - 1, Math.max(0, Math.floor(((TRACE_MS - (end - p.t)) / TRACE_MS) * CELLS)));
    const kind = (["", "on", "hot"] as const)[strain(words(p.v))];
    if (kind === "hot" || !cells[i]) cells[i] = kind;
  }
  return <div className="ps-strip" aria-hidden="true">{cells.map((c, i) => <i key={i} className={c || undefined} />)}</div>;
}

/** The heading each kind of sensor stands under. */
const TITLE = new Map(sensorGroups.map(([t, title]) => [t, title]));
const groupsOf = (rows: readonly TableRow[]) => {
  const by = new Map<string, TableRow[]>();
  for (const r of rows) { const t = r.under ?? TITLE.get(r.reading!.type) ?? "Other"; by.set(t, [...(by.get(t) ?? []), r]); }
  // A heading of its own goes last: it isn't this part.
  return [...by].sort(([, a], [, b]) => Number(!!a[0].under) - Number(!!b[0].under));
};

/** How a sensor's values are written: its figure, its unit, and its lowest, average and highest. The same in every place that shows one. */
export function useSensorWords() {
  const { pc } = useApp();
  const fahrenheit = useTempUnit() === "f";
  const kept = useTraces();
  // A line is 150 readings put in order each time it's asked for, so each is asked for once a drawing.
  const got = new Map<string, SensorTrace | undefined>();
  const traces = kept && { since: kept.since, get: (id: string) => { if (!got.has(id)) got.set(id, kept.get(id)); return got.get(id); }, words: (id: string, v: number | null) => kept.words(id, v) };
  // A count's decimals are none, and a multiplier's are always there, whatever this moment's figure is.
  const whole = (r: SensorRow) => { const t = traces?.get(r.reading!.id); return [r.reading!.value, t ? t.min : r.reading!.min, t ? t.max : r.reading!.max].every((v) => v == null || Number.isInteger(v)); };
  const say = (r: SensorRow, v: number | null | undefined) => (v == null ? "–" : r.reading!.type === "temperature" && fahrenheit ? figure(v * 1.8 + 32, "temperature") : figure(v, r.reading!.type, r.reading!.part, whole(r)));
  const unit = (r: SensorRow) => (r.reading!.type === "temperature" && fahrenheit ? "°F" : unitOf(r.reading!.type, r.reading!.part));
  const stats = (r: SensorRow) => { const t = traces?.get(r.reading!.id); return t ? { t, lo: t.min, av: t.avg as number | null, hi: t.max } : { t: undefined, lo: r.reading!.min, av: null, hi: r.reading!.max }; };
  return { kept, traces, last: lastOnly(pc), say, unit, stats };
}

/** One sensor on its own: now, its lowest, average and highest, its last five minutes, and what it means. */
export function SensorDetail({ row, place, onClose }: { row: SensorRow; /** Its page on Performance, where that isn't its part's: one drive of several. */ place?: string; onClose: () => void }) {
  const { set, go } = useApp();
  const { traces, say, unit, stats, last } = useSensorWords();
  const { t, lo, av, hi } = stats(row), r = row.reading!, fig = (name: string, v: ReactNode) => <div><dt>{name}</dt><dd>{v}</dd></div>;
  return (
    <DetailSheet title={row.label} line={r.text ?? `${say(row, r.value)} ${unit(row)} ${last ? "at the last reading" : "now"}`} onClose={onClose}
      actions={<button type="button" className="btn" onClick={() => { set({ logsAt: { part: place ?? r.part, span: "day" } }); onClose(); go("logs"); }}>See it over the day</button>}>
      {row.what && <p className="ps-sub">{row.what}</p>}
      {t && (r.text !== undefined ? <Strip trace={t} words={(v) => traces?.words(r.id, v)} /> : <><Spark trace={t} type={r.type} tall /><p className="ps-ends"><span>5 minutes ago</span><span>Now</span></p></>)}
      {r.text === undefined && <dl className="ps-figs">{fig("Lowest", `${say(row, lo)} ${unit(row)}`)}{av !== null && fig("Average", `${say(row, av)} ${unit(row)}`)}{fig("Highest", `${say(row, hi)} ${unit(row)}`)}</dl>}
      <p className="ps-note">Its own name: {r.name}</p>
    </DetailSheet>
  );
}

/** One kind's rows. Off screen they keep the readings they had, so a long table costs only what's in view. */
function Group({ title, of, draw }: { title: string; /** Which rows, and whether they're live. */ of: string; draw: () => ReactNode }) {
  const box = useRef<HTMLTableSectionElement>(null), [near, setNear] = useState(true), kept = useRef<{ of: string; rows: ReactNode }>();
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((seen) => setNear(seen[seen.length - 1].isIntersecting), { rootMargin: "300px" });
    io.observe(box.current!);
    return () => io.disconnect();
  }, []);
  if (near || kept.current?.of !== of) kept.current = { of, rows: draw() };
  return <tbody ref={box}><tr className="g"><th colSpan={6} scope="colgroup">{title}</th></tr>{kept.current!.rows}</tbody>;
}

export function SensorTable({ id, place, title, rows, apart, hot }: {
  /** The part, for its detail. */ id: string; place?: string; title?: string; rows: readonly TableRow[];
  /** Sensors another table on the page already lists, by reading id: here only when they're searched for. */ apart?: ReadonlySet<string>;
  /** Sensors that need a look now, by id. */ hot?: ReadonlySet<string>;
}) {
  const { kept, traces, last, say, unit, stats } = useSensorWords();
  const [q, setQ] = useKept(`sensors:${id}`, "");
  const [open, setOpen] = useDetail(`sensor-${id}`);
  const [more, setMore] = useState(false);
  const live = rows.filter((r) => r.reading?.value != null), missing = rows.filter((r) => r.reading?.value == null);
  const shown = !q.trim() ? live.filter((r) => !apart?.has(r.reading!.id)) : live.filter((r) => `${r.label} ${r.reading!.name} ${r.what ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  const groups = useMemo(() => groupsOf(shown), [shown]);

  const picked = open ? live.find((r) => r.reading!.id === open) : undefined;
  const since = traces?.since;
  return (
    <>
      <div className="ps-bar">
        {title && <h2>{title}</h2>}
        <span className="ps-bar-note">{since ? `Since ${started.has(kept!) ? "you started over" : "Rig opened"}, ${lengthWords(Math.max(0, Date.now() - since))}` : traces ? "Waiting for the first reading" : "Lowest and highest are today's"}</span>
        {kept && <button type="button" className="btn ghost ps-keep" onClick={() => { started.add(kept); kept.reset(); }}>Reset</button>}
        <FilterBox q={q} onFind={setQ} placeholder="Find a sensor" />
      </div>
      <section className="ps-card ps-sensors" aria-label="Sensors">
        {shown.length > 0 && (
          <table className={`ps-st${last ? " is-last" : ""}`}>
            <colgroup><col /><col className="now" /><col /><col /><col /><col className="trace" /></colgroup>
            <thead><tr><th scope="col">Sensor</th><th scope="col">{last ? "Last" : "Now"}</th><th scope="col">Lowest</th><th scope="col">Average</th><th scope="col">Highest</th><th scope="col">Last 5 minutes</th></tr></thead>
            {groups.map(([title, rs]) => (
              <Group key={title} title={title} of={`${rs.map((r) => r.id).join()}|${last}`} draw={() => rs.map((r) => {
                  const { t, lo, av, hi } = stats(r), words = r.reading!.text;
                  return (
                    <tr key={r.id} data-sensor={r.id}>
                      <th scope="row">
                        <button type="button" className="ps-st-row" aria-haspopup="dialog" onClick={() => setOpen(r.reading!.id)}>{r.label}</button>
                        {words === undefined && <span className="ps-st-nar">{say(r, lo)} to {say(r, hi)}{unit(r) && ` ${unit(r)}`}{av !== null && `, average ${say(r, av)}`}</span>}
                      </th>
                      {words !== undefined ? <td colSpan={4} className="v is-words">{words}</td> : <>
                        <td className={`v${hot?.has(r.reading!.id) ? " is-look" : ""}`}>{say(r, r.reading!.value)}<small>{unit(r)}</small></td>
                        <td>{say(r, lo)}</td><td>{say(r, av)}</td><td>{say(r, hi)}</td>
                      </>}
                      <td className="ps-spark-td">{t && (words !== undefined ? <Strip trace={t} words={(v) => traces?.words(r.reading!.id, v)} /> : <Spark trace={t} type={r.reading!.type} />)}</td>
                    </tr>
                  );
                })} />
            ))}
          </table>
        )}
        {!shown.length && <p className="ps-sub ps-st-none">{q.trim() ? `No sensor called "${q.trim()}" here.` : "No sensor reads anything right now."}</p>}
      </section>
      {missing.length > 0 && !q.trim() && <div className="lv-missing"><button type="button" className="btn ghost sm ps-hang" aria-haspopup="dialog" onClick={() => setMore(true)}>{missing.every((r) => r.without === ASLEEP) ? "Asleep" : "Not reported"} ({missing.length})</button></div>}
      {more && (
        <DetailSheet title="Not reported" onClose={() => setMore(false)}>
          <dl className="ps-rows">{missing.map((r) => <div key={r.id} className="ps-row is-none" data-sensor={r.id}><dt>{r.label}{r.under && `, ${r.under}`}</dt><dd>{r.without ?? "No reading now"}</dd></div>)}</dl>
        </DetailSheet>
      )}
      {picked && <SensorDetail row={picked} place={place} onClose={() => setOpen(null)} />}
    </>
  );
}
