// The graphics card's figures and chart: how warm it runs against its limit, how hard it works, and what keeps it from more.
import { useMemo } from "react";
import { formatTemp, gpuOverclock, mhzDigits, type GpuNow, type SensorRow } from "@rig/core";
import { useFact, useFigure, useTraces, type SheetProps } from "../../components/sheet";
import { useApp, useTempUnit } from "../../state";
import { lastOnly } from "../../heatWords";
import { useGpuNow } from "../gpu/useGpuNow";
import { Charts, metricOf } from "./Charts";
import { Figs, Lists, Stock, useHeld, useSeries } from "./pieces";

/** From here a limit is said to hold it back: under it there just isn't more work. */
const WORKS = 50;
const one = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const BY: [RegExp, string][] = [[/power supply/, "Power supply"], [/^Power/, "Power limit"], [/^Heat/, "Heat"], [/^Voltage/, "Voltage limit"], [/an app/, "An app"], [/screens/, "The screens"], [/own hardware/, "Its hardware"], [/another card/, "Another card"]];
function heldBy(now: GpuNow, rows: readonly SensorRow[]): string | undefined {
  if (now.hold) return BY.find(([re]) => re.test(now.says ?? ""))?.[1];
  // Any other word is a reason Rig has no name for, and without one there's only what it can't tell.
  return now.load !== undefined && /^(none|idle)$/i.test(rows.find((r) => r.id === "gpu.perfcap")?.reading?.text ?? "") ? "Nothing" : undefined;
}

export function GpuSimple({ part, unit, main = true }: SheetProps) {
  const { pc } = useApp(), degrees = useTempUnit(), { now, rows } = useGpuNow(part, unit, main);
  const at = (id: string) => rows.find((r) => !r.under && (r.id === id || r.id.startsWith(`${id}:`)) && r.reading?.value != null);
  const target = useFigure("gpu.limit.temp").num, most = useFigure("gpu.limit.tempMax").num, boost = useFigure("gpu.clock.boost").num;
  const over = useMemo(() => gpuOverclock(unit), [unit]);
  const kept = useTraces(), size = useFact("gpu.memory.size").num;
  const warm = (c: number) => (degrees === "f" ? c * 1.8 + 32 : c), mark = degrees === "f" ? "°F" : "°C", temp = (c: number) => formatTemp(c, degrees, { mark: "none" });
  const heat = at("gpu.temp.core") ?? at("gpu.temp.hotspot"), load = at("gpu.load.core") ?? rows.find((r) => r.id.startsWith("gpu.load.engines") && /^D3D 3D$/i.test(r.reading?.name ?? "")), loads = useSeries(load);
  const held = useHeld(at("gpu.perfcap"), loads, WORKS, now.limit !== undefined ? `${Math.round(now.limit)} W ` : "");
  const spot = at("gpu.temp.hotspot")?.reading?.value ?? undefined;
  // AMD's limit is its hot spot's, so the cooler reading beside it isn't held against that.
  const limit = spot !== undefined && !now.spot && /\b(AMD|Radeon)\b/i.test(unit.name) ? undefined : target;
  const fast = Math.max(0, ...now.fans), title = now.spot ? "Hot spot" : "Temperature", last = lastOnly(pc), by = heldBy(now, rows);
  // NVIDIA's cards hold themselves to a target under the most they're made for, which is what Rig calls their limit elsewhere.
  const line = most !== undefined && limit !== undefined && most !== limit ? "target" : "limit";
  const spare = limit !== undefined && now.temp !== undefined ? Math.round(warm(limit)) - Math.round(warm(now.temp)) : 0;
  return (
    <>
      <Figs label={last ? "At the last reading" : "Now"} of={[
        now.temp !== undefined && { name: title, row: heat, value: temp(now.temp), unit: mark, look: now.hold?.place === "cooling", under: limit !== undefined ? `${line} ${temp(limit)}${mark}` : !now.spot && spot !== undefined && `${temp(spot)}${mark} hot spot` },
        now.load !== undefined && { name: "Usage", row: load, value: Math.round(now.load), unit: "%" },
        now.mhz !== undefined && { name: "Clock", row: at("gpu.clock.core"), value: mhzDigits(now.mhz), unit: "MHz", under: over ? <>boost <Stock was={mhzDigits(over.stock)} />{mhzDigits(over.set)} MHz</> : boost ? `rated ${mhzDigits(boost)} MHz` : undefined },
        now.watts !== undefined && { name: "Power", row: at("gpu.power.board") ?? at("gpu.power.whole"), value: Math.round(now.watts), unit: "W", under: now.limit !== undefined ? `limit ${Math.round(now.limit)} W` : now.rated !== undefined && `${Math.round(now.rated)} W rated` },
        !!by && { name: "Held back by", row: at("gpu.perfcap"), value: by, look: now.hold?.look },
      ]} />
      <Charts part="gpu" of={[
        metricOf(heat, kept, degrees, title, {
          levels: [...(most !== undefined && most !== limit ? [{ at: warm(most), words: "limit" }] : []), ...(limit !== undefined ? [{ at: warm(limit), words: line }] : [])],
          gap: spare > 0 ? { to: warm(limit!), fig: `${spare}${mark}`, words: "to spare" } : undefined, held }),
        metricOf(load, kept, degrees, "Usage", { held }),
        metricOf(at("gpu.clock.core"), kept, degrees, "Clock", { levels: boost ? [{ at: over?.set ?? boost, words: over ? "boost, as set" : "rated boost" }] : [], held }),
        metricOf(at("gpu.power.board") ?? at("gpu.power.whole"), kept, degrees, "Power", { levels: now.limit !== undefined ? [{ at: now.limit, words: "limit" }] : [], held }),
        metricOf(at("gpu.memory.used"), kept, degrees, "Memory in use", size && size >= 1000 ? { scale: ((gb) => ({ from: 0, to: gb, ticks: [0, 0.25, 0.5, 0.75, 1].map((q) => q * gb) }))(Math.round(size / 1024)) } : {}),
        !now.spot && metricOf(at("gpu.temp.hotspot"), kept, degrees),
        metricOf(at("gpu.fan.rpm"), kept, degrees, "Fan speed"),
        metricOf(at("gpu.fps"), kept, degrees),
      ]} />
      <Lists label="More about the card" of={[
        [["Memory in use", now.used === undefined ? undefined : `${one(now.used / 1024)}${size && size >= 1000 ? ` of ${Math.round(size / 1024)}` : ""} GB`], !now.spot && ["Hot spot", spot === undefined ? undefined : `${temp(spot)}${mark}`]],
        [[now.fans.length > 1 ? "Fans" : "Fan", !now.fans.length ? undefined : fast ? `${fast.toLocaleString("en-US")} rpm${now.duty === undefined ? "" : `, ${Math.round(now.duty)}%`}` : "Stopped"], ["Link", now.link && `PCIe ${now.link}`, "gpu.bus.now"]],
      ]} />
    </>
  );
}
