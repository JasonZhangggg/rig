// The rows every page is built from: one white card, a line for each thing, and the rest a press away in the side sheet
// (DetailSheet.tsx). A dot only on what needs a look. The styles are the Devices tab's (styles/pages/devices.css).

import type { ReactNode } from "react";
import { Chevron } from "../pages/devices/parts";

/** One row. With `onOpen` the words are the button that opens its sheet; `action` is a button of its own beside them. */
export function OpenRow({ title, line, look, bad, state, icon, onOpen, action, card }: {
  title: ReactNode; line?: ReactNode;
  /** It needs a look: the row leads with a dot, red when it's a problem now. */
  look?: boolean; bad?: boolean;
  /** Its state in a word or two, at the end. */
  state?: ReactNode; icon?: ReactNode; onOpen?: () => void; action?: ReactNode;
  /** What's open under the row: a running test, or a change's card. */
  card?: ReactNode;
}) {
  const text = (
    <>
      {(look || bad) && <i className={bad ? "dv-dot is-bad" : "dv-dot"} role="img" aria-label="Needs a look:" />}
      {icon}
      <span className="dv-find-text"><b>{title}</b>{line && <span>{line}</span>}</span>
      {state && <span className="dv-state">{state}</span>}
      {onOpen && <Chevron />}
    </>
  );
  return (
    <li>
      {onOpen ? <button type="button" className="dv-find" aria-haspopup="dialog" onClick={onOpen}>{text}</button> : <div className="dv-find">{text}</div>}
      {action}
      {card && <div className="or-card">{card}</div>}
    </li>
  );
}

/** A white card of rows, with its name over them when the page has more than one. */
export function RowCard({ id, title, note, label, children }: { id?: string; title?: ReactNode; /** At the name's right end. */ note?: ReactNode; label?: string; children: ReactNode }) {
  return (
    <section className="dv-card rows-card" aria-labelledby={title ? id : undefined} aria-label={title ? undefined : label}>
      {title && <div className="or-head"><h3 id={id}>{title}</h3>{note}</div>}
      {children}
    </section>
  );
}

export const OpenRows = ({ label, children }: { label: string; children: ReactNode }) => <ul className="dv-found" aria-label={label}>{children}</ul>;
