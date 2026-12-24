// Which sheet each part's Specs tab draws. A part without a drawing of its own shows every fact it has in plain cards.
// Each part's line stands apart, so pages made side by side don't touch each other's.
import { useMemo, type ComponentType } from "react";
import { unitsOf, type Part, type PC, type SheetPart, type UnitFacts } from "@rig/core";
import { PlainSheet, type SheetProps } from "../components/sheet";
import { useAppSelector } from "../state";
import { useKept } from "../nav";
import { CpuSheet } from "./cpu/CpuSheet";
import { MemorySheet } from "./memory/MemorySheet";
import { GpuSheet } from "./gpu/GpuSheet";
import { BoardSheet } from "./board/BoardSheet";
import { WindowsSheet } from "./windows/WindowsSheet";

export interface SheetPageDef {
  /** Its table in packages/core/src/sheet/fields. */
  sheet: SheetPart;
  Page: ComponentType<SheetProps>;
  /** "this card": what a value is missing from. */
  what: string;
  /** Several units take turns on the page, by the switch over its name. Otherwise the page shows them together. */
  turns?: true;
}

export const sheetPages: Record<string, SheetPageDef> = {
  gpu: { sheet: "gpu", Page: GpuSheet, what: "this card", turns: true },

  cpu: { sheet: "cpu", Page: CpuSheet, what: "this processor" },

  ram: { sheet: "ram", Page: MemorySheet, what: "this memory" },

  motherboard: { sheet: "motherboard", Page: BoardSheet, what: "this board" },

  board: { sheet: "motherboard", Page: BoardSheet, what: "this board" },

  ssd: { sheet: "ssd", Page: PlainSheet, what: "this drive" },

  battery: { sheet: "battery", Page: PlainSheet, what: "this battery" },

  psu: { sheet: "psu", Page: PlainSheet, what: "this power supply" },

  fans: { sheet: "fans", Page: PlainSheet, what: "these fans" },

  display: { sheet: "display", Page: PlainSheet, what: "this screen", turns: true },

  network: { sheet: "network", Page: PlainSheet, what: "this adapter", turns: true },

  audio: { sheet: "audio", Page: PlainSheet, what: "this device", turns: true },
  // Not a part of the PC: Windows settings shows it (windows/WindowsSheet.tsx).
  windows: { sheet: "windows", Page: WindowsSheet, what: "this Windows" },
};

const has = (u: UnitFacts) => Object.keys(u.facts).length > 0;
/** What the helper reads that isn't a part in the 3D PC: each gets a page too, from a line under the parts. */
const MORE: Record<string, string> = { gpu: "Graphics", display: "Screen", network: "Network", audio: "Sound" };
export const moreNames: Record<string, string> = { ...MORE, display: "Screens" };
export function morePages(pc: Pick<PC, "parts" | "units">): Record<string, Part> {
  return Object.fromEntries(Object.entries(MORE).flatMap(([id, type]): [string, Part][] => {
    const first = pc.parts?.[id] ? undefined : unitsOf(pc.units, sheetPages[id].sheet).find(has);
    return first ? [[id, { name: first.name || type, type, modelSource: "generic", specs: [], manual: [] }]] : [];
  }));
}

/** Whether the helper's answers for a part are here, or on their way: then its Specs tab draws them. */
export const hasSheet = (pc: Pick<PC, "units" | "unitsReading">, id: string) => {
  const d = sheetPages[id];
  return !!d && unitsOf(pc.units, d.sheet).some(has);
};

/** A part's units and the one its page is about: the main one until another is picked, kept for Back. */
export function useUnits(id: string): { def?: SheetPageDef; units: UnitFacts[]; unit?: UnitFacts; pick: (id: string) => void } {
  const def = sheetPages[id];
  const all = useAppSelector((c) => c.pc.units, Object.is);
  const units = useMemo(() => (def ? unitsOf(all, def.sheet).filter(has) : []), [all, def]);
  const [picked, pick] = useKept<string | null>(`unit:${id}`, null);
  return { def, units, unit: units.find((u) => u.id === picked) ?? units[0], pick };
}
