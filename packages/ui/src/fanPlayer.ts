// Plays the start screen's fan (fanSpin.ts) frame by frame. The same player runs in a worker, drawing on an
// OffscreenCanvas so the fan keeps moving while the window is busy loading Rig, and on the page where a worker
// can't draw.

import { BOX, FINISH, fanOutline, stopAt, type Pt } from "./fanSpin";

/**
 * The most the fan's clock moves in one frame, in seconds. When frames stall, the fan picks up where it was rather
 * than jumping ahead, so the change into the R always plays through instead of being skipped.
 */
export const MAX_STEP = 1 / 20;

/** The few canvas calls the fan needs, which a page's canvas and a worker's OffscreenCanvas both have. */
export interface FanContext {
  fillStyle: unknown;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
  fill(): void;
}

/** Draws the mark's outline, in the R's units, filling a w by h canvas the way the still mark fills its box (80%). */
export function paint(ctx: FanContext, w: number, h: number, outline: Pt[], color: string) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (!outline.length) return;
  const s = (Math.min(w, h) * 0.8) / Math.max(BOX.w, BOX.h);
  ctx.setTransform(s, 0, 0, s, w / 2 - (BOX.x + BOX.w / 2) * s, h / 2 - (BOX.y + BOX.h / 2) * s);
  ctx.fillStyle = color;
  ctx.beginPath();
  outline.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
}

/** The fan's own clock: it starts `delay` ms after it's made, and moves at most MAX_STEP a frame. */
export class FanRun {
  /** Seconds of animation played so far. */
  t = 0;
  /** When the fan eases out of its spin, in its own seconds; Infinity while Rig loads. */
  stop = Infinity;
  private last: number | null = null;
  private wantStop = false;
  private readonly startAt: number;

  constructor(now: number, delay: number) {
    this.startAt = now + delay;
  }

  /** Rig has loaded: the fan finishes into the R from its next turn. */
  loaded() {
    this.wantStop = true;
  }

  /** The outline to draw at `now` (performance.now() ms), and whether the R is finished. */
  frame(now: number): { outline: Pt[]; done: boolean } {
    if (now < this.startAt) return { outline: [], done: this.wantStop };
    if (this.last != null) this.t += Math.min(MAX_STEP, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (this.wantStop && this.stop === Infinity) {
      // Loaded before the fan had drawn anything: there's nothing to finish.
      if (this.t === 0) return { outline: [], done: true };
      this.stop = stopAt(this.t);
    }
    if (this.t >= this.stop + FINISH) return { outline: fanOutline(this.stop + FINISH, this.stop), done: true };
    return { outline: fanOutline(this.t, this.stop), done: false };
  }
}
