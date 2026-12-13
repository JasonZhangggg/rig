// The board view on My PC and the slot list beside it light each other: pointing at a row lights its
// slots on the board, pointing at a slot on the board lights its row. This holds the one board view
// on screen, the item under the pointer and the item picked, whose card shows beside the board.
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { resolveBuild, withDriveSlots, type BoardItem, type BoardShape } from "@rig/core";
import type { BoardScene, CableDraw } from "../../boardScene";
import { boardShape, useBoardLayout } from "../../manuals/boardLayout";
import { useActions, useStillPC } from "../../state";

let view: BoardScene | null = null;
let hovered: string | null = null;
// The item picked last. A pick made before the board is drawn (a link from Ask or a manual) is lit once it is.
let focused: string | null = null;
let views = 0;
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
    if (s && focused) s.highlight({ id: focused });
    if (s && soon) { s.highlight({ id: soon }); soon = null; }
  },
  /** Zooms to one item now if the board is on screen, else as soon as it opens. */
  focusOnOpen(id: string) { if (view) view.highlight({ id }); else soon = id; },
  /** Lights items without moving the camera. */
  hover(ids: string[]) { view?.hover(ids); },
  /** Zooms to one item, with its pin map when it has named pins, now or as soon as the board is drawn. */
  focus(id: string) { setFocused(id); view?.highlight({ id }); },
  reset() { setFocused(null); view?.reset(); },
  /**
   * A board view is on screen; returns the way to say it closed. Once none is (not just one drawn again for another
   * tab), the next opens on the whole board.
   */
  opened() {
    views++;
    return () => { views--; queueMicrotask(() => { if (!views) setFocused(null); }); };
  },
  /** A click in the view picked what the pointer is over, or nothing. */
  pick() {
    setFocused(hovered);
    if (hovered) { const id = hovered; picks.forEach((f) => f(id)); }
  },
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

function setFocused(id: string | null) {
  if (id === focused) return;
  focused = id;
  subs.forEach((f) => f());
}

/** The board item picked last, in the view or the Slots list, or null. */
export function useBoardFocused() {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => focused, () => null);
}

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

/** The board's items, and the way to show one lit on the motherboard's Slots tab from anywhere in the app. */
export interface BoardLinks { items: readonly BoardItem[]; show: (id: string) => void }

/** The PC's board links, or null on a PC whose board Rig can't show. */
export function useBoardLinks(): BoardLinks | null {
  const { set, go } = useActions();
  const pc = useStillPC();
  const board = useBoardShape();
  const show = useCallback((id: string) => {
    boardStage.focus(id);
    set({ selected: "motherboard", tab: "slots" });
    // On My PC already, the address follows the part; going to "#pc" from a part would close it.
    if (!/^#pc(\/|$)/.test(location.hash)) go("pc");
  }, [set, go]);
  const has = !!pc.board && !!pc.parts?.motherboard;
  return useMemo(() => (has ? { items: board.items, show } : null), [has, board.items, show]);
}

/** Asks Rig about one slot or header on the board, named in the question. */
export function askAboutSlot(ask: (q: string, opts?: { fresh?: boolean }) => void, item: BoardItem, question: string) {
  ask(`About the ${item.label}${item.name && item.name !== item.label ? ` (${item.name})` : ""} on my motherboard: ${question}`, { fresh: true });
}
