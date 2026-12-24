// A link drawn as the lanes it has: x4 is four lines. Marks run along them at the pace of its traffic now.
import { useEffect, useRef } from "react";
import { useLoops, type Loop } from "../motion";

/** The marks' own spacing, so a loop has no seam. */
const STEP = 26;
/** Pixels a second: 10 for a trickle to 170 when it's full, by the square root, so a little traffic can be seen at all. */
export const markPace = (share: number) => (share > 0 ? 10 + 160 * Math.sqrt(Math.min(1, share)) : 0);

export function LanePipe({ lanes, share = 0, up = false }: { lanes: number; /** How full it is now, 0 to 1. */ share?: number; /** Marks run up. */ up?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null), loops = useLoops(ref), run = useRef<Loop | null>(null), pace = markPace(share);
  useEffect(() => {
    const loop = run.current = loops.add(ref.current!.firstElementChild!, [{ transform: "translateY(0)" }, { transform: `translateY(${STEP}px)` }], 1000, { direction: up ? "reverse" : "normal" });
    return () => { loop.stop(); run.current = null; };
  }, [loops, up]);
  // The pace changes without the marks jumping.
  useEffect(() => run.current?.pace(pace / STEP), [pace, up]);
  return <span ref={ref} className="lpipe" style={{ width: lanes * 3 - 1 }} aria-hidden="true"><i style={{ opacity: pace ? (0.35 + 0.65 * Math.sqrt(Math.min(1, share))).toFixed(2) : 0 }} /></span>;
}
