import { tempUnits, type TempUnit } from "@rig/core";
import { lastOnly } from "../../heatWords";
import { useApp, useTemp } from "../../state";
import { SettingRow, SettingsGroup } from "./parts";

const names: Record<TempUnit, string> = { c: "°C", f: "°F" };

export function UnitsSection() {
  const { ui, pc, set } = useApp();
  const temp = useTemp();
  const part = pc.parts?.gpu?.temp != null ? pc.parts.gpu : pc.parts?.cpu;
  return (
    <SettingsGroup>
      <SettingRow id="units-temp" title="Temperatures"
        body={part?.temp != null
          // The reading changes as it's read, in figures of one width, so the words around it hold still.
          ? <>{pc.name}'s {part.type.toLowerCase()} {lastOnly(pc) ? "was" : "is"} at <span className="num">{temp(part.temp)}</span> {lastOnly(pc) ? "at the last reading" : "right now"}. Saved on this device.</>
          : "Rig measures in °C and shows the unit you pick. Saved on this device."}>
        <div className="seg" role="group" aria-labelledby="units-temp">
          {tempUnits.map((u) => <button key={u} type="button" aria-pressed={ui.tempUnit === u} onClick={() => set({ tempUnit: u })}>{names[u]}</button>)}
        </div>
      </SettingRow>
    </SettingsGroup>
  );
}
