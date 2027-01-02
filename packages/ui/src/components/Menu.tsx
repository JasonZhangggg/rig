// The menu a right click opens, on anything in Rig (docs/clicks.md): everything a person can do with what's under the
// pointer. One menu at a time, drawn once by Shell (`<Menus />`), so a row only says what's in it: `{...menuOn(...)}` for the
// right click, the menu key and Shift+F10, and <RowMenu> for the same items behind a ⋯ button.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { pageZoom } from "../appearance";
import { useHint } from "./Tip";

export interface MenuItem {
  label: string;
  run?: () => void;
  /** Can lose something: red, and kept last. */
  danger?: boolean;
  /** Why it can't be used now. It stays in the menu, greyed, and says so. */
  off?: string;
  /** What it's set to, or its key: at the right, quiet. */
  note?: string;
  /** One of several, or a switch: ticked when it's the one. */
  on?: boolean;
  /** Opens beside it. */
  more?: MenuEntry[];
  /** One of several that can each be ticked: the menu stays open for the next one, drawn from its items again. */
  stay?: boolean;
}
/** `null` is left out, so a list can say `can && {…}`; "line" parts one group from the next. */
export type MenuEntry = MenuItem | "line" | "" | null | undefined | false;

interface Open { label: string; items: MenuEntry[]; x: number; y: number; /** Opened from the keyboard: it starts on its first item. */ keys: boolean; from: HTMLElement | null; /** The items as they are now, for a menu that stays open. */ again?: () => readonly MenuEntry[] }
let open: Open | null = null;
const heard = new Set<() => void>();
const say = (next: Open | null) => { open = next; heard.forEach((f) => f()); };
const listen = (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; };

/** The items as drawn: no empty ones, and no line at an end or beside another. */
export function tidy(items: readonly MenuEntry[]): (MenuItem | "line")[] {
  const kept: (MenuItem | "line")[] = [];
  for (const i of items) if (i && (i !== "line" || (kept.length && kept[kept.length - 1] !== "line"))) kept.push(i);
  if (kept[kept.length - 1] === "line") kept.pop();
  return kept;
}

export function closeMenu(refocus = false) {
  const from = open?.from;
  if (!open) return;
  say(null);
  if (refocus && from?.isConnected) from.focus({ preventScroll: true });
}

const field = (t: EventTarget | null) => t instanceof Element && !!t.closest("input, textarea, [contenteditable]:not([contenteditable='false'])");
/** Words picked inside what was pressed: they come first, since copying them is what the press is for. */
const picked = (inside: Element) => { const s = window.getSelection(), text = String(s ?? "").trim(); return text && s?.anchorNode && inside.contains(s.anchorNode) ? text : ""; };
export const copy = (text: string) => { void navigator.clipboard?.writeText(text).catch(() => {}); };

/** What a thing answers a right click with. The innermost thing under the pointer wins, and a text field keeps its own. */
export function menuOn(label: string, items: () => readonly MenuEntry[]) {
  return {
    onContextMenu: (e: MouseEvent<Element>) => {
      if (e.defaultPrevented || field(e.target)) return;
      const list = [...items()], text = picked(e.currentTarget);
      if (text) list.unshift({ label: "Copy the selected text", run: () => copy(text) }, "line");
      if (!tidy(list).length) return;
      e.preventDefault();
      // The menu key and Shift+F10 open it under what has the keyboard, not at the pointer.
      const keys = e.button !== 2, z = pageZoom(), active = document.activeElement instanceof HTMLElement && e.currentTarget.contains(document.activeElement) ? document.activeElement : null, at = (active ?? e.currentTarget).getBoundingClientRect();
      say({ label, items: list, again: items, keys, from: active, x: (keys ? at.left + 12 : e.clientX) / z, y: (keys ? at.bottom + 2 : e.clientY) / z });
    },
  };
}

/** A button that opens a menu under it: a choice with what it's set to now, or the columns of a table. */
export function MenuButton({ label, items, className, tabIndex, children }: { /** What the menu is about, heard with it. */ label: string; items: () => readonly MenuEntry[]; className?: string; tabIndex?: number; children: ReactNode }) {
  const at = useSyncExternalStore(listen, () => open), btn = useRef<HTMLButtonElement>(null), mine = !!at && at.from === btn.current;
  return (
    <button ref={btn} type="button" className={className} tabIndex={tabIndex} aria-label={label} aria-haspopup="menu" aria-expanded={mine} onClick={(e) => {
      e.stopPropagation();
      if (mine) { closeMenu(); return; }
      const r = e.currentTarget.getBoundingClientRect(), z = pageZoom();
      say({ label, items: [...items()], again: items, keys: e.detail === 0, from: e.currentTarget, x: r.left / z, y: (r.bottom + 4) / z });
    }}>{children}</button>
  );
}

/** The same menu behind a ⋯ button, for anyone who doesn't right click. It shows on the row's hover and focus, and always on a touch screen. */
export function RowMenu({ label, items, className, tabIndex }: { label: string; items: () => readonly MenuEntry[]; className?: string; tabIndex?: number }) {
  const hint = useHint(), at = useSyncExternalStore(listen, () => open);
  return (
    <span className="row-menu-at" {...hint.on("More")}>
      <MenuButton label={`More for ${label}`} items={items} tabIndex={tabIndex} className={`more-btn row-menu${className ? ` ${className}` : ""}`}><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="4.5" cy="10" r="1.5" /><circle cx="10" cy="10" r="1.5" /><circle cx="15.5" cy="10" r="1.5" /></svg></MenuButton>
      {!at && hint.node}
    </span>
  );
}

/** Where the one open menu is drawn. */
export function Menus() {
  const at = useSyncExternalStore(listen, () => open);
  useEffect(() => {
    if (!at) return;
    const away = (e: Event) => { if (!(e.target instanceof Element && e.target.closest(".cx-menu")) && !(at.from && e.target instanceof Node && at.from.contains(e.target))) closeMenu(); };
    const gone = () => closeMenu();
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("scroll", away, true);
    window.addEventListener("blur", gone);
    window.addEventListener("resize", gone);
    return () => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("scroll", away, true); window.removeEventListener("blur", gone); window.removeEventListener("resize", gone); };
  }, [at]);
  return at ? createPortal(<List key={`${at.x},${at.y}`} {...at} close={closeMenu} />, document.body) : null;
}

const HOVER_MS = 140;
function List({ label, items, x, y, keys, close, back, width = 0 }: Pick<Open, "label" | "items" | "x" | "y" | "keys"> & { close: (refocus?: boolean) => void; /** Beside its own item: back to it. */ back?: () => void; /** How wide the menu it opened from is, to open on its other side. */ width?: number }) {
  const box = useRef<HTMLDivElement>(null), [sub, setSub] = useState<{ i: number; x: number; y: number; w: number; keys: boolean } | null>(null), wait = useRef<number>(), rows = tidy(items), ticks = rows.some((r) => r !== "line" && r.on !== undefined);
  // Kept on the screen: moved in from an edge, and a menu beside another goes to its other side.
  useLayoutEffect(() => {
    const el = box.current!, z = pageZoom(), w = document.documentElement.clientWidth / z || innerWidth / z, h = innerHeight / z, edge = 6;
    const left = x + el.offsetWidth + edge > w ? (back ? x - width - el.offsetWidth : w - el.offsetWidth - edge) : x;
    el.style.left = `${Math.max(edge, left)}px`;
    el.style.top = `${Math.max(edge, Math.min(y, h - el.offsetHeight - edge))}px`;
    if (keys) el.querySelector<HTMLElement>("[role^=menuitem]")?.focus(); else el.focus({ preventScroll: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(wait.current), []);
  const beside = (i: number, el: HTMLElement, by: boolean) => { const r = el.getBoundingClientRect(), z = pageZoom(), m = box.current!; setSub({ i, x: r.right / z + 3, y: r.top / z - 5, w: m.offsetWidth + 2, keys: by }); };
  const press = (e: KeyboardEvent) => {
    if ((e.target as Element).closest(".cx-menu") !== box.current) return;
    const all = [...box.current!.querySelectorAll<HTMLElement>(":scope > [role^=menuitem]")], at = all.indexOf(document.activeElement as HTMLElement), n = all.length;
    const to = e.key === "ArrowDown" ? (at + 1) % n : e.key === "ArrowUp" ? (at <= 0 ? n - 1 : at - 1) : e.key === "Home" ? 0 : e.key === "End" ? n - 1
      : e.key.length === 1 && e.key !== " " ? [...all.keys()].map((k) => (at + 1 + k) % n).find((k) => all[k].textContent!.toLowerCase().startsWith(e.key.toLowerCase())) ?? -1 : -1;
    if (to >= 0) all[to].focus();
    else if (e.key === "ArrowRight" && at >= 0 && all[at].getAttribute("aria-haspopup")) beside(Number(all[at].dataset.i), all[at], true);
    else if ((e.key === "ArrowLeft" || e.key === "Escape") && back) back();
    else if (e.key === "Escape" || e.key === "Tab") close(true);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div ref={box} className={`sh-menu cx-menu${keys ? " instant" : ""}${ticks ? " has-ticks" : ""}`} role="menu" aria-label={label} tabIndex={-1} onKeyDown={press} onContextMenu={(e) => e.preventDefault()}>
      {rows.map((r, i): ReactNode => r === "line" ? <hr key={i} /> : (
        <button key={i} data-i={i} type="button" role={r.on === undefined ? "menuitem" : r.stay ? "menuitemcheckbox" : "menuitemradio"} aria-checked={r.on} aria-disabled={r.off ? true : undefined} aria-haspopup={r.more && "menu"} aria-expanded={r.more && sub?.i === i} tabIndex={-1} className={r.danger ? "is-danger" : undefined}
          onPointerEnter={(e) => { clearTimeout(wait.current); const el = e.currentTarget; if (e.pointerType === "mouse") wait.current = window.setTimeout(() => (r.more && !r.off ? sub?.i !== i && beside(i, el, false) : setSub(null)), HOVER_MS); }}
          onClick={(e) => { if (r.off) return; if (r.more) { beside(i, e.currentTarget, e.detail === 0); return; } if (!r.stay) close(true); r.run?.(); if (r.stay && open?.again) say({ ...open, items: [...open.again()] }); }}>
          {ticks && <svg className="cx-tick" viewBox="0 0 16 16" aria-hidden="true">{r.on && <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />}</svg>}
          <span className="sh-text">{r.label}{r.off && <small>{r.off}</small>}</span>
          {r.note && <span className="cx-note">{r.note}</span>}
          {r.more && <svg className="cx-go" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 4 4 4-4 4" /></svg>}
        </button>
      ))}
      {sub && rows[sub.i] !== "line" && createPortal(<List key={sub.i} label={(rows[sub.i] as MenuItem).label} items={(rows[sub.i] as MenuItem).more!} x={sub.x} y={sub.y} width={sub.w} keys={sub.keys} close={close} back={() => { const i = sub.i; setSub(null); box.current?.querySelector<HTMLElement>(`[data-i="${i}"]`)?.focus(); }} />, document.body)}
    </div>
  );
}
