import { useEffect, useRef, useState } from "react";
import { arrowKeys, fitMenu, openedBy } from "../../components/modal";
import { MODES, modeLabel, modeLine, useComputer } from "../../computer";
import { useAi } from "../../ai/store";

const Tick = () => <svg className="mode-tick" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const Chevron = () => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 8l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/** Beside Send: how Rig acts in apps. Ask every time, Auto or Plan only, saved on this PC. */
export function ModePicker() {
  const { c, s } = useComputer();
  const claudeCode = useAi().state.mode === "claude-code";
  const [open, setOpen] = useState(false);
  const [how, setHow] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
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
  if (!c || !s) return null;
  const label = modeLabel(s.mode);
  const pick = (m: typeof s.mode) => { setOpen(false); btn.current?.focus(); void c.setMode(m); };
  return (
    <div className="mode-pick" ref={box}>
      <button ref={btn} type="button" className="mode-pick-btn" aria-label={`Mode: ${label}`} aria-haspopup="menu" aria-expanded={open}
        title="How Rig acts in apps" onClick={(e) => { setHow(openedBy(e)); setOpen(!open); }}>
        <span>{label}</span><Chevron />
      </button>
      {open && (
        <div className={`sh-menu up mode-menu${how}`} role="menu" aria-label="Mode" onKeyDown={arrowKeys("menuitem")}
          ref={(el) => { fitMenu(el); el?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus(); }}>
          {MODES.map((m) => (
            <button key={m.mode} type="button" role="menuitemradio" aria-checked={s.mode === m.mode} onClick={() => pick(m.mode)}>
              <span className="sh-text"><b>{m.label}</b><span className="muted">{modeLine(m.mode, claudeCode)}</span></span>{s.mode === m.mode && <Tick />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
