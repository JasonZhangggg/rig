// One hover card for every chart, bar and meter: a short title, then a value per row, the value strong.
// It renders on the page's top layer, so a card or widget that clips its contents never cuts it off.
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { pageZoom } from "../appearance";

export interface TipRow {
  name: string;
  value: string;
  /** The mark's color, as a CSS color, drawn as a short line before the name. */
  color?: string;
  /** The row the pointer is on, when the card lists more than one. */
  on?: boolean;
}

export interface TipContent {
  title?: string;
  rows?: TipRow[];
  /** One plain line under the rows: what the numbers mean, when they need it. */
  note?: string;
}

/**
 * Where a card sits: above its mark, below it (when the mark's label is above), beside a point, like a readout, or to
 * the right of a control, level with it, as a name beside an icon.
 */
type Side = "above" | "below" | "beside" | "right";

/** Where the card points, in screen pixels: a mark's box, or a point (no width or height) that a card beside it centers on. */
interface Anchor { left: number; top: number; width: number; height: number; side: Side }

const GAP = 8, EDGE = 8;

function place(a: Anchor, w: number, h: number, z: number) {
  const vw = window.innerWidth / z, vh = window.innerHeight / z;
  if (a.side === "right") {
    const right = a.left + a.width + GAP;
    return { left: right + w > vw - EDGE ? Math.max(EDGE, a.left - GAP - w) : right, top: Math.min(Math.max(EDGE, a.top + (a.height - h) / 2), vh - h - EDGE) };
  }
  if (a.side === "beside") {
    const right = a.left + 12;
    const left = right + w > vw - EDGE ? a.left - 12 - w : right;
    // A point (no height) centers the card on it; a plot's box lines the card up with its top.
    const top = a.height ? a.top : a.top - h / 2;
    return { left: Math.max(EDGE, left), top: Math.min(Math.max(EDGE, top), vh - h - EDGE) };
  }
  const cx = a.left + a.width / 2;
  const left = Math.min(Math.max(EDGE, cx - w / 2), vw - w - EDGE);
  const above = a.top - GAP - h, below = a.top + a.height + GAP;
  const fitsAbove = above >= EDGE, fitsBelow = below + h <= vh - EDGE;
  return { left, top: (a.side === "below" ? !fitsBelow && fitsAbove : fitsAbove) ? above : Math.min(below, vh - h - EDGE) };
}

/**
 * The card. It fades in over 100ms as it first shows, and moving from one mark to the next keeps the same card, so
 * that stays instant. `hint` makes it a control's name, small and plain; `instant` skips even the fade.
 */
function TipCard({ at, tip, quiet, hint, instant }: { at: Anchor; tip: TipContent; quiet?: boolean; hint?: boolean; instant?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const z = pageZoom();
    if (el) setPos(place({ left: at.left / z, top: at.top / z, width: at.width / z, height: at.height / z, side: at.side }, el.offsetWidth, el.offsetHeight, z));
  }, [at, tip]);
  // A card held on a chart that has scrolled out of view would otherwise cling to the window's edge.
  const away = at.top + at.height < 0 || at.top > window.innerHeight;
  return createPortal(
    <div ref={ref} className={hint ? "tip hint" : "tip"} role={quiet ? undefined : "status"} aria-hidden={quiet || undefined} data-instant={instant || undefined}
      style={pos && !away ? { left: pos.left, top: pos.top } : { left: -9999, top: 0 }}>
      {tip.title && <span className="tip-title">{tip.title}</span>}
      {tip.rows?.map((r) => (
        <span key={r.name} className={`tip-row${r.on ? " on" : ""}`}>
          {r.color && <i className="tip-key" style={{ background: r.color }} />}
          <span className="tip-name">{r.name}</span>
          <b className="num">{r.value}</b>
        </span>
      ))}
      {tip.note && <span className="tip-note">{tip.note}</span>}
    </div>,
    document.body,
  );
}

function boxOf(el: Element, side: Anchor["side"]): Anchor {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height, side };
}

/**
 * A hover card for separate marks: a bar, a segment, a cell, a meter. Spread `on(content)` onto each mark;
 * render `node` once. Mouse hover and keyboard focus show it; a tap shows it too and the next tap elsewhere hides it.
 * For a chart of several marks, `useMarks` makes them one Tab stop instead.
 */
export function useTip() {
  const [state, setState] = useState<{ el: Element; at: Anchor; tip: TipContent } | null>(null);
  const firstTap = useRef(false);
  const hide = useCallback(() => setState(null), []);
  const show = useCallback((el: Element, tip: TipContent, side: "above" | "below" = "above") => setState({ el, at: boxOf(el, side), tip }), []);
  useHideOnScroll(state != null, hide);
  /**
   * `side` "below" suits a mark whose label or neighbours sit above it. `onPick` is where the mark leads, on Enter or
   * a click; a finger's first tap only shows the card, and a second tap goes.
   */
  const on = (tip: TipContent, side: "above" | "below" = "above", onPick?: () => void) => ({
    // A finger enters a mark just before it presses, so it shows the card on the press instead.
    onPointerEnter: (e: PointerEvent<Element>) => { if (e.pointerType !== "touch") show(e.currentTarget, tip, side); },
    onPointerDown: (e: PointerEvent<Element>) => {
      firstTap.current = e.pointerType !== "mouse" && state?.el !== e.currentTarget;
      if (e.pointerType !== "mouse") show(e.currentTarget, tip, side);
    },
    onPointerLeave: (e: PointerEvent<Element>) => { if (e.pointerType === "mouse") hide(); },
    onFocus: (e: FocusEvent<Element>) => show(e.currentTarget, tip, side),
    onBlur: hide,
    ...(onPick && {
      onKeyDown: (e: KeyboardEvent<Element>) => { if (e.key === "Enter") { e.preventDefault(); onPick(); } },
      onClick: () => {
        if (firstTap.current) firstTap.current = false;
        else onPick();
      },
    }),
  });
  return { on, show, hide, open: state != null, node: state && <TipCard at={state.at} tip={state.tip} /> };
}

/** When a control's name last showed or went, so the next one shown soon after comes at once. */
let hintSeen = -Infinity;
const HINT_WAIT = 400, HINT_WARM = 300;

/**
 * A control's name, for one that shows only an icon (the sidebar collapsed to icons, a three-dots button), drawn on
 * the hover card instead of the browser's own tooltip. The pointer resting on it shows it after 400ms; moving on to
 * another such control within 300ms shows that one's at once; the keyboard shows it as soon as it lands. A press
 * hides it. The control keeps its aria-label, so the card stays out of screen readers. Spread `on(name)` on each
 * control and render `node` once.
 */
export function useHint(side: "right" | "above" = "above") {
  const [state, setState] = useState<{ el: Element; name: string; instant: boolean } | null>(null);
  const wait = useRef(0);
  const shown = useRef(false);
  shown.current = state != null;
  const show = useCallback((el: Element, name: string, now: boolean) => {
    clearTimeout(wait.current);
    const warm = performance.now() - hintSeen < HINT_WARM;
    if (now || warm) { setState({ el, name, instant: warm }); return; }
    wait.current = window.setTimeout(() => setState({ el, name, instant: false }), HINT_WAIT);
  }, []);
  const hide = useCallback(() => {
    clearTimeout(wait.current);
    if (shown.current) hintSeen = performance.now();
    setState(null);
  }, []);
  useEffect(() => () => clearTimeout(wait.current), []);
  useHideOnScroll(state != null, hide);
  const on = (name: string) => ({
    onPointerEnter: (e: PointerEvent<Element>) => { if (e.pointerType === "mouse") show(e.currentTarget, name, false); },
    onPointerLeave: hide,
    onPointerDown: hide,
    onFocus: (e: FocusEvent<Element>) => { if (e.currentTarget.matches(":focus-visible")) show(e.currentTarget, name, true); },
    onBlur: hide,
  });
  return { on, node: state && <TipCard at={boxOf(state.el, side)} tip={{ title: state.name }} quiet hint instant={state.instant} /> };
}

/**
 * Where a chart's key moves its pick among n marks or readings: an index, null to clear it, or undefined when the key
 * isn't one a chart takes. Escape with nothing picked is left alone, so it can still close the dialog around the chart.
 */
function stepKey(key: string, i: number | null, n: number, far = false, rows = false): number | null | undefined {
  const last = n - 1, by = far ? 10 : 1;
  if (key === "Escape") return i == null ? undefined : null;
  if (key === "ArrowRight" || (rows && key === "ArrowDown")) return i == null ? 0 : Math.min(last, i + by);
  if (key === "ArrowLeft" || (rows && key === "ArrowUp")) return i == null ? last : Math.max(0, i - by);
  if (key === "Home") return 0;
  if (key === "End") return last;
  return undefined;
}

/**
 * A chart of separate marks (bars, pills, rows, cells) as one Tab stop. Spread `groupProps` on the chart and `mark(i)`
 * on each mark, and render `node` once. The arrow keys step through the marks, the card reads the one they're on, and
 * that mark gets `data-on` so the others can step back. `onPick` is where a mark leads, on Enter or a click.
 * `side` "beside" puts the card beside the pointer, level with the mark, for rows that sit one above another.
 */
export function useMarks({ n, tip, side = "above", onPick }: { n: number; tip: (i: number) => TipContent; side?: Side; onPick?: (i: number) => void }) {
  // The mark the card reads, and for a card beside the pointer, the pointer's x (null when the keys moved it).
  const [at, setAt] = useState<{ i: number; x: number | null } | null>(null);
  const els = useRef<(Element | null)[]>([]);
  // A finger can't hover, so its first tap on a mark only shows the card, and a second tap on that mark goes.
  const firstTap = useRef(false);
  const hide = useCallback(() => setAt(null), []);
  useHideOnScroll(at != null, hide);
  const on = at != null && at.i < n ? at.i : null;
  const onKeyDown = (e: KeyboardEvent<Element>) => {
    if (e.key === "Enter" && onPick && on != null) { e.preventDefault(); onPick(on); return; }
    const next = stepKey(e.key, on, n, e.shiftKey, true);
    if (next === undefined) return;
    e.preventDefault();
    setAt(next == null ? null : { i: next, x: null });
  };
  const point = (k: number, e: PointerEvent<Element>) => setAt({ i: k, x: side === "beside" ? e.clientX : null });
  let node: ReactNode = null;
  const el = on != null ? els.current[on] : null;
  if (el && on != null) {
    const box = boxOf(el, side);
    // Moved by the keys, a row's card sits past the row's end rather than over its middle.
    const x = at!.x ?? (side === "beside" ? box.left + box.width : box.left + box.width / 2);
    node = <TipCard at={side === "beside" ? { left: x, top: box.top + box.height / 2, width: 0, height: 0, side } : box} tip={tip(on)} />;
  }
  return {
    /** The mark the card reads, or null. */
    i: on,
    groupProps: { tabIndex: 0, "data-marks": "", "data-active": on != null ? "" : undefined, "data-pick": onPick ? "" : undefined, onKeyDown, onBlur: hide },
    mark: (k: number) => ({
      ref: (e: Element | null) => { els.current[k] = e; },
      "data-mark": "", "data-on": k === on ? "" : undefined,
      onPointerEnter: (e: PointerEvent<Element>) => { if (e.pointerType !== "touch") point(k, e); },
      onPointerMove: side === "beside" ? (e: PointerEvent<Element>) => { if (e.pointerType === "mouse") point(k, e); } : undefined,
      onPointerDown: (e: PointerEvent<Element>) => {
        firstTap.current = e.pointerType !== "mouse" && k !== on;
        point(k, e);
      },
      onPointerLeave: (e: PointerEvent<Element>) => { if (e.pointerType === "mouse") hide(); },
      onClick: onPick && (() => {
        if (firstTap.current) firstTap.current = false;
        else onPick(k);
      }),
    }),
    node,
  };
}

/** An open card closes when the page scrolls or resizes under it, or on a tap anywhere (a tap on a mark opens that mark's). */
function useHideOnScroll(open: boolean, hide: () => void) {
  useLayoutEffect(() => {
    if (!open) return;
    const off = () => hide();
    const tap = (e: Event) => { if ((e as globalThis.PointerEvent).pointerType !== "mouse") hide(); };
    window.addEventListener("scroll", off, true);
    window.addEventListener("resize", off);
    window.addEventListener("pointerdown", tap, true);
    return () => {
      window.removeEventListener("scroll", off, true); window.removeEventListener("resize", off); window.removeEventListener("pointerdown", tap, true);
    };
  }, [open, hide]);
}

/**
 * A crosshair for a small line chart: the pointer (or the arrow keys) picks the nearest point across the plot,
 * and the card sits beside that point's line. `x(i)` is point i's x in the svg's own viewBox units, `w` that viewBox's width.
 * Give `y(i)` and the viewBox height `h` to center the card on the point's height, so it doesn't cover labels along the top.
 *
 * `rest` is a point to hold the crosshair on while the pointer and keys are elsewhere; its card stays with the chart
 * as the page scrolls. Escape clears even that, and calls `onClear` so whatever chose it can let go. `quiet` keeps the
 * card out of screen readers, for a chart that says the reading in its own words.
 *
 * `column`, for a chart of columns like days, puts the card above point i's column instead, `width` wide and from `top`
 * down `height` (viewBox units), so it never covers the column it reads; with no room above, it goes below.
 */
export function useScrub({ n, x, w, y, h, tip, rest = null, onClear, quiet, column }: {
  n: number; x: (i: number) => number; w: number; y?: (i: number) => number | null; h?: number; tip: (i: number) => TipContent;
  rest?: number | null; onClear?: () => void; quiet?: boolean; column?: { width: number; top: number; height: number };
}) {
  const [i, setI] = useState<number | null>(rest);
  // A new resting point takes over in the same render, so the card never draws a frame at the old one.
  const [lastRest, setLastRest] = useState(rest);
  if (rest !== lastRest) { setLastRest(rest); setI(rest); }
  const svg = useRef<SVGSVGElement | null>(null);
  const settle = useCallback(() => setI(rest), [rest]);
  const resting = i != null && i === rest;
  useHideOnScroll(i != null && !resting, settle);
  // A resting card is placed from the chart's box, so it's placed again whenever that box moves on screen.
  const [, redraw] = useReducer((k: number) => k + 1, 0);
  useLayoutEffect(() => {
    if (!resting) return;
    redraw();
    window.addEventListener("scroll", redraw, true);
    window.addEventListener("resize", redraw);
    return () => { window.removeEventListener("scroll", redraw, true); window.removeEventListener("resize", redraw); };
  }, [resting]);
  const nearest = (vx: number) => {
    let best = 0;
    for (let k = 1; k < n; k++) if (Math.abs(x(k) - vx) < Math.abs(x(best) - vx)) best = k;
    return best;
  };
  const onPointer = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (!r.width || !n) return;
    setI(nearest(((e.clientX - r.left) / r.width) * w));
  };
  const on = i != null && i < n ? i : null;
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    const next = stepKey(e.key, on, n, e.shiftKey);
    if (next === undefined) return;
    e.preventDefault();
    setI(next);
    if (next == null) onClear?.();
  };
  let node: ReactNode = null;
  if (on != null && svg.current) {
    const r = svg.current.getBoundingClientRect();
    const py = y && h ? y(on) : null;
    const sx = r.width / w, sy = h ? r.height / h : 1;
    const at: Anchor = column
      ? { left: r.left + (x(on) - column.width / 2) * sx, top: r.top + column.top * sy, width: column.width * sx, height: column.height * sy, side: "above" }
      : py == null
      ? { left: r.left + (x(on) / w) * r.width, top: r.top, width: 0, height: r.height, side: "beside" }
      : { left: r.left + (x(on) / w) * r.width, top: r.top + (py / h!) * r.height, width: 0, height: 0, side: "beside" };
    node = <TipCard at={at} tip={tip(on)} quiet={quiet} />;
  }
  return {
    /** The index the crosshair is on, or null. */
    i: on,
    /** Whether the crosshair is on the resting point, not one the pointer or keys picked. */
    resting: on != null && resting,
    svgProps: {
      ref: svg, tabIndex: 0, "data-scrub": "",
      onPointerMove: onPointer, onPointerDown: onPointer,
      onPointerLeave: (e: PointerEvent<SVGSVGElement>) => { if (e.pointerType === "mouse") settle(); },
      onKeyDown: onKey, onBlur: settle,
    },
    node,
  };
}
