// Where everything on the board plugs in: each slot, drive and chip with its link now, what its slot can do, and whether
// it runs straight to the processor or shares the chipset's one link. From what Windows shows (the board's "slots" and
// "direct" tables, and each drive's own address), with the board's specification for what Windows leaves out.

import type { BoardItem, BoardShape } from "../build";
import { portsOf, type UsageGroup } from "../boardUsage";
import { drivesNow } from "../drivesNow";
import type { DriveMap } from "../model";
import { isTable, type FactTable, type UnitFacts } from "./model";
import { unitsOf } from "./sheet";

export interface PcieLink { lanes: number; gen?: number }

/** GB/s in one lane by version, after what its coding takes (8b/10b to 2.0, 128b/130b from 3.0, FLIT in 6.0). */
const PER_LANE = [0, 0.25, 0.5, 0.985, 1.969, 3.938, 7.563];
/** A link's speed in GB/s, one way. Undefined where its version isn't known. */
export const linkRate = (l: PcieLink | undefined) => (l?.gen ? l.lanes * PER_LANE[l.gen] : undefined);
/** A version as cards and GPU-Z write it: the first one is 1.1 on every card since 2005. */
export const genText = (gen: number) => (gen === 1 ? "1.1" : `${gen}.0`);
/** "x4 4.0", or "x4" where the version isn't known. */
export const linkText = (l: PcieLink) => `x${l.lanes}${l.gen ? ` ${genText(l.gen)}` : ""}`;
/** A link as the helper writes it, "x16 PCIe 3.0 (8.0 GT/s)" or "PCIe 4.0 x4". */
export function parseLink(s: unknown): PcieLink | undefined {
  if (typeof s !== "string") return undefined;
  const lanes = /\bx(\d{1,2})\b/.exec(s)?.[1], gen = /PCIe ([1-6])/.exec(s)?.[1];
  return lanes ? { lanes: Number(lanes), ...(gen ? { gen: Number(gen) } : {}) } : undefined;
}
/** The most two ends of a link can both do. */
const both = (a: PcieLink | undefined, b: PcieLink | undefined): PcieLink | undefined => {
  if (!a || !b) return a ?? b;
  const gen = a.gen && b.gen ? Math.min(a.gen, b.gen) : a.gen ?? b.gen;
  return { lanes: Math.min(a.lanes, b.lanes), ...(gen ? { gen } : {}) };
};

export type LaneSide = "cpu" | "chipset" | "unknown";
export interface Lane {
  key: string;
  /** What's printed beside the slot, or what kind it is: "PCI_E1", "M.2", "SATA". */
  slot: string;
  /** Rig's guess of the slot, since Windows doesn't say. */
  guessed?: boolean;
  /** What's in it. Missing when it's free, or when Rig can't name it. */
  what?: string;
  /** A drive's letters. */
  letters?: string;
  used: boolean;
  /** Its link as said beside it, and what the slot can do or why it's lower, under that. */
  text?: string;
  small?: string;
  /** How much of the slot's speed it runs at, 0 to 1. */
  share?: number;
  /** Both ends can go faster, and it doesn't: what it runs at against what it could. */
  slow?: string;
  /** The whole of it, for the card on hover. */
  now?: string; can?: string; slotCan?: string; rate?: number;
  /** The drive's id in the sheet, or "gpu". */
  unit?: string;
  /** What kind of device it is, as Windows' own classes have it: "Ethernet". */
  kind?: string;
  /** Its lanes to draw: the link it runs on, what the slot can do, and what the part itself can. */
  link?: PcieLink; slotLink?: PcieLink; canLink?: PcieLink;
  address?: string;
}
export interface LaneGroup { side: LaneSide; title: string; note?: string; lanes: Lane[] }

const TITLE: Record<LaneSide, string> = { cpu: "Straight to the processor", chipset: "Through the chipset", unknown: "Rig can't tell where these go" };

const rowsOf = (t: unknown) => {
  if (!isTable(t)) return [];
  return t.rows.map((r) => (col: string) => { const i = (t as FactTable).cols.indexOf(col); return i < 0 ? null : r[i]; });
};
type Row = ReturnType<typeof rowsOf>[number];
const str = (v: unknown) => (v == null ? undefined : String(v));
const sideOf = (v: unknown): LaneSide => (v === "Processor" ? "cpu" : v === "Chipset" ? "chipset" : "unknown");
const cardName = (s: string) => s.replace(/^(NVIDIA|AMD|Intel)(\(R\))?\s+(GeForce\s+)?/i, "").replace(/\((R|TM)\)/gi, "").replace(/\s+/g, " ").trim();
/** What a chip or card not in a listed slot is called in the slot's place. */
const place = (kind?: string) => (kind === "NVMe" ? "M.2" : kind === "Ethernet" || kind === "Network" ? "Network" : kind === "Graphics" || kind === "USB" ? kind : "Card");

export interface LaneInput {
  units: readonly UnitFacts[] | undefined;
  /** The drives as the rest of Rig names them. */
  drives?: readonly DriveMap[];
  board?: BoardShape;
}

/** Null when nothing says how the board is wired: an older helper, or a virtual machine. */
export function laneMap({ units, drives = [], board }: LaneInput): LaneGroup[] | null {
  const mb = unitsOf(units, "motherboard")[0];
  if (!mb) return null;
  const listed = rowsOf(mb.facts["motherboard.slots"]), direct = rowsOf(mb.facts["motherboard.direct"]);
  if (!listed.length && !direct.length) return null;
  const known = board && board.source !== "generic" && board.source !== "estimated" ? board : undefined;
  const spec = (name: string) => known?.items.find((i) => i.name === name)?.spec;
  const ssds = unitsOf(units, "ssd"), nvme = ssds.filter((u) => u.kind === "nvme");
  const seats = drivesNow(drives, known);
  const mapOf = (u: UnitFacts) => drives.findIndex((d) => String(d.disk) === u.id);
  const nameOf = (u: UnitFacts) => drives[mapOf(u)]?.model ?? u.name;
  const lettersOf = (u: UnitFacts) => { const l = u.facts["ssd.letters"]; return typeof l === "string" ? l : undefined; };

  const groups: Record<LaneSide, Lane[]> = { cpu: [], chipset: [], unknown: [] };
  const taken = new Set<string>();

  const filled = (r: Row, key: string, slot: string, guessed: boolean): void => {
    const address = str(r("Address")), kind = str(r("Kind")), name = str(r("What's in it")) ?? str(r("What it is"));
    const drive = nvme.find((u) => u.facts["ssd.address"] === address) ?? (kind === "NVMe" && nvme.length === 1 && typeof nvme[0].facts["ssd.address"] !== "string" ? nvme[0] : undefined);
    const gpu = !drive && (kind === "Graphics" || /GeForce|Radeon|RTX|GTX|\bArc\b/i.test(name ?? ""));
    const now = parseLink(r("Link now")), can = parseLink(r("Link at most")), slotCan = parseLink(r("Slot at most")) ?? specLink(slot, r);
    const best = both(can, slotCan), lower = !!(now?.gen && best?.gen && now.gen < best.gen), fewer = !!(now && best && now.lanes < best.lanes);
    // A graphics card slows its link at rest, and the reading is from when the board was last read, not from a busy moment.
    // So its version is never called slow, only its lanes, which stay. What it speeds up to is said first.
    const rests = gpu && lower;
    const shown = rests && now && best ? { ...now, gen: best.gen } : now;
    const slow = (drive || gpu) && best && now && (fewer || (lower && !rests)) ? `${linkText(now)}, though it and its slot can do ${linkText(best)}` : undefined;
    const top = linkRate(slotCan ?? can), at = linkRate(shown);
    if (address) taken.add(address);
    groups[sideOf(r("Lanes from"))].push({
      key, slot, used: true, ...(guessed ? { guessed: true } : {}),
      ...(drive ? { what: nameOf(drive), unit: drive.id, ...(lettersOf(drive) ? { letters: lettersOf(drive) } : {}) } : name ? { what: gpu ? cardName(name) : name, ...(gpu ? { unit: "gpu" } : {}) } : {}),
      ...(shown ? { text: linkText(shown) } : {}),
      ...(slow && best ? { slow, small: `can do ${linkText(best)}` } : rests && now?.gen ? { small: `${genText(now.gen)} at rest` } : slotCan ? { small: `slot ${linkText(slotCan)}` } : can ? { small: `can do ${linkText(can)}` } : {}),
      ...(top && at ? { share: Math.min(1, at / top) } : {}),
      ...(kind ? { kind } : {}), ...(address ? { address } : {}), ...(shown ? { link: shown } : {}), ...(slotCan ? { slotLink: slotCan } : {}), ...(can ? { canLink: can } : {}),
      ...(now ? { now: linkText(now), ...(linkRate(now) ? { rate: linkRate(now) } : {}) } : {}), ...(can ? { can: linkText(can) } : {}), ...(slotCan ? { slotCan: linkText(slotCan) } : {}),
    });
  };
  /** The slot's own link where Windows gives none: its kind and wiring, else the board's specification. */
  const specLink = (name: string, r?: Row): PcieLink | undefined => {
    const wired = /x(\d+)/.exec(str(r?.("Wired for")) ?? "")?.[1], gen = /PCIe ([1-6])/.exec(str(r?.("Kind")) ?? "")?.[1], s = spec(name);
    const lanes = wired ? Number(wired) : s?.lanes, g = s?.gen ?? (gen ? Number(gen) : undefined);
    return lanes ? { lanes, ...(g ? { gen: g } : {}) } : undefined;
  };
  const free = (key: string, slot: string, side: LaneSide, can?: PcieLink) =>
    groups[side !== "unknown" ? side : spec(slot)?.from ?? "unknown"].push({ key, slot, used: false, ...(can ? { text: linkText(can), small: "when filled", slotCan: linkText(can), slotLink: can } : {}) });

  // Some boards say a slot is in use but give the wrong place for it. A graphics card with no slot of its own is in the first long one.
  const lost = direct.find((r) => r("Kind") === "Graphics");
  const homeless = lost && listed.find((r) => r("In use") === "Yes" && r("What's in it") == null && /^PCIe.*x16$/.test(str(r("Kind")) ?? ""));
  listed.forEach((r, i) => {
    const slot = str(r("Slot")) ?? "Slot", key = `slot-${i}`;
    if (r === homeless) filled((c) => (c === "Lanes from" || c === "Address" || c === "Kind" || c.startsWith("Link") || c === "What it is" ? lost!(c) : r(c) ?? lost!(c)), key, slot, false);
    else if (r("What's in it") != null) filled(r, key, slot, false);
    else if (r("In use") === "Yes") groups[sideOf(r("Lanes from")) !== "unknown" ? sideOf(r("Lanes from")) : spec(slot)?.from ?? "unknown"].push({ key, slot, used: true });
    else if (r("In use") !== "Can't be used") free(key, slot, sideOf(r("Lanes from")), parseLink(r("Slot at most")) ?? specLink(slot, r));
  });

  // Drives and chips the board lists no slot for. A drive's slot is the one the rest of Rig shows it in, unless its lanes say otherwise.
  const m2Listed = listed.some((r) => /^M\.2/.test(str(r("Kind")) ?? ""));
  const seated = new Set<string>();
  const sataAt: { address?: string; side: LaneSide }[] = [];
  direct.forEach((r, i) => {
    const kind = str(r("Kind"));
    if (r === lost && homeless) return;
    if (kind !== "NVMe" && /^(SATA|RAID|SCSI|SAS|IDE|Storage)$/.test(kind ?? "")) { sataAt.push({ address: str(r("Address")), side: sideOf(r("Lanes from")) }); return; }
    const drive = kind === "NVMe" ? nvme.find((u) => u.facts["ssd.address"] === r("Address")) ?? (nvme.length === 1 ? nvme[0] : undefined) : undefined;
    const seat = drive && !m2Listed ? seats.find((s) => s.index === mapOf(drive)) : undefined;
    const side = sideOf(r("Lanes from")), own = seat?.slot && !seat.offBoard ? spec(seat.slot)?.from : undefined;
    const slot = seat?.slot && !seat.offBoard && (!own || side === "unknown" || own === side) ? seat.slot : undefined;
    if (slot) seated.add(slot);
    filled(r, `direct-${i}`, slot ?? place(kind), !!slot && !!seat?.slotGuessed);
  });

  if (known && !m2Listed) for (const it of known.items.filter((x: BoardItem) => x.kind === "m2" && !seated.has(x.name))) free(`m2-${it.id}`, it.name || "M.2", "unknown", specLink(it.name));

  const sata = ssds.filter((u) => u.kind === "sata");
  const oneSide = new Set(sataAt.map((s) => s.side)).size === 1 ? sataAt[0].side : "unknown";
  for (const u of sata) {
    const speed = (f: "ssd.linkNow" | "ssd.linkMax") => { const v = u.facts[f]; const m = typeof v === "string" ? /([\d.]+) Gb\/s/.exec(v) : null; return m ? Number(m[1]) : undefined; };
    const now = speed("ssd.linkNow"), can = speed("ssd.linkMax"), letters = lettersOf(u);
    groups[sataAt.find((s) => s.address && s.address === u.facts["ssd.address"])?.side ?? oneSide].push({
      key: `sata-${u.id}`, slot: "SATA", used: true, what: nameOf(u), unit: u.id, ...(letters ? { letters } : {}),
      ...(now ? { text: `${now} Gb/s`, now: `${now} Gb/s` } : {}), ...(can ? { small: `drive takes ${can} Gb/s`, can: `${can} Gb/s` } : {}), ...(now && can ? { share: Math.min(1, now / can) } : {}),
    });
  }
  const ports = known ? known.items.filter((i) => i.kind === "sata").reduce((n, i) => n + portsOf(i), 0) - sata.length : 0;
  if (ports > 0) groups[oneSide].push({ key: "sata-free", slot: "SATA", used: false, what: `${ports} more free` });

  const shared = parseLink(mb.facts["motherboard.chipsetLink"]), rate = linkRate(shared);
  const note: Record<LaneSide, string | undefined> = {
    cpu: "Lanes of their own",
    chipset: shared ? `All share one ${linkText(shared)} link${rate ? `, ${rate.toFixed(1)} GB/s` : ""}` : "All share the chipset's one link to the processor",
    unknown: "The board doesn't say",
  };
  return (["cpu", "chipset", "unknown"] as const).filter((s) => groups[s].length)
    .map((side) => ({ side, title: TITLE[side], ...(note[side] ? { note: note[side] } : {}), lanes: [...groups[side].filter((l) => l.used), ...groups[side].filter((l) => !l.used)] }));
}

/** A drive's own row of the map, for its page: the slot it's in and what that slot can do. */
export const laneOf = (map: LaneGroup[] | null, unit: string) => {
  for (const g of map ?? []) { const lane = g.lanes.find((l) => l.unit === unit); if (lane) return { side: g.side, lane }; }
  return undefined;
};

/** A slot's speed for a short line: "x16 4.0 of 5.0", "x2 4.0 of x4 4.0", or what a free one can do. */
export function laneSpeed(l: Lane | undefined): string | undefined {
  if (!l?.text || !l.slotCan || l.text === l.slotCan) return l?.text;
  const [lanes, gen] = l.slotCan.split(" ");
  return `${l.text} of ${gen && l.text.startsWith(`${lanes} `) ? gen : l.slotCan}`;
}

/** The Slots list with what the board itself says of its expansion slots, which Windows alone doesn't: what's in each, and which are free. */
export function usageWithLanes(groups: UsageGroup[], map: LaneGroup[] | null): UsageGroup[] {
  const lanes = (map ?? []).flatMap((g) => g.lanes);
  return groups.map((g) => {
    const known = g.key === "pcie" ? g.slots.map((s) => lanes.find((l) => s.name && l.slot === s.name)) : [];
    // On a board Rig has no drawing of, the slots drawn are a typical board's, so they stay uncounted.
    if (!known.length || known.some((l) => !l) || g.total === undefined) return g;
    const slots = g.slots.map((s, i) => ({ ...s, state: known[i]!.used ? "used" as const : "free" as const, what: known[i]!.used ? s.what ?? known[i]!.what : undefined }));
    return { ...g, slots, used: slots.filter((s) => s.state === "used").length, total: slots.length, note: "" };
  });
}
