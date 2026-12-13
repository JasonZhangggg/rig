// Whether the parts on the motherboard run as fast as they can, from what Windows reports: memory at its kit's speed,
// one stick on each channel, and the graphics card on all its lanes. Each check names the board items it's about, so
// the 3D board and the Slots tab can point at the slot. Nothing here is a fault: these are things worth knowing.
import type { BoardFacts } from "./model";
import type { BoardShape } from "./build";
import { memoryIn } from "./boardUsage";
import { speedGap } from "./diagnose";

export interface BoardCheck {
  key: "mem-speed" | "mem-channel" | "mem-single" | "mem-slots" | "gpu-lanes";
  /** The group in the Slots tab it belongs with. */
  group: "memory" | "pcie";
  /** The board items it's about: the slots to point at. */
  items: string[];
  /** A few words for the slot's row ("Runs at 4800 MT/s"). */
  title: string;
  /** What it means and what would fix it, in a sentence or two. */
  says: string;
}

/** The memory profile's name in the BIOS, from who makes the processor. */
function profile(cpu?: string) {
  if (/\bAMD\b|Ryzen|Threadripper/i.test(cpu ?? "")) return "EXPO";
  if (/\bIntel\b|Core|Xeon/i.test(cpu ?? "")) return "XMP";
  return "XMP or EXPO";
}

/**
 * The checks that apply now, memory first. cpu is the processor's name, for the BIOS words. A check Rig can't be sure
 * of, like slots it had to guess, is left out rather than shown as a maybe.
 */
export function boardChecks(board: BoardShape, facts: BoardFacts, cpu?: string): BoardCheck[] {
  const out: BoardCheck[] = [];
  const { dimms, placed, guessed } = memoryIn(board, facts);
  const used = dimms.filter((d) => placed.has(d.name));
  const id = (name: string) => dimms.find((d) => d.name === name)?.id;

  const gap = speedGap(facts.memory.map((m) => ({ speedMhz: m.mts, partNumber: m.partNumber })));
  if (gap && used.length) {
    out.push({
      key: "mem-speed", group: "memory", items: used.map((d) => d.id),
      title: `Runs at ${gap.running} MT/s`,
      says: `This kit is made for ${gap.rated} MT/s. Turning on ${profile(cpu)} in the BIOS lets it run at full speed.`,
    });
  }

  // Channels: boards print A and B on their slots. Two sticks belong one on each.
  const names = dimms.map((d) => d.name);
  const four = ["A1", "A2", "B1", "B2"].every((n) => names.includes(n));
  const two = names.includes("A2") && names.includes("B2");
  if (facts.memory.length === 1 && two && dimms.length >= 2) {
    const empty = placed.has("A2") ? "B2" : "A2";
    out.push({
      key: "mem-single", group: "memory", items: [...used.map((d) => d.id), id(empty)!].filter(Boolean),
      title: "One stick, one channel",
      says: `With one stick, the processor reads memory at half the speed it could. A matching second stick in ${empty} fixes that.`,
    });
  } else if (!guessed && facts.memory.length === 2 && used.length === 2) {
    const [a, b] = used.map((d) => d.name).sort();
    if (a[0] === b[0]) {
      const other = a[0] === "A" ? "B" : "A";
      out.push({
        key: "mem-channel", group: "memory", items: [...used.map((d) => d.id), id(`${other}2`)!].filter(Boolean),
        title: "Both sticks on one channel",
        says: `${a} and ${b} share channel ${a[0]}, so memory runs at half the speed it could. Moving the stick in ${a} to ${other}2 puts one on each channel.`,
      });
    } else if (four && a === "A1" && b === "B1") {
      out.push({
        key: "mem-slots", group: "memory", items: [id("A1"), id("B1"), id("A2"), id("B2")].filter((x): x is string => !!x),
        title: "In the slots boards fill last",
        says: "Most boards run two sticks best in A2 and B2, and can be less stable at full speed in A1 and B1. The board's manual says which.",
      });
    }
  }

  // The graphics card's link: a card made for 16 lanes running on fewer.
  const link = facts.gpuLink;
  const top = board.items.find((i) => i.id === "pcie1") ?? board.items.find((i) => i.kind === "pcie");
  if (facts.gpu && link && top && link.lanes > 0 && link.lanes < link.maxLanes) {
    out.push({
      key: "gpu-lanes", group: "pcie", items: [top.id],
      title: `Running at x${link.lanes}`,
      says: `The graphics card can use ${link.maxLanes} lanes but runs on ${link.lanes}. That's usual in a lower slot, or where the board shares lanes with an M.2 drive. In ${top.name || "the top slot"} it usually gets all ${link.maxLanes}.`,
    });
  }
  return out;
}
