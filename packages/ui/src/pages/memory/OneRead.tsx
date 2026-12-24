// One read from memory, drawn to time: each step as wide as the nanoseconds it takes, with a mark for every clock tick, and
// each speed on a row of its own over one ruler. The memory page plays it (`scrub`); on the Tuning tab it stands still.
import { memo, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent } from "react";
import type { Timings } from "@rig/core";
import { useReadAt, type ReadClock } from "./readClock";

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
export const STEP_WORDS: Record<StepId, string> = { rp: "Close the old row", rcd: "Open the right row", cl: "Find the column", data: "Data" };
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
export const lengthOf = (rows: readonly ReadRow[], kind: ReadKind) => Math.max(...rows.map((r) => { const s = stepsOf(r.timings, kind).at(-1)!; return s.at + s.ns; }));

/** The ruler is the same for every speed of one kind of memory, so nothing is drawn to another scale when you compare. */
const RULER = { 4: 48, 5: 60 };
const share = (v: number, of: number) => `${((v / of) * 100).toFixed(3)}%`;
const ns = (v: number) => `${v.toFixed(1)} ns`;

export function OneRead({ rows, kind, scrub }: { rows: readonly ReadRow[]; kind: ReadKind; /** Makes it play, and move under a hand or the arrow keys. */ scrub?: ReadClock }) {
  const need = lengthOf(rows, "miss"), usual = RULER[rows[0].timings.ddr], max = need > usual ? Math.ceil(need / 4) * 4 : usual;
  const drawn = (
    <>
      {rows.map((r, i) => <Row key={i} row={r} kind={kind} max={max} moves={!!scrub} />)}
      <div className="read-ruler">{Array.from({ length: Math.floor((max - 1) / 10) + 1 }, (_, i) => <span key={i} style={{ left: share(i * 10, max) }}>{i * 10}{i ? "" : " ns"}</span>)}</div>
    </>
  );
  const said = rows.map((r) => `${r.label}: ${ns(firstData(r.timings, kind))} to the first data. ${stepsOf(r.timings, kind).slice(0, -1).map((s) => `${STEP_WORDS[s.id]} ${ns(s.ns)}`).join(", ")}.`).join(" ");
  return scrub ? <Scrubbed rows={rows} kind={kind} max={max} clock={scrub} said={said}>{drawn}</Scrubbed> : <div className="read" role="img" aria-label={said}>{drawn}</div>;
}

const BY = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageUp: -10, PageDown: 10, Home: -Infinity, End: Infinity } as const;
function Scrubbed({ rows, kind, max, clock, said, children }: { rows: readonly ReadRow[]; kind: ReadKind; max: number; clock: ReadClock; said: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const length = lengthOf(rows, kind), { now } = useReadAt(clock);
  useLayoutEffect(() => {
    clock.fit(length);
    const w = (length / max) * 100, move = (from: number, to: number): Keyframe[] => [{ transform: `translateX(${from}%)` }, { transform: `translateX(${to}%)` }];
    // What's done is a window over a finished copy: the window comes in from the left as the copy inside it goes the other way.
    const stops = [...box.current!.querySelectorAll(".read-done")].flatMap((el) => [clock.add(el, move(-100, w - 100)), clock.add(el.firstElementChild!, move(100, 100 - w))]);
    stops.push(clock.add(box.current!.querySelector(".read-head")!, move(0, w)));
    return () => stops.forEach((s) => s());
  }, [rows, kind, max, length, clock]);
  const point = (e: PointerEvent) => { const at = box.current!.getBoundingClientRect(); if (at.width) clock.seek(((e.clientX - at.left) / at.width) * max); };
  const key = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const by = BY[e.key as keyof typeof BY];
    if (e.key === " ") clock.playing ? clock.pause() : clock.play();
    else if (by !== undefined) clock.seek(Math.max(0, Math.min(length, clock.now) + by));
    else return;
    e.preventDefault();
  };
  const step = stepsOf(rows[0].timings, kind).filter((s) => s.at <= now).at(-1)!;
  return (
    <div className="read is-scrubbed">
      <div ref={box} role="slider" tabIndex={0} aria-label="Moment in the read" aria-valuemin={0} aria-valuemax={Math.round(length)} aria-valuenow={Math.round(now)} aria-valuetext={`${now.toFixed(1)} nanoseconds, ${STEP_WORDS[step.id]}`}
        onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture?.(e.pointerId); point(e); }} onPointerMove={(e) => { if (e.buttons & 1) point(e); }} onKeyDown={key}>
        {children}
        <i className="read-head" />
      </div>
      <p className="sr-only">{said}</p>
    </div>
  );
}

const Row = memo(function Row({ row, kind, max, moves }: { row: ReadRow; kind: ReadKind; max: number; moves: boolean }) {
  const { timings: t } = row, steps = stepsOf(t, kind), open = steps.find((s) => s.id === "rcd"), held = t.ras * tick(t.mts);
  const blocks = steps.map((s) => (
    <div key={s.id} className={`read-step${s.id === "data" ? " is-data" : ""}`} style={{ left: share(s.at, max), width: share(s.ns, max), "--ticks": s.ticks } as React.CSSProperties}>
      {s.id !== "data" && <><b>{STEP_WORDS[s.id].split(" ")[0]}<i> {STEP_WORDS[s.id].split(" ").slice(1).join(" ")}</i></b><span><i>{TICKS_OF[s.id]} {s.ticks}, </i>{ns(s.ns)}</span></>}
    </div>
  ));
  return (
    <div className="read-row">
      <p><b>{row.label}</b><span><b>{ns(steps.at(-1)!.at)}</b><i> to the first data</i></span></p>
      <div className="read-line">{moves ? <><div className="read-plain">{blocks}</div><div className="read-done"><div>{blocks}</div></div></> : blocks}</div>
      {kind !== "hit" && <div className="read-open">{open && <><i style={{ left: share(open.at, max), width: share(Math.min(held, max - open.at), max) }} /><span style={{ left: share(open.at, max) }}>Open at least {ns(held)}, tRAS {t.ras}</span></>}</div>}
    </div>
  );
});
