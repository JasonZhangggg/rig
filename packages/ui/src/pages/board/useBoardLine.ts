// The line under the motherboard's name: its BIOS and heat, and the one thing plugged into it that's worth a look.
import { openDetail } from "../../components/DetailSheet";
import { useActions, useTemp } from "../../state";
import type { SheetPageDef } from "../sheets";
import { boardStage } from "./boardStage";
import { useBoardNow, worthALook } from "./useBoardNow";

export const useBoardLine: NonNullable<SheetPageDef["useHeadLine"]> = ({ part, unit }) => {
  const { set } = useActions();
  const temp = useTemp();
  const now = useBoardNow(unit);
  const look = worthALook(now), bios = part.specs.find(([k]) => k === "BIOS")?.[1];
  return {
    say: [bios && `BIOS ${bios}`, part.temp !== undefined && temp(part.temp)].filter(Boolean).join(", ") || null,
    todo: look && { text: look.text, act: "See it", onAct: () => {
      if (look.lane) { set({ tab: "specs" }); openDetail("lane", look.lane); }
      else { boardStage.focusOnOpen(look.item!); set({ tab: "slots" }); }
    } },
  };
};
