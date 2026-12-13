// The board's BIOS tab, under the version: a line when the BIOS is old, and where its own controls are on the board.
import { biosSpot } from "@rig/core";
import { useApp } from "../../state";
import { boardStage, useBoardShape } from "./boardStage";

/**
 * Where the Flash BIOS button and the reset jumper are, from Rig's record of the board. "Show on the board" opens the
 * Slots tab with the board turned to it; a control whose place on the drawing isn't known points to the manual instead.
 */
export function BiosSpot() {
  const { pc, set } = useApp();
  const board = useBoardShape();
  const s = biosSpot(board, pc.board?.bios?.date);
  if (!s.age && !s.flash && !s.clear) return null;
  const show = (id: string) => { boardStage.focusOnOpen(id); set({ tab: "slots" }); };
  return (
    <section className="bios-spot" aria-labelledby="bios-spot-h">
      {s.age && <p className="bios-age">{s.age}</p>}
      {(s.flash || s.clear) && <>
        <h3 id="bios-spot-h" className="bu-h">On the board</h3>
        <ul className="bios-spots">
          {s.flash && (
            <li>
              <div><b>{s.flash.name}</b><span>{s.flash.where} {s.flash.says}</span></div>
              {s.flash.item && <button type="button" className="btn sm" onClick={() => show(s.flash!.item!)}>Show on the board</button>}
            </li>
          )}
          {s.clear && (
            <li>
              <div><b>Reset BIOS settings <span className="faint">({s.clear.name} {s.clear.kind})</span></b><span>{s.clear.how}</span></div>
              {s.clear.item
                ? <button type="button" className="btn sm" onClick={() => show(s.clear!.item!)}>Show on the board</button>
                : <button type="button" className="btn sm" onClick={() => set({ tab: "manual" })}>Find it in the manual</button>}
            </li>
          )}
        </ul>
      </>}
    </section>
  );
}
