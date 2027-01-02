// The slots, plugs and headers a person means, whether they name one as it's printed (M2_2, CPU_FAN) or in plain words
// ("second ram slot", "usb-c front header").

import { boardItemFor } from "../boardNames";
import type { BoardItem, BoardShape } from "../build";
import type { PC } from "../model";

type Kind = BoardItem["kind"];
const is = (kind: Kind, label?: RegExp, not?: RegExp) => (i: BoardItem) => i.kind === kind && (!label || label.test(i.label)) && !not?.test(i.label);

/** Plain words for each thing on a board, closest first: "power button" is the front panel before "power" is a plug. */
const WORDS: readonly [RegExp, (i: BoardItem) => boolean][] = [
  [/speaker|buzzer/, is("front-panel", /speak|buzz/i)],
  [/front.?panel|f_panel|(power|reset).?(button|switch|sw\b)|\breset\b|(power|drive|hdd|disk|case).?(light|led)s?|case buttons?/, is("front-panel", /front panel/i)],
  [/usb.?c\b|type.?c\b/, is("usb", /usb-c/i)],
  [/usb.?3(\.\d)?|19.?pin/, is("usb", /usb 3/i)],
  [/usb.?2(\.0)?/, is("usb", /usb 2/i)],
  [/usb/, is("usb")],
  [/headphones?|audio|microphone|\bmic\b|sound/, is("audio")],
  [/argb|addressable/, is("rgb", /argb/i)],
  [/rgb|lighting|lights?\b|led strip/, is("rgb")],
  [/sata|hard (drive|disk)/, is("sata")],
  [/24.?pin|(board|atx|main) power/, is("power", /24-pin/i)],
  [/(cpu|processor) power|\beps\b|8.?pin/, is("power", undefined, /24-pin/i)],
  [/pump|\baio\b/, is("fan", /pump/i)],
  [/(cpu|processor|cooler).*fan|fan.*(cpu|processor|cooler)/, is("fan", /processor/i)],
  [/(case|chassis|system|sys|cha)[ _-]?fans?/, is("fan", /case/i)],
  [/fans?/, is("fan")],
  [/m\.?2|nvme|\bssd\b/, is("m2")],
  [/\bram\b|memory|dimms?|sticks?/, is("dimm")],
  [/graphics|\bgpu\b|video card/, is("pcie", /graphics/i)],
  [/pci.?e?( ?x\d+)?|expansion|(capture|wi-?fi|sound) card/, is("pcie")],
  [/battery|coin cell/, is("other", /battery/i)],
  [/cmos|clear/, is("other", /clear/i)],
  [/\btpm\b/, is("other", /tpm/i)],
  [/chipset/, is("chipset")],
  [/rear|back/, is("io")],
  [/cpu|processor|socket/, is("socket")],
];

const NTH = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"];
/** Which one in a row: "second", "2nd", "slot 2" or "_2". Undefined when the words don't say. */
function nthIn(rest: string): number | undefined {
  const word = NTH.findIndex((w) => rest.includes(w)), digit = /(?:^|[^a-z0-9])(\d)(?:st|nd|rd|th)?(?![a-z0-9])/.exec(rest.replace(/_/g, " "))?.[1];
  return word >= 0 ? word + 1 : digit ? Number(digit) : undefined;
}

const numberOf = (i: BoardItem) => { const n = /(\d+)\D*$/.exec(i.name)?.[1]; return n === undefined ? undefined : Number(n); };
/** In the order people count them: by their printed numbers, else from the processor out for memory and from the top down for the rest. */
function inOrder(items: readonly BoardItem[]): BoardItem[] {
  const memory = items[0]?.kind === "dimm", numbers = items.map(numberOf);
  const numbered = !memory && new Set(numbers).size === items.length && !numbers.includes(undefined);
  return [...items].sort((a, b) => (numbered ? numberOf(a)! - numberOf(b)! : memory ? a.u - b.u : a.v - b.v || a.u - b.u));
}

export interface Places {
  /** What the words mean. Empty when the board has no such thing. */
  items: BoardItem[];
  /** Every one of that kind, when the kind is there but the one asked for isn't: a fourth M.2 slot on a board with three. */
  of?: BoardItem[];
}

export function placesFor(asked: string, items: readonly BoardItem[], free: (i: BoardItem) => boolean = () => false): Places {
  const printed = boardItemFor(asked, items) ?? (asked.match(/[a-z][\w.+-]*\d\w*/gi) ?? []).map((t) => boardItemFor(t, items)).find((i) => i);
  if (printed) return { items: [printed] };
  const q = asked.toLowerCase(), row = WORDS.find(([re]) => re.test(q));
  if (!row) return { items: [] };
  const all = inOrder(items.filter(row[1])), rest = q.replace(row[0], " ");
  // SATA1-4 is one block of ports on the drawing, so any of them is that block.
  if (all.length === 1 && all[0].kind === "sata") return { items: all };
  const open = /\b(free|empty|spare|unused)\b/.test(q) ? all.filter(free) : all, n = nthIn(rest);
  const hit = /\b(last|bottom)\b/.test(rest) ? open.slice(-1) : n !== undefined ? open.slice(n - 1, n) : open;
  return hit.length || !all.length ? { items: hit } : { items: [], of: all };
}

/** A whole name as boards print them: one run of letters, digits and joins. Anything longer was read wrong, and isn't shown or passed on as a name. */
const PRINTED = /^[A-Z0-9][A-Z0-9_.+~()/-]{0,23}$/i;
export const printedName = (i: Pick<BoardItem, "name">): string => (PRINTED.test(i.name) ? i.name : "");

/** Whether the layout is this board's own, not a typical one. */
export const ownLayout = (b: Pick<BoardShape, "source">) => b.source !== "generic" && b.source !== "estimated";

/** What to write beside a spot: its printed name where Rig knows it, else what it is. A typical board's names aren't on this one, except the front panel's, which goes by the maker. */
export const spotName = (i: BoardItem, own: boolean): string =>
  (own || i.kind === "front-panel" ? printedName(i) : i.kind === "dimm" && i.name ? `Slot ${i.name}` : i.kind === "m2" ? `M.2 slot ${numberOf(i) ?? ""}`.trim() : "") || plainName(i);
/** "M.2 slot (processor, fastest)" is an M.2 slot. */
export const plainName = (i: BoardItem) => i.label.replace(/\s*\([^)]*\)/g, "");

export const boardName = (view: PC): string => { const mb = view.parts?.motherboard; return [mb?.maker, mb?.model].filter(Boolean).join(" ") || "Motherboard"; };

/** "A1", "A1 and B1", "A1, A2 and B1". */
export const listed = (names: readonly string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] ?? "");
