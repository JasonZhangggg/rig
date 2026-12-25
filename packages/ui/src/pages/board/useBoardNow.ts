// Everything the motherboard's page draws but its readings: the board's shape, what's in each slot, whose lanes it runs
// on, and what's worth a look.
import { useMemo } from "react";
import { boardLanes, boardUsage, factOf, isTable, laneMap, memorySeats, shortDriveName, usageWithLanes, usbUse, type BoardCheck, type BoardLanes, type BoardShape, type DriveMap, type LaneGroup, type LaneRow, type SlotUse, type UnitFacts, type UsageGroup, type UsbUse, limitOf } from "@rig/core";
import { useAppSelector, useStillPC } from "../../state";
import { useManualFacts } from "../../manuals/manualFacts";
import { isKnown } from "./planLayout";
import { useBoardShape } from "./boardStage";
import { useBoardChecks } from "./BoardView";

export interface BoardNow {
  board: BoardShape; known: boolean; laptop: boolean;
  usage: UsageGroup[]; slots: Map<string, SlotUse>;
  map: LaneGroup[] | null; lanes: BoardLanes | null;
  checks: BoardCheck[];
  /** What the board says of itself, in words. */
  facts: Partial<Record<"socket" | "chipset" | "biosVersion" | "biosDate" | "secureBoot" | "memMax" | "audio", string>>;
  /** The processor, without its maker: "Core i7-9700". */
  cpu?: string;
  usb?: UsbUse; seats: ReturnType<typeof memorySeats>;
  /** A drive's name as short as it goes, by its id in the sheet. */
  short: (r: LaneRow) => string;
}

const NONE: readonly DriveMap[] = [];
export function useBoardNow(unit: UnitFacts | undefined): BoardNow {
  const pc = useStillPC(), facts = useAppSelector((c) => c.pc.board, Object.is);
  const board = useBoardShape(), checks = useBoardChecks(board), order = useManualFacts()?.memoryOrder;
  const units = useAppSelector((c) => c.pc.units, Object.is), drives = useAppSelector((c) => c.pc.drives, Object.is) ?? NONE;
  const map = useMemo(() => laneMap({ units, drives, board }), [units, drives, board]);
  const lanes = useMemo(() => boardLanes(map, units), [map, units]);
  // Without the fans' speeds, which change with every reading and have a row of their own.
  const usage = useMemo(() => (facts ? usageWithLanes(boardUsage(board, facts, {}, order), map) : []), [board, facts, order, map]);
  // A slot Windows alone can't see into, that the board itself lists, is in use or free as the board says.
  const slots = useMemo(() => {
    const listed = new Map(isKnown(board) ? map?.flatMap((g) => g.lanes).map((l) => [l.slot, l]) : []);
    return new Map(usage.flatMap((g) => g.slots).map((s): [string, SlotUse] => { const l = s.state === "unknown" && s.name ? listed.get(s.name) : undefined; return [s.id, l ? { ...s, state: l.used ? "used" : "free", what: l.used ? l.what : undefined } : s]; }));
  }, [usage, board, map]);
  const usb = useMemo(() => usbUse(unit), [unit]), seats = useMemo(() => memorySeats(units), [units]);
  const short = useMemo(() => (r: LaneRow) => { const d = r.kind === "drive" ? drives.find((x) => String(x.disk) === r.unit) : undefined; return d ? shortDriveName(d) : r.name; }, [drives]);
  const said = useMemo(() => Object.fromEntries((["socket", "chipset", "biosVersion", "biosDate", "secureBoot", "memMax", "audio"] as const).flatMap((f) => {
    const v = f === "memMax" ? limitOf(unit, "motherboard.memMax") : factOf(unit, `motherboard.${f}`);
    return v === undefined || isTable(v) ? [] : [[f, Array.isArray(v) ? v.join(", ") : String(v)]];
  })) as BoardNow["facts"], [unit]);
  const cpu = pc.parts?.cpu?.name.replace(/^(Intel|AMD) | w\/ .*$/g, ""), laptop = pc.kind === "laptop";
  return useMemo(() => ({ board, known: isKnown(board) && !laptop, laptop, usage, slots, map, lanes, checks, facts: said, cpu, usb, seats, short }), [board, laptop, usage, slots, map, lanes, checks, said, cpu, usb, seats, short]);
}

/** The one thing on the board most worth a look, in a few words, and the row or slot that says it. */
export function worthALook(b: Pick<BoardNow, "lanes" | "checks" | "short">): { text: string; lane?: string; item?: string } | null {
  const slow = b.lanes?.rows.find((r) => r.look && r.kind !== "usb"), usb = b.lanes?.rows.find((r) => r.look && r.kind === "usb"), [check] = b.checks;
  if (check) return { text: check.key === "mem-speed" ? `Memory ${check.title.charAt(0).toLowerCase()}${check.title.slice(1)}` : check.title, item: check.items[0] };
  if (slow) return { text: `${b.short(slow)} runs ${slow.look!.charAt(0).toLowerCase()}${slow.look!.slice(1)}`.replace(/runs runs/, "runs"), lane: slow.key };
  return usb ? { text: usb.look!, lane: usb.key } : null;
}

