// The graphics card as it runs now, for its close-up: its three temperatures, each read against its own limit, its fans,
// what it draws against what its plugs and slot can give, and the speed of its link to the board.
import type { PciLink, Reading } from "./model";
import type { GpuPlug, PlugKind } from "./gpuPorts";
import { keyReadings } from "./sensors";
import { genText } from "./sheet/lanes";
import { HOT_SPOT_MARGIN, VRAM_SLOWS, VRAM_WARM } from "./diagnose";
import { hotFrom, hotSpotLimit } from "./limits";

export interface CardTemp {
  key: "core" | "hotspot" | "memory";
  label: string;
  short: string;
  /** °C now. */
  temp: number;
  /** °C where it's as hot as it should get. */
  limit: number;
  /** °C it counts as hot from: where Rig's own checks warn. Past the limit when that's only a guess, and Infinity with no limit. */
  hot: number;
}

export interface CardLive {
  temps: CardTemp[];
  /** Each fan's speed now, rpm, in the card's order. Empty when the card reports none. */
  fans: number[];
  /** Watts drawn now, and what the plugs and the slot can give together when Rig knows the plugs. */
  power?: { watts: number; limit?: number; plugs: string[] };
  /** The link to the board now. slow: on fewer lanes than the card can use. */
  link?: { words: string; slow: boolean; says?: string };
}

/** What each plug can give, by the PCIe and 12V-2x6 specs. The slot adds 75 W. NVIDIA's 12-pin gives what its adapter's 8-pin cables give, which Rig can't see. */
export const plugWatts: Partial<Record<PlugKind, number>> = { "6-pin": 75, "8-pin": 150, "16-pin": 600 };
export const SLOT_WATTS = 75;

const temps: { key: CardTemp["key"]; reading: string; short: string; limit: number }[] = [
  { key: "core", reading: "Core", short: "Core", limit: 90 },
  { key: "hotspot", reading: "Hot spot", short: "Hot spot", limit: 110 },
  { key: "memory", reading: "Video memory", short: "Memory", limit: VRAM_SLOWS },
];

const genName = (g?: number) => (g ? `PCIe ${genText(g)} ` : "");

/**
 * The card's live view now. coreLimit is the card's limit, coreGuess when that's only usual for cards like it. maker: who made the chip, for its hot spot's limit. plugs: the card's power plugs, for its
 * limit. link: what Windows says about the link, from newer helpers.
 */
export function cardLive(readings: readonly Reading[], o: { coreLimit?: number; coreGuess?: boolean; maker?: string; plugs?: GpuPlug[]; link?: PciLink } = {}): CardLive {
  const read = keyReadings("gpu", readings);
  const lineOf = (s: (typeof temps)[number]) => {
    if (s.key === "memory") return { limit: s.limit, hot: VRAM_WARM };
    if (s.key === "hotspot") { const limit = o.maker ? hotSpotLimit(o.maker.toLowerCase()) : s.limit; return { limit, hot: limit - HOT_SPOT_MARGIN }; }
    return { limit: o.coreLimit ?? s.limit, hot: hotFrom(o.coreLimit, o.coreGuess) };
  };
  const t = temps.flatMap((s): CardTemp[] => {
    const r = read.find((k) => k.label === s.reading);
    if (!r) return [];
    return [{ key: s.key, label: s.reading === "Core" ? "Core" : s.reading, short: s.short, temp: Math.round(r.value), ...lineOf(s) }];
  });
  const fans = readings.filter((r) => r.part === "gpu" && r.type === "fan" && r.value != null).map((r) => Math.round(r.value!));
  const w = read.find((k) => k.label === "Power");
  const plugs = o.plugs ?? [];
  const power = w ? { watts: Math.round(w.value), ...(plugs.length && plugs.every((p) => plugWatts[p.kind]) ? { limit: plugs.reduce((n, p) => n + plugWatts[p.kind]!, SLOT_WATTS) } : {}), plugs: plugs.map((p) => p.id) } : undefined;
  let link: CardLive["link"];
  const l = o.link;
  if (l && l.lanes > 0) {
    const slow = l.lanes < l.maxLanes;
    const words = `${genName(l.gen)}x${l.lanes}`;
    link = slow
      ? { words, slow, says: `It can use ${l.maxLanes} lanes but runs on ${l.lanes}, usual in a lower slot or one that shares lanes with an M.2 drive.` }
      : { words, slow, says: l.gen && l.maxGen && l.gen < l.maxGen ? `On all ${l.lanes} lanes. Cards slow the link while idle to save power, up to ${genName(l.maxGen).trim()} under load.` : `On all ${l.lanes} lanes, its full speed.` };
  }
  return { temps: t, fans, ...(power ? { power } : {}), ...(link ? { link } : {}) };
}
