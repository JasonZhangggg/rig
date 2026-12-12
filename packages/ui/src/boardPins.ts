// A board header's pins and the colors Rig draws wires and cables in: words and colors only, no 3D, so the pages that
// list them don't wait on the board view's code.
import { pinNumber, type BoardItem } from "@rig/core";
import { contrast } from "./appearance";

export interface PinGroup {
  /** What plugs in ("Power switch"), without its + or − mark. */
  name: string;
  color: string;
  pins: { index: number; number: number; sign: "+" | "−" | "" }[];
}

// The colors the wires themselves usually have, so the map matches the plug in the person's hand.
/**
 * Pin colors: a different hue for each kind of wire, kept soft so they sit with the app's warm greys.
 * Power is clay or ochre, signals sage or slate, ground graphite, spare pins grey.
 */
export const soft = { slate: "#7E95B0", sage: "#8FA88A", ochre: "#C9A45C", clay: "#C27B5C", plum: "#9C849F", grey: "#A7A39B" };
/** Slots and ports in use, as a filled frame on the dark board or card: a light grey, since in use is a fact, not a status. */
export const IN_USE = "#C7C7CC";
const wireColor: Record<string, string> = {
  Ground: "#3a3b3f", "+12V": soft.ochre, "+5V": soft.clay, Speed: soft.sage, PWM: soft.slate, Data: soft.sage,
  Red: soft.clay, Green: soft.sage, Blue: soft.slate,
  "Power switch": soft.clay, Reset: soft.ochre, "Power LED": soft.sage, "HDD LED": soft.slate, Reserved: soft.grey,
};
const spare = [soft.slate, soft.sage, soft.clay, soft.plum, soft.ochre, soft.grey];
/** Each cable's color, on the board and beside its row in the Cables tab. */
export const cableColor: Record<string, string> = { eps: soft.clay, eps2: soft.plum, atx24: soft.ochre, gpu: soft.slate };
/** Dark ink on a light pin, white on a dark one. */
export const pinInk = (hex: string) => (contrast(hex, "#1B1B1F") >= contrast(hex, "#FFFFFF") ? "#1B1B1F" : "#FFFFFF");

/** A header's pins grouped by what plugs into them, in the order of their lowest pin number. */
export function pinGroups(item: BoardItem): PinGroup[] {
  const p = item.pins;
  if (!p?.names) return [];
  const missing = p.missing ?? [];
  const by = new Map<string, PinGroup>();
  p.names.forEach((raw, i) => {
    if (!raw || missing.includes(i)) return;
    const m = /^(.*?)\s*([+−-])$/.exec(raw);
    const name = m ? m[1] : raw, sign = m ? (m[2] === "+" ? "+" : "−") : "";
    if (!by.has(name)) by.set(name, { name, color: wireColor[name] ?? spare[by.size % spare.length], pins: [] });
    by.get(name)!.pins.push({ index: i, number: pinNumber(item, i), sign });
  });
  const out = [...by.values()];
  for (const g of out) g.pins.sort((a, b) => a.number - b.number);
  return out.sort((a, b) => a.pins[0].number - b.pins[0].number);
}

/** The line under a pin map: where the names come from, how to read the map, and how the plug goes on. */
export function pinNote(item: BoardItem, groups: PinGroup[]): string {
  const p = item.pins;
  const read = "Seen from above. Pin 1 is square.";
  if (p?.from === "manual") {
    const whose = p.maker ? `${p.maker} wires this header its own way` : "This header's layout differs from board to board";
    return `${whose}, so Rig can't say which pin is which. Your board's manual shows it on its front panel page, with pin 1 drawn square.`;
  }
  const from = p?.from === "maker" && p.maker ? `${p.maker}'s layout for this header. `
    : p?.from === "typical" ? "The layout most boards use. Check your board's manual before you plug in. " : "";
  const led = groups.some((g) => g.pins.some((q) => q.sign) && /LED/.test(g.name)) ? " On an LED plug, + is the colored wire." : "";
  // USB 2 and audio take one plug: the blocked hole shows which way round it goes.
  const keyed = (item.kind === "usb" || item.kind === "audio") && p?.missing?.length ? " The plug's blocked hole goes over the missing pin." : "";
  return `${from}${read}${led}${keyed}`;
}
