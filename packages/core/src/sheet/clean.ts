// What the helper answers is outside data (a drive or a monitor writes its own name), so it's held to the table here:
// only the facts the table lists, in shapes a sheet can draw, with their length bounded.

import { fieldsOf, sheetParts } from "./fields";
import type { FactTable, FactValue, NoValue, PartFactsReply, SheetPart, UnitFacts, Why } from "./model";
import { whyWords } from "./sheet";

const MAX_TEXT = 400, MAX_LIST = 600, MAX_ROWS = 400, MAX_UNITS = 64;
// eslint-disable-next-line no-control-regex
const words = (s: string) => s.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function value(v: unknown): FactValue | NoValue | undefined {
  if (typeof v === "string") return words(v) || undefined;
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "boolean") return v;
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string").slice(0, MAX_LIST).map(words).filter(Boolean);
  if (!obj(v)) return undefined;
  if (typeof v.why === "string") return v.why in whyWords ? { why: v.why as Why, ...(typeof v.say === "string" && words(v.say) ? { say: words(v.say) } : {}) } : { why: "failed" };
  if (Array.isArray(v.cols) && Array.isArray(v.rows)) {
    const cols = v.cols.map((c) => words(String(c)));
    const cell = (c: unknown) => (typeof c === "string" ? words(c) : typeof c === "number" && Number.isFinite(c) ? c : null);
    return { cols, rows: v.rows.filter(Array.isArray).slice(0, MAX_ROWS).map((r) => cols.map((_, i) => cell(r[i]))) } satisfies FactTable;
  }
  return undefined;
}

export function cleanPartFacts(raw: unknown, now: number): PartFactsReply {
  const r = obj(raw) ? raw : {};
  const units = (Array.isArray(r.units) ? r.units : []).filter(obj).slice(0, MAX_UNITS).flatMap((u): UnitFacts[] => {
    if (!sheetParts.includes(u.part as SheetPart) || typeof u.id !== "string") return [];
    const part = u.part as SheetPart, facts: UnitFacts["facts"] = {};
    if (obj(u.facts)) for (const f of fieldsOf(part).groups.flatMap((g) => g.fields)) {
      // Listed but unreadable is an answer too, and not the same as a helper that never heard of it.
      if (Object.hasOwn(u.facts, f.id)) facts[f.id] = value(u.facts[f.id]) ?? { why: "failed" };
    }
    return [{ part, id: words(u.id), name: typeof u.name === "string" ? words(u.name) : "", ...(u.main === true ? { main: true } : {}), ...(typeof u.kind === "string" ? { kind: words(u.kind) } : {}), facts }];
  });
  return { reading: r.reading === true, at: typeof r.at === "number" ? r.at : now, units };
}
