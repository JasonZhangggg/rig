// A short table: names on the left, figures on the right. In a narrow card the name keeps its first two figures beside
// it and the rest goes under it, so it never scrolls sideways.
import type { TableVisual } from "@rig/core";
import { useTempText } from "../../../state";

/** As many figures as fit beside a name in a 320px card. */
const BESIDE = 2;

export function Table({ v }: { v: TableVisual }) {
  const inUnit = useTempText();
  const figures = v.figures ?? [], beside = figures.slice(0, BESIDE);
  const cls = (i: number) => [figures.includes(i) && "num is-fig", i > 0 && !beside.includes(i) && "is-wide"].filter(Boolean).join(" ") || undefined;
  // A figure needs its column's name with it once it has left the column. Words say what they are.
  const under = (r: readonly string[]) => r.flatMap((c, i) => (i === 0 || !c || beside.includes(i) ? [] : [figures.includes(i) ? `${(v.head[i] ?? "").toLowerCase()} ${inUnit(c)}` : inUnit(c)])).join(", ");
  return (
    <table className="viz-table" aria-label={v.title}>
      <thead><tr>{v.head.map((h, i) => <th key={i} scope="col" className={cls(i)}>{h}</th>)}</tr></thead>
      <tbody>
        {v.rows.map((r, n) => {
          const rest = under(r);
          return (
            <tr key={n} className={n === v.lead ? "is-lead" : undefined}>
              {r.map((c, i) => (i === 0 ? <th key={i} scope="row">{c}{rest && <small>{rest}</small>}</th> : <td key={i} className={cls(i)}>{inUnit(c)}</td>))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
