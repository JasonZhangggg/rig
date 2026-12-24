import type { TimingTable } from "@rig/core";
import { useTip } from "../../components/Tip";

/** What the memory runs at beside each profile its sticks list. What can't be read now is a quiet dash, and one line under the table says why. */
export function Timings({ table }: { table: TimingTable }) {
  const t = useTip();
  return (
    <>
      {table.says && (
        <p className={`tim-says${table.slower ? " is-look" : ""}`}>
          {table.slower && <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.2 17.4 16H2.6zM10 8v3.6M10 13.6v.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>}
          {table.says}
        </p>
      )}
      <div className="tim-scroll">
        <table className="tim" data-cols={table.cols.length}>
          <thead><tr><th scope="col"><span className="sr-only">Timing</span></th>{table.cols.map((c) => <th key={c.name} scope="col" className={c.now ? "is-now" : undefined}>{c.name}</th>)}</tr></thead>
          <tbody>
            {table.rows.map((r) => (
              <tr key={r.label}>
                <th scope="row">{r.what ? <span tabIndex={0} {...t.on({ title: r.label, note: r.what })}>{r.label}</span> : r.label}</th>
                {r.cells.map((c, i) => <td key={i} className={`num${i === 0 ? " is-now" : ""}`}>{c ?? <><span className="tim-none" aria-hidden="true">–</span><span className="sr-only">{i === 0 ? "Not known" : "Not listed"}</span></>}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {t.node}
      {table.gaps && <p className="tim-note">{table.gaps}</p>}
    </>
  );
}
