// The line under the graphics card's name: what it's doing and what holds it back, and a setting left to change.
import { useMemo } from "react";
import { rebarAdvice } from "@rig/core";
import { openDetail } from "../../components/DetailSheet";
import { useApp, useTempText } from "../../state";
import type { SheetPageDef } from "../sheets";
import { oneSettingAway } from "./RebarSheet";
import { useGpuNow } from "./useGpuNow";

export const useGpuLine: NonNullable<SheetPageDef["useHeadLine"]> = ({ part, unit, main }) => {
  const { pc, set } = useApp();
  const inUnit = useTempText();
  const { now } = useGpuNow(part, unit, main);
  const board = pc.parts?.motherboard?.name, processor = pc.parts?.cpu?.name;
  const off = useMemo(() => !!unit && oneSettingAway(rebarAdvice(unit, board, processor)), [unit, board, processor]);
  return {
    say: now.says && inUnit(now.says), look: now.hold?.look,
    todo: main && !part.asleep && off ? { text: "Resizable BAR is off", act: "See what to do", quiet: true, onAct: () => { set({ tab: "specs" }); openDetail("rebar", "steps"); } } : null,
  };
};
