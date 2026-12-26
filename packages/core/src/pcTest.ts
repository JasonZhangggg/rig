// "Test my PC": Rig's own drive speed test and load test, and the plain verdicts Rig makes of them. The helper does the
// work (helper/RigHelper/PcTest.cs): it writes and reads a temporary file on one drive, or keeps the processor's threads
// and the graphics chip busy for a few minutes. While a load test runs, the app reads the sensors as it always does and
// keeps what matters here (temperature, clock, power, load, fans). Nothing on the PC changes: the drive test's file is
// deleted when it's done, and the load stops when the time is up or the person stops it.
import { lasted } from "./stops";
import type { DriveMap, PC } from "./model";
import type { PCEvent } from "./recordings";
import type { Snapshot } from "./telemetry";
import { findSensor } from "./telemetry";
import { cpuTemp, gpuSensor, gpuTemp, limitText, mobileChip } from "./limits";
import { DRIVE_SLOWS } from "./diagnose";
import { mhzDigits } from "./units";
import { shortDriveName } from "./drivesNow";
import { graphicsWord } from "./machineWord";

// ----- What can be asked for -----

export const TEST_MINUTES = [1, 3, 5, 10] as const;
export const TEST_MIN_MINUTES = 1;
export const TEST_MAX_MINUTES = 10;
export const TEST_DEFAULT_MINUTES = 3;
/** The drive test's file, in MiB. Big enough to get past a drive's own cache, small enough to take seconds. */
export const DISK_TEST_MB = 1024;
/** Free space the drive test leaves on top of its file, in GB, so the test never fills a drive. */
export const DISK_TEST_SPARE_GB = 2;
/** Results kept on the PC, newest first. */
export const TESTS_KEPT = 12;
/** A load test stops by itself when a part stays this many degrees over its limit. */
export const HEAT_STOP_OVER = 5;
/** ...for this many seconds. */
export const HEAT_STOP_SECONDS = 8;

export type LoadTarget = "cpu" | "gpu" | "both";
export type TestRequest = { kind: "disk"; drive: string } | { kind: "load"; target: LoadTarget; minutes: number };

/** What the app asks the helper to run. */
export type HelperTestStart = { kind: "disk"; drive: string; mb: number } | { kind: "load"; cpu: boolean; gpu: boolean; seconds: number };

/** Drive speeds in MB/s (10⁶ bytes a second, as drive makers quote them). */
export interface DiskSpeeds { seqRead: number; seqWrite: number; rndRead: number; rndWrite: number }

/** What the helper answers to `test.start`, `test.state` and `test.stop`. Read loosely: an older or broken reply may lack any field. */
export interface HelperTestState {
  running: boolean;
  kind?: "disk" | "load";
  /** The drive test's step: "write", "read", "random-read", "random-write". A load test's is "load". */
  phase?: string;
  /** How far the test is, 0 to 1. */
  progress?: number;
  /** The load test's graphics chip, as Windows names it, and why it couldn't be loaded when it couldn't. */
  gpu?: string;
  gpuError?: string;
  /** How many processor threads the load test keeps busy. */
  threads?: number;
  /** The drive test's figures, as each step finishes. */
  disk?: Partial<DiskSpeeds> & { drive?: string; mb?: number };
  /** Why the test couldn't run or stopped, in plain words. */
  error?: string;
  /** It ended because the app asked it to stop. */
  stopped?: boolean;
}

// ----- What a test found -----

export type Look = "good" | "warn" | "bad" | "info";

export interface TestCause {
  id: "lanes" | "gen" | "sata2" | "full" | "hot" | "unknown" | "hdd";
  /** What Rig found, with the figure that shows it. */
  text: string;
  /** What to do about it, in a sentence. */
  next: string;
}

export interface DiskExpect {
  /** What a drive like this reads at its best, MB/s. */
  read: number;
  write: number;
  rnd: number;
  /** What it is, the way the bars say it: "PCIe 4.0 x4 NVMe", "SATA SSD", "Hard drive". */
  kind: string;
  /** The most its link carries now, when that is less than `read`: an NVMe drive on fewer lanes or a slower slot. */
  cap?: { read: number; text: string };
}

export interface DiskVerdict { look: Look; headline: string; /** Measured read over what it should read, 0 to about 1. */ share: number; causes: TestCause[] }

export interface DiskTestResult {
  kind: "disk";
  id: string;
  /** When it ran, ms since epoch. */
  at: number;
  /** The letter, "C". */
  drive: string;
  model: string;
  short: string;
  media: DriveMap["media"];
  link?: DriveMap["link"];
  speeds: DiskSpeeds;
  expect: DiskExpect;
  verdict: DiskVerdict;
  /** The drive's highest temperature during the test, °C. */
  maxTemp?: number;
  /** Free space before the test, percent. */
  freePct?: number;
}

/** One reading during a load test. `s` is seconds since it started; a missing field is one the PC didn't report. */
export interface LoadSample {
  s: number;
  cpuTemp?: number | null;
  /** The processor cores' average clock, MHz. */
  cpuClock?: number | null;
  cpuPower?: number | null;
  cpuLoad?: number | null;
  gpuTemp?: number | null;
  gpuClock?: number | null;
  gpuPower?: number | null;
  gpuLoad?: number | null;
  /** Fastest fan, rpm. */
  fan?: number | null;
  /** The fans' highest duty, percent, where the board reports it. */
  fanPct?: number | null;
}

export interface TestFact { label: string; value: string; sub?: string; look?: Look }

export interface PartVerdict {
  part: "cpu" | "gpu";
  name: string;
  look: Look;
  headline: string;
  /** One line under the headline. */
  sub: string;
  facts: TestFact[];
  /** The moment it reached its limit and slowed, for the chart. */
  throttle?: { s: number; temp: number };
  /** The clock it settled at and where it started, MHz, for the chart and the facts. */
  clock?: { start: number; end: number };
  limit?: number;
  next: string[];
  /** A question for Ask Rig, when Rig can help with what's next. */
  ask?: string;
}

export interface LoadTestResult {
  kind: "load";
  id: string;
  at: number;
  target: LoadTarget;
  minutes: number;
  /** Seconds it ran for. */
  ranFor: number;
  /** Why it ended early: the person stopped it, a part got too hot, the helper couldn't go on, or the PC turned off or crashed. */
  stopped?: "you" | "heat" | "error" | "off";
  /** The PC turned off or crashed during it: when Windows wrote about that, and the hottest any part had been. */
  off?: { at: number; crash?: true; hottest?: number };
  error?: string;
  /** The graphics chip the helper loaded. */
  gpu?: string;
  samples: LoadSample[];
  parts: PartVerdict[];
  /** Windows events that landed during the test: driver resets, hardware errors, crashes. */
  events: PCEvent[];
  /** The recording that ran beside it, kept in Logs. */
  recordingId?: string;
}

export type TestResult = DiskTestResult | LoadTestResult;

/** A test that's running, as the screens draw it. */
export interface RunningTest {
  req: TestRequest;
  startedAt: number;
  /** Seconds so far, and the whole test's length for a load test. */
  s: number;
  total?: number;
  phase?: string;
  progress: number;
  samples: LoadSample[];
  gpu?: string;
  /** The drive test's figures so far. */
  disk?: Partial<DiskSpeeds>;
  stopping?: boolean;
}

export interface TestView {
  running?: RunningTest;
  /** Newest first. */
  results: TestResult[];
  /** The last test couldn't run, in plain words. Cleared by the next start. */
  error?: string;
}

/** Why tests can't run from here: on another PC (the website, or another PC on the account), or a helper too old to know them. */
export type TestsOff = "elsewhere" | "update";

// ----- Checking a request -----

const letterOf = (v: string) => /^([A-Z]):/i.exec(v.trim())?.[1].toUpperCase();

/** The drive a letter is on, with that letter, or undefined. */
export function driveOfLetter(pc: Pick<PC, "drives">, letter: string): DriveMap | undefined {
  const l = letter.toUpperCase();
  return pc.drives?.find((d) => d.model !== "Other drives" && d.volumes.some((v) => letterOf(v) === l));
}

/** Each drive Rig can test, with its first letter. */
export function testableDrives(pc: Pick<PC, "drives">): { drive: DriveMap; letter: string }[] {
  return (pc.drives ?? []).flatMap((d) => {
    const letter = d.model === "Other drives" ? undefined : d.volumes.map(letterOf).find(Boolean);
    return letter ? [{ drive: d, letter }] : [];
  });
}

/** The graphics chip a load test would use: the graphics card, or a desktop's built-in graphics. */
const gpuPart = (pc: Pick<PC, "parts">) => pc.parts?.gpu;

/** Checks a request from the chat or a screen. Returns it cleaned, or why it can't run, in words for the model. */
export function checkTestRequest(raw: unknown, pc: Pick<PC, "drives" | "parts">): TestRequest | string {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (r.kind === "disk") {
    const letter = typeof r.drive === "string" ? r.drive.trim().replace(/[:\\]+$/, "").toUpperCase() : "";
    if (!/^[A-Z]$/.test(letter)) return "drive must be one drive letter, like \"C\"";
    if (!driveOfLetter(pc, letter)) return `There's no drive ${letter}: on this PC. Drives: ${testableDrives(pc).map((d) => `${d.letter}:`).join(", ") || "none Rig can test"}.`;
    return { kind: "disk", drive: letter };
  }
  if (r.kind === "load") {
    const target = r.target ?? "both";
    if (target !== "cpu" && target !== "gpu" && target !== "both") return "target must be cpu, gpu or both";
    if (target !== "cpu" && !gpuPart(pc)) return "This PC has no graphics chip Rig can load. Use target cpu.";
    const minutes = r.minutes == null ? TEST_DEFAULT_MINUTES : Number(r.minutes);
    if (!Number.isInteger(minutes) || minutes < TEST_MIN_MINUTES || minutes > TEST_MAX_MINUTES) return `minutes must be a whole number from ${TEST_MIN_MINUTES} to ${TEST_MAX_MINUTES}`;
    return { kind: "load", target, minutes };
  }
  return "kind must be disk or load";
}

/** What the helper is asked to run for a request. */
export function helperStart(req: TestRequest): HelperTestStart {
  return req.kind === "disk"
    ? { kind: "disk", drive: req.drive, mb: DISK_TEST_MB }
    : { kind: "load", cpu: req.target !== "gpu", gpu: req.target !== "cpu", seconds: req.minutes * 60 };
}

const TARGET_WORDS: Record<LoadTarget, string> = { cpu: "processor", gpu: "graphics card", both: "processor and graphics card" };
/** The part or parts a load test works. A laptop's graphics are chips on its board, not a card. */
export const targetWords = (t: LoadTarget, kind?: PC["kind"]) => TARGET_WORDS[t].replace("graphics card", graphicsWord(kind).toLowerCase());

/** A test's name on a card or a row: "Speed test of C: (990 PRO 2 TB)", "Load test: processor, 3 minutes". */
export function testTitle(req: TestRequest, pc: Pick<PC, "drives"> & { kind?: PC["kind"] }): string {
  if (req.kind === "disk") {
    const d = driveOfLetter(pc, req.drive);
    return `Speed test of ${req.drive}:${d ? ` (${shortDriveName(d)})` : ""}`;
  }
  return `Load test: ${targetWords(req.target, pc.kind)}, ${req.minutes} ${req.minutes === 1 ? "minute" : "minutes"}`;
}

/**
 * What a test does to the PC, said before it starts: the lines the card shows beside its Start button. `offs`: what Rig
 * says about a PC that turns off by itself ("The PC turned off without shutting down 5 times"), which full load can bring on.
 */
export function testCost(req: TestRequest, kind?: PC["kind"], offs?: string): { changes: string; uses: string; stop: string } {
  if (req.kind === "disk") {
    return {
      changes: "Changes nothing: Rig writes a 1 GB file, reads it back and deletes it.",
      uses: "Keeps the drive busy for under a minute.",
      stop: "You can stop it any time.",
    };
  }
  const work = `Works your ${targetWords(req.target, kind)} flat out for ${req.minutes} ${req.minutes === 1 ? "minute" : "minutes"}. Fans get loud and it gets warm.`;
  return {
    changes: "Changes nothing: no setting or file.",
    uses: offs ? `${work} ${offs}, and this may make it do it again, so save your work first.${req.target === "both" ? " Test one part at a time: the one it turns off on is where to look." : ""}`
      : `${work} Save your work first: a weak ${kind === "laptop" ? "charger or battery" : "power supply"} can turn it off.`,
    stop: "Stop it any time. Rig also stops it by itself if a part gets hotter than it's made for.",
  };
}

// ----- How fast a drive should be -----

/** What one PCI Express lane carries in practice, MB/s, by generation: about 88% of its line rate. */
const PER_LANE: Record<number, number> = { 1: 220, 2: 440, 3: 870, 4: 1750, 5: 3400 };
const laneSpeed = (gen: number) => PER_LANE[Math.max(1, Math.min(5, Math.round(gen)))];
const SATA = { read: 550, write: 500, rnd: 30 };
const HDD = { read: 160, write: 150, rnd: 0.6 };
/** The most a SATA II (3 Gb/s) port carries, MB/s: a SATA SSD reading near this is on one, or in IDE mode. */
const SATA2_TOP = 290;

/** What a drive like this should do, from what it is and its PCI Express link. */
export function driveExpect(d: Pick<DriveMap, "media" | "link">): DiskExpect {
  if (d.media === "nvme") {
    const l = d.link;
    if (!l || !l.gen) {
      // Without the link, the usual NVMe drive: PCIe 3.0 on four lanes.
      const read = laneSpeed(3) * 4;
      return { read, write: Math.round(read * 0.85), rnd: 50, kind: l ? `NVMe on ${l.lanes} lanes` : "NVMe" };
    }
    const bestGen = Math.max(l.gen, l.maxGen ?? l.gen);
    const best = laneSpeed(bestGen) * Math.max(l.lanes, l.maxLanes);
    const now = laneSpeed(l.gen) * l.lanes;
    const kind = `PCIe ${bestGen}.0 x${Math.max(l.lanes, l.maxLanes)} NVMe`;
    return {
      read: best, write: Math.round(best * 0.85), rnd: 60, kind,
      ...(now < best * 0.9 ? { cap: { read: now, text: `PCIe ${l.gen}.0 x${l.lanes}` } } : {}),
    };
  }
  if (d.media === "ssd") return { ...SATA, kind: "SATA SSD" };
  if (d.media === "hdd") return { ...HDD, kind: "Hard drive" };
  return { read: 0, write: 0, rnd: 0, kind: "Drive" };
}

/** MB/s for a bar or a sentence: "3,420 MB/s", "48 MB/s", "0.7 MB/s". */
export function mbps(v: number): string {
  return `${v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString("en-US")} MB/s`;
}

const round100 = (v: number) => (v >= 1000 ? Math.round(v / 100) * 100 : Math.round(v / 10) * 10);
const about = (v: number) => `about ${round100(v).toLocaleString("en-US")} MB/s`;

/** How a share reads: about half, about a third. */
function shareWords(share: number): string {
  if (share < 0.2) return "a fraction of";
  if (share < 0.4) return "about a third of";
  if (share < 0.62) return "about half";
  return "below";
}

/**
 * What the drive test found, in words: whether the drive reads as fast as one like it should, and if not, the likely
 * reason first. `maxTemp` is the drive's highest temperature during the test, `freePct` its free space before.
 */
export function diskVerdict(d: Pick<DriveMap, "media" | "link" | "model" | "soldGb">, speeds: DiskSpeeds, o: { maxTemp?: number; freePct?: number } = {}): { expect: DiskExpect; verdict: DiskVerdict } {
  const expect = driveExpect(d);
  if (d.media === "unknown" || !expect.read) {
    return { expect, verdict: { look: "info", headline: "Measured", share: 1, causes: [] } };
  }
  const name = shortDriveName({ model: d.model, soldGb: d.soldGb, media: d.media });
  const read = speeds.seqRead;
  const share = read / expect.read;
  const causes: TestCause[] = [];
  const l = d.link;
  if (expect.cap && read <= expect.cap.read * 1.12) {
    if (l && l.lanes < l.maxLanes) {
      causes.push({
        id: "lanes", text: `It runs on ${l.lanes} of its ${l.maxLanes} lanes, which carry ${about(expect.cap.read)} at most.`,
        next: `Move it to an M.2 slot that gives it all ${l.maxLanes} lanes: usually the top one, wired to the processor. Your board's manual says which slots share lanes.`,
      });
    }
    if (l && l.gen && l.maxGen && l.gen < l.maxGen) {
      causes.push({
        id: "gen", text: `Its slot runs PCIe ${l.gen}.0, though the drive can use PCIe ${l.maxGen}.0.`,
        next: `Use an M.2 slot that runs PCIe ${l.maxGen}.0, if your board has one. If none does, this is as fast as it goes here.`,
      });
    }
  }
  if (d.media === "ssd" && read > 120 && read <= SATA2_TOP) {
    causes.push({
      id: "sata2", text: `It reads at ${mbps(read)}, about the most an older SATA II port carries.`,
      next: "Plug it into a SATA 6 Gb/s port (the manual says which), and check the drive mode in the BIOS is AHCI, not IDE.",
    });
  }
  if (o.freePct != null && o.freePct < 10 && d.media !== "hdd") {
    causes.push({ id: "full", text: `It's nearly full: ${Math.round(o.freePct)}% free. SSDs slow down with little room to work in.`, next: "Free up space, so at least 10 to 15% is free." });
  }
  const slowsAt = DRIVE_SLOWS[d.media];
  if (o.maxTemp != null && o.maxTemp >= slowsAt) {
    causes.push({ id: "hot", text: `It reached ${Math.round(o.maxTemp)}°C during the test, where drives like it slow down to cool.`, next: "Give it more airflow, or a heatsink: many boards have an M.2 cover that is one." });
  }
  const linkSlow = causes.some((c) => c.id === "lanes" || c.id === "gen");
  const tooSlow = d.media === "hdd" ? read < expect.read * 0.5 : share < 0.5;
  const slow = linkSlow || causes.some((c) => c.id === "sata2") || tooSlow;
  if (slow && !causes.length) {
    causes.push(d.media === "hdd"
      ? { id: "hdd", text: "That's slower than hard drives usually read.", next: "Check its health on Storage; a drive that's wearing out slows down first." }
      : { id: "unknown", text: "Windows' readings show no reason for it.", next: `Compare with the read speed the maker gives for ${name}: some drives of this kind are rated lower.` });
  }
  const headline = !slow
    ? "As fast as it should be"
    : share < 0.62 ? `Running at ${shareWords(share)} the speed it should` : "Running slower than it should";
  return { expect, verdict: { look: slow ? "warn" : "good", headline, share: Math.round(share * 100) / 100, causes } };
}

// ----- A load test's readings -----

const num = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
const CORE_CLOCK = /^(?:[PE]-)?core #\d+$/i;

/** The readings a load test keeps, from one sensor snapshot. `chip` is the graphics card's name on a PC with two graphics chips. */
export function loadSample(snap: Snapshot, chip?: string): Omit<LoadSample, "s"> {
  const clocks = snap.sensors.filter((x) => x.hw === "cpu" && x.type === "clock" && x.value != null && CORE_CLOCK.test(x.name)).map((x) => x.value!);
  // The case and cooler fans, which the processor's heat drives; the graphics card's own fans only where there are none.
  const all = snap.sensors.filter((x) => x.type === "fan" && x.value != null);
  const own = all.filter((x) => x.hw === "board" || x.hw === "cooler");
  const fans = (own.length ? own : all).map((x) => x.value!);
  const duty = snap.sensors.filter((x) => (x.hw === "board" || x.hw === "cooler") && x.type === "control" && x.value != null).map((x) => x.value!);
  return {
    cpuTemp: num(cpuTemp(snap)?.value),
    cpuClock: clocks.length ? Math.round(clocks.reduce((a, b) => a + b, 0) / clocks.length) : null,
    cpuPower: num(findSensor(snap, "cpu", "power", /package/i)?.value),
    cpuLoad: num(findSensor(snap, "cpu", "load", /total/i)?.value),
    gpuTemp: num(gpuTemp(snap, chip)?.value),
    gpuClock: num(gpuSensor(snap, "clock", /^gpu core$|^gpu$/i, chip)?.value),
    gpuPower: num(gpuSensor(snap, "power", /package|board|^gpu power$/i, chip)?.value),
    gpuLoad: num(gpuSensor(snap, "load", /core|d3d 3d/i, chip)?.value),
    fan: fans.length ? Math.round(Math.max(...fans)) : null,
    fanPct: duty.length ? Math.round(Math.max(...duty)) : null,
  };
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const vals = (samples: readonly LoadSample[], k: keyof LoadSample) => samples.map((x) => x[k]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));

/** A clock for a sentence: "4.85 GHz", "2610 MHz" for a graphics core. */
export function clockText(mhz: number, part: "cpu" | "gpu"): string {
  return part === "cpu" ? `${(mhz / 1000).toFixed(2)} GHz` : `${mhzDigits(mhz)} MHz`;
}

/** Seconds as a test's time: "40 s", "2 min 10 s". */
export function secondsText(s: number): string {
  const r = Math.round(s);
  if (r < 60) return `${r} s`;
  const m = Math.floor(r / 60), rest = r % 60;
  return rest ? `${m} min ${rest} s` : `${m} min`;
}

/** A clock that fell this share from where it started counts as slowing down. */
const SLOWED = 0.08;
/** A part this close to its limit counts as at it. */
const AT_LIMIT = 2;
/** Under this average load the test didn't really load the part. */
const LOW_LOAD = 70;

export interface PartInput {
  part: "cpu" | "gpu";
  name: string;
  /** Its temperature limit, °C. */
  limit?: number;
  /** The limit is only usual for parts like it: it counts against the part only together with a clock that fell. */
  limitGuess?: boolean;
  /** A processor's base speed, MHz: the one its maker promises under any load. */
  baseMhz?: number;
  laptop: boolean;
  /** Events during the test, to blame on this part. */
  events: PCEvent[];
  /** The test ended because this part got too hot. */
  heatStop?: boolean;
  /** The helper couldn't load it (the graphics chip), in plain words. */
  error?: string;
}

/**
 * How one part held up under the load: whether it kept its clock, and if not, whether heat or its power limit slowed it.
 * The clock it started at is the middle of its first 20 seconds once it got going; the clock it settled at is the middle
 * of the last third. A part that reached its limit and lost 8% or more of its clock throttled.
 */
export function partVerdict(samples: readonly LoadSample[], p: PartInput): PartVerdict {
  const k = p.part === "cpu"
    ? { temp: "cpuTemp", clock: "cpuClock", power: "cpuPower", load: "cpuLoad" } as const
    : { temp: "gpuTemp", clock: "gpuClock", power: "gpuPower", load: "gpuLoad" } as const;
  const word = p.part === "cpu" ? "processor" : "graphics card";
  const base = { part: p.part, name: p.name, ...(p.limit ? { limit: p.limit } : {}) };
  if (p.error) return { ...base, look: "info", headline: "Not tested", sub: p.error, facts: [], next: [] };
  const dur = samples.length ? samples[samples.length - 1].s : 0;
  const going = samples.filter((x) => x.s >= 3);
  const temps = vals(going, k.temp), clocks = vals(going, k.clock), loads = vals(going, k.load), power = vals(going, k.power);
  const fans = vals(going, "fan"), duty = vals(going, "fanPct");
  if (!temps.length && !clocks.length) {
    return { ...base, look: "info", headline: "No readings", sub: `Rig couldn't read the ${word}'s temperature or clock, so it can't say how it held up.`, facts: [], next: [] };
  }
  const early = going.filter((x) => x.s <= Math.max(20, dur * 0.15));
  const late = going.filter((x) => x.s >= dur * 0.67);
  const start = median(vals(early, k.clock)), end = median(vals(late.length ? late : going, k.clock));
  const peak = temps.length ? Math.max(...temps) : null;
  const load = avg(loads);
  const hit = p.limit ? going.find((x) => typeof x[k.temp] === "number" && (x[k.temp] as number) >= p.limit! - AT_LIMIT) : undefined;
  const drop = start && end ? (start - end) / start : 0;
  const slowed = drop >= SLOWED;
  const atLimit = !!hit && (!p.limitGuess || slowed);
  const its = p.limit ? limitText(p.limit, p.part, p.limitGuess) : "";
  const fanPeak = fans.length ? Math.max(...fans) : null;
  const dutyPeak = duty.length ? Math.max(...duty) : null;

  const facts: TestFact[] = [];
  if (peak != null) facts.push({ label: "Hottest", value: `${Math.round(peak)}°C`, ...(p.limit ? { sub: `limit ${p.limitGuess ? "about " : ""}${p.limit}°C` } : {}), look: atLimit ? "warn" : "good" });
  if (start && end) facts.push({ label: "Clock", value: clockText(end, p.part), sub: slowed ? `from ${clockText(start, p.part)}` : "held", look: slowed ? "warn" : "good" });
  if (power.length) facts.push({ label: "Power", value: `${Math.round(median(power)!)} W`, sub: "while loaded" });
  if (load != null) facts.push({ label: "Load", value: `${Math.round(load)}%`, sub: "average", ...(load < LOW_LOAD ? { look: "warn" as const } : {}) });
  if (p.part === "cpu" && fanPeak != null) facts.push({ label: "Fans", value: `${fanPeak.toLocaleString("en-US")} rpm`, sub: dutyPeak != null && dutyPeak >= 95 ? "full speed" : "fastest", ...(dutyPeak != null && dutyPeak >= 95 ? { look: "warn" as const } : {}) });
  const clock = start && end ? { start: Math.round(start), end: Math.round(end) } : undefined;
  const throttle = hit && slowed ? { s: Math.round(hit.s), temp: Math.round(peak ?? (hit[k.temp] as number)) } : undefined;
  const out = { ...base, facts, ...(clock ? { clock } : {}), ...(throttle ? { throttle } : {}) };

  // What went wrong, worst first.
  const reset = p.events.find((e) => e.kind === "driver");
  const whea = p.events.find((e) => e.kind === "hardware");
  const crash = p.events.find((e) => e.kind === "crash" || e.kind === "shutdown");
  if (p.heatStop) {
    return { ...out, look: "bad", headline: `Too hot: Rig stopped the test at ${Math.round(peak ?? 0)}°C`, sub: `That's over ${p.limit ? its : "what it's made for"}, so Rig stopped before it got hotter.`,
      next: coolingSteps(p.part, p.laptop, true), ask: `My ${word} got too hot in Rig's load test (${Math.round(peak ?? 0)}°C). What should I check?` };
  }
  if (reset && p.part === "gpu") {
    return { ...out, look: "bad", headline: "The graphics driver reset during the test", sub: "The screen may have gone black for a moment. Under load, that points to the card, its power or its driver.",
      next: ["Update the graphics driver, or reinstall it clean.", "Check the card's power cables are pushed all the way in, with no splitters.", "If it's overclocked, set it back to stock and test again."], ask: "My graphics driver reset during Rig's load test. What should I check?" };
  }
  if (whea && p.part === "cpu") {
    return { ...out, look: "bad", headline: "Windows logged a hardware error during the test", sub: "Errors under load often come from an overclock, memory settings or power that isn't steady.",
      next: ["If the processor or memory is overclocked (including XMP or EXPO), set it back to default and test again.", "Update the BIOS.", "Run Windows' memory test."], ask: "Windows logged a hardware error during Rig's load test. What should I check?" };
  }
  if (crash && p.part === "cpu") {
    return { ...out, look: "bad", headline: "Something crashed during the test", sub: "A crash under load points to heat, power or an unstable setting.", next: ["Look at the crash in Problems, then ask Rig about it."], ask: "Something crashed during Rig's load test. What should I check?" };
  }
  if (load != null && load < LOW_LOAD) {
    return { ...out, look: "info", headline: "Didn't reach full load", sub: `It averaged ${Math.round(load)}%, so this test says little. Close other apps and try again.`, next: [] };
  }
  if (slowed && atLimit) {
    const t = secondsText(hit!.s);
    if (p.laptop) {
      return { ...out, look: "warn", headline: p.limitGuess ? `Slowed at ${Math.round(peak ?? p.limit!)}°C after ${t}` : `Slowed at ${its} after ${t}`, sub: `${clockText(start!, p.part)} → ${clockText(end!, p.part)}. Laptops are built to hold their limit this way; if it slows sooner than it used to, it needs cleaning.`,
        next: coolingSteps(p.part, true, false), ask: `My laptop's ${word} reached ${p.limit}°C after ${t} in Rig's load test and slowed down. Is that normal?` };
    }
    const hot = Math.round(peak ?? (hit![k.temp] as number));
    return { ...out, look: "warn", headline: `Slowed down at ${hot}°C after ${t}`, sub: `Its clock fell from ${clockText(start!, p.part)} to ${clockText(end!, p.part)} to keep it under its limit, so it's slower than it should be.`,
      next: coolingSteps(p.part, false, false, (dutyPeak != null && dutyPeak < 80) || (fanPeak != null && fanPeak < 900)), ask: `My ${word} throttled at ${hot}°C after ${t} in Rig's load test. How do I fix it?` };
  }
  // A desktop processor runs past its base speed in short bursts, then settles as its power limit is built to: Intel's
  // stock chips do after half a minute. Only one that ends under its base speed was held back.
  if (slowed && !p.laptop && p.baseMhz && end! >= p.baseMhz) {
    return { ...out, facts: facts.map((f) => (f.label === "Clock" ? { ...f, look: "good" as const } : f)), look: "good", headline: `Settled at ${clockText(end!, p.part)}, over its base speed`,
      sub: `It starts at ${clockText(start!, p.part)} in a burst, then holds to its power limit, as it's built to. Its base speed is ${clockText(p.baseMhz, p.part)}. ${Math.round(peak ?? 0)}°C at most.`, next: [] };
  }
  if (slowed) {
    return { ...out, look: "warn", headline: `Slowed to ${clockText(end!, p.part)} while still cool`, sub: `From ${clockText(start!, p.part)}, at ${Math.round(peak ?? 0)}°C: its power limit held it back, not heat.`,
      next: p.laptop
        ? ["Plug in the charger.", "Pick the best performance power mode in Windows' settings."]
        : ["Check the power plan isn't set to save power.", "Check the BIOS power limits are at their defaults."],
      ask: `My ${word} slowed to ${clockText(end!, p.part)} in Rig's load test while it stayed cool. Why?` };
  }
  if (atLimit) {
    return { ...out, look: "warn", headline: `Ran at full speed, but at ${its}`, sub: "It has no room to spare: dust or a warm room would slow it down.", next: coolingSteps(p.part, p.laptop, false) };
  }
  return { ...out, look: "good", headline: clock ? `Ran at full speed: ${clockText(clock.end, p.part)}` : "Held up well", sub: `${peak != null ? `${Math.round(peak)}°C at most${p.limit && !p.limitGuess ? `, well under ${its}` : ""}` : "No heat or errors"}${dur ? ` over ${secondsText(dur)}` : ""}.`, next: [] };
}

function coolingSteps(part: "cpu" | "gpu", laptop: boolean, hot: boolean, fansSlow?: boolean): string[] {
  if (laptop) return ["Use it on a hard, flat surface so the vents can breathe.", "Blow the dust out of the vents with short bursts of air.", ...(hot ? ["If it's a few years old, a repair shop can renew the thermal paste."] : [])];
  if (part === "gpu") return ["Clean the dust from the card's fans and the case's filters.", "Give the case more airflow: front fans pulling in, rear and top pushing out.", ...(hot ? ["If it's a few years old, the card's thermal paste may need renewing."] : [])];
  return [
    ...(fansSlow ? ["The fans stayed slow: check the cooler's fans (and pump, on a liquid cooler) are plugged into the CPU_FAN header and spin up."] : []),
    "Clean the dust from the cooler and the case's filters.",
    "Check the cooler sits firmly on the processor.",
    "If the thermal paste is a few years old, renew it.",
  ];
}

/** The parts a load test loads, with what the verdict needs from the PC. */
export function loadParts(pc: Pick<PC, "parts" | "kind">, target: LoadTarget): { part: "cpu" | "gpu"; name: string; limit?: number; limitGuess?: boolean; baseMhz?: number; laptop: boolean }[] {
  const out: ReturnType<typeof loadParts> = [];
  const cpu = pc.parts?.cpu, gpu = pc.parts?.gpu;
  const laptop = pc.kind === "laptop";
  if (target !== "gpu" && cpu) out.push({ part: "cpu", name: cpu.name, ...(cpu.limit ? { limit: cpu.limit } : {}), ...(cpu.baseMhz ? { baseMhz: cpu.baseMhz } : {}), laptop: laptop || mobileChip(cpu.name) });
  if (target !== "cpu" && gpu) out.push({ part: "gpu", name: gpu.name, ...(gpu.limit ? { limit: gpu.limit } : {}), ...(gpu.limitGuess ? { limitGuess: true } : {}), laptop });
  return out;
}

/** A part over its limit by HEAT_STOP_OVER for HEAT_STOP_SECONDS: the load test stops. Returns the part, or undefined. */
export function tooHot(samples: readonly LoadSample[], limits: { cpu?: number; gpu?: number }): "cpu" | "gpu" | undefined {
  if (!samples.length) return undefined;
  const last = samples[samples.length - 1].s;
  const recent = samples.filter((x) => x.s >= last - HEAT_STOP_SECONDS);
  if (recent.length < 2 || last - recent[0].s < HEAT_STOP_SECONDS - 1) return undefined;
  for (const part of ["cpu", "gpu"] as const) {
    const limit = limits[part];
    const key = part === "cpu" ? "cpuTemp" : "gpuTemp";
    if (limit && recent.every((x) => typeof x[key] === "number" && (x[key] as number) >= limit + HEAT_STOP_OVER)) return part;
  }
  return undefined;
}

/** A test's verdict in one word for a list: the worst of its parts. */
export function resultLook(r: TestResult): Look {
  if (r.kind === "disk") return r.verdict.look;
  if (r.stopped === "off") return "bad";
  const order: Look[] = ["bad", "warn", "good", "info"];
  return order.find((l) => r.parts.some((p) => p.look === l)) ?? "info";
}

/** What happened in a load test the PC didn't come through: "The PC turned off 2 min 10 s in". */
export const offHeadline = (r: Pick<LoadTestResult, "off" | "ranFor">) => `${r.off?.crash ? "Windows crashed" : "The PC turned off"} ${lasted(r.ranFor)} in`;

/** One line on a result, for a list or the chat: "990 PRO 2 TB reads at 3,420 MB/s, about half the speed it should". */
export function resultLine(r: TestResult): string {
  if (r.kind === "disk") return `${r.drive}: (${r.short}) reads at ${mbps(r.speeds.seqRead)}: ${r.verdict.headline.toLowerCase()}.`;
  if (r.stopped === "off") return `${offHeadline(r)}.${r.off?.hottest != null ? ` ${r.off.hottest}°C at most until then.` : ""}`;
  const parts = r.parts.map((p) => `${p.part === "cpu" ? "Processor" : "Graphics card"}: ${p.headline.charAt(0).toLowerCase()}${p.headline.slice(1)}`);
  return `${parts.join(". ") || "No readings"}.${r.stopped === "you" ? ` Stopped after ${secondsText(r.ranFor)}.` : ""}`;
}

/** Cleans results kept on disk or sent from elsewhere: only the fields Rig wrote, bounded. */
export function cleanResults(raw: unknown): TestResult[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((r): r is TestResult => !!r && typeof r === "object" && (r.kind === "disk" || r.kind === "load") && typeof r.id === "string" && typeof r.at === "number")
    .sort((a, b) => b.at - a.at).slice(0, TESTS_KEPT);
}
