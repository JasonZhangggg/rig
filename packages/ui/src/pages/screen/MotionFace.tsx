// The same arrow at the same speed, drawn at each rate the screen has. More pictures a second is smaller jumps. The jumps
// are the animation's own steps, so the browser's compositor does the moving.
import { useEffect, useRef, useState } from "react";
import { reducedMotion } from "../../appearance";
import { useLoops } from "../../motion";
import { useWidth } from "../drives/useWidth";

const SPEED = 720, LONG = 205;
const RATES = [30, 48, 60, 72, 75, 90, 100, 120, 144, 160, 165, 175, 180, 200, 240, 280, 360, 480];

/** How often this window itself is drawn, from the middle of 40 of its frames. Undefined until then, or while it's hidden. */
function useOwnRate(): number | undefined {
  const [hz, setHz] = useState<number>();
  useEffect(() => {
    if (reducedMotion() || typeof requestAnimationFrame === "undefined") return;
    const gaps: number[] = [];
    let last = 0, raf = requestAnimationFrame(function step(t) {
      if (last) gaps.push(t - last);
      last = t;
      if (gaps.length < 40) { raf = requestAnimationFrame(step); return; }
      const at = 1000 / gaps.sort((a, b) => a - b)[20];
      setHz(RATES.reduce((a, b) => (Math.abs(b - at) < Math.abs(a - at) ? b : a)));
    });
    return () => cancelAnimationFrame(raf);
  }, []);
  return hz;
}

export function MotionFace({ rates, now }: { /** The rates to set side by side, the one that matters first. */ rates: readonly number[]; now: number }) {
  const { ref, px } = useWidth<HTMLDivElement>(), loops = useLoops(ref), rows = useRef<(HTMLElement | null)[]>([]), drawn = useOwnRate();
  const [paused, setPaused] = useState(false), still = reducedMotion(), made = useRef<{ pace: (n: number) => void }[]>([]);
  useEffect(() => {
    if (!px || still) return;
    const far = px + LONG + 25, ms = (far / SPEED) * 1000;
    const all = made.current = rates.map((r, i) => loops.add(rows.current[i]!, [{ transform: `translateX(${-LONG}px)` }, { transform: `translateX(${far - LONG}px)` }], ms, { easing: `steps(${Math.round((ms / 1000) * r)}, end)` }));
    return () => { all.forEach((l) => l.stop()); made.current = []; };
  }, [px, rates, loops, still]);
  useEffect(() => { made.current.forEach((l) => l.pace(paused ? 0 : 1)); }, [paused, px, rates, still]);
  return (
    <div ref={ref} className="face-motion">
      {rates.map((r, i) => (
        <div key={r} className={i === 0 ? "is-first" : undefined}>
          <i ref={(e) => { rows.current[i] = e; }} style={{ transform: `translateX(${Math.round(px * 0.36)}px)` }}>
            <svg viewBox="0 0 132 44" aria-hidden="true"><path d="M6 6h3v32H6zM14 6h3v32h-3zM22 6h3v32h-3zM30 6h3v32h-3zM44 8h50l22 14-22 14H44zM122 6h3v32h-3z" fill="currentColor" /></svg>
          </i>
          <p><b>{r} Hz</b> {r === now ? "now" : i === 0 && r > now ? "it can do this" : ""}<span>{Math.round(SPEED / r)} px a step{drawn && r > drawn * 1.03 ? `, shown at ${drawn} here` : ""}</span></p>
        </div>
      ))}
      {!still && <button type="button" className="face-btn" onClick={() => setPaused(!paused)}>{paused ? "Play" : "Pause"}</button>}
    </div>
  );
}
