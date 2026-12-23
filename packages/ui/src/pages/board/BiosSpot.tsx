// The board's BIOS tab, under the version: a line when the BIOS is old, and where its own controls are on the board.
import { biosSpot } from "@rig/core";
import { OpenRow, OpenRows, RowCard } from "../../components/OpenRows";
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
  const place = (item?: string) => (item
    ? <button type="button" className="btn sm" onClick={() => show(item)}>Show on the board</button>
    : <button type="button" className="btn sm" onClick={() => set({ tab: "manual" })}>Find it in the manual</button>);
  return (
    <section className="bios-spot" aria-label="On the board">
      {s.age && <p className="bios-age">{s.age}</p>}
      {(s.flash || s.clear) && (
        <RowCard id="bios-spot-h" title="On the board">
          <OpenRows label="On the board">
            {s.flash && <OpenRow title={s.flash.name} line={`${s.flash.where} ${s.flash.says}`} action={s.flash.item && place(s.flash.item)} />}
            {s.clear && <OpenRow title={`Reset BIOS settings (${s.clear.name} ${s.clear.kind})`} line={s.clear.how} action={place(s.clear.item)} />}
          </OpenRows>
        </RowCard>
      )}
    </section>
  );
}
