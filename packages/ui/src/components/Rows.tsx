import { createContext, useContext, useEffect, useId, useRef, type ReactNode } from "react";
import { useKept } from "../nav";
import { menuOn, RowMenu, type MenuEntry } from "./Menu";

/** Set around a row that arrived while its list was on screen, like a new entry in the live log, so it shows as new for a moment. */
export const FreshCtx = createContext(false);

/**
 * Lists, the way the Changes page shows them: one item per line, with a time on the left, a bold title and one grey
 * line under it, a figure or the buttons on the right, and the rest behind Details. The rules are in docs/design.md.
 */

/** The heading over one day's rows: the day, then how many. */
export function DayLabel({ day, count, one, many }: { day: string; count: number; one: string; many: string }) {
  return <p className="rows-day">{day}<span>{count === 1 ? `1 ${one}` : `${count} ${many}`}</span></p>;
}

/** The dot beside a row on a timeline: a filled dot, one that needs a look, or an empty one for something undone. */
export type Mark = "dot" | "look" | "hollow";
const markClass: Record<Mark, string> = { dot: "", look: " mark-look", hollow: " mark-hollow" };

export interface RowProps {
  /** On the left, in a column of its own. */
  time?: ReactNode;
  /** The `datetime` for the time, when there is one. */
  at?: string;
  mark?: Mark;
  /** What a screen reader says the mark means. */
  markLabel?: string;
  title: ReactNode;
  /** A chip after the title, for the one thing that's out of the ordinary. */
  tag?: ReactNode;
  /** The one grey line: who, how long, or what happened. */
  meta?: ReactNode;
  /** A figure on the right, like a temperature, with its word under it: a RowFigure. */
  figure?: ReactNode;
  /** The row's own button, after Details. */
  action?: ReactNode;
  /** What Details opens in place. */
  details?: ReactNode;
  /** A card open for this row, under it. */
  card?: ReactNode;
  /** Names the row in its Details button, "Details: <name>". */
  name: string;
  /** A row that shows its item somewhere else on the page, like on a chart: pressing it picks it. */
  pick?: { pressed: boolean; onPick: () => void };
  /** The rest about it is in the side sheet: the whole line is the button that opens it. */
  onOpen?: () => void;
  /** What a right click on it lists. */
  menu?: () => readonly MenuEntry[];
  /** It just arrived in a list that's on screen. */
  fresh?: boolean;
  /** A source in Ask pointed here: it comes into view lit up, with its Details open. */
  cited?: boolean;
}

export function Row({ time, at, mark, markLabel, title, tag, meta, figure, action, details, card, name, pick, onOpen, menu, fresh: freshProp, cited }: RowProps) {
  const [open, setOpen] = useKept(`row.${name}.${at ?? ""}`, !!cited && details != null);
  const fresh = useContext(FreshCtx) || freshProp || cited;
  const id = useId();
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => { if (cited) ref.current?.scrollIntoView?.({ block: "center" }); }, [cited]);
  const main = (
    <>
      {time != null && <time className="row-time num" dateTime={at}>{time}</time>}
      <span className="row-body">
        <span className="row-title"><span>{title}</span>{tag}</span>
        {meta != null && <span className="row-meta">{meta}</span>}
      </span>
      {figure}
    </>
  );
  return (
    <li ref={ref} {...(menu && menuOn(name, menu))} className={`row${onOpen || pick ? " row-whole" : ""}${mark ? markClass[mark] : ""}${time != null ? " has-time" : ""}${open ? " open" : ""}${fresh ? " row-new" : ""}`}>
      {mark && markLabel && <span className="sr-only">{markLabel}</span>}
      {onOpen ? <button type="button" className="row-main row-pick row-opener" aria-haspopup="dialog" onClick={onOpen}>{main}</button>
        : pick
        ? <button type="button" className="row-main row-pick row-opener" aria-pressed={pick.pressed} onClick={pick.onPick}>{main}</button>
        : <div className="row-main">{main}</div>}
      {(details != null || action || menu || onOpen) && (
        <div className="row-acts">
          {details != null && <button type="button" className="btn ghost sm" aria-expanded={open} aria-controls={id} aria-label={`Details: ${name}`} onClick={() => setOpen(!open)}>{open ? "Hide" : "Details"}</button>}
          {action}
          {menu && <RowMenu label={name} items={menu} />}
          {onOpen && <svg className="dv-more" viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5" /></svg>}
        </div>
      )}
      {details != null && <div id={id} className="row-more" hidden={!open}>{details}</div>}
      {card && <div className="row-card">{card}</div>}
    </li>
  );
}

/** A figure on the right of a row, with its word under it. */
export function RowFigure({ value, word, look }: { value: ReactNode; word: ReactNode; look?: boolean }) {
  return <span className={`row-fig${look ? " look" : ""}`}><b className="num">{value}</b><span>{word}</span></span>;
}

/**
 * A list with its title and total, the top few rows, and "Show all N" to open the rest in place. Rows are `Row`s:
 * name, one meta line, a figure, one action. With `head`, the header's right end holds that instead of the total.
 * With no title it's bare: just the rows and "Show all", inside a card that already has its own heading.
 */
export function ListSection({ title, total, first = 3, head, label, empty, className, listClass = "rows", after, children }: {
  title?: ReactNode;
  /** The figure on the right of the title; the count of rows by default. */
  total?: ReactNode;
  /** How many rows show before "Show all". */
  first?: number;
  /** A control at the header's right end, like the view's one filled button. */
  head?: ReactNode;
  /** The list's name for a screen reader, when the title is more than words. */
  label?: string;
  /** What shows with no rows: why it's empty and what to do. */
  empty?: ReactNode;
  className?: string;
  /** The list's own look, when its rows aren't `Row`s (figures side by side). */
  listClass?: string;
  /** What goes under "Show all", told whether everything is showing. */
  after?: (all: boolean) => ReactNode;
  children: ReactNode[];
}) {
  const id = useId();
  const [all, setAll] = useKept(`list.${label ?? (typeof title === "string" ? title : id)}`, false);
  const box = useRef<HTMLElement>(null);
  // Folding a long list back up keeps its title in view, so the page doesn't land somewhere unrelated.
  const toggle = () => { setAll(!all); if (all && box.current && box.current.getBoundingClientRect().top < 0) box.current.scrollIntoView({ block: "start" }); };
  const rows = children.filter(Boolean);
  const n = rows.length;
  const shown = all ? rows : rows.slice(0, first);
  return (
    <section ref={box} className={`list-sec${title == null ? " bare" : ""}${className ? ` ${className}` : ""}`} aria-labelledby={title == null ? undefined : `${id}h`} aria-label={title == null ? label : undefined}>
      {title != null && (
        <div className="list-head">
          <h2 id={`${id}h`} className="list-title">{title}</h2>
          {head ?? (n > 0 && <span className="list-total num">{total ?? n}</span>)}
        </div>
      )}
      {n === 0 ? empty : <ul className={listClass} id={`${id}l`} aria-label={label}>{shown}</ul>}
      {n > first && (
        <button type="button" className="f-link list-all" aria-expanded={all} aria-controls={`${id}l`} onClick={toggle}>
          {all ? "Show fewer" : `Show all ${n}`}
        </button>
      )}
      {after?.(all)}
    </section>
  );
}

/** The rows themselves. A timeline draws a dot per row and a line joining them. */
export function Rows({ label, timeline, children }: { label?: string; timeline?: boolean; children: ReactNode }) {
  return <ul className={`rows${timeline ? " timeline" : ""}`} aria-label={label}>{children}</ul>;
}
