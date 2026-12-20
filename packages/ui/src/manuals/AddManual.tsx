import { useState } from "react";
import { extraPartKey, manualKinds, type ManualKind, type PartTarget } from "@rig/core";
import { useActions, useStillPC } from "../state";
import { withName } from "../pages/PartsEditor";
import { AiNeeded, useAiBlock } from "../ai/AiNeeded";
import { PickPdf } from "./ManualCard";
import { useManuals } from "./useManuals";
import { modelName } from "./words";

/** Parts of a desktop Windows can't see, which a model typed here names, as Your parts does. */
const namesPart = new Set(["case", "psu"]);

/** A real example of each kind, so the placeholder looks like what to type. */
const example: Partial<Record<ManualKind, [string, string]>> = {
  case: ["Fractal", "North"], psu: ["Corsair", "RM850x"], cooler: ["Noctua", "NH-D15"], memory: ["Corsair", "Vengeance DDR5"],
  storage: ["Samsung", "990 PRO"], monitor: ["Dell", "U2723QE"],
};

/** Maker and model of a part Windows can't name, then Rig finds its manual (or the person adds a PDF). */
export function AddManual({ part, kind: fixed, kinds, maker: knownMaker = "", model: knownModel = "", intro, onDone }: {
  /** The part on My PC it belongs to, like "case". Without one, the manual is kept as one of the PC's other manuals. */
  part?: string;
  kind?: ManualKind;
  /** Kinds to pick from when the part isn't fixed. */
  kinds?: ManualKind[];
  maker?: string;
  model?: string;
  intro: string;
  onDone?: () => void;
}) {
  const { store } = useManuals();
  const pc = useStillPC();
  const { client, toast } = useActions();
  // Finding a manual needs Rig's AI: when it can't run yet, say so before the typing, and the PDF is the way that works.
  const block = useAiBlock();
  const canFind = !!client.findManual && !block;
  const [kind, setKind] = useState<ManualKind>(fixed ?? kinds?.[0] ?? "other");
  const [maker, setMaker] = useState(knownMaker);
  const [model, setModel] = useState(knownModel);
  const id = `am-${part ?? "other"}`;
  const target = (m = model.trim()): PartTarget => ({ part: part ?? extraPartKey(kind, maker.trim(), m), kind, maker: maker.trim(), model: m, source: "added" });
  const ok = model.trim().length > 1;
  const [egMaker, egModel] = example[kind] ?? ["Logitech", "MX Master 3S"];
  // The model names the part everywhere Rig shows it, through the same edits Your parts saves.
  const keep = (t: PartTarget) => {
    store.addExtra(t);
    if (part && namesPart.has(part)) void client.rename(pc.id, withName(pc, part, modelName(t))).catch(() => toast("Couldn't save that. Try again."));
  };
  const done = () => { setMaker(knownMaker); setModel(knownModel); onDone?.(); };
  return (
    <form className="mn-form" aria-label="Add a manual" onSubmit={(e) => { e.preventDefault(); if (!ok) return; const t = target(); keep(t); if (canFind) void store.find(t); done(); }}>
      <p className="muted">{intro}</p>
      <div className={`mn-fields${kinds ? " three" : ""}`}>
        {kinds && (
          <div className="field">
            <label className="label" htmlFor={`${id}-kind`}>Kind</label>
            <select className="input" id={`${id}-kind`} value={kind} onChange={(e) => setKind(e.target.value as ManualKind)}>
              {manualKinds.filter((k) => kinds.includes(k.kind)).map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
            </select>
          </div>
        )}
        <div className="field"><label className="label" htmlFor={`${id}-maker`}>Maker</label><input className="input" id={`${id}-maker`} value={maker} onChange={(e) => setMaker(e.target.value)} placeholder={`Like ${egMaker}`} /></div>
        <div className="field"><label className="label" htmlFor={`${id}-model`}>Model</label><input className="input" id={`${id}-model`} value={model} onChange={(e) => setModel(e.target.value)} placeholder={`Like ${egModel}`} /></div>
      </div>
      <p className="faint mn-hint">The model is on the box, a sticker on the part, or your order.</p>
      {client.findManual && block && <AiNeeded block={block} what="find a manual" />}
      <div className="mn-actions">
        {canFind && <button type="submit" className="btn primary sm" disabled={!ok}>Find manual</button>}
        {/* Without the AI the model is still worth keeping: it names the part, and Find manual waits on its row. */}
        {client.findManual && block && <button type="submit" className="btn ghost sm" disabled={!ok}>Save the model</button>}
        <PickPdf className={canFind || (block && block.kind !== "mcp") ? "btn ghost sm" : "btn primary sm"} onPick={(f) => { const t = target(model.trim() || f.name.replace(/\.pdf$/i, "")); keep(t); void store.addFile(t, f); done(); }}>Add a PDF instead</PickPdf>
        {onDone && <button type="button" className="btn ghost sm" onClick={done}>Cancel</button>}
      </div>
    </form>
  );
}
