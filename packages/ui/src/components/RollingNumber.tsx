// A result that counts up to its value as it comes in, so a figure Rig worked out reads as arrived, not just printed.
// For results only: a live reading settles its digits with N in Lede.tsx instead. A fresh number counts up from 0, a
// changed one from where it was. It starts once it's on screen (a closed Details waits until it opens), and with
// reduced motion it shows the value at once. Screen readers only ever get the final value.
import { useLayoutEffect, useRef, useState } from "react";
import { reducedMotion } from "../appearance";

const ROLL_MS = 700;
/** Close to --ease-out, cubic-bezier(0.22, 1, 0.36, 1): quick at first, settling gently on the value. */
const easeOut = (t: number) => 1 - (1 - t) ** 4;

type Value = number | readonly number[];

/**
 * `value` is one number, or a few that roll together in one sentence; `format` turns any in-between value into the
 * text it shows, the same way the final one is written, so units, signs and decimals hold all the way.
 */
export function RollingNumber<V extends Value>({ value, format, className }: { value: V; format: (v: V) => string; className?: string }) {
  const to = typeof value === "number" ? [value] : [...(value as readonly number[])];
  const write = (xs: number[]) => format((typeof value === "number" ? xs[0] : xs) as V);
  const writeRef = useRef(write);
  writeRef.current = write;
  const final = write(to);
  const box = useRef<HTMLSpanElement>(null);
  // Where the digits are now: nothing before the first roll, so that one starts from 0.
  const at = useRef<number[] | null>(null);
  const [shown, setShown] = useState<string | null>(() => (reducedMotion() ? null : write(to.map(() => 0))));
  const key = to.join(" ");

  useLayoutEffect(() => {
    const target = key.split(" ").map(Number);
    const from = at.current?.length === target.length ? at.current : target.map(() => 0);
    const fmt = (xs: number[]) => writeRef.current(xs);
    if (reducedMotion() || typeof requestAnimationFrame !== "function" || fmt(from) === fmt(target)) { at.current = target; setShown(null); return; }
    setShown(fmt(from));
    let raf = 0, start: number | undefined;
    const frame = (t: number) => {
      start ??= t;
      const p = Math.min(1, (t - start) / ROLL_MS), k = easeOut(p);
      at.current = target.map((v, i) => from[i] + (v - from[i]) * k);
      if (p >= 1) { at.current = target; setShown(null); return; }
      setShown(fmt(at.current));
      raf = requestAnimationFrame(frame);
    };
    const go = () => { raf = requestAnimationFrame(frame); };
    let io: IntersectionObserver | undefined;
    if (typeof IntersectionObserver === "function" && box.current) {
      io = new IntersectionObserver((seen) => { if (seen.some((s) => s.isIntersecting)) { io!.disconnect(); go(); } });
      io.observe(box.current);
    } else go();
    return () => { cancelAnimationFrame(raf); io?.disconnect(); };
  }, [key]);

  const cls = `num${className ? ` ${className}` : ""}`;
  if (shown == null || shown === final) return <span ref={box} className={cls}>{final}</span>;
  return (
    <span ref={box} className={cls}>
      <span aria-hidden="true">{shown}</span>
      <span className="sr-only">{final}</span>
    </span>
  );
}
