// A drive's life so far in a few short lines, each number from one of its own counters. The counters no line speaks of
// are in its health table alone.

import { healthRecord, type HealthRow } from "./sheet/healthRecord";
import { driveMedia } from "./sheet/derive/ssd";
import { sheetOf } from "./sheet/sheet";
import type { UnitFacts } from "./sheet/model";

export interface StoryBit {
  /** The number, with its unit: "9,120 hours". */
  value: string;
  /** What it's of, after it: "on". */
  words: string;
  /** The fact it says. */
  fact: string;
  /** Its counter in the health table. Missing where the drive only gives a limit. */
  counter?: string;
  tone?: HealthRow["tone"];
}
export interface StoryLine { id: string; title: string; bits: StoryBit[] }

/** A fact, the counters it can come from (NVMe's numbers, then SATA's), and its words for one and for more. */
type Bit = [fact: string, nvme: string | null, sata: string[], one: string, more?: string];
const LINES: [id: string, title: string, bits: Bit[]][] = [
  ["spots", "Bad sectors", [["ssd.waiting", null, ["C5"], "waiting"], ["ssd.unreadable", null, ["C6"], "unreadable"], ["ssd.moved", null, ["05"], "moved"], ["ssd.failedReads", null, ["BB"], "failed read", "failed reads"], ["ssd.crc", null, ["C7"], "cable error", "cable errors"]]],
  ["on", "Switched on", [["ssd.hours", "0C", ["09"], ""], ["ssd.cycles", "0B", ["0C"], "start", "starts"]]],
  ["power", "Lost power", [["ssd.unsafe", "0D", ["AE", "C0"], "time", "times"]]],
  ["data", "Data", [["ssd.written", "07", ["F6", "F1", "E1"], "written"], ["ssd.nand", null, ["F8"], "to its flash"], ["ssd.read", "06", ["F2"], "read"], ["ssd.busy", "0A", [], "busy"]]],
  ["wear", "Wear", [["ssd.life", "05", ["CA", "B1", "E9", "E7"], "used"], ["ssd.spare", "03", [], "spare left"], ["ssd.spareFloor", "04", [], "is the least"]]],
  ["faults", "Faults", [["ssd.warning", "01", [], "now"], ["ssd.mediaErrors", "0E", [], "data error", "data errors"], ["ssd.errorLog", "0F", [], "log note", "log notes"]]],
  ["heat", "Heat", [["ssd.hot", "10", [], "too warm"], ["ssd.crit", "11", [], "critical"], ["ssd.warnAt", null, [], "is too warm"], ["ssd.critAt", null, [], "is critical"]]],
];

/** The lines, most telling first. On a hard disk its bad sectors lead, elsewhere they come with the wear. */
export function driveStory(u: UnitFacts): StoryLine[] {
  const rows = new Map(sheetOf(u).groups.flatMap((g) => g.rows).map((r) => [r.id, r])), record = healthRecord(u);
  const counters = "rows" in record ? record.rows : [], nvme = u.kind === "nvme";
  const lines = LINES.map(([id, title, bits]): StoryLine => ({
    id, title: id === "spots" && driveMedia(u) !== "hdd" ? "Faults" : title,
    bits: bits.flatMap(([fact, log, smart, one, more = one]): StoryBit[] => {
      const r = rows.get(fact);
      if (r?.value === undefined || r.text === undefined) return [];
      const at = counters.find((c) => (nvme ? c.id === log : smart.includes(c.id)));
      const value = fact === "ssd.life" && typeof r.value === "number" ? `${100 - r.value}%` : (fact === "ssd.hot" || fact === "ssd.crit") && r.text === "None" ? "0 minutes" : typeof r.value === "number" && r.value === 0 ? "0" : r.text;
      return [{ value, words: r.value === 1 ? one : more, fact, ...(at ? { counter: at.id, ...(at.tone ? { tone: at.tone } : {}) } : {}) }];
    }),
  })).filter((l) => l.bits.length);
  if (driveMedia(u) === "hdd") return lines;
  return [...lines.filter((l) => l.id !== "spots"), ...lines.filter((l) => l.id === "spots")];
}
