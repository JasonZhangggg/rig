// Everything that plugs into the board as rows: the map of what's where (lanes.ts), with the memory, the USB ports and
// what's built in, each with what its link runs at and could. Built-in chips stand with the processor or the chipset only
// where their own address on the board says so.
import { linkRate, linkText, type Lane, type LaneGroup, type LaneSide } from "./lanes";
import { isTable, type UnitFacts } from "./model";
import type { ReadingId } from "./factIds";
import { factOf, limitOf, unitsOf } from "./sheet";

export type LaneKind = "memory" | "card" | "drive" | "device" | "usb" | "network" | "sound" | "free";
export interface LaneRow {
  key: string;
  kind: LaneKind;
  side: LaneSide;
  /** What's printed beside it, or what it is: "PCI_E1", "SATA", "Memory", "Built in". */
  slot: string;
  /** What's in it. "Free" for a free one. */
  name: string;
  /** Quietly after the name: "C:", "takes 64 GB". */
  small?: string;
  /** What its link runs at now, and the most its slot can: "x16 3.0". */
  now?: string;
  most?: string;
  /** Something wrong with it. */
  look?: string;
  /** The most its link moves one way, in GB/s. */
  room?: number;
  /** The drive's id in the sheet, or "gpu". */
  unit?: string;
  /** Rig's guess of the slot. */
  guessed?: boolean;
  /** The whole of it for its sheet. */
  rows: { name: string; value: string }[];
}

type Cell = (col: string) => string | undefined;
const table = (v: unknown): Cell[] => (isTable(v) ? v.rows.map((r) => (col: string) => { const c = r[v.cols.indexOf(col)]; return c == null ? undefined : String(c); }) : []);
/** A chip's name without the words every chip has. */
const chipName = (s: string) => s.replace(/\((R|TM|\d+)\)/gi, "").replace(/\b(Family|Controller|Ethernet Connection)\b/gi, "").replace(/\s+/g, " ").trim();
const isWifi = (s: string) => /wi-?fi|wireless|wlan/i.test(s);
/** What a link moves one way: "7.9 GB/s", "500 MB/s". */
export const movesText = (gb: number) => (gb < 0.95 ? `${Math.round(gb * 1000)} MB/s` : `${gb.toFixed(1)} GB/s`);
/** Megabits a second in "480 Mbit/s", "10 Gbit/s or more". */
const megabits = (s: string | undefined) => { const m = /([\d.]+) ([MG])bit/.exec(s ?? ""); return m ? Number(m[1]) * (m[2] === "G" ? 1000 : 1) : undefined; };

export interface UsbUse { used: number; free: number; /** Runs slower than it and its port can. */ slow: { name: string; runs: string; can: string }[]; /** The free ports by kind, the fastest first. */ kinds: { name: string; count: number }[] }
/** The USB ports a person can reach, from Windows' own list of them. Undefined where it gives none. */
export function usbUse(mb: UnitFacts | undefined): UsbUse | undefined {
  const ports = table(mb?.facts["motherboard.usbPorts"]).filter((p) => !p("Kind")?.includes("inside"));
  if (!ports.length) return undefined;
  const open = ports.filter((p) => p("Plugged in") === undefined), kind = (k = "") => (k.includes("Type-C") ? "USB-C" : k.includes("USB 3") ? "USB 3" : "USB 2");
  return {
    used: ports.length - open.length, free: open.length,
    slow: ports.flatMap((p) => { const runs = megabits(p("Runs at")), can = megabits(p("Can do")); return runs && can && runs < can ? [{ name: p("Plugged in")!, runs: p("Runs at")!, can: p("Can do")! }] : []; }),
    kinds: ["USB-C", "USB 3", "USB 2"].flatMap((name) => { const count = open.filter((p) => kind(p("Kind")) === name).length; return count ? [{ name, count }] : []; }),
  };
}

/**
 * Whose lanes a built-in chip runs on, by its place in the list of PCI devices. Intel's chipsets keep their own devices at
 * 16 and up on bus 0, and AMD's have ids that start with 43 (PciTree.cs has the sources). Anything else stays unknown.
 */
function builtInSide(mb: UnitFacts, kind: RegExp): LaneSide {
  const intel = String(factOf(mb, "motherboard.chipsetId") ?? "").startsWith("8086:");
  const sides = table(mb.facts["motherboard.pci"]).filter((d) => kind.test(d("Kind") ?? "")).map((d): LaneSide => {
    const [bus, slot] = (d("Address") ?? "").split(":").map(Number), id = d("Ids") ?? "";
    return intel && id.startsWith("8086:") && bus === 0 && slot >= 16 ? "chipset" : /^1022:43/.test(id) ? "chipset" : "unknown";
  });
  return sides.length && sides.every((s) => s === sides[0]) ? sides[0] : "unknown";
}

/** "x2 of x4 lanes", or "3.0, can do 4.0": what a link runs at against what both its ends could. */
function slowWords(l: Lane): string {
  const lanes = Math.min(l.canLink?.lanes ?? 99, l.slotLink?.lanes ?? 99), now = l.link!;
  return now.lanes < lanes ? `On ${now.lanes} of ${lanes} lanes` : `Runs at ${linkText(now)}, could do more`;
}

function fromLane(l: Lane, side: LaneSide): LaneRow {
  const link = l.link, room = linkRate(link);
  const rows = [
    { name: "Slot", value: `${l.slot}${l.guessed ? ", Rig's guess" : ""}` }, ...(l.now ? [{ name: "Link now", value: l.now }] : []), ...(l.slotCan ? [{ name: "Slot at most", value: l.slotCan }] : []), ...(l.can ? [{ name: "Part at most", value: l.can }] : []),
    ...(room ? [{ name: "Moves at most", value: movesText(room) }] : []), ...(l.address ? [{ name: "Address", value: l.address }] : []),
  ];
  const base = { key: l.key, side, slot: l.slot, rows, ...(l.unit ? { unit: l.unit } : {}), ...(l.guessed ? { guessed: true } : {}), ...(l.now ? { now: l.small?.endsWith("at rest") ? `${l.now}, at rest` : l.now } : {}), ...(l.slotCan ? { most: l.slotCan } : {}) };
  // SATA codes 8 bits as 10, so 6 Gb/s moves 600 MB/s.
  if (l.slot === "SATA") { const rate = /([\d.]+) Gb\/s/.exec(l.text ?? ""); return { ...base, kind: "drive", name: l.what ?? "Drive", small: l.letters, ...(rate ? { room: Number(rate[1]) / 10 } : {}) }; }
  const net = l.slot === "Network" || l.kind === "Ethernet";
  return {
    ...base, kind: net ? "network" : l.unit === "gpu" ? "card" : l.unit !== undefined ? "drive" : "device",
    name: net ? (isWifi(l.what ?? "") ? "Wi-Fi" : "Network") : l.what ?? "In use", small: net ? chipName(l.what ?? "") : l.letters, ...(net ? { slot: "Built in" } : {}),
    ...(l.slow && link ? { look: slowWords(l) } : {}), ...(room ? { room } : {}),
  };
}

function freeRow(l: Lane, side: LaneSide): LaneRow {
  const room = linkRate(l.slotLink);
  return { key: l.key, kind: "free", side, slot: l.slot, name: l.slot === "SATA" ? l.what ?? "Free" : "Free", ...(l.slotCan ? { most: l.slotCan } : {}), rows: l.slot === "SATA" ? [] : [{ name: l.slot, value: [l.text ?? "Free", room && movesText(room)].filter(Boolean).join(", ") }] };
}

/** How many memory slots there are and are filled. A laptop with its memory soldered on has none, whatever the board says. */
export function memorySeats(units: readonly UnitFacts[] | undefined): { used: number; total: number } | "built in" | undefined {
  const mb = unitsOf(units, "motherboard")[0], ram = unitsOf(units, "ram").find((u) => "ram.slots" in u.facts), none = ram?.facts["ram.slots"];
  if (typeof none === "object" && none !== null && "why" in none && none.why === "unsupported") return "built in";
  const m = /^(\d+) of (\d+)$/.exec(String(none ?? "")), b = /^(\d+), (\d+) in use$/.exec(String(factOf(mb, "motherboard.memSlots") ?? ""));
  return m ? { used: Number(m[1]), total: Number(m[2]) } : b ? { used: Number(b[2]), total: Number(b[1]) } : undefined;
}

/** Everything on the board, a row each. Without a map (an older helper, a virtual machine) only what's built in, on no side. */
export function boardLanes(map: LaneGroup[] | null, units: readonly UnitFacts[] | undefined): LaneRow[] | null {
  const mb = unitsOf(units, "motherboard")[0], ram = unitsOf(units, "ram").find((u) => u.main) ?? unitsOf(units, "ram")[0];
  if (!mb) return null;
  const said = (u: UnitFacts | undefined, id: ReadingId) => { const v = factOf(u, id); return v === undefined ? undefined : Array.isArray(v) ? v.join(", ") : isTable(v) ? undefined : String(v); };
  const rows: LaneRow[] = [];
  const seats = memorySeats(units), most = limitOf(mb, "motherboard.memMax"), speed = factOf(ram, "ram.speed");
  if (ram || seats) rows.push({
    key: "memory", kind: "memory", side: "cpu", slot: "Memory", name: seats === "built in" ? "Built in" : seats ? `${seats.used} of ${seats.total} slots in use` : "In use",
    ...(seats !== "built in" && most ? { small: `takes ${most} GB` } : {}), ...(speed ? { now: [said(ram, "ram.type"), speed].filter(Boolean).join("-") } : {}), rows: [],
  });
  const lanes = (map ?? []).flatMap((g) => g.lanes.map((l) => ({ l, side: g.side })));
  rows.push(...lanes.map(({ l, side }) => (l.used ? fromLane(l, side) : freeRow(l, side))));

  const usb = usbUse(mb);
  if (usb) {
    const [slow] = usb.slow;
    rows.push({ key: "usb", kind: "usb", side: builtInSide(mb, /^USB$/), slot: "USB", name: `${usb.used} of ${usb.used + usb.free} in use`, rows: [],
      ...(slow ? { now: slow.runs, most: slow.can, look: usb.slow.length > 1 ? `${usb.slow.length} run slower than they could` : `${slow.name} runs at ${slow.runs === "480 Mbit/s" ? "USB 2 speed" : slow.runs}` } : {}) });
  }
  // A network chip on PCI Express is in the map already. One inside the chipset isn't.
  for (const id of ["lan", "wifi"] as const) for (const chip of [factOf(mb, `motherboard.${id}`)].flatMap((v) => (Array.isArray(v) ? v : []))) {
    if (lanes.some(({ l }) => l.what === chip)) continue;
    rows.push({ key: `net-${chip}`, kind: "network", side: builtInSide(mb, id === "lan" ? /^Ethernet$/ : /^Network$/), slot: "Built in", name: isWifi(chip) || id === "wifi" ? "Wi-Fi" : "Network", small: chipName(chip), rows: [] });
  }
  const audio = said(mb, "motherboard.audio");
  if (audio) rows.push({ key: "sound", kind: "sound", side: builtInSide(mb, /Audio|Sound/), slot: "Built in", name: "Sound", small: audio, rows: [] });
  return (["cpu", "chipset", "unknown"] as const).flatMap((side) => rows.filter((r) => r.side === side));
}
