// Which of the motherboard's slots, ports and headers are in use, from what Windows says is plugged in
// (PC.board) laid over the board's layout (BoardShape). Windows sees memory sticks with their slots,
// drives by how they connect, the graphics card and the board's fan inputs. It can't see the front
// panel, USB, audio or RGB headers, so those are shown as "Rig can't see this", never guessed.
import { transferRate } from "./diagnose";
import type { BoardFacts } from "./model";
import { placeDrives, slotName, withDriveSlots, type BoardItem, type BoardShape } from "./build";
import type { Paged } from "./manualFacts";
import { driveSize } from "./driveName";
import { OFF_BOARD } from "./drivesNow";

/** used and free are what Windows shows; unknown is a slot Rig can't see into. */
export type SlotState = "used" | "free" | "unknown";

export interface SlotUse {
  /** The board item's id, so a list row and the 3D board can light each other. */
  id: string;
  /** Printed name ("A2", "M2_1"). */
  name: string;
  /** Plain name ("Memory slot A2"). */
  label: string;
  state: SlotState;
  /** What's in it, in a few words ("16 GB Corsair, 6000 MT/s"). */
  what?: string;
}

export interface UsageGroup {
  key: "memory" | "pcie" | "m2" | "sata" | "fan" | "power" | "headers";
  title: string;
  slots: SlotUse[];
  /** How many are in use, and of how many, when Rig can count them. */
  used?: number;
  total?: number;
  /** One plain line: what's in use, or why Rig can't say which slot. */
  note: string;
  /** False when Windows can say how many are in use but not which ones, so the list shows a count, not slot by slot. */
  bySlot: boolean;
  /** The drives in an M.2 or SATA group, one row each, so the list names each drive once. */
  drives?: DriveRow[];
}

/** One drive in the M.2 or SATA group. */
export interface DriveRow {
  /** Its name as people read it: "Samsung SSD 990 PRO 2TB", or "NVMe SSD" for a drive that gives Windows a serial-like string. */
  name: string;
  /** "960 GB", "2 TB". */
  size: string;
  /** The printed name of the slot Rig shows it in ("M2_1"). None for a SATA drive, whose port Windows doesn't say. For a drive past the board's slots, OFF_BOARD. */
  slot?: string;
  /** The board item to light for it, when Rig shows it in one. */
  id?: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const byKind = (b: BoardShape, ...kinds: BoardItem["kind"][]) => b.items.filter((i) => kinds.includes(i.kind));
const slot = (it: BoardItem, state: SlotState, what?: string): SlotUse => ({ id: it.id, name: it.name, label: it.label, state, what });

/** "SATA1-4" is four ports on one block; anything else is one. */
export function portsOf(it: BoardItem) {
  const m = /(\d+)\s*[-~]\s*(\d+)/.exec(it.name);
  return m ? Math.max(1, +m[2] - +m[1] + 1) : 1;
}

const TYPICAL_ORDER = ["A2", "B2", "A1", "B1"];

/**
 * The memory sticks placed in the board's slots: the slot Windows names, else the slots the board's manual fills
 * first (`order`), else the ones most boards ask for first.
 */
export function memoryIn(board: BoardShape, facts: BoardFacts, order = TYPICAL_ORDER) {
  const dimms = byKind(board, "dimm");
  const names = dimms.map((d) => d.name);
  const fill = order.filter((n) => names.includes(n)).concat(names.filter((n) => !order.includes(n)));
  const placed = new Map<string, BoardFacts["memory"][number]>();
  let guessed = false;
  for (const m of facts.memory) {
    let named = slotName(m.slot);
    // A board with one slot to a channel may print it as A2 where Windows counts it as the channel's first (A1).
    const own = named ? names.filter((n) => n[0] === named![0]) : [];
    if (named && !names.includes(named) && own.length === 1) named = own[0];
    if (named && names.includes(named) && !placed.has(named)) { placed.set(named, m); continue; }
    const next = fill.find((n) => !placed.has(n));
    if (next) { placed.set(next, m); guessed = true; }
  }
  return { dimms, placed, guessed };
}

function stick(m: BoardFacts["memory"][number]) {
  return [`${m.gb} GB`, m.maker].filter(Boolean).join(" ") + (m.mts ? `, ${transferRate(m.mts, m.partNumber)} MT/s` : "");
}

/**
 * The board's usage, group by group. fanRpm is each fan input's speed now, by sensor id;
 * a missing or zero speed is a fan that isn't plugged in or isn't spinning. memoryOrder is the board manual's slot
 * order with its page, when Rig has read it.
 */
export function boardUsage(board: BoardShape, facts: BoardFacts, fanRpm: Record<string, number | null | undefined> = {}, memoryOrder?: Paged<string[]>): UsageGroup[] {
  const out: UsageGroup[] = [];
  board = withDriveSlots(board, facts.drives);
  const typical = board.source === "generic" || board.source === "estimated";

  // Memory: Windows names each stick's slot on most boards.
  const { dimms, placed, guessed } = memoryIn(board, facts, memoryOrder?.value);
  if (dimms.length) {
    const slots = dimms.map((d) => { const m = placed.get(d.name); return slot(d, m ? "used" : "free", m ? stick(m) : undefined); });
    const used = slots.filter((s) => s.state === "used").length;
    out.push({
      key: "memory", title: "Memory", slots, used, total: dimms.length, bySlot: true,
      note: guessed ? (memoryOrder ? `Windows didn't say which slots, so these are the ones your manual fills first (page ${memoryOrder.page}).` : "Windows didn't say which slots, so these are the ones boards fill first.") : used ? `${plural(used, "stick")}, ${facts.memory.reduce((n, m) => n + m.gb, 0)} GB in all.` : "No memory reported.",
    });
  }

  // Expansion slots: Windows names the graphics card but not the slot it's in. Graphics cards go in the top x16 slot.
  const pcie = byKind(board, "pcie");
  if (pcie.length) {
    const top = pcie.find((p) => p.id === "pcie1") ?? pcie[0];
    const slots = pcie.map((p) => p === top && facts.gpu ? slot(p, "used", facts.gpu.replace(/^(NVIDIA|AMD|Intel)(\(R\))?\s+(GeForce\s+)?/i, "")) : slot(p, "unknown"));
    // A typical board's slots aren't yours, so neither their count nor the top one's printed name is said.
    out.push({
      key: "pcie", title: "Expansion slots", slots, bySlot: true, used: facts.gpu ? 1 : undefined, total: typical ? undefined : pcie.length,
      note: facts.gpu
        ? `The graphics card is almost always in ${typical ? "the top long slot" : top.name}. Rig can't see other cards, such as Wi-Fi or capture cards.`
        : "No graphics card, so the processor's own graphics are in use. Rig can't see other cards.",
    });
  }

  // M.2: Windows counts NVMe drives but doesn't say which slot each is in, so they go in the order boards ask for
  // (the drive Windows runs from in the first), the same places the 3D model draws them.
  const m2 = byKind(board, "m2");
  const inside = facts.drives.filter((d) => !d.external);
  const nvme = inside.filter((d) => d.media === "nvme");
  if (m2.length || nvme.length) {
    const ids = new Set(m2.map((it) => it.id));
    const inSlot = new Map<string, (typeof nvme)[number]>();
    for (const p of placeDrives(inside, board)) if (p.at.kind === "m2" && ids.has(p.at.slot.id)) inSlot.set(p.at.slot.id, p.drive);
    const slots = m2.map((it) => { const d = inSlot.get(it.id); return d ? slot(it, "used", `${d.model}, ${driveSize(d.sizeGb)}`) : slot(it, "free"); });
    const extra = nvme.filter((d) => ![...inSlot.values()].includes(d));
    const n = nvme.length, t = m2.length;
    const drives: DriveRow[] = [
      ...m2.flatMap((it) => { const d = inSlot.get(it.id); return d ? [{ name: d.model, size: driveSize(d.sizeGb), slot: it.name, id: it.id }] : []; }),
      ...extra.map((d) => ({ name: d.model, size: driveSize(d.sizeGb), ...(t && !typical ? { slot: OFF_BOARD } : {}) })),
    ];
    out.push({
      key: "m2", title: "M.2 drives", slots, used: inSlot.size, total: (!typical && t) || undefined, bySlot: true, drives,
      // The rows name each drive and its slot, so the note only says what they can't: which slot is a guess, and a drive past the slots.
      note: n === 0 ? "No NVMe drives."
        : [
          t && extra.length ? `Windows doesn't say which of these ${n} is in ${t === 1 ? "the board's one M.2 slot" : `the board's ${t} M.2 slots`}. Rig's guess is ${[...inSlot.values()].map((d) => d.model).join(" and ")} there, and ${extra.map((d) => d.model).join(" and ")} on an adapter card.`
            : n > 1 && t > 1 ? "Windows doesn't say which slot each drive is in, so they're shown in the slots boards fill first, the drive Windows runs from in the first." : "",
          !t && extra.length ? `${extra.map((d) => d.model).join(" and ")} ${extra.length === 1 ? "is" : "are"} past the board's slots, most likely in an adapter card.` : "",
        ].filter(Boolean).join(" "),
    });
  }

  // SATA: every drive inside that isn't NVMe. Windows doesn't say which port, so this is a count with each drive named.
  // A drive Windows didn't say the kind of is listed here too: inside the case and not NVMe, it's almost always on a SATA port.
  const sata = byKind(board, "sata");
  const sataDrives = inside.filter((d) => d.media !== "nvme");
  if (sata.length || sataDrives.length) {
    const ports = sata.reduce((n, s) => n + portsOf(s), 0);
    const unsure = sataDrives.filter((d) => d.media === "unknown");
    out.push({
      key: "sata", title: "SATA ports", slots: sata.map((s) => slot(s, sataDrives.length ? "used" : "free")), used: sataDrives.length, total: ports || undefined, bySlot: false,
      drives: sataDrives.map((d) => ({ name: d.model, size: driveSize(d.sizeGb) })),
      note: !sataDrives.length ? "No SATA drives."
        : [
          sataDrives.length > 1 ? "Windows doesn't say which port each drive is on." : "Windows doesn't say which port it's on.",
          unsure.length ? `It didn't say how ${unsure.map((d) => d.model).join(" and ")} ${unsure.length === 1 ? "connects" : "connect"}, so Rig lists ${unsure.length === 1 ? "it" : "them"} here.` : "",
        ].filter(Boolean).join(" "),
    });
  }

  // Fans: the board reads a speed on each fan input. Names like "CPU Fan" say which header; "Fan #2" doesn't.
  const headers = byKind(board, "fan");
  if (headers.length || facts.fans.length) {
    const spinning = facts.fans.filter((f) => (fanRpm[f.id] ?? 0) > 0);
    const matched = new Map<string, number>();
    for (const f of facts.fans) {
      const h = fanHeader(f.name, headers);
      if (h) matched.set(h.id, fanRpm[f.id] ?? 0);
    }
    const all = headers.length > 0 && facts.fans.length > 0 && facts.fans.every((f) => fanHeader(f.name, headers));
    const slots = headers.map((h) => {
      const rpm = matched.get(h.id);
      return rpm === undefined ? slot(h, "unknown") : slot(h, rpm > 0 ? "used" : "free", rpm > 0 ? `${Math.round(rpm).toLocaleString("en-US")} rpm` : undefined);
    });
    out.push({
      // A typical board's one header isn't how many yours has: the spinning fans are counted against the inputs the board reports.
      key: "fan", title: "Fan headers", slots, used: spinning.length, total: (typical ? facts.fans.length : headers.length) || undefined, bySlot: all,
      note: !facts.fans.length ? "The board doesn't report fan speeds to Windows."
        : `${plural(spinning.length, "fan")} spinning on ${plural(facts.fans.length, "fan input")}.${all ? "" : " The board doesn't say which header each input is."}`,
    });
  }

  // Power: a running PC has its 24-pin and processor power plugged in. A second processor plug is optional.
  const power = byKind(board, "power");
  if (power.length) {
    const needed = (p: BoardItem) => p.id === "atx24" || p.id === "eps";
    out.push({
      key: "power", title: "Power", slots: power.map((p) => slot(p, needed(p) ? "used" : "unknown", needed(p) ? "Plugged in, or the PC wouldn't start" : undefined)), bySlot: true,
      note: power.some((p) => !needed(p)) ? "The second processor plug is optional, and Windows can't tell if it's in." : "Both have to be in for the PC to start.",
    });
  }

  // Headers Windows can't see into at all.
  const blind = byKind(board, "usb", "front-panel", "audio", "rgb");
  if (blind.length) {
    out.push({ key: "headers", title: "Front panel, USB, audio and lighting", slots: blind.map((b) => slot(b, "unknown")), bySlot: true, note: "Windows can't see what's plugged into these. Pick one to see its pins." });
  }

  // The drive groups name no position, and the list's own footer already says the drawing is a typical board's.
  if (typical) for (const g of out) if (g.key !== "m2" && g.key !== "sata") g.note = `${g.note} The slots are a typical board's until Rig reads your board's layout.`.trim();
  return out;
}

/** The header a fan input's name points to ("CPU Fan" -> CPU_FAN1, "System Fan #2" -> SYS_FAN2), or none for a bare "Fan #2". */
export function fanHeader(name: string, headers: BoardItem[]): BoardItem | undefined {
  const n = name.toLowerCase();
  const find = (re: RegExp) => headers.find((h) => re.test(h.name.toLowerCase()));
  if (/\bcpu\b/.test(n) && !/opt/.test(n)) return find(/^cpu_fan/);
  if (/\bpump\b|\baio\b/.test(n)) return find(/pump/);
  const m = /(system|chassis|sys|cha)\s*fan\s*#?\s*(\d+)/.exec(n);
  if (m) return find(new RegExp(`^(sys|cha)_?fan_?${m[2]}$`));
  return undefined;
}
