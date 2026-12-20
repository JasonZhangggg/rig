// A browser that animates a toast out, as the stylesheet does, for tests of a toast that goes.
import { act } from "@testing-library/react";

/**
 * A toast that goes fades out until the test lets the fade end, and the countdown line under it runs, paused while the
 * toast is held (the pointer over it, or focus on Undo). jsdom runs no animations, and with none a toast goes at once.
 * Call `stop` after the test.
 */
export function animating() {
  const ends: (() => void)[] = [];
  Object.defineProperty(Element.prototype, "getAnimations", {
    configurable: true,
    value(this: Element) {
      if (!this.hasAttribute("data-closing")) return [];
      let end!: () => void;
      const fade = { playState: "running", effect: { getComputedTiming: () => ({ endTime: 150 }) }, finished: new Promise<void>((r) => { end = r; }) };
      ends.push(end);
      if (!this.querySelector(".toast-time")) return [fade];
      // `.toast[data-held] .toast-time::after { animation-play-state: paused }`: a held line never ends.
      const line = { playState: this.hasAttribute("data-held") ? "paused" : "running", effect: { getComputedTiming: () => ({ endTime: 6000 }) }, finished: new Promise<void>(() => {}) };
      return [fade, line];
    },
  });
  return {
    end: () => act(async () => { ends.splice(0).forEach((e) => e()); await Promise.resolve(); }),
    stop: () => { delete (Element.prototype as { getAnimations?: unknown }).getAnimations; },
  };
}
