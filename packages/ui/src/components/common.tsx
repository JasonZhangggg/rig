import { useEffect, useRef, useState } from "react";
import type { DiffRow } from "@rig/core";
import { reducedMotion } from "../appearance";

export const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

/** A drawn cross for a close or remove button, `size` px square. */
export const Close = ({ size = 16 }: { size?: number }) => (
  <svg viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg>
);

export const StatusChip = ({ status }: { status: "applied" | "undone" }) =>
  status === "applied" ? <span className="chip ok">Applied</span> : <span className="chip quiet">Undone</span>;

/**
 * A change's settings, what they were and what they become. `done` is for a change in the record: once applied its
 * columns are Before and Now; once undone, what Rig had set and Now, so the struck value is the one no longer in place.
 * Before anything is applied nothing is struck: the Now column is still what the PC has.
 */
export function DiffTable({ rows, done }: { rows: DiffRow[]; done?: "applied" | "undone" }) {
  const [a, b] = done === "applied" ? ["Before", "Now"] : done === "undone" ? ["Rig had set", "Now"] : ["Now", "After"];
  return (
    <table className={done ? "diff" : "diff pending"}>
      <thead><tr><th>Setting</th><th>{a}</th><th className="arrow"><span className="sr-only">changes to</span></th><th>{b}</th></tr></thead>
      <tbody>
        {rows.map(([k, was, then]) => {
          const [from, to] = done === "undone" ? [then, was] : [was, then];
          return <tr key={k}><td>{k}</td><td className="before">{from}</td><td className="arrow">→</td><td className="after">{to}</td></tr>;
        })}
      </tbody>
    </table>
  );
}


/** The mark beside a reading near its limit, so that doesn't rest on color alone. */
export const Warm = () => (
  <span className="warm-mark"><svg viewBox="0 0 10 10" width="8" height="8" aria-hidden="true"><path d="M5 1.5 9 8.5H1z" fill="currentColor" /></svg><span className="sr-only">, near its limit</span></span>
);

/** Motion is off, or no one would see it. */
const still = () => reducedMotion() || document.hidden || typeof requestAnimationFrame !== "function";

/**
 * A settled figure, like a score or a share of the drives, that counts up to its value the first time it shows, over
 * `ms` on an ease-out curve, and then jumps to any later value. Null while the figure isn't known yet; it counts up once
 * it is. With reduced motion, or the window hidden, it shows the value at once. Never for live readings: a figure that
 * changes every few seconds would never stand still.
 */
export function useTween(value: number, opts?: { ms?: number; from?: number }): number;
export function useTween(value: number | null, opts?: { ms?: number; from?: number }): number | null;
export function useTween(value: number | null, { ms = 600, from = 0 }: { ms?: number; from?: number } = {}): number | null {
  const settled = useRef(false);
  /** The value being counted up to, so a new one on the way jumps there instead of counting again. */
  const target = useRef<number | null>(null);
  const [shown, setShown] = useState(() => (value === null || still() ? value : from));
  useEffect(() => {
    if (value === null) { setShown(null); return; }
    if (settled.current || still() || (target.current !== null && target.current !== value)) {
      settled.current = true;
      setShown(value);
      return;
    }
    target.current = value;
    let raf = 0;
    const start = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, Math.max(0, (t - start) / ms));
      setShown(Math.round(from + (value - from) * (k === 1 ? 1 : 1 - 2 ** (-10 * k))));
      if (k < 1) raf = requestAnimationFrame(step);
      else settled.current = true;
    };
    setShown(from);
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms, from]);
  return shown;
}
