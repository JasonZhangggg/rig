// A printer's side sheet on the Devices tab: what it says of itself, what to try when it's offline or stopped, and what
// Rig can do (printers.ts): Clear stuck jobs (amber, no undo), Make default (green, Undo), Print a test page (green,
// nothing to undo) and Remove (red), each on Rig's usual card.

import { PRINTER_WORDS, printerFacts, printerSteps, type Printer, type PrintersRead } from "@rig/core";
import { Acts, Steps, useCan, type Act } from "./parts";

type Action = "clearJobs" | "default" | "testPage" | "remove";

const QUEUE = "Settings, Bluetooth & devices, Printers & scanners, pick the printer";
const OWN: Record<Action, string> = {
  clearJobs: `To do it yourself: open ${QUEUE}, then Open print queue, and choose Cancel all from the ⋯ menu.`,
  default: `To do it yourself: open Settings, Bluetooth & devices, Printers & scanners, turn off Let Windows manage my default printer, then pick the printer and choose Set as default.`,
  testPage: `To do it yourself: open ${QUEUE}, then Print test page.`,
  remove: `To do it yourself: open ${QUEUE}, then Remove.`,
};

/** How it is, in one line: "Offline, 3 jobs stuck, network, default". */
export const printerLine = (p: Printer) => [...printerFacts(p).map((f, i) => (i && f.text !== "USB" ? f.text.charAt(0).toLowerCase() + f.text.slice(1) : f.text)), ...(p.isDefault ? ["your default"] : [])].join(", ");

export function PrinterBody({ p, read, start }: { p: Printer; read: PrintersRead; start?: string | null }) {
  const can = useCan();
  const steps = printerSteps(p);
  const act = (a: Action, name: string, says: string, button: string, main = false): Act => ({
    key: a, name, says, button, main,
    step: { kind: "native", op: a === "default" || a === "testPage" ? { name: "printer", printer: p.name, action: a } : { name: "printerAdmin", printer: p.name, action: a } },
    title: PRINTER_WORDS[a].done, why: `You chose this from ${p.name} on the Devices tab.`, own: OWN[a],
  });
  const acts = !can ? [] : [
    ...(p.jobs > 0 ? [p.stuck ? act("clearJobs", "Clear stuck jobs", "Cancels every job waiting here. Print them again once it's ready.", "Clear stuck jobs…", true) : act("clearJobs", "Cancel waiting jobs", "Cancels every job waiting here.", "Cancel jobs…")] : []),
    ...(!p.isDefault ? [act("default", "Make it the default", `Apps pick it first${read.windowsPicks ? ", and Windows stops choosing for you" : ""}.`, "Make default…")] : []),
    ...(!p.builtIn ? [act("testPage", "Print a test page", "One page from Windows, to check it prints.", "Print…")] : []),
    ...(!p.builtIn && !p.shared ? [act("remove", "Remove this printer", "Takes it out of Windows. You add it again yourself.", "Remove…")] : []),
  ];
  return (
    <div className="dv-sheet">
      {steps && <section><h3>What to try</h3><Steps label={`What to try for ${p.name}`} steps={steps} /></section>}
      <Acts label={`What you can do with ${p.name}`} acts={acts} start={start} />
      {p.isDefault && read.windowsPicks && !p.builtIn && <p className="muted">Windows picks your default printer: the one you printed to last.</p>}
    </div>
  );
}
