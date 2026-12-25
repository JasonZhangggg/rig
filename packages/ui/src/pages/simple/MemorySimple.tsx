// The memory, simply: how much is in use, and what it runs at against what it was sold as.
import { useMemo } from "react";
import { memoryOverclock, memorySlots, memorySpeed, type MemorySlot } from "@rig/core";
import { useFact, useFigure, type SheetProps } from "../../components/sheet";
import { useApp } from "../../state";
import { lastOnly } from "../../heatWords";
import { useSensorRows } from "../sensorRows";
import { BigChart } from "./BigChart";
import { Figs, Lists, useSeries, type Fact } from "./pieces";

const one = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const list = (of: string[]) => (of.length > 1 ? `${of.slice(0, -1).join(", ")} and ${of[of.length - 1]}` : of[0]);
/** "Sticks 1 and 2" for "Stick 1" and "Stick 2"; "A1 and B1" as the board prints them. */
const names = (of: MemorySlot[]) => (of.every((s) => /^Stick \d+$/.test(s.name)) ? `${of.length > 1 ? "Sticks" : "Stick"} ${list(of.map((s) => s.name.slice(6)))}` : list(of.map((s) => s.name)));

export function MemorySimple({ part, units }: SheetProps) {
  const { pc } = useApp(), rows = useSensorRows("ram", part), row = rows.find((r) => r.id === "ram.used" && r.reading?.value != null);
  const points = useSeries(row), used = row?.reading?.value ?? undefined;
  const slots = useMemo(() => memorySlots(units, pc.readings), [units, pc.readings]), speed = useMemo(() => memorySpeed(units), [units]), over = useMemo(() => memoryOverclock(units), [units]);
  const total = useFact("ram.total").num, mts = useFact("ram.speed").num, count = useFact("ram.sticks").text, most = useFigure("ram.max").text, channels = useFact("ram.channels").text, type = useFact("ram.type").text;
  const gb = total === undefined ? undefined : Math.round(total / 1024), filled = slots?.filter((s) => !s.free), rated = speed?.rated;
  const slower = !!rated && mts !== undefined && mts < rated.mts * 0.98;
  const low = points && Math.min(...points.flatMap((p) => p.v ?? []));
  return (
    <>
      <Figs label={lastOnly(pc) ? "At the last reading" : "Now"} of={[
        used !== undefined ? { name: "In use", value: one(used), unit: "GB", under: gb && `of ${gb} GB`, look: !!pc.issues?.some((i) => i.id === "mem-full") } : gb !== undefined && { name: "Memory", value: gb, unit: "GB" },
        mts !== undefined && { name: "Runs at", ...(over ? { was: String(over.stock) } : {}), value: mts, unit: "MT/s", look: slower && !!pc.issues?.some((i) => i.id === "mem-slow"), fact: "ram.speed", under: over ? `overclocked, ${(over.set / over.stock).toFixed(2)}x its rating` : slower ? `under its rated ${rated.mts}` : rated ? "its rated speed" : undefined },
        rated?.cl !== undefined && { name: "Rated timing", value: `CL${rated.cl}`, under: `at ${rated.mts} MT/s`, fact: "ram.ratedCas" },
        filled ? { name: "Slots filled", value: filled.length, unit: `of ${slots!.length}`, fact: "ram.slots" } : count !== undefined && { name: "Fitted", value: count, fact: "ram.sticks" },
        most !== undefined && { name: "Board takes", value: most.replace(/\s*GB$/, ""), unit: / GB$/.test(most) ? "GB" : undefined, under: "at most", fact: "ram.max" },
      ]} />
      {used !== undefined && points && gb !== undefined && <BigChart title="In use" unit="GB" points={points} now={used} nowWords="in use" say={one} from={0} to={gb} ticks={gb % 4 ? 4 : [0, 0.25, 0.5, 0.75, 1].map((q) => q * gb)} fill gap={{ to: gb, fig: `${one(Math.max(0, gb - used))} GB`, words: "free" }} />}
      <Lists label="The sticks" of={[filled ? sticks(filled) : [], [["Type", type, "ram.type"], ["Channels", channels, "ram.channels"], used !== undefined && low !== null && Number.isFinite(low) && ["Lowest in 5 minutes", `${one(low)} GB in use`]]]} />
    </>
  );
}

/** A line for each kind of stick: which ones, and its part number, or its size and maker without one. */
function sticks(slots: MemorySlot[]): Fact[] {
  const kinds = new Map<string, MemorySlot[]>();
  for (const s of slots) { const size = s.mb ? `${Number((s.mb / 1024).toFixed(1))} GB` : "", what = [size, s.partNumber ?? s.maker].filter(Boolean).join(" ") || "Unknown"; kinds.set(what, [...(kinds.get(what) ?? []), s]); }
  return [...kinds].map(([what, of]): Fact => [names(of), what, "ram.part"]);
}
