// What the graphics card's recorder shows: its clock, power, heat and fans, each against the limit it has.
import { limitOf, type FigureId, type SensorRow, type UnitFacts } from "@rig/core";
import type { LineLane, Recording } from "../../components/sheet";

export function gpuRecording(rows: readonly SensorRow[], unit?: UnitFacts): Recording {
  const row = (...ids: string[]) => { for (const id of ids) { const r = rows.find((x) => (x.id === id || x.id.startsWith(`${id}:`)) && x.reading?.value != null); if (r) return r; } return undefined; };
  const limitAt = (id: FigureId) => limitOf(unit, id);
  const mark = (at: number | undefined, words: string, below?: boolean) => (at === undefined ? [] : [{ at, words, below }]);
  const clock = row("gpu.clock.core"), load = row("gpu.load.core") ?? rows.find((r) => r.id.startsWith("gpu.load.engines") && r.reading?.name === "D3D 3D"), watts = row("gpu.power.board", "gpu.power.whole"), core = row("gpu.temp.core"), spot = row("gpu.temp.hotspot"), fan = row("gpu.fan.rpm"), duty = row("gpu.fan.duty");
  const base = limitAt("gpu.clock.base"), boost = limitAt("gpu.clock.boost"), limit = limitAt("gpu.limit.power"), rated = limit === undefined ? limitAt("gpu.limit.powerDefault") : undefined, target = limitAt("gpu.limit.temp"), heat = core ?? spot;
  const busy = load && { row: load, after: " busy" };
  const lanes: LineLane[] = [];
  // An engine's load is Windows', which has it for a card that's asleep too, and then it's all there is.
  if (!clock && !watts && !heat) return { lanes };
  if (clock) lanes.push({ row: clock, big: true, round: true, marks: [...mark(base, "base", true), ...mark(boost, "boost")], under: busy ? [busy] : [] });
  // With no clock to read, how busy it is leads.
  else if (load) lanes.push({ row: load, name: "Load", big: true, to: 100 });
  if (watts) lanes.push({ row: watts, name: "Power", marks: [...mark(limit, "limit"), ...mark(rated, "rated")] });
  if (heat) lanes.push({ row: heat, name: "Heat", from: 20, to: 90, marks: mark(target, "target"), under: core && spot ? [{ row: spot, before: "Hot spot " }] : [] });
  if (fan) lanes.push({ row: fan, name: "Fans", under: duty ? [{ row: duty, after: " of full speed" }] : [] });
  return { lanes, held: rows.find((r) => r.id === "gpu.perfcap" && r.reading?.text !== undefined) };
}
