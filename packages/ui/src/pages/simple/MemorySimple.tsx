// The memory's figures and chart: how much is in use, what Windows has promised past it, and what it runs at against what it was sold as.
import { useMemo } from "react";
import { formatTemp, memoryOverclock, memorySpeed } from "@rig/core";
import { useFact, useTraces, type SheetProps } from "../../components/sheet";
import { useApp, useTempUnit } from "../../state";
import { lastOnly } from "../../heatWords";
import { useSensorRows } from "../sensorRows";
import { Charts, metricOf } from "./Charts";
import { scaleTo } from "./chartScale";
import { Figs } from "./pieces";

const one = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function MemorySimple({ part, units }: SheetProps) {
  const { pc } = useApp(), kept = useTraces(), degrees = useTempUnit(), rows = useSensorRows("ram", part);
  const row = (id: string) => rows.find((r) => r.id === id && r.reading?.value != null), at = (id: string) => row(id)?.reading?.value ?? undefined;
  const speed = useMemo(() => memorySpeed(units), [units]), over = useMemo(() => memoryOverclock(units), [units]);
  const total = useFact("ram.total").num, mts = useFact("ram.speed").num, used = at("ram.used"), committed = at("ram.committed"), left = at("ram.commitLeft"), paged = at("ram.page.used"), page = at("ram.page.total");
  // Before the sheet is read, or without one, what's in use and what's free come to all of it.
  const gb = total !== undefined ? Math.round(total / 1024) : used !== undefined && at("ram.available") !== undefined ? Math.round(used + at("ram.available")!) : undefined, rated = speed?.rated, slower = !!rated && mts !== undefined && mts < rated.mts * 0.98;
  const sticks = rows.filter((r) => r.id.startsWith("ram.temp") && r.reading?.value != null), hottest = sticks.length ? sticks.reduce((a, b) => (b.reading!.value! > a.reading!.value! ? b : a)) : undefined;
  return (
    <>
      <Figs label={lastOnly(pc) ? "At the last reading" : "Now"} of={[
        used !== undefined && { name: "In use", row: row("ram.used"), value: one(used), unit: "GB", under: gb && `of ${gb} GB`, look: !!pc.issues?.some((i) => i.id === "mem-full") },
        committed !== undefined && { name: "Committed", row: row("ram.committed"), value: one(committed), unit: "GB", under: left !== undefined && `of ${one(committed + left)} GB` },
        paged !== undefined && { name: "Page file in use", row: row("ram.page.used"), value: one(paged), unit: "GB", under: page !== undefined && `of ${one(page)} GB` },
        mts !== undefined && { name: "Runs at", ...(over ? { was: String(over.stock) } : {}), value: mts, unit: "MT/s", look: slower && !!pc.issues?.some((i) => i.id === "mem-slow"), fact: "ram.speed", under: over ? `overclocked, ${(over.set / over.stock).toFixed(2)}x its rating` : slower ? `under its rated ${rated.mts}` : rated ? "its rated speed" : undefined },
        hottest && { name: "Hottest stick", row: hottest, value: formatTemp(hottest.reading!.value!, degrees, { mark: "none" }), unit: degrees === "f" ? "°F" : "°C" },
      ]} />
      <Charts part="ram" of={[
        metricOf(row("ram.used"), kept, degrees, "In use", { nowWords: "in use", ...(gb !== undefined && used !== undefined ? { scale: gb % 4 ? scaleTo(gb) : { from: 0, to: gb, ticks: [0, 0.25, 0.5, 0.75, 1].map((q) => q * gb) }, gap: { to: gb, fig: `${one(Math.max(0, gb - used))} GB`, words: "free" } } : {}) }),
        metricOf(row("ram.committed"), kept, degrees),
        metricOf(row("ram.page.used"), kept, degrees),
        ...sticks.map((r) => metricOf(r, kept, degrees, sticks.length > 1 ? `Temperature, ${r.label.replace(/^DIMM #/, "stick ")}` : "Temperature")),
      ]} />
    </>
  );
}
