// What each pin of a board's small headers carries: the front panel (power switch, reset, LEDs), front USB 2,
// front audio and fans. Most of these are fixed by Intel's front panel I/O design guide, which every maker follows
// for USB 2, audio and fans; front panel headers differ by maker, so each maker's usual layout is kept here, taken
// from its manuals. A board Rig has its own record for keeps that record's names.
//
// Pins are kept by the number printed in the manual and turned into the board view's grid order here, so a header
// lying along the board's edge and one standing on end both come out right.

import type { BoardItem } from "./build";
import { makerName } from "./manualParts";

type Pins = NonNullable<BoardItem["pins"]>;

/**
 * The number printed beside a pin, from its place in the grid (row by row, top row first). A header two rows deep
 * counts across the rows, odd pins in the first row (1, 3, 5 over 2, 4, 6) or, with oddRow 1, in the second; any
 * other counts along each row in turn.
 */
export function pinNumber(item: Pick<BoardItem, "pins">, i: number): number {
  const { cols, rows, oddRow } = item.pins!;
  const r = Math.floor(i / cols), c = i % cols;
  return rows === 2 ? c * 2 + (oddRow === 1 ? 1 - r : r) + 1 : i + 1;
}

/** A pin's place in the grid from its printed number: the reverse of pinNumber. */
export function pinIndex(grid: Pick<Pins, "cols" | "rows" | "oddRow">, n: number): number {
  if (grid.rows !== 2) return n - 1;
  const row = (n - 1) % 2;
  return (grid.oddRow === 1 ? 1 - row : row) * grid.cols + Math.floor((n - 1) / 2);
}

/** One header's pinout as its manual prints it. */
export interface Pinout {
  /** Pins along the header's long side and across it. */
  long: number; short: number;
  /** Pin numbers with no pin (the key that lines the plug up). */
  key?: number[];
  /** What each pin number carries; pins left out aren't connected. A trailing + or − marks an LED's side. */
  names: Record<number, string>;
}

/** Where a header's pin names came from, which the pin map says. */
export type PinsFrom = Pins["from"];

// Intel's front panel layout, which MSI and ASRock keep as it is: LEDs on the left, switches on the right.
const intelPanel: Pinout = {
  long: 5, short: 2, key: [10],
  names: { 1: "HDD LED +", 2: "Power LED +", 3: "HDD LED −", 4: "Power LED −", 5: "Reset", 6: "Power switch", 7: "Reset", 8: "Power switch" },
};

/** MSI's JFP2, beside JFP1: a case speaker and the board's own buzzer. */
const msiSpeaker: Pinout = { long: 2, short: 2, names: { 1: "Speaker −", 2: "Buzzer +", 3: "Buzzer −", 4: "Speaker +" } };

/** Front USB 2 (9 pins): two ports side by side, pin 9 blocked. */
const usb2: Pinout = {
  long: 5, short: 2, key: [9],
  names: { 1: "+5V", 2: "+5V", 3: "Data −", 4: "Data −", 5: "Data +", 6: "Data +", 7: "Ground", 8: "Ground" },
};

/** Front audio (HD Audio), pin 8 blocked. */
const audio: Pinout = {
  long: 5, short: 2, key: [8],
  names: { 1: "Mic", 2: "Ground", 3: "Mic", 4: "Jack sense", 5: "Headphones", 6: "Jack sense", 7: "Jack sense", 9: "Headphones", 10: "Jack sense" },
};

const fan: Pinout = { long: 4, short: 1, names: { 1: "Ground", 2: "+12V", 3: "Speed", 4: "PWM" } };

/** A maker's front panel headers: which printed names each pinout is for. */
interface PanelRule { name: RegExp; pinout: Pinout }
const panels: Record<string, PanelRule[]> = {
  MSI: [{ name: /^JFP1$/i, pinout: intelPanel }, { name: /^JFP2$/i, pinout: msiSpeaker }],
  ASRock: [{ name: /^PANEL\d?$/i, pinout: intelPanel }],
};
/**
 * Makers whose front panel headers aren't Intel's layout: ASUS's 20-pin PANEL and Gigabyte's 20-pin F_PANEL carry the
 * speaker and case-open pins too, in places that vary by board, so only the board's manual says which pin is which.
 */
const ownPanels: Record<string, { name: string; long: number }> = {
  ASUS: { name: "PANEL", long: 10 },
  Gigabyte: { name: "F_PANEL", long: 10 },
};
/** What each maker prints beside its front panel header, for a typical board of that maker. */
const panelName: Record<string, string> = { MSI: "JFP1", ASRock: "PANEL1" };

/** A pinout laid out as the board view's grid, along the board (wide) or standing on end. */
export function gridPins(p: Pinout, wide: boolean, from: PinsFrom, maker?: string, edge = false): Pins {
  const grid = {
    ...(wide ? { cols: p.long, rows: p.short } : { cols: p.short, rows: p.long }),
    ...(edge && wide && p.short === 2 ? { oddRow: 1 as const } : {}),
  };
  const count = grid.cols * grid.rows;
  const names = Array.from({ length: count }, () => "");
  for (const [n, name] of Object.entries(p.names)) names[pinIndex(grid, +n)] = name;
  const missing = (p.key ?? []).map((n) => pinIndex(grid, n)).sort((a, b) => a - b);
  return { ...grid, ...(missing.length ? { missing } : {}), names, from, ...(maker ? { maker } : {}) };
}

/** The kinds of header Rig can name the pins of, from the reader's kinds or the board's. */
export type HeaderKind = "fp" | "usb2" | "audio" | "fan";

/**
 * The pins of one header on a board Rig only knows by maker: the maker's own front panel layout where Rig has it,
 * the layout nearly every board uses otherwise. Null for a header whose pins Rig can't name (a speaker header, or a
 * front panel from a maker that wires it its own way). edge: the header lies along the board's bottom edge, so its
 * odd pins are in the lower row.
 */
export function headerPins(kind: HeaderKind, opts: { maker?: string; name?: string; wide: boolean; edge?: boolean }): Pins | null {
  const maker = makerName(opts.maker ?? "");
  const edge = opts.edge ?? false;
  switch (kind) {
    case "usb2": return gridPins(usb2, opts.wide, "standard", undefined, edge);
    case "audio": return gridPins(audio, opts.wide, "standard", undefined, edge);
    case "fan": return gridPins(fan, opts.wide, "standard");
    case "fp": {
      if (ownPanels[maker]) return null;
      const rules = panels[maker];
      const name = (opts.name ?? "").trim();
      const rule = rules?.find((r) => r.name.test(name));
      if (rule) return gridPins(rule.pinout, opts.wide, "maker", maker, edge);
      // A maker Rig has front panel layouts for, but not this header (a speaker or LED header beside it).
      if (rules && name) return null;
      return gridPins(intelPanel, opts.wide, "typical", undefined, edge);
    }
  }
}

/** A header's pins with nothing named, for the pin map to send the reader to the manual. */
export function manualPins(grid: { cols: number; rows: number }, maker?: string): Pins {
  const m = maker ? makerName(maker) : "";
  return { cols: grid.cols, rows: grid.rows, from: "manual", ...(m ? { maker: m } : {}) };
}

/**
 * The front panel header of a board Rig only knows by maker: its printed name, how long it is on the board (mm) and
 * its pins, named where Rig knows the maker's layout.
 */
export function frontPanelHeader(maker?: string): { name: string; w: number; pins: Pins } {
  const m = makerName(maker ?? "");
  const own = ownPanels[m];
  if (own) return { name: own.name, w: own.long * 2.54 + 0.3, pins: manualPins({ cols: own.long, rows: 2 }, m) };
  const name = panelName[m] ?? "";
  return { name, w: 13, pins: headerPins("fp", { maker: m, name, wide: true, edge: true })! };
}
