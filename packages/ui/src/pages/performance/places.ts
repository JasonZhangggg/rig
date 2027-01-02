// What Performance's list down the side holds: each part this PC has readings for, a drive each, with what it reads now and
// the sensor its small line is drawn from.
import { batteryWord, factOf, formatTemp, graphicsWord, rateText, sensorDisk, shortDriveName, unitReadings, unitsOf, type Part, type PC, type Reading, type TempUnit, type UnitFacts } from "@rig/core";
import { briefName } from "../drives/StorageMap";

export interface Place {
  /** What follows the slash in its address: "cpu", "drive-0". */
  id: string;
  name: string;
  /** What it reads now: "61%, 63°C". */
  line: string;
  /** The part it is on My PC, a key of PC.parts, and as readings over time are filed. */
  part: string;
  filed: string;
  /** The one drive it's about, and its full name. */
  drive?: UnitFacts;
  model?: string;
  /** The sensor behind its small line, and where that line's scale ends. */
  lead?: Reading;
  /** `least`: it has no most, so its scale is as high as its last five minutes went, and at least this. */
  top?: number;
  least?: number;
  /** Rig keeps nothing of it from before. */
  nowOnly?: true;
}

const pct = (v: number | null | undefined) => (v == null ? "" : `${Math.round(v)}%`);
const both = (...words: string[]) => words.filter(Boolean).join(", ");

/** The places older links name otherwise: a laptop's board, storage by its page's name. */
const ALIAS: Record<string, string> = { board: "motherboard", storage: "ssd" };

/** The place an address or a link names, where this PC has it. "ssd" is the drive Windows starts from. */
export function placeFor(places: readonly Place[], id: string | null | undefined): Place | undefined {
  if (!id) return undefined;
  const want = ALIAS[id] ?? id;
  // A drive's own address before the helper has named the drives is Storage's.
  return places.find((p) => p.id === want) ?? (want === "ssd" ? places.find((p) => p.drive?.main) ?? places.find((p) => p.part === "ssd") : want.startsWith("drive-") ? places.find((p) => p.id === "ssd") : undefined);
}

/** Graphics built into the processor, with no card, and the network aren't among the PC's parts, so they get one here. */
export const partOfPlace = (pc: Pick<PC, "parts" | "units">, p: Place): Part =>
  pc.parts?.[p.part] ?? { name: (p.part === "network" ? p.lead?.unit : unitsOf(pc.units, "gpu")[0]?.name) || p.name, type: p.name, modelSource: "generic", specs: [], manual: [] };

/** The part or drive an address names when Rig gets no readings from it, by its own name. */
export function silentName(pc: Pick<PC, "parts" | "units" | "drives">, id: string): string | undefined {
  const want = ALIAS[id] ?? id, disk = /^drive-(.+)$/.exec(want)?.[1];
  if (disk) return pc.drives?.find((d) => String(d.disk) === disk)?.model ?? unitsOf(pc.units, "ssd").find((u) => u.id === disk)?.name;
  return want === "ssd" ? pc.parts?.ssd?.name : (pc.parts?.[want] ?? (want === "motherboard" ? pc.parts?.board : undefined))?.name;
}

export function placesOf(pc: Pick<PC, "kind" | "parts" | "units" | "readings" | "otherReadings" | "drives" | "battery">, degrees: TempUnit): Place[] {
  const rs = (pc.readings ?? []).filter((r) => r.value != null), of = (part: string) => rs.filter((r) => r.part === part), parts = pc.parts ?? {};
  const first = (list: Reading[], type: Reading["type"], name: RegExp) => list.find((r) => r.type === type && name.test(r.name));
  const heat = (c: number | null | undefined) => (c == null ? "" : formatTemp(c, degrees));
  const out: Place[] = [];

  if (parts.cpu) { const lead = first(of("cpu"), "load", /total/i); out.push({ id: "cpu", part: "cpu", filed: "cpu", name: "Processor", line: both(pct(lead?.value ?? parts.cpu.load), heat(parts.cpu.temp)), lead, top: 100 }); }
  const chip = [...of("gpu"), ...(parts.gpu ? [] : (pc.otherReadings ?? []).filter((r) => r.value != null))];
  if (parts.gpu || chip.length) {
    const lead = first(chip, "load", /^GPU Core$/i) ?? first(chip, "load", /^D3D 3D$/i), temp = parts.gpu ? parts.gpu.temp : first(chip, "temperature", /^GPU/i)?.value;
    out.push({ id: "gpu", part: "gpu", filed: "gpu", name: graphicsWord(pc.kind), line: parts.gpu?.asleep ? "Asleep" : both(pct(lead?.value ?? parts.gpu?.load), heat(temp)), lead, top: 100 });
  }
  if (parts.ram) {
    const lead = first(of("ram"), "data", /^memory used$/i), free = first(of("ram"), "data", /^memory available$/i)?.value, all = parseFloat(parts.ram.specs.find(([k]) => k === "Total")?.[1] ?? "") || (lead && free != null ? Math.round(lead.value! + free) : undefined);
    out.push({ id: "ram", part: "ram", filed: "ram", name: "Memory", line: lead ? `${lead.value!.toFixed(1)}${all ? ` of ${all}` : ""} GB` : pct(parts.ram.load), lead, top: all });
  }
  out.push(...drivePlaces(pc, heat));
  const key = parts.motherboard ? "motherboard" : "board", mine = [...of("motherboard"), ...of("board")];
  if (parts[key] && mine.length) out.push({ id: "motherboard", part: key, filed: "motherboard", name: "Motherboard", line: heat(parts[key].temp ?? mine.find((r) => r.type === "temperature")?.value), lead: mine.find((r) => r.type === "temperature"), top: 100 });
  const fans = of("fans").filter((r) => r.type === "fan");
  if (parts.fans && of("fans").length) {
    // The fastest since Rig opened, so the line doesn't swap fans as they pass each other.
    const lead = fans.reduce<Reading | undefined>((a, b) => (!a || (b.max ?? b.value!) > (a.max ?? a.value!) ? b : a), undefined), rpm = fans.length ? Math.max(...fans.map((r) => r.value!)) : undefined;
    out.push({ id: "fans", part: "fans", filed: "fans", name: "Fans", line: rpm === undefined ? "" : rpm > 0 ? `${Math.round(rpm).toLocaleString("en-US")} rpm` : "Stopped", lead, top: lead && Math.max(1000, lead.max ?? 0, lead.value!) * 1.15 });
  }
  if (parts.psu && of("psu").length) { const lead = first(of("psu"), "power", /^(total output|psu out|total watts)$/i) ?? of("psu").find((r) => r.type === "power"); out.push({ id: "psu", part: "psu", filed: "psu", name: "Power supply", line: lead ? `${Math.round(lead.value!)} W` : "", lead, top: lead && Math.max(100, lead.max ?? 0) * 1.15 }); }
  if (parts.battery && (of("battery").length || pc.battery?.level != null)) {
    const lead = first(of("battery"), "level", /^charge level$/i), state = pc.battery?.state;
    out.push({ id: "battery", part: "battery", filed: "battery", name: "Battery", line: both(pct(pc.battery?.level ?? lead?.value), state ? batteryWord[state].toLowerCase() : ""), lead, top: 100 });
  }
  const nets = netUnits(pc), down = of("network").filter((r) => r.name === "Download Speed"), lead = down.find((r) => r.unit === nets[0]?.name) ?? down[0];
  if (lead) out.push({ id: "network", part: "network", filed: "network", name: "Network", line: `↓ ${Object.values(byteRate(lead.value!)).join(" ")}`, lead, least: 1e6, nowOnly: true });
  return out;
}

/** The network adapters that give readings now: the connected ones. The one the PC's traffic goes through is first. */
export const netUnits = (pc: Pick<PC, "units" | "readings">): UnitFacts[] => unitsOf(pc.units, "network").filter((u) => pc.readings?.some((r) => r.part === "network" && r.unit === u.name && r.value != null));

/** Bytes a second: "1.9" and "MB/s". */
export const byteRate = (bytes: number) => (bytes >= 1e6 ? { value: (bytes / 1e6).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }), unit: "MB/s" } : { value: String(Math.round(bytes / 1e3)), unit: "KB/s" });

function drivePlaces(pc: Parameters<typeof placesOf>[0], heat: (c: number | null | undefined) => string): Place[] {
  const one = (id: string, name: string, rs: Reading[], drive?: UnitFacts, model?: string): Place[] => {
    const live = rs.filter((r) => r.value != null), lead = live.find((r) => /^(.* )?Total Activity$/i.test(r.name));
    return live.length && pc.parts?.ssd ? [{ id, part: "ssd", filed: "ssd", name, line: both(pct(lead?.value), heat(live.find((r) => r.type === "temperature")?.value)), lead, top: 100, ...(drive ? { drive, model } : {}) }] : [];
  };
  const units = unitsOf(pc.units, "ssd");
  // Before the helper names the drives, or without one that does, they're one place.
  if (!units.length) return one("ssd", "Storage", (pc.readings ?? []).filter((r) => r.part === "ssd"));
  const named = units.map((u) => {
    const at = pc.drives?.find((d) => String(d.disk) === u.id), letters = factOf(u, "ssd.letters");
    // Only a drive with no letter goes by its name, as short as it goes.
    const model = at?.model ?? u.name, brief = /\boptane\b/i.test(model) ? "Optane" : at ? briefName({ ...at, model: shortDriveName(at) }) : shortDriveName({ model, media: "unknown" });
    return { u, model, letters: typeof letters === "string" ? letters : "", brief };
  }).sort((a, b) => Number(!a.letters) - Number(!b.letters) || a.letters.localeCompare(b.letters));
  return named.flatMap(({ u, model, letters, brief }) => one(`drive-${u.id}`, letters ? `Drive ${letters}` : named.some((x) => x.u !== u && !x.letters && x.brief === brief) ? `${brief}, disk ${u.id}` : brief, unitReadings(pc, u), u, model));
}

/** Whether a recorded sensor is this drive's. The history keeps one drive's temperature, the one Windows starts from. */
export const onDrive = (pc: Pick<PC, "units" | "readings">, drive: UnitFacts, id: string) =>
  unitsOf(pc.units, "ssd").length < 2 || (id === "drive" ? sensorDisk(pc.readings?.find((r) => r.part === "ssd" && r.type === "temperature")?.id ?? "") === drive.id : sensorDisk(id) === drive.id);

/** What the whole PC sends and receives, as the running apps' read has it. */
export const netWords = (t: { netDownKBps?: number; netUpKBps?: number }) => (t.netDownKBps == null ? null : `↓ ${rateText(t.netDownKBps)}, ↑ ${rateText(t.netUpKBps ?? 0)}`);
