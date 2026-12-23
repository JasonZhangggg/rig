import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ReadFailed, type Read } from "../../reads";
import { useActions, type Actions } from "../../state";
import { gameSlug } from "../Games";

const weekdayFmt = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const longDayFmt = new Intl.DateTimeFormat(undefined, { weekday: "long" });
const oneDecimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

/** A day's short name in the viewer's language, from the local midnight that starts it. */
export const weekday = (day: number) => weekdayFmt.format(day);
export const longWeekday = (day: number) => longDayFmt.format(day);
export const hours = (h: number) => oneDecimal.format(h);

const hourMinute = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const hourOnly = new Intl.DateTimeFormat(undefined, { hour: "numeric" });

/** A moment as a clock says it, always with its AM or PM: "6:30 PM", "9 PM", "12 AM". */
const clockOf = (t: number) => (new Date(t).getMinutes() ? hourMinute : hourOnly).format(t);

/** A stretch of a day in words, each end with its AM or PM: "6:30 PM to 10:30 PM", "11 PM to 1:15 AM". */
export function clockSpan(from: number, to: number) {
  return `${clockOf(from)} to ${clockOf(to)}`;
}

/** The local midnight that starts a moment's day. */
export const dayOf = (t: number) => new Date(t).setHours(0, 0, 0, 0);

/**
 * Where a mark on a Home chart leads: Logs on its day for one part, the last hour, a game's page, or the drives. A chart
 * drawn outside the app (a widget's preview) has nowhere to go, so there they do nothing.
 */
export function useLeads() {
  const app = useActions() as Actions | null;
  const to = (ui: Parameters<Actions["set"]>[0], page: Parameters<Actions["go"]>[0]) => { if (app) { app.set(ui); app.go(page); } };
  return {
    logs: (part: string, day?: number) => to({ logsAt: { part, span: "day", day } }, "logs"),
    hour: (part: string) => to({ logsAt: { part, span: "1h" } }, "logs"),
    game: (name: string) => { if (app) location.hash = `games/${gameSlug(name)}`; },
    drives: () => to({ selected: "ssd", tab: "drives" }, "pc"),
  };
}

const grown = new Set<string>();

/** True the first time a chart shows in this session, so it grows in once and then just appears. */
export function useGrowOnce(key: string) {
  const [grow] = useState(() => !grown.has(key));
  useEffect(() => { grown.add(key); }, [key]);
  return grow;
}

export type LegendMark = "a" | "b" | "c";

/** A pane's title and note, with its headline number large on the right when there is one. */
export const CardHead = ({ title, note, figure }: { title: string; note?: string; figure?: { value: string; label: string; tone?: "look" } }) => (
  <div className="pl-head">
    <div><h2>{title}</h2>{note && <span className="f-faint">{note}</span>}</div>
    {figure && <div className={`pl-figure${figure.tone ? ` ${figure.tone}` : ""}`}><b>{figure.value}</b><span>{figure.label}</span></div>}
  </div>
);

/** The week's history when it couldn't be read, so a card doesn't take it for a week with nothing in it. */
export type UnreadWeek = Extract<Read<unknown>, { state: "failed" }>;

/** In a week chart's place until its readings come: its room kept, or why there are none. */
export const WeekWait = ({ unread }: { unread?: UnreadWeek }) => (unread ? <ReadFailed read={unread} what="this week's history" /> : <div className="pl-wait" aria-hidden="true" />);

/** Faint bars where a chart will be, so a tile still waiting for readings looks finished, not broken. */
const GHOST = [42, 66, 50, 82, 58, 72, 46];
export const EmptyNote = ({ children, ghost = true }: { children: ReactNode; ghost?: boolean }) => (
  <div className="bl-empty">
    {ghost && <span className="bl-ghost" aria-hidden="true">{GHOST.map((h, k) => <i key={k} style={{ height: `${h}%` }} />)}</span>}
    <p>{children}</p>
  </div>
);

const MEASURING = Infinity;

/**
 * How many of a list's items fit in its box whole, so a small tile drops a row rather than cut one in half.
 * The list's parent should keep its size whatever the list holds (the tile does). Every item shows where nothing
 * measures (a phone's natural height list, or no ResizeObserver). `reserve` keeps room, in CSS pixels, for a "more" row.
 */
export function useFit<T extends HTMLElement>(count: number, { on = true, reserve = 0, min = 1, watch = "" }: { on?: boolean; reserve?: number; min?: number; watch?: string } = {}) {
  const ref = useRef<T>(null);
  const [fit, setFit] = useState(MEASURING);
  const can = on && typeof ResizeObserver !== "undefined";
  const again = useCallback(() => setFit(MEASURING), []);
  useLayoutEffect(again, [count, watch, can, again]);
  useEffect(() => {
    const host = ref.current?.parentElement;
    if (!can || !host) return;
    let w = -1, h = -1;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      if (width === w && height === h) return;
      w = width; h = height;
      flushSync(again);
    });
    ro.observe(host);
    return () => ro.disconnect();
  }, [can, again]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (fit !== MEASURING || !el || !can) return;
    const box = el.getBoundingClientRect();
    // Rects are in zoomed pixels under Settings' text size; the reserve is in CSS pixels.
    const zoom = el.offsetHeight ? box.height / el.offsetHeight : 1;
    const rects = [...el.children].filter((c) => !(c as HTMLElement).dataset.more).map((c) => c.getBoundingClientRect());
    // The room is the list's box inside its parent's. A list set to the bottom overflows at the top, so then it counts from the first item.
    const host = el.parentElement?.getBoundingClientRect() ?? box;
    const top = Math.max(box.top, host.top), bottom = Math.min(box.bottom, host.bottom);
    const start = rects.length && rects[0].top < top ? rects[0].top : top;
    const room = (r: DOMRect, keep: number) => r.bottom - start <= bottom - top - keep * zoom + 1;
    if (rects.every((r) => room(r, 0))) { setFit(count); return; }
    let k = 0;
    while (k < rects.length && room(rects[k], reserve)) k++;
    setFit(Math.max(Math.min(min, count), k));
  }, [fit, can, count, reserve, min]);
  return [ref, fit === MEASURING || !can ? count : Math.min(fit, count)] as const;
}

/** An element's size in CSS pixels, kept current as it changes. Null until measured, and where nothing measures. */
export function useBox<T extends Element>() {
  const ref = useRef<T>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width), h = Math.round(e.contentRect.height);
      setBox((b) => (b && b.w === w && b.h === h ? b : { w, h }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, box] as const;
}

/** True where figures may move: not under Settings' Reduce motion or the system's, and not where nothing draws frames. */
const mayMove = () => typeof matchMedia === "function" && typeof requestAnimationFrame === "function"
  && !matchMedia("(prefers-reduced-motion: reduce)").matches && document.documentElement.dataset.motion !== "reduce";

/**
 * A live figure that eases to its new reading over a moment, whole numbers on the way, so a change is seen but nothing
 * flashes. It shows the reading at once the first time, and always under reduced motion.
 */
export function useEased(value: number | null, ms = 600) {
  const [shown, setShown] = useState(value);
  const at = useRef(value);
  const still = !mayMove();
  useEffect(() => {
    const from = at.current;
    if (still || value == null || from == null || from === value) { at.current = value; setShown(value); return; }
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      const v = from + (value - from) * (1 - (1 - k) ** 3);
      at.current = k === 1 ? value : v;
      setShown(k === 1 ? value : Math.round(v));
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, ms, still]);
  return still ? value : shown;
}
