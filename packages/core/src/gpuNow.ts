// A graphics card right now, as its page draws it: the few readings its drawing carries, and what keeps it from going
// faster. NVIDIA's driver says what that is (PerfCap). For AMD's and Intel's it's worked out, and only where the watts or
// the heat stand at their own limit.
import type { FigureId } from "./sheet/factIds";
import { limitOf } from "./sheet/sheet";
import type { SensorRow } from "./sheet/readings";
import type { UnitFacts } from "./sheet/model";

/** The place on the card that holds it back. */
export type HoldPlace = "chip" | "power" | "cooling";

export interface GpuNow {
  /** °C. The chip's, or its hot spot where that's all the driver gives (`spot`). */
  temp?: number;
  spot?: boolean;
  load?: number;
  mhz?: number;
  watts?: number;
  /** What the card may use, as it's set. */
  limit?: number;
  /** What its maker gives it to use, where the driver doesn't say how it's set. Nothing is held back by it. */
  rated?: number;
  /** Each fan's speed, rpm. */
  fans: number[];
  /** How hard the fans are driven, %. */
  duty?: number;
  /** Video memory in use, MB, and how busy it is, %. */
  used?: number;
  busy?: number;
  /** Watts through the slot, and through each plug. */
  slot?: number;
  plugs: { name: string; watts: number }[];
  /** "x16 1.1". */
  link?: string;
  /** What holds it back. Missing at rest, or when nothing does. `look`: it's worth fixing, where a power or voltage limit in a game is normal. */
  hold?: { place: HoldPlace; look?: boolean };
  /** How it is, in 2 to 5 words. Missing with nothing to go on. */
  says?: string;
}

/** Under this it's resting, whatever its driver gives as the reason. */
const REST = 10;
/** From here a limit is said to hold it back. Under it, there just isn't more work. */
const WORKS = 50;
/** How close to a limit counts as at it, where the driver doesn't say. */
const NEAR_WATTS = 0.97, NEAR_HEAT = 2;

/** The driver's words, the hardest limit first (GpuSensors.cs, PerfCap). */
const REASONS: [RegExp, HoldPlace, string, look?: true][] = [
  [/power brake/i, "power", "Slowed by the power supply", true],
  [/own hardware/i, "chip", "Slowed by its own hardware", true],
  [/temperature/i, "cooling", "Heat limited", true],
  [/power limit|board limit/i, "power", "Power limited"],
  [/voltage/i, "chip", "Voltage limited"],
  [/by an app/i, "chip", "Clock held by an app"],
  [/for the screens/i, "chip", "Clock held for the screens"],
  [/another card/i, "chip", "In step with another card"],
];

const whole = (n: number) => Math.round(n).toLocaleString("en-US");

/** `rows`: the card's sensors as its Sensors tab lists them. `limit`: where its heat holds it back, °C, when its sheet doesn't say. */
export function gpuNow(unit: UnitFacts | undefined, rows: readonly SensorRow[], o: { asleep?: boolean; limit?: number } = {}): GpuNow {
  const all = (id: string) => rows.filter((r) => (r.id === id || r.id.startsWith(`${id}:`)) && r.reading?.value != null);
  const one = (id: string) => all(id)[0]?.reading?.value ?? undefined;
  const limitAt = (id: FigureId) => limitOf(unit, id);
  if (o.asleep) return { fans: [], plugs: [], says: "Asleep" };

  const core = one("gpu.temp.core"), spot = one("gpu.temp.hotspot"), temp = core ?? spot;
  const load = one("gpu.load.core") ?? all("gpu.load.engines").find((r) => /^D3D 3D$/i.test(r.reading!.name))?.reading?.value ?? undefined;
  const watts = one("gpu.power.board") ?? one("gpu.power.whole"), limit = limitAt("gpu.limit.power"), rated = limit === undefined ? limitAt("gpu.limit.powerDefault") : undefined;
  const used = one("gpu.memory.used"), link = /x\d+ \d\.\d/.exec(rows.find((r) => r.id === "gpu.link")?.reading?.text ?? "")?.[0];
  const now: GpuNow = {
    temp, ...(core === undefined && spot !== undefined ? { spot: true } : {}), load, mhz: one("gpu.clock.core"), watts, limit, ...(rated === undefined ? {} : { rated }),
    fans: all("gpu.fan.rpm").map((r) => Math.round(r.reading!.value!)), duty: one("gpu.fan.duty"),
    used: used === undefined ? undefined : used * 1024, busy: one("gpu.load.controller"),
    slot: one("gpu.power.slot"), plugs: all("gpu.power.plug").map((r) => ({ name: r.reading!.name, watts: r.reading!.value! })), link,
  };
  if (load === undefined) return now;

  const reason = rows.find((r) => r.id === "gpu.perfcap")?.reading?.text;
  const heat = limitAt("gpu.limit.temp") ?? o.limit;
  const said = reason === undefined ? undefined : REASONS.find(([re]) => re.test(reason));
  const near = (): (typeof REASONS)[number] | undefined =>
    temp !== undefined && heat !== undefined && temp >= heat - NEAR_HEAT ? REASONS[2] : watts !== undefined && limit !== undefined && watts >= limit * NEAR_WATTS ? REASONS[3] : undefined;
  const why = reason === undefined ? near() : said;
  // Something wrong is said at any load. A card at rest has a reason too, and it means nothing.
  if (why && (load >= WORKS || (why[3] && load >= REST))) {
    const [, place, words, look] = why;
    const at = place === "power" && !look && watts !== undefined && limit !== undefined ? `, ${whole(watts)} of ${whole(limit)} W` : place === "cooling" && temp !== undefined ? `, ${Math.round(temp)}°C` : "";
    return { ...now, hold: { place, ...(look ? { look } : {}) }, says: `${words}${at}` };
  }
  return { ...now, says: load < REST ? "Resting" : load < WORKS ? `Light work, ${Math.round(load)}% load` : `Working, ${Math.round(load)}% load` };
}
