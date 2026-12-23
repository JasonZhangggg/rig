import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useKept } from "../nav";
import { isInert, useModal } from "./modal";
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

/**
 * The one way Rig shows more about something: a sheet from the right, over the page, which stays where it was. On a phone
 * it rises from the bottom. Escape, Close or a press on the dimmed page shuts it, and focus goes back to what opened it.
 * For detail only: a warning, a failed read or anything that needs doing stays on the page. It stays open while a change
 * card in it is at work (sheetHold.ts), or while its page says `busy`.
 */
export function DetailSheet({ title, line, actions, busy: pageBusy, onClose, children }: {
  title: string; /** Its state in one line, under the title. */ line?: ReactNode; /** Buttons that stay in view at its foot. */ actions?: ReactNode;
  busy?: boolean; onClose: () => void; children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null), fade = useScrollFade<HTMLDivElement>();
  const head = useRef<HTMLHeadingElement>(null);
  useModal(box, true);
  // The title takes focus, so a screen reader starts with what this is and the first Tab lands on its first control.
  useEffect(() => { head.current?.focus({ preventScroll: true }); }, []);
  const [holds, setHolds] = useState(0);
  const hold = useCallback(() => { setHolds((n) => n + 1); return () => setHolds((n) => n - 1); }, []);
  const busy = pageBusy || holds > 0;
  const shut = () => { if (!busy) onClose(); };
  // A button in it that went with the press ("Did you hear it?" once answered) leaves the keyboard on the page's body,
  // where the sheet's own Escape can't hear it.
  const latest = useRef(shut);
  latest.current = shut;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && document.activeElement === document.body && !isInert(box.current)) { e.preventDefault(); latest.current(); } };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  return createPortal(
    <div className="scrim detail-scrim" ref={box} onMouseDown={(e) => { if (e.target === e.currentTarget) shut(); }}
      onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); shut(); } }}>
      <div className="detail" tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="detail-h">
        <div className="detail-head">
          <div className="detail-title">
            <h2 id="detail-h" tabIndex={-1} ref={head}>{title}</h2>
            {line && <div className="detail-line">{line}</div>}
          </div>
          <button type="button" className="dpop-x" aria-label="Close" disabled={busy} onClick={shut}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 5.5 9 9M14.5 5.5l-9 9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        </div>
        <div className="detail-body" ref={fade}><SheetHold.Provider value={hold}>{children}</SheetHold.Provider></div>
        {actions && <div className="detail-foot">{actions}</div>}
      </div>
    </div>,
    document.body,
  );
}
