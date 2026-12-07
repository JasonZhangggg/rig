import { useEffect } from "react";

/** A button that shows more in place, open: not one that opens a menu or a dialog, which handle Escape themselves. */
const OPEN = '[aria-expanded="true"]:not([aria-haspopup]):not([role="combobox"]):not(input, textarea, select)';

/**
 * Escape steps back one: with the keyboard on an opened row, or inside what it opened, Escape folds it again and
 * leaves the keyboard on its button. Heard before the page's own Escape (leave the part, close the dialog), so that
 * one waits for the next press. Typing keeps its Escape.
 */
export function useEscapeFolds() {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || !(e.target instanceof Element)) return;
      if (e.target.closest("input, textarea, select, [contenteditable='true']")) return;
      const at = e.target.closest<HTMLElement>(OPEN) ?? openerOf(e.target);
      if (!at || at.inert || at.closest("[inert]")) return;
      e.preventDefault();
      e.stopPropagation();
      at.click();
      at.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);
}

/** The open button whose shown part holds this element, the innermost one if several do. */
function openerOf(el: Element): HTMLElement | null {
  let best: { by: HTMLElement; part: Element } | null = null;
  for (const by of document.querySelectorAll<HTMLElement>(`${OPEN}[aria-controls]`)) {
    for (const id of by.getAttribute("aria-controls")!.split(/\s+/)) {
      const part = document.getElementById(id);
      if (part?.contains(el) && (!best || best.part.contains(part))) best = { by, part };
    }
  }
  return best?.by ?? null;
}
