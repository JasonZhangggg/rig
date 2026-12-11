import { useEffect, useRef, type ReactNode } from "react";
import { reducedMotion } from "../../appearance";

/** How long a card takes to reach its new height, on the drawer curve in tokens.css. */
export const SETTLE_MS = 260;
const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

/**
 * A card that changes size, like a change card going from Review to Applied or opening its scripts, eases to its new
 * height instead of jumping, so what's under it moves with it. Nothing moves with motion turned off, or where the
 * browser can't measure or animate.
 */
export function Settle({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const outer = box.current;
    const inner = outer?.firstElementChild as HTMLElement | null | undefined;
    if (!outer || !inner || typeof ResizeObserver === "undefined" || typeof outer.animate !== "function") return;
    let last = inner.offsetHeight;
    let run: Animation | null = null;
    const done = () => { run = null; outer.classList.remove("is-settling"); };
    const watch = new ResizeObserver(() => {
      const next = inner.offsetHeight;
      if (Math.abs(next - last) < 2 || reducedMotion() || document.hidden) { last = next; return; }
      // Already on its way: carry on from where it is now.
      const from = run ? outer.getBoundingClientRect().height : last;
      run?.cancel();
      last = next;
      outer.classList.add("is-settling");
      const mine = outer.animate([{ height: `${from}px` }, { height: `${next}px` }], { duration: SETTLE_MS, easing: EASE });
      run = mine;
      mine.onfinish = () => { if (run === mine) done(); };
    });
    watch.observe(inner);
    return () => { watch.disconnect(); run?.cancel(); done(); };
  }, []);
  return <div ref={box} className="settle"><div>{children}</div></div>;
}
