import { useCallback, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { closeFront } from "./components/modal";

/**
 * The app's history, one step per address ("#games", "#games/cyberpunk-2077", "#settings/ai"). Each step remembers
 * where the window was scrolled, what was pressed to leave it, and anything a page asked to keep (how far Events was
 * opened). Back, from the browser or from the app's own back links, goes one step and lands where the person was, with
 * the keyboard on what they pressed; a new step starts at its top. With a dialog open, Back closes that and stays.
 */
interface Mark { label: string }
interface Step { y: number; from?: Mark; kept: Record<string, unknown> }

const steps = new Map<string, Step>();
let key = "";
let hash = "";
/** A press just before an address changes is what the person left by. */
let pressed: { mark: Mark; at: number } | null = null;
/** Set when the address changed by Back or Forward, until the page has drawn and taken it. */
let back: { hash: string; y: number; from?: Mark } | null = null;
let started = false;
/** Set while the shell's jump to a new page's top hasn't been heard yet. */
let toTop = false;
/** True when the person's last press was a pointer's, not a key's. Motion follows a pointer; the keyboard never waits on it. */
let byPointer = false;

const uid = () => Math.random().toString(36).slice(2, 10);
const stepOf = (k: string) => { let s = steps.get(k); if (!s) { s = { y: 0, kept: {} }; steps.set(k, s); } return s; };
const stateOf = (): Record<string, unknown> => (history.state && typeof history.state === "object" ? history.state : {});

const focusable = "a[href], button, [role='button'], [role='link'], [role='tab'], [tabindex]:not([tabindex='-1']), summary";
const labelOf = (el: Element) => (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 120);

function onPress(e: Event) {
  if (e instanceof KeyboardEvent && e.key !== "Enter" && e.key !== " ") return;
  const el = e.target instanceof Element ? e.target.closest(focusable) : null;
  const label = el && labelOf(el);
  pressed = label ? { mark: { label }, at: Date.now() } : null;
}

function onHash() {
  const s = stateOf(), leaving = stepOf(key);
  if (location.hash === hash && (typeof s.rigKey !== "string" || s.rigKey === key)) return;
  if (typeof s.rigKey === "string") {
    // Back or Forward to a step already taken.
    key = s.rigKey;
    const to = stepOf(key);
    back = { hash: location.hash, y: to.y, from: to.from };
    // A browser that couldn't hold the step (onStep, below) has moved on: the dialog goes with the page it was over.
    closeFront();
  } else {
    // A new step: what was pressed to get here is kept on the step it left.
    if (pressed && Date.now() - pressed.at < 3000) leaving.from = pressed.mark;
    key = uid();
    history.replaceState({ ...s, rigKey: key, rigFrom: hash }, "");
    back = null;
  }
  pressed = null;
  hash = location.hash;
}

/** Back or Forward between two steps with one address (a part now, then its day): the browser changes no address then, so it's heard here. */
function onPop() {
  if (location.hash !== hash || stateOf().rigKey === key) return;
  onHash();
  for (const cb of [...onSame]) cb();
}
const onSame = new Set<() => void>();

/** The browser's own word that it's about to go somewhere (the Navigation API), where it has one. */
interface NavigateEvent extends Event { navigationType: string; destination: { url: string } }

/** Back or Forward to another address, with a dialog open: the dialog closes, as Escape would, and the page stays. */
function onStep(e: Event) {
  const { navigationType, destination } = e as NavigateEvent;
  if (navigationType === "traverse" && e.cancelable && destination.url !== location.href && closeFront()) e.preventDefault();
}

/** Starts keeping the app's history. Safe to call more than once. */
export function startNav() {
  if (started) return;
  started = true;
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  const s = stateOf();
  key = typeof s.rigKey === "string" ? s.rigKey : uid();
  if (s.rigKey !== key) history.replaceState({ ...s, rigKey: key }, "");
  hash = location.hash;
  // Heard before the page's own listeners, so the place is read before the next page draws.
  window.addEventListener("hashchange", onHash);
  window.addEventListener("popstate", onPop);
  (window as { navigation?: EventTarget }).navigation?.addEventListener("navigate", onStep);
  // Where each step was scrolled, as the person left it. The shell's own jump to a new page's top doesn't count: it
  // can land before the address changes.
  window.addEventListener("scroll", () => {
    if (toTop) { toTop = false; if (window.scrollY === 0) return; }
    stepOf(key).y = window.scrollY;
  }, { passive: true });
  document.addEventListener("click", onPress, true);
  document.addEventListener("keydown", onPress, true);
  window.addEventListener("pointerdown", () => { byPointer = true; }, true);
  window.addEventListener("keydown", () => { byPointer = false; }, true);
}

/** Whether the person's last press was with a mouse, pen or finger rather than a key. */
export const pointerLed = () => byPointer;

/**
 * Goes back one step to `to` ("games", "events"): the browser's Back when the step before is that address, so the
 * place and the press are restored and Forward still works; otherwise a new step to it.
 */
export function goBack(to: string) {
  const want = `#${to.replace(/^#/, "")}`;
  if (stateOf().rigFrom === want) history.back();
  else location.hash = want;
}

/** Changes the current address without a new step (a section Settings opened on by itself). */
export function replaceHash(to: string) {
  const want = `#${to.replace(/^#/, "")}`;
  if (location.hash === want) return;
  history.replaceState(history.state, "", want);
  hash = location.hash;
}

/** A new page starts at its top. */
export function pageTop() {
  toTop = window.scrollY !== 0;
  window.scrollTo(0, 0);
}

/** Taken once by the shell after a Back or Forward has drawn its page: where to scroll and what to focus. */
export function takeBack(): { y: number; from?: Mark } | null {
  const b = back;
  if (!b || b.hash !== location.hash) return null;
  back = null;
  return b;
}

/** A focusable element with the label the person pressed, outside any open dialog. */
function find(mark: Mark): HTMLElement | null {
  const main = document.getElementById("main");
  const scopes = [main, document.body].filter(Boolean) as HTMLElement[];
  for (const scope of scopes) {
    for (const el of Array.from(scope.querySelectorAll<HTMLElement>(focusable))) {
      if (el.closest('[aria-modal="true"]') || el.closest("[inert]")) continue;
      if (labelOf(el) === mark.label) return el;
    }
  }
  // A row whose figure has moved on since (a part's temperature) still starts with the same name.
  const start = mark.label.slice(0, 24);
  if (start.length < 4) return null;
  for (const scope of scopes) {
    for (const el of Array.from(scope.querySelectorAll<HTMLElement>(focusable))) {
      if (!el.closest('[aria-modal="true"]') && !el.closest("[inert]") && labelOf(el).startsWith(start)) return el;
    }
  }
  return null;
}

let stopRestore: (() => void) | null = null;
/**
 * Scrolls to `y` and puts the keyboard back on what was pressed, trying again for a moment while the page fills in
 * (charts and lists that load after the first draw). Anything the person does first wins.
 */
export function restore(y: number, from?: Mark, fallback?: () => void) {
  stopRestore?.();
  let tries = 0, focused = !from, live = true;
  const quit = () => { live = false; stop(); };
  const events = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
  const stop = () => { for (const e of events) window.removeEventListener(e, quit, true); stopRestore = null; };
  for (const e of events) window.addEventListener(e, quit, { capture: true, passive: true });
  stopRestore = quit;
  const step = () => {
    if (!live) return;
    if (tries === 0 || Math.abs(window.scrollY - y) >= 2) window.scrollTo(0, y);
    if (!focused && from) {
      const el = find(from);
      if (el) { el.focus({ preventScroll: true }); focused = true; }
    }
    const there = Math.abs(window.scrollY - y) < 2;
    if ((there && focused) || ++tries > 120) {
      if (!focused) fallback?.();
      stop();
      return;
    }
    requestAnimationFrame(step);
  };
  step();
}

/**
 * State a page keeps on its step of history, so Back to it finds it as it was left (how far a list was opened, what was
 * searched for, the row that was open). A new step starts from `initial`. Only for what shows more or less of a page: a
 * card that would change the PC starts again, as it reads the PC first.
 */
export function useKept<T>(name: string, initial: T | (() => T)): [T, (v: T | ((was: T) => T)) => void] {
  const [v, setV] = useState<T>(() => {
    const { kept } = stepOf(key);
    if (handed.has(name)) { kept[name] = handed.get(name); handed.delete(name); }
    return name in kept ? kept[name] as T : initial instanceof Function ? initial() : initial;
  });
  const put = useCallback((next: T | ((was: T) => T)) => {
    const { kept } = stepOf(key);
    setV((was) => { const to = next instanceof Function ? next(was) : next; kept[name] = to; return to; });
  }, [name]);
  return [v, put];
}

/** What a link hands to the page it opens, in place of that page's own start: which of two graphics chips it's about. */
const handed = new Map<string, unknown>();
export const handOn = (name: string, value: unknown) => { handed.set(name, value); };

/**
 * What stays picked while a page's parts change under it (the time on Performance): carried from one step to the next, and
 * on Back what it was on that step. `initial` is for a page come to from elsewhere.
 */
export function useCarried<T>(name: string, initial: () => T): [T, (v: T) => void] {
  const { kept } = stepOf(useStep()), last = useRef<{ v: T } | null>(null), [, draw] = useReducer((n: number) => n + 1, 0);
  if (!(name in kept)) kept[name] = last.current ? last.current.v : initial();
  const v = kept[name] as T;
  last.current = { v };
  return [v, useCallback((next: T) => { stepOf(key).kept[name] = next; draw(); }, [name])];
}

const onStepChange = (cb: () => void) => { window.addEventListener("hashchange", cb); onSame.add(cb); return () => { window.removeEventListener("hashchange", cb); onSame.delete(cb); }; };
/**
 * The step of history the app is on, as a key. For something drawn over every page that keeps state on the step
 * (useKept): the address itself changes a moment before its step does, so a key made of the address would read the
 * step being left.
 */
export const useStep = () => useSyncExternalStore(onStepChange, () => key);

/** A part's open tab, kept on the step of that part's address. Nothing is kept or found while the address is another's. */
export const keepTab = (part: string, tab: string) => { if (hash === `#pc/${part}` && location.hash === hash) stepOf(key).kept.tab = tab; };
export const keptTab = (part: string) => (hash === `#pc/${part}` ? stepOf(key).kept.tab as string | undefined : undefined);
