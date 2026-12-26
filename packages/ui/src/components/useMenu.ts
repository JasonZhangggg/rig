import { useEffect, useRef } from "react";

/** The box of a button and what it opens under it: a press outside or Escape closes it, and Escape puts the keyboard back on the button. */
export function useMenu(open: boolean, close: () => void) {
  const box = useRef<HTMLDivElement>(null), latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) latest.current(); };
    // Heard first and used up, so the page under it keeps what's open there.
    const key = (e: KeyboardEvent) => { if (e.key !== "Escape" || e.defaultPrevented) return; e.preventDefault(); latest.current(); box.current?.querySelector("button")?.focus(); };
    document.addEventListener("click", away);
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("click", away); document.removeEventListener("keydown", key, true); };
  }, [open]);
  return box;
}
