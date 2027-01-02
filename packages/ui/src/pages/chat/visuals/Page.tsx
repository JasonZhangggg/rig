// One page of a manual, drawn from the PDF on this device: close up around the name asked about, else the whole page.
// Nothing is downloaded to draw it. Pressing it opens the manual there.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PageVisual } from "@rig/core";
import { getCopy } from "../../../manuals/cache";
import type { Ring } from "../../../manuals/onPage";
import { closePdf, isCancelled, lookAtPage, renderPage } from "../../../manuals/pdf";
import { openManual } from "../../../manuals/viewerState";
import { useActions, useStillPC } from "../../../state";

/** How tall a whole page and a close-up may be. */
const WHOLE = 460, CLOSE = 360;
/** A page narrower than this has words too small to read, so a close-up in a narrow chat shows part of its width instead. */
const READABLE = 640;
/** An A4 page's height for its width. Room is kept for one before the page is read, and a shorter page stands in it. */
const A4 = 1.414;

interface Sheet { w: number; h: number; x: number; y: number; ring: Ring | null }
const within = (v: number, most: number) => (most < 0 ? most / 2 : Math.min(most, Math.max(0, v)));

/** The page's size and how far it's moved in its frame, so the ring stands in the middle. */
export function sheetFor(width: number, height: number, ratio: number, ring: Ring | null): Sheet {
  const w = ring ? Math.max(width, READABLE) : Math.min(width, height / ratio), h = w * ratio;
  return { w, h, ring, x: within(ring ? (ring.x + ring.w / 2) * w - width / 2 : 0, w - width), y: within(ring ? (ring.y + ring.h / 2) * h - height / 2 : 0, h - height) };
}

export function Page({ v }: { v: PageVisual }) {
  const { client } = useActions(), pc = useStillPC();
  const frame = useRef<HTMLButtonElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0), [sheet, setSheet] = useState<Sheet | null>(null), [state, setState] = useState<"opening" | "drawn" | "away" | "failed">("opening");
  const height = v.find ? CLOSE : Math.round(Math.min(WHOLE, width * A4)) || WHOLE;

  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(200, el.clientWidth));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    // A window being dragged reports a size every frame, and each would draw the page again.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(measure, 100); });
    ro.observe(el);
    return () => { clearTimeout(timer); ro.disconnect(); };
  }, []);

  useEffect(() => {
    if (!width) return;
    const stop = new AbortController();
    (async () => {
      const kept = (await getCopy(v.manualId)) ?? (await client.manualAtHand?.(pc.id, v.manualId)) ?? null;
      if (stop.signal.aborted) return;
      if (!kept) return setState("away");
      // Its own copy, closed once drawn: a long chat doesn't hold every manual open, and the viewer's stays its own.
      const bytes = kept.slice(0);
      try {
        const { ratio, ring } = await lookAtPage(bytes, v.page, v.find);
        if (stop.signal.aborted || !canvas.current) return;
        const next = sheetFor(width, height, ratio, ring);
        await renderPage(bytes, v.page, canvas.current, next.w, stop.signal);
        if (!stop.signal.aborted) { setSheet(next); setState("drawn"); }
      } finally {
        void closePdf(bytes);
      }
    })().catch((e: unknown) => { if (!stop.signal.aborted && !isCancelled(e)) setState("failed"); });
    return () => stop.abort();
  }, [client, pc.id, v.manualId, v.page, v.find, width, height]);

  if (state === "away") return <p className="viz-page-none">This manual's PDF isn't on this device yet, so Rig can't draw the page here. Open the manual to see it.</p>;
  if (state === "failed") return <p className="viz-page-none">Rig couldn't draw page {v.page} here. Open the manual to see it.</p>;
  const pct = (n: number) => `${(n * 100).toFixed(2)}%`;
  return (
    <button ref={frame} type="button" className="viz-page" data-state={state} style={{ height }} onClick={() => openManual(v.manualId, v.page)} aria-label={`Open the manual at page ${v.page}`}>
      <span className="viz-page-sheet" style={sheet ? { width: sheet.w, height: sheet.h, left: -sheet.x, top: -sheet.y } : undefined}>
        <canvas ref={canvas} />
        {sheet?.ring && <i className="viz-page-ring" style={{ left: pct(sheet.ring.x), top: pct(sheet.ring.y), width: pct(sheet.ring.w), height: pct(sheet.ring.h) }} />}
      </span>
      {state === "opening" && <span className="viz-page-wait" role="status">Opening page {v.page}…</span>}
    </button>
  );
}
