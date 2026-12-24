import { factOf, fixSteps, sleepWhenSaid } from "@rig/core";
import { useActions, useApp } from "../../state";
import type { SheetPageDef } from "../sheets";
import { capacityOf } from "./capacity";

/**
 * The line under the battery's name: a night that used a lot, with Rig's own change for it, or what's left of what it held
 * new. Its charge is the drawing's.
 */
export const useBatteryLine: NonNullable<SheetPageDef["useHeadLine"]> = ({ part, unit }) => {
  const { pc } = useApp(), { review } = useActions(), b = pc.battery;
  const night = b?.sleeps?.find((s) => s.heavy), fix = b?.savers.find((s) => s.id === "hibernate");
  if (night && fix) return { todo: { text: `Used ${night.used}% asleep ${sleepWhenSaid(night, Date.now())}`, act: "Fix it", onAct: () => void review(fixSteps(fix.fix), { by: "you", why: fix.title }) } };
  const share = parseFloat(String(factOf(unit, "battery.holds") ?? "")) || capacityOf(part)?.share;
  return { say: share ? `Holds ${Math.round(share)}% of new` : null };
};
