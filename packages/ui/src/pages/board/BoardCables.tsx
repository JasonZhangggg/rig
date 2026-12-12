import { useEffect, useId, useMemo, useState } from "react";
import { cableGuide, resolveBuild } from "@rig/core";
import type { CableDraw } from "../../boardScene";
import { cableColor } from "../../boardPins";
import { useApp } from "../../state";
import { boardStage, useBoardShape } from "./boardStage";

/**
 * The cable guide, for putting the PC back together: each power cable from the supply, in the order to plug them in,
 * drawn on the board while this tab is open. Pointing at a cable lights it on the board; clicking one zooms to its plug.
 */
export function BoardCables() {
  const board = useBoardShape();
  const { pc } = useApp();
  // The card Windows names; none when Windows has read the board and found no card; a typical card before that.
  const gpu = pc.board ? pc.board.gpu ?? null : pc.parts?.gpu?.name;
  const vendor = pc.gpuSubsys?.vendor, sub = pc.gpuSubsys?.id, pick = pc.picks?.gpu;
  // The exact card, where Windows' ids name one Rig knows or the person picked it, for its own power plugs.
  const card = useMemo(() => resolveBuild({ gpu: gpu ? { name: gpu, subsysVendor: vendor, subsysId: sub } : gpu === null ? null : undefined, picks: { gpu: pick } }).gpu, [gpu, vendor, sub, pick]);
  const guide = useMemo(() => cableGuide(board, gpu, card?.ports?.power), [board, gpu, card]);
  const draws = useMemo<CableDraw[]>(() => {
    return guide.cables.map((c) => ({
      id: c.id, step: c.step, title: c.title, code: c.code ?? c.plug, to: c.to, optional: c.optional,
      ...(c.id === "gpu" && card ? { card: { length: card.length, height: card.height, thick: card.thick } } : {}),
    }));
  }, [guide, card]);
  useEffect(() => {
    boardStage.cables(draws);
    return () => boardStage.cables(null);
  }, [draws]);

  return (
    <div className="bc">
      <p className="bc-lead muted">In the order to plug them in.</p>
      {guide.notes.length > 0 && <BeforeYouStart notes={guide.notes} />}
      <ol className="bc-list" aria-label="Power cables">
        {guide.cables.map((c) => (
          <li key={c.id}>
            <button type="button" className="bc-row" style={{ ["--c" as string]: cableColor[c.id] }}
              aria-label={`${c.step}. ${c.title}${c.code ? ` (${c.code})` : ""}: ${c.plug} cable from the supply's ${c.port} port. Show on the board`}
              onPointerEnter={() => boardStage.hoverCable(c.id)} onPointerLeave={() => boardStage.hoverCable(null)}
              onFocus={() => boardStage.hoverCable(c.id)} onBlur={() => boardStage.hoverCable(null)}
              onClick={() => boardStage.focusCable(c.id)}>
              <span className="bc-step num" aria-hidden="true">{c.step}</span>
              <span className="bc-txt">
                <span className="bc-head">
                  <b>{c.title}</b>
                  {c.code && c.code !== c.plug && <small>{c.code}</small>}
                  {c.optional ? <span className="bc-tag">Optional</span> : !c.known && <span className="bc-tag">Usual spot</span>}
                </span>
                <span className="bc-plug">{c.plug} cable, from the supply's {c.port} port</span>
                <span className="bc-how">{c.how}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
      <p className="faint bc-from">{guide.from} Drives and fans take their own smaller plugs, not shown here.</p>
    </div>
  );
}

/** What to know before plugging anything in, folded away under the lead so the steps come first. */
function BeforeYouStart({ notes }: { notes: string[] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="bc-before">
      <button type="button" className="f-link bc-before-btn" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>Before you start</button>
      <ul id={id} className="bc-notes" hidden={!open}>{notes.map((n) => <li key={n}>{n}</li>)}</ul>
    </div>
  );
}
