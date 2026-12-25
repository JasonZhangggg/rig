// What the processor's recorder shows: its cores lit by their work, then its power, heat and voltage against their limits.
import { limitOf, type FigureId, type SensorRow, type UnitFacts } from "@rig/core";
import type { Lane, Recording } from "../../components/sheet";

/** The most rows of cores that stay readable. Over it, each core's first thread stands for it, then nothing does. */
const MOST = 24;

export function cpuRecording(rows: readonly SensorRow[], unit?: UnitFacts): Recording {
  const row = (id: string) => rows.find((r) => r.id === id && r.reading?.value != null);
  const limitAt = (id: FigureId) => limitOf(unit, id);
  const mark = (at: number | undefined, words: string, below?: boolean) => (at === undefined ? [] : [{ at, words, below }]);
  const loads = rows.filter((r) => r.id.startsWith("cpu.load.cores") && r.reading?.value != null), firsts = loads.filter((r) => !/Thread #[2-9]/.test(r.reading!.name));
  const cores = loads.length <= MOST ? loads : firsts.length <= MOST ? firsts : [];
  const watts = row("cpu.power.package"), heat = row("cpu.temp.package"), volts = row("cpu.volt.core"), average = row("cpu.clock.now") ?? row("cpu.clock.average"), load = row("cpu.load.total");
  const lanes: Lane[] = [];
  if (cores.length > 1) lanes.push({ name: loads.length > cores.length ? "Cores, first thread" : cores.some((r) => /Thread/.test(r.reading!.name)) ? "Threads" : "Cores", rows: cores });
  const busy = load ? [{ row: load, after: " busy" }] : [];
  if (watts) lanes.push({ row: watts, name: "Power", big: true, marks: [...mark(limitAt("cpu.pl1"), "long limit"), ...mark(limitAt("cpu.pl2") ?? limitAt("cpu.ppt"), "limit")], under: busy });
  else if (load) lanes.push({ row: load, name: "Load", big: true, to: 100 });
  if (heat) lanes.push({ row: heat, name: "Heat", from: 20, to: 90, marks: mark(limitAt("cpu.tjmax"), "limit") });
  // With no average from Windows or the chip, the first core stands for the rest. The effective clock counts sleep, so it says nothing against the base clock.
  const clock = average ?? rows.find((r) => (r.id === "cpu.clock.cores" || r.id.startsWith("cpu.clock.cores:")) && r.reading?.value != null);
  if (clock) lanes.push({ row: clock, name: average ? "Clock" : `${clock.reading!.name.replace("#", "")} clock`, round: true, marks: mark(limitAt("cpu.baseMhz"), "base"), under: volts ? [{ row: volts }] : [] });
  return { lanes, held: rows.find((r) => r.id === "cpu.limits" && r.reading?.text !== undefined) };
}
