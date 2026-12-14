// Where a new part would go on the motherboard: the slot for another memory stick, SSD or graphics card, worked out
// from what's in use now (boardUsage) and how each slot is wired (BoardItem.spec). The board view draws it as an
// outline in that slot, with one or two sentences on why there and what it changes.
import type { BoardItem, BoardShape } from "./build";
import type { SlotUse, UsageGroup } from "./boardUsage";
import { sharesOf, specLine } from "./slotSpec";

export type PlanKind = "memory" | "storage" | "graphics";

export interface BoardPlan {
  kind: PlanKind;
  /** The slots the new part goes in, as board item ids, for the outline on the board. */
  items: string[];
  /** What to do, in a few words ("Add one stick in B2"). */
  title: string;
  /** Why there, and what it changes, in a sentence or two. */
  says: string;
  /** What to check first, when Rig can't see enough to be sure ("Windows doesn't say..."). */
  check?: string;
}

/** The kinds of upgrade a board has room to show, in the order the board view offers them. */
export const planKinds: { kind: PlanKind; label: string }[] = [
  { kind: "memory", label: "Memory" },
  { kind: "storage", label: "SSD" },
  { kind: "graphics", label: "Graphics card" },
];

const names = (ss: { name: string }[]) => ss.map((s) => s.name).join(" and ");
const groupOf = (usage: UsageGroup[], key: UsageGroup["key"]) => usage.find((g) => g.key === key);

/** Where a new part of this kind goes on the board, or null when the board has no slot of that kind. */
export function planUpgrade(board: BoardShape, usage: UsageGroup[], kind: PlanKind): BoardPlan | null {
  if (kind === "memory") return planMemory(groupOf(usage, "memory"));
  if (kind === "storage") return planStorage(board, groupOf(usage, "m2"), groupOf(usage, "sata"));
  return planGraphics(board, groupOf(usage, "pcie"));
}

// Boards fill A2 and B2 first, one stick on each channel, then A1 and B1.
const FILL = ["A2", "B2", "A1", "B1"];
const fillOrder = (slots: SlotUse[]) => [...slots].sort((a, b) => rank(a.name) - rank(b.name));
const rank = (n: string) => { const i = FILL.indexOf(n); return i < 0 ? FILL.length : i; };

function planMemory(g: UsageGroup | undefined): BoardPlan | null {
  if (!g?.slots.length) return null;
  const used = g.slots.filter((s) => s.state === "used"), free = fillOrder(g.slots.filter((s) => s.state === "free"));
  if (!free.length) {
    return {
      kind: "memory", items: used.map((s) => s.id), title: "Every memory slot is full",
      says: "More memory means swapping these sticks for bigger ones. Two bigger sticks usually run faster than four smaller ones.",
    };
  }
  if (used.length === 1 && g.slots.length > 1) {
    const to = free[0];
    return {
      kind: "memory", items: [to.id], title: `Add one stick in ${to.name}`,
      says: `A stick matching the one you have, in ${to.name}, puts one on each channel, so memory runs at twice the speed it does now.`,
    };
  }
  // Two at a time, as a matched pair, so both channels stay even.
  const pair = free.slice(0, used.length % 2 ? 1 : 2);
  const four = used.length + pair.length >= 4;
  return {
    kind: "memory", items: pair.map((s) => s.id),
    title: pair.length === 1 ? `Add one stick in ${pair[0].name}` : `Add two sticks in ${names(pair)}`,
    says: used.length === 0 ? "Boards fill these two first, one stick on each channel."
      : `A kit that matches the sticks you have keeps them running together.${four ? " With four sticks, memory often runs a little slower than with two." : ""}`,
  };
}

/** Faster first: wired to the processor, then the newest PCIe, then the most lanes, then the board's own order. */
function speedScore(it: BoardItem) {
  const s = it.spec ?? {};
  return (s.from === "cpu" ? 1000 : 0) + (s.gen ?? 0) * 10 + (s.lanes ?? 0);
}

function planStorage(board: BoardShape, m2: UsageGroup | undefined, sata: UsageGroup | undefined): BoardPlan | null {
  const free = (m2?.slots ?? []).filter((s) => s.state === "free");
  if (!free.length) {
    if (!m2?.slots.length && !sata?.slots.length) return null;
    if (sata?.slots.length) {
      return {
        kind: "storage", items: sata.slots.map((s) => s.id), title: m2?.slots.length ? "Every M.2 slot is in use" : "Add a SATA SSD",
        says: `${m2?.slots.length ? "A SATA SSD on one of these ports is the way to add a drive. " : ""}It needs a SATA cable to the board and a power cable from the power supply.`,
      };
    }
    // The layout shows no SATA ports, but a SATA drive is plugged into one, so the board has them.
    if (sata?.used) {
      return {
        kind: "storage", items: [], title: m2?.slots.length ? "Every M.2 slot is in use" : "Add a SATA SSD",
        says: `${m2?.slots.length ? "A 2.5-inch SATA SSD is the way to add a drive. " : ""}This PC already has a SATA drive, so the board has SATA ports. It needs a SATA cable to the board and a power cable from the power supply.`,
      };
    }
    return { kind: "storage", items: (m2?.slots ?? []).map((s) => s.id), title: "Every M.2 slot is in use", says: "More room means swapping one of these drives for a bigger one, or adding an adapter card." };
  }
  const items = new Map(board.items.map((i) => [i.id, i]));
  const best = [...free].sort((a, b) => speedScore(items.get(b.id)!) - speedScore(items.get(a.id)!))[0];
  const it = items.get(best.id)!;
  const line = specLine(it);
  const shared = sharesOf(it, board).map((s) => s.says);
  const fastest = free.length > 1 && line ? `It's the fastest free slot, ${line}.` : line ? `It runs at ${line}.` : "";
  return {
    kind: "storage", items: [best.id], title: `Add an NVMe SSD in ${best.name}`,
    says: [fastest, ...shared].filter(Boolean).join(" ") || "An NVMe SSD screws into this slot, with no cables.",
    // With more than one drive, the slots each sits in are Rig's guess (boardUsage), so the free one may not be.
    check: (m2?.used ?? 0) >= 1 && (m2?.slots.length ?? 0) > 1 ? "Windows doesn't say which slot each drive is in, so check this one is empty first." : undefined,
  };
}

function planGraphics(board: BoardShape, g: UsageGroup | undefined): BoardPlan | null {
  if (!g?.slots.length) return null;
  const items = new Map(board.items.map((i) => [i.id, i]));
  // The slot graphics cards go in: boardUsage's top slot, else the one wired with the most lanes from the processor.
  const top = g.slots.find((s) => s.state === "used") ?? [...g.slots].sort((a, b) => speedScore(items.get(b.id)!) - speedScore(items.get(a.id)!))[0];
  const line = specLine(items.get(top.id)!);
  const has = g.slots.some((s) => s.state === "used");
  return {
    kind: "graphics", items: [top.id], title: has ? `Swap the card in ${top.name}` : `Add a graphics card in ${top.name}`,
    says: `${has ? "A new card goes in the same slot" : "This is the slot cards run fastest in"}${line ? `, ${line}` : ""}. Check your power supply has the watts and plugs the new card asks for.`,
  };
}
