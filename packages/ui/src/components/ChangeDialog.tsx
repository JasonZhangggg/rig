// A change in a dialog of its own, over the page. The Windows settings page opens a setting's change in it, and
// Changes opens Redo in it, so a change made again is read and approved like the first time.

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Close } from "./common";
import { useModal } from "./modal";

/**
 * A change in a dialog of its own, over the page: its title, one line about it, then the change. Tab stays inside,
 * Escape or Close puts it away, and focus goes back to the button that opened it. It's drawn over the app, not inside
 * the page that opened it: the page is a container (styles/shell.css), and some browsers fix what's in one to it.
 */
export function ChangeDialog({ label, title, sub, onClose, children }: { label: string; title: string; sub?: ReactNode; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const id = useId();
  useModal(box, true);
  // Focus starts on the dialog itself, so a screen reader reads its heading first and no button looks picked.
  useEffect(() => { sheet.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); onClose(); } };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  return createPortal(
    <div className="scrim" ref={box} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={sheet} tabIndex={-1} className="sheet ws-sheet" role="dialog" aria-modal="true" aria-labelledby={`${id}h`} aria-describedby={sub ? `${id}p` : undefined}>
        <div className="sheet-head ws-sheet-head">
          <span className="label">{label}</span>
          <h2 id={`${id}h`} className="plain-h">{title}</h2>
          {sub && <p id={`${id}p`} className="muted">{sub}</p>}
          <button type="button" className="btn ghost sm ws-x" aria-label="Close" onClick={onClose}><Close size={16} /></button>
        </div>
        <div className="ws-sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
