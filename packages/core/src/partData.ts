// What no part reports about itself: a graphics chip's die, transistors and process, a card's units, clocks and dates,
// a processor's code name, socket and power, and who a memory maker's code belongs to. The figures come from data/*.json,
// which tools/part-data/build.mjs makes from the sources each file lists. A figure no source gives is left out, never guessed.

import cardsJson from "./data/gpuCards.json";
import chipsJson from "./data/gpuChips.json";
import cpusJson from "./data/cpus.json";
import jedecJson from "./data/jedec.json";
import boardChipsJson from "./data/boardChips.json";
import steppingsJson from "./data/cpuSteppings.json";
import drivesJson from "./data/drives.json";
import { cpuKey, gpuKey } from "./partNames";

export type PartMaker = "nvidia" | "amd" | "intel";
/** One figure, or the lowest and highest a maker allows (laptop power and clocks). */
export type FigureSpan = number | [low: number, high: number];

export interface PartSource { name: string; url: string; licence: string; fetched: string }

export interface GpuChip {
  code: string;
  maker: PartMaker;
  architecture?: string;
  processNm?: number;
  /** The process by its maker's name, like "Samsung 8N". */
  process?: string;
  dieMm2?: number;
  /** In millions. */
  transistorsM?: number;
}

export interface GpuCard {
  /** The card, or several cards' names joined with " / " when the PC's own details don't settle which it is. */
  name: string;
  /** A code gpuChipOf knows. */
  chip: string;
  kind?: "desktop" | "laptop" | "workstation" | "integrated";
  /** The day it went on sale: "2020-10-29", or only as much as is known, like "2023-02" or "2022-Q2". */
  released?: string;
  /** The day the maker showed it, where that is known and was earlier. */
  announced?: string;
  shaders?: number;
  tmus?: number;
  rops?: number;
  rtCores?: number;
  aiCores?: number;
  baseMhz?: FigureSpan;
  /** AMD's "game clock", what it expects in games. Some cards publish this and no base clock. */
  gameMhz?: FigureSpan;
  boostMhz?: FigureSpan;
  memoryType?: string;
  busBits?: number;
  /** What each memory pin moves, in Gbit/s. */
  memoryGbps?: number;
  /** The memory's own clock, as GPU-Z shows it. */
  memoryMhz?: number;
  bandwidthGBs?: number;
  tdpW?: FigureSpan;
  /** PCIe version and lanes, like "4.0 x16". */
  pcie?: string;
}

export interface CpuPart {
  maker: PartMaker;
  /** Like "Coffee Lake-S Refresh". */
  codeName: string;
  socket?: string;
  processNm?: number;
  process?: string;
  /** Like "DDR4-2666". */
  memory?: string;
  pcieGen?: number;
  pcieLanes?: number;
  dieMm2?: number;
  /** In millions. */
  transistorsM?: number;
  /** A processor made of several dies has each one's size here, and no dieMm2. */
  dies?: { part: string; mm2: number; transistorsM?: number }[];
  baseMhz?: number;
  boostMhz?: number;
  /** Base power, the figure makers call TDP. */
  tdpW?: FigureSpan;
  maxTurboW?: number;
  /** The day it went on sale, or only as much as is known, like "2019-Q2". */
  released?: string;
}

type Spec = Omit<GpuCard, "memoryMhz" | "bandwidthGBs"> & { from?: number };
interface Group extends Omit<CpuPart, "baseMhz" | "boostMhz" | "tdpW" | "maxTurboW" | "released"> {
  cpuid?: { family: number; model?: number; steppings?: number[] }[];
  from: number;
}
type CpuRow = [group: number, base?: number | null, boost?: number | null, tdp?: FigureSpan | null, most?: number | null, released?: string | null];

const SPECS = cardsJson.specs as unknown as Spec[];
const CARDS = cardsJson.cards as Record<string, number | number[]>;
const CHIPS = chipsJson.chips as Record<string, Omit<GpuChip, "code"> & { from: number[] }>;
const GROUPS = cpusJson.groups as unknown as Group[];
const CPUS = cpusJson.cpus as unknown as Record<string, CpuRow>;
const MAKERS = jedecJson.makers as Record<string, string>;

/** Four screens' own notes, which the helper's self-test reads (helper/RigHelper/EdidVectors.cs). */
const EDID: PartSource = { name: "linuxhw/EDID", url: "https://github.com/linuxhw/EDID", licence: "CC BY 4.0, serial numbers taken out", fetched: "2026-12-24" };

/** Where the figures come from, for the credits the licences ask for. */
export const partSources = (): PartSource[] => {
  const all: PartSource[] = [chipsJson.source, cardsJson.source, cpusJson.source, jedecJson.source, boardChipsJson.source, steppingsJson.source, EDID, drivesJson.source.map((s) => ({ ...s, licence: "facts only" }))].flat();
  return [...new Map(all.map((s) => [s.url, s])).values()];
};

/** The fields every one of them agrees on. */
function shared<T extends object>(list: T[]): Partial<T> {
  const [first, ...rest] = list;
  return Object.fromEntries(Object.entries(first).filter(([k, v]) => rest.every((o) => JSON.stringify((o as Record<string, unknown>)[k]) === JSON.stringify(v)))) as Partial<T>;
}

/** How many bits a pin moves in each beat of the clock GPU-Z shows. */
export const PER_CLOCK: Record<string, number> = { GDDR5: 4, GDDR5X: 8, GDDR6: 8, GDDR6X: 16, GDDR7: 16 };

function card(list: Spec[]): GpuCard {
  const { from: _, ...same } = shared(list);
  const names = [...new Set(list.map((s) => s.name))];
  const { memoryGbps: rate, busBits: bus, memoryType: type } = same;
  return {
    ...same,
    name: names.join(" / "),
    chip: same.chip ?? list[0].chip,
    ...(rate && type ? { memoryMhz: Math.round((rate * 1000) / (PER_CLOCK[type] ?? 2)) } : {}),
    ...(rate && bus ? { bandwidthGBs: Math.round((rate * bus) / 0.8) / 10 } : {}),
  };
}

const hex = (id: number | string, digits: number) => (typeof id === "number" ? id.toString(16) : id.replace(/^0x/i, "")).toLowerCase().padStart(digits, "0");
const VENDOR: Record<string, PartMaker> = { "10de": "nvidia", "1002": "amd", "8086": "intel" };

/** The candidates a card's name fits. Laptop cards are often named without saying so, and thin ones always say Max-Q. */
function byName(list: Spec[], name: string): Spec[] {
  const key = gpuKey(name);
  const bare = (k: string) => k.replace(/ (laptop|max-q)$/, "").replace(/ \d+gb$/, "");
  const exact = list.filter((s) => gpuKey(s.name) === key);
  if (exact.length) return exact;
  const near = list.filter((s) => bare(gpuKey(s.name)) === bare(key));
  return near.filter((s) => /max-q$/.test(gpuKey(s.name)) === /max-q$/.test(key));
}

/**
 * What is published about a graphics card, by its PCI ids. Some ids cover several cards: the revision or the name Windows
 * shows settles which, and memoryType splits the few cards sold with two kinds of memory. What stays unsettled is left
 * out, so every figure returned is right for the card. undefined when nothing is known of it.
 */
export function gpuCardOf(q: { vendor?: number | string | null; device?: number | string | null; revision?: number | string | null; name?: string | null; memoryType?: string | null }): GpuCard | undefined {
  const vendor = q.vendor == null ? undefined : hex(q.vendor, 4);
  const id = vendor && q.device != null ? `${vendor}:${hex(q.device, 4)}` : undefined;
  const at = id && ((q.revision != null ? CARDS[`${id}:${hex(q.revision, 2)}`] : undefined) ?? CARDS[id]);
  const known = at === undefined || at === "" ? [] : [at].flat().map((i) => SPECS[i]);
  let list = known;
  if (q.name) {
    const named = byName(known, q.name);
    if (named.length) list = named;
    // An id the lists don't have, or a card pci.ids leaves out of its id: the name alone, among the same maker's chips.
    else if (known.length !== 1) {
      const chips = new Set(known.map((s) => s.chip));
      const maker = vendor && VENDOR[vendor];
      const found = byName(SPECS.filter((s) => (chips.size ? chips.has(s.chip) : !maker || CHIPS[s.chip].maker === maker)), q.name);
      if (found.length) list = found;
    }
  }
  const type = q.memoryType?.toUpperCase();
  if (type && list.some((s) => s.memoryType === type)) list = list.filter((s) => s.memoryType === type);
  return list.length ? card(list) : undefined;
}

/** A graphics chip by its code, like "GA104" or "Navi 22". Marks after it, like "GA104-300-A1", don't matter. */
export function gpuChipOf(code: string): GpuChip | undefined {
  const plain = code.trim();
  const at = Object.hasOwn(CHIPS, plain) ? plain : Object.keys(CHIPS).find((c) => c.toLowerCase() === plain.toLowerCase()) ?? /^[A-Z]{2}\d{3}/.exec(plain.toUpperCase())?.[0];
  if (!at || !Object.hasOwn(CHIPS, at)) return undefined;
  const { from: _, ...chip } = CHIPS[at];
  return { code: at, ...chip };
}

/** The most shaders any known card has on a chip, and one card that has them. */
export function fullestOn(chip: string): { shaders: number; name: string } | undefined {
  const all = SPECS.filter((s) => s.chip === chip && s.shaders).sort((a, b) => b.shaders! - a.shaders!);
  return all[0] && { shaders: all[0].shaders!, name: all[0].name };
}

const cpuGroup = (g: Group) => { const { cpuid: _, from: __, ...rest } = g; return rest; };

/**
 * What is published about a processor, by the name it gives itself. One the list doesn't have still gets its code name,
 * socket and process when its family, model and stepping settle them.
 */
export function cpuOf(q: { name?: string | null; family?: number | null; model?: number | null; stepping?: number | null }): CpuPart | undefined {
  const key = q.name ? cpuKey(q.name) : "";
  if (key && Object.hasOwn(CPUS, key)) {
    const [group, base, boost, tdp, most, released] = CPUS[key];
    return {
      ...cpuGroup(GROUPS[group]),
      ...(base ? { baseMhz: base } : {}), ...(boost ? { boostMhz: boost } : {}), ...(tdp ? { tdpW: tdp } : {}),
      ...(most ? { maxTurboW: most } : {}), ...(released ? { released } : {}),
    };
  }
  if (q.family == null || q.model == null) return undefined;
  const maker: PartMaker | undefined = /intel/i.test(q.name ?? "") ? "intel" : /amd|ryzen|athlon/i.test(q.name ?? "") ? "amd" : undefined;
  const fits = GROUPS.filter((g) => (!maker || g.maker === maker) && g.cpuid?.some((c) => c.family === q.family && c.model === q.model && (q.stepping == null || !c.steppings || c.steppings.includes(q.stepping))));
  if (!fits.length) return undefined;
  const same = shared(fits.map(cpuGroup));
  // "Coffee Lake-S" and "Coffee Lake-H" are both Coffee Lake.
  const family = [...new Set(fits.map((g) => g.codeName.replace(/-[A-Z]+\d*( Refresh)?$/, "")))];
  const codeName = same.codeName ?? (family.length === 1 ? family[0] : undefined);
  // Only the facts of the family: a die or a memory speed belongs to one processor in it.
  const { dieMm2: _, transistorsM: __, dies: ___, ...rest } = same;
  return codeName ? { ...rest, maker: fits[0].maker, codeName } : undefined;
}

/** The maker behind a JEDEC code as a memory stick stores it: the bank's byte, then the maker's, like "80AD" or "04CD". */
export function jedecMaker(code: string): string | undefined {
  const c = code.trim().replace(/^0x/i, "").toUpperCase().slice(0, 4);
  return Object.hasOwn(MAKERS, c) ? MAKERS[c] : undefined;
}
