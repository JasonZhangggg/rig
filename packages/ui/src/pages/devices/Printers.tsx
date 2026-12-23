// Printers on the Devices tab: a verdict first ("HP OfficeJet is offline. 3 jobs are stuck."), then a tile for each
// printer with its state, what it reports, its queue, its port and the default marked, and what to do (printers.ts):
// Clear stuck jobs (amber, no undo), Make default (green, Undo), Print a test page (green, nothing to undo) and, from the
// ⋯ menu, Remove (red). An offline or paused printer gets the steps to try on the printer itself. The cards work only in
// the Rig app on the PC itself; elsewhere the tiles only show.

import { useState } from "react";
import { PRINTER_WORDS, printerFacts, printerNeedsLook, printersVerdict, printerSteps, type HelperStep, type Printer, type PrintersRead } from "@rig/core";
import { InlineStep } from "../../components/InlineStep";
import { MoreMenu } from "../../components/MoreMenu";
import { useActions } from "../../state";
import { useHere } from "../logs/Recorder";
import { OpenButton, OpenCard } from "../../components/InPlace";

const PRINTER = "M6 7V3h8v4M6 14H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-2M6 11h8v6H6z";
const chipClass = { ok: "chip ok", look: "chip warn", quiet: "chip quiet" } as const;

type Action = "clearJobs" | "default" | "testPage" | "remove";
type Open = { key: string; step: HelperStep; title: string; why: string; own: string };

const QUEUE = "Settings, Bluetooth & devices, Printers & scanners, pick the printer";
const OWN: Record<Action, string> = {
  clearJobs: `To do it yourself: open ${QUEUE}, then Open print queue, and choose Cancel all from the ⋯ menu.`,
  default: `To do it yourself: open Settings, Bluetooth & devices, Printers & scanners, turn off Let Windows manage my default printer, then pick the printer and choose Set as default.`,
  testPage: `To do it yourself: open ${QUEUE}, then Print test page.`,
  remove: `To do it yourself: open ${QUEUE}, then Remove.`,
};

export function PrintersSection({ read }: { read: PrintersRead }) {
  const here = useHere();
  const { client } = useActions();
  const can = here && !!client.previewStep && !!client.applyStep;
  const [open, setOpen] = useState<Open | null>(null);
  const verdict = printersVerdict(read);
  // Real printers first, the default first among them; Windows' own file printers last.
  const list = [...read.list].sort((a, b) => Number(a.builtIn) - Number(b.builtIn) || Number(b.isDefault) - Number(a.isDefault));

  const start = (a: Action, p: Printer) => {
    if (open?.key === `${a}:${p.name}`) { setOpen(null); return; }
    const op = a === "default" || a === "testPage" ? { name: "printer" as const, printer: p.name, action: a } : { name: "printerAdmin" as const, printer: p.name, action: a };
    setOpen({ key: `${a}:${p.name}`, step: { kind: "native", op }, title: PRINTER_WORDS[a].done, why: `You chose this from ${p.name} on the Devices tab.`, own: OWN[a] });
  };

  return (
    <section className="prn" aria-labelledby="prn-h">
      <div className="prn-top">
        <h2 id="prn-h" className={`mt-h devices-verdict${verdict.tone === "ok" ? " is-fine" : " is-look"}`}>{verdict.head}</h2>
        {read.windowsPicks && read.list.some((p) => !p.builtIn) && <p className="faint prn-line">Windows picks your default printer: the one you printed to last.</p>}
      </div>
      {list.length > 0 && (
        <ul className="prn-list" aria-label="Printers">
          {list.map((p) => <Tile key={p.name} p={p} can={can} open={open?.key.endsWith(`:${p.name}`) ? open.key.slice(0, open.key.indexOf(":")) as Action : null} onStart={(a) => start(a, p)} />)}
        </ul>
      )}
      {!read.list.some((p) => !p.builtIn) && <p className="faint prn-line">To add one, open Settings, Bluetooth &amp; devices, Printers &amp; scanners, and choose Add device.</p>}
      {open && <OpenCard id="prn-card" className="prn-card"><InlineStep key={open.key} step={open.step} title={open.title} why={open.why} own={open.own} onClose={() => setOpen(null)} /></OpenCard>}
    </section>
  );
}

function Tile({ p, can, open, onStart }: { p: Printer; can: boolean; open: Action | null; onStart: (a: Action) => void }) {
  const look = printerNeedsLook(p);
  const steps = printerSteps(p);
  // What's open stays as Close, even once it did what it says (no more jobs, or it's the default now).
  const act = (a: Action, words: string, main?: boolean) => <OpenButton id="prn-card" open={open === a} className={main ? "btn sm primary" : "btn sm"} onToggle={() => onStart(a)}>{words}</OpenButton>;
  return (
    <li className={`prn-tile${look ? " is-look" : ""}${p.builtIn ? " is-quiet" : ""}`}>
      <div className="prn-head">
        <span className="prn-icon" aria-hidden="true"><svg viewBox="0 0 20 20"><path d={PRINTER} /></svg></span>
        <b className="prn-name">{p.name}</b>
        {p.isDefault && <span className="prn-default">Default</span>}
      </div>
      <div className="prn-facts" role="group" aria-label={`${p.name}: how it is`}>
        {printerFacts(p).map((f) => <span key={f.text} className={chipClass[f.tone]}>{f.text}</span>)}
      </div>
      {steps && (p.state === "offline" || p.state === "paused" || look) && (
        <ol className="prn-steps" aria-label={`What to try for ${p.name}`}>{steps.map((s) => <li key={s}>{s}</li>)}</ol>
      )}
      {can && (
        <div className="prn-acts">
          {(p.jobs > 0 || open === "clearJobs") && act("clearJobs", p.stuck ? "Clear stuck jobs…" : "Cancel waiting jobs…", !!p.stuck)}
          {(!p.isDefault || open === "default") && act("default", "Make default…")}
          {!p.builtIn && act("testPage", "Print a test page…")}
          {open === "remove" ? <OpenButton id="prn-card" focus open onToggle={() => onStart("remove")}>Close</OpenButton>
            : !p.builtIn && !p.shared && <MoreMenu label={`More for ${p.name}`} items={[{ label: "Remove this printer…", run: () => onStart("remove"), danger: true }]} />}
        </div>
      )}
    </li>
  );
}
