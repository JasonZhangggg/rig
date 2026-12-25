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
import { BatterySheet } from "./battery/BatterySheet";
import { FansSheet } from "./fans/FansSheet";
import { NetworkSheet } from "./network/NetworkSheet";
import { PsuSheet } from "./psu/PsuSheet";
import { ScreenSheet } from "./screen/ScreenSheet";
import { SoundSheet } from "./sound/SoundSheet";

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

  battery: { sheet: "battery", Page: BatterySheet, what: "this battery" },

  psu: { sheet: "psu", Page: PsuSheet, what: "this power supply" },

  fans: { sheet: "fans", Page: FansSheet, what: "this PC" },

  // Opened from the Devices tab (devices/DevicePage.tsx), not from the parts list.
  screen: { sheet: "display", Page: ScreenSheet, what: "this screen", turns: true },

  network: { sheet: "network", Page: NetworkSheet, what: "this adapter", turns: true },

  sound: { sheet: "audio", Page: SoundSheet, what: "this device", turns: true },

  // Not a part of the PC: Windows settings shows it (windows/WindowsSheet.tsx).
  windows: { sheet: "windows", Page: WindowsSheet, what: "this Windows" },
};

const has = (u: UnitFacts) => Object.keys(u.facts).length > 0;
/** Graphics built into the processor aren't a part in the 3D PC, but have a page of their own, from a line under the parts. */
export function morePages(pc: Pick<PC, "parts" | "units">): Record<string, Part> {
  const first = pc.parts?.gpu ? undefined : unitsOf(pc.units, "gpu").find(has);
  return first ? { gpu: { name: first.name || "Graphics", type: "Graphics", modelSource: "generic", specs: [], manual: [] } } : {};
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
