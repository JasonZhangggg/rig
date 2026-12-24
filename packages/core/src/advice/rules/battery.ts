// A laptop's battery: the screen's rate, and where charging stops.
import { isVm } from "../gate";
import { ORDER, type Advice } from "../model";
import { sources, type Rule, type RuleBook } from "../rule";

const from = sources({
  dynamic: { url: "https://support.microsoft.com/en-us/windows/hardware/display-graphics/change-the-refresh-rate-on-your-monitor-in-windows", what: "Dynamic refresh rate, from 120 Hz with variable refresh", read: "2026-12-24" },
});

const dynamic: Rule = {
  id: "battery.refresh",
  advise(l): Advice | null {
    if (l.input.pc.kind !== "laptop" || isVm(l)) return null;
    const u = l.units("display").find((x) => /built in|inside|internal|laptop/i.test(l.text("display.connector", x) ?? "")), hz = l.number("display.refresh", u), windows = l.text("windows.edition") ?? l.text("windows.name");
    if (!u || !hz || hz < 120 || !l.text("display.adaptive", u)?.startsWith("Yes") || /windows 10/i.test(windows ?? "")) return null;
    return {
      id: "battery.refresh", part: "battery", title: "Dynamic refresh rate", order: ORDER.big, state: "try", set: [{ what: "Refresh rate", now: `${hz} Hz`, to: `Dynamic (${hz} Hz)`, where: "Settings, System, Display, Advanced display" }],
      gain: "Longer battery life", risk: "none", steps: ["Open Advanced display.", "Turn on Dynamic refresh rate."], test: ["A game stuck at a low rate? Turn it off."], undo: ["Turn it off in the same place."],
      basis: [{ kind: "read", say: `The built-in screen stays at ${hz} Hz.` }, { kind: "maker", say: "Microsoft: it drops the rate when nothing needs it.", url: from.dynamic.url }],
    };
  },
};

/** The limit itself is set in the battery tab's own card, so it's only said when it's on. */
const charge: Rule = {
  id: "battery.limit",
  advise: (l) => { const at = l.input.pc.battery?.charge?.stopsAt; return at ? { id: "battery.limit", part: "battery", title: "Charge limit", order: ORDER.last, state: "right", is: `Stops at ${at}%`, basis: [{ kind: "read", say: "From the battery's own readings." }] } : null; },
};

export const batteryRules: RuleBook = { sources: from, rules: [dynamic, charge] };
