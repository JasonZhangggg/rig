import type { ReactNode } from "react";

export const sectionAnchor = (id: string) => `settings-${id}`;

const chevron = <svg className="set-chev" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/**
 * Rows that belong together, in one bordered box with a hairline between them. A small label over the box names it
 * when a section has more than one; `danger` is for the box at the bottom whose action can't be undone.
 */
export function SettingsGroup({ label, danger, children }: { label?: string; danger?: boolean; children: ReactNode }) {
  return (
    <div className={`set-group-wrap${danger ? " danger" : ""}`}>
      {label && <h3 className="set-group-label">{label}</h3>}
      <div className="set-group">{children}</div>
    </div>
  );
}

/** A switch-like row that shows or hides more settings below it. */
export function MoreToggle({ id, title, summary, open, onToggle }: { id: string; title: string; summary: string; open: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="set-more-btn" aria-expanded={open} aria-controls={id} onClick={onToggle}>
      <span className="set-text"><b>{title}</b><span className="muted">{summary}</span></span>
      {chevron}
    </button>
  );
}

/** One setting: what it is on the left, its control on the right. */
export function SettingRow({ title, body, hint, children, id }: { title: string; body?: ReactNode; hint?: string; children?: ReactNode; id?: string }) {
  return (
    <div className="set-row">
      <div className="set-text"><b id={id} title={hint}>{title}</b>{body && <p className="muted">{body}</p>}</div>
      {children && <div className="set-control">{children}</div>}
    </div>
  );
}
