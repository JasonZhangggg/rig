// Builds the PC view the screens draw from the helper's raw inventory and
// readings. Runs on the desktop for the live view and on the server for the
// web view, so both always agree.

import { transferRate } from "./diagnose";
import { diskSpaceGb, spaceText } from "./space";
import type { FanReading, HistoryPoint, Issue, Part, PC, Reading, Stat, StorageSlice } from "./model";
import { cpuLimit, cpuTemp, gpuLimit, gpuTemp, score, summaryLine, type Finding, type HealthInput } from "./health";
import { findSensor, ramSensor, type Disk, type Inventory, type Sensor, type Snapshot, type StorageScan, type SystemFacts } from "./telemetry";
import { chipDriverLine, chipMaker, graphicsChips, usesBasicDriver } from "./graphicsDriver";
import { cardChip, chipSensorName, gpuAsleep, gpuLimitKnown, gpuLoad, gpuSensor, graphicsCard, limitName, mainDrive, mainDriveTemp, powerLimitOf, powerLimitWords } from "./limits";
import { driveMaps } from "./drives";
import { diskKey, driveName } from "./driveName";
import { optaneOf } from "./optane";
import { withDriveFacts } from "./smart";
import { memoryMaker, partNumberOf } from "./memoryMaker";
import { overRated, ratingByPart, ratingWords } from "./memorySpeed";
import { batteryHolds, batteryView, batteryWord, type PowerNow } from "./battery";
import type { ChargeRead } from "./chargeLimit";
import { isSetting, sensorName } from "./sensors";
import { solderedMemory } from "./shop";
import { type Picks } from "./build";
import { withPartEdits, type PartEdits } from "./partEdits";
import { guessCooler } from "./coolerGuess";
import { cpuFanOf, dutyOf, fanSeen } from "./fanRole";
import { bootSummary, cleanBoots } from "./boot";
import { graphicsWord, machineWord } from "./machineWord";
import { makerName } from "./manualParts";
import { gameInFront } from "./history";
import { isLive, steadied, type Steady } from "./steady";
import { pausedLabel } from "./seen";
import { boardTemp as boardTempOf, coolestPart, unplugged } from "./boardTemp";

const mediaText: Record<Disk["media"], string> = { nvme: "NVMe SSD", ssd: "SATA SSD", hdd: "Hard drive", unknown: "Drive" };
/** ", D: E:" for the letters on a drive, when Windows says which drive each is on. */
const lettersOn = (inv: Pick<Inventory, "volumes">, d: Disk) => {
  const l = d.number == null ? [] : inv.volumes.filter((v) => v.disk === d.number).map((v) => v.letter);
  return l.length ? `, ${l.join(" ")}` : "";
};

/**
 * What the person set for a PC in Rig: its name and color, the last dust clean, the models they picked for parts Windows
 * can't name, and the names they gave parts and the parts they added (partEdits.ts).
 */
export interface Identity { name?: string; accent?: string; cleanedAt?: string; picks?: Picks; edits?: PartEdits }

/** Highest value seen per sensor id since midnight. Kept by whoever owns the live feed. */
export type DayMax = Record<string, number>;

export const defaultAccent = "#EA5A72";


const round = (v: number | null | undefined) => (v == null ? undefined : Math.round(v));
const gb = (mb: number) => Math.round(mb / 1024);
const ghz = (mhz: number | null | undefined) => (mhz == null ? undefined : `${(mhz / 1000).toFixed(2)} GHz`);

function maxOf(snap: Snapshot | null, pick: (s: Sensor) => boolean): number | undefined {
  const v = snap?.sensors.filter((s) => pick(s) && s.value != null).map((s) => s.value!) ?? [];
  return v.length ? Math.max(...v) : undefined;
}

function prettyName(host: string, kind: PC["kind"]): string {
  // DESKTOP-4KF2J9 means nobody named it. Use something friendlier until they do: "My PC", or "My laptop".
  return /^(DESKTOP|LAPTOP)-[A-Z0-9]+$/i.test(host) ? `My ${machineWord(kind)}` : host;
}

/**
 * Which part a sensor is filed under, as a key of PC.parts: the graphics card only for the card Rig shows (`gpu`: true
 * for every graphics sensor, or the name the card's sensors carry), case and laptop fans under Fans.
 */
function partOf(s: Sensor, laptop: boolean, gpu: true | string | undefined): string | null {
  if (s.hw === "gpu") return gpu === true || (gpu != null && s.hwName === gpu) ? "gpu" : null;
  if (s.type === "fan" || s.type === "control" || s.hw === "cooler") return "fans";
  switch (s.hw) {
    case "cpu": return "cpu";
    case "board": return laptop ? "board" : "motherboard";
    case "memory": return "ram";
    case "storage": return "ssd";
    case "battery": return "battery";
    case "psu": return "psu";
    case "network": return "network";
    default: return null;
  }
}

/**
 * The PC's readings right now, in the shape of a history point, so a chart can draw a live line with
 * the same code as the logged history. Temperatures and fan are the highest now, the drive its own (mainDriveTemp); loads as they read.
 */
export function livePoint(pc: PC, t: number): HistoryPoint {
  const p = pc.parts ?? {};
  const fans = (pc.readings ?? []).filter((r) => r.type === "fan" && r.part === "fans" && r.value != null).map((r) => r.value!);
  const n = (v: number | null | undefined) => (v == null ? null : Math.round(v));
  return {
    t, busy: false, game: null,
    cpu: n(p.cpu?.temp), gpu: n(p.gpu?.temp), cpuLoad: n(p.cpu?.load), gpuLoad: n(p.gpu?.load), mem: n(p.ram?.load),
    drive: n(p.ssd?.temp), board: n((p.motherboard ?? p.board)?.temp),
    fan: fans.length ? Math.round(Math.max(...fans)) : null,
  };
}

/** What else the checks can read: Windows events (the crash checks run only when these are given) and recorded history. */
export type Evidence = Pick<HealthInput, "events" | "history" | "now" | "sleep" | "cutTest" | "limitChange"> & {
  /** The helper's last folder scan, for what fills each drive. Missing: the map shows used and free only. */
  scan?: StorageScan | null;
  /** A laptop's power settings the battery savers look at, as the helper read them (SAVER_SETTINGS). */
  power?: PowerNow;
  /** A Dell or HP laptop's battery charge limit, from the helper's firmware read (chargeLimit.ts). */
  charge?: ChargeRead | null;
  /** The devices Windows lists, from the last time Rig read them (devices.ts), for a liquid cooler's USB controller. */
  devices?: readonly { name: string; id?: string }[];
  /** When the recorded drive temperature began to be the shown drive's, in epoch ms (LocalClient.followDrive). */
  driveFrom?: number;
  /** What's held between readings, so a finding near its line doesn't come and go (steady.ts). Missing: judged on this reading alone. */
  steady?: Steady;
  /** The readings have stopped coming in, so `snap` is from some time ago: nothing about heat now is said from it. */
  paused?: boolean;
};

/** A board or laptop by its maker as people write it: "ASUS GA403UV", not "ASUSTeK COMPUTER INC. GA403UV". */
function madeBy(maker: string | undefined, model: string | undefined): string {
  const m = (model ?? "").trim(), by = makerName(maker);
  return by && !m.toLowerCase().startsWith(by.toLowerCase()) ? `${by} ${m}`.trim() : m || by;
}

/** "Temperatures, storage and settings all look normal", naming only what Rig had readings for, so it never vouches for what it couldn't see. */
function allGoodBody(snap: Snapshot | null, inv: Inventory, facts: SystemFacts | null): string {
  const seen = [
    snap?.sensors.some((x) => x.type === "temperature" && x.value != null) && "temperatures",
    inv.volumes.length > 0 && "storage",
    facts != null && "settings",
  ].filter((x): x is string => !!x);
  if (!seen.length) return "Rig doesn't have readings from this PC yet.";
  const list = seen.length === 1 ? seen[0] : `${seen.slice(0, -1).join(", ")} and ${seen[seen.length - 1]}`;
  return `${list[0].toUpperCase()}${list.slice(1)} ${seen.length === 1 && seen[0] === "storage" ? "looks" : "look"} normal.`;
}

export function buildPC(inv: Inventory, snap: Snapshot | null, facts: SystemFacts | null, id: Identity = {}, dayMax: DayMax = {}, more: Evidence = {}): PC & { findings: Finding[] } {
  // What a SATA drive's own counters say, filled in where the helper had no figure (smart.ts).
  inv = withDriveFacts(inv);
  const laptop = inv.machine.kind === "laptop";
  const parts: Record<string, Part> = {};
  const { scan, power, charge, devices, driveFrom, steady, paused, ...evidence } = more;
  const all = steadied({ inv, snap, facts, ...evidence }, steady);
  const fs = paused ? all.filter((f) => !isLive(f.id)) : all;
  const pausedSince = paused && snap ? new Date(snap.at).toISOString() : undefined;
  const cpuLim = cpuLimit(inv.cpu.name, snap);
  // A part's `warn` is about the temperature shown beside it. Anything else found on it (a full drive, a crashing driver) says so itself.
  const shownDrive = mainDrive(inv);
  const aboutItsHeat: Record<string, readonly string[]> = { cpu: ["cpu-hot", "cpu-warm"], gpu: ["gpu-hot", "gpu-warm"], ssd: shownDrive ? [`disk-hot-${diskKey(inv.disks, shownDrive)}`] : [] };
  const runsHot = (part: string) => fs.some((f) => (f.severity === "warn" || f.severity === "bad") && aboutItsHeat[part].includes(f.id));

  // Processor
  const ct = cpuTemp(snap);
  const cpuLoad = findSensor(snap, "cpu", "load", /total/i);
  // Windows' average, as Task Manager has it. An older helper gives only each core's step of the moment.
  const cpuClock = findSensor(snap, "cpu", "clock", /^CPU Clock$/)?.value ?? maxOf(snap, (s) => s.hw === "cpu" && s.type === "clock" && /core/i.test(s.name));
  // Only a fan its name calls the processor's: a board's first input is often a case fan or a pump.
  const cpuFan = cpuFanOf(snap);
  // A laptop's fans can report as a "cooler" too; only a desktop's processor cooler is drawn, liquid or air as guessCooler reads it.
  const cooler = laptop ? undefined : guessCooler({ sensors: snap?.sensors, devices, apps: facts?.startupApps, history: evidence.history });
  parts.cpu = {
    name: inv.cpu.name, type: laptop ? "Processor" : "Processor and cooler", modelSource: "generic",
    temp: round(ct?.value), tempMax: ct ? round(Math.max(dayMax[ct.id] ?? 0, ct.value ?? 0)) : undefined, limit: cpuLim,
    load: round(cpuLoad?.value), clock: ghz(cpuClock), ...(inv.cpu.maxClockMhz ? { baseMhz: inv.cpu.maxClockMhz } : {}), fan: laptop ? undefined : round(cpuFan?.value),
    warn: runsHot("cpu"),
    specs: [["Cores", `${inv.cpu.cores} cores, ${inv.cpu.threads} threads`], // Windows' MaxClockSpeed is the rated (base) clock, not the boost the chip reaches under load.
      ...(inv.cpu.maxClockMhz ? [["Base speed", ghz(inv.cpu.maxClockMhz)!] as [string, string]] : []), ["Slows down at", `${cpuLim}°C`]],
    manual: [],
  };

  // Graphics
  const dgpu = graphicsCard(inv), chip = cardChip(inv), game = gameInFront(snap, chip);
  if (dgpu) {
    // Its own readings only: on a laptop with two graphics chips, the built-in one's are not the card's.
    const gt = gpuTemp(snap, chip);
    const asleep = laptop && chip != null && !gt && gpuAsleep(snap, chip);
    // The fastest of its fans, the figure its Ports tab, Fans and Home give.
    const cardFan = maxOf(snap, (s) => s.hw === "gpu" && s.type === "fan" && (chip == null || s.hwName === chipSensorName(snap?.sensors, chip)));
    // NVIDIA's published limit for this chip where Rig has it; otherwise a cautious figure for its maker's cards, said as one.
    const gLim = gpuLimit(dgpu.vendor, dgpu.name, inv.machine.kind), gKnown = gpuLimitKnown(dgpu.vendor, dgpu.name, inv.machine.kind);
    const powerLimit = powerLimitOf(dgpu.limits);
    // The processor's own graphics, which Windows lists only while it's turned on, said beside the card it isn't.
    const builtIn = !dgpu.integrated ? inv.gpus.find((g) => g.integrated && !usesBasicDriver(g)) : undefined;
    parts.gpu = {
      name: dgpu.name, type: graphicsWord(inv.machine.kind), modelSource: "generic",
      // Windows names the chip, not the exact card; the card's own maker isn't known yet.
      maker: chipMaker[dgpu.vendor], model: dgpu.name.replace(/\s*\((TM|R)\)/gi, "").replace(/^(NVIDIA|AMD|Intel)\s+/i, ""),
      temp: round(gt?.value), tempMax: gt ? round(Math.max(dayMax[gt.id] ?? 0, gt.value ?? 0)) : undefined, limit: gLim, ...(gKnown ? {} : { limitGuess: true }),
      load: round(gpuLoad(snap, chip)?.value), clock: ghz(gpuSensor(snap, "clock", /core/i, chip)?.value),
      fan: round(cardFan), warn: runsHot("gpu"), ...(asleep ? { asleep } : {}), ...(chip ? { chip } : {}), ...(powerLimit ? { powerLimit: { ...powerLimit, ...(evidence.limitChange ? { changed: evidence.limitChange } : {}) } } : {}),
      specs: [...(dgpu.vramMb ? [["Memory", `${gb(dgpu.vramMb)} GB`] as [string, string]] : []), gKnown ? [limitName("gpu"), `${gLim}°C`] as [string, string] : ["Usual limit", `About ${gLim}°C`] as [string, string],
        ...(dgpu.limits?.slowdownC != null ? [["Slows down at", `${dgpu.limits.slowdownC}°C`] as [string, string]] : []),
        ...(powerLimit ? [["Power limit", powerLimitWords(powerLimit)] as [string, string]] : []),
        ...(builtIn ? [["Built-in graphics", builtIn.name.replace(/\((TM|R)\)|[®™]/gi, "").replace(/\s+/g, " ").trim()] as [string, string]] : [])],
      manual: [],
      driver: chipDriverLine(graphicsChips([dgpu])[0]),
    };
  }

  // Board
  const boardTemp = boardTempOf(snap);
  const boardPart: Part = {
    name: madeBy(inv.board.manufacturer, inv.board.product), type: "Motherboard", modelSource: "generic",
    maker: inv.board.manufacturer || undefined, model: inv.board.product || undefined,
    temp: round(boardTemp?.value), tempMax: boardTemp ? round(Math.max(dayMax[boardTemp.id] ?? 0, boardTemp.value ?? 0)) : undefined,
    specs: [["BIOS", inv.board.biosVersion + (inv.board.biosDate ? ` (${inv.board.biosDate})` : "")]],
    manual: [],
    driver: { installed: `BIOS ${inv.board.biosVersion}`, note: inv.board.biosDate ? `From ${inv.board.biosDate}.` : "" },
  };
  if (laptop) parts.board = boardPart; else parts.motherboard = boardPart;

  // Memory
  const m = inv.memory;
  const memLoad = ramSensor(snap, "load", /^memory$/i);
  // More in use than the PC has is a misread, so it isn't shown at all rather than shown wrong.
  const memUsed = ramSensor(snap, "data", /^memory used$/i);
  const inUse = memUsed?.value != null && memUsed.value <= m.totalMb / 1024 ? memUsed.value : undefined;
  const memTemp = findSensor(snap, "memory", "temperature");
  // They all run at one speed, so where the board claims several the slowest is the real one.
  const sped = [...m.modules].filter((x) => x.speedMhz).sort((a, b) => a.speedMhz! - b.speedMhz!)[0], rating = ratingByPart(m.modules.map((x) => x.partNumber));
  const makers = [...new Set(m.modules.map((x) => memoryMaker(x)))], madeAll = makers.length === 1 ? makers[0] : undefined;
  // In MT/s, as the sticks list and the board say it, also where the board reports the clock.
  const speed = sped ? transferRate(sped.speedMhz!, sped.partNumber) : undefined;
  // Soldered memory is one amount: Windows can list it as several modules, but none of them is a stick.
  // Only memory the modules themselves say is soldered gets the callout; a guess stays an upgrade idea to check.
  const onBoard = solderedMemory(inv);
  const soldered = !!onBoard;
  // The part number the sticks give, once for a kit, each one where they differ.
  const partNumbers = [...new Set(m.modules.map((x) => partNumberOf(x.partNumber)).filter((p): p is string => !!p))];
  parts.ram = {
    name: !soldered && m.modules.length > 1 && m.modules.every((x) => x.capacityMb === m.modules[0].capacityMb)
      ? `${m.modules.length} × ${gb(m.modules[0].capacityMb)} GB${madeAll ? ` ${madeAll}` : ""}`
      : `${gb(m.totalMb)} GB`,
    type: "Memory", modelSource: "generic", temp: round(memTemp?.value), load: round(memLoad?.value),
    ...(onBoard === "reported" ? { soldered: true } : onBoard ? { builtIn: true as const } : {}),
    specs: [
      ["Total", `${gb(m.totalMb)} GB`],
      ...(speed ? [["Speed", `${speed} MT/s${rating && overRated(speed, rating.mts) ? ", overclocked" : ""}`] as [string, string]] : []),
      ...(rating ? [["Rated speed", `${ratingWords(rating)}, by the part number`] as [string, string]] : []),
      ...(partNumbers.length ? [[partNumbers.length > 1 ? "Part numbers" : "Part number", partNumbers.join(", ")] as [string, string]] : []),
      ...(m.slotsTotal && !soldered ? [["Slots used", `${m.modules.length} of ${m.slotsTotal}`] as [string, string]] : []),
      ...(inUse != null ? [["In use", `${inUse.toFixed(1)} GB`] as [string, string]] : []),
    ],
    manual: [],
  };

  // Storage: the system drive
  const disk = shownDrive;
  // The drive shown, not whichever drive reported first, and its own temperature: the figure Home, Logs and history give it.
  const st = mainDriveTemp(snap, disk?.model, disk?.number);
  if (disk) {
    const sys = inv.volumes.find((v) => v.letter.startsWith("C")) ?? inv.volumes[0];
    const others = inv.disks.filter((d) => d !== disk);
    parts.ssd = {
      name: driveName(disk), type: "Storage", modelSource: "generic", temp: round(st?.value), tempMax: st ? round(Math.max(dayMax[st.id] ?? 0, st.value ?? 0)) : undefined,
      warn: runsHot("ssd"), ...(driveFrom ? { recordedFrom: driveFrom } : {}),
      specs: [
        ["Size", spaceText(diskSpaceGb(disk.sizeGb))],
        ["Type", mediaText[disk.media]],
        ...(disk.healthPercent != null ? [["Life left", `${disk.healthPercent}%`] as [string, string]] : []),
        ...(disk.status ? [["Windows health check", { healthy: "Healthy", warning: "Warning", unhealthy: "Failing" }[disk.status]] as [string, string]] : []),
        ...(disk.writtenTb != null ? [["Written so far", `${disk.writtenTb.toFixed(1)} TB`] as [string, string]] : []),
        ...(sys ? [["Free", `${spaceText(sys.freeGb)} on ${sys.letter}`] as [string, string]] : []),
        // The part is the main drive, so the rest each get a line here; the Drives tab has each one in full.
        ...(others.length ? [["Drives in this PC", `${others.length + 1}`] as [string, string]] : []),
        ...others.map((d, i) => [`Drive ${i + 2}`, `${driveName(d, { size: false })}, ${spaceText(diskSpaceGb(d.sizeGb))} ${mediaText[d.media].replace(/^Hard drive$|^Drive$/, (m) => m.toLowerCase())}${d.external ? " on USB" : ""}${lettersOn(inv, d)}`] as [string, string]),
      ],
      manual: [],
    };
  }

  // Fans: every input with a fan on it, stopped ones included, so "1 of 2 spinning" can be said. An input that has
  // never turned has nothing plugged in and isn't a fan.
  const fanSensors = snap?.sensors.filter((s) => s.type === "fan" && s.value != null && fanSeen(s, dayMax[s.id])) ?? [];
  // A graphics card's fans are "Graphics", numbered when it has more than one so no two rows read alike.
  const cardFans = fanSensors.filter((s) => s.hw === "gpu");
  const controls = snap?.sensors.filter((s) => s.type === "control") ?? [];
  const fans: FanReading[] = fanSensors.map((s) => {
    const duty = dutyOf(s, controls.filter((c) => c.hw === s.hw && c.hwName === s.hwName));
    return {
      label: s.hw === "gpu" ? (cardFans.length > 1 ? `Graphics ${cardFans.indexOf(s) + 1}` : "Graphics") : s.name.replace(/^Fan #?/, "Fan "),
      rpm: Math.round(s.value!), max: Math.round(Math.max(s.value!, s.max ?? 0, dayMax[s.id] ?? 0)),
      ...(duty != null ? { duty } : {}), ...(s.hw === "gpu" ? { card: true as const } : {}),
    };
  });
  parts.fans = {
    // Rig can't tell a case fan from a cooler's fan or a pump on a board's inputs, so they're just fans.
    name: laptop ? "Laptop fans" : "Fans", type: "Cooling", modelSource: "generic",
    // The fastest fan, as Home and Logs count the fans, so the figure agrees wherever it shows.
    fan: fans.length ? Math.max(...fans.map((f) => f.rpm)) : undefined,
    specs: fans.length ? fans.map((f) => [f.label, `${f.rpm.toLocaleString("en-US")} rpm`] as [string, string]) : [["Fans", "No fan speeds reported"]],
    manual: [],
  };

  if (laptop) {
    parts.chassis = { name: madeBy(inv.machine.manufacturer, inv.machine.model), type: "Laptop", modelSource: "generic", maker: inv.machine.manufacturer || undefined, model: inv.machine.model || undefined, specs: [["Maker", makerName(inv.machine.manufacturer) || inv.machine.manufacturer], ["Model", inv.machine.model]], manual: [] };
    const b = inv.battery;
    if (b) {
      const wear = batteryHolds(b);
      parts.battery = {
        name: b.designWh ? `${Math.round(b.designWh)} Wh battery` : "Battery", type: "Battery", modelSource: "generic",
        specs: [...(wear != null ? [["Capacity", `${b.fullWh!.toFixed(1)} Wh of ${Math.round(b.designWh! * 10) / 10} Wh (${wear}%)`] as [string, string]] : []), ...(b.cycles != null ? [["Cycles", String(b.cycles)] as [string, string]] : [])],
        manual: [],
      };
    }
  } else {
    parts.case = { name: "Your case", type: "Case", modelSource: "generic", specs: [["Model", "Not set yet"]], manual: [] };
    const psuPower = findSensor(snap, "psu", "power");
    parts.psu = { name: "Power supply", type: "Power supply", modelSource: "generic", specs: psuPower?.value != null ? [["Power draw", `${Math.round(psuPower.value)} W`]] : [["Model", "Not set yet"]], manual: [] };
  }

  // Tiles
  const stats: Stat[] = [];
  if (parts.cpu.temp != null) stats.push({ label: "CPU", value: parts.cpu.temp, unit: "°C", note: parts.cpu.load != null ? `${parts.cpu.load}% busy` : "", warn: parts.cpu.warn });
  // The charge now, beside the other live readings. How worn it is has its place on the battery's own page.
  const battery = batteryView(inv, snap, facts, { history: evidence.history, power, now: evidence.now, sleep: evidence.sleep, charge });
  if (laptop && battery?.level != null) stats.push({ label: "Battery", value: Math.round(battery.level), unit: "%", note: battery.state ? batteryWord[battery.state] : "charged" });
  else if (parts.gpu?.temp != null) stats.push({ label: "GPU", value: parts.gpu.temp, unit: "°C", note: game ? `in ${game}` : parts.gpu.load != null ? `${parts.gpu.load}% busy` : "", warn: parts.gpu.warn });
  const totalGb = inv.volumes.reduce((n, v) => n + v.sizeGb, 0);
  const freeGb = inv.volumes.reduce((n, v) => n + v.freeGb, 0);
  if (totalGb > 0) stats.push({ label: "Storage", value: Math.round(((totalGb - freeGb) / totalGb) * 100), unit: "%", note: `${spaceText(totalGb - freeGb)} of ${spaceText(totalGb)} used` });
  if (memLoad?.value != null) stats.push({ label: "Memory", value: Math.round(memLoad.value), unit: "%", note: inUse != null ? `${inUse.toFixed(1)} of ${gb(m.totalMb)} GB in use` : "" });

  const slices: StorageSlice[] = inv.volumes.map((v) => ({ label: v.label ? `${v.letter} ${v.label}` : v.letter, gb: Math.round(v.sizeGb - v.freeGb) }));
  slices.push({ label: "Free", gb: Math.round(freeGb) });

  const drives = new Set(snap?.sensors.filter((x) => x.hw === "storage").map((x) => x.hwName));
  // A drive's readings carry the name the drive gives itself, which can be a serial; they read as the drive is named elsewhere.
  const sensorDrive = (hw: string) => driveName(inv.disks.find((d) => d.model.trim().toLowerCase() === hw.trim().toLowerCase()) ?? { model: hw, media: "unknown" });
  // The drive's own temperature leads its readings, so Logs follows the same sensor as Home and the drive's page.
  const sensors = st ? [st, ...(snap?.sensors ?? []).filter((x) => x !== st)] : snap?.sensors ?? [];
  // A board input with nothing wired to it reads a fixed, impossible temperature, so it isn't listed as a reading.
  const coolest = coolestPart(sensors);
  const own = !dgpu ? undefined : chip == null ? true : chipSensorName(snap?.sensors, chip);
  const reading = (x: Sensor, part: string): Reading[] => {
    if (x.value == null || isSetting(x) || unplugged(x, coolest)) return [];
    const top = Math.max(x.max ?? -Infinity, dayMax[x.id] ?? -Infinity, x.value);
    const unit = x.hw === "storage" ? (drives.size > 1 ? sensorDrive(x.hwName) : undefined) : x.hw === "network" || (x.hw === "gpu" && inv.gpus.length > 1) ? x.hwName : undefined;
    return [{ id: x.id, part, name: x.hw === "storage" && unit ? `${unit} ${x.name}` : sensorName(x), type: x.type, value: x.value, min: x.min ?? null, max: top, ...(x.text ? { text: x.text } : {}), ...(unit ? { unit } : {}) }];
  };
  const readings: Reading[] = sensors.flatMap((x) => {
    const part = partOf(x, laptop, own);
    return part && (parts[part] || part === "network") ? reading(x, part) : [];
  });
  // The other graphics chip's, for the graphics page's switch. `readings` stays the card's alone.
  const otherReadings: Reading[] = sensors.flatMap((x) => (x.hw === "gpu" && partOf(x, laptop, own) == null ? reading(x, "gpu").map((r) => ({ unit: x.hwName, ...r })) : []));

  const { health, breakdown } = score(laptop, fs, more.events != null);
  const pausedWords = pausedLabel({ online: true, pausedSince }, evidence.now);
  for (const b of breakdown) if (pausedWords && b.label === "Temperatures" && b.sev === "ok") b.note = pausedWords.replace("Readings paused", "Not read");
  const issues: Issue[] = fs.length ? fs : [{ id: "all-good", severity: "ok", title: "Nothing needs a look", body: allGoodBody(paused ? null : snap, inv, facts), action: "Ask Rig anything", go: "chat" }];

  const optane = optaneOf(inv, (d) => driveName(d));
  // The maker the short way, as on its own site: "ASUS", not "ASUSTeK COMPUTER INC.".
  const maker = makerName(inv.machine.manufacturer);
  // The person's names for parts and the parts they added win over what Rig read.
  return withPartEdits({
    id: inv.machine.id,
    name: id.name || prettyName(inv.machine.hostname, inv.machine.kind),
    kind: inv.machine.kind,
    accent: id.accent || defaultAccent,
    nickname: !laptop ? "Desktop" : maker ? `${maker} laptop` : "Laptop",
    os: `${inv.machine.os.name} ${inv.machine.os.version}`.trim(),
    health, breakdown,
    ...(game ? { game } : {}),
    seenAt: snap ? new Date(snap.at).toISOString() : undefined,
    ...(pausedSince ? { pausedSince } : {}),
    lastSync: pausedWords ?? `Live on this ${machineWord(inv.machine.kind)}`,
    online: true,
    summary: summaryLine(health, fs),
    stats, issues, fans,
    storage: { slices, totalGb: Math.round(totalGb) },
    drives: driveMaps(inv, scan, snap),
    ...(optane ? { optane } : {}),
    model: { source: "generic", label: laptop ? "Built from your laptop's size" : "Built from your parts' sizes" },
    parts,
    settings: facts ? { gameMode: facts.gameMode, visualEffects: facts.visualEffects, powerPlans: facts.powerPlans, startupOn: facts.startupApps.filter((a) => a.enabled).length, startup: facts.startupApps.map(({ name, enabled, scope }) => ({ name, enabled, scope })), maxProcessorState: facts.maxProcessorState, ...(facts.powerMode ? { powerMode: facts.powerMode } : {}), ...(facts.gpuPreferences ? { gpuPreferences: facts.gpuPreferences } : {}), ...(facts.managed ? { managed: true as const } : {}), ...(bootSummary(facts.boots) ? { boot: bootSummary(facts.boots), boots: cleanBoots(facts.boots) } : {}) } : undefined,
    security: facts?.security,
    cleanedAt: id.cleanedAt,
    picks: id.picks,
    ...(id.edits ? { edits: id.edits } : {}),
    ...(cooler ? { cooler } : {}),
    readings,
    ...(otherReadings.length ? { otherReadings } : {}),
    board: laptop ? undefined : {
      memory: m.modules.map((x) => ({ slot: x.slot, gb: gb(x.capacityMb), mts: x.speedMhz, maker: memoryMaker(x), partNumber: partNumberOf(x.partNumber) })),
      memorySlots: m.slotsTotal,
      drives: inv.disks.map((d) => ({ model: driveName(d, { size: false }), media: d.media, sizeGb: Math.round(d.sizeGb), ...(d === disk ? { system: true } : {}), ...(d.external ? { external: true } : {}) })),
      gpu: inv.gpus.find((g) => !g.integrated)?.name,
      ...(inv.gpus.find((g) => !g.integrated)?.link ? { gpuLink: inv.gpus.find((g) => !g.integrated)!.link } : {}),
      fans: (snap?.sensors ?? []).filter((x) => x.hw === "board" && x.type === "fan").map((x) => ({ id: x.id, name: x.name })),
      ...(inv.board.biosVersion ? { bios: { version: inv.board.biosVersion, ...(inv.board.biosDate ? { date: inv.board.biosDate } : {}) } } : {}),
    },
    gpuSubsys: dgpu && !dgpu.integrated && dgpu.subsysVendor ? { vendor: dgpu.subsysVendor, id: dgpu.subsysId } : undefined,
    graphics: graphicsChips(inv.gpus),
    displays: inv.displays.map((d) => ({
      name: d.name, width: d.width, height: d.height, refreshHz: d.refreshHz, maxRefreshHz: d.maxRefreshHz, connection: d.connection,
      onCard: d.gpu && dgpu && !dgpu.integrated ? d.gpu === dgpu.name : undefined,
    })),
    ...(battery ? { battery } : {}),
    findings: fs,
  });
}
