// One read, played: the chip's rows on the left, and the time each step takes on the right (OneRead.tsx), as the memory
// runs beside another of its profiles or a setting the tuning engine gives for this kit.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { inWords, memoryTries, type MemoryReads, type MemoryTry, type PCEvent, type Timings } from "@rig/core";
import { useKept } from "../../nav";
import { useRead, readValue } from "../../reads";
import { useApp } from "../../state";
import { useTypedTimings } from "../tuning/TimingsAsk";
import { useTip } from "../../components/Tip";
import { reducedMotion } from "../../appearance";
import { firstData, lengthOf, OneRead, STEP_WORDS, stepsOf, type ReadKind, type ReadRow, type StepId } from "./OneRead";
import { useReadAt, useReadClock, type ReadClock } from "./readClock";

const KINDS: [ReadKind, string][] = [["hit", "Row open already"], ["empty", "No row open"], ["miss", "Wrong row open"]];
const speed = (t: Timings) => `DDR${t.ddr}-${t.mts}`;

/** This kit's own next settings, once Windows' log is read: a PC that already fails has nothing to try. */
function useTries(): MemoryTry[] {
  const { pc, client } = useApp();
  const events = readValue(useRead<PCEvent[]>("events", (id) => client.events(id), { onChange: false }));
  const ramTimings = useTypedTimings(pc);
  return useMemo(() => (events && pc.units ? memoryTries({ pc: { kind: pc.kind, units: pc.units }, now: Date.now(), events, ramTimings }) : []), [events, pc.units, pc.kind, ramTimings]);
}

interface Against { id: string; name: string; row: ReadRow; /** A setting to try, not one the sticks list. */ idea?: boolean }

export function ReadStage({ reads }: { reads: MemoryReads }) {
  const { set } = useApp();
  const box = useRef<HTMLElement>(null), clock = useReadClock(box), tries = useTries(), tip = useTip();
  const [kind, setKind] = useState<ReadKind>("miss"), [want, setWant] = useKept<string | null>("mem-against", null);
  const { now, others } = reads;
  const list = useMemo((): Against[] => [
    ...others.map((o) => ({ id: o.profile, name: o.profile === "JEDEC" ? `Without ${now.profile.replace(/ \d+$/, "")}` : o.profile, row: { label: `${o.profile === "JEDEC" ? `Without ${now.profile.replace(/ \d+$/, "")}` : o.profile}, ${speed(o.timings)}`, timings: o.timings } })),
    // A step up in speed can wait a little longer for its first data, so it goes by its speed, not as "faster".
    ...tries.map((t) => (t.timings.mts === now.timings.mts ? { id: t.id, name: t.name, idea: true, row: { label: `${t.name}, ${inWords(t.timings)}`, timings: t.timings } } : { id: t.id, name: `${t.timings.mts} MT/s`, idea: true, row: { label: `${speed(t.timings)}, ${inWords(t.timings)}`, timings: t.timings } })),
  ], [others, tries, now]);
  const vs = list.find((x) => x.id === want) ?? list[0];
  const rows = useMemo((): ReadRow[] => [{ label: `Now, as ${now.profile} lists it`, timings: now.timings }, ...(vs ? [vs.row] : [])], [now, vs]);
  const { playing, ended } = useReadAt(clock);
  const pick = (k: ReadKind) => { setKind(k); if (reducedMotion()) clock.seek(Infinity); else requestAnimationFrame(() => clock.play(0)); };
  return (
    <section ref={box} className="mem-read" aria-labelledby="mem-read-h">
      <div className="mem-read-top">
        <h2 id="mem-read-h" {...tip.on({ title: "One read, slowed down", note: "100 million times slower, inside the memory alone. The processor's own part comes on top." })}>One read, slowed down</h2>
        <div className="seg" role="group" aria-label="Which read">{KINDS.map(([k, name]) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => pick(k)}>{name}</button>)}</div>
        {!reducedMotion() && <button type="button" className="btn sm" onClick={() => (playing ? clock.pause() : clock.play())}><svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d={playing ? "M4.5 3.5h2.6v9H4.5zM8.9 3.5h2.6v9H8.9z" : "M5 3.2v9.6L12.6 8z"} /></svg>{playing ? "Pause" : ended ? "Play again" : "Play"}</button>}
      </div>
      <div className="mem-read-in">
        <Bank row={rows[0]} length={lengthOf(rows, kind)} kind={kind} clock={clock} />
        <div>
          <OneRead rows={rows} kind={kind} scrub={clock} />
          {vs && (
            <div className="mem-against">
              <span id="mem-against">Against</span>
              <div className="seg" role="group" aria-labelledby="mem-against">{list.map((x) => <button key={x.id} type="button" aria-pressed={x === vs} onClick={() => setWant(x.id)}>{x.name}</button>)}</div>
              <p>{gain(now.timings, vs.row.timings, kind)}</p>
              {vs.idea && <button type="button" className="f-link" onClick={() => set({ tab: "tuning" })}>How to try it</button>}
            </div>
          )}
        </div>
      </div>
      {tip.node}
    </section>
  );
}

/** "9.5 ns slower, 29% less data", beside now. */
function gain(now: ReadRow["timings"], to: ReadRow["timings"], kind: ReadKind): string {
  const d = firstData(to, kind) - firstData(now, kind), more = Math.round((to.mts / now.mts - 1) * 100);
  return [Math.abs(d) < 0.05 ? "Same wait" : `${Math.abs(d).toFixed(1)} ns ${d < 0 ? "quicker" : "slower"}`, more && `${Math.abs(more)}% ${more < 0 ? "less" : "more"} data`].filter(Boolean).join(", ");
}

const ROWS = 7, COLS = 12, OLD = 1, NEW = 4, COL = 8;
const cells = (row: number, only?: number) => Array.from({ length: COLS }, (_, c) => (only !== undefined && c !== only ? "" : `M${10 + c * 13} ${row < ROWS ? 12 + row * 14 : 126}h10v10h-10Z`)).join("");
/** A chip's cells, with the row it reads into under them. Each part lights while its step runs, in time with the first row of the read. */
function Bank({ row, length, kind, clock }: { row: ReadRow; length: number; kind: ReadKind; clock: ReadClock }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const steps = stepsOf(row.timings, kind), at = Object.fromEntries(steps.map((s) => [s.id, s])) as Partial<Record<StepId, (typeof steps)[number]>>, after = length + 1;
    const during = (from: number, to: number, soft = 0.6): Keyframe[] => {
      const a = Math.max(0, from / length), b = to / length, e = soft / length;
      const frames: Keyframe[] = [{ opacity: a > 0 ? 0 : 1, offset: 0 }];
      if (a > 0) frames.push({ opacity: 0, offset: Math.max(0, a - e) }, { opacity: 1, offset: Math.min(1, a) });
      if (b < 1) frames.push({ opacity: 1, offset: b }, { opacity: 0, offset: Math.min(1, b + e) });
      return [...frames, { opacity: b < 1 ? 0 : 1, offset: 1 }];
    };
    const never: Keyframe[] = [{ opacity: 0 }, { opacity: 0 }];
    const on: Record<string, Keyframe[]> = {
      old: at.rp ? during(0, at.rp.ns * 0.7) : never, row: during(at.rcd?.at ?? 0, after), buffer: during(at.rcd ? at.rcd.at + at.rcd.ns * 0.5 : 0, after), cell: during(at.cl!.at, after), out: during(at.data!.at, after),
      ...Object.fromEntries(steps.map((s, i) => [`say-${s.id}`, during(s.at, steps[i + 1] ? steps[i + 1].at - 0.01 : after, 0.01)])),
    };
    const stops = [...box.current!.querySelectorAll<HTMLElement>("[data-l]")].map((el) => clock.add(el, on[el.dataset.l!] ?? never));
    return () => stops.forEach((s) => s());
  }, [row, length, kind, clock]);
  const layer = (id: string, d: string, more?: string) => <svg data-l={id} viewBox="0 0 176 172"><path d={d} />{more && <path className="mem-cell" d={more} />}</svg>;
  return (
    <div ref={box} className="mem-bank" aria-hidden="true">
      <div>
        <svg className="is-plain" viewBox="0 0 176 172"><rect x="6" y="122" width="164" height="18" rx="2" /><path d={Array.from({ length: ROWS + 1 }, (_, r) => cells(r)).join("")} /></svg>
        {layer("old", cells(OLD) + cells(ROWS))}{layer("row", cells(NEW))}{layer("buffer", cells(ROWS))}{layer("cell", "", cells(NEW, COL) + cells(ROWS, COL))}
        <svg data-l="out" viewBox="0 0 176 172"><path className="mem-out" d={`M${15 + COL * 13} 143V161M${10 + COL * 13} 156l5 6 5-6`} /></svg>
      </div>
      <p>{Object.entries(STEP_WORDS).map(([id, words]) => <b key={id} data-l={`say-${id}`}>{words}</b>)}</p>
    </div>
  );
}
