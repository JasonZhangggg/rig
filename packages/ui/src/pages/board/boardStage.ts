// The board view on My PC and the slot list beside it light each other: pointing at a row lights its
// slots on the board, pointing at a slot on the board lights its row. This holds the one board view
// on screen and the item under the pointer.
import { useMemo, useSyncExternalStore } from "react";
import { resolveBuild, withDriveSlots, type BoardShape } from "@rig/core";
import type { BoardScene, CableDraw } from "../../boardScene";
import { boardShape, useBoardLayout } from "../../manuals/boardLayout";
import { useStillPC } from "../../state";

let view: BoardScene | null = null;
let hovered: string | null = null;
// The cable guide's cables, kept here so a board view drawn again (a new size of window, a new look) draws them too.
let cables: CableDraw[] | null = null;
// The slots a planned upgrade goes in, kept for the same reason.
let plan: string[] | null = null;
// An item to turn to once the board view opens, from a link on a tab without the board (the BIOS tab's controls).
let soon: string | null = null;
const subs = new Set<() => void>();
// Told when a click (not a drag) in the view picks what's under the pointer, so its row can come into view.
const picks = new Set<(id: string) => void>();

export const boardStage = {
  attach(s: BoardScene | null) {
    view = s; s?.setCables(cables); s?.setPlan(plan);
    if (s && soon) { s.highlight({ id: soon }); soon = null; }
  },
  /** Zooms to one item now if the board is on screen, else as soon as it opens. */
  focusOnOpen(id: string) { if (view) view.highlight({ id }); else soon = id; },
  /** Lights items without moving the camera. */
  hover(ids: string[]) { view?.hover(ids); },
  /** Zooms to one item, with its pin map when it has named pins. */
  focus(id: string) { view?.highlight({ id }); },
  reset() { view?.reset(); },
  /** A click in the view picked what the pointer is over. */
  pick() { if (hovered) { const id = hovered; picks.forEach((f) => f(id)); } },
  /** Hears picks in the view; returns the way to stop. */
  onPick(f: (id: string) => void) { picks.add(f); return () => { picks.delete(f); }; },
  /** Draws the cable guide on the board, or takes it away with null. */
  cables(list: CableDraw[] | null) { cables = list; view?.setCables(list); },
  hoverCable(id: string | null) { view?.hoverCable(id); },
  /** Draws a new part's outline in the slots it would go in, or takes it away with null. */
  plan(ids: string[] | null) { plan = ids; view?.setPlan(ids); },
  focusCable(id: string) { view?.focusCable(id); },
  /** The board view says what the pointer is over. */
  pointed(id: string | null) {
    if (id === hovered) return;
    hovered = id;
    subs.forEach((f) => f());
  },
};

/** The board item the pointer is over in the board view, or null. */
export function useBoardPointed() {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => hovered, () => null);
}

/**
 * The on-screen PC's motherboard: Rig's own record for the model, else the layout read from its manual,
 * else a typical board of its size.
 */
export function useBoardShape(): BoardShape {
  const pc = useStillPC();
  const layout = useBoardLayout();
  const mb = pc.parts?.motherboard;
  // A typical board gets a slot for each NVMe drive Windows sees, so every drive shows on it.
  const drives = pc.board?.drives;
  const nvmeKey = drives?.map((d) => `${d.media}${d.system ? "*" : ""}${d.external ? "u" : ""}`).join(",") ?? "";
  return useMemo(
    () => withDriveSlots(resolveBuild({ board: mb ? { manufacturer: mb.maker ?? "", product: mb.model ?? "" } : undefined, boardLayout: layout ? boardShape(layout) : undefined }).board, drives ?? []),
    [mb?.maker, mb?.model, layout, nvmeKey], // eslint-disable-line react-hooks/exhaustive-deps
  );
}
