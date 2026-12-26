// The deep groups: one line each on the page, and all of their values in the side sheet, tables included.
import { useMemo, useState, type ReactNode } from "react";
import { isTable, tidyTable, type FactTable, type NamedValue, type SheetGroup, type SheetRow } from "@rig/core";
import { CopyButton } from "../Copy";
import { DetailSheet } from "../DetailSheet";
import { useTempText } from "../../state";
import { SheetCard } from "./SheetCard";
import { FactRows } from "./FactRows";
import { useSheet } from "./context";
import { colName, found, entriesOf, rowsText, valuesIn, valueWords } from "./facts";
import { EntryRows } from "./Find";
import { Glass, ShimmerLine } from "./parts";
import { Words } from "./Words";

const Chevron = () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5" /></svg>;

/**
 * A line for each deep group, opening its sheet. One with nothing in it is left out. `says` puts a short value where the
 * count would be ("1.4.312"). Without a title they stand on the bare page, as they do at the foot of a page with places.
 */
export function Doors({ title, whose, groups, says = {} }: { title?: string; /** One of several alike, named before each: "Stick 1, label and SPD chip". */ whose?: string; /** Every deep group by default. */ groups?: readonly string[]; says?: Record<string, ReactNode> }) {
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
          <b>{whose ? `${whose}, ${g.title[0].toLowerCase()}${g.title.slice(1)}` : g.title}</b><span>{waits(g) ? <ShimmerLine id={g.id} /> : says[g.id] ?? valueWords(valuesIn(g.rows))}</span><Chevron />
        </button>
      ))}
    </div>
  );
  return title ? <SheetCard title={title} of={[]} always>{list}</SheetCard> : list;
}

/** Values with their names on as few lines as they take. Each stays whole, and one too long for a line has its own. */
const Pairs = ({ of, first }: { of: readonly NamedValue[]; first?: string }) => (
  <div className="ps-pairs">
    {first && <i>{first}</i>}
    {of.map((v) => <span key={v.name || v.value} className={v.value.length > 28 ? "is-long" : undefined}>{v.name && `${v.name} `}<b><Words text={v.value} /></b></span>)}
  </div>
);

/**
 * A fact's own table, every value of it in the fewest lines (tidyTable). Five columns or more don't fit the side sheet, so
 * there each row is its name with its values under it, by their columns' names; fewer do that only on a small phone.
 */
export function DataTable({ table, label }: { table: FactTable; label: string }) {
  const t = useMemo(() => tidyTable(table), [table]);
  return (
    <div className={`ps-data${t.cols.length > 4 ? " is-many" : ""}`} data-table={label}>
      {t.same.length > 0 && !t.line.length && <Pairs first="The same for all:" of={t.same} />}
      {t.line.length > 0 ? <Pairs of={[...t.line, ...t.same]} /> : (
        <table role="table" aria-label={label}>
          <thead role="rowgroup"><tr role="row">{t.cols.map((c) => <th key={c} role="columnheader" scope="col">{colName(c)}</th>)}</tr></thead>
          <tbody role="rowgroup">{t.rows.map((r, i) => <tr key={i} role="row">{r.map((c, k) => <td key={k} role="cell" data-col={t.cols[k]} className={c.length > 28 ? "is-long" : undefined}><Words text={c} /></td>)}</tr>)}</tbody>
        </table>
      )}
      {t.none.length > 0 && <p className="ps-note">Not reported: {t.none.join(", ")}</p>}
    </div>
  );
}

const isBig = (r: SheetRow) => isTable(r.value) || (Array.isArray(r.value) && r.value.length > 8);
/** Long lists and tables, each under its own name, unless the panel has it already. */
const Big = ({ row: r, under }: { row: SheetRow; under: string }) => (
  <section className="ps-big" data-fact={r.id}>
    {r.label !== under && <h3>{r.label}{!isTable(r.value) && <span>{(r.value as string[]).length} of them</span>}</h3>}
    {r.what && <p className="ps-note">{r.what}</p>}
    {isTable(r.value) ? <DataTable table={r.value} label={r.label} /> : <ul className="ps-list">{(r.value as string[]).map((v) => <li key={v}><Words text={v} /></li>)}</ul>}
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
          {has.filter(isBig).map((r) => <Big key={r.id} row={r} under={group.title} />)}
          {/* Opened by its name from elsewhere, a fact with no value says why. */}
          {!has.length && <dl className="ps-rows">{group.rows.map((r) => <div key={r.id} className="ps-row is-none" data-fact={r.id}><dt>{r.label}</dt><dd>{r.say}</dd></div>)}</dl>}
        </>
      )}
    </DetailSheet>
  );
}
