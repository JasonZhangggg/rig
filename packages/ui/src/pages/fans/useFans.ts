// The fans as their page and the line under its name have them: the board's one by one, the pump by its guess, the card's
// together, each with how it answered heat in the background log.
import { useMemo } from "react";
import { coolerLine, fanCurve, fanHeat, fansNow, fastestFanHeat, ignoresDuty, type FanHeat, type FanNow } from "@rig/core";
import { useHistory } from "../../reads";
import { useApp } from "../../state";
import { lastOnly } from "../../heatWords";
import { useBoardShape } from "../board/boardStage";
import { useDayLog } from "../dayLog";

export interface FanUnit {
  /** Its sensor's id, "card" for the graphics card's. */
  id: string;
  kind: "fan" | "pump" | "card";
  /** "Fan 1", "Pump", "Card's fans". */
  name: string;
  fans: FanNow[];
  rpm: number;
  duty?: number;
  /** How it answered heat. `fastest`: the board's fastest fan stands in, as this one has no log of its own. */
  heat?: FanHeat;
  fastest?: boolean;
  /** Standing still, or fast while set low, where that isn't what it does. */
  trouble?: "stopped" | "ignores";
}

export function useFans(): { units: FanUnit[]; /** Whether the board names its headers, so a fan without one is worth saying. */ named: boolean } {
  const { pc } = useApp();
  const board = useBoardShape();
  // A typical board's headers are a guess, so no fan is put on one.
  const guessed = board.source === "generic" || board.source === "estimated";
  const headers = useMemo(() => (guessed ? [] : board.items.filter((i) => i.kind === "fan")), [board, guessed]);
  const fans = useMemo(() => fansNow(pc.readings ?? [], headers), [pc.readings, headers]);
  const log = useDayLog(), history = useHistory("24h");
  const key = fans.map((f) => f.id).join();
  const heats = useMemo(() => new Map(fans.flatMap((f): [string, FanHeat][] => { const h = log && fanHeat(log, f.id, f.card); return h ? [[f.id, h]] : []; })), [log, key]); // eslint-disable-line react-hooks/exhaustive-deps
  // While the log is still read nothing stands in for it, so the drawing doesn't change under you.
  const fastest = useMemo(() => { const c = history && log !== undefined && fanCurve(history); return c ? fastestFanHeat(c.steps, history) : undefined; }, [history, log]);
  // The fan Rig's cooler guess took for the pump, while the 3D view draws that guess.
  const pump = coolerLine(pc) ? pc.cooler?.pump : undefined, last = lastOnly(pc);
  const kind = pc.kind === "laptop" ? "laptop" as const : "tower" as const;
  const units = useMemo(() => {
    const own = fans.filter((f) => !f.card), card = fans.filter((f) => f.card);
    const turning = own.some((f) => f.rpm > 0);
    const list = own.map((f): FanUnit => {
      const isPump = f.name === pump, heat = isPump ? undefined : heats.get(f.id) ?? (heats.size ? undefined : fastest);
      // Every fan at rest is a cool PC. One alone standing still, that never does, is worth a look.
      const trouble = last ? undefined : f.rpm === 0 && turning && !heats.get(f.id)?.rests ? "stopped" as const : !isPump && ignoresDuty(f, kind) ? "ignores" as const : undefined;
      return { id: f.id, kind: isPump ? "pump" : "fan", name: isPump ? "Pump" : f.label, fans: [f], rpm: f.rpm, duty: f.duty, ...(heat ? { heat, ...(heats.has(f.id) ? {} : { fastest: true }) } : {}), ...(trouble ? { trouble } : {}) };
    });
    if (!card.length) return list;
    const top = card.reduce((a, b) => (b.rpm > a.rpm ? b : a));
    return [...list, { id: "card", kind: "card" as const, name: "Card's fans", fans: card, rpm: top.rpm, duty: top.duty, ...(heats.get(top.id) ? { heat: heats.get(top.id) } : {}) }];
  }, [fans, heats, fastest, pump, last, kind]);
  return { units, named: headers.length > 0 };
}
