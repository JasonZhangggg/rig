import type { TimingTable } from "@rig/core";
import { useTip } from "../../components/Tip";
import { MiniTable } from "../../components/sheet";
import { LookMark } from "../../components/sheet/parts";

/** What the memory runs at beside each profile its sticks list. What can't be read now is a quiet dash, and one line under the table says why. */
export function Timings({ table }: { table: TimingTable }) {
  const t = useTip();
  return (
    <>
      {table.says && <p data-fact="ram.profile ram.fast" className={`tim-says${table.slower ? " is-look" : ""}`}>{table.slower && <LookMark />}{table.says}</p>}
      <div className="tim" data-cols={table.cols.length}>
        <MiniTable label="Timings"
          cols={[{ name: "", width: table.cols.length > 4 ? "24%" : "34%" }, ...table.cols.map((c) => ({ name: c.name, now: c.now }))]}
          rows={table.rows.map((r) => ({ key: r.label, cells: [{ text: r.what ? <span {...t.on({ title: r.label, note: r.what })}>{r.label}</span> : r.label }, ...r.cells.map((c, i) => (c === undefined ? null : i === 0 && r.fact ? { text: c, fact: r.fact } : c))] }))} />
      </div>
      {t.node}
      {table.gaps && <p className="ps-note" data-fact="ram.timings">{table.gaps}</p>}
    </>
  );
}
