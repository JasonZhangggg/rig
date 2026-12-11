import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./common";
import { arrowKeys, openedBy, openMenu } from "./modal";
import { useHint } from "./Tip";

/** An item: its words, what it does, `danger` for one that removes something, and an optional 16px icon path on a 20px grid. */
export interface MoreItem { label: string; run: () => void; danger?: boolean; icon?: string }

const Dots = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="4.5" cy="10" r="1.5" /><circle cx="10" cy="10" r="1.5" /><circle cx="15.5" cy="10" r="1.5" /></svg>
);

/**
 * A three-dots button with a short menu of the things people do less often, like replacing or removing.
 * A click outside or Escape closes it; Escape is used up here, so the page under it stays as it was.
 */
export function MoreMenu({ label, items, children }: { label: string; items: MoreItem[]; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const [how, setHow] = useState("");
  const hint = useHint();
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      setOpen(false);
      btn.current?.focus();
    };
    document.addEventListener("click", click);
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("click", click); document.removeEventListener("keydown", key, true); };
  }, [open]);
  return (
    <div className="more" ref={box}>
      <button ref={btn} type="button" className="more-btn" aria-label={label} aria-haspopup="menu" aria-expanded={open} {...hint.on(label)} onClick={(e) => { setHow(openedBy(e)); setOpen(!open); }}><Dots /></button>
      {!open && hint.node}
      {open && (
        <div className={`sh-menu more-menu${how}`} role="menu" aria-label={label} ref={openMenu} onKeyDown={arrowKeys("menuitem")}>
          {items.map((it) => (
            <button key={it.label} type="button" role="menuitem" className={it.danger ? "is-danger" : undefined} onClick={() => { setOpen(false); it.run(); }}>
              {it.icon && <span className="sh-ico"><Icon d={it.icon} /></span>}
              <span className="sh-text">{it.label}</span>
            </button>
          ))}
        </div>
      )}
      {children}
    </div>
  );
}
