// What a part's page counts, finds and copies: every value of its sheets as a flat list, a table's rows one by one.
import { cellWords, isTable, type FactTable, type SensorRow, type SensorType, type Sheet, type SheetRow } from "@rig/core";

/** A table's column as it's shown: the helper calls what something reads at the moment "Now". */
export const colName = (c: string) => (c === "Now" ? "Current" : c === "Link now" ? "Link" : c);

export interface Entry {
  key: string;
  /** The fact it's from, or the sensor, and whose it is on a page with several units. */
  id: string;
  unit: string;
  /** Where it lives, as the person would look for it: "Clocks", "Sensors". */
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
const cells = (t: FactTable, row: FactTable["rows"][number]) => row.map((c, i) => cellWords(t.cols[i], c));

const entriesOfRow = (r: SheetRow, where: string, unit: string): Entry[] => {
  const one = (key: string, label: string, text: string): Entry => ({ key: `${r.id}${key}`, id: r.id, unit, where, label, text, ...(r.what ? { what: r.what } : {}) });
  if (r.value === undefined) return [{ ...one("", r.label, r.say ?? ""), none: true }];
  const under = `${where}, ${r.label}`;
  // A drive's counters go by their names, not by their numbers, with what they read. The raw bytes are in the table.
  if (isTable(r.value) && r.value.cols[0] === "ID" && r.value.cols[1] === "Counter") {
    const t = r.value, { cols, rows } = t, value = Math.max(cols.indexOf("Value"), cols.indexOf("Raw")), marks = ["Now", "Worst", "Limit"].filter((c) => cols.includes(c));
    return rows.map((row, i) => { const c = cells(t, row); return { ...one(`#${i}`, c[1], [c[value], ...marks.map((m) => `${colName(m).toLowerCase()} ${c[cols.indexOf(m)]}`)].join(", ")), where: under }; });
  }
  if (isTable(r.value)) { const t = r.value; return t.rows.map((row, i) => { const [name, ...rest] = cells(t, row); return { ...one(`#${i}`, name || r.label, rest.filter(Boolean).join(", ") || name), where: under }; }); }
  if (Array.isArray(r.value) && r.value.length > LONG_LIST) return r.value.map((v, i) => ({ ...one(`#${i}`, r.label, v), where: under }));
  return [one("", r.label, r.said ? `${r.text}, ${r.said}` : r.text!)];
};

export const entriesOf = (sheet: Sheet, name?: string): Entry[] =>
  sheet.groups.flatMap((g) => g.rows.flatMap((r) => entriesOfRow(r, name ? `${name}, ${g.title}` : g.title, sheet.id))).map((e) => (name ? { ...e, key: `${sheet.id}:${e.key}` } : e));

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

const tableText = ({ label, value: t }: SheetRow): string | null => (isTable(t) ? [label, t.cols.join("\t"), ...t.rows.map((x) => cells(t, x).join("\t"))].join("\n") : null);
/** Rows as plain text. Serial numbers stay out of what's copied to be shared. */
export const rowsText = (rows: readonly SheetRow[]) => rows.filter((r) => r.value !== undefined && !r.serial).map((r) => tableText(r) ?? `${r.label}: ${r.text}`).join("\n");
export const sheetText = (sheets: readonly { name: string; sheet: Sheet }[], by: string) =>
  [by, ...sheets.flatMap(({ name, sheet }) => [name, ...sheet.groups.map((g) => [g.title, rowsText(g.rows)]).filter(([, t]) => t).map(([h, t]) => `${h}\n${t}`)])].join("\n\n");

/** What a sensor reads, split from its unit so the unit keeps a place of its own. Each kind always has the same decimals, so a figure keeps its width. */
const DIGITS: Partial<Record<SensorType, number>> = { clock: 1, temperature: 1, power: 1, voltage: 3, current: 1, data: 1, throughput: 1, energy: 1, timespan: 1, flow: 1, humidity: 0, noise: 1, frequency: 1, factor: 2, conductivity: 0 };
const UNITS: Partial<Record<SensorType, string>> = { clock: "MHz", temperature: "°C", power: "W", voltage: "V", current: "A", fan: "rpm", load: "%", control: "%", level: "%", data: "GB", throughput: "MB/s", energy: "Wh", flow: "L/h", humidity: "%", noise: "dBA", frequency: "Hz", timespan: "h", conductivity: "µS/cm" };
/** A card's memory and the PC's are counted in MB, as GPU-Z does: a gigabyte hides what a game adds. A drive's data stays in GB. */
const inMb = (type: SensorType, part?: string) => type === "data" && (part === "gpu" || part === "ram");
/** One writer for each number of decimals: a page writes a hundred figures a reading, and making a writer is the slow part. */
const WRITERS = [0, 1, 2, 3].map((d) => new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
/** A clock's, with no comma. */
const CLOCK = new Intl.NumberFormat("en-US", { useGrouping: false, minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** `whole`: a count, with nothing after its point. A multiplier passes through whole numbers and keeps its decimals there. */
export function figure(value: number, type: SensorType, part?: string, whole = Number.isInteger(value)): string {
  const mb = inMb(type, part), d = mb || (type === "factor" && whole) ? 0 : DIGITS[type] ?? 0;
  const n = mb ? value * 1024 : type === "throughput" ? value / 1e6 : type === "energy" ? value / 1000 : type === "timespan" ? value / 3600 : value;
  return (type === "clock" ? CLOCK : WRITERS[d]).format(n);
}
export const unitOf = (type: SensorType, part?: string) => (inMb(type, part) ? "MB" : UNITS[type] ?? "");

/** A part's sensors, found by their names among its facts. What each reads is on Performance. `of`: whose, where the page has several units. */
export const sensorEntries = (rows: readonly SensorRow[], of?: string): Entry[] =>
  rows.flatMap(({ reading: r, label, what }) => (r?.value == null ? [] : [{ key: `sensor:${r.id}`, id: r.id, unit: "", where: of ? `${of}, sensors` : "Sensors", label, text: "On Performance", ...(what ? { what } : {}) }]));
