// The small drawings a sheet's cards share. Each has one blue mark: now, or in use. The rest is grey.
import { useId, useState, type ReactNode } from "react";
import { Dash, Down, Tick } from "./parts";

const pct = (v: number, max: number) => Math.min(100, Math.max(0, max > 0 ? (v / max) * 100 : 0));

/** A value on its scale: a dot where it is now, ticks where it's set to, or filled from the left for a share in use. */
export function ScaleLine({ now, fill, ticks = [], max, min = 0, look, text }: {
  now?: number; fill?: number; ticks?: number[]; max: number; min?: number; look?: boolean;
  /** The line in words, for a screen reader. */
  text: string;
}) {
  const at = (v: number) => pct(v - min, max - min);
  return (
    <div className={`ps-line${look ? " is-look" : ""}`} role="img" aria-label={text}>
      {fill !== undefined && <span className="ps-fill"><i style={{ transform: `translateX(${at(fill) - 100}%)` }} /></span>}
      {ticks.map((t) => <u key={t} style={{ left: `${at(t)}%` }} />)}
      {now !== undefined && <b style={{ transform: `translateX(${at(now)}%)` }}><i /></b>}
    </div>
  );
}

/** What a line's two ends say, under it. */
export const LineEnds = ({ children }: { children: ReactNode }) => <div className="ps-ends">{children}</div>;

export interface LinkBar { name: string; /** "x16 4.0". */ text: string; rate: number; /** "31.5 GB/s". */ says: string; now?: boolean; look?: boolean; /** The fact drawn. */ fact?: string }
/** Two or three rates against the best of them: what the card can do, what its slot can, and what runs now. */
export function LinkBars({ bars, label }: { bars: LinkBar[]; label: string }) {
  const best = Math.max(...bars.map((b) => b.rate));
  return (
    <ul className="ps-link" aria-label={label}>
      {bars.map((b) => (
        <li key={b.name} data-fact={b.fact}>
          <span>{b.name}</span>
          <span className="ps-meter" aria-hidden="true"><i className={b.look ? "look" : b.now ? "now" : undefined} style={{ transform: `translateX(${pct(b.rate, best) - 100}%)` }} /></span>
          <b>{b.text}</b><small>{b.says}</small>
        </li>
      ))}
    </ul>
  );
}

export interface MiniCell { text: ReactNode; quiet?: boolean; look?: boolean; /** The fact it shows, by id. */ fact?: string }
export interface MiniCol { name: string; /** The live column: marked with the blue dot. */ now?: boolean; left?: boolean; width?: string }
export interface MiniRow { key: string; look?: boolean; /** The picked one, where rows are pressed. */ on?: boolean; cells: (MiniCell | string | null)[] }
/** A small table with fixed columns, so live figures move nothing. The first column is each row's name. `stack`: on a narrow page a row is its name with its values under it, by their columns' names. */
export function MiniTable({ label, cols, rows, stack }: { label: string; cols: MiniCol[]; rows: MiniRow[]; stack?: boolean }) {
  return (
    <table className={`ps-table${stack ? " is-stack" : ""}`} aria-label={label}>
      <colgroup>{cols.map((c, i) => <col key={i} style={c.width ? { width: c.width } : undefined} />)}</colgroup>
      <thead><tr>{cols.map((c, i) => <th key={i} scope="col" className={c.now ? "now" : c.left ? "left" : undefined}>{c.name}</th>)}</tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className={[r.look && "is-look", r.on && "is-on"].filter(Boolean).join(" ") || undefined}>
            {r.cells.map((c, i) => {
              const cell: MiniCell = c === null ? { text: <><span aria-hidden="true">–</span><span className="sr-only">none</span></>, quiet: true } : typeof c === "string" ? { text: c } : c;
              const cls = [cols[i]?.now && !cell.quiet && "now", cols[i]?.left && "left", cell.quiet && "quiet", cell.look && "look"].filter(Boolean).join(" ") || undefined;
              return i === 0 ? <th key={i} scope="row" className={cls} data-fact={cell.fact}>{cell.text}</th> : <td key={i} className={cls} data-fact={cell.fact} data-col={stack ? cols[i]?.name : undefined}>{cell.text}</td>;
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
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
