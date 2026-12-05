import type { ReactNode } from "react";

export const sectionAnchor = (id: string) => `settings-${id}`;

const chevron = <svg className="set-chev" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/** A section of Settings: its heading over its groups of rows, with a short line under the heading only where one helps. */
export function SettingsSection({ id, title, intro, children }: { id: string; title: string; intro?: string; children: ReactNode }) {
  const a = sectionAnchor(id);
  return (
    <section className="set-section" id={a} aria-labelledby={`${a}-h`}>
      <div className="set-head"><h2 id={`${a}-h`}>{title}</h2>{intro && <p className="set-intro">{intro}</p>}</div>
      <div className="set-body">{children}</div>
    </section>
  );
}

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

/** A rarely needed section, folded to one row until it's opened. */
export function FoldedSection({ id, title, intro, open, onToggle, children }: { id: string; title: string; intro?: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  const a = sectionAnchor(id);
  return (
    <section className="set-fold" id={a} aria-labelledby={`${a}-h`}>
      <h2>
        <button type="button" aria-expanded={open} aria-controls={`${a}-b`} onClick={onToggle}>
          <span className="set-fold-text"><span id={`${a}-h`} className="set-fold-title">{title}</span>{intro && <span className="set-intro">{intro}</span>}</span>
          {chevron}
        </button>
      </h2>
      {open && <div className="set-fold-body" id={`${a}-b`}>{children}</div>}
    </section>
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
export function SettingRow({ title, body, children, id }: { title: string; body?: ReactNode; children?: ReactNode; id?: string }) {
  return (
    <div className="set-row">
      <div className="set-text"><b id={id}>{title}</b>{body && <p className="muted">{body}</p>}</div>
      {children && <div className="set-control">{children}</div>}
    </div>
  );
}
