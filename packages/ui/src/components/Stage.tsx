import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import type { PC, TempUnit } from "@rig/core";
import type { PCScene, SceneTheme } from "../scene";
import type { LabelPoint } from "../sceneLabels";
import { afterPaint, sceneIn } from "./sceneIn";

// One WebGL scene for the whole app. Screens borrow it through <StageSlot>.
interface Host {
  el: HTMLDivElement;
  park: HTMLDivElement;
  scene: PCScene;
  onSelect: (id: string | null) => void;
  /** Settles once the 3D view's code has arrived and the view is drawing, or couldn't be (no WebGL). */
  ready: Promise<void>;
  /** Asks for the view now, because a page shows it, rather than once the window is idle. */
  want: () => void;
}
let host: Host | null = null;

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

export function getStage(): Host {
  if (!host) {
    const park = document.createElement("div");
    park.className = "stage-park";
    park.inert = true;
    document.body.appendChild(park);
    const el = document.createElement("div");
    el.className = "stage";
    park.appendChild(el);
    const h = { el, park, onSelect: (_id: string | null) => {} } as Host;
    Object.assign(h, lateScene(el, { onSelect: (id) => h.onSelect(id), onHover: setHovered }));
    host = h;
  }
  return host;
}

/**
 * The 3D view's code (three.js and the models) is the largest download in the app, and no page needs it to show its
 * words. So the stage starts as a stand-in that keeps what pages ask of the view (the PC, the part picked, the sway) and
 * answers a pick at once, as the view would. The code is fetched as soon as a page shows the view, or once the window is
 * idle if none does, and the view is made after the page has painted: it takes over with everything it was asked,
 * fading in over the card.
 */
function lateScene(el: HTMLDivElement, opts: { onSelect: (id: string | null) => void; onHover: (id: string | null) => void }): Pick<Host, "scene" | "ready" | "want"> {
  let real: PCScene | null = null, asked = false, gone = false, handing = false;
  const want = {
    pc: null as PC | null, theme: null as SceneTheme | null, exploded: false, heat: false, zoom: true, spin: false,
    selected: null as string | null, hovered: null as string | null, marked: null as string | null, unit: null as TempUnit | null,
    drive: null as number | null,
  };
  const watchers = new Map<(points: LabelPoint[]) => void, (() => void) | null>();
  /** A part this PC has, as the view itself checks a pick; before the PC is known, any part, as a click can come first. */
  const has = (id: string | null) => (id && (!want.pc || want.pc.parts?.[id]) ? id : null);
  let arrived = () => {};
  const ready = new Promise<void>((r) => { arrived = r; });

  const scene: PCScene = {
    setPC(pc, theme) { if (real) return real.setPC(pc, theme); want.pc = pc; want.theme = theme; want.selected = null; },
    update(pc) { if (real) return real.update(pc); want.pc = pc; },
    setTheme(theme) { if (real) return real.setTheme(theme); want.theme = theme; },
    setExploded(v) { if (real) return real.setExploded(v); want.exploded = v; },
    setHeat(v) { if (real) return real.setHeat(v); want.heat = v; },
    select(id) {
      if (real) return real.select(id);
      want.selected = has(id);
      opts.onSelect(want.selected);
    },
    hover(id) { if (real) return real.hover(id); want.hovered = has(id); },
    resetView() { real?.resetView(); },
    setZoomable(v) { if (real) return real.setZoomable(v); want.zoom = v; },
    setSpin(v) { if (real) return real.setSpin(v); want.spin = v; },
    setTempUnit(unit) { if (real) return real.setTempUnit(unit); want.unit = unit; },
    mark(id) { if (real) return real.mark(id); want.marked = has(id); },
    markDrive(i) { if (real) return real.markDrive(i); want.drive = i; },
    watch(f) {
      watchers.set(f, real ? real.watch(f) ?? null : null);
      return () => { watchers.get(f)?.(); watchers.delete(f); };
    },
    stats: () => real?.stats() ?? { triangles: 0, calls: 0 },
    dispose() { gone = true; real?.dispose(); },
  };

  async function load(code: Promise<typeof import("../scene")>) {
    try {
      const { createScene } = await code;
      if (gone) return;
      // The view tells the app about a pick it makes itself; the picks handed over here the app already knows.
      const s = createScene(el, { onSelect: (id) => { if (!handing) opts.onSelect(id); }, onHover: opts.onHover });
      handing = true;
      try {
        if (want.unit) s.setTempUnit(want.unit);
        s.setZoomable(want.zoom);
        if (want.exploded) s.setExploded(true);
        if (want.heat) s.setHeat(true);
        if (want.pc && want.theme) s.setPC(want.pc, want.theme);
        if (want.selected) s.select(want.selected);
        if (want.marked) s.mark(want.marked);
        if (want.hovered) s.hover(want.hovered);
        if (want.drive != null) s.markDrive(want.drive);
        if (want.spin) s.setSpin(true);
        for (const f of watchers.keys()) watchers.set(f, s.watch(f) ?? null);
      } finally { handing = false; }
      real = s;
      // Arriving in a page that's already showing, the view fades in over the card rather than popping in.
      if (!el.closest(".stage-park")) sceneIn(el);
    } catch { /* no WebGL: every page reads fine without the picture */ }
    arrived();
  }
  // The code is fetched at once, while the page draws; the view is made once the page has painted.
  const ask = () => {
    if (asked) return;
    asked = true;
    const code = import("../scene");
    code.catch(() => { /* load() says so */ });
    afterPaint(() => void load(code));
  };
  // No page shows the view yet: fetch it once the window has nothing else to do, so it's there when one does.
  if ("requestIdleCallback" in window) window.requestIdleCallback(ask, { timeout: 3000 }); else setTimeout(ask, 1500);
  return { scene, ready, want: ask };
}

export function StageSlot({ id, interactive = true, zoom = true, spin = false }: { id: string; interactive?: boolean; zoom?: boolean; spin?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  // The stage moves in once and stays while the slot is on the page. Changing how it can be handled doesn't park it and
  // bring it back, which would size and frame it again and start the sway over from wherever it had got to.
  useLayoutEffect(() => {
    const s = getStage();
    s.want();
    ref.current!.appendChild(s.el);
    return () => { s.scene.setZoomable(true); s.scene.setSpin(false); s.el.style.pointerEvents = ""; s.park.appendChild(s.el); };
  }, []);
  useLayoutEffect(() => {
    const s = getStage();
    s.el.style.pointerEvents = interactive ? "" : "none";
    s.scene.setZoomable(zoom);
    // A stage that can't be handled for now, as while Customize moves Home's tiles around, holds its sway still and
    // picks it up again from where it stopped.
    s.scene.setSpin(spin && interactive);
  }, [interactive, zoom, spin]);
  return <div className="stage-slot" id={id} ref={ref} />;
}

/** Whether the 3D view has its list beside it: the stylesheet says so (pc.css, --beside), as it knows the page's width. */
export const isBeside = (el: Element) => getComputedStyle(el).getPropertyValue("--beside").trim() === "1";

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
