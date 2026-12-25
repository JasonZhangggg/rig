// The pieces the processor's and the graphics card's options are built from: lanes on one clock, spec groups, a compare table.
import { Fragment, type CSSProperties, type ReactNode } from "react";
import { TRACE_MS, type SensorRow, type SensorTrace } from "@rig/core";
import { strain, useSensorWords, useSheet } from "../../components/sheet";
import { useTempText } from "../../state";

export type Point = SensorTrace["points"][number];
export const readingOf = (rows: readonly SensorRow[], ...ids: string[]) => { for (const id of ids) { const r = rows.find((x) => (x.id === id || x.id.startsWith(`${id}:`)) && x.reading?.value != null); if (r) return r; } return undefined; };
/** A sensor's highest since Rig opened. */
export function useSeen(rows: readonly SensorRow[]) {
  const { stats } = useSensorWords();
  return (...ids: string[]) => { const r = readingOf(rows, ...ids); return r ? stats(r).hi ?? undefined : undefined; };
}

/* ---------- Lanes ---------- */
export interface LaneMark { at: number; words: ReactNode; /** The line the reading is held against, drawn darker. */ limit?: boolean }
export interface LaneDef {
  row: SensorRow; name: string; value: ReactNode; unit?: string; under?: ReactNode; look?: boolean;
  from?: number; /** The scale's foot in words, where it isn't 0. */ foot?: ReactNode; to: number; height: number; marks?: LaneMark[];
  /** A limit that moves with time, and what it's called at its end. */
  allowed?: { points: Point[]; words: ReactNode };
}

const LINE = 17;
/** Labels at their own heights, pushed apart where two would touch. */
function spread(at: number[], height: number): number[] {
  const order = at.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y), out: number[] = [];
  order.forEach((o, k) => { o.y = Math.max(o.y - LINE / 2, k ? order[k - 1].y + LINE : -LINE / 2); });
  for (let k = order.length - 1; k >= 0; k--) order[k].y = Math.min(order[k].y, k === order.length - 1 ? height - LINE + 3 : order[k + 1].y - LINE);
  for (const o of order) out[o.i] = o.y;
  return out;
}

const path = (points: readonly Point[], x: (t: number) => number, y: (v: number) => number, step?: boolean) => {
  let d = "", open = false, last = 0;
  for (const p of points) { if (p.v === null) { open = false; continue; } const a = (x(p.t) * 100).toFixed(2), b = y(p.v).toFixed(1); d += open ? `${step ? `L${a} ${last}` : ""}L${a} ${b}` : `M${a} ${b}`; open = true; last = Number(b); }
  return d;
};

/** The last five minutes of each reading, one under the other, with its value now at the left and its limits at the right. */
export function Lanes({ lanes, held, children }: { lanes: LaneDef[]; /** The sensor that says in words what holds it back. */ held?: SensorRow; children?: ReactNode }) {
  const { traces } = useSensorWords();
  const times = lanes.map((l) => traces?.get(l.row.reading!.id)?.points).find((p) => p?.length) ?? [], end = times[times.length - 1]?.t ?? 0;
  const x = (t: number) => (TRACE_MS - (end - t)) / TRACE_MS;
  const strip = held && traces && <HeldStrip points={traces.get(held.reading!.id)?.points ?? []} words={(v) => traces.words(held.reading!.id, v)} x={x} />;
  return (
    <section className="oc-lanes" aria-label="Last 5 minutes">
      {lanes.map((l, k) => {
        const lo = l.from ?? 0, y = (v: number) => l.height * (1 - Math.max(0, Math.min(1, (v - lo) / (l.to - lo)))), points = traces?.get(l.row.reading!.id)?.points ?? [];
        const ends = [...(l.marks ?? []).map((m) => ({ at: m.at, words: m.words, limit: m.limit })), ...(l.allowed?.points.length ? [{ at: l.allowed.points[l.allowed.points.length - 1].v ?? lo, words: l.allowed.words, limit: true }] : []), ...(l.foot != null ? [{ at: lo, words: l.foot, limit: false }] : [])];
        const places = spread(ends.map((m) => y(m.at)), l.height), now = points[points.length - 1]?.v;
        return (
          <Fragment key={l.name}>
            <div className={`oc-lane${k ? "" : " is-lead"}`}>
              <div className="oc-lane-now"><h2>{l.name}</h2><b className={l.look ? "is-look" : undefined}>{l.value}{l.unit && <small>{l.unit}</small>}</b>{l.under && <p>{l.under}</p>}</div>
              <div className="oc-plot" style={{ height: l.height }}>
                <svg viewBox={`0 0 100 ${l.height}`} preserveAspectRatio="none" aria-hidden="true">
                  {[1, 2, 3, 4].map((m) => <path key={m} className="t" d={`M${m * 20} 0V${l.height}`} />)}
                  {l.marks?.map((m, i) => <path key={i} className={m.limit ? "m is-limit" : "m"} d={`M0 ${y(m.at)}H100`} />)}
                  {l.allowed && <path className="m is-limit" d={path(l.allowed.points, x, y, true)} />}
                  <path className="v" d={path(points, x, y)} />
                </svg>
                {now != null && <i className="oc-dot" style={{ top: y(now) }} />}
              </div>
              <div className="oc-ends">{ends.map((m, i) => <span key={i} className={m.limit ? "is-limit" : undefined} style={{ top: places[i] }}>{m.words}</span>)}</div>
            </div>
            {!k && strip}
          </Fragment>
        );
      })}
      {children}
      <div className="oc-axis"><span /><p>{["5 min ago", "4", "3", "2", "1", "Now"].map((w, i) => <i key={w} style={{ left: `${i * 20}%` }}>{w}</i>)}</p></div>
    </section>
  );
}

/** From this much of the strip on, a stretch has room for its words. */
const WIDE = .16;
const WORDS: [RegExp, string][] = [[/^(none|idle)$/i, "Nothing"]];
const heldWords = (s: string | undefined) => (s === undefined ? "" : WORDS.find(([re]) => re.test(s))?.[1] ?? s);
function HeldStrip({ points, words, x }: { points: readonly Point[]; words: (v: number | null) => string | undefined; x: (t: number) => number }) {
  const runs: { from: number; to: number; say: string; kind: number }[] = [];
  points.forEach((p, i) => {
    if (p.v === null) return;
    const raw = words(p.v), say = heldWords(raw), from = x(p.t), to = i + 1 < points.length ? x(points[i + 1].t) : 1, was = runs[runs.length - 1];
    if (was && was.say === say) was.to = to; else runs.push({ from, to, say, kind: strain(raw) });
  });
  if (!runs.length) return null;
  const now = runs[runs.length - 1];
  return (
    <div className="oc-lane is-held">
      <div className="oc-lane-now"><h2>Held back by</h2></div>
      <div className="oc-held" aria-label={now.say}>{runs.map((r, i) => <span key={i} className={["", "is-held", "is-heat"][r.kind]} style={{ left: `${r.from * 100}%`, width: `calc(${(r.to - r.from) * 100}% - 2px)` }}>{r.to - r.from > WIDE && r.say}</span>)}</div>
      <div className="oc-ends">{now.to - now.from <= WIDE && <span className="is-limit">{now.say}</span>}</div>
    </div>
  );
}

/** How busy, in a row of its own over time: the darker the busier. */
export function LoadStrip({ points }: { points: readonly Point[] }) {
  const end = points[points.length - 1]?.t ?? 0, x = (t: number) => ((TRACE_MS - (end - t)) / TRACE_MS) * 100, by = ["", "", "", ""];
  points.forEach((p, i) => { if (p.v === null || p.v < 4) return; by[Math.min(3, Math.floor(p.v / 25))] += `M${x(p.t).toFixed(2)} 0H${(i + 1 < points.length ? x(points[i + 1].t) : 100).toFixed(2)}V1H${x(p.t).toFixed(2)}Z`; });
  return <svg className="oc-strip" viewBox="0 0 100 1" preserveAspectRatio="none" aria-hidden="true">{by.map((d, i) => d && <path key={i} d={d} style={{ opacity: 0.18 + i * 0.27 }} />)}</svg>;
}

/* ---------- Facts ---------- */
export type Item = string | [id: string, name: string] | { name: string; value: ReactNode; said?: string; look?: boolean; id?: string } | false | null | undefined;
/** Facts by their ids, or values the page has worked out, without the ones that have none. */
function useItems(items: readonly Item[]) {
  const { rows } = useSheet(), inUnit = useTempText();
  return items.flatMap((i) => {
    if (!i) return [];
    if (typeof i === "object" && !Array.isArray(i)) return i.value == null ? [] : [{ said: undefined, look: false, ...i }];
    const [id, name] = Array.isArray(i) ? i : [i, undefined], r = rows.get(id);
    return r?.text === undefined ? [] : [{ id, name: name ?? r.label, value: inUnit(r.text) as ReactNode, said: r.is === "model" ? undefined : r.said, look: false }];
  });
}
/** Small, name over value, four to a line. */
export function SpecGrid({ title, items }: { title: string; items: readonly Item[] }) {
  const all = useItems(items);
  return <section className="oc-spec"><h2>{title}</h2><dl>{all.map((i) => <div key={i.name} data-fact={i.id}><dt>{i.name}</dt><dd className={i.look ? "is-look" : undefined}>{i.value}{i.said && <small> {i.said}</small>}</dd></div>)}</dl></section>;
}

/** A group with its name on its frame. */
export const Box = ({ title, note, area, children }: { title: string; note?: ReactNode; area: string; children: ReactNode }) => (
  <section className="oc-box" style={{ gridArea: area }}><h2>{title}{note != null && <small> {note}</small>}</h2>{children}</section>
);
export const Lead = ({ value, unit, look, bar, of }: { value: ReactNode; unit?: string; look?: boolean; /** 0 to 1. */ bar?: number; of?: ReactNode }) => (
  <div className="oc-lead"><b className={look ? "is-look" : undefined}>{value}{unit && <small>{unit}</small>}</b>{of && <span>{of}</span>}{bar !== undefined && <Bar at={bar} />}</div>
);
export const Bar = ({ at, look }: { at: number; look?: boolean }) => <i className={`oc-bar${look ? " is-look" : ""}`} aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(1, at)) * 100}%` }} /></i>;
export function Facts({ items }: { items: readonly Item[] }) {
  const all = useItems(items);
  return <dl className="oc-facts">{all.map((i) => <div key={i.name} data-fact={i.id}><dt>{i.name}</dt><dd className={i.look ? "is-look" : undefined}>{i.value}{i.said && <small> {i.said}</small>}</dd></div>)}</dl>;
}
/** Every group of the sheet as a word to press. */
export function MoreLine({ skip = [] }: { skip?: readonly string[] }) {
  const { sheet, open } = useSheet();
  const has = sheet.groups.filter((g) => !skip.includes(g.id) && g.rows.some((r) => r.value !== undefined));
  return <p className="oc-more">{has.map((g) => <button key={g.id} type="button" aria-haspopup="dialog" onClick={() => open(g.id)}>{g.title}</button>)}</p>;
}

/* ---------- Compare ---------- */
export interface VsRow { key: string; name: ReactNode; on?: boolean; /** Rated, set to, now, highest seen. */ cells: [ReactNode, ReactNode, ReactNode, ReactNode]; say?: ReactNode; look?: boolean; /** Now as a share of what it's held against, 0 to 1. */ share?: number }
export function VsTable({ label, cols, groups }: { label: string; cols: [ReactNode, ReactNode, ReactNode, ReactNode]; groups: { title: string; /** Quiet words under the columns, for this group. */ notes?: [string?, string?, string?, string?]; rows: (VsRow | false | null | undefined)[] }[] }) {
  return (
    <table className="oc-vs" aria-label={label}>
      <colgroup><col className="n" /><col /><col /><col className="now" /><col /><col className="s" /></colgroup>
      <thead><tr><td />{cols.map((c, i) => <th key={i} scope="col" className={i === 2 ? "now" : undefined}>{c}</th>)}<td /></tr></thead>
      {groups.map((g) => ({ ...g, rows: g.rows.filter((r): r is VsRow => !!r) })).filter((g) => g.rows.length).map((g) => (
        <tbody key={g.title}>
          <tr className="g"><th scope="colgroup">{g.title}</th>{[0, 1, 2, 3].map((i) => <td key={i} className={i === 2 ? "now" : undefined}>{g.notes?.[i]}</td>)}<td /></tr>
          {g.rows.map((r) => (
            <tr key={r.key} className={r.on ? "is-on" : undefined}>
              <th scope="row">{r.name}</th>
              {r.cells.map((c, i) => <td key={i} className={[i === 2 && "now", c == null && "none"].filter(Boolean).join(" ") || undefined}>{c ?? (i === 2 ? "" : <span className="sr-only">none</span>)}</td>)}
              <td className={`s${r.look ? " is-look" : ""}`}>{r.say}{r.share !== undefined && <Bar at={r.share} look={r.look} />}</td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}
export const U = ({ v, u }: { v: ReactNode; u: string }) => <>{v}<small>{u}</small></>;
export const cols = (n: number): CSSProperties => ({ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` });
