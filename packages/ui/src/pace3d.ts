// The time a 3D view's own movement runs on: how long each frame covers, when it may move by itself, and the slow sway.
import { reducedMotion } from "./appearance";

/** The longest one frame may move things on, in seconds: after a hitch the view carries on from where it was, it doesn't jump. */
const MAX_STEP = 0.05;

/** Times the frames by the screen's own clock (the time requestAnimationFrame gives), which is even even when the page isn't. */
export class FrameClock {
  private last = 0;
  /** How long it has really been since the frame before, in ms; 0 after a pause. */
  gap = 0;
  /** What a frame usually takes here, in seconds: 1/60 until it's known. */
  usual = 1 / 60;
  /** Seconds since the frame before, or a usual frame's after a pause. */
  step(now: number) {
    const gap = this.last ? (now - this.last) / 1000 : 0;
    this.last = now; this.gap = gap * 1000;
    if (gap <= 0) return this.usual;
    if (gap < 0.1) this.usual += (gap - this.usual) * 0.1;
    return Math.min(gap, MAX_STEP);
  }
  /** Nothing is being drawn: the next frame starts afresh. */
  pause() { this.last = 0; }
}

/** From 0 to 1 and back, starting and ending gently, and turning round halfway without a jump in speed. */
export class Ramp {
  private u = 0;
  constructor(private readonly seconds: number) {}
  step(on: boolean, dt: number, seconds = this.seconds) { this.u = Math.min(1, Math.max(0, this.u + (on ? dt : -dt) / seconds)); }
  get v() { return this.u * this.u * (3 - 2 * this.u); }
  reset() { this.u = 0; }
}

/** How fast the sway goes through its turn, in radians a second: there and back in 28 seconds, slow enough to look at rather than watch. */
const RATE = 0.225;
/** The slow turn from side to side about where it started. */
export class Sway {
  private phase = 0;
  private off = 0;
  private range = NaN;
  /** How much further to turn for a step of dt seconds at `pace` of its full speed, out to `range` radians each side. */
  step(dt: number, range: number, pace: number) {
    this.range = Number.isNaN(this.range) ? range : this.range + (range - this.range) * (1 - Math.exp(-dt / 0.5));
    this.phase += dt * RATE * pace;
    const off = Math.sin(this.phase) * this.range, by = off - this.off;
    this.off = off;
    return by;
  }
  /** Where the view is now is the middle. */
  restart() { this.phase = 0; this.off = 0; this.range = NaN; }
}

/** How long a view goes on moving by itself once nobody has touched the window: long enough to look at it, short enough for a window left open over lunch. */
export const IDLE_MS = 120_000;

/**
 * Whether anyone is there to see a view move by itself: the window is in front and someone has moved the pointer or typed
 * in the last two minutes. A window behind a game or left open costs nothing. onWake is called when they come back.
 */
export function watchUse(onWake: () => void) {
  let focused = typeof document.hasFocus === "function" ? document.hasFocus() : true, last = performance.now();
  const awake = () => focused && performance.now() - last < IDLE_MS && !reducedMotion();
  const stir = () => { const was = awake(); last = performance.now(); if (!was && focused) onWake(); };
  const front = () => { const was = awake(); focused = true; last = performance.now(); if (!was) onWake(); };
  const back = () => { focused = false; };
  const inputs = ["pointermove", "pointerdown", "keydown", "wheel"] as const;
  for (const k of inputs) window.addEventListener(k, stir, { passive: true });
  window.addEventListener("focus", front);
  window.addEventListener("blur", back);
  return {
    awake,
    dispose() {
      for (const k of inputs) window.removeEventListener(k, stir);
      window.removeEventListener("focus", front);
      window.removeEventListener("blur", back);
    },
  };
}
