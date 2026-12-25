// A card of a part's sheet: what it's about, its one drawing if it has one, its rows, and one quiet line for what has no
// value. `of` lists every fact the card answers for, so none can go missing between the page and the parts' tables.
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import type { SheetRow } from "@rig/core";
import { rowsOf, useSheet } from "./context";
import { FactRows, type RowWords } from "./FactRows";
import { moreWords } from "./facts";
import { Down } from "./parts";

export function SheetCard({ title, of, drawn = [], said = [], words, note, chip, children, after, always, className }: {
  title: string;
  /** The facts the card answers for, in the order of its rows. A group's id stands for all of its facts. */
  of: readonly string[];
  /** The ones its drawing shows, which get no row. One without a value is still said in the line at the foot. */
  drawn?: readonly string[];
  /** The ones its drawing also says "no" for, so they aren't said again at the foot. */
  said?: readonly string[];
  words?: RowWords;
  /** Quiet words at the title's right: "MHz". */
  note?: ReactNode;
  chip?: ReactNode;
  /** The drawing, over the rows. */
  children?: ReactNode;
  /** Under the rows. */
  after?: ReactNode;
  /** Drawn even with no value of its own, because the drawing says something without one. */
  always?: boolean;
  className?: string;
}) {
  const s = useSheet(), h = useId();
  const { fold } = s;
  const key = of.join(), rows = useMemo(() => rowsOf(s, of), [s.sheet, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const waits = (r: SheetRow) => s.coming && r.why === "old";
  const lacks = rows.filter((r) => r.value === undefined && !waits(r)), none = lacks.filter((r) => !said.includes(r.id));
  const empty = !always && rows.length > 0 && lacks.length === rows.length;
  useEffect(() => (empty ? fold(rows) : undefined), [empty, rows, fold]);
  if (empty) return null;
  return (
    <section className={`ps-card${className ? ` ${className}` : ""}`} aria-labelledby={h}>
      <div className="ps-h"><h2 id={h}>{title}</h2>{note != null && <span>{note}</span>}{chip}</div>
      {children}
      <FactRows rows={rows.filter((r) => !drawn.includes(r.id) && !said.includes(r.id))} words={words} label={title} />
      {after}
      {/* Last of all: during the first read, what has no value yet may still get one. */}
      {!s.coming && <MoreLine rows={none} words={words} />}
    </section>
  );
}

/** The facts with no value, folded: how many and why in a line, each with its reason behind a press. */
export function MoreLine({ rows, words = {} }: { rows: readonly SheetRow[]; words?: RowWords }) {
  const { what } = useSheet();
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!rows.length) return null;
  return (
    <>
      <button type="button" className="ps-more" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{moreWords(rows, what)}<Down /></button>
      <dl id={id} className="ps-rows ps-none" hidden={!open}>
        {rows.map((r) => <div key={r.id} className="ps-row is-none" data-fact={r.id}><dt>{words[r.id]?.name ?? r.label}</dt><dd>{r.say}</dd></div>)}
      </dl>
    </>
  );
}

/** Columns of cards. A card belongs to a stack in the code, so opening one pushes only what's under it. */
export const Stacks = ({ children }: { children: ReactNode }) => <div className="ps-stacks">{children}</div>;
export const Stack = ({ children }: { children: ReactNode }) => <div className="ps-stack">{children}</div>;
