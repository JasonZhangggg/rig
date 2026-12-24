// Resizable BAR: a picture of how much of the card's memory the processor reaches at once, and in the side sheet the steps
// that are left, each a short line with its how on a press, then what's right already and the sizes the card opens now.
// When a step is in BIOS setup, Rig's restart into it is offered there.
import type { RebarAdvice } from "@rig/core";
import { DetailSheet, useDetail } from "../../components/DetailSheet";
import { FactRows, rowsOf, StepList, useFact, useSheet, type StepItem } from "../../components/sheet";
import { useApp } from "../../state";
import { askAbout } from "../../askAbout";
import { BiosRestart } from "../chat/FirmwareRestart";
import { useHere } from "../logs/Recorder";

type Check = RebarAdvice["checks"][number];
const IN_BIOS = new Set<Check["id"]>(["csm", "above4g", "bios", "uefi"]);
const FACTS: Record<Check["id"], string> = { hardware: "gpu.rebar.hardware", driver: "gpu.rebar.driver", os64: "gpu.rebar.os64", gpt: "gpu.rebar.gpt", uefi: "gpu.rebar.uefi", csm: "gpu.rebar.csm", above4g: "gpu.rebar.above4g", bios: "gpu.rebar.bios" };
export const STATE_WORDS = { on: "On", off: "Off", cant: "Not for this card", unknown: "Not known" } as const;
/** Said wherever it's off on a PC the card's maker doesn't list. */
export const MAY_NOT = "Your board may not have it";

/** Off, with the card and driver able and only a BIOS setting left, on a PC the card's maker lists: worth a line under the name. Never a warning. */
export const oneSettingAway = (a: RebarAdvice) => a.state === "off" && !a.unlisted && a.checks.every((c) => c.ok === true || (c.ok === false && (c.id === "above4g" || c.id === "bios")));

export const stepsLeft = (a: RebarAdvice, more: boolean): StepItem[] =>
  a.checks.flatMap((c) => (c.ok === false ? [{ key: c.id, state: "todo" as const, text: c.step!, careful: c.careful, fact: more ? FACTS[c.id] : undefined, ...(more && c.fix !== `${c.step}.` ? { more: c.fix } : {}) }] : []));

/** The card's memory to scale, with the part of it the processor sees at a time in blue. */
export function RebarWindow({ on }: { on: boolean }) {
  const size = useFact("gpu.memory.size"), bar = useFact("gpu.rebar.bar1");
  if (size.num === undefined || (!on && bar.num === undefined)) return null;
  // The window only comes in powers of two, so a 12 GB card opens one of 16.
  const share = on ? 1 : Math.min(1, bar.num! / size.num);
  return (
    <div className="rb-win" role="img" aria-label={on ? `The processor reaches all ${size.text} at once` : `The processor reaches ${bar.text} of ${size.text} at a time`}>
      <div className="rb-mem"><i style={{ width: `${Math.max(1, share * 100)}%` }} /></div>
      <p><b>{on ? `All ${size.text}` : bar.text}</b> {on ? "at once" : "at a time"}<span>{!on && size.text}</span></p>
    </div>
  );
}

export function RebarSheet({ advice: a }: { advice: RebarAdvice }) {
  const { pc, ask, set } = useApp();
  const s = useSheet();
  const here = useHere();
  // Opened from its place on the card, and from the line under the part's name.
  const [open, setOpen] = useDetail("rebar");
  if (!open || !a.checks.length) return null;
  const left = stepsLeft(a, true), right = a.checks.filter((c) => c.ok), unsure = a.checks.filter((c) => c.ok === null);
  const laptop = pc.kind === "laptop";
  return (
    <DetailSheet title="Resizable BAR" line={a.unlisted ? `Off. ${MAY_NOT}` : `${STATE_WORDS[a.state]}${a.state === "off" && left.length ? `, ${left.length} ${left.length === 1 ? "step" : "steps"} left` : ""}`} onClose={() => setOpen(null)}
      actions={<>
        {a.state === "off" && pc.parts?.motherboard && <button type="button" className="btn ghost" onClick={() => { setOpen(null); set({ selected: "motherboard", tab: "manual" }); }}>Find it in the manual</button>}
        <button type="button" className="btn" onClick={() => { setOpen(null); ask(`How do I turn on Resizable BAR on this ${laptop ? "laptop" : "PC"}, step by step for my ${laptop ? "model" : "board"}?`, { fresh: true, about: [askAbout.part("gpu", pc.parts!.gpu ?? { type: "Graphics" })] }); }}>Ask Rig</button>
      </>}>
      {a.state !== "cant" && a.state !== "unknown" && <RebarWindow on={a.state === "on"} />}
      {a.state === "off" && <p className="ps-sub">On, some games gain a few percent.</p>}
      {left.length > 0 && <><h3 className="ps-where">{a.unlisted ? "If your BIOS has it" : "Left to do"}</h3><StepList label="Left to do" items={left} /></>}
      {!left.length && a.state !== "on" && <p className="ps-sub">{a.next}</p>}
      {a.unlisted && <p className="ps-sub">No such setting? Nothing to do.</p>}
      {a.state === "off" && here && a.checks.some((c) => c.ok === false && IN_BIOS.has(c.id)) && <BiosRestart />}
      {right.length > 0 && <><h3 className="ps-where">Already right</h3><StepList label="Already right" items={right.map((c) => ({ key: c.id, state: "ok", text: c.label, fact: FACTS[c.id] }))} /></>}
      {unsure.length > 0 && <><h3 className="ps-where">Rig can't tell</h3><StepList label="Rig can't tell" items={unsure.map((c) => ({ key: c.id, state: "unknown", text: c.label, more: s.rows.get(FACTS[c.id])?.say, fact: FACTS[c.id] }))} /></>}
      <h3 className="ps-where">Windows the card opens</h3>
      <FactRows rows={rowsOf(s, ["gpu.rebar.bar0", "gpu.rebar.bar1", "gpu.rebar.bar2"])} words={{ "gpu.rebar.bar1": { note: a.state === "off" && s.rows.get("gpu.memory.size")?.text ? `${s.rows.get("gpu.memory.size")!.text} once it's on` : undefined } }} label="Windows the card opens" />
    </DetailSheet>
  );
}
