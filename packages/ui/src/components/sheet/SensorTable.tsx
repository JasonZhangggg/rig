// Every sensor a part has, now, with its lowest, average and highest since Rig opened. Columns and decimals are fixed, so
// live figures move nothing. Pressing a row opens its chart, with what it means.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ASLEEP, sensorGroups, type SensorRow, type SensorTrace, type SensorTraces } from "@rig/core";
import { DetailSheet, useDetail } from "../DetailSheet";
import { copy, menuOn } from "../Menu";
import { useActions, useApp, useTempUnit } from "../../state";
import { useKept } from "../../nav";
import { BigChart } from "../../pages/simple/BigChart";
import { metricOf } from "../../pages/simple/Charts";
import { lastOnly } from "../../heatWords";
import { figure, unitOf } from "./facts";
import { FilterBox } from "./Find";

export interface TableRow extends SensorRow {
  /** A heading of its own, over the kind of sensor's: a drive's name. */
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

const CALM = /^(idle|none|p\d+$|pcie )/i, HEAT = /temperature|heat|hot/i;
/** What a words sensor said, for the part: calm, holding it back, or heat doing so. */
export const strain = (words: string | undefined): 0 | 1 | 2 => (words === undefined || CALM.test(words) ? 0 : HEAT.test(words) ? 2 : 1);
type WordsAt = (value: number | null) => string | undefined;
/** How long a sensor that answers in words said each one in the last five minutes, the longest first. */
function Said({ trace, words }: { trace: SensorTrace; words: WordsAt }) {
  const { points } = trace, ms = new Map<string, number>();
  for (let i = 1; i < points.length; i++) { const w = points[i].v === null ? undefined : words(points[i].v); if (w !== undefined) ms.set(w, (ms.get(w) ?? 0) + points[i].t - points[i - 1].t); }
  const time = (t: number) => { const s = Math.round(t / 1000), m = Math.floor(s / 60); return m ? `${m} min${s % 60 ? ` ${s % 60} s` : ""}` : `${s} s`; };
  return ms.size ? <><h3 className="ps-in-h">In the last 5 minutes</h3><dl className="ps-rows">{[...ms].sort((a, b) => b[1] - a[1]).map(([w, t]) => <div key={w} className="ps-row"><dt>{w}</dt><dd>{time(t)}</dd></div>)}</dl></> : null;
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

/** The way to a part's readings over the day, for a place that has them. */
export function useOverDay(place: string | undefined): (() => void) | undefined {
  const { set, go } = useApp();
  return place ? () => { set({ logsAt: { part: place, span: "day" } }); go("logs"); } : undefined;
}

/** One sensor on its own: its newest reading, its last minute as a chart, its lowest, average and highest since Rig opened, and what it means. */
export function SensorDetail({ row, place, onClose }: { row: SensorRow; /** Its page on Performance, where that isn't its part's: one drive of several. */ place?: string; onClose: () => void }) {
  const { set, go } = useApp();
  const { traces, kept, say, unit, stats, last } = useSensorWords(), chart = metricOf(row, kept, useTempUnit());
  const { t, lo, av, hi } = stats(row), r = row.reading!, fig = (name: string, v: ReactNode) => <div><dt>{name}</dt><dd>{v}</dd></div>;
  return (
    <DetailSheet title={row.label} line={r.text ?? `${say(row, r.value)} ${unit(row)}${last ? " at the last reading" : ""}`} onClose={onClose}
      actions={<button type="button" className="btn" onClick={() => { set({ logsAt: { part: place ?? r.part, span: "day" } }); onClose(); go("logs"); }}>See it over the day</button>}>
      {row.what && <p className="ps-sub">{row.what}</p>}
      {t && r.text !== undefined && <Said trace={t} words={(v) => traces?.words(r.id, v)} />}
      {chart && <div className="sp ps-chart"><BigChart {...chart} title={undefined} /></div>}
      {r.text === undefined && <><h3 className="ps-in-h">{t ? "Since Rig opened" : "Today"}</h3><dl className="ps-figs">{fig("Lowest", `${say(row, lo)} ${unit(row)}`)}{av !== null && fig("Average", `${say(row, av)} ${unit(row)}`)}{fig("Highest", `${say(row, hi)} ${unit(row)}`)}</dl></>}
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
  return <tbody ref={box}><tr className="g"><th colSpan={5} scope="colgroup">{title}</th></tr>{kept.current!.rows}</tbody>;
}

export function SensorTable({ id, place, title, rows, apart, hot }: {
  /** The part, for its detail. */ id: string; place?: string; title?: string; rows: readonly TableRow[];
  /** Sensors another table on the page already lists, by reading id: here only when they're searched for. */ apart?: ReadonlySet<string>;
  /** Sensors that need a look now, by id. */ hot?: ReadonlySet<string>;
}) {
  const { kept, traces, last, say, unit, stats } = useSensorWords(), day = useOverDay(place ?? id);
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
      {/* With every one of them said above, there's nothing to list. */}
      {(shown.length > 0 || !!q.trim() || !live.length) && <><div className="ps-bar">
        {title && <h2>{title}</h2>}
        <span className="ps-bar-note">{since ? `Since ${started.has(kept!) ? "you started over" : "Rig opened"}, ${lengthWords(Math.max(0, Date.now() - since))}` : traces ? "Waiting for the first reading" : "Lowest and highest are today's"}</span>
        {kept && <button type="button" className="btn ghost ps-keep" onClick={() => { started.add(kept); kept.reset(); }}>Reset</button>}
        <FilterBox q={q} onFind={setQ} placeholder="Find a sensor" />
      </div>
      <section className="ps-card ps-sensors" aria-label="Sensors">
        {shown.length > 0 && (
          <table className={`ps-st${last ? " is-last" : ""}`}>
            <colgroup><col /><col className="now" /><col /><col /><col /></colgroup>
            <thead><tr><th scope="col">Sensor</th><th scope="col">{last ? "Last" : "Current"}</th><th scope="col">Lowest</th><th scope="col">Average</th><th scope="col">Highest</th></tr></thead>
            {groups.map(([title, rs]) => (
              <Group key={title} title={title} of={`${rs.map((r) => r.id).join()}|${last}`} draw={() => rs.map((r) => {
                  const { lo, av, hi } = stats(r), words = r.reading!.text;
                  return (
                    <tr key={r.id} data-sensor={r.id} {...menuOn(r.label, () => [{ label: "Its chart", run: () => setOpen(r.reading!.id) }, day && { label: "See it over the day", run: day }, "line",
                      { label: "Copy", run: () => copy(words ?? `${say(r, r.reading!.value)} ${unit(r)}`.trim()) }, words === undefined && { label: "Copy its row", run: () => copy([r.label, ...[r.reading!.value, lo, av, hi].map((v) => say(r, v)), unit(r)].join("\t")) }])}>
                      <th scope="row">
                        <button type="button" className="ps-st-row" aria-haspopup="dialog" onClick={() => setOpen(r.reading!.id)}>{r.label}</button>
                        {words === undefined && <span className="ps-st-nar">{say(r, lo)} to {say(r, hi)}{unit(r) && ` ${unit(r)}`}{av !== null && `, average ${say(r, av)}`}</span>}
                      </th>
                      {words !== undefined ? <td colSpan={4} className="v is-words">{words}</td> : <>
                        <td className={`v${hot?.has(r.reading!.id) ? " is-look" : ""}`}>{say(r, r.reading!.value)}<small>{unit(r)}</small></td>
                        <td>{say(r, lo)}</td><td>{say(r, av)}</td><td>{say(r, hi)}</td>
                      </>}
                    </tr>
                  );
                })} />
            ))}
          </table>
        )}
        {!shown.length && <p className="ps-sub ps-st-none">{q.trim() ? `No sensor called "${q.trim()}" here.` : "No sensor reads anything right now."}</p>}
      </section></>}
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
