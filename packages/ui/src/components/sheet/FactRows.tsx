// A part's facts as rows: the name, and its value at the right. Pressing a row copies it; the pointer or the keyboard on
// it says what it means. The rows of one card are one Tab stop, with the arrow keys between them.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { isTable, type SheetRow } from "@rig/core";
import { copy as put, menuOn } from "../Menu";
import { searchOnline } from "../searchOnline";
import { useTip, type TipContent } from "../Tip";
import { useTempText } from "../../state";
import { ShimmerLine } from "./parts";
import { Words } from "./Words";
import { useSheet } from "./context";
import { valuesIn } from "./facts";

/** Past this many letters a value takes a line of its own, from the left, so it breaks in fewer places. */
const LONG = 44;
/** Up to this many a value fits a line of any panel, so it's kept on one. */
const SHORT = 24;
/** A list longer than this opens in the side sheet. */
const MANY = 8;
const SAID_MS = 1400;

/** Whether a value is too much for a row, so the row opens it instead. */
const opens = (r: SheetRow) => isTable(r.value) || (Array.isArray(r.value) && r.value.length > MANY);
const Chevron = () => <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;

export interface FactRowProps {
  row: SheetRow;
  /** A shorter name than the table's, inside a card whose title already says the rest: "Size" under Memory. */
  name?: string;
  /** Said quietly after the value: "rev. A1". Its own fact's id goes in `noteId`, as it's drawn here. */
  note?: ReactNode;
  noteId?: string;
  look?: boolean;
  /** In place of the value, for one drawn with marks. It has the row's text in it. */
  children?: ReactNode;
}

export function FactRow({ row: r, name = r.label, note, noteId, look, children }: FactRowProps) {
  const { open, unit } = useSheet();
  const inUnit = useTempText();
  const [said, setSaid] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const text = inUnit(r.text ?? ""), hidden = !!r.serial && !shown, inSheet = opens(r);
  // A fact of the design (its code name, its die) can't pass for a reading, so its hover card says it's looked up. Any other says so beside its value.
  const source = r.said && r.is !== "model" ? r.said : undefined, what = r.said && r.is === "model" ? [r.what, "Looked up for this model."].filter(Boolean).join(" ") : r.what;
  const whole = source ? `${text}, ${source}` : text;
  const short = whole.length <= SHORT && note == null && !children;
  const copy = async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(`${r.label}: ${whole}`); ok = true; } catch { /* no clipboard here */ }
    setSaid(ok ? "Copied" : "Couldn't copy it");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaid(null), SAID_MS);
  };
  const press = () => (hidden ? setShown(true) : inSheet ? open(r.id) : void copy());
  const does = hidden ? `Show ${name}` : inSheet ? `${name}: ${valuesIn([r])} values. Open` : `Copy ${name}: ${whole}`;
  return (
    <div className={`ps-row${text.length > LONG && !inSheet && !hidden ? " is-long" : ""}${look ? " is-look" : ""}`} data-fact={noteId ? `${r.id} ${noteId}` : r.id} data-said={said ? "" : undefined}
      data-tip-title={what ? name : undefined} data-tip={what} {...menuOn(name, () => (hidden ? [{ label: "Show", run: () => setShown(true) }] : [
        inSheet && { label: "Open", run: () => open(r.id) }, { label: "Copy", run: () => put(text) }, { label: "Copy with its name", run: () => put(`${r.label}: ${whole}`) }, "line", !r.serial && !inSheet && { label: "Search online", run: () => searchOnline(`${unit.name} ${r.label}`) }]))}>
      <dt>{name}</dt>
      <dd className={short ? "nb" : undefined}>
        {hidden ? <span className="ps-show">Show</span> : inSheet ? <span className="ps-open">{Array.isArray(r.value) ? `${r.value.length} of them` : text}<Chevron /></span> : children ?? (short ? text : <Words text={text} />)}
        {note != null && !hidden && <> <small>{typeof note === "string" ? inUnit(note) : note}</small></>}
        {source && !hidden && !inSheet && <> <small>{source}</small></>}
        {said && <span className="ps-said" role="status">{said}</span>}
      </dd>
      <button type="button" className="ps-press" aria-label={does} aria-haspopup={inSheet ? "dialog" : undefined} onClick={press} />
    </div>
  );
}

const stops = (el: Element) => Array.from(el.querySelectorAll<HTMLButtonElement>(".ps-press"));

/** Rows that share one Tab stop and one hover card. */
export function RowList({ children, label }: { children: ReactNode; label?: string }) {
  const ref = useRef<HTMLDListElement>(null);
  const tip = useTip();
  const at = useRef(0);
  // Drawn again, rows may have come or gone: exactly one of them is the stop.
  useEffect(() => { const all = stops(ref.current!); at.current = Math.min(at.current, Math.max(0, all.length - 1)); all.forEach((b, i) => { b.tabIndex = i === at.current ? 0 : -1; }); });
  const key = (e: KeyboardEvent) => {
    const all = stops(ref.current!), i = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = e.key === "ArrowDown" ? i + 1 : e.key === "ArrowUp" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : -1;
    if (i < 0 || !all[to]) return;
    e.preventDefault();
    all[i].tabIndex = -1; all[to].tabIndex = 0; at.current = to;
    all[to].focus();
  };
  const show = (target: EventTarget) => {
    const row = target instanceof Element ? target.closest<HTMLElement>(".ps-row") : null;
    const content: TipContent | null = row?.dataset.tip ? { title: row.dataset.tipTitle, note: row.dataset.tip } : null;
    if (row && content) tip.show(row, content); else tip.hide();
  };
  return (
    <dl ref={ref} className="ps-rows" aria-label={label} onKeyDown={key}
      onPointerOver={(e) => { if (e.pointerType !== "touch") show(e.target); }} onPointerLeave={tip.hide}
      onFocus={(e) => { if (e.target.matches(":focus-visible")) show(e.target); }} onBlur={tip.hide}>
      {children}
      {tip.node}
    </dl>
  );
}

/** A value still being read keeps its row's place, so nothing moves when it comes. */
const Coming = ({ row, name }: { row: SheetRow; name?: string }) => (
  <div className="ps-row" data-fact={row.id}><dt>{name ?? row.label}</dt><dd><ShimmerLine id={row.id} /></dd></div>
);

/** What a card may say of its rows, by fact id. */
export type RowWords = Record<string, Omit<FactRowProps, "row">>;

/** Every one of the rows that has a value. The ones without are in the page's Not reported list. */
export function FactRows({ rows, words = {}, label }: { rows: SheetRow[]; words?: RowWords; label?: string }) {
  const { coming } = useSheet();
  const has = rows.filter((r) => r.value !== undefined || (coming && r.why === "old"));
  if (!has.length) return null;
  return <RowList label={label}>{has.map((r) => (r.value === undefined ? <Coming key={r.id} row={r} name={words[r.id]?.name} /> : <FactRow key={r.id} row={r} {...words[r.id]} />))}</RowList>;
}
