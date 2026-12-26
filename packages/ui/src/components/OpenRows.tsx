// The rows every page is built from: one white card, a line for each thing, and the rest a press away in the side sheet
// (DetailSheet.tsx). A dot only on what needs a look. The styles are the Devices tab's (styles/pages/devices.css).

import type { ReactNode } from "react";
import { Chevron } from "../pages/devices/parts";
import { menuOn, RowMenu, type MenuEntry } from "./Menu";

/** One row. With `onOpen` the whole row opens it (`row-whole` and `row-opener`, styles/rows.css); `action` is a button of its own on it. */
export function OpenRow({ title, line, look, bad, state, icon, onOpen, goes, says, menu, action, card }: {
  title: ReactNode; line?: ReactNode;
  /** It needs a look: the row leads with a dot, red when it's a problem now. */
  look?: boolean; bad?: boolean;
  /** Its state in a word or two, at the end. */
  state?: ReactNode; icon?: ReactNode; onOpen?: () => void; /** It goes to a page rather than opening a sheet. */ goes?: boolean;
  /** What opening it does, for a screen reader, when it's more than "open". */
  says?: string;
  /** What a right click on it lists: its name, and its items. */
  menu?: [name: string, items: () => readonly MenuEntry[]];
  action?: ReactNode;
  /** What's open under the row: a running test, or a change's card. */
  card?: ReactNode;
}) {
  const text = (
    <>
      {(look || bad) && <i className={bad ? "dv-dot is-bad" : "dv-dot"} role="img" aria-label="Needs a look:" />}
      {icon}
      <span className="dv-find-text"><b>{title}</b>{line && <span>{line}</span>}</span>
      {state && <span className="dv-state">{state}</span>}
      {says && onOpen && <span className="sr-only">{says}</span>}
    </>
  );
  return (
    <li className={onOpen && "row-whole"} {...(menu && menuOn(...menu))}>
      {onOpen ? <button type="button" className="dv-find row-opener" aria-haspopup={goes ? undefined : "dialog"} onClick={onOpen}>{text}</button> : <div className="dv-find">{text}</div>}
      {action}
      {menu && <RowMenu label={menu[0]} items={menu[1]} />}
      {onOpen && <Chevron />}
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
