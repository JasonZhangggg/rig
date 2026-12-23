// A button that opens a card right under its row, and turns into Close while it's open. Escape closes it too, from the
// button or from inside the card, and the keyboard goes back to the button (useEscapeFolds reads aria-controls).
//
// What such a button says ends in "…" when it names something Rig would do ("Restart it…"): there's more to see before
// anything happens. So does one that does it by a dialog or the review sheet. One that only shows ("Review", "Details",
// "See what it does") says so itself and takes none, and one that acts at once never has it.

import { useLayoutEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";

export function OpenButton({ id, open, onToggle, className = "btn sm", focus, label, disabled, children, ...rest }: {
  /** The card's id, the same as its OpenCard's. Buttons of one list can share it, as one card is open at a time. */
  id: string;
  open: boolean;
  /** Left out for a form's button, which the form's submit opens and closes. */
  onToggle?: () => void;
  /** With "primary" it's the main button only until it's open: then the card's own is. */
  className?: string;
  /** Takes the keyboard as it appears, for one that stands in for what was pressed. */
  focus?: boolean;
  /** Its full name, for one of several that say the same ("Uninstall KB5031455"). */
  label?: string;
  children: ReactNode;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "id" | "onToggle">) {
  return (
    <button type="button" onClick={onToggle} {...rest} className={open ? className.replace(" primary", "") : className} autoFocus={focus} disabled={disabled && !open}
      aria-expanded={open} aria-controls={open ? id : undefined} aria-label={label && (open ? `Close ${label.charAt(0).toLowerCase()}${label.slice(1)}` : label)}>
      {open ? "Close" : children}
    </button>
  );
}

export function OpenCard({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // Closed from a button in it (Not now), or by one that goes with it: the keyboard goes back to what opened it, or to
  // the row's first button when that's gone, never to the top of the page.
  useLayoutEffect(() => {
    const opener = document.querySelector<HTMLElement>(`[aria-controls="${id}"]`), row = ref.current!.closest("li");
    return () => queueMicrotask(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      (opener?.isConnected ? opener : row?.isConnected ? row.querySelector<HTMLElement>(".row-acts button, :scope > button") : null)?.focus({ preventScroll: true });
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
