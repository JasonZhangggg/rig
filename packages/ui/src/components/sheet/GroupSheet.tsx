// The deep groups: one line each on the page, and all of their values in the side sheet, tables included.
import { useMemo, useState, type ReactNode } from "react";
import { isTable, type FactTable, type SheetGroup, type SheetRow } from "@rig/core";
import { CopyButton } from "../Copy";
import { DetailSheet } from "../DetailSheet";
import { useTempText } from "../../state";
import { SheetCard } from "./SheetCard";
import { FactRows } from "./FactRows";
import { useSheet } from "./context";
import { found, entriesOf, rowsText, valuesIn, valueWords } from "./facts";
import { EntryRows } from "./Find";
import { Glass, ShimmerLine } from "./parts";

const Chevron = () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5" /></svg>;

/**
 * A line for each deep group, opening its sheet. One with nothing in it is left out. `says` puts a short value where the
 * count would be ("1.4.312"). Without a title they stand on the bare page, as they do at the foot of a page with places.
 */
export function Doors({ title, groups, says = {} }: { title?: string; /** Every deep group by default. */ groups?: readonly string[]; says?: Record<string, ReactNode> }) {
  const { sheet, coming, open } = useSheet();
  const all = sheet.groups.filter((g) => (groups ? groups.includes(g.id) : g.deep));
  // While the first read runs, a group is a line with a grey place for its count: its hundred facts aren't the page's.
  const waits = (g: SheetGroup) => coming && valuesIn(g.rows) === 0 && g.rows.some((r) => r.why === "old");
  const doors = all.filter((g) => valuesIn(g.rows) > 0 || waits(g));
  if (!doors.length) return null;
  const list = (
    <div className="ps-doors">
      {doors.map((g) => (
        <button key={g.id} type="button" className="ps-door" aria-haspopup="dialog" data-door={g.id} disabled={waits(g)} onClick={() => open(g.id)}>
          <b>{g.title}</b><span>{waits(g) ? <ShimmerLine id={g.id} /> : says[g.id] ?? valueWords(valuesIn(g.rows))}</span><Chevron />
        </button>
      ))}
    </div>
  );
  return title ? <SheetCard title={title} of={[]} always>{list}</SheetCard> : list;
}

const cell = (c: string | number | null) => (c === null ? "" : typeof c === "number" ? c.toLocaleString("en-US") : c);
/** A fact's own table, every row of it. */
export function DataTable({ table, label }: { table: FactTable; label: string }) {
  return (
    <div className="ps-data">
      <table aria-label={label}>
        <thead><tr>{table.cols.map((c, i) => <th key={i} scope="col">{c}</th>)}</tr></thead>
        <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k}>{cell(c)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

const isBig = (r: SheetRow) => isTable(r.value) || (Array.isArray(r.value) && r.value.length > 8);
/** Long lists and tables, each under its own name. */
const Big = ({ row: r }: { row: SheetRow }) => (
  <section className="ps-big" data-fact={r.id}>
    <h3>{r.label}<span>{isTable(r.value) ? r.text : `${(r.value as string[]).length} of them`}</span></h3>
    {r.what && <p className="ps-note">{r.what}</p>}
    {isTable(r.value) ? <DataTable table={r.value} label={r.label} /> : <ul className="ps-list">{(r.value as string[]).map((v) => <li key={v}>{v}</li>)}</ul>}
  </section>
);

/** Everything in one deep group, or one fact's long table, in the side sheet. */
export function GroupSheet({ group, onClose }: { group: SheetGroup; onClose: () => void }) {
  const { sheet } = useSheet();
  const inUnit = useTempText();
  const [q, setQ] = useState("");
  const n = valuesIn(group.rows), has = group.rows.filter((r) => r.value !== undefined);
  const entries = useMemo(() => entriesOf({ ...sheet, groups: [group] }), [sheet, group]);
  // A group that is private as a whole, like a screen's raw EDID, is copied when it's the one open: nothing else is in it.
  const copied = has.every((r) => r.serial) ? has.map((r) => ({ ...r, serial: false })) : has;
  const hits = q.trim() ? found(entries, q) : null;
  return (
    <DetailSheet title={group.title} line={`${valueWords(n)}, ${sheet.name}`} onClose={onClose}
      actions={<CopyButton className="btn" label={`Copy all ${n}`} text={inUnit(`${sheet.name}\n${group.title}\n${rowsText(copied)}`)} />}>
      {n > 15 && (
        <label className="ps-find is-in-sheet"><Glass />
          <input className="input" type="search" placeholder={`Find in ${group.title}`} aria-label={`Find in ${group.title}`} value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape" && q) { e.preventDefault(); e.stopPropagation(); setQ(""); } }} />
        </label>
      )}
      {hits ? (hits.length ? <EntryRows entries={hits} q={q} /> : <p className="ps-sub">Nothing here called that.</p>) : (
        <>
          <FactRows rows={has.filter((r) => !isBig(r))} label={group.title} />
          {has.filter(isBig).map((r) => <Big key={r.id} row={r} />)}
          {/* Opened by its name from elsewhere, a fact with no value says why. */}
          {!has.length && <dl className="ps-rows">{group.rows.map((r) => <div key={r.id} className="ps-row is-none" data-fact={r.id}><dt>{r.label}</dt><dd>{r.say}</dd></div>)}</dl>}
        </>
      )}
    </DetailSheet>
  );
}
