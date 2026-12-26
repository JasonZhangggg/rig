// The line under Fans: how many turn, and the one that stands still or doesn't do as it's set.
import { useApp } from "../../state";
import type { SheetPageDef } from "../sheets";
import { useFans } from "./useFans";

export const useFansLine: NonNullable<SheetPageDef["useHeadLine"]> = () => {
  const { ask } = useApp(), { units } = useFans();
  const all = units.flatMap((u) => u.fans), turning = all.filter((f) => f.rpm > 0).length;
  if (!all.length) return { say: "No fan speeds reported" };
  const stopped = units.find((u) => u.trouble === "stopped"), odd = units.find((u) => u.trouble === "ignores");
  return {
    say: turning === all.length ? (all.length === 1 ? "Turning" : `All ${all.length} turning`) : turning ? `${turning} of ${all.length} turning` : "All stopped, as when cool",
    todo: stopped ? { text: `${stopped.name} stopped`, act: "Ask what to check", onAct: () => ask(`${stopped.name} has stopped while my other fans turn. It has turned before. What should I check?`, { fresh: true }) }
      : odd ? { text: `${odd.name} ignores its setting`, act: "Ask why", quiet: true, onAct: () => ask(`${odd.name} runs at ${odd.rpm.toLocaleString("en-US")} rpm while it's set to ${odd.duty}%. Is it a pump, or on a header that gives it full power? What can I change?`, { fresh: true }) }
      : null,
  };
};
