// The board's lanes as a drawing: the map of what plugs in where (lanes.ts), with the memory and what's built in, each as a
// row with how many lanes it runs on, what it could do, and which sensors say its traffic. Built-in chips stand with the
// processor or the chipset only where their own address on the board says so.
import type { PC, Reading } from "../model";
import { linkRate, linkText, parseLink, type Lane, type LaneGroup, type LaneSide } from "./lanes";
import { isTable, type UnitFacts } from "./model";
import type { ReadingId } from "./factIds";
import { factOf, limitOf, unitsOf } from "./sheet";
import { unitReadings } from "./readings";

export type LaneKind = "memory" | "card" | "drive" | "device" | "usb" | "network" | "sound" | "free";
export interface LaneRow {
  key: string;
  kind: LaneKind;
  side: LaneSide;
  name: string;
  /** Quietly after the name: "C:", "2 of 6 in use". */
  small?: string;
  /** Under the name: its slot and link. */
  line: string;
  /** Something wrong with it, in place of the line. */
  look?: string;
  /** Lines to draw, and how many its slot has. */
  lanes: number;
  of?: number;
  /** The most its link moves one way, in GB/s. */
  room?: number;
  /** The part could move more than its slot can. */
  wider?: boolean;
  /** The drive's id in the sheet, or "gpu". */
  unit?: string;
  /** Rig's guess of the slot. */
  guessed?: boolean;
  /** The slots it's about, by the names printed beside them. */
  slots: string[];
  /** The whole of it for its sheet. */
  rows: { name: string; value: string }[];
}
export interface BoardLanes { rows: LaneRow[]; /** The chipset's one link to the processor, where Windows shows it. */ link?: { text: string; room?: number } }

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
  const link = l.link, slot = l.slotLink, room = linkRate(link), can = linkRate(l.canLink), most = linkRate(slot);
  const wider = !!(can && most && can > most * 1.05);
  const rows = [
    { name: "Slot", value: `${l.slot}${l.guessed ? ", Rig's guess" : ""}` }, ...(l.now ? [{ name: "Link now", value: l.now }] : []), ...(l.slotCan ? [{ name: "Slot at most", value: l.slotCan }] : []), ...(l.can ? [{ name: "Part at most", value: l.can }] : []),
    ...(room ? [{ name: "Moves at most", value: movesText(room) }] : []), ...(l.address ? [{ name: "Address", value: l.address }] : []),
  ];
  const base = { key: l.key, side, slots: [l.slot], rows, ...(l.unit ? { unit: l.unit } : {}), ...(l.guessed ? { guessed: true } : {}) };
  if (l.slot === "SATA") {
    const rate = /([\d.]+) Gb\/s/.exec(l.text ?? "");
    // SATA codes 8 bits as 10, so 6 Gb/s moves 600 MB/s.
    return { ...base, kind: "drive", name: l.what ?? "Drive", small: l.letters, line: ["SATA", l.text].filter(Boolean).join(", "), lanes: 1, ...(rate ? { room: Number(rate[1]) / 10 } : {}) };
  }
  const net = l.slot === "Network" || l.kind === "Ethernet", name = net ? (isWifi(l.what ?? "") ? "Wi-Fi" : "Network") : l.what ?? (l.used ? "In use" : l.slot);
  return {
    ...base, kind: net ? "network" : l.unit === "gpu" ? "card" : l.unit !== undefined ? "drive" : "device", name, small: net ? chipName(l.what ?? "") : l.letters,
    line: [net ? "Built in" : l.slot, link && linkText(link), wider && `can do ${linkText(l.canLink!).replace(`x${slot!.lanes} `, "")}`].filter(Boolean).join(", "),
    ...(l.slow && link ? { look: slowWords(l) } : {}),
    lanes: link?.lanes ?? 1, ...(slot && link && slot.lanes > link.lanes ? { of: slot.lanes } : {}), ...(room ? { room } : {}), ...(wider ? { wider } : {}),
  };
}

/** Every free slot of one side is one row, so a board with six of them doesn't fill the drawing. */
function freeRow(lanes: Lane[], side: LaneSide): LaneRow | undefined {
  if (!lanes.length) return undefined;
  const slots = lanes.filter((l) => l.slot !== "SATA"), ports = Number(/^\d+/.exec(lanes.find((l) => l.slot === "SATA")?.what ?? "")?.[0] ?? 0), sata = `${ports} SATA ${ports === 1 ? "port" : "ports"}`;
  return {
    key: `free-${side}`, kind: "free", side, slots: slots.map((l) => l.slot), lanes: 1, small: "free",
    name: !slots.length ? sata : slots.length === 1 ? slots[0].slot : `${slots.length} slots`,
    line: [...(slots.length === 1 ? [slots[0].text] : slots.map((l) => [l.slot, l.text].filter(Boolean).join(" "))), slots.length > 0 && ports > 0 && sata].filter(Boolean).join(", "),
    rows: [...slots.map((l) => { const room = linkRate(l.slotLink); return { name: l.slot, value: [l.text ?? "Free", room && movesText(room)].filter(Boolean).join(", ") }; }), ...(ports ? [{ name: "SATA", value: `${ports} free` }] : [])],
  };
}

/** How many memory slots there are and are filled. A laptop with its memory soldered on has none, whatever the board says. */
export function memorySeats(units: readonly UnitFacts[] | undefined): { used: number; total: number } | "built in" | undefined {
  const mb = unitsOf(units, "motherboard")[0], ram = unitsOf(units, "ram").find((u) => "ram.slots" in u.facts), none = ram?.facts["ram.slots"];
  if (typeof none === "object" && none !== null && "why" in none && none.why === "unsupported") return "built in";
  const m = /^(\d+) of (\d+)$/.exec(String(none ?? "")), b = /^(\d+), (\d+) in use$/.exec(String(factOf(mb, "motherboard.memSlots") ?? ""));
  return m ? { used: Number(m[1]), total: Number(m[2]) } : b ? { used: Number(b[2]), total: Number(b[1]) } : undefined;
}

/** Everything on the board as rows. Without a map (an older helper, a virtual machine) only what's built in, on no side. */
export function boardLanes(map: LaneGroup[] | null, units: readonly UnitFacts[] | undefined): BoardLanes | null {
  const mb = unitsOf(units, "motherboard")[0], ram = unitsOf(units, "ram").find((u) => u.main) ?? unitsOf(units, "ram")[0];
  if (!mb) return null;
  const said = (u: UnitFacts | undefined, id: ReadingId) => { const v = factOf(u, id); return v === undefined ? undefined : Array.isArray(v) ? v.join(", ") : isTable(v) ? undefined : String(v); };
  const rows: LaneRow[] = [];
  const channels = { Single: 1, Dual: 2, Triple: 3, Quad: 4 }[/^(Single|Dual|Triple|Quad)/.exec(said(ram, "ram.channels") ?? "")?.[1] as "Dual"];
  const seats = memorySeats(units), most = limitOf(mb, "motherboard.memMax");
  if (ram || seats) rows.push({
    key: "memory", kind: "memory", side: "cpu", name: "Memory", ...(channels ? { small: `${channels} ${channels === 1 ? "channel" : "channels"}` } : {}),
    line: seats === "built in" ? "Built in" : [seats && `${seats.used} of ${seats.total} slots`, most && `takes ${most} GB`].filter(Boolean).join(", "), lanes: channels ?? 2, slots: [], rows: [],
  });
  const lanes = (map ?? []).flatMap((g) => g.lanes.map((l) => ({ l, side: g.side })));
  rows.push(...lanes.filter(({ l }) => l.used).map(({ l, side }) => fromLane(l, side)));

  const usb = usbUse(mb);
  if (usb) {
    const [slow] = usb.slow;
    rows.push({ key: "usb", kind: "usb", side: builtInSide(mb, /^USB$/), name: "USB", small: `${usb.used} of ${usb.used + usb.free} in use`, line: "", lanes: 1, slots: [], rows: [],
      ...(slow ? { look: usb.slow.length > 1 ? `${usb.slow.length} run slower than they could` : `${slow.name} runs at ${slow.runs === "480 Mbit/s" ? "USB 2 speed" : slow.runs}` } : {}) });
  }
  // A network chip on PCI Express is in the map already. One inside the chipset isn't.
  for (const id of ["lan", "wifi"] as const) for (const chip of [factOf(mb, `motherboard.${id}`)].flatMap((v) => (Array.isArray(v) ? v : []))) {
    if (lanes.some(({ l }) => l.what === chip)) continue;
    rows.push({ key: `net-${chip}`, kind: "network", side: builtInSide(mb, id === "lan" ? /^Ethernet$/ : /^Network$/), name: isWifi(chip) || id === "wifi" ? "Wi-Fi" : "Network", small: chipName(chip), line: "Built in", lanes: 1, slots: [], rows: [] });
  }
  const audio = said(mb, "motherboard.audio");
  if (audio) rows.push({ key: "sound", kind: "sound", side: builtInSide(mb, /Audio|Sound/), name: "Sound", small: audio, line: "Built in", lanes: 1, slots: [], rows: [] });
  for (const g of map ?? []) { const free = freeRow(g.lanes.filter((l) => !l.used), g.side); if (free) rows.push(free); }

  const shared = parseLink(factOf(mb, "motherboard.chipsetLink"));
  return { rows: (["cpu", "chipset", "unknown"] as const).flatMap((side) => rows.filter((r) => r.side === side)), ...(shared ? { link: { text: linkText(shared), room: linkRate(shared) } } : {}) };
}

/** Bytes a second each way. */
export interface Flow { toPart: number; toCpu: number }
/** What goes over a row's lanes now. Undefined where nothing counts it, which isn't the same as nothing going. */
export function laneFlow(row: Pick<LaneRow, "kind" | "unit">, pc: Pick<PC, "readings" | "otherReadings" | "units">): Flow | undefined {
  const at = (rs: readonly Reading[], n: string) => rs.find((r) => r.type === "throughput" && r.name === n)?.value ?? undefined;
  const both = (toPart: number | undefined, toCpu: number | undefined) => (toPart === undefined && toCpu === undefined ? undefined : { toPart: toPart ?? 0, toCpu: toCpu ?? 0 });
  if (row.kind === "card") { const rs = (pc.readings ?? []).filter((r) => r.part === "gpu"); return both(at(rs, "GPU PCIe Rx"), at(rs, "GPU PCIe Tx")); }
  const drive = row.kind === "drive" ? unitsOf(pc.units, "ssd").find((u) => u.id === row.unit) : undefined;
  if (!drive) return undefined;
  const rs = unitReadings(pc, drive);
  return both(at(rs, "Write Rate"), at(rs, "Read Rate"));
}
/** Each row's flow added up, for the link they share. */
export const sumFlows = (flows: readonly (Flow | undefined)[]): Flow | undefined => {
  const has = flows.filter((f): f is Flow => !!f);
  return has.length ? has.reduce((a, f) => ({ toPart: a.toPart + f.toPart, toCpu: a.toCpu + f.toCpu })) : undefined;
};
/** "2.7 GB/s", "34 MB/s", or Quiet for less than half a megabyte. */
export function flowText(f: Flow): string {
  const all = f.toPart + f.toCpu;
  return all >= 999.5e6 ? `${(all / 1e9).toFixed(1)} GB/s` : all >= 0.5e6 ? `${Math.round(all / 1e6)} MB/s` : "Quiet";
}
