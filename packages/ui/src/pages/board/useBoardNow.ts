// Everything the motherboard's page says but its readings: the board's shape, what's in each slot, whose lanes it runs
// on, and what's worth a look.
import { useMemo } from "react";
import { boardLanes, boardUsage, laneMap, memorySeats, shortDriveName, usageWithLanes, usbUse, type BoardCheck, type BoardShape, type DriveMap, type LaneGroup, type LaneRow, type UnitFacts, type UsageGroup, type UsbUse } from "@rig/core";
import { useAppSelector, useStillPC } from "../../state";
import { useManualFacts } from "../../manuals/manualFacts";
import { useBoardShape } from "./boardStage";
import { useBoardChecks } from "./BoardView";

export interface BoardNow {
  board: BoardShape; known: boolean; laptop: boolean;
  usage: UsageGroup[];
  map: LaneGroup[] | null; lanes: LaneRow[] | null;
  checks: BoardCheck[];
  usb?: UsbUse; seats: ReturnType<typeof memorySeats>;
  /** A drive's name as short as it goes, by its id in the sheet. */
  short: (r: LaneRow) => string;
}

const NONE: readonly DriveMap[] = [];
/** Whether Rig knows where this board's slots are, from its own record or the manual's drawing. */
const isKnown = (b: BoardShape) => b.source !== "generic" && b.source !== "estimated";
export function useBoardNow(unit: UnitFacts | undefined): BoardNow {
  const pc = useStillPC(), facts = useAppSelector((c) => c.pc.board, Object.is);
  const board = useBoardShape(), checks = useBoardChecks(board), order = useManualFacts()?.memoryOrder;
  const units = useAppSelector((c) => c.pc.units, Object.is), drives = useAppSelector((c) => c.pc.drives, Object.is) ?? NONE;
  const map = useMemo(() => laneMap({ units, drives, board }), [units, drives, board]);
  const lanes = useMemo(() => boardLanes(map, units), [map, units]);
  // Without the fans' speeds, which change with every reading and have a row of their own.
  const usage = useMemo(() => (facts ? usageWithLanes(boardUsage(board, facts, {}, order), map) : []), [board, facts, order, map]);
  const usb = useMemo(() => usbUse(unit), [unit]), seats = useMemo(() => memorySeats(units), [units]);
  const short = useMemo(() => (r: LaneRow) => { const d = r.kind === "drive" ? drives.find((x) => String(x.disk) === r.unit) : undefined; return d ? shortDriveName(d) : r.name; }, [drives]);
  const laptop = pc.kind === "laptop";
  return useMemo(() => ({ board, known: isKnown(board) && !laptop, laptop, usage, map, lanes, checks, usb, seats, short }), [board, laptop, usage, map, lanes, checks, usb, seats, short]);
}

/** The one thing on the board most worth a look, in a few words, and the row or slot that says it. */
export function worthALook(b: Pick<BoardNow, "lanes" | "checks" | "short">): { text: string; lane?: string; item?: string } | null {
  const slow = b.lanes?.find((r) => r.look && r.kind !== "usb"), usb = b.lanes?.find((r) => r.look && r.kind === "usb"), [check] = b.checks;
  if (check) return { text: check.key === "mem-speed" ? `Memory ${check.title.charAt(0).toLowerCase()}${check.title.slice(1)}` : check.title, item: check.items[0] };
  if (slow) return { text: `${b.short(slow)} runs ${slow.look!.charAt(0).toLowerCase()}${slow.look!.slice(1)}`.replace(/runs runs/, "runs"), lane: slow.key };
  return usb ? { text: usb.look!, lane: usb.key } : null;
}

