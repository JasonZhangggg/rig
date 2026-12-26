// The one table every view of Apps is drawn with, the way Task Manager's works: a heading that stays, a click on it sorts and
// another turns the order round, its right click picks the columns. A press anywhere on a row opens it, a right click or the
// row's ⋯ lists what can be done, and the arrow keys, Enter, Delete, a letter and Ctrl+C do from the keyboard what the pointer does.
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { copy, MenuButton, menuOn, RowMenu, type MenuEntry } from "../../../components/Menu";
import { pointerLed, useKept } from "../../../nav";
import { setPrefs, usePrefs, prefs } from "./prefs";

export interface Col {
  id: string;
  name: string;
  /** Read from the left and sorted from A, where a figure is sorted from the most. */
  words?: boolean;
  /** What it says for the whole PC, over its name. */
  all?: string;
  look?: boolean;
  /** Its least width in pixels, where a figure's or a word's usual one doesn't suit. */
  wide?: number;
}
export interface Cell { text: string; /** How much of all there is, 0 to 1. */ share?: number; draw?: ReactNode; quiet?: boolean }
export interface Line {
  key: string;
  /** The name typed to jump to it, and what its menu is called. */
  label: string;
  name: ReactNode;
  icon?: ReactNode;
  cells: Record<string, Cell>;
  /** Under the row before it. */
  sub?: boolean;
  className?: string;
  /** What makes `name`, `icon` or a drawn cell look different, as text: a row whose words are the same isn't drawn again. */
  look?: string;
  /** Opens it; `col` when the press was on one of its cells. */
  open?: (col?: string) => void;
  menu: () => readonly MenuEntry[];
  /** What it holds shows under it, or doesn't. Absent when it holds nothing. */
  expanded?: boolean;
  expand?: (to: boolean) => void;
  /** Delete was pressed on it. */
  end?: () => void;
}
export interface Group { id: string; name?: string; note?: ReactNode; lines: Line[] }
export interface Sort { by: string; up: boolean }

/** What a table is sorted by, kept for Back. A click on the same heading turns it round. */
export function useSort(view: string, first: Sort): [Sort, (by: string, words?: boolean, up?: boolean) => void] {
  const [sort, set] = useKept<Sort>(`apps.sort.${view}`, first);
  return [sort, (by, words = false, up) => set((was) => ({ by, up: up ?? (was.by === by ? !was.up : words) }))];
}

/** The columns a table shows: the ones picked before, or those it starts with. */
export function useColumns<C extends Col>(view: string, all: readonly C[], first: readonly string[]) {
  const at = usePrefs().columns[view] ?? first, shown = useMemo(() => all.filter((c) => at.includes(c.id)), [all, at]);
  const now = () => prefs().columns[view] ?? [...first], put = (ids: readonly string[]) => setPrefs({ columns: { ...prefs().columns, [view]: [...ids] } });
  const pick = (): MenuEntry[] => all.map((c) => ({ label: c.name, on: now().includes(c.id), stay: true, run: () => put(now().includes(c.id) ? now().filter((x) => x !== c.id) : [...now(), c.id]) }));
  return { shown, pick, hide: (id: string) => put(now().filter((x) => x !== id)), reset: () => { const { [view]: _gone, ...columns } = prefs().columns; setPrefs({ columns }); }, changed: () => !!prefs().columns[view] };
}

/**
 * While a row is open, or the pointer or the keyboard is in the table, the order holds still, so the row about to be pressed
 * doesn't move away. Picking what to sort by still sorts.
 */
export function useHold(open: boolean, sort: string) {
  const [over, setOver] = useState(false), [keyed, setKeyed] = useState(false), frozen = useRef<{ sort: string; at: Map<string, number> } | null>(null);
  const box = useRef<Element | null>(null), still = open || over || keyed;
  // A focused row that goes with its process says nothing as it leaves.
  useEffect(() => { if (keyed && !box.current?.contains(document.activeElement)) setKeyed(false); });
  if (!still || frozen.current?.sort !== sort) frozen.current = null;
  return {
    /** The list as it was when it was last free to move. What's new since comes last. */
    order<T>(list: T[], keyOf: (x: T) => string): T[] {
      if (!still) return list;
      const f = (frozen.current ??= { sort, at: new Map() });
      for (const x of list) if (!f.at.has(keyOf(x))) f.at.set(keyOf(x), f.at.size);
      return [...list].sort((a, b) => f.at.get(keyOf(a))! - f.at.get(keyOf(b))!);
    },
    on: {
      onPointerEnter: () => setOver(true), onPointerLeave: () => setOver(false),
      onFocus: (e: FocusEvent) => { box.current = e.currentTarget; setKeyed(!pointerLed()); }, onBlur: (e: FocusEvent) => { if (!e.currentTarget.contains(e.relatedTarget)) setKeyed(false); },
    },
  };
}
export type Hold = ReturnType<typeof useHold>["on"];

const FIGURE = 84, WORDS = 118, MENU = 36;
const inside = (t: EventTarget, row: Element) => { const hit = t instanceof Element ? t.closest("button, a, input, [role=switch]") : null; return !!hit && row.contains(hit); };

export function Table({ label, name, all, sort, onSort, columns, more, groups, hold, empty, onEscape }: {
  label: string; /** What the first column holds, and the whole PC's figure for it. */ name: string; all?: string;
  sort: Sort; onSort: (by: string, words?: boolean, up?: boolean) => void;
  columns: ReturnType<typeof useColumns>; /** More for the menu the columns are picked from. */ more?: () => readonly MenuEntry[];
  groups: readonly Group[]; hold?: Hold; empty?: ReactNode; onEscape?: () => void;
}) {
  const box = useRef<HTMLTableElement>(null), [current, setCurrent] = useState<string | null>(null), typed = useRef({ text: "", at: 0 });
  const lines = groups.flatMap((g) => g.lines), at = new Map(lines.map((l) => [l.key, l])), latest = useRef(at);
  latest.current = at;
  const cols = columns.shown, stop = current && at.has(current) ? current : lines[0]?.key, line = (t: EventTarget) => { const row = t instanceof Element ? t.closest<HTMLElement>("tr[data-key]") : null; return row && { row, of: latest.current.get(row.dataset.key!) }; };
  const focus = (key: string | undefined) => { const el = key && [...box.current!.querySelectorAll<HTMLElement>("tr[data-key]")].find((r) => r.dataset.key === key); if (el) { el.focus(); el.scrollIntoView?.({ block: "nearest" }); } };
  const copied = (l: Line) => [l.label, ...cols.map((c) => l.cells[c.id]?.text ?? "")].join("\t");

  const click = (e: MouseEvent) => {
    const hit = line(e.target);
    if (!hit?.of || inside(e.target, hit.row) || String(window.getSelection() ?? "").trim()) return;
    hit.of.open?.((e.target as Element).closest<HTMLElement>("[data-col]")?.dataset.col);
  };
  const key = (e: KeyboardEvent) => {
    const hit = line(e.target), l = hit?.of;
    if (!l || e.target !== hit.row || e.altKey) return;
    if (e.ctrlKey || e.metaKey) { if (e.key.toLowerCase() === "c" && !String(window.getSelection() ?? "").trim()) { e.preventDefault(); copy(copied(l)); } return; }
    const i = lines.indexOf(l), page = 12, to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: lines.length - 1, PageDown: i + page, PageUp: i - page }[e.key];
    if (to !== undefined) focus(lines[Math.max(0, Math.min(lines.length - 1, to))].key);
    else if (e.key === "Enter") l.open?.();
    else if (e.key === "Delete") l.end?.();
    else if (e.key === "ArrowRight") { if (l.expanded === false) l.expand?.(true); else if (l.expanded && lines[i + 1]?.sub) focus(lines[i + 1].key); }
    else if (e.key === "ArrowLeft") { if (l.expanded) l.expand?.(false); else if (l.sub) focus(lines.slice(0, i).reverse().find((x) => !x.sub)?.key); }
    else if (e.key === "Escape") { if (!onEscape) return; onEscape(); }
    else if (e.key.length === 1 && (e.key !== " " || typed.current.text)) {
      // Letters typed one after another make a word; the same one again goes on to the next.
      const soon = Date.now() - typed.current.at < 800, text = (soon ? typed.current.text : "") + e.key.toLowerCase(), one = [...text].every((c) => c === text[0]) ? text[0] : text;
      typed.current = { text, at: Date.now() };
      const from = one.length === 1 ? i + 1 : i, found = lines.map((_, k) => lines[(from + k) % lines.length]).find((x) => x.label.toLowerCase().startsWith(one));
      if (found) focus(found.key);
    } else if (e.key === " ") l.open?.();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const choose = (): MenuEntry[] => [...columns.pick(), "line", ...(more?.() ?? []), columns.changed() && { label: "Put the columns back", run: columns.reset }];
  const heading = (c: Pick<Col, "id" | "name" | "words">, first?: boolean) => menuOn(c.name, () => [
    { label: c.words ? "Sort A to Z" : "Sort least first", on: sort.by === c.id && sort.up, run: () => onSort(c.id, c.words, true) },
    { label: c.words ? "Sort Z to A" : "Sort most first", on: sort.by === c.id && !sort.up, run: () => onSort(c.id, c.words, false) },
    "line", !first && { label: `Hide ${c.name.toLowerCase()}`, run: () => columns.hide(c.id) }, { label: "Choose columns", more: choose() },
  ]);
  const head = (c: Col, first?: boolean) => {
    const [n, unit] = c.all === undefined ? ["", ""] : /^([\d.,]+)\s?(\D+|of .+)$/.exec(c.all)?.slice(1) ?? [c.all, ""], on = sort.by === c.id;
    return (
      <th key={c.id} role="columnheader" scope="col" aria-sort={on ? (sort.up ? "ascending" : "descending") : "none"} className={first || c.words ? "is-words" : undefined} {...heading(first ? { ...c, words: true } : c, first)}>
        <button type="button" className="rn-col" onClick={() => onSort(c.id, first || c.words)}>
          <b className={c.look ? "is-look" : undefined}>{n}{unit && <small className={unit === "%" ? "is-tight" : undefined}>{unit}</small>}</b>{" "}
          <span>{c.name}<svg viewBox="0 0 20 20" aria-hidden="true" data-on={on || undefined}><path d={on && sort.up ? "m6 12 4-4 4 4" : "m6 8 4 4 4-4"} /></svg></span>
        </button>
      </th>
    );
  };
  const widths = cols.map((c) => c.wide ?? (c.words ? WORDS : FIGURE));
  return (
    <div className="rn-pane" {...hold}>
      <table ref={box} role="treegrid" aria-label={label} className="rn-t" style={{ "--rn-cols": `minmax(var(--rn-name), 1fr) ${cols.map((c, i) => `minmax(calc(${widths[i]}px - var(--rn-tight)), ${c.words ? ".7fr" : `${widths[i] + 6}px`})`).join(" ")} ${MENU}px`, "--rn-min": `calc(var(--rn-name) + ${widths.reduce((a, b) => a + b, MENU)}px - ${cols.length} * var(--rn-tight))` } as CSSProperties}
        onClick={click} onKeyDown={key} onFocus={(e) => { const hit = line(e.target); if (hit?.of) setCurrent(hit.of.key); }}>
        <thead role="rowgroup"><tr role="row">
          {head({ id: "name", name, all }, true)}
          {cols.map((c) => head(c))}
          <th role="columnheader" className="rn-pick"><MenuButton label="Choose columns" items={choose} className="more-btn"><svg className="is-line" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4.5h12v11H4zM8 4.5v11M12 4.5v11" /></svg></MenuButton></th>
        </tr></thead>
        {groups.map((g) => (g.lines.length > 0 || g.note) && (
          <tbody key={g.id} role="rowgroup" aria-label={g.name}>
            {g.name && <tr role="row" className="rn-g"><th role="rowheader" scope="rowgroup"><span>{`${g.name} (${g.lines.filter((l) => !l.sub).length})`}</span>{g.note}</th></tr>}
            {g.lines.map((l) => <Row key={l.key} line={l} cols={cols} stop={l.key === stop} find={latest} />)}
          </tbody>
        ))}
      </table>
      {!lines.length && empty && <p className="rn-none muted">{empty}</p>}
    </div>
  );
}

const Row = memo(function Row({ line: l, cols, stop, find }: { line: Line; cols: readonly Col[]; stop: boolean; find: { current: Map<string, Line> } }) {
  // What a press does is looked up as it's made, so a row that looks the same isn't drawn again for a newer way to do it.
  const now = () => find.current.get(l.key) ?? l, items = () => now().menu();
  return (
    <tr role="row" data-key={l.key} id={`rn-${l.key}`} tabIndex={stop ? 0 : -1} aria-level={l.sub ? 2 : 1} aria-expanded={l.expanded} className={`rn-row${l.sub ? " is-sub" : ""}${l.open ? "" : " is-still"}${l.className ? ` ${l.className}` : ""}`} {...menuOn(l.label, items)}>
      <th role="rowheader" scope="row" className="rn-who">
        {l.expanded === undefined ? <i className="rn-chev" /> : <button type="button" className="rn-chev" tabIndex={-1} aria-label={`${l.expanded ? "Hide" : "Show"} what's in ${l.label}`} onClick={() => now().expand?.(!l.expanded)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 6 4 4-4 4" /></svg></button>}
        {l.icon}
        <span className="rn-name">{l.name}</span>
      </th>
      {cols.map((c) => { const x = l.cells[c.id]; return <td key={c.id} role="gridcell" data-col={c.id} aria-label={x?.draw ? undefined : `${c.name} ${x?.text || "not known"}`} className={`rn-cell${c.words ? " is-words" : ""}${x?.quiet ? " is-quiet" : ""}`} title={c.words && x?.text ? x.text : undefined} style={x?.share === undefined ? undefined : { "--share": Math.sqrt(Math.min(1, Math.max(0, x.share))).toFixed(3) } as CSSProperties}>{x?.draw ?? <span>{x?.text}</span>}</td>; })}
      <td role="gridcell" className="rn-more"><RowMenu label={l.label} items={items} tabIndex={stop ? 0 : -1} /></td>
    </tr>
  );
}, (a, b) => a.stop === b.stop && a.cols.length === b.cols.length && a.cols.every((c, i) => c.id === b.cols[i].id) && a.line.key === b.line.key && a.line.label === b.line.label && a.line.look === b.line.look && a.line.expanded === b.line.expanded && a.line.className === b.line.className && !a.line.open === !b.line.open
  && b.cols.every((c) => a.line.cells[c.id]?.text === b.line.cells[c.id]?.text && Math.abs((a.line.cells[c.id]?.share ?? 0) - (b.line.cells[c.id]?.share ?? 0)) < 0.002));
