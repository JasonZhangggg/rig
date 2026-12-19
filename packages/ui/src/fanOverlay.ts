// The start screen's fan lives on one canvas laid over the window, not inside any one screen, so it keeps turning as
// "Starting Rig…" gives way to "Reading your PC…", and once Rig has loaded it finishes into the R over the app.
//
// It's drawn by a worker on an OffscreenCanvas where the window allows (fanWorker.ts). While Rig loads, the page's own
// thread is busy, above all building the 3D view, and a fan drawn there freezes; the worker's frames keep coming. Where
// there's no worker or OffscreenCanvas, the page draws it, and its clock never jumps ahead (fanPlayer.ts), so after a
// stall the change into the R still plays from where it was.

import { FanRun, paint, type FanContext } from "./fanPlayer";

/** How long the finished R stays over the app as it fades, in ms. Matches .fan-overlay.fan-out in shell.css. */
export const FAN_FADE_MS = 240;
/** If the R never reports finished (a worker that died), the overlay goes after this long anyway. */
const GIVE_UP_MS = 10000;

interface Fan {
  el: HTMLDivElement;
  canvas: HTMLCanvasElement;
  /** The worker drawing it, or null when the page draws it (run). */
  worker: Worker | null;
  run: FanRun | null;
  frame: number;
  /** When it first shows anything, in performance.now() ms. Rig loaded before then never shows the fan. */
  startAt: number;
  finishing: boolean;
  slots: Set<HTMLElement>;
  slot: HTMLElement | null;
  watch: ResizeObserver | null;
  giveUp: number;
}

let fan: Fan | null = null;

const colorOf = (el: Element) => getComputedStyle(el).color || "#0071E3";

/** Moves the canvas over the screen's logo spot, so it sits exactly where the still mark would. */
function place(f: Fan) {
  const r = f.slot?.getBoundingClientRect();
  if (!r || !r.width) return;
  f.canvas.style.width = `${r.width}px`;
  f.canvas.style.height = `${r.height}px`;
  f.canvas.style.transform = `translate(${r.left}px, ${r.top}px)`;
}

function startWorker(f: Fan, delay: number): boolean {
  if (typeof Worker === "undefined" || typeof f.canvas.transferControlToOffscreen !== "function") return false;
  try {
    const worker = new Worker(new URL("./fanWorker.ts", import.meta.url), { type: "module" });
    const offscreen = f.canvas.transferControlToOffscreen();
    worker.postMessage({ type: "start", canvas: offscreen, color: colorOf(f.canvas), delay }, [offscreen]);
    worker.onmessage = (e: MessageEvent<{ type: string }>) => { if (e.data?.type === "done") done(); };
    // A worker that fails can't hand the canvas back, so the overlay goes rather than hide the window.
    worker.onerror = () => remove();
    f.worker = worker;
    return true;
  } catch {
    return false;
  }
}

function startOnPage(f: Fan, delay: number) {
  const ctx = f.canvas.getContext("2d") as unknown as FanContext | null;
  if (!ctx) { remove(); return; }
  f.run = new FanRun(performance.now(), delay);
  // Timed by performance.now(), the clock FanRun started on: not every window's frame time counts from the same start.
  const tick = () => {
    if (!fan || !f.run) return;
    const { outline, done: finished } = f.run.frame(performance.now());
    paint(ctx, f.canvas.width, f.canvas.height, outline, colorOf(f.canvas));
    if (finished) { done(); return; }
    f.frame = requestAnimationFrame(tick);
  };
  f.frame = requestAnimationFrame(tick);
}

/**
 * A screen's logo spot that shows the turning fan. The first one starts the fan, `delay` ms from now (the start
 * screen's own wait before it shows); later ones move it to their spot and it carries on turning.
 */
export function fanSlotMounted(slot: HTMLElement, delay: number) {
  if (fan?.finishing) return;
  if (!fan) {
    const el = document.createElement("div");
    el.className = "fan-overlay";
    el.setAttribute("aria-hidden", "true");
    const canvas = document.createElement("canvas");
    canvas.className = "fan-canvas";
    el.appendChild(canvas);
    document.body.appendChild(el);
    const r = slot.getBoundingClientRect();
    const d = Math.min(3, window.devicePixelRatio || 1), size = Math.round((r.width || 40) * d);
    canvas.width = size;
    canvas.height = size;
    fan = { el, canvas, worker: null, run: null, frame: 0, startAt: performance.now() + delay, finishing: false, slots: new Set(), slot: null, watch: null, giveUp: 0 };
    const f = fan;
    f.slot = slot;
    place(f);
    if (!startWorker(f, delay)) startOnPage(f, delay);
    if (typeof ResizeObserver !== "undefined") f.watch = new ResizeObserver(() => fan && place(fan));
    window.addEventListener("resize", onResize);
  }
  const f = fan;
  if (!f) return;
  f.slots.add(slot);
  f.slot = slot;
  f.watch?.disconnect();
  f.watch?.observe(slot);
  place(f);
}

const onResize = () => { if (fan) place(fan); };

/**
 * A screen with the fan has gone. When no other screen with the fan takes its place in the same change, Rig has moved
 * on, so the fan finishes into the R over whatever shows next. A problem screen stops it first (stopFan).
 */
export function fanSlotUnmounted(slot: HTMLElement) {
  if (!fan) return;
  fan.slots.delete(slot);
  if (fan.slots.size) { fan.slot = [...fan.slots].pop() ?? null; if (fan.slot) place(fan); return; }
  // The screen that follows mounts in the same commit, after this, so look once React has finished it.
  queueMicrotask(() => { if (fan && !fan.slots.size && !fan.finishing) finish(); });
}

/**
 * Rig has loaded: the ground covers the app while it builds its first screen and 3D view, which keeps the window busy
 * for a moment, and the fan keeps turning over it. Once the window is free again, the fan finishes into the R in place
 * and fades, so the R plays without a stall and the app is ready to use as it appears. A start too quick to show the
 * fan goes straight in.
 */
function finish() {
  const f = fan;
  if (!f) return;
  if (performance.now() < f.startAt) { remove(); return; }
  f.finishing = true;
  f.watch?.disconnect();
  f.el.classList.add("fan-finishing");
  f.giveUp = window.setTimeout(remove, GIVE_UP_MS);
  whenFree(() => {
    if (fan !== f) return;
    if (f.worker) {
      f.worker.postMessage({ type: "color", color: colorOf(f.canvas) });
      f.worker.postMessage({ type: "loaded" });
    } else f.run?.loaded();
  });
}

/** How long the window must draw frames on time before it counts as free, and the longest the fan waits for that. */
const FREE_FRAMES = 3, FREE_GAP_MS = 50, FREE_WAIT_MS = 4000;

/** Runs `go` once the window has drawn a few frames on time in a row, or after FREE_WAIT_MS whatever happens. */
function whenFree(go: () => void) {
  let gone = false;
  const once = () => { if (!gone) { gone = true; go(); } };
  const start = performance.now();
  let last = start, calm = 0;
  const step = () => {
    if (gone) return;
    const now = performance.now();
    calm = now - last < FREE_GAP_MS ? calm + 1 : 0;
    last = now;
    if (calm >= FREE_FRAMES || now - start > FREE_WAIT_MS) once();
    else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  // A window that draws no frames at all (hidden, say) still finishes.
  window.setTimeout(once, FREE_WAIT_MS);
}

/** The R is finished: it fades away, leaving the app. */
function done() {
  const f = fan;
  if (!f) return;
  clearTimeout(f.giveUp);
  if (!f.finishing) { remove(); return; }
  f.el.classList.add("fan-out");
  window.setTimeout(() => { if (fan === f) remove(); }, FAN_FADE_MS + 20);
}

function remove() {
  const f = fan;
  if (!f) return;
  fan = null;
  cancelAnimationFrame(f.frame);
  clearTimeout(f.giveUp);
  f.watch?.disconnect();
  window.removeEventListener("resize", onResize);
  f.worker?.terminate();
  f.el.remove();
}

/** Stops the fan at once: a problem screen shows the still mark instead. */
export function stopFan() {
  remove();
}

/** Whether the fan is on screen now, finishing included. For tests. */
export const fanShowing = () => !!fan;
