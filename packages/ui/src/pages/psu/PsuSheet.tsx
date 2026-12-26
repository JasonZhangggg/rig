// The power supply's page: is it big enough? Its watts are on its label, as Windows sees a supply only through a USB cable
// to the board. One that has the cable gives its model. A backup battery on USB has its own card. What's drawn now is on Performance.
import { Doors, PartSheet, SheetCard, UnitScope, type SheetProps } from "../../components/sheet";
import { useApp, useTempText } from "../../state";
import { RenamePart, addModel, modelUnset } from "../modelNames";
import { Piece, PlainRows } from "../plainRows";
import { WattBudget } from "./WattBudget";
import { useSupply } from "./useSupply";

export function PsuSheet(props: SheetProps) {
  const { part, units } = props, s = useSupply();
  const model = units.map((u) => u.facts["psu.model"]).find((m): m is string => typeof m === "string") ?? (part.detected ? part.name : undefined);
  return (
    <PartSheet {...props}>
      <div className="lp">
        <WattBudget s={s} model={model} />
        <div className="lv-cols">
          <Model part={part} reported={!!model && !part.detected} />
          {units.filter((u) => Object.keys(u.facts).length).map((u) => <UnitScope key={u.id} unit={u}><SheetCard title={u.kind === "ups" ? "Backup battery (UPS)" : "What it tells Windows"} of={[u.kind === "ups" ? "ups" : "unit"]} words={/^No,/.test(String(u.facts["psu.link"])) ? { "psu.link": { children: "No" } } : undefined} /></UnitScope>)}
        </div>
        <Doors />
      </div>
    </PartSheet>
  );
}

/** Its model: read, named by the person, or still to be named, which finds its manual. */
function Model({ part, reported }: { part: SheetProps["part"]; reported: boolean }) {
  const { set } = useApp(), inUnit = useTempText();
  if (reported) return null;
  if (!modelUnset(part)) return <Piece title="Model"><PlainRows label="Model" rows={part.specs.filter(([k]) => !/^(Power draw|Drawing now)$/.test(k)).map(([k, v]) => ({ id: `psu.is.${k}`, label: k, text: inUnit(v) }))} /></Piece>;
  if (part.detected) return <Piece title="Model" end={<RenamePart />}><PlainRows label="Model" rows={[{ id: "psu.named", label: "You named it", text: part.name }]} /></Piece>;
  return <Piece title="Model"><button type="button" className="btn sm" onClick={() => addModel("psu", () => set({ tab: "manual" }))}>Add its model…</button></Piece>;
}
