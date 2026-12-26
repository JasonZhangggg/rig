// What the processor's recorder shows: its cores lit by their work, then its power, heat and voltage against their limits.
import { factOf, type SensorRow, type UnitFacts } from "@rig/core";
import type { Lane, Recording } from "../../components/sheet";

/** The most rows of cores that stay readable. Over it, each core's first thread stands for it, then nothing does. */
const MOST = 24;

export function cpuRecording(rows: readonly SensorRow[], unit?: UnitFacts): Recording {
  const row = (id: string) => rows.find((r) => r.id === id && r.reading?.value != null);
  const fact = (id: string) => { const v = factOf(unit, id); return typeof v === "number" ? v : undefined; };
  const mark = (at: number | undefined, words: string, below?: boolean) => (at === undefined ? [] : [{ at, words, below }]);
  const loads = rows.filter((r) => r.id.startsWith("cpu.load.cores") && r.reading?.value != null), firsts = loads.filter((r) => !/Thread #[2-9]/.test(r.reading!.name));
  const cores = loads.length <= MOST ? loads : firsts.length <= MOST ? firsts : [];
  const watts = row("cpu.power.package"), heat = row("cpu.temp.package"), volts = row("cpu.volt.core"), average = row("cpu.clock.average"), load = row("cpu.load.total");
  const lanes: Lane[] = [];
  if (cores.length > 1) lanes.push({ name: loads.length > cores.length ? "Cores, first thread" : cores.some((r) => /Thread/.test(r.reading!.name)) ? "Threads" : "Cores", rows: cores });
  const busy = load ? [{ row: load, after: " busy" }] : [];
  if (watts) lanes.push({ row: watts, name: "Power", big: true, marks: [...mark(fact("cpu.pl1"), "long limit"), ...mark(fact("cpu.pl2") ?? fact("cpu.ppt"), "limit")], under: busy });
  else if (load) lanes.push({ row: load, name: "Load", big: true, to: 100 });
  if (heat) lanes.push({ row: heat, name: "Heat", from: 20, to: 90, marks: mark(fact("cpu.tjmax"), "limit") });
  // Only AMD's gives an average. On the others the first core stands for the rest. The effective clock counts sleep, so it says nothing against the base clock.
  const clock = average ?? rows.find((r) => r.id.startsWith("cpu.clock.cores") && r.reading?.value != null);
  if (clock) lanes.push({ row: clock, name: average ? "Average clock" : `${clock.reading!.name.replace("#", "")} clock`, round: true, marks: mark(fact("cpu.baseMhz"), "base"), under: volts ? [{ row: volts }] : [] });
  return { lanes, held: rows.find((r) => r.id === "cpu.limits" && r.reading?.text !== undefined) };
}
