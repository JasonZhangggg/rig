// The line under the graphics card's name: a setting left to change.
import { useMemo } from "react";
import { rebarAdvice } from "@rig/core";
import { openDetail } from "../../components/DetailSheet";
import { useApp } from "../../state";
import type { SheetPageDef } from "../sheets";
import { oneSettingAway } from "./RebarSheet";

export const useGpuLine: NonNullable<SheetPageDef["useHeadLine"]> = ({ part, unit, main }) => {
  const { pc, set } = useApp();
  const board = pc.parts?.motherboard?.name, processor = pc.parts?.cpu?.name;
  const off = useMemo(() => !!unit && oneSettingAway(rebarAdvice(unit, board, processor)), [unit, board, processor]);
  return { todo: main && !part.asleep && off ? { text: "Resizable BAR is off", act: "See what to do", quiet: true, onAct: () => { set({ tab: "specs" }); openDetail("rebar", "steps"); } } : null };
};
