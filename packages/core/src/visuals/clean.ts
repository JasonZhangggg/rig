// Visuals read back from a saved chat. A chat is a file on the device, and a newer Rig may have written it, so each one
// is checked field by field for what its drawing needs, and one that doesn't fit is left out rather than half drawn.

import type { Drawing, FigureUnit, ShownVisual, Visual } from "./types";

type Raw = Record<string, unknown>;
type Check = (v: unknown) => boolean;
const obj = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
const num: Check = (v) => typeof v === "number" && Number.isFinite(v);
/** A moment a date can hold. */
const when: Check = (v) => num(v) && Math.abs(v as number) <= 8.64e15;
const UNITS: Record<FigureUnit, true> = { temp: true, percent: true, rpm: true, hours: true, times: true, seconds: true, gb: true };
const unit: Check = (v) => typeof v === "string" && Object.hasOwn(UNITS, v);
const some = (c: Check, max?: number): Check => (v) => list(c, max)(v) && (v as unknown[]).length > 0;
const str: Check = (v) => typeof v === "string" && v.length <= 400;
const or = (c: Check, other: unknown): Check => (v) => v === other || c(v);
const one = (...of: string[]): Check => (v) => of.includes(v as string);
/** Pins along a header: small, as the drawing makes one of each. */
const count: Check = (v) => Number.isInteger(v) && (v as number) > 0 && (v as number) <= 40;
const list = (c: Check, max = 400): Check => (v) => Array.isArray(v) && v.length <= max && v.every(c);
/** An object with these fields; `?` at the end of a name means it may be missing. */
const has = (fields: Record<string, Check>): Check => (v) => obj(v) && Object.entries(fields).every(([k, c]) => (k.endsWith("?") ? v[k.slice(0, -1)] === undefined || c(v[k.slice(0, -1)]) : c(v[k])));

const span = has({ from: when, to: when });
const point: Check = (v) => Array.isArray(v) && v.length > 1 && v.length < 8 && when(v[0]) && v.slice(1).every(or(num, null));
const DRAWINGS: Record<Drawing, Check> = {
  lines: has({ unit, lines: some(has({ name: str, high: or(num, null), usual: or(num, null) }), 6), points: list(point, 2000), "limit?": has({ v: num }), "peak?": has({ t: when, v: num }), "marks?": list(has({ t: when, label: str })), "gaps?": list(span), "spans?": list(span) }),
  pairs: has({ unit, "of?": has({ v: num }), was: str, now: str, rows: some(has({ name: str, was: num, now: num })) }),
  bars: has({ unit, rows: some(has({ name: str, v: num, "of?": num, "usual?": num, "says?": str })) }),
  columns: has({ unit, each: str, cols: some(has({ t: when, v: or(num, null) })), "lead?": num, "sum?": num }),
  events: has({ rows: some(has({ t: when, title: str, "says?": str, "times?": num })) }),
  space: has({ total: num, free: num, parts: list(has({ name: str, gb: num, "top?": list(has({ name: str, gb: num })) })) }),
  board: has({ board: has({ w: num, h: num, form: one("atx", "matx", "itx", "eatx"), source: str, items: list(has({ id: str, name: str, kind: str, label: str, u: num, v: num, w: num, h: num, "pins?": has({ cols: count, rows: count }) })) }), spots: list(str), label: str }),
  pins: has({ cols: count, rows: count, pins: list(has({ n: num, name: or(str, null) })) }),
  ports: has({ ports: list(has({ kind: str, name: str, state: one("used", "free", "maybe", "unknown"), "count?": num, "holds?": str })) }),
  page: has({ manualId: str, page: num, "find?": str }),
  table: has({ head: list(str, 8), rows: some(list(str, 8)), "figures?": list(num, 8), "lead?": num }),
};
const base = has({ title: str, "span?": span, "sub?": str, "note?": str, "open?": str });

const isVisual = (v: unknown): v is Visual => obj(v) && base(v) && typeof v.kind === "string" && Object.hasOwn(DRAWINGS, v.kind) && DRAWINGS[v.kind as Drawing](v);

/** The visuals of a saved answer that this Rig can draw, where each came in its text. */
export function cleanVisuals(raw: unknown): ShownVisual[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r) => (obj(r) && num(r.at) && isVisual(r.visual) ? [{ at: r.at as number, visual: r.visual }] : []));
}
