// What all three looks at the memory page say: its speed against its rating, what's in use against what there is, and its sticks.
import { useMemo } from "react";
import { factOf, figureOf, memorySlots, memorySpeed, memoryTimings, ratingWords, unitsOf, type SensorTrace, type UnitFacts } from "@rig/core";
import { useSensorWords, type SheetProps } from "../../components/sheet";
import { useApp } from "../../state";
import { useSensorRows } from "../sensorRows";

/** GB a second over one channel, 64 bits wide. */
export const channelRate = (mts: number) => (mts * 8) / 1000;
/** Nanoseconds from asking to the first piece. */
export const firstWait = (cl: number, mts: number) => (cl * 2000) / mts;
export const gb = (n: number | undefined, d = 1) => (n === undefined ? "–" : n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
export const over = (now: number, than: number) => `${now >= than ? "+" : "−"}${Math.abs(Math.round((now - than) * 10) / 10)}`;

export interface Live { now?: number; high?: number; trace?: SensorTrace }

export function useMemoryFacts({ units, unit, part }: SheetProps) {
  const { pc } = useApp(), rows = useSensorRows("ram", part), { stats } = useSensorWords();
  const speed = useMemo(() => memorySpeed(units), [units]), slots = useMemo(() => memorySlots(units, pc.readings) ?? [], [units, pc.readings]);
  const timings = useMemo(() => memoryTimings(units), [units]);
  const all = units.find((u) => u.kind === "all") ?? unit;
  const text = (id: Parameters<typeof factOf>[1]) => { const v = factOf(all, id); return v === undefined ? undefined : String(v); };
  const live = (id: string): Live => { const r = rows.find((x) => x.id === id); if (r?.reading?.value == null) return {}; const s = stats(r); return { now: r.reading.value, high: s.hi ?? undefined, trace: s.t }; };
  const total = factOf(all, "ram.total"), used = live("ram.used"), committed = live("ram.committed"), left = live("ram.commitLeft"), page = live("ram.page.used"), pageSize = live("ram.page.total"), free = live("ram.available");
  // The fastest memory Intel or AMD promises for this processor.
  const cpu = figureOf(unitsOf(pc.units, "cpu")[0], "cpu.memory"), type = speed?.type;
  const promised = Number(new RegExp(`${type ?? "DDR\\d"}-(\\d+)`).exec(String(cpu?.value ?? ""))?.[1]) || undefined;
  const rated = speed?.rated;
  return {
    pc, all, slots, timings, type, now: speed?.now, rated, overclocked: !!speed?.overclocked, promised, text,
    /** "Rated 2400 CL16, by the part number". */
    ratedSay: rated && `Rated ${ratingWords(rated)}, by ${rated.by === "its part number" ? "the part number" : "the sticks' own list"}`,
    clock: typeof factOf(all, "ram.clock") === "number" ? (factOf(all, "ram.clock") as number) : undefined,
    channels: text("ram.channels"), volts: typeof factOf(all, "ram.voltage") === "number" ? (factOf(all, "ram.voltage") as number) : undefined,
    total: typeof total === "number" ? total / 1024 : undefined, used, committed, page, pageSize, free,
    promise: committed.now !== undefined && left.now !== undefined ? committed.now + left.now : undefined,
    sticks: units.filter((u): u is UnitFacts => u.kind === "stick"),
  };
}
export type MemoryFacts = ReturnType<typeof useMemoryFacts>;
/** "Stick 1, 2": sticks with one part number, together. */
export function pairsOf(slots: MemoryFacts["slots"]) {
  const by = new Map<string, { names: string[]; of: MemoryFacts["slots"][number]; count: number }>();
  for (const s of slots.filter((s) => !s.free)) { const k = `${s.partNumber}|${s.mb}`, had = by.get(k); if (had) { had.names.push(s.name); had.count++; } else by.set(k, { names: [s.name], of: s, count: 1 }); }
  return [...by.values()].map((p) => ({ ...p, name: p.names.map((n, i) => (i ? n.replace(/^Stick /, "") : p.count > 1 ? n.replace(/^Stick /, "Sticks ") : n)).join(", ") }));
}
