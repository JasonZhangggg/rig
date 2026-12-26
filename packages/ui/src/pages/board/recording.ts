// What the motherboard's recorder shows: the heat of its own parts and the power supply's 12 V, on one clock.
import type { SensorRow } from "@rig/core";
import type { LineLane, Recording } from "../../components/sheet";

export function boardRecording(rows: readonly SensorRow[]): Recording {
  const row = (id: string) => rows.find((r) => (r.id === id || r.id.startsWith(`${id}:`)) && r.reading?.value != null);
  const heat = ([["motherboard.temp.vrm", "Power stages"], ["motherboard.temp.chipset", "Chipset"], ["motherboard.temp.board", "The board"]] as const).flatMap(([id, name]): LineLane[] => { const r = row(id); return r ? [{ row: r, name, from: 20, to: 100 }] : []; });
  const volts = row("motherboard.volt.12");
  if (!heat.length) return { lanes: [] };
  return { lanes: [{ ...heat[0], big: true }, ...heat.slice(1), ...(volts ? [{ row: volts, name: "+12 V", from: 10.4, to: 13, marks: [{ at: 12.6, words: "at most" }, { at: 11.4, words: "at least", below: true }] }] : [])] };
}
