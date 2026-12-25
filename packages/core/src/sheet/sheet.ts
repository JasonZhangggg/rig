// Turns what the helper answered for a part into its sheet: every field of the part's table, in order, each with its
// value in words or the reason there is none. Published figures and the ones Rig works out are filled in here, so the
// app, the website and Ask all say the same.

import { fieldsOf } from "./fields";
import { isNoValue, isTable, type FactFormat, type FactFrom, type FactKind, type FactValue, type FieldDef, type NoValue, type Sheet, type SheetRow, type UnitFacts, type Why } from "./model";
import { mhzDigits } from "../units";
import { sizesIn } from "./table";
import { derived } from "./derive";
import type { FigureId, ReadingId } from "./factIds";

/** The usual words for each reason. A reader's own `say` wins. */
export const whyWords: Record<Why, string> = {
  unsupported: "Not reported by this part",
  admin: "Needs admin rights",
  pawnio: "Needs the sensor driver",
  driver: "Needs the maker's driver",
  asleep: "Asleep now",
  failed: "Asked, but no answer",
  nofigure: "No published figure",
  here: "Shown in Rig on the PC itself",
  old: "Update Rig on this PC to see it",
};

const grouped = (n: number, digits = 0) => n.toLocaleString("en-US", { maximumFractionDigits: digits });
const trim = (n: number, digits: number) => String(Number(n.toFixed(digits)));

const units: Record<Exclude<FactFormat, "text" | "yesno" | "onoff" | "date" | "list" | "table">, (n: number) => string> = {
  count: (n) => grouped(n),
  hz: (n) => `${trim(n, 2)} Hz`,
  mhz: (n) => `${mhzDigits(n, 1)} MHz`,
  mts: (n) => `${Math.round(n)} MT/s`,
  // As drives are sold: a TB is 10^12 bytes.
  bytes: (n) => (n >= 1e12 ? `${grouped(n / 1e12, 1)} TB` : n >= 1e9 ? `${grouped(n / 1e9, 1)} GB` : `${grouped(n / 1e6, 1)} MB`),
  mb: (n) => (n >= 1024 && n % 1024 === 0 ? `${grouped(n / 1024)} GB` : n < 1 ? `${grouped(n * 1024)} KB` : `${grouped(n, 1)} MB`),
  gb: (n) => `${grouped(n, 1)} GB`,
  gbps: (n) => `${grouped(n, 1)} GB/s`,
  watts: (n) => `${grouped(n, 1)} W`,
  volts: (n) => `${trim(n, 3)} V`,
  celsius: (n) => `${grouped(n, 1)}°C`,
  percent: (n) => `${grouped(n, 1)}%`,
  nm: (n) => `${trim(n, 1)} nm`,
  mm2: (n) => `${trim(n, 1)} mm²`,
  millions: (n) => (n >= 1000 ? `${trim(n / 1000, 1)} billion` : `${grouped(n)} million`),
  ms: (n) => `${grouped(n, 1)} ms`,
  ns: (n) => `${trim(n, 2)} ns`,
  hours: (n) => `${grouped(n)} hours`,
  rpm: (n) => `${grouped(n)} rpm`,
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2020-10-29" as "Oct 29, 2020", and only as much as is known: "2023-02" as "Feb 2023", "2022-Q2" as "Q2 2022". */
export function factDate(s: string): string {
  const quarter = /^(\d{4})-Q([1-4])$/.exec(s);
  if (quarter) return `Q${quarter[2]} ${quarter[1]}`;
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(s);
  if (!m) return s;
  const month = m[2] ? MONTHS[Number(m[2]) - 1] : undefined;
  return month ? `${month} ${m[3] ? `${Number(m[3])}, ` : ""}${m[1]}` : m[1];
}

/** A value in words, as its field writes it. */
export function factWords(v: FactValue, as: FactFormat = "text"): string {
  if (isTable(v)) return v.rows.length === 1 ? "1 row" : `${grouped(v.rows.length)} rows`;
  if (Array.isArray(v)) return sizesIn(v.join(", "));
  if (typeof v === "boolean") return as === "onoff" ? (v ? "On" : "Off") : v ? "Yes" : "No";
  if (typeof v === "string") return as === "date" ? factDate(v) : sizesIn(v);
  return as in units ? units[as as keyof typeof units](v) : String(v);
}

/** Every value a field can hold for a unit, by where it's from, the first one that has it. */
function answer(unit: UnitFacts, f: FieldDef): { value?: FactValue; no?: NoValue; from: FactFrom } {
  let no: NoValue | undefined;
  for (const from of f.from) {
    if (from === "pc") {
      const v = unit.facts[f.id];
      if (v === undefined || v === null) no ??= { why: "old" };
      else if (isNoValue(v)) no ??= v;
      else return { value: v, from };
    } else {
      const v = derived(f.id, unit, from);
      if (v !== undefined && !isNoValue(v)) return { value: v, from };
      // Worked out on the PC before the list it came from was left behind (withoutPrivate).
      const sent = unit.facts[f.id];
      if (sent !== undefined && !isNoValue(sent)) return { value: sent, from };
      // The part's own answer says more than the lack of a published figure.
      no ??= isNoValue(v) ? v : { why: from === "list" ? "nofigure" : "unsupported" };
    }
  }
  return { no: no ?? { why: "unsupported" }, from: f.from[0] };
}

/** What's said beside a value that isn't read from this PC. A limit read here says so in its label. */
const saidOf = (f: FieldDef, from: FactFrom) => (f.is === "guess" ? "likely" : from === "list" ? f.source ?? "looked up" : f.is === "model" ? "looked up" : undefined);

const row = (unit: UnitFacts, f: FieldDef): SheetRow => {
  const { value, no, from } = answer(unit, f), said = value === undefined ? undefined : saidOf(f, from);
  return {
    id: f.id, label: f.label, from, is: f.is, ...(said ? { said } : {}), ...(f.what ? { what: f.what } : {}), ...(f.here === "serial" ? { serial: true } : {}),
    ...(value !== undefined ? { value, text: factWords(value, f.as) } : { why: no!.why, say: no!.say ?? whyWords[no!.why] }),
  };
};

/** The groups of the part's table that this unit has: a drive's NVMe facts are only for an NVMe drive. */
export const groupsFor = (unit: UnitFacts) => fieldsOf(unit.part).groups.filter((g) => !g.only || (unit.kind !== undefined && g.only.includes(unit.kind)));

/** A unit's sheet: every field its part's table lists. */
export function sheetOf(unit: UnitFacts): Sheet {
  return {
    part: unit.part, id: unit.id, name: unit.name, ...(unit.main ? { main: true } : {}),
    groups: groupsFor(unit).map((g) => ({ id: g.id, title: g.title, ...(g.deep ? { deep: true } : {}), rows: g.fields.map((f) => row(unit, f)) })),
  };
}

/** Any fact as its row, which says what it is. For code that walks the table; a place that knows its id asks factOf or figureOf. */
export const factRow = (unit: UnitFacts | undefined, id: string): SheetRow | undefined => {
  const f = unit && groupsFor(unit).flatMap((g) => g.fields).find((x) => x.id === id);
  return f && row(unit, f);
};

/** One fact of a unit as it is: read here, or worked out from what was. Undefined when it has none. */
export const factOf = (unit: UnitFacts | undefined, id: ReadingId): FactValue | undefined => factRow(unit, id)?.value;

/** One that isn't a reading: a limit, a published figure or a guess, with what must be said beside it. */
export interface Figure<T extends FactValue = FactValue> { value: T; text: string; is: FactKind; said?: string }
export function figureOf(unit: UnitFacts | undefined, id: FigureId): Figure | undefined {
  const r = factRow(unit, id);
  return r?.value === undefined ? undefined : { value: r.value, text: r.text!, is: r.is, ...(r.said ? { said: r.said } : {}) };
}
/** The same, where it's a number. */
export function limitOf(unit: UnitFacts | undefined, id: FigureId): number | undefined {
  const v = figureOf(unit, id)?.value;
  return typeof v === "number" ? v : undefined;
}

/** The units of a part, the one its page is about first. */
export const unitsOf = (units: readonly UnitFacts[] | undefined, part: UnitFacts["part"]) =>
  (units ?? []).filter((u) => u.part === part).sort((a, b) => Number(!!b.main) - Number(!!a.main));

/** What may leave the PC with an upload, a report or a question to the AI: serial numbers and long lists stay. */
export function withoutPrivate(units: readonly UnitFacts[], keep: "none" | "long" = "none"): UnitFacts[] {
  // Windows' id for a device often ends in its serial number, and a network card's in its MAC address. A number tells units apart as well.
  const nth: Partial<Record<UnitFacts["part"], number>> = {};
  return units.map((u) => {
    const at = nth[u.part] = (nth[u.part] ?? 0) + 1, id = /[\\{]/.test(u.id) ? `${u.part}-${at}` : u.id;
    const stays = fieldsOf(u.part).groups.flatMap((g) => g.fields).filter((f) => f.here && !(keep === "long" && f.here === "long"));
    const facts = { ...u.facts };
    // What Rig works out from a list that stays goes along in its place, or the website couldn't show it.
    if (stays.some((f) => isTable(facts[f.id]))) for (const f of groupsFor(u).flatMap((g) => g.fields)) {
      if (!f.from.includes("sum")) continue;
      const { value, from } = answer(u, f);
      if (value !== undefined && from === "sum") facts[f.id] = value;
    }
    for (const f of stays) if (facts[f.id] !== undefined && !isNoValue(facts[f.id])) facts[f.id] = { why: "here" };
    return { ...u, id, facts };
  });
}
