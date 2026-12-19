// Draws the start screen's fan on an OffscreenCanvas, away from the page's own thread. While Rig loads, that thread is
// busy building its screens and the 3D view, and anything it drew would stall; frames drawn here still reach the screen.
// Messages (fanOverlay.ts): start, with the canvas, colour and delay; loaded; color. It answers done once the R is finished.

import { FanRun, paint, type FanContext } from "./fanPlayer";

type Message =
  | { type: "start"; canvas: OffscreenCanvas; color: string; delay: number }
  | { type: "loaded" }
  | { type: "color"; color: string };

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<Message>) => void) | null;
  postMessage(m: { type: "done" }): void;
  requestAnimationFrame?: (cb: () => void) => number;
};
const nextFrame = (cb: () => void) => (scope.requestAnimationFrame ? scope.requestAnimationFrame(cb) : setTimeout(cb, 16));

let canvas: OffscreenCanvas | null = null;
let ctx: FanContext | null = null;
let run: FanRun | null = null;
let color = "#0071E3";

// Timed by performance.now(), the clock FanRun started on, rather than the frame's own time.
function tick() {
  if (!canvas || !ctx || !run) return;
  const { outline, done } = run.frame(performance.now());
  paint(ctx, canvas.width, canvas.height, outline, color);
  if (done) { scope.postMessage({ type: "done" }); return; }
  nextFrame(tick);
}

scope.onmessage = (e) => {
  const m = e.data;
  if (m.type === "start") {
    canvas = m.canvas;
    ctx = canvas.getContext("2d") as unknown as FanContext | null;
    color = m.color;
    run = new FanRun(performance.now(), m.delay);
    nextFrame(tick);
  } else if (m.type === "loaded") run?.loaded();
  else if (m.type === "color") color = m.color;
};
