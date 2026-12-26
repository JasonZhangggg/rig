// How a chart's line moves: it runs in from the right at the speed of time, instead of standing still and jumping once a
// reading. Nothing is made up for it. The line's points are the readings, and the newest one is drawn just outside the
// right edge and slides in over the second it takes the next to come. Only transforms move, so the page isn't drawn again.
import { useLayoutEffect, useRef, type RefObject } from "react";
import { reducedMotion } from "../../appearance";

/** Longer than this since the last reading (Rig's window was hidden), or this far behind, and the line stands where it is at once. */
const MOST_MS = 3000;

/**
 * Moves what's marked in `box`: `data-flow` with the line, `data-ride` up and down with the line at the right edge.
 * Returns how far, in ms, the newest reading still is from the right edge.
 */
export function useFlow(box: RefObject<HTMLElement | null>, span: number, line: readonly { t: number; /** From the top, as a share of the height. */ y: number }[]): () => number {
  const at = useRef({ end: 0, ahead: 0, since: 0 }), end = line[line.length - 1]?.t ?? 0;
  // The newest reading counts from the moment it's drawn, before the effect below has set it going.
  const ahead = () => {
    const was = at.current, came = was.end ? end - was.end : 0, left = Math.max(0, was.ahead - (performance.now() - was.since));
    return came < 0 || came > MOST_MS || left + came > MOST_MS || reducedMotion() ? 0 : left + came;
  };
  useLayoutEffect(() => {
    const go = ahead();
    at.current = { end, ahead: go, since: performance.now() };
    const root = box.current;
    if (!root || typeof root.animate !== "function") return;
    const move = (el: HTMLElement, frames: Keyframe[]) => { for (const a of el.getAnimations?.() ?? []) a.cancel(); if (go > 0) el.animate(frames, { duration: go, easing: "linear" }); };
    for (const el of root.querySelectorAll<HTMLElement>("[data-flow]")) move(el, [{ transform: `translateX(${((go / span) * 100).toFixed(3)}%)` }, { transform: "none" }]);
    const riding = [...root.querySelectorAll<HTMLElement>("[data-ride]")];
    if (!riding.length || !line.length) return;
    // Where the line is as each reading reaches the edge, from where it is at the edge now.
    const edge = end - go, height = riding[0].parentElement!.offsetHeight, last = line[line.length - 1].y, later = line.filter((p) => p.t > edge), before = line.filter((p) => p.t <= edge).at(-1) ?? later[0];
    const start = !later.length || later[0].t === before.t ? before.y : before.y + ((later[0].y - before.y) * (edge - before.t)) / (later[0].t - before.t);
    const stops = [{ y: start, offset: 0 }, ...later.map((p) => ({ y: p.y, offset: go ? Math.min(1, (p.t - edge) / go) : 1 }))];
    for (const el of riding) {
      if (go > 0 && getComputedStyle(el).position !== "absolute") { move(el, [{}, {}]); continue; }
      const rest = el.tagName === "P" ? "-50% + " : "";
      move(el, stops.map((s) => ({ transform: `translateY(calc(${rest}${((s.y - last) * height).toFixed(1)}px))`, offset: s.offset })));
    }
  });
  return ahead;
}
