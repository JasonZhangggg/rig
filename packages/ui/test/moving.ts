// A browser that moves things, for tests: what's turning now, and the ways to stop it (off screen, a hidden window,
// reduced motion). jsdom has no animations of its own.
import { act } from "@testing-library/react";
import { vi } from "vitest";

export function moving() {
  const on = new Map<Element, { rate: number; run: boolean }>(), watchers: { fn: (e: object[]) => void; on: Element }[] = [];
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private fn: (e: object[]) => void) {}
    observe(el: Element) { watchers.push({ fn: this.fn, on: el }); this.fn([{ target: el, isIntersecting: true, intersectionRatio: 1 }]); }
    unobserve() {} disconnect() {}
  });
  const own = Element.prototype.animate;
  Element.prototype.animate = function (this: Element, _frames: unknown, o: number | KeyframeAnimationOptions) {
    const loop = typeof o === "object" && o.iterations === Infinity, a = { rate: 1, run: true };
    if (loop) on.set(this, a);
    return { play: () => { a.run = true; }, pause: () => { a.run = false; }, cancel: () => on.delete(this), updatePlaybackRate: (r: number) => { a.rate = r; }, finished: Promise.resolve(), addEventListener() {}, removeEventListener() {} } as unknown as Animation;
  } as typeof own;
  const show = (state: string) => act(() => { Object.defineProperty(document, "visibilityState", { value: state, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
  return {
    /** The pace of everything moving now, against the one it was made with. */
    now: () => [...on.values()].filter((a) => a.run).map((a) => a.rate),
    /** Every loop the browser still holds, moving or not. */
    held: () => on.size,
    seen: (isIntersecting: boolean) => act(() => watchers.forEach((w) => w.fn([{ target: w.on, isIntersecting }]))),
    hide: () => show("hidden"), show: () => show("visible"),
    /** Rig's own switch in Settings. Windows' is tested with the clock itself (motion.test.ts). */
    reduce: (to: boolean) => act(async () => { document.documentElement.toggleAttribute("data-motion", to); if (to) document.documentElement.setAttribute("data-motion", "reduce"); }),
    done: () => { show("visible"); document.documentElement.removeAttribute("data-motion"); Element.prototype.animate = own; vi.unstubAllGlobals(); },
  };
}
