// Header and slot names as a manual or an answer prints them, matched to the items on Rig's drawing of the board.
// The two often differ: Rig's record of MSI's Tomahawk says CPU_FAN1 and JFP1 where its manual says CPU_FAN and
// F_PANEL. A name that could be more than one item stays unmatched, so Rig never lights the wrong header.
import { slotName, type BoardItem } from "./build";
import type { DiagramKind, ManualDiagram } from "./manuals";

const key = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
/** MSI puts a J before its header names: JRGB1 is the RGB_1 another manual prints. Only for a name with an _ in it, as "USB3" is rarely JUSB3. */
const bare = (k: string) => k.replace(/^J(?=[A-Z])/, "");
const unnumbered = (k: string) => k.replace(/\d+$/, "");
/** The number a name ends in; a header printed without one is the first of its kind. */
const numberOf = (k: string) => Number(/\d+$/.exec(k)?.[0] ?? 1);
/** "USB_2" and "USB_3" are as often the USB version as a header's number, so they never stand for JUSB2 or JUSB3. */
const usbVersion = /^USB[_-]\d$/i;

/** Names that mean one kind of header whatever the maker prints, and the label that picks it out from others of its kind. */
const kindNames: [RegExp, BoardItem["kind"], RegExp?][] = [
  [/^(F_?PANEL\d?|PANEL\d?|JFP\d?)$/, "front-panel", /front panel/i],
  [/^CPU_?FAN\d?$/, "fan", /processor/i],
  // A pump header by each maker's name: MSI's PUMP_FAN1 and PUMP_SYS1, ASUS's AIO_PUMP and W_PUMP+, Gigabyte's SYS_FAN5_PUMP.
  [/^(PUMP_?(FAN|SYS)\d?|AIO_?PUMP\d?|W_?PUMP\+?\d?|SYS_?FAN\d_?PUMP)$/, "fan", /pump/i],
  [/^(JAUD\d?|F_?AUDIO|AAFP|HD_?AUDIO)$/, "audio"],
  [/^(ATX_?PWR\d?|EATX_?PWR\d?)$/, "power", /24-pin/i],
];

/** The socket, heatsinks and rear ports carry names ("AM5") that answers use for other things. */
const named = (i: BoardItem) => !!i.name && !["socket", "io", "heatsink", "chipset"].includes(i.kind);
const one = (list: BoardItem[]) => (list.length === 1 ? list[0] : undefined);

/**
 * The board item a printed name means: the same name ("JUSB1"), a memory slot ("DIMM_A2" is A2), the name without its
 * number when only one item has it ("CPU_FAN" is CPU_FAN1), else the one header of that kind ("F_PANEL" is JFP1).
 * Undefined when nothing or more than one item fits.
 */
export function boardItemFor(printed: string, items: readonly BoardItem[]): BoardItem | undefined {
  const pool = items.filter(named);
  const slot = slotName(printed);
  if (slot) return one(pool.filter((i) => i.kind === "dimm" && i.name === slot));
  const k = key(printed);
  if (!k) return undefined;
  const joined = printed.includes("_") && !usbVersion.test(printed);
  const same = pool.filter((i) => key(i.name) === k || (joined && bare(key(i.name)) === bare(k)));
  if (same.length) return one(same);
  const numbered = /\d$/.test(k) ? undefined : one(pool.filter((i) => unnumbered(key(i.name)) === k || (joined && unnumbered(bare(key(i.name))) === bare(k))));
  if (numbered) return numbered;
  const kind = kindNames.find(([re]) => re.test(printed.toUpperCase()));
  // "CPU_FAN2" is a second processor fan header: on a board with only CPU_FAN1 it names nothing.
  const sameNumber = (i: BoardItem) => !/\d$/.test(k) || numberOf(key(i.name)) === numberOf(k);
  return kind && one(pool.filter((i) => i.kind === kind[1] && (!kind[2] || kind[2].test(i.label)) && sameNumber(i)));
}

export interface BoardMention { start: number; end: number; text: string; item: BoardItem }

// Printed names are capitals and digits joined by _ or - ("F_PANEL", "M2_1", "JUSB1"), or a memory slot ("DIMM A2").
const printedName = /\bDIMM[ _-]?[AB][12]\b|\b[A-Z][A-Z0-9]*(?:[_-][A-Z0-9]+)*\b/g;

/** The header and slot names in a run of text that name one item on this board, in order. */
export function boardMentions(text: string, items: readonly BoardItem[]): BoardMention[] {
  const out: BoardMention[] = [];
  for (const m of text.matchAll(printedName)) {
    // A plain word ("CPU", "USB") is never one header.
    if (!/[\d_]/.test(m[0])) continue;
    const item = boardItemFor(m[0], items);
    if (item) out.push({ start: m.index, end: m.index + m[0].length, text: m[0], item });
  }
  return out;
}

const diagramOf: Partial<Record<BoardItem["kind"], DiagramKind>> = {
  "front-panel": "front-panel", fan: "fan-headers", dimm: "memory-slots", m2: "m2-slots", rgb: "rgb-headers", usb: "usb-headers", power: "power-connectors",
};

/** The manual page that explains a board item: its kind's diagram, else the board layout. */
export function manualPageFor(item: BoardItem, diagrams: readonly ManualDiagram[]): ManualDiagram | undefined {
  const kind = diagramOf[item.kind];
  return (kind && diagrams.find((d) => d.kind === kind)) || diagrams.find((d) => d.kind === "board-layout");
}
