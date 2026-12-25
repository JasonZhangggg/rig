// The parts' facts as Ask gets them: values only, by the names on the page, and never a serial number. The front groups go
// with every question; the deep ones are read when a question needs them.
import { isTable, type SheetRow, type UnitFacts } from "./model";
import { sheetOf, withoutPrivate } from "./sheet";
import { rebarAdvice } from "./rebar";

/** A longer value (a registry path, a list of screens' profiles) is left for reading the group. */
const SHORT = 160, MAX_ITEMS = 200;
const cell = (c: string | number | null) => c ?? "";
/** A value that isn't read from the PC says so in its words, since the label alone is easily taken for how it is now. */
const words = (r: SheetRow) => (r.said ? `${r.text} (${r.said})` : r.text!);
const whole = (r: SheetRow): unknown => (isTable(r.value) ? { columns: r.value.cols, rows: r.value.rows.slice(0, MAX_ITEMS).map((x) => x.map(cell)) } : Array.isArray(r.value) ? r.value.slice(0, MAX_ITEMS) : words(r));

export interface AskFacts { part: string; name: string; facts: Record<string, Record<string, string>>; /** What Rig makes of its Resizable BAR. */ resizableBar?: string; /** Groups there is more in: read_part_facts gives them. */ more?: string[] }

export function factsForAsk(units: readonly UnitFacts[] | undefined): AskFacts[] | undefined {
  if (!units?.length) return undefined;
  return withoutPrivate(units).map((u) => {
    const groups = sheetOf(u).groups.filter((g) => g.rows.some((r) => r.value !== undefined));
    const facts = Object.fromEntries(groups.filter((g) => !g.deep).map((g) => [g.title, Object.fromEntries(g.rows.flatMap((r) => (r.text !== undefined && !isTable(r.value) && r.text.length <= SHORT ? [[r.label, words(r)]] : [])))]));
    const bar = u.part === "gpu" ? rebarAdvice(u, units.find((x) => x.part === "motherboard")?.name, units.find((x) => x.part === "cpu")?.name) : undefined;
    const more = groups.filter((g) => g.deep || g.rows.some((r) => r.text !== undefined && (isTable(r.value) || r.text.length > SHORT))).map((g) => g.title);
    return { part: u.part, name: u.name, facts, ...(bar?.state === "off" ? { resizableBar: bar.next } : {}), ...(more.length ? { more } : {}) };
  });
}

/** One group of a part in full, its tables included, with why each missing value is missing. `group` in the page's words, or any of them. */
export function groupForAsk(units: readonly UnitFacts[] | undefined, part: string, group: string): { part: string; name: string; group: string; facts: Record<string, unknown> }[] {
  const want = group.trim().toLowerCase();
  return withoutPrivate(units ?? [], "long").filter((u) => u.part === part).flatMap((u) => {
    const groups = sheetOf(u).groups, exact = groups.filter((g) => g.title.toLowerCase() === want || g.id === want);
    return (exact.length ? exact : groups.filter((g) => want && g.title.toLowerCase().includes(want)))
      .map((g) => ({ part: u.part, name: u.name, group: g.title, facts: Object.fromEntries(g.rows.map((r) => [r.label, r.value === undefined ? { missing: r.say } : whole(r)])) }));
  });
}
