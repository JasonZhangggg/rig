// A frame rate on a screen that always draws at one rate, beside one that follows it. The tear is a drawing of what
// happens, not a measurement.
import { useEffect, useRef, useState } from "react";
import type { RateBand as Band } from "@rig/core";
import { reducedMotion } from "../../appearance";
import { useLoops, whileSeen } from "../../motion";
import { useAppSelector } from "../../state";
import { useWidth } from "../drives/useWidth";
import { RateBand, bandWords } from "./RateBand";

const SPEED = 420;
/** A running game's own rate, where the card's driver counts it. */
const useGameRate = () => useAppSelector((c) => { const r = c.pc.readings?.find((x) => x.name === "Fullscreen FPS")?.value; return r && r > 5 ? r : null; }, Object.is);

export function RateFace({ band, hz }: { band: Band | undefined; hz: number }) {
  if (!band) return <div className="face-none"><b>No variable refresh</b><span>Always {hz} Hz. Cap games at {hz} to stop tearing.</span></div>;
  return <Follows band={band} />;
}

function Follows({ band }: { band: Band }) {
  const game = useGameRate(), [tried, setTried] = useState<number | null>(null), fps = tried ?? game ?? band.high;
  const { ref, px } = useWidth<HTMLDivElement>(), loops = useLoops(ref), bars = useRef<(HTMLElement | null)[]>([]), tear = useRef<[HTMLElement | null, HTMLElement | null]>([null, null]);
  const half = px / 2, far = half + 60, ms = (far / SPEED) * 1000, still = reducedMotion(), steps = Math.max(2, Math.round((ms / 1000) * Math.min(band.high, fps)));
  useEffect(() => {
    if (!half || still) return;
    const all = bars.current.map((b) => loops.add(b!, [{ transform: "translateX(-30px)" }, { transform: `translateX(${far - 30}px)` }], ms));
    all.forEach((l) => l.pace(1));
    return () => all.forEach((l) => l.stop());
  }, [half, far, ms, loops, still]);
  // As many steps a second as the game draws. Told to the running loop, so a drag doesn't send the bar back.
  useEffect(() => { for (const b of bars.current) b?.getAnimations?.().forEach((a) => a.effect?.updateTiming({ easing: `steps(${steps}, end)` })); }, [steps, half, still]);
  // The fixed side swaps pictures partway down the screen, so the bar breaks, at another height a few times a second.
  const whole = Math.abs(fps - band.high) < 1;
  useEffect(() => {
    const [a, b] = tear.current;
    let k = 0, timer = 0;
    const cut = () => {
      k = (k + 0.37) % 1;
      const at = whole ? 0 : still ? 0.45 : k;
      if (a) a.style.clipPath = `inset(0 0 ${((1 - at) * 100).toFixed(1)}% 0)`;
      if (b) { b.style.clipPath = `inset(${(at * 100).toFixed(1)}% 0 0 0)`; b.style.transform = `translateX(${whole ? 0 : -Math.min(26, 1260 / fps).toFixed(1)}px)`; }
    };
    cut();
    if (whole || !ref.current) return;
    const stop = whileSeen(ref.current, (on) => { clearInterval(timer); if (on) timer = window.setInterval(cut, 250); });
    return () => { stop(); clearInterval(timer); };
  }, [whole, fps, still, ref]);
  const [title, says] = bandWords(band, tried === null && game === null ? null : fps), at = `translateX(${Math.round(half * 0.45)}px)`;
  return (
    <div className="face-rate">
      <div ref={ref} className="face-halves" aria-hidden="true">
        <div><i ref={(e) => { bars.current[0] = e; }} style={{ transform: at }}><u ref={(e) => { tear.current[0] = e; }} /><u ref={(e) => { tear.current[1] = e; }} /></i><span>Always {band.high} Hz</span></div>
        <div><i ref={(e) => { bars.current[1] = e; }} style={{ transform: at }}><u /></i><span>Variable, as yours</span></div>
      </div>
      <div className="face-band"><p><b>{title}.</b> {says}</p><RateBand band={band} fps={fps} live={tried === null} onTry={setTried} /></div>
    </div>
  );
}
