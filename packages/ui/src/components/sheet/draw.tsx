// The small tables and lists a sheet's cards share. A table marks the one column or row that applies right now, in blue.
import { useId, useState, type ReactNode } from "react";
import { Dash, Down, Tick } from "./parts";

export interface MiniCell { text: ReactNode; quiet?: boolean; look?: boolean; /** The fact it shows, by id. */ fact?: string }
export interface MiniCol { name: ReactNode; /** The one that applies right now. */ now?: boolean; left?: boolean; width?: string }
export interface MiniRow { key: string; look?: boolean; /** The picked one, where rows are pressed. */ on?: boolean; /** The one that applies right now. */ now?: boolean; cells: (MiniCell | string | null)[] }
/** A small table with fixed columns, so a mark that moves shifts nothing. The first column is each row's name. `stack`: on a narrow page a row is its name with its values under it, by their columns' names. `nowWords`: what a screen reader hears of the marked one. */
export function MiniTable({ label, cols, rows, stack, nowWords = "in use" }: { label: string; cols: MiniCol[]; rows: MiniRow[]; stack?: boolean; nowWords?: string }) {
  const said = <span className="sr-only">, {nowWords}</span>;
  return (
    <table className={`ps-table${stack ? " is-stack" : ""}`} aria-label={label}>
      <colgroup>{cols.map((c, i) => <col key={i} style={c.width ? { width: c.width } : undefined} />)}</colgroup>
      <thead><tr>{cols.map((c, i) => <th key={i} scope="col" className={c.now ? "now" : c.left ? "left" : undefined}>{c.name}{c.now && said}</th>)}</tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className={[r.look && "is-look", r.on && "is-on", r.now && "now"].filter(Boolean).join(" ") || undefined}>
            {r.cells.map((c, i) => {
              const cell: MiniCell = c === null ? { text: <><span aria-hidden="true">–</span><span className="sr-only">none</span></>, quiet: true } : typeof c === "string" ? { text: c } : c;
              const cls = [cols[i]?.now && "now", cols[i]?.left && "left", cell.quiet && "quiet", cell.look && "look"].filter(Boolean).join(" ") || undefined;
              return i === 0 ? <th key={i} scope="row" className={cls} data-fact={cell.fact}>{cell.text}{r.now && said}</th> : <td key={i} className={cls} data-fact={cell.fact} data-col={stack ? cols[i]?.name : undefined}>{cell.text}</td>;
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
/** What the blue mark means, once on a page: over its first table that has one. */
export const NowKey = ({ children = "In use" }: { children?: ReactNode }) => <span className="ps-now" aria-hidden="true">{children}</span>;
/** A row's name as the button that picks the row, pressed anywhere on it. */
export const RowPick = ({ on, children, ...more }: { on: boolean; onClick: () => void; "aria-label"?: string; "aria-haspopup"?: "dialog"; "data-unit"?: number; children: ReactNode }) => (
  <button type="button" className="ps-pick" aria-pressed={more["aria-haspopup"] ? undefined : on} {...more}>{children}</button>
);

export interface HasItem { key: string; has: boolean; text: ReactNode; note?: ReactNode; fact?: string; /** What it is, or why it's missing, under the pointer. */ why?: string }
/** What a part can do: a tick for each it does, a dash for each it doesn't. */
export function HasList({ items, label }: { items: HasItem[]; label: string }) {
  return (
    <ul className="ps-has" aria-label={label}>
      {items.map((i) => <li key={i.key} className={i.has ? undefined : "no"} data-fact={i.fact} title={i.why}>{i.has ? <Tick /> : <Dash />}<span>{!i.has && <span className="sr-only">No </span>}{i.text}{i.note != null && <> <small>{i.note}</small></>}</span></li>)}
    </ul>
  );
}

export interface StepItem { key: string; state: "ok" | "todo" | "unknown"; text: string; /** What can go wrong with it, always in view. */ careful?: string; /** How and why, on a press. */ more?: string; fact?: string }
/** What something needs before it works, a short line each: what's left is numbered, what's right is ticked and quiet. */
export function StepList({ items, label }: { items: StepItem[]; label: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const id = useId();
  let n = 0;
  return (
    <ul className="ps-check" aria-label={label}>
      {items.map((i) => {
        const line = <>{i.state === "todo" ? <span className="ps-step">{++n}</span> : i.state === "ok" ? <Tick /> : <Dash />}<span>{i.text}{i.careful && <em>{i.careful}</em>}</span></>;
        return (
          <li key={i.key} className={i.state === "todo" ? "is-todo" : undefined} data-fact={i.fact}>
            {i.more ? <button type="button" aria-expanded={open === i.key} aria-controls={`${id}-${i.key}`} onClick={() => setOpen(open === i.key ? null : i.key)}>{line}<Down /></button> : <div>{line}</div>}
            {i.more && <p id={`${id}-${i.key}`} hidden={open !== i.key}>{i.more}</p>}
          </li>
        );
      })}
    </ul>
  );
}
