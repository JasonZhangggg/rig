// A 3D view's code arrives after the page around it has painted, so the view must come in without popping or flashing.

/** A view whose code took longer than this after its page asked for it came after the page had shown, so it fades in. */
export const LATE_MS = 100;

/** Runs f once the browser has painted the frame it's waiting on, so the page shows before heavy work starts. */
export function afterPaint(f: () => void) {
  if (typeof requestAnimationFrame !== "function") { setTimeout(f); return; }
  requestAnimationFrame(() => setTimeout(f));
}

/**
 * Fades a 3D view in over its card from the frame it first draws (styles/components.css, [data-scene-in]). Called right
 * after the view is made: its first frame is drawn on the next animation frame, ahead of this one, so the fade starts
 * on the frame the picture first shows. The mark comes off once it has run, so moving the view later never fades it again.
 */
export function sceneIn(el: HTMLElement) {
  if (typeof requestAnimationFrame !== "function") return;
  requestAnimationFrame(() => {
    el.dataset.sceneIn = "";
    const done = () => {
      clearTimeout(timer);
      el.removeEventListener("animationend", end);
      el.removeEventListener("animationcancel", end);
      delete el.dataset.sceneIn;
    };
    const end = (e: AnimationEvent) => { if (e.animationName === "scene-in") done(); };
    // With reduced motion there's no fade to end.
    const timer = setTimeout(done, 1000);
    el.addEventListener("animationend", end);
    el.addEventListener("animationcancel", end);
  });
}
