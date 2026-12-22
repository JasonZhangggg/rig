// A button that opens a card right under its row, and turns into Close while it's open. Escape closes it too, from the
// button or from inside the card, and the keyboard goes back to the button (useEscapeFolds reads aria-controls).

import { useLayoutEffect, useRef, type ReactNode } from "react";

export function OpenButton({ id, open, onToggle, className = "btn sm", focus, children }: {
  /** The card's id, the same as its OpenCard's. Buttons of one list can share it, as one card is open at a time. */
  id: string;
  open: boolean;
  onToggle: () => void;
  className?: string;
  /** Takes the keyboard as it appears, for one that stands in for what was pressed. */
  focus?: boolean;
  children: ReactNode;
}) {
  return <button type="button" className={className} autoFocus={focus} aria-expanded={open} aria-controls={open ? id : undefined} onClick={onToggle}>{open ? "Close" : children}</button>;
}

export function OpenCard({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // Closed from a button in it (Not now), or by one that goes with it: the keyboard goes back to what opened it, or to
  // the row's first button when that's gone, never to the top of the page.
  useLayoutEffect(() => {
    const opener = document.querySelector<HTMLElement>(`[aria-controls="${id}"]`), row = ref.current!.closest("li");
    return () => queueMicrotask(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      (opener?.isConnected ? opener : row?.isConnected ? row.querySelector<HTMLElement>(".row-acts button") : null)?.focus({ preventScroll: true });
    });
  }, [id]);
  return <div id={id} ref={ref} className={className}>{children}</div>;
}

/**
 * A list that keeps the row whose card is open, in its place, even once the PC no longer lists it (a device stopped
 * from waking the PC, a problem a restart cleared), so the card stays to say what it did and offer Undo.
 */
export function useHeld<T>(list: T[], keyOf: (x: T) => string, open: string | null): T[] {
  const held = useRef<{ item: T; at: number } | null>(null);
  const at = open === null ? -1 : list.findIndex((x) => keyOf(x) === open);
  if (at >= 0) { held.current = { item: list[at], at }; return list; }
  const h = held.current;
  if (open === null || !h || keyOf(h.item) !== open) { held.current = null; return list; }
  return [...list.slice(0, h.at), h.item, ...list.slice(h.at)];
}
