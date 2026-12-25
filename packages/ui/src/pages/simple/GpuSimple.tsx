// The graphics card, simply: how warm it runs against its limit, how hard it works, and what keeps it from more.
import { useMemo } from "react";
import { builtIn, formatTemp, gpuOverclock, mhzDigits, rebarAdvice, type GpuNow, type SensorRow } from "@rig/core";
import { useFact, useFigure, type SheetProps } from "../../components/sheet";
import { useApp, useTempUnit } from "../../state";
import { lastOnly } from "../../heatWords";
import { RebarSheet, STATE_WORDS } from "../gpu/RebarSheet";
import { useGpuNow } from "../gpu/useGpuNow";
import { BigChart } from "./BigChart";
import { Figs, Lists, Stock, useSeries } from "./pieces";

const one = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const BY: [RegExp, string][] = [[/power supply/, "Power supply"], [/^Power/, "Power limit"], [/^Heat/, "Heat"], [/^Voltage/, "Voltage limit"], [/an app/, "An app"], [/screens/, "The screens"], [/own hardware/, "Its hardware"], [/another card/, "Another card"]];
function heldBy(now: GpuNow, rows: readonly SensorRow[]): string | undefined {
  if (now.hold) return BY.find(([re]) => re.test(now.says ?? ""))?.[1];
  // Any other word is a reason Rig has no name for, and without one there's only what it can't tell.
  return now.load !== undefined && /^(none|idle)$/i.test(rows.find((r) => r.id === "gpu.perfcap")?.reading?.text ?? "") ? "Nothing" : undefined;
}

export function GpuSimple({ part, unit, main = true }: SheetProps) {
  const { pc } = useApp(), degrees = useTempUnit(), { now, rows } = useGpuNow(part, unit, main);
  const board = pc.parts?.motherboard?.name, processor = pc.parts?.cpu?.name, advice = useMemo(() => rebarAdvice(unit, board, processor), [unit, board, processor]);
  const at = (id: string) => rows.find((r) => !r.under && (r.id === id || r.id.startsWith(`${id}:`)) && r.reading?.value != null);
  const target = useFigure("gpu.limit.temp").num, most = useFigure("gpu.limit.tempMax").num, boost = useFigure("gpu.clock.boost").num;
  const over = useMemo(() => gpuOverclock(unit), [unit]);
  const size = useFact("gpu.memory.size").num, type = useFigure("gpu.memory.type").text, bits = useFigure("gpu.memory.bus").text;
  const driver = useFact("gpu.driver.version").text, date = useFact("gpu.driver.date").text, screens = useFact("gpu.outputs").text;
  const warm = (c: number) => (degrees === "f" ? c * 1.8 + 32 : c), mark = degrees === "f" ? "°F" : "°C", temp = (c: number) => formatTemp(c, degrees, { mark: "none" });
  const temps = useSeries(at("gpu.temp.core") ?? at("gpu.temp.hotspot"), warm), loads = useSeries(at("gpu.load.core") ?? rows.find((r) => r.id.startsWith("gpu.load.engines") && /^D3D 3D$/i.test(r.reading?.name ?? "")));
  const spot = at("gpu.temp.hotspot")?.reading?.value ?? undefined;
  // AMD's limit is its hot spot's, so the cooler reading beside it isn't held against that.
  const limit = spot !== undefined && !now.spot && /\b(AMD|Radeon)\b/i.test(unit.name) ? undefined : target;
  const fast = Math.max(0, ...now.fans), title = now.spot ? "Hot spot" : "Temperature", last = lastOnly(pc), by = heldBy(now, rows);
  const spare = limit !== undefined && now.temp !== undefined ? Math.round(warm(limit)) - Math.round(warm(now.temp)) : 0;
  return (
    <>
      <Figs label={last ? "At the last reading" : "Now"} of={[
        now.temp !== undefined && { name: title, value: temp(now.temp), unit: mark, look: now.hold?.place === "cooling", under: limit !== undefined ? `limit ${temp(limit)}${mark}` : !now.spot && spot !== undefined && `${temp(spot)}${mark} hot spot` },
        now.load !== undefined && { name: "Usage", value: Math.round(now.load), unit: "%" },
        now.mhz !== undefined && { name: "Clock", value: mhzDigits(now.mhz), unit: "MHz", under: over ? <>boost <Stock was={mhzDigits(over.stock)} />{mhzDigits(over.set)} MHz</> : boost ? `rated ${mhzDigits(boost)} MHz` : undefined },
        now.watts !== undefined && { name: "Power", value: Math.round(now.watts), unit: "W", under: now.limit !== undefined ? `limit ${Math.round(now.limit)} W` : now.rated !== undefined && `${Math.round(now.rated)} W rated` },
        !!by && { name: "Held back by", value: by, look: now.hold?.look },
      ]} />
      {now.temp !== undefined && temps ? (
        <BigChart title={title} unit={mark} points={temps} now={warm(now.temp)} say={(v) => String(Math.round(v))} least={warm(40) - warm(0)} ticks={6}
          levels={[...(most !== undefined && most !== limit ? [{ at: warm(most), words: "most it's made for" }] : []), ...(limit !== undefined ? [{ at: warm(limit), words: "limit" }] : [])]}
          gap={spare > 0 ? { to: warm(limit!), fig: `${spare}${mark}`, words: "to spare" } : undefined} />
      ) : now.load !== undefined && loads && <BigChart title="Usage" unit="%" points={loads} now={now.load} say={(v) => String(Math.round(v))} from={0} to={100} fill />}
      <Lists label="More about the card" of={[
        [
          ["Memory in use", now.used === undefined ? undefined : `${one(now.used / 1024)}${size && size >= 1000 ? ` of ${Math.round(size / 1024)}` : ""} GB`],
          !now.spot && ["Hot spot", spot === undefined ? undefined : `${temp(spot)}${mark}`],
          [now.fans.length > 1 ? "Fans" : "Fan", !now.fans.length ? undefined : fast ? `${fast.toLocaleString("en-US")} rpm${now.duty === undefined ? "" : `, ${Math.round(now.duty)}%`}` : "Stopped"],
          !builtIn(unit) && ["Resizable BAR", advice.state === "unknown" ? undefined : STATE_WORDS[advice.state], "gpu.rebar.on", advice.state === "off" && !advice.unlisted],
        ],
        [
          ["Driver", driver && `${driver}${date ? `, ${date}` : ""}`, "gpu.driver.version"],
          ["Link now", now.link && `PCIe ${now.link}`, "gpu.bus.now"],
          ["Memory type", type && `${type}${bits ? `, ${bits}` : ""}`, "gpu.memory.type"],
          ["Screens", screens, "gpu.outputs"],
        ],
      ]} />
      <RebarSheet advice={advice} />
    </>
  );
}
