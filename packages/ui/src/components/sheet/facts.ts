// What a part's page counts, finds and copies: every value of its sheets as a flat list, a table's rows one by one.
import { isTable, type SensorRow, type SensorType, type Sheet, type SheetRow, type Why } from "@rig/core";

export interface Entry {
  key: string;
  /** Where it lives, as the person would look for it: "Clocks", "Sensors, now". */
  where: string;
  label: string;
  /** Its value in words, or the reason there is none. */
  text: string;
  none?: boolean;
  /** The words it's found by besides its name and value. */
  what?: string;
}

/** A long list keeps its items apart, so finding one shows that one and not the other two hundred. */
const LONG_LIST = 12;
const cells = (row: (string | number | null)[]) => row.map((c) => (c === null ? "" : typeof c === "number" ? c.toLocaleString("en-US") : c));

const entriesOfRow = (r: SheetRow, where: string): Entry[] => {
  const one = (key: string, label: string, text: string): Entry => ({ key: `${r.id}${key}`, where, label, text, ...(r.what ? { what: r.what } : {}) });
  if (r.value === undefined) return [{ ...one("", r.label, r.say ?? ""), none: true }];
  const under = `${where}, ${r.label}`;
  // A drive's counters go by their names, not by their numbers, with what they read. The raw bytes are in the table.
  if (isTable(r.value) && r.value.cols[0] === "ID" && r.value.cols[1] === "Counter") {
    const { cols, rows } = r.value, value = Math.max(cols.indexOf("Value"), cols.indexOf("Raw")), marks = ["Now", "Worst", "Limit"].filter((c) => cols.includes(c));
    return rows.map((row, i) => { const c = cells(row); return { ...one(`#${i}`, c[1], [c[value], ...marks.map((m) => `${m.toLowerCase()} ${c[cols.indexOf(m)]}`)].join(", ")), where: under }; });
  }
  if (isTable(r.value)) return r.value.rows.map((row, i) => { const [name, ...rest] = cells(row); return { ...one(`#${i}`, name || r.label, rest.filter(Boolean).join(", ") || name), where: under }; });
  if (Array.isArray(r.value) && r.value.length > LONG_LIST) return r.value.map((v, i) => ({ ...one(`#${i}`, r.label, v), where: under }));
  return [one("", r.label, r.text!)];
};

export const entriesOf = (sheet: Sheet, name?: string): Entry[] =>
  sheet.groups.flatMap((g) => g.rows.flatMap((r) => entriesOfRow(r, name ? `${name}, ${g.title}` : g.title))).map((e) => (name ? { ...e, key: `${sheet.id}:${e.key}` } : e));

/** The entries a search finds: every word typed, anywhere in the name, the value or what it means. Names first. */
export function found(entries: readonly Entry[], q: string): Entry[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  // "1750" is how a person types 1,750.
  const has = (s: string) => { const low = s.toLowerCase(), bare = low.replace(/(\d),(?=\d{3})/g, "$1"); return words.every((w) => low.includes(w) || bare.includes(w)); };
  const near = entries.filter((e) => has(`${e.where} ${e.label} ${e.text}`));
  return near.length ? near : entries.filter((e) => has(`${e.label} ${e.text} ${e.what ?? ""}`));
}

/** How many values a sheet has: a table counts its rows, a list counts once. */
export const valuesIn = (rows: readonly SheetRow[]) => rows.reduce((n, r) => n + (r.value === undefined ? 0 : isTable(r.value) ? r.value.rows.length : 1), 0);

const many = (n: number, one: string, more: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : more}`;
export const valueWords = (n: number) => many(n, "value", "values");

/** One reason for each way forward, in the order they're said. Every other reason is the part's own. */
const WAYS: [Why, (n: number) => string][] = [
  ["pawnio", (n) => `${many(n, "more needs", "more need")} the sensor driver`],
  ["admin", (n) => `${many(n, "more needs", "more need")} admin rights`],
  ["old", (n) => `${n} more with the newest Rig`],
  ["here", (n) => `${n} more only on the PC`],
  ["asleep", (n) => `${n} more once it wakes`],
];
/**
 * The line a card folds its missing values under: "2 more with no value for this card". `what` is "this card". The
 * reason may be the part's, its driver's or Rig's own, so the line blames none of them and each row under it says which.
 */
export function moreWords(rows: readonly Pick<SheetRow, "why">[], what: string): string {
  const said = WAYS.flatMap(([why, words]) => { const n = rows.filter((r) => r.why === why).length; return n ? [words(n)] : []; });
  const rest = rows.filter((r) => !WAYS.some(([why]) => why === r.why));
  if (rest.length) said.push(rest.every((r) => r.why === "nofigure") ? `${rest.length} more nobody has published yet` : `${rest.length} more with no value for ${what}`);
  return said.map((s, i) => (i ? s.replace(" more ", " ") : s)).join(", ");
}

const tableText = (r: SheetRow): string | null => (isTable(r.value) ? [r.label, r.value.cols.join("\t"), ...r.value.rows.map((x) => cells(x).join("\t"))].join("\n") : null);
/** Rows as plain text. Serial numbers stay out of what's copied to be shared. */
export const rowsText = (rows: readonly SheetRow[]) => rows.filter((r) => r.value !== undefined && !r.serial).map((r) => tableText(r) ?? `${r.label}: ${r.text}`).join("\n");
export const sheetText = (sheets: readonly { name: string; sheet: Sheet }[], by: string) =>
  [by, ...sheets.flatMap(({ name, sheet }) => [name, ...sheet.groups.map((g) => [g.title, rowsText(g.rows)]).filter(([, t]) => t).map(([h, t]) => `${h}\n${t}`)])].join("\n\n");

/** What a sensor reads, split from its unit so the unit keeps a place of its own. Each kind always has the same decimals, so a figure keeps its width. */
const DIGITS: Partial<Record<SensorType, number>> = { clock: 1, temperature: 1, power: 1, voltage: 3, current: 1, data: 1, throughput: 1, energy: 1, timespan: 1, flow: 1, humidity: 0, noise: 1, frequency: 1, factor: 2, conductivity: 0 };
const UNITS: Partial<Record<SensorType, string>> = { clock: "MHz", temperature: "°C", power: "W", voltage: "V", current: "A", fan: "rpm", load: "%", control: "%", level: "%", data: "GB", throughput: "MB/s", energy: "Wh", flow: "L/h", humidity: "%", noise: "dBA", frequency: "Hz", timespan: "h", conductivity: "µS/cm" };
/** A card's memory and the PC's are counted in MB, as GPU-Z does: a gigabyte hides what a game adds. A drive's data stays in GB. */
const inMb = (type: SensorType, part?: string) => type === "data" && (part === "gpu" || part === "ram");
/** `whole`: a count, with nothing after its point. A multiplier passes through whole numbers and keeps its decimals there. */
export function figure(value: number, type: SensorType, part?: string, whole = Number.isInteger(value)): string {
  const mb = inMb(type, part), d = mb || (type === "factor" && whole) ? 0 : DIGITS[type] ?? 0;
  const n = mb ? value * 1024 : type === "throughput" ? value / 1e6 : type === "energy" ? value / 1000 : type === "timespan" ? value / 3600 : value;
  return n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}
export const unitOf = (type: SensorType, part?: string) => (inMb(type, part) ? "MB" : UNITS[type] ?? "");

/** `of`: whose sensors, where the page has several units. */
export const sensorEntries = (rows: readonly SensorRow[], of?: string): Entry[] =>
  rows.flatMap(({ reading: r, label, what }) => (r?.value == null ? [] : [{ key: `sensor:${r.id}`, where: of ? `${of}, sensors now` : "Sensors, now", label, text: r.text ?? `${figure(r.value, r.type, r.part)} ${unitOf(r.type, r.part)}`.trim(), ...(what ? { what } : {}) }]));
