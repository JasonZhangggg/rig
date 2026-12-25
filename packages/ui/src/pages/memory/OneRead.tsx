// One read from memory, drawn to time on the Tuning tab: each step as wide as the nanoseconds it takes, with a mark for every
// clock tick, and each speed on a row of its own over one ruler.
import { memo } from "react";
import type { Timings } from "@rig/core";

/** hit: the row it needs is open already. empty: no row is open. miss: another row is, and has to be closed first. */
export type ReadKind = "hit" | "empty" | "miss";
export interface ReadRow {
  /** "XMP 1, DDR4-3000". Whether these are the timings in use or listed ones is the caller's to say here. */
  label: string;
  timings: Pick<Timings, "ddr" | "mts" | "cl" | "rcd" | "rp" | "ras">;
}

export type StepId = "rp" | "rcd" | "cl" | "data";
export interface ReadStep { id: StepId; ticks: number; /** ns from the start, and how long it takes. */ at: number; ns: number }
const STEPS: Record<ReadKind, StepId[]> = { miss: ["rp", "rcd", "cl", "data"], empty: ["rcd", "cl", "data"], hit: ["cl", "data"] };
const STEP_WORDS: Record<StepId, string> = { rp: "Close the old row", rcd: "Open the right row", cl: "Find the column", data: "Data" };
const TICKS_OF = { rp: "tRP", rcd: "tRCD", cl: "tCL" };
const tick = (mts: number) => 2000 / mts;

/** The steps of a read, in order. Data moves twice a tick: 8 beats on DDR4, 16 on DDR5 (JEDEC's burst lengths). */
export function stepsOf(t: ReadRow["timings"], kind: ReadKind): ReadStep[] {
  let at = 0;
  return STEPS[kind].map((id) => {
    const ticks = id === "data" ? (t.ddr === 5 ? 8 : 4) : t[id], s = { id, ticks, at, ns: ticks * tick(t.mts) };
    at += s.ns;
    return s;
  });
}
/** From asking to the first piece of data, ns. */
export const firstData = (t: ReadRow["timings"], kind: ReadKind) => stepsOf(t, kind).at(-1)!.at;
const lengthOf = (rows: readonly ReadRow[], kind: ReadKind) => Math.max(...rows.map((r) => { const s = stepsOf(r.timings, kind).at(-1)!; return s.at + s.ns; }));

/** The ruler is the same for every speed of one kind of memory, so nothing is drawn to another scale when you compare. */
const RULER = { 4: 48, 5: 60 };
const share = (v: number, of: number) => `${((v / of) * 100).toFixed(3)}%`;
const ns = (v: number) => `${v.toFixed(1)} ns`;

export function OneRead({ rows, kind }: { rows: readonly ReadRow[]; kind: ReadKind }) {
  const need = lengthOf(rows, "miss"), usual = RULER[rows[0].timings.ddr], max = need > usual ? Math.ceil(need / 4) * 4 : usual;
  const said = rows.map((r) => `${r.label}: ${ns(firstData(r.timings, kind))} to the first data. ${stepsOf(r.timings, kind).slice(0, -1).map((s) => `${STEP_WORDS[s.id]} ${ns(s.ns)}`).join(", ")}.`).join(" ");
  return (
    <div className="read" role="img" aria-label={said}>
      {rows.map((r, i) => <Row key={i} row={r} kind={kind} max={max} />)}
      <div className="read-ruler">{Array.from({ length: Math.floor((max - 1) / 10) + 1 }, (_, i) => <span key={i} style={{ left: share(i * 10, max) }}>{i * 10}{i ? "" : " ns"}</span>)}</div>
    </div>
  );
}

const Row = memo(function Row({ row, kind, max }: { row: ReadRow; kind: ReadKind; max: number }) {
  const { timings: t } = row, steps = stepsOf(t, kind), open = steps.find((s) => s.id === "rcd"), held = t.ras * tick(t.mts);
  const blocks = steps.map((s) => (
    <div key={s.id} className={`read-step${s.id === "data" ? " is-data" : ""}`} style={{ left: share(s.at, max), width: share(s.ns, max), "--ticks": s.ticks } as React.CSSProperties}>
      {s.id !== "data" && <><b>{STEP_WORDS[s.id].split(" ")[0]}<i> {STEP_WORDS[s.id].split(" ").slice(1).join(" ")}</i></b><span><i>{TICKS_OF[s.id]} {s.ticks}, </i>{ns(s.ns)}</span></>}
    </div>
  ));
  return (
    <div className="read-row">
      <p><b>{row.label}</b><span><b>{ns(steps.at(-1)!.at)}</b><i> to the first data</i></span></p>
      <div className="read-line">{blocks}</div>
      <div className="read-open">{open && <><i style={{ left: share(open.at, max), width: share(Math.min(held, max - open.at), max) }} /><span style={{ left: share(open.at, max) }}>Open at least {ns(held)}, tRAS {t.ras}</span></>}</div>
    </div>
  );
});
