// The deep groups: one line each on the page, and all of their values in the pop-up, tables included.
import { useMemo, useState, type ReactNode } from "react";
import { isTable, tidyTable, type FactTable, type NamedValue, type SheetGroup, type SheetRow, type TidyTable } from "@rig/core";
import { CopyButton } from "../Copy";
import { DetailSheet } from "../DetailSheet";
import { useTempText } from "../../state";
import { SheetCard } from "./SheetCard";
import { FactRow, FactRows, RowList } from "./FactRows";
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

/** A table's own values as facts: the name at the left, the value at the right, as the page's other facts are. */
function ValueRows({ of, label, id }: { of: readonly NamedValue[]; label: string; id: string }) {
  return (
    <RowList label={label}>
      {of.map(({ name, value }) => {
        // "Heap 0" and "Fan #1 to 2" say their own name.
        const [, called = name || label, says = value] = (!name && /^(.+?) ([#\d].*)$/.exec(value)) || [];
        return <FactRow key={called} row={{ id: `${id}@${called}`, label: called, value: says, text: says } as SheetRow} />;
      })}
    </RowList>
  );
}

/** The most rows that stand better side by side, a column each, than one under the other. */
const FEW = 4;
/** Whether a tidied table is drawn with a column for each of its rows: a few things with more to say of each than there are of them. */
const turned = (t: TidyTable) => t.rows.length <= FEW && t.cols.length > t.rows.length + 1;
/** Whether it takes the wider pop-up: more columns than the usual one has room for. */
const wideTable = (table: FactTable) => { const t = tidyTable(table); return t.rows.length > 0 && !turned(t) && t.cols.length > 4; };

/**
 * A fact's own table, every value of it (tidyTable). One entry is rows like any other fact's. A few entries stand side by
 * side, a column each, and more are a row each; what's the same for all of them is said once under it. One with no room
 * for its columns scrolls in itself, its first column staying in view.
 */
export function DataTable({ table, label, id = label }: { table: FactTable; label: string; id?: string }) {
  const t = useMemo(() => tidyTable(table), [table]);
  if (t.line.length) return <div className="ps-data" data-table={label}><ValueRows of={[...t.line, ...t.same]} label={label} id={id} />{t.none.length > 0 && <None of={t.none} />}</div>;
  const cell = (c: string, k: number, col: string) => <td key={k} role="cell" data-col={col} className={c.length > 28 ? "is-long" : undefined}><Words text={c} /></td>;
  return (
    <div className="ps-data" data-table={label}>
      <div className="ps-data-in">
        <table role="table" aria-label={label}>
          {turned(t) ? (
            <>
              <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">{colName(t.cols[0])}</th>{t.rows.map((r, i) => <th key={i} role="columnheader" scope="col"><Words text={r[0]} /></th>)}</tr></thead>
              <tbody role="rowgroup">{t.cols.slice(1).map((c, k) => <tr key={c} role="row"><th role="rowheader" scope="row">{colName(c)}</th>{t.rows.map((r, i) => cell(r[k + 1], i, c))}</tr>)}</tbody>
            </>
          ) : (
            <>
              <thead role="rowgroup"><tr role="row">{t.cols.map((c) => <th key={c} role="columnheader" scope="col">{colName(c)}</th>)}</tr></thead>
              <tbody role="rowgroup">{t.rows.map((r, i) => <tr key={i} role="row">{r.map((c, k) => cell(c, k, t.cols[k]))}</tr>)}</tbody>
            </>
          )}
        </table>
      </div>
      {t.same.length > 0 && <><p className="ps-note">The same for all</p><ValueRows of={t.same} label={`${label}, the same for all`} id={id} /></>}
      {t.none.length > 0 && <None of={t.none} />}
    </div>
  );
}
const None = ({ of }: { of: readonly string[] }) => <p className="ps-note">Not reported: {of.join(", ")}</p>;

const isBig = (r: SheetRow) => isTable(r.value) || (Array.isArray(r.value) && r.value.length > 8);
/** Long lists and tables, each under its own name, unless the panel has it already. */
const Big = ({ row: r, under }: { row: SheetRow; under: string }) => (
  <section className="ps-big" data-fact={r.id}>
    {r.label !== under && <h3>{r.label}{!isTable(r.value) && <span>{(r.value as string[]).length} of them</span>}</h3>}
    {isTable(r.value) ? <DataTable table={r.value} label={r.label} id={r.id} /> : <ul className="ps-list">{(r.value as string[]).map((v) => <li key={v}><Words text={v} /></li>)}</ul>}
  </section>
);

/** Everything in one deep group, or one fact's long table, in the pop-up. */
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
    <DetailSheet title={group.title} line={`${valueWords(n)}, ${sheet.name}`} wide={has.some((r) => isTable(r.value) && wideTable(r.value))} onClose={onClose}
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
