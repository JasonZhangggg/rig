import type { TimingTable } from "@rig/core";
import { useTip } from "../../components/Tip";
import { MiniTable, useFigure } from "../../components/sheet";
import { LookMark } from "../../components/sheet/parts";

/** The listed profiles it runs at now, by their place among the columns: the one Windows or the helper names, or every one as fast. */
export function running({ cols: [now, ...listed] }: TimingTable, profile = ""): number[] {
  const same = listed.flatMap((c, i) => (now.mts && c.mts && c.name !== "Rated" && Math.abs(c.mts - now.mts) <= now.mts * 0.01 ? [i + 1] : [])), named = same.filter((i) => profile.includes(listed[i - 1].name));
  return named.length ? named : same;
}

/** What the memory runs at beside each profile its sticks list, with the one in use marked. What can't be read now is a quiet dash. */
export function Timings({ table }: { table: TimingTable }) {
  const t = useTip(), on = running(table, useFigure("ram.profile").text);
  return (
    <>
      {table.says && <p className={`tim-says${table.slower ? " is-look" : ""}`}>{table.slower && <LookMark />}{table.says}</p>}
      <div className="tim" data-cols={table.cols.length}>
        <MiniTable label="Timings" nowWords="in use now"
          cols={[{ name: "", width: table.cols.length > 4 ? "24%" : "34%" }, ...table.cols.map((c, i) => ({ name: c.now ? "Runs at" : c.name, now: on.includes(i) }))]}
          rows={table.rows.map((r) => ({ key: r.label, cells: [{ text: r.what ? <span {...t.on({ title: r.label, note: r.what })}>{r.label}</span> : r.label }, ...r.cells.map((c, i) => (c === undefined ? null : i === 0 && r.fact ? { text: c, fact: r.fact } : c))] }))} />
      </div>
      {t.node}
      {table.gaps && <p className="ps-note">{table.gaps}</p>}
    </>
  );
}
