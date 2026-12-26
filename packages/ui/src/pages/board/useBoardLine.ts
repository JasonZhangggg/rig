// The line under the motherboard's name: the one thing plugged into it that's worth a look, or volts that are off.
import { openDetail } from "../../components/DetailSheet";
import { useActions } from "../../state";
import { useSensorRows } from "../sensorRows";
import type { SheetPageDef } from "../sheets";
import { boardStage } from "./boardStage";
import { railWords } from "./rails";
import { useBoardNow, worthALook } from "./useBoardNow";

export const useBoardLine: NonNullable<SheetPageDef["useHeadLine"]> = ({ part, unit }) => {
  const { set } = useActions();
  const look = worthALook(useBoardNow(unit)), rows = useSensorRows("motherboard", part);
  const [volts] = rows.flatMap((r) => { const words = r.reading?.value != null && railWords(r.id.split(":")[0], r.reading.value); return words ? [`${r.label}: ${words.charAt(0).toLowerCase()}${words.slice(1)}`] : []; });
  return {
    todo: look ? { text: look.text, act: "See it", onAct: () => {
      if (look.lane) { set({ tab: "specs" }); openDetail("lane", look.lane); }
      else { boardStage.focusOnOpen(look.item!); set({ tab: "slots" }); }
    } } : volts ? { text: volts, act: "See it", onAct: () => { location.hash = "performance/motherboard"; } } : null,
  };
};
