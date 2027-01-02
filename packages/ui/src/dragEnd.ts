/**
 * Ends a drag in a 3D view when the mouse button comes up, wherever it comes up.
 *
 * The view ends a drag on the canvas's pointerup (orbit3d.ts). When the button is let go outside the window, WebView2 can
 * lose that pointerup, and the view went on turning with the mouse as if the button were still held. So while a
 * press that began on the canvas is held, anything that shows it's over ends the drag: a move with no button down,
 * the canvas losing the pointer, or the window losing focus.
 *
 * Returns a function that stops watching.
 */
export function endDragsOnRelease(el: HTMLElement): () => void {
  const held = new Set<number>();
  // A pointercancel, not a pointerup: the view ends the drag on either but runs on only after a pointerup, and the
  // views' own pointerup handlers,
  // which pick a part on a click, never take a lost release for a click.
  const end = (id: number) => {
    held.delete(id);
    el.dispatchEvent(new PointerEvent("pointercancel", { pointerId: id, pointerType: "mouse", bubbles: true }));
  };
  const down = (e: PointerEvent) => { if (e.pointerType === "mouse") held.add(e.pointerId); };
  const up = (e: PointerEvent) => { held.delete(e.pointerId); };
  // Runs before the view sees the move, so the view doesn't turn even one step after the button is up.
  const move = (e: PointerEvent) => { if (held.has(e.pointerId) && e.buttons === 0) end(e.pointerId); };
  // After a real pointerup the press is already gone from `held`, so this only ends a drag nothing else ended.
  const lost = (e: PointerEvent) => { if (held.has(e.pointerId)) end(e.pointerId); };
  const blur = () => { for (const id of [...held]) end(id); };

  el.addEventListener("pointerdown", down);
  el.addEventListener("lostpointercapture", lost);
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", up, true);
  window.addEventListener("pointermove", move, true);
  window.addEventListener("blur", blur);
  return () => {
    el.removeEventListener("pointerdown", down);
    el.removeEventListener("lostpointercapture", lost);
    window.removeEventListener("pointerup", up, true);
    window.removeEventListener("pointercancel", up, true);
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("blur", blur);
  };
}
