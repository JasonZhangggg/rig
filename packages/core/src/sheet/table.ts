// A fact's table as a person reads it: a column that never varies leaves the table and stands once over it, a column with
// nothing in it goes, and rows that only count up are one row ("1 to 8"). Every value is still in it, and Copy gives the
// table as it came.
import { mhzDigits } from "../units";
import type { FactTable } from "./model";

const UNIT = /^(.*?) ?\b(KB|MB|MHz|MT\/s|bytes)$/;
const amount = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
/** 256 as "256 KB", 12288 as "12 MB". */
const sizeWords = (kb: number) => (kb < 1024 ? `${amount(kb)} KB` : kb < 1048576 ? `${amount(kb / 1024)} MB` : `${amount(kb / 1048576)} GB`);
/** Words with their large sizes in KB said in MB. */
export const sizesIn = (s: string) => s.replace(/(?<![\d.,])(\d[\d,]*) KB\b/g, (was, n: string) => { const kb = Number(n.replace(/,/g, "")); return kb < 1024 ? was : sizeWords(kb); });

type Cell = string | number | null;
/** A cell on its own: its column may hold the unit. */
export function cellWords(col: string, c: Cell): string {
  if (c === null || typeof c === "string") return c ?? "";
  return /\b(MHz|MT\/s)$/.test(col) ? mhzDigits(c, 1) : c.toLocaleString("en-US");
}

/** A value with its column's name, for a line: "Base MHz" and 3000 are "Base", "3000 MHz". */
export interface NamedValue { name: string; value: string }
export interface TidyTable {
  /** What's left of it as a table. Empty when a line says it all. */
  cols: string[];
  rows: string[][];
  /** A table that came down to one row, or to one column, as a line. */
  line: NamedValue[];
  /** The columns every row has the same in. */
  same: NamedValue[];
  /** The columns no row has anything in. */
  none: string[];
}

const COUNT = /^((?:\D*[^\d.,-])?)(0|[1-9]\d*)(?:-(\d+))?$/;
/** A cell that is a number, or a name with one after it: "7", "2-3", "Fan #1", "A2". */
const counted = (s: string) => { const m = COUNT.exec(s); return m && { name: m[1], from: Number(m[2]), to: Number(m[3] ?? m[2]) }; };
/** Whether the second cell counts on from the first by the same step: "0-1" and "2-3". */
function follows(a: string, b: string): boolean {
  const x = counted(a), y = counted(b);
  return !!x && !!y && x.name === y.name && y.from === x.to + 1 && y.to - y.from === x.to - x.from;
}
/** "1 to 8", "Fan #1 to 4", "P0 to P2". */
function span(a: string, b: string): string {
  const x = counted(a)!, y = counted(b)!;
  return `${x.name}${x.from} to ${/[a-z]$/i.test(x.name) ? x.name : ""}${y.to}`;
}

/** Runs of rows where every cell stays the same or counts up all the way, each as one row. */
function collapsed(rows: string[][]): string[][] {
  const runs: { first: string[]; last: string[]; counts?: boolean[] }[] = [];
  for (const r of rows) {
    const run = runs[runs.length - 1], counts = run && r.map((c, i) => c !== run.last[i]);
    const goes = counts?.some(Boolean) && counts.every((on, i) => (!on || follows(run.last[i], r[i])) && (!run.counts || run.counts[i] === on));
    if (goes) { run.last = r; run.counts = counts; } else runs.push({ first: r, last: r });
  }
  return runs.map((x) => x.first.map((c, i) => (x.counts?.[i] ? span(c, x.last[i]) : c)));
}

const SPAN = /^\d+ to \d+$/;
/** A column and its value as a line says them: "Cores 1 to 8", "L2 256 KB". */
function named(col: string, value: string): NamedValue {
  const [, name, unit] = UNIT.exec(col) ?? [];
  if (unit && /\d$/.test(value)) return { name: name || "Speed", value: `${value} ${unit}` };
  // "Heap", "Heap 0".
  if (value.startsWith(`${col} `)) return { name: "", value };
  return { name: SPAN.test(value) && !/s$/.test(col) ? `${col}s` : col, value };
}

export function tidyTable(t: FactTable): TidyTable {
  const all = t.cols.map((col, i) => {
    const [, name, unit] = UNIT.exec(col) ?? [];
    const size = (unit === "KB" || unit === "MB") && t.rows.every((r) => typeof r[i] !== "string");
    return { col: size ? name || "Size" : col, cells: t.rows.map((r) => { const c = r[i]; return size && typeof c === "number" ? sizeWords(unit === "MB" ? c * 1024 : c) : sizesIn(cellWords(col, c)); }) };
  });
  const has = all.filter((c) => c.cells.some(Boolean)), fixed = (c: { cells: string[] }) => t.rows.length > 1 && c.cells.every((x) => x === c.cells[0]);
  const vary = has.some((c) => !fixed(c)) ? has.filter((c) => !fixed(c)) : has;
  const rows = collapsed(t.rows.map((_, i) => vary.map((c) => c.cells[i])));
  const line = rows.length === 1 || vary.length === 1 ? vary.map((c, i) => named(c.col, rows.map((r) => r[i]).filter(Boolean).join(", "))).filter((v) => v.value) : [];
  return {
    cols: line.length ? [] : vary.map((c) => c.col), rows: line.length ? [] : rows, line,
    same: has.filter((c) => !vary.includes(c)).map((c) => named(c.col, c.cells[0])),
    none: all.filter((c) => !has.includes(c)).map((c) => c.col),
  };
}
