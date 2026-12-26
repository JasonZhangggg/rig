// What the drawn settings share: a box measured by its width, a handle that follows the finger from where it was grabbed,
// and a row of choices.
import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

/** One pointer at a time. `move` gets the place in the drawing's own units, less how far off the handle's middle it was grabbed. */
export function useDrag(at: () => [x: number, y: number], move: (x: number, y: number) => void, done?: () => void) {
  const held = useRef<{ id: number; dx: number; dy: number } | null>(null);
  const place = (e: PointerEvent<Element>) => {
    const svg = (e.currentTarget as SVGElement).ownerSVGElement ?? e.currentTarget.closest<HTMLElement>("[data-draw]") ?? e.currentTarget, r = svg.getBoundingClientRect();
    // The text size setting zooms the page, so a pixel of the screen isn't one of the drawing.
    const k = r.width ? (svg.clientWidth || r.width) / r.width : 1;
    return [(e.clientX - r.left) * k, (e.clientY - r.top) * k] as const;
  };
  const end = (e: PointerEvent<Element>) => {
    if (held.current?.id !== e.pointerId) return;
    held.current = null;
    delete (e.currentTarget as HTMLElement | SVGElement).dataset.held;
    done?.();
  };
  return {
    onPointerDown: (e: PointerEvent<Element>) => {
      if (held.current || e.button) return;
      const [x, y] = place(e), [ax, ay] = at(), el = e.currentTarget as HTMLElement | SVGElement;
      held.current = { id: e.pointerId, dx: x - ax, dy: y - ay };
      el.setPointerCapture?.(e.pointerId);
      el.dataset.held = "";
      e.preventDefault();
      el.focus({ preventScroll: true });
    },
    onPointerMove: (e: PointerEvent<Element>) => { if (held.current?.id !== e.pointerId) return; const [x, y] = place(e); move(x - held.current.dx, y - held.current.dy); },
    onPointerUp: end, onPointerCancel: end,
  };
}

/** Arrow keys as steps, and Home for the place Rig would start. Nothing with a modifier: that's the browser's. */
export function byKeys(e: KeyboardEvent, on: { step?: (x: number, y: number) => void; home?: () => void }) {
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], PageUp: [4, 4], PageDown: [-4, -4] } as Record<string, [number, number]>)[e.key];
  if (d) on.step?.(...d); else if (e.key === "Home") on.home?.(); else return;
  e.preventDefault();
}

export interface Pick<T> { id: T; text: string; /** Why it can't be picked. It stays readable, and says so. */ off?: string }
export function Choice<T extends string | number>({ label, says, picks, at, onPick }: { label: string; /** Its name in view, when the choices don't say what they are. */ says?: string; picks: readonly Pick<T>[]; at: T | null; onPick: (id: T) => void }) {
  return (
    <div className="tu-choice">
      {says && <span aria-hidden="true">{says}</span>}
      <div className="tu-seg" role="group" aria-label={label}>
        {picks.map((p) => <button key={p.id} type="button" aria-pressed={at === p.id} aria-disabled={!!p.off || undefined} title={p.off} onClick={() => !p.off && onPick(p.id)}>{p.text}{p.off && <span className="sr-only">. {p.off}</span>}</button>)}
      </div>
    </div>
  );
}

export interface Fig { name: string; value: ReactNode; unit?: string; /** What it was, or whose figure it is. */ note?: string }
/** What the setting comes to, as figures. Their places stay while a handle moves. */
export function Figs({ figs }: { figs: readonly Fig[] }) {
  return <dl className="tu-figs">{figs.map((f) => <div key={f.name}><dt>{f.name}</dt><dd><b>{f.value}{f.unit && <small>{f.unit}</small>}</b><span>{f.note ?? "\u00a0"}</span></dd></div>)}</dl>;
}
/** The rules write their arrows as they're typed. */
export const arrows = (s: string) => s.replace(/ -> /g, " → ");
export const count = (n: number) => Math.round(n).toLocaleString("en-US");
/** "+5" and "−45", with the sign the eye reads as minus. */
export const plus = (n: number) => `${n > 0 ? "+" : "−"}${count(Math.abs(n))}`;
