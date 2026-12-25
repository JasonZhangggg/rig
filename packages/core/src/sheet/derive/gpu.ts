// A graphics chip's published figures, and the ones worked out from what its driver says. The driver's own figure is
// always used first: a card maker may clock its card higher than the chip's maker does.
import { mhzDigits } from "../../units";
import { cardMakers, resolveBuild } from "../../build";
import { fullestOn, gpuCardOf, gpuChipOf, PER_CLOCK, type FigureSpan, type GpuCard } from "../../partData";
import type { Derive } from "../derive";
import { isNoValue, type FactValue, type NoValue, type UnitFacts } from "../model";
import { gpuL2, gpuL3 } from "./gpuCaches";

const read = (u: UnitFacts, id: string): FactValue | undefined => { const v = u.facts[id]; return v === undefined || isNoValue(v) ? undefined : v; };
const num = (u: UnitFacts, id: string) => { const v = read(u, id); return typeof v === "number" ? v : undefined; };
const str = (u: UnitFacts, id: string) => { const v = read(u, id); return typeof v === "string" ? v : undefined; };
/** Why a figure that others are worked out from is missing, which is why they are too. */
const because = (u: UnitFacts, id: string): NoValue | undefined => { const v = u.facts[id]; return isNoValue(v) ? v : undefined; };

/** "10DE 2484 - 10DE 146B", as the helper writes it. */
function ids(u: UnitFacts) {
  const m = /^([0-9A-F]{4}) ([0-9A-F]{4})(?: - ([0-9A-F]{4}) ([0-9A-F]{4}))?$/.exec(str(u, "gpu.ids") ?? "");
  return m ? { vendor: m[1].toLowerCase(), device: m[2].toLowerCase(), subVendor: m[3]?.toLowerCase(), sub: m[4]?.toLowerCase() } : undefined;
}

/** What is published about the card. */
export function gpuCard(u: UnitFacts): GpuCard | undefined {
  const id = ids(u);
  return id && gpuCardOf({ vendor: id.vendor, device: id.device, revision: str(u, "gpu.revision"), name: u.name, memoryType: str(u, "gpu.memory.type") });
}
export const gpuChipFacts = (u: UnitFacts) => { const c = gpuCard(u); return c && gpuChipOf(c.chip); };

/** Whether the chip is inside the processor: the helper says so by giving it no slot, and the published list by its kind. */
export const builtIn = (u: UnitFacts) => because(u, "gpu.bus.card")?.say?.includes("inside the processor") || gpuCard(u)?.kind === "integrated";

const one = (v: FigureSpan | undefined) => (typeof v === "number" ? v : undefined);
/** A figure laptop makers choose from a span says the span. */
const spanned = (v: FigureSpan | undefined, unit: "MHz" | "W"): number | NoValue | undefined =>
  Array.isArray(v) ? { why: "nofigure", say: `${mhzDigits(v[0])} to ${mhzDigits(v[1])} ${unit}, as the laptop's maker chose` } : v;

const listed = <K extends keyof GpuCard>(key: K) => (u: UnitFacts) => gpuCard(u)?.[key] as FactValue | undefined;
const chip = (key: "architecture" | "process" | "processNm" | "dieMm2" | "transistorsM") => (u: UnitFacts) => gpuChipFacts(u)?.[key];

const shaders = (u: UnitFacts) => num(u, "gpu.shaders") ?? gpuCard(u)?.shaders;
const boost = (u: UnitFacts) => num(u, "gpu.clock.boost") ?? one(gpuCard(u)?.boostMhz);
const memoryType = (u: UnitFacts) => str(u, "gpu.memory.type") ?? gpuCard(u)?.memoryType;
const rate = (u: UnitFacts) => parseFloat(str(u, "gpu.memory.rate") ?? "") || gpuCard(u)?.memoryGbps;
const busBits = (u: UnitFacts) => parseInt(str(u, "gpu.memory.bus") ?? "", 10) || gpuCard(u)?.busBits;

const digits = (n: number, d = 1) => n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const mhz = (n: number) => `${mhzDigits(n)} MHz`;
const signed = (n: number) => `${n > 0 ? "+" : "-"}${mhzDigits(Math.abs(n))}`;

/** The memory's own clock, as GPU-Z shows it. Kinds of memory differ in how many bits a pin moves each beat. */
function memoryClock(u: UnitFacts, gbps: number | undefined): number | undefined {
  const type = memoryType(u);
  return gbps && type && !builtIn(u) ? Math.round((gbps * 1000) / (PER_CLOCK[type] ?? 2)) : undefined;
}
/**
 * What a memory clock sensor reads, as the memory's own clock. NVIDIA's driver counts half of what each pin moves
 * (405 at rest where GPU-Z says 101), so it's brought to the clock the sheet and GPU-Z use.
 */
export function memoryClockNow(u: UnitFacts, mhz: number): number {
  const per = PER_CLOCK[memoryType(u) ?? ""];
  return ids(u)?.vendor === "10de" && per ? mhz / (per / 2) : mhz;
}
/** The memory clock the card came with: the published one, unless it's within a rounding of what it runs at. */
function memoryDefault(u: UnitFacts): number | undefined {
  const now = memoryClock(u, rate(u)), usual = memoryClock(u, gpuCard(u)?.memoryGbps);
  return now && usual && Math.abs(now - usual) / usual < 0.01 ? now : usual;
}

/** Shaders in one compute unit, where every chip of the family has the same. */
function perUnit(u: UnitFacts): number | undefined {
  const arch = str(u, "gpu.arch") ?? gpuChipFacts(u)?.architecture ?? "";
  return arch === "Kepler" ? 192 : /^(Maxwell|Pascal|Volta|Turing|Ampere|Ada|Blackwell)/.test(arch) ? 128 : /^(GCN|RDNA)/.test(arch) ? 64 : /^Xe(\d|-HPG|-LPG)/.test(arch) ? 128 : undefined;
}

/**
 * How many of its chip's blocks (compute units) a card has, against the most any card has on that chip. Which blocks a
 * maker switched off isn't published, and whether the fullest card uses all of the chip isn't either, so this says no more.
 */
export function chipBlocks(u: UnitFacts): { on: number; most: number; name: string; chip: string } | undefined {
  const n = shaders(u), each = perUnit(u), chip = gpuCard(u)?.chip, full = chip ? fullestOn(chip) : undefined;
  if (!n || !each || !chip || !full || n % each || full.shaders % each || full.shaders < n) return undefined;
  return { on: n / each, most: full.shaders / each, name: full.name, chip };
}

function overclock(u: UnitFacts): FactValue | NoValue | undefined {
  const usual = num(u, "gpu.clock.defaultBoost"), now = num(u, "gpu.clock.boost");
  if (!usual || !now) return because(u, "gpu.clock.defaultBoost");
  const core = Math.round(now - usual);
  const memory = Math.round((memoryClock(u, rate(u)) ?? 0) - (memoryDefault(u) ?? memoryClock(u, rate(u)) ?? 0));
  const said = [core && `GPU ${signed(core)} MHz`, // The driver gives no default for the memory, so this is against the model's published clock.
    memory && `memory ${signed(memory)} MHz against its model's`].filter(Boolean).join(", ");
  return said ? said[0].toUpperCase() + said.slice(1) : "None: it runs at the clocks it came with";
}

/** The families whose chips can have their whole memory reached at once: NVIDIA's from the RTX 30 series (nvidia.com, "GeForce RTX 30 Series Performance Accelerates With Resizable BAR Support"), AMD's from the RX 5000 series (Adrenalin 21.9.1), and Intel's Arc cards. */
const REBAR = /^(Ampere|Ada|Blackwell|RDNA|Xe\d?-HPG)/;
function rebarHardware(u: UnitFacts): boolean | undefined {
  // It's on, so the card can, whatever its family.
  if (read(u, "gpu.rebar.on") === true) return true;
  const arch = str(u, "gpu.arch") ?? gpuChipFacts(u)?.architecture;
  return arch && !builtIn(u) ? REBAR.test(arch) : undefined;
}
export const canRebar = (u: UnitFacts) => (typeof read(u, "gpu.rebar.hardware") === "boolean" ? (read(u, "gpu.rebar.hardware") as boolean) : rebarHardware(u));

/** NVIDIA added it in 465.89 (March 2021). AMD's came with the RX 6000 cards, and with 21.9.1 (September 2021) for the RX 5000. */
export function rebarDriver(u: UnitFacts): boolean | undefined {
  const vendor = ids(u)?.vendor, version = str(u, "gpu.driver.version") ?? "", date = str(u, "gpu.driver.date");
  if (/basic driver/.test(version)) return false;
  if (vendor === "10de") return /^\d{3}\.\d\d$/.test(version) ? parseFloat(version) >= 465.89 : undefined;
  if (vendor === "1002") return date ? date >= (/^RDNA$/.test(gpuChipFacts(u)?.architecture ?? "") ? "2021-09-01" : "2020-11-01") : undefined;
  return vendor === "8086" ? canRebar(u) : undefined;
}

/** Whether the board's setup has it on. Nothing says so directly: it shows as the card's window having grown. */
export function rebarBios(u: UnitFacts): boolean | NoValue | undefined {
  const on = read(u, "gpu.rebar.on");
  if (typeof on !== "boolean") return because(u, "gpu.rebar.on");
  if (on) return true;
  return canRebar(u) && rebarDriver(u) !== false ? false : { why: "unsupported", say: "Can't be told with this card and driver" };
}

function powerRange(u: UnitFacts): string | NoValue | undefined {
  const usual = num(u, "gpu.limit.powerDefault"), low = num(u, "gpu.limit.powerMin"), high = num(u, "gpu.limit.powerMax");
  if (!usual || !low || !high) return because(u, "gpu.limit.powerMax");
  const step = (w: number) => { const p = Math.round((w / usual - 1) * 100); return `${p > 0 ? "+" : ""}${p}%`; };
  return high === low ? "Fixed" : `${step(low)} to ${step(high)}`;
}

/** Card makers beyond the ones Rig draws, by their PCI ids (pci.ids, BSD-3-Clause, 2026-12-24). */
const moreMakers: Record<string, string> = {
  "1025": "Acer", "1028": "Dell", "103c": "HP", "17aa": "Lenovo", "1b4c": "GALAX / KFA2", "7377": "Colorful", "107d": "Leadtek", "1a58": "Razer", "1558": "Clevo", "144d": "Samsung",
  "104d": "Sony", "1179": "Toshiba", "1414": "Microsoft", "1854": "LG", "196d": "Club 3D", "106b": "Apple", "1d05": "Tongfang", "1a03": "ASPEED", "15ad": "VMware",
};

export const gpuDerived: Derive = {
  "gpu.model": (u) => {
    if (builtIn(u)) return { why: "unsupported", say: "Built into the processor" };
    const id = ids(u);
    const g = id && resolveBuild({ gpu: { name: u.name, subsysVendor: id.subVendor, subsysId: id.sub } }).gpu;
    return g?.source === "detected" ? `${g.model}${g.likely ? " (likely)" : ""}` : { why: "nofigure", say: "Its maker's id doesn't settle which one it is" };
  },
  "gpu.maker": (u) => {
    const v = ids(u)?.subVendor;
    if (!v) return { why: "unsupported", say: "The card doesn't say" };
    return cardMakers[v] ?? moreMakers[v] ?? `Unknown (${v.toUpperCase()})`;
  },
  "gpu.code": (u) => gpuCard(u)?.chip,
  "gpu.arch": chip("architecture"),
  "gpu.process": chip("processNm"),
  "gpu.fab": chip("process"),
  "gpu.die": (u) => gpuChipFacts(u)?.dieMm2 ?? (builtIn(u) ? { why: "unsupported", say: "Part of the processor's own chip" } : undefined),
  "gpu.transistors": (u) => gpuChipFacts(u)?.transistorsM ?? (builtIn(u) ? { why: "unsupported", say: "Part of the processor's own chip" } : undefined),
  "gpu.released": listed("released"),
  "gpu.announced": listed("announced"),

  "gpu.shaders": listed("shaders"),
  "gpu.tmus": listed("tmus"),
  "gpu.rops": listed("rops"),
  "gpu.computeUnits": (u) => { const n = shaders(u), each = perUnit(u); return n && each && n % each === 0 ? n / each : undefined; },
  "gpu.rtCores": listed("rtCores"),
  "gpu.aiCores": listed("aiCores"),
  "gpu.pixelRate": (u) => { const n = num(u, "gpu.rops") ?? gpuCard(u)?.rops, c = boost(u); return n && c ? `${digits((n * c) / 1000)} GPixel/s` : because(u, "gpu.clock.boost"); },
  "gpu.texelRate": (u) => { const n = num(u, "gpu.tmus") ?? gpuCard(u)?.tmus, c = boost(u); return n && c ? `${digits((n * c) / 1000)} GTexel/s` : because(u, "gpu.clock.boost"); },
  "gpu.flops": (u) => { const n = shaders(u), c = boost(u); return n && c ? `${digits((n * 2 * c) / 1e6, 2)} TFLOPS` : because(u, "gpu.clock.boost"); },
  "gpu.l2": (u) => { const c = gpuCard(u); return c && gpuL2(c); },
  "gpu.l3": (u) => {
    const c = gpuCard(u), arch = gpuChipFacts(u)?.architecture;
    return (c && gpuL3(c)) ?? (arch && !/^RDNA [234]/.test(arch) ? { why: "unsupported", say: "This chip has none" } : undefined);
  },

  "gpu.memory.type": listed("memoryType"),
  "gpu.memory.bus": (u) => { const b = gpuCard(u)?.busBits; return b ? `${b} bit` : undefined; },
  "gpu.memory.rate": (u) => { const g = gpuCard(u)?.memoryGbps; return g ? `${g} Gbps` : undefined; },
  "gpu.memory.bandwidth": (u) => { const g = rate(u), b = busBits(u); return g && b ? (g * b) / 8 : because(u, "gpu.memory.rate"); },

  "gpu.bus.interface": (u) => {
    const card = str(u, "gpu.bus.card"), here = str(u, "gpu.bus.reach");
    return !card ? because(u, "gpu.bus.card") : !here || here === card ? card : `${card} at ${here.replace(/^PCIe /, "")}`;
  },

  "gpu.clock.base": (u) => spanned(gpuCard(u)?.baseMhz, "MHz"),
  "gpu.clock.boost": (u) => spanned(gpuCard(u)?.boostMhz, "MHz"),
  "gpu.clock.game": (u) => spanned(gpuCard(u)?.gameMhz, "MHz") ?? (ids(u)?.vendor === "10de" ? { why: "unsupported", say: "NVIDIA doesn't give one" } : undefined),
  "gpu.clock.memory": (u) => memoryClock(u, rate(u)) ?? because(u, "gpu.memory.rate"),
  "gpu.clock.defaultMemory": (u) => memoryDefault(u) ?? because(u, "gpu.memory.rate"),
  "gpu.clock.overclock": overclock,
  "gpu.clock.rated": (u) => {
    const c = gpuCard(u), t = (v: FigureSpan | undefined, what: string) => v && `${Array.isArray(v) ? `${mhzDigits(v[0])} to ${mhz(v[1])}` : mhz(v)} ${what}`;
    return [t(c?.baseMhz, "base"), t(c?.gameMhz, "in games"), t(c?.boostMhz, "boost")].filter(Boolean).join(", ") || undefined;
  },

  "gpu.limit.powerDefault": (u) => spanned(gpuCard(u)?.tdpW, "W"),
  "gpu.limit.powerRange": powerRange,

  "gpu.rebar.hardware": rebarHardware,
  "gpu.rebar.bios": rebarBios,
  "gpu.rebar.driver": (u) => rebarDriver(u) ?? because(u, "gpu.rebar.on"),
};
