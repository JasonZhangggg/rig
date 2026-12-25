// A card of a part's sheet: what it's about, its one drawing if it has one, and its rows. `of` lists every fact the card
// answers for. One with no value is in the page's Not reported list, so the card leaves it out. In an lv-flat
// the same card stands on the bare page, with no box.
import { useId, useMemo, type ReactNode } from "react";
import { rowsOf, useSheet } from "./context";
import { FactRows, type RowWords } from "./FactRows";

export function SheetCard({ title, of, drawn = [], words, note, chip, children, after, always, className }: {
  title: string;
  /** The facts the card answers for, in the order of its rows. A group's id stands for all of its facts. */
  of: readonly string[];
  /** The ones its drawing shows, which get no row. */
  drawn?: readonly string[];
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
  const key = of.join(), rows = useMemo(() => rowsOf(s, of), [s.sheet, key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!always && rows.length > 0 && rows.every((r) => r.value === undefined && !(s.coming && r.why === "old"))) return null;
  return (
    <section className={`ps-card${className ? ` ${className}` : ""}`} aria-labelledby={h}>
      <div className="ps-h"><h2 id={h}>{title}</h2>{note != null && <span>{note}</span>}{chip}</div>
      {children}
      <FactRows rows={rows.filter((r) => !drawn.includes(r.id))} words={words} label={title} />
      {after}
    </section>
  );
}

/** Columns of cards. A card belongs to a stack in the code, so opening one pushes only what's under it. */
export const Stacks = ({ children }: { children: ReactNode }) => <div className="ps-stacks">{children}</div>;
export const Stack = ({ children }: { children: ReactNode }) => <div className="ps-stack">{children}</div>;
/** A part's facts in three columns, two when it's narrower, then one. */
export const Cols = ({ children }: { children: ReactNode }) => <div className="lv-cols">{children}</div>;
