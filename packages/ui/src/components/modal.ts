import { pageZoom } from "../appearance";
import { useLayoutEffect, useState, type KeyboardEvent, type RefObject } from "react";

/** How wide the strip kept for the page's scrollbar is. The body ends at it; the window's own sizes don't tell. */
function stripWidth() {
  const page = document.body.getBoundingClientRect();
  return page.width ? Math.max(0, Math.round((window.innerWidth - page.right) / pageZoom())) : 0;
}

/** How many layers are open, so the page stays locked until the last one closes. */
let locks = 0;
/**
 * Holds the page still under a layer: the wheel, a swipe or PageDown over the scrim no longer scroll the page behind,
 * which stays where it was. The page's scrollbar gutter is kept (base.css), so nothing shifts sideways; `data-locked`
 * dims that gutter with the scrim, which stops short of it. `--strip`
 * is how wide it is, for a layer that reaches the window's edge.
 */
export function lockPage(): () => void {
  const root = document.documentElement;
  if (locks++ === 0) { root.style.setProperty("--strip", `${stripWidth()}px`); root.style.overflow = "hidden"; root.style.overscrollBehavior = "none"; root.dataset.locked = ""; }
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--locks === 0) { root.style.overflow = ""; root.style.overscrollBehavior = ""; delete root.dataset.locked; }
  };
}

/**
 * A layer leaving: once React has taken `el` out, a still copy of it stays where it was, marked `data-closing`, for
 * as long as the stylesheet animates it out, then goes. The copy is inert and hidden from screen readers, so focus,
 * Escape and the page behind are back at once; only the picture lingers. Where nothing animates it (motion turned
 * off, or no stylesheet) no copy is made. `parent` is where `el` was, as React may already have taken it out.
 */
function leave(el: HTMLElement, parent: Node | null, scrolled: Map<Element, number>) {
  if (typeof el.getAnimations !== "function" || !parent) return;
  // After React's commit and before the next frame is drawn: by then it's known whether `el` went.
  queueMicrotask(() => {
    // Still there: the layer only stopped being modal (the phone's menu), or React kept it.
    if (el.isConnected || !parent.isConnected) return;
    const ghost = el.cloneNode(true) as HTMLElement;
    // Scroll positions, by where each scrolled box sits under `el`, so the copy shows what was on screen.
    const paths = [...scrolled].filter(([box]) => el.contains(box)).map(([box, top]) => {
      const path: number[] = [];
      for (let at: Element = box; at !== el; at = at.parentElement!) path.unshift([...at.parentElement!.children].indexOf(at));
      return [path, top] as const;
    });
    // A copied canvas comes out blank: the manual's page is drawn onto it again.
    const canvases = el.querySelectorAll("canvas"), copies = ghost.querySelectorAll("canvas");
    ghost.inert = true;
    ghost.setAttribute("aria-hidden", "true");
    ghost.dataset.closing = "";
    for (const n of [ghost, ...ghost.querySelectorAll("[id]")]) n.removeAttribute("id");
    parent.appendChild(ghost);
    copies.forEach((c, i) => { try { c.getContext("2d")?.drawImage(canvases[i], 0, 0); } catch { /* a 3D canvas stays blank */ } });
    for (const [path, top] of paths) {
      let at: Element | undefined = ghost;
      for (const i of path) at = at?.children[i];
      if (at) at.scrollTop = top;
    }
    // What runs forever inside it, like the dots of a check still going, isn't what it waits for, and nor is what's
    // paused, like a toast's countdown held by the pointer on its Undo: neither ever ends, so the copy would never go.
    const going = ghost.getAnimations({ subtree: true })
      .filter((a) => a.playState !== "paused" && Number.isFinite(Number(a.effect?.getComputedTiming().endTime)));
    if (!going.length) { ghost.remove(); return; }
    void Promise.allSettled(going.map((a) => a.finished)).then(() => ghost.remove());
  });
}

/** Remembers how far each box inside `el` is scrolled, for its leaving copy. Returns what stops it. */
function watchScroll(el: HTMLElement, scrolled: Map<Element, number>) {
  const note = (e: Event) => { if (e.target instanceof Element) scrolled.set(e.target, e.target.scrollTop); };
  el.addEventListener("scroll", note, true);
  return () => el.removeEventListener("scroll", note, true);
}

/**
 * A toast or a notice that animates out when React takes it away: its stylesheet's `[data-closing]` rule says how.
 * Give it the element's ref; it follows the element as it changes.
 */
export function useLeave(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const parent = el.parentNode;
    return () => leave(el, parent, new Map());
  });
}

/**
 * The control a person last clicked or pressed a key on, outside anything inert: what opened a dialog, whether from the
 * page or from the dialog in front (Startup apps opens its review in its own place). Its autofocused
 * button takes focus while it renders, before useModal runs, and a click doesn't focus a button everywhere, so the
 * focused element alone can't say what opened it.
 */
let lastPressed: HTMLElement | null = null;
export const pressedLast = () => (lastPressed?.isConnected && !isInert(lastPressed) ? lastPressed : null);

/** Inside something inert: behind the dialog in front, so it takes no clicks, keys or focus. */
export function isInert(el: Element | null) {
  for (let at = el; at; at = at.parentElement) if ((at as HTMLElement).inert) return true;
  return false;
}
if (typeof document !== "undefined") {
  const note = (el: Element | null) => {
    const c = el?.closest<HTMLElement>("button, a[href], [role=button], [role=menuitem], [tabindex]");
    if (c && !isInert(c)) lastPressed = c;
  };
  document.addEventListener("click", (e) => note(e.target instanceof Element ? e.target : null), true);
  document.addEventListener("keydown", () => note(document.activeElement), true);
}

/**
 * The dialogs open now, the one in front last. Only that one is live: two that open together (the AI picker and the
 * graphics card question on a PC's first open) must not each make the other inert, and closing the front one hands
 * the page's inert over to the one behind instead of waking the page.
 */
const dialogs: HTMLElement[] = [];
let madeInert: HTMLElement[] = [];
/**
 * Closes the dialog in front, the way Escape does there, so one that's in the middle of a change stays. False with none
 * open.
 */
export function closeFront(): boolean {
  const front = dialogs[dialogs.length - 1];
  front?.dispatchEvent(new globalThis.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  return !!front;
}
function inertAllButFront() {
  madeInert.forEach((s) => { s.inert = false; });
  madeInert = [];
  const front = dialogs[dialogs.length - 1];
  // One dialog shows at a time, never one on another: what's behind the front one is out of sight (`data-behind`,
  // components.css) and back as it was when that closes. The one that took its place opens on the same dim (`data-over`).
  for (const d of dialogs) { if (d === front || d.contains(front)) delete d.dataset.behind; else d.dataset.behind = ""; }
  for (let el: HTMLElement | null = front ?? null; el && el !== document.body; el = el.parentElement) {
    for (const s of Array.from(el.parentElement?.children ?? [])) {
      if (s !== el && s instanceof HTMLElement && !s.inert && s.tagName !== "SCRIPT") { s.inert = true; madeInert.push(s); }
    }
  }
}

/**
 * While a dialog is open, everything outside it is inert, so Tab and a screen reader stay inside it, the page behind
 * holds still, and focus goes back to where it was when it closes. Answers whether it took another dialog's place, so
 * its way out can say Back.
 */
export function useModal(ref: RefObject<HTMLElement | null>, open: boolean, { instant = false } = {}): boolean {
  const [over, setOver] = useState(false);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!open || !box) return;
    const unlock = lockPage();
    // As it closes it fades out (leave, above), unless it's one that comes and goes at once, like Ctrl K.
    const parent = box.parentNode, scrolled = new Map<Element, number>();
    const unwatch = instant ? () => {} : watchScroll(box, scrolled);
    // Where focus goes back to. Not the page body, and not a control inside the dialog itself, which an autofocused button
    // already took before this runs (a dialog opened from Ctrl K, whose box is gone by then): with neither, the section
    // or the page's main area below takes it.
    const was = document.activeElement;
    const opener = was instanceof HTMLElement && was !== document.body && !box.contains(was) ? was : lastPressed;
    const back = opener && opener.isConnected && !box.contains(opener) ? opener : null;
    // Tab and Shift+Tab go round inside the dialog, rather than out to the browser past its last control.
    const wrap = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Tab" || !box.contains(document.activeElement)) return;
      const all = Array.from(box.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, [tabindex]:not([tabindex='-1'])"))
        .filter((el) => !(el as HTMLButtonElement).disabled && el.tabIndex >= 0 && !el.closest("[hidden], [inert]"));
      if (!all.length) return;
      const first = all[0], last = all[all.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    box.addEventListener("keydown", wrap);
    const took = dialogs.length > 0;
    setOver(took);
    if (took) box.dataset.over = "";
    dialogs.push(box);
    inertAllButFront();
    // If what opened it is gone when it closes (a finding that a fix just cleared), focus goes to the first control of the
    // section it was in, so it never falls to the page.
    const area = back?.closest<HTMLElement>("section, [role=region], [role=dialog]") ?? null;
    return () => {
      box.removeEventListener("keydown", wrap);
      unwatch();
      if (!instant) leave(box, parent, scrolled);
      unlock();
      dialogs.splice(dialogs.indexOf(box), 1);
      inertAllButFront();
      if (back?.isConnected) {
        back.focus({ preventScroll: true });
        if (document.activeElement === back) return;
      }
      // Another dialog closing in the same moment settles first, and lifts the inert it put on the page.
      queueMicrotask(() => {
        const now = document.activeElement;
        if (now && now !== document.body && now.isConnected) return;
        if (back?.isConnected) back.focus({ preventScroll: true });
        else if (area?.isConnected) area.querySelector<HTMLElement>("button:not([disabled]), a[href], [tabindex='0']")?.focus({ preventScroll: true });
        // Nothing left to go back to: the page's main area, so Tab carries on from the page instead of the top.
        if (document.activeElement === document.body) {
          const main = document.querySelector<HTMLElement>("main");
          if (main) { if (!main.hasAttribute("tabindex")) main.tabIndex = -1; main.focus({ preventScroll: true }); }
        }
      });
    };
  }, [ref, open, instant]);
  return over;
}

/**
 * Arrow keys for a menu, a tab list or a radio group: move focus to the next or previous item with the given role,
 * Home and End to the ends. Tabs and radios follow focus; a radio group takes either arrow direction and skips
 * radios that can't be picked.
 */
export function arrowKeys(role: "menuitem" | "tab" | "radio") {
  const nexts = role === "tab" ? ["ArrowRight"] : role === "radio" ? ["ArrowRight", "ArrowDown"] : ["ArrowDown"];
  const prevs = role === "tab" ? ["ArrowLeft"] : role === "radio" ? ["ArrowLeft", "ArrowUp"] : ["ArrowUp"];
  return (e: KeyboardEvent<HTMLElement>) => {
    // A menu's items include the ones that tick, like an order to sort by.
    const sel = role === "menuitem" ? '[role="menuitem"], [role="menuitemradio"]' : `[role="${role}"]`;
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(sel)).filter((el) => role !== "radio" || el.getAttribute("aria-disabled") !== "true");
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = nexts.includes(e.key) ? (at + 1) % items.length : prevs.includes(e.key) ? (at - 1 + items.length) % items.length : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : -1;
    if (to < 0 || !items.length) return;
    e.preventDefault();
    items[to].focus();
    if (role !== "menuitem") items[to].click();
  };
}

/**
 * Rows of words that pick one, with the picked one underlined: a part's tabs, a .seg set of choices, a page's views.
 * The underline is one line under the whole row that slides to the word picked next, rather than one per word that
 * blinks from word to word. Every such row gets it, wherever it's drawn: the page sets aria-selected, aria-pressed or
 * aria-current on the picked word as it always has, and this measures that word and puts the row's line under it
 * (`--ink-x`, `--ink-w`, `--ink-up` and `data-ink` on the row; the line itself is drawn in components.css). It slides for a click
 * or a tap; a pick made with the keys, a row's first drawing and a resize put it in place at once. A page's views are
 * drawn again as the page changes (Logs and its Games and Events), so the line slides on from where it was in the
 * last row of the same name.
 */
const INK_ROWS = ".tabs, .seg, .lg-views";
const PICKED = ':scope > :is([aria-selected="true"], [aria-pressed="true"], [aria-current="page"])';
const inkWas = new Map<string, [number, number, number]>();
let keyed = false;
/** Room left past a word a row scrolled to, so the next one shows. */
const INK_ROOM = 24;

function placeInk(row: HTMLElement, slide: boolean) {
  const on = row.querySelector<HTMLElement>(PICKED);
  if (!on) { delete row.dataset.ink; return; }
  // Not on screen (a closed panel): measured again when it shows, as its size changes then.
  if (!on.offsetWidth) return;
  // Already there: a resize that moved nothing leaves a slide that's under way alone.
  // How far above the row's last line the word is, in a row that wrapped onto two.
  const up = (row.lastElementChild as HTMLElement).offsetTop - on.offsetTop;
  if (row.dataset.ink !== undefined && row.style.getPropertyValue("--ink-x") === String(on.offsetLeft) && row.style.getPropertyValue("--ink-w") === String(on.offsetWidth) && row.style.getPropertyValue("--ink-up") === String(up)) return;
  const at = (x: number, w: number, above: number) => { row.style.setProperty("--ink-x", String(x)); row.style.setProperty("--ink-w", String(w)); row.style.setProperty("--ink-up", String(above)); };
  // A row that scrolls sideways (a phone's) brings the picked word into view, so the page you're on is never off its end.
  const past = on.offsetLeft + on.offsetWidth - (row.scrollLeft + row.clientWidth);
  if (past > 0) row.scrollLeft += past + INK_ROOM;
  else if (on.offsetLeft < row.scrollLeft) row.scrollLeft = on.offsetLeft - INK_ROOM;
  const name = row.tagName === "NAV" ? row.getAttribute("aria-label") : null;
  const was = name ? inkWas.get(name) : undefined;
  if (name) inkWas.set(name, [on.offsetLeft, on.offsetWidth, up]);
  if (row.dataset.ink === undefined && was && !keyed) {
    // A row drawn anew starts where the last one of its name left off, then slides.
    at(...was);
    row.dataset.ink = "";
    void getComputedStyle(row, "::after").transform;
    row.dataset.ink = "on";
  } else if (!slide || keyed || row.dataset.ink !== "on") {
    // In place at once, and from the next frame on, ready to slide.
    row.dataset.ink = "";
    at(on.offsetLeft, on.offsetWidth, up);
    requestAnimationFrame(() => { if (row.dataset.ink === "") row.dataset.ink = "on"; });
    return;
  }
  at(on.offsetLeft, on.offsetWidth, up);
}

if (typeof document !== "undefined" && typeof ResizeObserver !== "undefined" && typeof MutationObserver !== "undefined") {
  document.addEventListener("keydown", () => { keyed = true; }, true);
  document.addEventListener("pointerdown", () => { keyed = false; }, true);
  const rowOf = (el: Element) => (el.closest(INK_ROWS) as HTMLElement | null);
  // A row's size, or one of its words' (a font arriving, the window narrowing), puts the line in place again.
  const sized = new ResizeObserver((entries) => {
    const rows = new Set<HTMLElement>();
    for (const e of entries) { const row = e.target.matches(INK_ROWS) ? e.target as HTMLElement : rowOf(e.target); if (row) rows.add(row); }
    rows.forEach((row) => placeInk(row, false));
  });
  const watch = (row: HTMLElement) => { sized.observe(row); for (const c of Array.from(row.children)) sized.observe(c); };
  const forget = (row: Element) => { sized.unobserve(row); for (const c of Array.from(row.children)) sized.unobserve(c); };
  new MutationObserver((records) => {
    const picked = new Set<HTMLElement>(), added = new Set<HTMLElement>();
    for (const r of records) {
      if (r.type === "attributes") {
        const row = r.target.parentElement;
        if (row?.matches(INK_ROWS)) picked.add(row);
        continue;
      }
      const rows = (n: Node) => (n.nodeType === 1 ? [n as HTMLElement, ...Array.from((n as HTMLElement).querySelectorAll<HTMLElement>(INK_ROWS))].filter((e) => e.matches(INK_ROWS)) : []);
      Array.from(r.removedNodes).flatMap(rows).forEach(forget);
      Array.from(r.addedNodes).flatMap(rows).forEach((row) => added.add(row));
      if ((r.target as HTMLElement).matches?.(INK_ROWS)) added.add(r.target as HTMLElement);
    }
    added.forEach((row) => { if (row.isConnected) { watch(row); placeInk(row, false); } });
    picked.forEach((row) => { if (!added.has(row)) placeInk(row, true); });
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-selected", "aria-pressed", "aria-current"] });
}

/**
 * The class a menu takes for how it was opened: " instant" from the keyboard (Enter or Space make a click with no
 * pointer, so `detail` is 0), where it appears at once; nothing from a pointer, where it grows out of its button.
 */
export const openedBy = (e: { detail: number }) => (e.detail === 0 ? " instant" : "");

/** Focuses a menu's first item when it opens. */
export const focusFirstItem = (el: HTMLElement | null) => { el?.querySelector<HTMLElement>('[role="menuitem"]')?.focus(); };

/**
 * Keeps a menu that hangs from a button on the screen. It hangs from the button's right edge; when that runs it past
 * the left edge (a button at the left of a phone), it hangs from the button's left edge instead, and if it would then
 * run past the right edge it moves back in. Measured from layout, not the box, which is still scaled as it grows.
 */
export function fitMenu(el: HTMLElement | null) {
  const from = el?.offsetParent;
  if (!el || !from) return;
  const edge = 8;
  const z = pageZoom();
  const left = () => from.getBoundingClientRect().left / z + el.offsetLeft;
  if (left() >= edge) return;
  el.dataset.side = "start";
  const over = left() + el.offsetWidth - (window.innerWidth / z - edge), room = left() - edge;
  if (over > 0 && room > 0) el.style.marginLeft = `${-Math.min(over, room)}px`;
}

/** A menu that hangs from a button, as it opens: kept on the screen, with its first item focused. */
export const openMenu = (el: HTMLElement | null) => { fitMenu(el); focusFirstItem(el); };
