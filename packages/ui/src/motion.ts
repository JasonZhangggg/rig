// The one clock for things that move by themselves: a fan, traffic on a link, a test pattern. A piece moves only while it's
// on screen, in a window that shows, with motion on. Loops are the browser's own animations on transform and opacity, so
// they cost the page's thread nothing between changes, and each is cancelled when its piece leaves the page: one left on
// a removed element keeps the thread busy.
import { useEffect, useState, type RefObject } from "react";
import { reducedMotion } from "./appearance";

interface Piece { el: Element; seen: boolean; on: boolean; run: (on: boolean) => void }
const pieces = new Set<Piece>();

const wake = () => {
  const may = document.visibilityState !== "hidden" && !reducedMotion();
  for (const p of pieces) { const on = p.seen && may; if (on !== p.on) { p.on = on; p.run(on); } }
};

let watching: { stop: () => void; io: IntersectionObserver | null } | null = null;
function watch() {
  const io = typeof IntersectionObserver === "undefined" ? null
    : new IntersectionObserver((seen) => { for (const e of seen) for (const p of pieces) if (p.el === e.target) p.seen = e.isIntersecting; wake(); });
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  // Settings' own switch is an attribute on the page (appearance.ts).
  const own = new MutationObserver(wake);
  own.observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
  document.addEventListener("visibilitychange", wake);
  still?.addEventListener?.("change", wake);
  return { io, stop: () => { io?.disconnect(); own.disconnect(); document.removeEventListener("visibilitychange", wake); still?.removeEventListener?.("change", wake); } };
}

/** Calls run(true) when `el` may move and run(false) when it must stand still. Returns the stop, which also calls run(false). */
export function whileSeen(el: Element, run: (on: boolean) => void): () => void {
  watching ??= watch();
  const piece: Piece = { el, run, on: false, seen: !watching.io };
  pieces.add(piece);
  watching.io?.observe(el);
  wake();
  return () => {
    if (!pieces.delete(piece)) return;
    if (piece.on) run(false);
    if (![...pieces].some((p) => p.el === el)) watching?.io?.unobserve(el);
    if (!pieces.size) { watching?.stop(); watching = null; }
  };
}

export interface Loop {
  /** Its pace against the one it was made with: 2 is twice as fast, 0 stands still. Told again only once it's 4% off, so a reading that flickers costs nothing. */
  pace: (rate: number) => void;
  stop: () => void;
}

/** The loops of one drawing. They all run, or all stand still, with the drawing. */
export class Loops {
  private readonly all = new Set<{ a: Animation; rate: number }>();
  private on = false;

  private play(l: { a: Animation; rate: number }) { if (this.on && l.rate > 0) l.a.play(); else l.a.pause(); }

  /** Moves `el` round and round. `ms` is once round at pace 1. Only transform and opacity: anything else is drawn on the page's thread. */
  add(el: Element, frames: Keyframe[], ms: number, options: Omit<KeyframeAnimationOptions, "duration" | "iterations"> = {}): Loop {
    if (typeof el.animate !== "function") return { pace: () => {}, stop: () => {} };
    const a = el.animate(frames, { duration: ms, iterations: Infinity, easing: "linear", ...options });
    const l = { a, rate: 0 };
    this.all.add(l);
    this.play(l);
    return {
      pace: (rate) => {
        const was = l.rate, to = Number.isFinite(rate) && rate > 0 ? rate : 0;
        if (to === was || (to && was && Math.abs(to / was - 1) < 0.04)) return;
        l.rate = to;
        if (to) a.updatePlaybackRate(to);
        this.play(l);
      },
      stop: () => { a.cancel(); this.all.delete(l); },
    };
  }

  watch(el: Element): () => void {
    const stop = whileSeen(el, (on) => { this.on = on; this.all.forEach((l) => this.play(l)); });
    return () => { stop(); this.all.forEach((l) => l.a.cancel()); this.all.clear(); };
  }
}

/** The loops of the drawing in `host`. They stop when it's off screen, hidden or gone, and with reduced motion. */
export function useLoops(host: RefObject<Element>): Loops {
  const [loops] = useState(() => new Loops());
  useEffect(() => (host.current ? loops.watch(host.current) : undefined), [loops, host]);
  return loops;
}
