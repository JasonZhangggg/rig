import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import { createScene, type PCScene } from "../scene";

// One WebGL scene for the whole app. Screens borrow it through <StageSlot>.
let host: { el: HTMLDivElement; park: HTMLDivElement; scene: PCScene; onSelect: (id: string | null) => void } | null = null;

// The part under the pointer in the 3D view, so a list can light up its row.
let hovered: string | null = null;
const hoverSubs = new Set<() => void>();
function setHovered(id: string | null) {
  if (id === hovered) return;
  hovered = id;
  hoverSubs.forEach((f) => f());
}
/** The part the pointer is over in the 3D view, or null. */
export function useStageHover() {
  return useSyncExternalStore((f) => { hoverSubs.add(f); return () => { hoverSubs.delete(f); }; }, () => hovered, () => null);
}
/** Lights a part up in the 3D view while a row about it is pointed at or focused. */
export function hoverPart(id: string | null) {
  getStage().scene.hover(id);
}

export function getStage() {
  if (!host) {
    const park = document.createElement("div");
    park.className = "stage-park";
    park.inert = true;
    document.body.appendChild(park);
    const el = document.createElement("div");
    el.className = "stage";
    park.appendChild(el);
    const h = { el, park, scene: null as unknown as PCScene, onSelect: (_id: string | null) => {} };
    h.scene = createScene(el, { onSelect: (id) => h.onSelect(id), onHover: setHovered });
    host = h;
  }
  return host;
}

export function StageSlot({ id, interactive = true, zoom = true, spin = false }: { id: string; interactive?: boolean; zoom?: boolean; spin?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const s = getStage();
    ref.current!.appendChild(s.el);
    s.el.style.pointerEvents = interactive ? "" : "none";
    s.scene.setZoomable(zoom);
    s.scene.setSpin(spin);
    return () => { s.scene.setZoomable(true); s.scene.setSpin(false); s.park.appendChild(s.el); };
  }, [interactive, zoom, spin]);
  return <div className="stage-slot" id={id} ref={ref} />;
}

/**
 * The wheel over a 3D view scrolls the page, as it does everywhere else, until the person is clearly working the model:
 * after a click or drag in it (until the pointer leaves it), or with Ctrl held, which is also how a trackpad pinch
 * arrives. Stopped on its way down to the canvas, so the view's own zoom never sees it and the page scrolls.
 */
export function useWheelScrollsPage(ref: RefObject<HTMLElement | null>, page?: string) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let working = false;
    const down = () => { working = true; };
    const leave = () => { working = false; };
    const wheel = (e: WheelEvent) => { if (!working && !e.ctrlKey && !e.metaKey) e.stopPropagation(); };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("wheel", wheel, { capture: true });
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("wheel", wheel, { capture: true });
    };
  }, [ref, page]);
}
