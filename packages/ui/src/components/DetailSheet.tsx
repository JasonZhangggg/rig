import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useKept } from "../nav";
import { useModal } from "./modal";
import { useScrollFade } from "./scrollFade";
import { SheetHold } from "./sheetHold";

/** A detail another page asked for, held until the page that has it is drawn. */
let asked: { page: string; id: string } | null = null;
const wants = new Set<() => void>();

/** Opens one of a page's details from anywhere: a finding on Home, Ctrl K, an event. The page itself is gone to as usual. */
export function openDetail(page: string, id: string) {
  asked = { page, id };
  wants.forEach((tell) => tell());
}

/**
 * Which of a page's details is open, by its id, or null. Kept on the page's step of history, so Back to the page finds
 * the detail open as it was left. One at a time.
 */
export function useDetail(page: string): [string | null, (id: string | null) => void] {
  const [open, setOpen] = useKept<string | null>(`detail:${page}`, null);
  useEffect(() => {
    const take = () => { if (asked?.page === page) { const { id } = asked; asked = null; setOpen(id); } };
    take();
    wants.add(take);
    return () => { wants.delete(take); };
  }, [page, setOpen]);
  return [open, useCallback((id) => setOpen(id), [setOpen])];
}

/** Tells a page that one of these details was asked for and nothing on it takes it: it has to show more of itself first. */
export function useAsked(pages: readonly string[], onAsk: () => void) {
  const key = pages.join();
  useEffect(() => {
    const look = () => { if (asked && key.split(",").includes(asked.page)) onAsk(); };
    look();
    wants.add(look);
    return () => { wants.delete(look); };
  });
}

/** The sheets' places for a question Rig can't go on without, the front one last: what's behind a sheet takes no press. */
let places: HTMLElement[] = [];
const moved = new Set<() => void>();
const followPlaces = (f: () => void) => { moved.add(f); return () => { moved.delete(f); }; };
const setPlaces = (next: HTMLElement[]) => { places = next; moved.forEach((f) => f()); };
/** Where the open sheet shows Rig's questions (Waiting.tsx), or null with no sheet open. */
export const useSheetPlace = () => useSyncExternalStore(followPlaces, () => places[places.length - 1] ?? null, () => null);

/** How long after opening its first content may still be arriving, so it's centered again rather than held by its top. */
const ARRIVING = 500;

/**
 * Where the pop-up's top is: centered when it opens, then held, so a part of it that opens or a value that takes another
 * line pushes down only what's under it. It's centered again when it no longer fits from there, or the window changes.
 */
function useSteadyTop(scrim: RefObject<HTMLDivElement>) {
  useLayoutEffect(() => {
    const over = scrim.current!, card = over.querySelector<HTMLElement>(".detail")!, opened = performance.now();
    let top: number | null = null, room = 0;
    const settle = () => {
      const h = card.offsetHeight, now = over.clientHeight;
      if (!h) return;
      if (top === null || now !== room || performance.now() - opened < ARRIVING || top + h > now * 0.91) top = Math.max(0, Math.round((now - h) / 2));
      room = now;
      over.style.setProperty("--detail-top", `${top}px`);
    };
    settle();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(settle);
    ro.observe(card); ro.observe(over);
    return () => ro.disconnect();
  }, [scrim]);
}

/**
 * The one way Rig shows more about something: a pop-up in the center of the window, over the page, which stays where it
 * was. It's as tall as what's in it, up to most of the window, and `wide` for a table of many columns. On a phone it
 * rises from the bottom. Escape, Close or a press on the dimmed page shuts it, and focus goes back to what opened it.
 * For detail only: a warning, a failed read or anything that needs doing stays on the page. It stays open while a change
 * card in it is at work (sheetHold.ts), or while its page says `busy`.
 */
export function DetailSheet({ title, line, actions, wide, busy: pageBusy, onClose, children }: {
  title: string; /** Its state in one line, under the title. */ line?: ReactNode; /** Buttons that stay in view at its foot. */ actions?: ReactNode;
  /** What's in it is a table too wide for the usual size. */ wide?: boolean; busy?: boolean; onClose: () => void; children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null), fade = useScrollFade<HTMLDivElement>();
  const head = useRef<HTMLHeadingElement>(null);
  const over = useModal(box, true);
  useSteadyTop(box);
  const place = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = place.current!;
    setPlaces([...places, el]);
    return () => setPlaces(places.filter((p) => p !== el));
  }, []);
  // The title takes focus, so a screen reader starts with what this is and the first Tab lands on its first control.
  useEffect(() => { head.current?.focus({ preventScroll: true }); }, []);
  const [holds, setHolds] = useState(0);
  const hold = useCallback(() => { setHolds((n) => n + 1); return () => setHolds((n) => n - 1); }, []);
  const busy = pageBusy || holds > 0;
  const shut = () => { if (!busy) onClose(); };
  // Heard on the page, not only inside: a button that goes dead as it's pressed (Applying…) drops the keyboard out of the
  // sheet. Not while a dialog opened from it is in front, which takes its own Escape.
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && !box.current?.inert) { e.preventDefault(); shut(); } };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });
  return createPortal(
    <div className="scrim detail-scrim" ref={box} // The second press of a double click lands here when the first one opened this, and never undoes it.
      onMouseDown={(e) => { if (e.target === e.currentTarget && e.detail < 2) shut(); }}>
      <div className={`detail${wide ? " is-wide" : ""}`} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="detail-h">
        <div className="detail-head">
          {/* In another sheet's place: the way back to it, where Windows' Settings has one. */}
          {over && <button type="button" className="dpop-x detail-back" aria-label="Back" disabled={busy} onClick={shut}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg></button>}
          <div className="detail-title">
            <h2 id="detail-h" tabIndex={-1} ref={head}>{title}</h2>
            {line && <div className="detail-line">{line}</div>}
          </div>
          {!over && <button type="button" className="dpop-x" aria-label="Close" disabled={busy} onClick={shut}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 5.5 9 9M14.5 5.5l-9 9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg></button>}
        </div>
        <div className="detail-body" ref={fade}><SheetHold.Provider value={hold}>{children}</SheetHold.Provider></div>
        <div className="detail-waits" ref={place} />
        {actions && <div className="detail-foot">{actions}</div>}
      </div>
    </div>,
    document.body,
  );
}
