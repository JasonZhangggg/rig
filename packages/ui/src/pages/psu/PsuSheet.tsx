// The power supply's page: is it big enough? Its watts are on its label, as Windows sees a supply only through a USB cable
// to the board. One that has the cable gives its model, its watts and its rails. A backup battery on USB has its own card.
import { useMemo } from "react";
import { Doors, LiveRows, PartSheet, SheetCard, UnitScope, useRowsOf, type SheetProps } from "../../components/sheet";
import { useApp, useTemp, useTempText } from "../../state";
import { RenamePart, addModel, modelUnset } from "../modelNames";
import { Piece, PlainRows } from "../plainRows";
import { useSensorRows } from "../sensorRows";
import { WattBudget } from "./WattBudget";
import { useSupply } from "./useSupply";

const NOW = ["psu.out", "psu.in", "psu.efficiency", "psu.temp", "psu.fan"], RAILS = ["psu.volt", "psu.amps", "psu.power"];

export function PsuSheet(props: SheetProps) {
  const { part, units } = props, s = useSupply(), rows = useSensorRows("psu", part), now = useRowsOf(rows, NOW), rails = useRowsOf(rows, RAILS), temp = useTemp();
  const model = units.map((u) => u.facts["psu.model"]).find((m): m is string => typeof m === "string") ?? (part.detected ? part.name : undefined);
  return (
    <PartSheet {...props}>
      <div className="lp">
        <WattBudget s={s} model={model} gives={useMemo(() => now.find((r) => r.id === "psu.out")?.reading?.value ?? undefined, [now])} />
        <div className="lv-cols">
          <Model part={part} reported={!!model && !part.detected} />
          {units.filter((u) => Object.keys(u.facts).length).map((u) => <UnitScope key={u.id} unit={u}><SheetCard title={u.kind === "ups" ? "Backup battery (UPS)" : "What it tells Windows"} of={[u.kind === "ups" ? "ups" : "unit"]} words={/^No,/.test(String(u.facts["psu.link"])) ? { "psu.link": { children: "No" } } : undefined} /></UnitScope>)}
          <LiveRows title="Right now" rows={now} />
          {!now.some((r) => r.reading) && part.temp !== undefined && <Piece title="Right now"><PlainRows label="Right now" rows={[{ id: "psu.warm", label: "Temperature", text: temp(part.temp) }]} /></Piece>}
          <LiveRows title="Rails" rows={rails} />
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
  if (!modelUnset(part)) return <Piece title="Model"><PlainRows label="Model" rows={part.specs.map(([k, v]) => ({ id: `psu.is.${k}`, label: k, text: inUnit(v) }))} /></Piece>;
  if (part.detected) return <Piece title="Model" end={<RenamePart />}><PlainRows label="Model" rows={[{ id: "psu.named", label: "You named it", text: part.name }]} /></Piece>;
  return <Piece title="Model"><button type="button" className="btn sm" onClick={() => addModel("psu", () => set({ tab: "manual" }))}>Add its model…</button></Piece>;
}
