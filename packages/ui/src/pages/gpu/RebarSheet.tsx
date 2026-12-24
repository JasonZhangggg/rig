// Resizable BAR's steps in the side sheet: what's left to do and how, what's already right, and the sizes the card opens
// now, as GPU-Z's own page has them. When the step is in BIOS setup, Rig's restart into it is offered here.
import type { RebarAdvice } from "@rig/core";
import { DetailSheet, useDetail } from "../../components/DetailSheet";
import { FactRows, rowsOf, StepList, useSheet } from "../../components/sheet";
import { useApp } from "../../state";
import { askAbout } from "../../askAbout";
import { BiosRestart } from "../chat/FirmwareRestart";
import { useHere } from "../logs/Recorder";

const IN_BIOS = new Set(["csm", "above4g", "bios", "uefi"]);
const FACTS: Record<RebarAdvice["checks"][number]["id"], string> = { hardware: "gpu.rebar.hardware", driver: "gpu.rebar.driver", os64: "gpu.rebar.os64", gpt: "gpu.rebar.gpt", uefi: "gpu.rebar.uefi", csm: "gpu.rebar.csm", above4g: "gpu.rebar.above4g", bios: "gpu.rebar.bios" };
const STATE = { on: "On", off: "Off", cant: "Not for this card", unknown: "Rig can't tell" } as const;

/** Each missing step as what to do, short enough for the card. How is in the sheet. */
export const HEADS: Record<RebarAdvice["checks"][number]["id"], string> = {
  hardware: "The card can't do it", driver: "Update the graphics driver", os64: "Install 64-bit Windows", gpt: "Change Windows' drive to GPT", uefi: "Start Windows in UEFI mode",
  csm: "Turn CSM off in the BIOS", above4g: "Turn on Above 4G Decoding in the BIOS", bios: "Turn it on in the BIOS",
};

/** Off, with the card and driver able and only a BIOS setting left: worth one quiet line under the name. A board may not have the setting, so it's never a warning. */
export const oneSettingAway = (a: RebarAdvice) => a.state === "off" && a.checks.every((c) => c.ok === true || (c.ok === false && (c.id === "above4g" || c.id === "bios")));

export function RebarSheet({ advice: a }: { advice: RebarAdvice }) {
  const { pc, ask, set } = useApp();
  const s = useSheet();
  const here = useHere();
  // Opened from the card, and from the line under the part's name.
  const [open, setOpen] = useDetail("rebar");
  if (!open || !a.checks.length) return null;
  const left = a.checks.filter((c) => c.ok === false), right = a.checks.filter((c) => c.ok), unsure = a.checks.filter((c) => c.ok === null);
  const laptop = pc.kind === "laptop";
  return (
    <DetailSheet title="Resizable BAR" line={`${STATE[a.state]}${a.state === "off" && left.length === 1 ? ", one step left" : a.state === "off" && left.length ? `, ${left.length} steps left` : ""}`} onClose={() => setOpen(null)}
      actions={<>
        {a.state === "off" && pc.parts?.motherboard && <button type="button" className="btn ghost" onClick={() => { setOpen(null); set({ selected: "motherboard", tab: "manual" }); }}>Find it in the manual</button>}
        <button type="button" className="btn" onClick={() => { setOpen(null); ask(`How do I turn on Resizable BAR on this ${laptop ? "laptop" : "PC"}, step by step for my ${laptop ? "model" : "board"}?`, { fresh: true, about: [askAbout.part("gpu", pc.parts!.gpu ?? { type: "Graphics" })] }); }}>Ask Rig to walk me through it</button>
      </>}>
      <p className="ps-sub">It lets the processor reach all of the card's memory at once instead of 256 MB at a time. Some games gain a few percent, some nothing.</p>
      {left.length > 0 && <><h3 className="ps-where">Left to do</h3><StepList label="Left to do" items={left.map((c, i) => ({ key: c.id, state: "todo", text: HEADS[c.id], more: i ? c.fix : a.next, fact: FACTS[c.id] }))} /></>}
      {!left.length && a.state !== "on" && <p className="ps-note">{a.next}</p>}
      {a.state === "off" && here && left.some((c) => IN_BIOS.has(c.id)) && <BiosRestart />}
      {right.length > 0 && <><h3 className="ps-where">Already right</h3><StepList label="Already right" items={right.map((c) => ({ key: c.id, state: "ok", text: c.label, fact: FACTS[c.id] }))} /></>}
      {unsure.length > 0 && <><h3 className="ps-where">Rig can't tell</h3><StepList label="Rig can't tell" items={unsure.map((c) => ({ key: c.id, state: "unknown", text: c.label, more: s.rows.get(FACTS[c.id])?.say, fact: FACTS[c.id] }))} /></>}
      <h3 className="ps-where">What the card opens now</h3>
      <FactRows rows={rowsOf(s, ["gpu.rebar.bar0", "gpu.rebar.bar1", "gpu.rebar.bar2"])} words={{ "gpu.rebar.bar1": { note: a.state === "off" && s.rows.get("gpu.memory.size")?.text ? `${s.rows.get("gpu.memory.size")!.text} once it's on` : undefined } }} label="What the card opens now" />
    </DetailSheet>
  );
}
