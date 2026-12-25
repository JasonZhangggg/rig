// The power supply as its page and the line under its name have it: the watts on its label, what the parts can take of
// them, and what's read of them now. The sums are the advice's own (packages/core/src/advice/rules/psu.ts).
import { useMemo } from "react";
import { factsOf, supplyFit, supplyNeed, type SupplyFit, type SupplyNeed } from "@rig/core";
import { useApp } from "../../state";
import { useDayLog } from "../dayLog";
import { useGpuNow } from "../gpu/useGpuNow";
import { useUnits, type SheetPageDef } from "../sheets";
import { useSupplyWatts } from "../upgrades/Shop";

const NO_PART = { type: "", name: "", specs: [], modelSource: "generic" as const, manual: [] };

export interface Supply extends ReturnType<typeof useSupplyWatts> { need?: SupplyNeed; fit?: SupplyFit; now: { cpu?: number; card?: number }; /** The parts are still being read. */ coming: boolean }
export function useSupply(): Supply {
  const { pc } = useApp(), mine = useSupplyWatts(), log = useDayLog();
  const { now } = useGpuNow(pc.parts?.gpu ?? NO_PART, useUnits("gpu").units[0], true);
  const { units, kind, parts } = pc;
  const need = useMemo(() => supplyNeed(factsOf({ pc: { kind, units, parts }, now: Date.now(), samples: log?.flatMap((r) => r.samples), sensors: log?.[log.length - 1]?.sensors })), [kind, units, log]); // eslint-disable-line react-hooks/exhaustive-deps
  const cpu = pc.readings?.find((r) => r.part === "cpu" && r.type === "power" && /package/i.test(r.name) && r.value != null)?.value ?? undefined;
  return { ...mine, need, fit: need && mine.watts ? supplyFit(mine.watts, need) : undefined, now: { cpu, card: now.watts }, coming: !!pc.unitsReading };
}

/** What the watts on its label come to, in a few words. */
export function fitWords(watts: number, fit: SupplyFit, need: SupplyNeed): string {
  return fit === "enough" ? `${watts} W is enough` : fit === "covers" ? `Enough. ${need.asked!.by} asks for ${need.asked!.watts} W` : fit === "tight" ? "Tight in short peaks" : "Too small for full load";
}

export const usePsuLine: NonNullable<SheetPageDef["useHeadLine"]> = ({ unit }) => {
  const { set, go } = useApp(), s = useSupply();
  if (!s.watts || !s.need || !s.fit) return { say: s.watts ? `${s.watts} W` : typeof unit?.facts["psu.model"] === "string" ? "Reports over USB" : "Windows can't see it" };
  const words = fitWords(s.watts, s.fit, s.need);
  return s.fit === "tight" || s.fit === "small" ? { todo: { text: words, act: "See supplies that fit", onAct: () => { set({ shopCat: "psu" }); go("upgrades"); } } } : { say: words };
};
