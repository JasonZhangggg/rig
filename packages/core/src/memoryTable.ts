// The memory page's two pictures, from the memory's units (sheet/): its slots, and one table of timings that puts what
// it runs at beside each profile its sticks list. What a stick's own chip says is what it can do; what the board really
// set is only known as far as the speed and voltage, so the Now column holds those and no more.
import { slotName } from "./build";
import { memorySpeed, ratingWords } from "./memorySpeed";
import { figureOf, isNoValue, isTable, sheetOf, unitsOf, type FactTable, type FigureId, type ReadingId, type SheetRow, type UnitFacts } from "./sheet";
import type { Reading } from "./model";

const table = (u: UnitFacts | undefined, id: ReadingId): FactTable | undefined => { const v = u?.facts[id]; return isTable(v) ? v : undefined; };
const text = (u: UnitFacts | undefined, id: ReadingId) => { const v = u?.facts[id]; return typeof v === "string" ? v : undefined; };
const number = (u: UnitFacts | undefined, id: ReadingId) => { const v = u?.facts[id]; return typeof v === "number" ? v : undefined; };
/** Why a fact has no value, in its own words. */
const saying = (u: UnitFacts | undefined, id: ReadingId | FigureId) => { const v = u?.facts[id]; return isNoValue(v) ? v.say : undefined; };
const named = (slot: string): Pick<MemorySlot, "name" | "called"> => ({ name: shortSlot(slot), ...(shortSlot(slot) !== slot ? { called: slot } : {}) });
/** "A2", as boards print it, from Windows' "ChannelA-DIMM1". */
export const shortSlot = (name: string) => slotName(name) ?? name.replace(/^DIMM[\s_-]*(?=\w)/i, "");

const whole = (units: readonly UnitFacts[] | undefined) => unitsOf(units, "ram").find((u) => u.kind === "all");
const sticksOf = (units: readonly UnitFacts[] | undefined) => (units ?? []).filter((u) => u.part === "ram" && u.kind === "stick");

export interface MemorySlot {
  /** "A2", as boards print it. */
  name: string;
  /** The board's own name for it in Windows, where that's another: "ChannelA-DIMM1". */
  called?: string;
  /** Nothing in it. */
  free?: true;
  mb?: number;
  maker?: string;
  partNumber?: string;
  /** "SK hynix chips, 1 rank". */
  chips?: string;
  /** How many chips its front shows, by how wide each is, and whether it's a laptop's short stick. */
  front?: number;
  short?: true;
  /** °C, from the stick's own sensor. */
  temp?: number;
}

/** Every slot in the board's order with the stick in it. Null when the memory is soldered on, or nothing says. */
export function memorySlots(units: readonly UnitFacts[] | undefined, readings: readonly Reading[] = []): MemorySlot[] | null {
  const sticks = sticksOf(units);
  if (!sticks.length) return null;
  const heat = stickHeat(sticks, readings);
  const held = sticks.map((u, i): MemorySlot => {
    const maker = text(u, "ram.chipMaker"), ranks = number(u, "ram.ranks");
    const chips = [maker && `${maker} chips`, ranks && `${ranks} ${ranks === 1 ? "rank" : "ranks"}`].filter(Boolean).join(", ");
    return {
      ...named(text(u, "ram.slot") ?? `Stick ${i + 1}`), mb: number(u, "ram.size"), maker: text(u, "ram.maker"), partNumber: text(u, "ram.part"),
      ...(chips ? { chips } : {}), ...frontOf(u), ...(heat[i] !== undefined ? { temp: heat[i] } : {}),
    };
  });
  const map = table(whole(units), "ram.slotMap");
  if (map) {
    // A slot's own row, by name and bank together: some boards call every slot "DIMM 0" and only the bank differs.
    const left = sticks.map((u, i) => ({ key: `${text(u, "ram.slot")}|${text(u, "ram.bank") ?? ""}`, i }));
    const slots = map.rows.map(([slot, bank, mb]): MemorySlot => {
      const at = left.findIndex((x) => x.key === `${slot}|${bank ?? ""}`);
      return at >= 0 && mb ? held[left.splice(at, 1)[0].i] : { ...named(String(slot)), free: true };
    });
    if (!left.length) return slots;
  }
  const of = /^(\d+) of (\d+)$/.exec(text(whole(units), "ram.slots") ?? ""), free = of ? Number(of[2]) - held.length : 0;
  return [...held, ...Array.from({ length: Math.max(0, free) }, (): MemorySlot => ({ name: "", free: true }))];
}

/** A rank answers with 64 bits, so its width says how many chips it takes. A short stick has half of eight on each side. */
function frontOf(u: UnitFacts): Pick<MemorySlot, "front" | "short"> {
  const width = Number(/^x(\d+)$/.exec(text(u, "ram.width") ?? "")?.[1]), short = /SO-?DIMM/i.test(text(u, "ram.form") ?? "");
  const n = width ? 64 / width : 8;
  return { front: short && n > 4 ? n / 2 : n, ...(short ? { short } : {}) };
}

/** Each stick's temperature. The sensor library names it "DIMM #n" by the stick's place on the bus, which starts at 50h. */
function stickHeat(sticks: readonly UnitFacts[], readings: readonly Reading[]): (number | undefined)[] {
  return sticks.map((u) => {
    const bus = parseInt(text(u, "ram.bus") ?? "", 16) - 0x50;
    const r = readings.find((x) => x.part === "ram" && x.type === "temperature" && x.name === `DIMM #${bus}`);
    return r?.value == null ? undefined : Math.round(r.value);
  });
}

export interface TimingColumn { name: string; now?: true; mts?: number }
export interface TimingRow { label: string; what?: string; /** The fact Now is. */ fact?: string; cells: (string | undefined)[] }
export interface TimingTable {
  cols: TimingColumn[];
  rows: TimingRow[];
  /** How Now compares with the profiles, in a few words. Missing where the page says it already. */
  says?: string;
  /** Now is slower than the sticks' best profile, which is `best` where they list one. */
  slower: boolean;
  best?: { name: string; mts: number };
  /** Why the Now column has gaps, in one line. */
  gaps?: string;
}

const MOST = 6;
/** "EXPO 1" of "Standard speed, DDR5-4800. EXPO 1 is DDR5-6000": the profile that isn't on. */
export const offered = (profile: string | undefined) => /\. ([^.]+) is DDR/.exec(profile ?? "")?.[1];
const grouped = (n: number) => n.toLocaleString("en-US");

interface Profile { name: string; mts: number; at: string[]; rc?: string; rfc?: string; volts?: string; wait?: string }
function profiles(t: FactTable | undefined): Profile[] {
  return (t?.rows ?? []).flatMap(([name, speed, timings, rc, rfc, volts, wait]): Profile[] => {
    const mts = Number(/(\d+)$/.exec(String(speed ?? ""))?.[1]);
    if (!mts) return [];
    const s = (v: unknown) => (v == null || v === "" ? undefined : typeof v === "number" ? grouped(v) : String(v));
    // Of a DDR5 profile's three voltages, the first is the memory's own.
    return [{ name: String(name), mts, at: String(timings ?? "").split("-"), rc: s(rc), rfc: s(rfc), volts: s(volts)?.replace(/^([\d.]+) \/ .*$/, "$1 V"), wait: Number.isFinite(parseFloat(String(wait))) ? `${parseFloat(String(wait)).toFixed(1)} ns` : undefined }];
  });
}

/**
 * The timings, one table: Now, every XMP and EXPO profile by its own name, then the standard (JEDEC) speed nearest to
 * now. Six columns at most, the slowest profiles left for the sheet. Null when neither the speed nor a profile is known.
 */
export function memoryTimings(units: readonly UnitFacts[] | undefined): TimingTable | null {
  const all = whole(units), sticks = sticksOf(units);
  const speed = number(all, "ram.speed"), volts = number(all, "ram.voltage"), cr = text(all, "ram.cr");
  if (speed === undefined && !sticks.some((u) => table(u, "ram.jedec"))) return null;
  // Sticks that list the same profiles are one set of columns; a mixed kit's say which slot each is from.
  const sets = new Map<string, { slots: string[]; fast: Profile[]; plain: Profile[] }>();
  for (const u of sticks) {
    const fast = profiles(table(u, "ram.profiles")), plain = profiles(table(u, "ram.jedec"));
    if (!fast.length && !plain.length) continue;
    const key = JSON.stringify([fast, plain]), slot = shortSlot(text(u, "ram.slot") ?? "");
    const same = sets.get(key);
    if (same) same.slots.push(slot); else sets.set(key, { slots: [slot], fast, plain });
  }
  const mixed = sets.size > 1;
  const cols = [...sets.values()].flatMap((s) => {
    const near = s.plain.length ? s.plain.reduce((a, b) => (Math.abs(b.mts - (speed ?? 0)) < Math.abs(a.mts - (speed ?? 0)) ? b : a)) : undefined;
    const room = Math.max(1, Math.floor((MOST - 1) / sets.size) - (near ? 1 : 0));
    const keep = new Set([...s.fast].sort((a, b) => b.mts - a.mts).slice(0, room));
    return [...s.fast.filter((p) => keep.has(p)), ...(near ? [{ ...near, name: "JEDEC" }] : [])].map((p) => ({ ...p, name: mixed ? `${s.slots.join(", ")} ${p.name}` : p.name }));
  }).slice(0, MOST - 1);

  const row = (label: string, now: string | undefined, of: (p: Profile) => string | undefined, what?: string, fact?: string): TimingRow => ({ label, ...(what ? { what } : {}), ...(fact ? { fact } : {}), cells: [now, ...cols.map(of)] });
  const rows = [
    row("Speed, MT/s", speed === undefined ? undefined : String(speed), (p) => String(p.mts), "How many million times a second the memory moves data.", "ram.speed"),
    row("CAS, tCL", undefined, (p) => p.at[0], "Ticks from asking for data in an open row to its first piece."),
    row("tRCD", undefined, (p) => p.at[1], "Ticks to open a row before anything in it can be read."),
    row("tRP", undefined, (p) => p.at[2], "Ticks to close a row before another can open."),
    row("tRAS", undefined, (p) => p.at[3], "The least ticks a row stays open."),
    row("tRC", undefined, (p) => p.rc, "Ticks from opening one row to opening the next in the same bank."),
    row("tRFC", undefined, (p) => p.rfc, "Ticks a refresh takes, when the memory can't be used."),
    row("Command rate", cr?.replace(/,.*/, ""), () => undefined, "Ticks between picking a chip and telling it what to do. 1T is quicker, 2T is easier on four sticks.", "ram.cr"),
    row("Voltage, VDD", volts === undefined ? undefined : `${volts.toFixed(2)} V`, (p) => p.volts, "Now is what the board reports, which some leave at the standard figure. Faster profiles ask for more.", "ram.voltage"),
    row("Real wait", undefined, (p) => p.wait, "How long the first piece of data takes, in nanoseconds. It compares memory of different speeds."),
  ].filter((r) => r.cells.some((c) => c !== undefined));

  // With the sticks' own chips out of reach, the part number still says what the kit is sold as.
  const kit = memorySpeed(units), rated = cols.length ? undefined : kit?.rated;
  // Every stick runs at one speed, so of a mixed kit's best profiles the slowest is the most to be had.
  const bests = [...sets.values()].map((s) => [...s.fast].sort((a, b) => b.mts - a.mts)[0]);
  const least = bests.every(Boolean) ? bests.sort((a, b) => a.mts - b.mts)[0] : undefined;
  // Of two as fast, the one the helper names is the one made for this processor: EXPO on AMD, XMP on Intel.
  const named = offered(figureOf(all, "ram.profile")?.text);
  const best = least && (cols.find((p) => p.mts === least.mts && !!named && p.name.endsWith(named)) ?? cols.find((p) => p.mts === least.mts && p.at === least.at));
  const profile = figureOf(all, "ram.profile")?.text, slower = speed !== undefined && (best ? speed < best.mts * 0.98 : !!rated && rated.mts >= speed * 1.12);
  const standard = !!profile?.startsWith("Standard speed");
  const says = speed === undefined ? undefined
    : kit?.overclocked ? `Overclocked. Rated ${ratingWords(kit.rated!)}, ${kit.rated!.by === "its part number" ? "by the part number" : "by its own list"}`
    : rated ? `Sold as ${rated.mts} MT/s${rated.cl ? `, CL${rated.cl}` : ""}`
    : slower && best ? `Slower than ${best.name}, ${best.mts} MT/s`
    : standard && !best ? "No faster profile on these sticks"
    : !profile && cols.length ? saying(all, "ram.profile") : undefined;
  return {
    cols: [{ name: "Now", now: true, ...(speed !== undefined ? { mts: speed } : {}) }, ...cols.map((p) => ({ name: p.name, mts: p.mts }))], rows, slower, ...(slower && best ? { best: { name: best.name, mts: best.mts } } : {}),
    ...(says ? { says } : {}),
    ...(cols.length ? { gaps: "The board's own timings can't be read yet" } : {}),
  };
}

/** Facts that are each stick's own even in a matched pair. */
const OWN = new Set(["ram.slot", "ram.bank", "ram.serial", "ram.bus", "ram.made", "ram.place"]);

export interface StickTable {
  /** The slots each column is for: one column when all sticks are alike. */
  slots: string[];
  /** "A2 and B2 are the same", "A2 and B2 are different". */
  says: string;
  same: boolean;
  /** The sheet's groups for a stick; `cells` one a column, or one a stick for what's a stick's own. */
  groups: { id: string; title: string; deep?: boolean; rows: { row: SheetRow; cells: SheetRow[]; own: boolean; differs: boolean }[] }[];
}

/** The sticks' facts: matching sticks share one list, and unlike ones get a column each. Null when none can be told apart from the board. */
export function stickTable(units: readonly UnitFacts[] | undefined): StickTable | null {
  const sticks = (units ?? []).filter((u) => u.part === "ram" && (u.kind === "stick" || u.kind === "soldered"));
  if (!sticks.length) return null;
  const sheets = sticks.map(sheetOf), names = sticks.map((u, i) => shortSlot(text(u, "ram.slot") ?? `Stick ${i + 1}`));
  const word = (r: SheetRow | undefined) => JSON.stringify(r?.value ?? r?.why ?? null);
  const groups = sheets[0].groups.map((g, gi) => ({
    id: g.id, title: g.title, ...(g.deep ? { deep: true } : {}),
    rows: g.rows.map((row, ri) => {
      const cells = sheets.map((s) => s.groups[gi]?.rows[ri] ?? row);
      return { row, cells, own: OWN.has(row.id), differs: new Set(cells.map(word)).size > 1 };
    }),
  }));
  const same = groups.every((g) => g.rows.every((r) => r.own || !r.differs));
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
  return { slots: names, same, says: names.length === 1 ? "" : same ? `${list} are the same` : `${list} are different`, groups };
}

/**
 * Matching sticks as one unit, for a page that says their facts once: what's each stick's own names whose it is, "51h (A2),
 * 53h (B2)". Null when any other fact differs.
 */
export function oneKit(units: readonly UnitFacts[] | undefined): UnitFacts | null {
  const sticks = sticksOf(units), t = stickTable(sticks);
  if (sticks.length < 2 || !t?.same) return null;
  const facts = { ...sticks[0].facts };
  for (const { row, cells, differs } of t.groups.flatMap((g) => g.rows)) if (differs) facts[row.id] = cells.flatMap((c, i) => (c.text === undefined ? [] : [`${c.text} (${t.slots[i]})`])).join(", ");
  return { ...sticks[0], facts };
}

/** The free slots by name, as "A1 and B1", or how many when the board doesn't name them. */
export function freeSlots(slots: MemorySlot[] | null): string | undefined {
  const free = slots?.filter((s) => s.free) ?? [];
  if (!slots) return undefined;
  if (!free.length) return "None";
  const names = free.map((s) => s.name).filter(Boolean);
  return names.length === free.length ? (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]) : String(free.length);
}

/** What the memory could move at its best profile, beside what it moves now, GB/s. */
export function bandwidthAt(units: readonly UnitFacts[] | undefined, mts: number | undefined): number | undefined {
  const now = figureOf(whole(units), "ram.bandwidth")?.value, speed = number(whole(units), "ram.speed");
  return typeof now === "number" && speed && mts ? Math.round((now * mts * 10) / speed) / 10 : undefined;
}
