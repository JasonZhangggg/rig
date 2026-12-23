import { useState } from "react";
import type { ManualKind } from "@rig/core";
import { useStillPC } from "../state";
import { AddManual } from "./AddManual";
import { ManualCard } from "./ManualCard";
import { AskManual, ManualSections, OpenManualIcon } from "./ManualOutline";
import { openManual } from "./viewerState";
import { useManuals } from "./useManuals";
import { ReadFailed } from "../reads";
import { helpsWith, manualRows } from "./words";
import { askAbout } from "../askAbout";
import { Loading } from "../components/Loading";

/** The kind of manual a part on My PC has of its own, when Windows can't name it. */
const ownKind: Record<string, ManualKind> = { case: "case", psu: "psu", cpu: "cooler", ram: "memory", ssd: "storage" };
/** Parts that need their model typed in before they have a manual: Windows can't see them at all. */
const askFirst = new Set(["case", "psu"]);

/**
 * The Manual tab of a part on My PC: its own manual and the pages of the board's manual about it on the left, and a
 * box to ask about the part on the right (under them on a narrow screen). Nothing sticks: the page scrolls as one.
 */
export function PartManual({ id, about }: { id: string; about: string }) {
  const pc = useStillPC();
  const state = useManuals();
  const [adding, setAdding] = useState(false);
  if (state.manuals == null && state.loadError) return <section aria-label="Manual"><ReadFailed read={state.read} what="the manuals" /></section>;
  if (state.manuals == null) return <Loading>Loading manuals…</Loading>;
  // A laptop's parts are built in and covered by the laptop's own manual, all but a drive that can be swapped.
  const laptop = pc.kind === "laptop";
  const key = laptop && id !== "ssd" ? "chassis" : id;
  const part = pc.parts?.[id];
  const row = manualRows(pc, state).find((r) => r.target.part === key);
  const main = state.manuals.find((m) => m.indexed && (m.part === "motherboard" || m.part === "chassis") && m.part !== key);
  const related = main && helpsWith[id] && main.diagrams.some((d) => helpsWith[id].includes(d.kind)) ? main : null;
  const kind = laptop && id !== "ssd" ? undefined : ownKind[id];
  const name = id === "cpu" ? "cooler" : id === "ssd" ? "drive" : part?.type.toLowerCase() ?? "part";
  const add = kind && !row && (askFirst.has(id) || adding)
    ? <AddManual key={id} part={key} kind={kind} maker={part?.maker} model={part?.model} onDone={adding ? () => setAdding(false) : undefined}
      intro={askFirst.has(id) ? `Windows can't see which ${name} this is. Tell Rig the model and it finds the maker's manual.` : `Tell Rig the model of the ${name} and it finds the maker's manual.`} />
    : null;
  const fromManual = !!(row?.manual?.indexed || related);
  const read = row?.manual?.indexed ? row.manual : related;
  const context = [...(part ? [askAbout.part(id, part)] : []), ...(read ? [askAbout.manualPage(read.id, read.title)] : [])];
  return (
    <div className="mn-part">
     <div className="mn-part-in">
      <div className="mn-part-main">
      {/* The card names the manual in a smaller heading of its own, so the tab's heading comes first. */}
      {row && <h2 className="sr-only">Manual</h2>}
      {row && <ManualCard row={row} store={state.store} compact prefer={helpsWith[id]} outline />}
      {add}
      {related && (
        <section className="mn-related" aria-label={`In the ${related.title}`}>
          <div className="mn-title-row">
            <h2 className="mn-rel-title"><button type="button" className="mn-title-link" onClick={() => openManual(related.id)}>In the {related.title}</button></h2>
            <OpenManualIcon manual={related} />
          </div>
          <ManualSections manual={related} only={helpsWith[id]} prefer={helpsWith[id]} />
        </section>
      )}
      {kind && !row && !add && <button type="button" className="linkish mn-add-own" onClick={() => setAdding(true)}>Add this {name}'s own manual…</button>}
      {!row && !related && !kind && (id === "fans"
        ? <p className="muted">Your motherboard's manual shows where each fan plugs in. Once Rig has it, those pages show here. <a className="linkish" href="#manuals">Find it in Manuals and drivers</a></p>
        : <p className="muted">Rig doesn't keep a manual for this part.</p>)}
      </div>
      <section className="mn-part-ask" aria-labelledby="mn-ask-h">
        <h2 id="mn-ask-h" className="mn-ask-h">Ask Rig</h2>
        <p className="faint mn-ask-note">{fromManual ? "Answers say which page they came from." : "Rig answers from what it knows about this part."}</p>
        <AskManual about={about} context={context} fromManual={fromManual} />
      </section>
     </div>
    </div>
  );
}
