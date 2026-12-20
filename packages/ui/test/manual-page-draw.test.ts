// Drawing a manual page: the canvas stays within what browsers will draw at the
// highest zoom on a sharp screen, the page showing stays up until the next one is
// ready, and a page turned away from stops drawing. pdf.js is stood in for by a
// fake that resolves each drawing when the test says so.
import { afterEach, describe, expect, it, vi } from "vitest";

type Task = { promise: Promise<void>; cancel: () => void; finish: () => void; canvas: HTMLCanvasElement };
const fake = vi.hoisted(() => ({ tasks: [] as Task[], cleanups: 0 }));

vi.mock("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url", () => ({ default: "worker.js" }));
vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => {
  // US Letter, in points.
  const page = {
    getViewport: ({ scale }: { scale: number }) => ({ width: 612 * scale, height: 792 * scale, scale }),
    render: ({ canvas }: { canvas: HTMLCanvasElement }) => {
      let finish!: () => void, fail!: (e: Error) => void;
      const promise = new Promise<void>((res, rej) => { finish = res; fail = rej; });
      const task = { promise, canvas, finish, cancel: () => fail(Object.assign(new Error("cancelled"), { name: "RenderingCancelledException" })) };
      fake.tasks.push(task);
      return task;
    },
    cleanup: () => { fake.cleanups++; return true; },
  };
  const doc = { numPages: 12, getPage: async () => page };
  return { GlobalWorkerOptions: {}, getDocument: () => ({ promise: Promise.resolve(doc), destroy: async () => {} }) };
});

const { backingScale, isCancelled, MAX_CANVAS_PIXELS, renderPage } = await import("../src/manuals/pdf");

const started = async () => { await vi.waitFor(() => expect(fake.tasks.length).toBeGreaterThan(0)); return fake.tasks.at(-1)!; };

afterEach(() => { fake.tasks = []; fake.cleanups = 0; vi.unstubAllGlobals(); });

describe("Drawing a manual page", () => {
  it("keeps the canvas under the browser limit at the highest zoom on a 3x screen", () => {
    // A 1400 px wide reader at 300% on a 3x screen asks for a 4200 x 5435 CSS pixel page.
    const w = 4200, h = 4200 * 792 / 612;
    const r = backingScale(w, h, 3);
    expect(Math.floor(w * r) * Math.floor(h * r)).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
    expect(r).toBeLessThan(3);
    expect(r).toBeGreaterThan(0.8);
  });

  it("keeps a sharp screen's full sharpness when the page is small enough", () => {
    expect(backingScale(800, 1035, 2)).toBe(2);
    expect(backingScale(800, 1035, 5)).toBe(3);
    expect(backingScale(800, 1035, 0)).toBe(1);
  });

  it("draws at the capped size, at the asked CSS size, without blanking the page first", async () => {
    vi.stubGlobal("devicePixelRatio", 3);
    const bytes = new ArrayBuffer(8);
    const canvas = document.createElement("canvas");
    canvas.width = 900; canvas.height = 1165;

    const drawn = renderPage(bytes, 1, canvas, 4200);
    const task = await started();
    expect(task.canvas).not.toBe(canvas);
    expect(task.canvas.width * task.canvas.height).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
    // The page already showing is untouched while the next one draws.
    expect([canvas.width, canvas.height]).toEqual([900, 1165]);

    task.finish();
    const r = await drawn;
    expect(canvas.style.width).toBe("4200px");
    expect(canvas.width * canvas.height).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
    expect(canvas.width).toBeGreaterThan(4200 * 0.8);
    expect(r).toMatchObject({ pageCount: 12 });
    expect(fake.cleanups).toBe(1);
  });

  it("stops drawing when the page is turned away from", async () => {
    const stop = new AbortController();
    const canvas = document.createElement("canvas");
    const drawn = renderPage(new ArrayBuffer(8), 2, canvas, 800, stop.signal);
    await started();
    stop.abort();
    const e = await drawn.catch((err: unknown) => err);
    expect(isCancelled(e)).toBe(true);
    expect(fake.cleanups).toBe(1);
  });

  it("doesn't start drawing a page already turned away from", async () => {
    const stop = new AbortController();
    stop.abort();
    const e = await renderPage(new ArrayBuffer(8), 3, document.createElement("canvas"), 800, stop.signal).catch((err: unknown) => err);
    expect(isCancelled(e)).toBe(true);
    expect(fake.tasks).toHaveLength(0);
  });
});
