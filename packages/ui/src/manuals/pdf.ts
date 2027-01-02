// pdf.js, loaded only when a manual is read or opened, so the app's first
// screen doesn't carry it. Its worker comes from the package as a file Vite
// serves (both the website and the desktop app build with Vite).
// It's pdf.js's legacy build: the modern one calls newer built-ins (Uint8Array's
// toHex, Map's getOrInsertComputed, Promise.try) that Safari before 18.2, iOS 17
// and Chrome before 140 don't have, and pages never drew there. The legacy build
// carries its own fill-ins for them, in the worker too.

import { ringFor, type Ring } from "./onPage";
import { clampPages, joinTextItems, MANUAL_MAX_PAGES, type ManualPage } from "@rig/core";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist/legacy/build/pdf.mjs";

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");

let lib: Promise<PdfJs> | null = null;

/** pdf.js with its worker set up. Fails plainly where it can't run (as in tests), and tries again next time. */
export function loadPdfjs(): Promise<PdfJs> {
  lib ??= (async () => {
    const [pdfjs, worker] = await Promise.all([import("pdfjs-dist/legacy/build/pdf.mjs"), import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url")]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    return pdfjs;
  })();
  lib.catch(() => { lib = null; });
  return lib;
}

// pdf.js hands the data to its worker and empties it, so it always gets a copy.
const load = (pdfjs: PdfJs, bytes: ArrayBuffer): PDFDocumentLoadingTask => pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) });

// One open document per file, so turning pages doesn't parse the PDF again.
const docs = new WeakMap<ArrayBuffer, Promise<{ task: PDFDocumentLoadingTask; doc: PDFDocumentProxy }>>();

function open(bytes: ArrayBuffer): Promise<PDFDocumentProxy> {
  let entry = docs.get(bytes);
  if (!entry) {
    entry = loadPdfjs().then(async (pdfjs) => { const task = load(pdfjs, bytes); return { task, doc: await task.promise }; });
    entry.catch(() => docs.delete(bytes));
    docs.set(bytes, entry);
  }
  return entry.then((e) => e.doc);
}

/** Closes a file opened for drawing. */
export async function closePdf(bytes: ArrayBuffer) {
  const entry = docs.get(bytes);
  docs.delete(bytes);
  await entry?.then((e) => e.task.destroy()).catch(() => {});
}

/** Reads every page's text in reading order, within Rig's limits. Calls back after each page. */
export async function readPdf(bytes: ArrayBuffer, onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<{ pages: ManualPage[]; pageCount: number }> {
  const task = load(await loadPdfjs(), bytes);
  try {
    const doc = await task.promise;
    const total = doc.numPages;
    const last = Math.min(total, MANUAL_MAX_PAGES);
    const pages: ManualPage[] = [];
    for (let n = 1; n <= last; n++) {
      if (signal?.aborted) throw new DOMException("Stopped", "AbortError");
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const pieces = content.items.flatMap((it) => ("str" in it ? [{ str: it.str, x: it.transform[4], y: it.transform[5], height: it.height, hasEOL: it.hasEOL }] : []));
      pages.push({ n, text: joinTextItems(pieces) });
      page.cleanup();
      onProgress?.(n, total);
    }
    return { pages: clampPages(pages), pageCount: total };
  } finally {
    void task.destroy();
  }
}

const drawing = new WeakMap<HTMLCanvasElement, RenderTask>();

// Safari and iOS refuse canvases over 16,777,216 pixels and other browsers slow
// to a crawl near there, so a page at high zoom on a sharp screen is drawn a
// little softer rather than not at all.
export const MAX_CANVAS_PIXELS = 16_000_000;
const MAX_CANVAS_SIDE = 16_384;

/** Device pixels per CSS pixel for a canvas of this CSS size: the screen's (at most 3), lowered to keep it within the browser's limits. */
export function backingScale(cssWidth: number, cssHeight: number, dpr: number): number {
  let ratio = Math.min(dpr > 0 ? dpr : 1, 3);
  const area = cssWidth * cssHeight;
  if (area > 0 && area * ratio * ratio > MAX_CANVAS_PIXELS) ratio = Math.sqrt(MAX_CANVAS_PIXELS / area);
  const side = Math.max(cssWidth, cssHeight);
  if (side > 0 && side * ratio > MAX_CANVAS_SIDE) ratio = MAX_CANVAS_SIDE / side;
  return ratio;
}

const cancelled = () => Object.assign(new Error("Drawing stopped"), { name: "RenderingCancelledException" });

/**
 * Draws page n to fit `width` CSS pixels, sharp on high-density screens. Returns the page count.
 * The page is drawn off screen and copied over when done, so the one showing stays up until then.
 */
export async function renderPage(bytes: ArrayBuffer, n: number, canvas: HTMLCanvasElement, width: number, signal?: AbortSignal): Promise<{ pageCount: number; height: number }> {
  const doc = await open(bytes);
  const page = await doc.getPage(Math.min(Math.max(1, n), doc.numPages));
  if (signal?.aborted) throw cancelled();
  const base = page.getViewport({ scale: 1 });
  const scale = width / base.width;
  const ratio = backingScale(base.width * scale, base.height * scale, window.devicePixelRatio || 1);
  const view = page.getViewport({ scale: scale * ratio });
  drawing.get(canvas)?.cancel();
  const off = document.createElement("canvas");
  off.width = Math.floor(view.width);
  off.height = Math.floor(view.height);
  const task = page.render({ canvas: off, viewport: view });
  drawing.set(canvas, task);
  const stop = () => task.cancel();
  signal?.addEventListener("abort", stop);
  try {
    await task.promise;
    canvas.width = off.width;
    canvas.height = off.height;
    canvas.style.width = `${Math.floor(base.width * scale)}px`;
    canvas.style.height = `${Math.floor(base.height * scale)}px`;
    canvas.getContext("2d")?.drawImage(off, 0, 0);
  } finally {
    signal?.removeEventListener("abort", stop);
    if (drawing.get(canvas) === task) drawing.delete(canvas);
    // A full-size canvas holds tens of megabytes; giving it no size frees them now.
    off.width = off.height = 0;
    page.cleanup();
  }
  return { pageCount: doc.numPages, height: base.height * scale };
}

/** Page n's height for its width, and where a name is printed on it, as shares of the page. */
export async function lookAtPage(bytes: ArrayBuffer, n: number, find?: string): Promise<{ ratio: number; ring: Ring | null }> {
  const doc = await open(bytes);
  const page = await doc.getPage(Math.min(Math.max(1, n), doc.numPages));
  const view = page.getViewport({ scale: 1 });
  const items = find ? (await page.getTextContent()).items.flatMap((it) => ("str" in it ? [it] : [])) : [];
  return { ratio: view.height / view.width, ring: find ? ringFor(items, find, (x, y) => { const [px, py] = view.convertToViewportPoint(x, y); return [px / view.width, py / view.height]; }) : null };
}

/** True when an error is a drawing that was replaced by a newer one, not a real failure. */
export const isCancelled = (e: unknown) => e instanceof Error && e.name === "RenderingCancelledException";

/**
 * A page as a picture for the server's layout reader: drawn sharp, its white
 * margins cut off (they cost tokens and hold nothing), then scaled so the long
 * side is at most `maxSide` pixels.
 */
export async function renderForReading(bytes: ArrayBuffer, n: number, maxSide = 1568): Promise<{ image: string; mediaType: "image/png"; width: number; height: number }> {
  // Its own copy of the file, closed straight after: this runs once per board, in the background, and nothing else needs the document kept open.
  const task = load(await loadPdfjs(), bytes);
  try {
    return await drawForReading(await task.promise, n, maxSide);
  } finally {
    void task.destroy();
  }
}

async function drawForReading(doc: PDFDocumentProxy, n: number, maxSide: number) {
  const page = await doc.getPage(Math.min(Math.max(1, n), doc.numPages));
  const base = page.getViewport({ scale: 1 });
  const view = page.getViewport({ scale: (maxSide * 1.5) / Math.max(base.width, base.height) });
  const big = document.createElement("canvas");
  big.width = Math.floor(view.width);
  big.height = Math.floor(view.height);
  const ctx = big.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, big.width, big.height);
  await page.render({ canvas: big, viewport: view }).promise;
  page.cleanup();

  // The ink's bounding box, with a small margin.
  const { data, width, height } = ctx.getImageData(0, 0, big.width, big.height);
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const i = (y * width + x) * 4;
      if (data[i] < 235 || data[i + 1] < 235 || data[i + 2] < 235) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) { x0 = 0; y0 = 0; x1 = width - 1; y1 = height - 1; }
  const pad = 12;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(width - 1, x1 + pad); y1 = Math.min(height - 1, y1 + pad);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const s = Math.min(1, maxSide / Math.max(cw, ch));
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(cw * s));
  out.height = Math.max(1, Math.round(ch * s));
  const o = out.getContext("2d")!;
  o.imageSmoothingQuality = "high";
  o.drawImage(big, x0, y0, cw, ch, 0, 0, out.width, out.height);
  const url = out.toDataURL("image/png");
  const size = { width: out.width, height: out.height };
  // Both canvases are large; giving them no size frees their pixels now rather than whenever they're collected.
  big.width = big.height = out.width = out.height = 0;
  return { image: url.slice(url.indexOf(",") + 1), mediaType: "image/png" as const, ...size };
}
