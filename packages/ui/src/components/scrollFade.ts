import { useCallback, useRef, type MutableRefObject, type RefObject } from "react";

/** How far an edge fades, and how far a box scrolls before its top fade is whole. */
export const FADE = 24;

/**
 * Fades a box that scrolls on its own at the edges that have more beyond them, so a list cut off there reads as more
 * to scroll to. It sets `--fade-top` and `--fade-bottom` (0 to 24px: how far from that edge the content still is, up
 * to 24px, so a fade grows in over the first 24px scrolled) and `data-fade` (top, bottom or both); components.css draws the
 * fade from them. A box that fits its content, or doesn't scroll itself, gets neither.
 */
export function scrollFade(el: HTMLElement): () => void {
  let was = "";
  const update = () => {
    const y = getComputedStyle(el).overflowY;
    const beyond = y === "auto" || y === "scroll" ? el.scrollHeight - el.clientHeight : 0;
    const top = beyond > 1 ? Math.round(Math.min(Math.max(el.scrollTop, 0), FADE)) : 0;
    const bottom = beyond > 1 ? Math.round(Math.min(Math.max(beyond - el.scrollTop, 0), FADE)) : 0;
    const at = top && bottom ? "both" : top ? "top" : bottom ? "bottom" : "";
    const now = `${top} ${bottom}`;
    if (now === was) return;
    was = now;
    if (!at) {
      delete el.dataset.fade;
      el.style.removeProperty("--fade-top");
      el.style.removeProperty("--fade-bottom");
      el.style.removeProperty("--fade-bar");
      return;
    }
    el.dataset.fade = at;
    el.style.setProperty("--fade-top", `${top}px`);
    el.style.setProperty("--fade-bottom", `${bottom}px`);
    // The scrollbar stays crisp: only the content fades.
    el.style.setProperty("--fade-bar", `${Math.max(el.offsetWidth - el.clientWidth - el.clientLeft * 2, 0)}px`);
  };
  // The content can grow or shrink without the box changing size: watch its children too, and the children it gains.
  const sized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
  const watch = () => { if (!sized) return; sized.disconnect(); sized.observe(el); for (const c of el.children) sized.observe(c); };
  const added = new MutationObserver(() => { watch(); update(); });
  watch();
  added.observe(el, { childList: true });
  el.addEventListener("scroll", update, { passive: true });
  update();
  return () => {
    sized?.disconnect();
    added.disconnect();
    el.removeEventListener("scroll", update);
  };
}

/**
 * A ref for a box that scrolls on its own, to fade its edges (scrollFade). Pass the box's own ref, if it has one, and
 * it's kept too.
 */
export function useScrollFade<T extends HTMLElement>(own?: RefObject<T>) {
  const stop = useRef<(() => void) | null>(null);
  return useCallback((el: T | null) => {
    stop.current?.();
    stop.current = el ? scrollFade(el) : null;
    if (own) (own as MutableRefObject<T | null>).current = el;
  }, [own]);
}
