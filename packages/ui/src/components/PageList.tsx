// What a page is made of: its headline over one white card of rows, and quiet tiles for the rest. A row or a tile is
// itself the button: it opens its sheet (DetailSheet) or its own page. Its state is in words at the end of the line,
// with a dot only when it needs a look. The look is Safety's (styles/pages/security.css) and rows here are list.css.

import type { ReactNode } from "react";
import { menuOn, RowMenu, type MenuEntry } from "./Menu";

const Chevron = () => <svg className="lr-chev" viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/** A part of a page: its title, what goes at the title's right end, and its card. */
export function PageSection({ id, title, line, end, children }: { id: string; title: ReactNode; /** One line under the title, only for what the rows don't say. */ line?: ReactNode; end?: ReactNode; children: ReactNode }) {
  return (
    <section className="lr-sec" aria-labelledby={id}>
      <div className="lr-top"><h2 id={id} className="mt-h">{title}</h2>{end}</div>
      {line && <p className="lr-line">{line}</p>}
      {children}
    </section>
  );
}

export function PageRows({ label, children }: { label: string; children: ReactNode }) {
  return <ul className="lr-rows" aria-label={label}>{children}</ul>;
}

export interface PageRowProps {
  title: ReactNode;
  /** The one grey line under it. It's cut at the row's end, so the sheet says it in full. */
  line?: ReactNode;
  /** Its state, in a word or two, before the chevron. */
  end?: ReactNode;
  /** The state is only how Windows comes, or nothing to do. */
  quiet?: boolean;
  look?: boolean;
  /** Opens it. Without one it's a plain row. */
  onOpen?: () => void;
  /** It goes to a page rather than opening a sheet. */
  goes?: boolean;
  /** One button of its own beside it, like Undo. */
  action?: ReactNode;
  /** What a right click on it lists: its name, and its items. */
  menu?: [name: string, items: () => readonly MenuEntry[]];
  /** The line may take as many lines as it needs. */
  wrap?: boolean;
  /** After the title, for the one thing that's out of the ordinary. */
  tag?: ReactNode;
  /** It just arrived in a list that's on screen, so it's lit for a moment. */
  fresh?: boolean;
}

export function PageRow({ title, line, end, quiet, look, onOpen, goes, action, menu, wrap, tag, fresh }: PageRowProps) {
  const words = (
    <>
      <span className="lr-what">
        <b>{look && <i className="sf-dot" role="img" aria-label="Needs a look:" />}{title}{tag}</b>
        {line != null && line !== "" && <span className={wrap ? undefined : "lr-cut"}>{line}</span>}
      </span>
      {end != null && <span className={quiet ? "lr-end is-quiet" : "lr-end"}>{end}</span>}
    </>
  );
  return (
    <li className={[onOpen && "row-whole", fresh && "row-new"].filter(Boolean).join(" ") || undefined} {...(menu && menuOn(...menu))}>
      {onOpen ? <button type="button" className="lr-row row-opener" aria-haspopup={goes ? undefined : "dialog"} onClick={onOpen}>{words}</button> : <div className="lr-row">{words}</div>}
      {action && <span className="lr-act">{action}</span>}
      {menu && <RowMenu label={menu[0]} items={menu[1]} />}
      {onOpen && <Chevron />}
    </li>
  );
}

export interface PageTile { id: string; label: string; value: ReactNode; look?: boolean; onOpen: () => void; goes?: boolean }

/** Everything else, as one card of tiles: a name and its state in a few words. */
export function PageTiles({ label, tiles }: { label: string; tiles: PageTile[] }) {
  return (
    <ul className={tiles.length === 4 ? "safety-tiles is-four" : tiles.length === 3 ? "safety-tiles is-three" : "safety-tiles"} aria-label={label}>
      {tiles.map((t) => (
        <li key={t.id}>
          <button type="button" aria-haspopup={t.goes ? undefined : "dialog"} onClick={t.onOpen}>
            <b>{t.label}</b>
            <span>{t.look && <i className="sf-dot" role="img" aria-label="Needs a look:" />}{t.value}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
