// What the processor's three options share: its readings, its boost steps, and which of them is in use, now and over time.
import { useMemo } from "react";
import { coresBusy, coresNow, inUse, slowsAt, turboSteps, memorySpeed, type CoreNow, type SensorRow } from "@rig/core";
import { useApp, useTempUnit } from "../../state";
import { cpuHotFrom } from "../../heatWords";
import { useFact, useFigure, useSensorWords, useSheet, type SheetProps } from "../../components/sheet";
import { useCpuNow } from "../cpu/useCpuNow";
import type { Point } from "./cpu-kit";

export const ghz = (mhz: number) => (mhz / 1000).toFixed(2);
const mean = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length;
const like = (load: number): CoreNow => ({ label: "", kind: "", load });

export function useCpu({ part }: Pick<SheetProps, "part">) {
  const { pc } = useApp(), { unit } = useSheet(), { traces } = useSensorWords(), f = useTempUnit() === "f";
  const { now, rows } = useCpuNow(part, unit);
  const cores = useMemo(() => coresNow(unit, (pc.readings ?? []).filter((r) => r.part === "cpu")), [unit, pc.readings]);
  const text = useFigure("cpu.turboRatios").text, bus = useFact("cpu.busMhz").num ?? 100, steps = useMemo(() => turboSteps(text, bus), [text, bus]);
  const busy = coresBusy(cores), on = busy === undefined || !steps.length ? undefined : Math.min(steps.length, busy), at = cores.filter(inUse).flatMap((c) => c.mhz ?? []);
  const kept = (r: SensorRow): readonly Point[] => traces?.get(r.reading!.id)?.points ?? [];

  // Each moment kept: how many cores were busy, and what those ran at. Only where each core has one load and one clock.
  const loads = rows.filter((r) => r.id.startsWith("cpu.load.cores") && r.reading?.value != null), clocks = rows.filter((r) => r.id.startsWith("cpu.clock.coresNow") && r.reading?.value != null);
  const load = loads.length === cores.length ? loads.map(kept) : [], clock = clocks.length === cores.length ? clocks.map(kept) : [];
  const allowed: Point[] = [], seen = new Map<number, number>();
  if (steps.length) load[0]?.forEach((p, i) => {
    const l = load.map((c) => c[i]?.v), all = l.flatMap((v) => (v == null ? [] : [like(v)])), n = Math.min(steps.length, coresBusy(all) ?? 0);
    allowed.push({ t: p.t, v: n ? steps[n - 1].mhz : null });
    const ran = l.flatMap((v, c) => { const mhz = clock[c]?.[i]?.v; return v != null && inUse(like(v)) && mhz != null ? [mhz] : []; });
    if (ran.length) seen.set(n, Math.max(seen.get(n) ?? 0, mean(ran)));
  });
  return {
    now, rows, cores, steps, on, busy, load, allowed, seen,
    /** What the cores in use run at now. */
    runs: at.length && at.length < cores.length ? mean(at) : now.mhz, tj: slowsAt(unit), hot: cpuHotFrom(pc), memory: memorySpeed(pc.units)?.now,
    deg: f ? "°F" : "°C", held: rows.find((r) => r.id === "cpu.limits" && r.reading?.text !== undefined),
  };
}
