// Rows for what isn't one of a part's facts: a reading now, what the person told Rig. They look and copy as fact rows do.
import type { ReactNode } from "react";
import { FactRow, RowList } from "../components/sheet";

export interface PlainRow { id: string; label: string; text: string; /** What it means, in its hover card. */ what?: string; look?: boolean }
/** A row with nothing to say is left out: `row(!!x && {...})`. */
export function PlainRows({ label, rows }: { label: string; rows: readonly (PlainRow | false | null | undefined | "" | 0)[] }) {
  const shown = rows.filter((r): r is PlainRow => !!r);
  if (!shown.length) return null;
  return <RowList label={label}>{shown.map(({ look, ...r }) => <FactRow key={r.id} row={{ ...r, value: r.text, from: "pc", is: "now" }} look={look} />)}</RowList>;
}

/** A titled piece of a small part's page, on the bare page: its name, something at its right end, what's under it. */
export function Piece({ title, end, children, className }: { title: string; end?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`ps-card${className ? ` ${className}` : ""}`} aria-label={title}>
      <div className="ps-h"><h2>{title}</h2>{end}</div>
      {children}
    </section>
  );
}
