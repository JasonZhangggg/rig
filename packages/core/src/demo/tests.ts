// The demo's "Test my PC". Atlas's system drive sits in a slot that gives it 2 of its 4 lanes, so it reads at half the
// speed a 990 PRO should; its processor reaches its 89°C limit after about 40 seconds of load and throttles (the dust
// the demo builds up), while its graphics card holds its clock. Comet's processor holds its laptop limit by slowing down,
// and Pebble's is held back by its power limit while it stays cool. The tests run faster than real ones, so the demo
// doesn't keep anyone waiting minutes.
import type { PC } from "../model";
import type { Inventory, Sensor, Snapshot } from "../telemetry";
import { diskVerdict, driveOfLetter, loadParts, loadSample, partVerdict, type DiskSpeeds, type DiskTestResult, type HelperTestStart, type HelperTestState, type LoadSample, type LoadTarget, type LoadTestResult, type TestResult } from "../pcTest";
import { shortDriveName } from "../drivesNow";
import type { TestSource } from "../testRun";

const wobble = (t: number, period: number, amp: number) => Math.sin((t / period) * Math.PI * 2) * amp + Math.sin((t / (period * 0.37)) * Math.PI * 2) * amp * 0.4;
/** Rises from `from` toward `to`, most of the way in `tau` seconds. */
const rise = (s: number, from: number, to: number, tau: number) => to - (to - from) * Math.exp(-s / tau);

/** Each demo drive's speeds, by letter. */
export function demoDiskSpeeds(inv: Inventory, letter: string, jitter = true): DiskSpeeds {
  const vol = inv.volumes?.find((v) => v.letter?.toUpperCase().startsWith(letter.toUpperCase()));
  const disk = inv.disks.find((d) => d.number === vol?.disk) ?? inv.disks[0];
  const j = (v: number, spread = 0.02) => (jitter ? Math.round(v * (1 + (Math.random() - 0.5) * spread) * 10) / 10 : v);
  if (disk.media === "hdd") return { seqRead: j(178), seqWrite: j(171), rndRead: j(0.7, 0.1), rndWrite: j(1.4, 0.1) };
  if (/990 PRO/i.test(disk.model)) return { seqRead: j(3380), seqWrite: j(3150), rndRead: j(76), rndWrite: j(188) };
  if (/SN560/i.test(disk.model)) return { seqRead: j(3060), seqWrite: j(2790), rndRead: j(61), rndWrite: j(164) };
  if (disk.media === "nvme") return { seqRead: j(4150), seqWrite: j(3720), rndRead: j(58), rndWrite: j(171) };
  return { seqRead: j(540), seqWrite: j(495), rndRead: j(34), rndWrite: j(88) };
}

interface Curve { cpu: { temp: number; clock: number; power: number }; gpu: { temp: number; clock: number; power: number }; fan: number; duty: number }

/** A demo PC's key readings `s` seconds into a load test. */
function curve(inv: Inventory, s: number, target: LoadTarget): Curve {
  const cpuOn = target !== "gpu", gpuOn = target !== "cpu";
  const kind = inv.machine.kind === "laptop" ? (/Intel/i.test(inv.cpu.name) ? "pebble" : "comet") : "atlas";
  if (kind === "atlas") {
    // Reaches 89°C at about 40 s; from there it gives up clock to stay there, down to 4.4 GHz by 70 s.
    const temp = cpuOn ? Math.min(88.6, rise(s, 46, 95, 22)) + (s > 40 ? wobble(s, 9, 0.4) : 0) : 48 + wobble(s, 20, 1);
    const slow = cpuOn ? Math.max(0, Math.min(1, (s - 38) / 32)) : 0;
    const clock = cpuOn ? 5050 - slow * 650 + wobble(s, 7, 12) : 4600 + wobble(s, 5, 300);
    const gtemp = gpuOn ? rise(s, 41, 72, 35) + wobble(s, 11, 0.5) : 40;
    return {
      cpu: { temp, clock, power: cpuOn ? 88 - slow * 16 + wobble(s, 6, 1.2) : 22 },
      gpu: { temp: gtemp, clock: gpuOn ? 2640 + wobble(s, 8, 15) : 210, power: gpuOn ? 218 + wobble(s, 5, 4) : 14 },
      fan: Math.round(cpuOn ? Math.min(1860, 900 + s * 26) : 950), duty: cpuOn ? Math.min(100, 40 + s * 1.7) : 38,
    };
  }
  if (kind === "comet") {
    const temp = cpuOn ? Math.min(99.4, rise(s, 52, 108, 14)) + (s > 25 ? wobble(s, 7, 0.3) : 0) : 55;
    const slow = cpuOn ? Math.max(0, Math.min(1, (s - 24) / 30)) : 0;
    return {
      cpu: { temp, clock: cpuOn ? 4900 - slow * 1000 + wobble(s, 6, 15) : 4200, power: cpuOn ? 65 - slow * 20 + wobble(s, 5, 1) : 12 },
      gpu: { temp: gpuOn ? rise(s, 48, 77, 30) + wobble(s, 9, 0.4) : 45, clock: gpuOn ? 2370 + wobble(s, 7, 10) : 0, power: gpuOn ? 104 + wobble(s, 6, 2) : 3 },
      fan: Math.round(cpuOn || gpuOn ? Math.min(6200, 2400 + s * 90) : 2200), duty: 0,
    };
  }
  // Pebble: its power limit drops after its short boost, and it stays cool doing it.
  const slow = cpuOn ? Math.max(0, Math.min(1, (s - 28) / 12)) : 0;
  return {
    cpu: { temp: cpuOn ? rise(s, 48, 96, 10) - slow * 18 + wobble(s, 8, 0.6) : 50, clock: cpuOn ? 4500 - slow * 1400 + wobble(s, 6, 20) : 3800, power: cpuOn ? 64 - slow * 36 + wobble(s, 5, 1) : 9 },
    gpu: { temp: gpuOn ? rise(s, 48, 70, 20) : 45, clock: gpuOn ? 2250 + wobble(s, 7, 10) : 0, power: gpuOn ? 12 : 1 },
    fan: Math.round(cpuOn ? Math.min(5200, 2000 + s * 60) : 1900), duty: 0,
  };
}

/** A sensor snapshot `s` seconds into a demo load test, with just the readings a test keeps. */
export function demoLoadSnapshot(inv: Inventory, s: number, target: LoadTarget, at: number): Snapshot {
  const c = curve(inv, s, target);
  const sensors: Sensor[] = [];
  const add = (hw: Sensor["hw"], hwName: string, type: Sensor["type"], name: string, value: number) => sensors.push({ id: `/${hw}/${sensors.length}`, hw, hwName, type, name, value: Math.round(value * 10) / 10 });
  const cpu = inv.cpu.name;
  add("cpu", cpu, "temperature", /Intel/i.test(cpu) ? "CPU Package" : "Core (Tctl/Tdie)", c.cpu.temp);
  for (let i = 1; i <= Math.min(inv.cpu.cores, 16); i++) add("cpu", cpu, "clock", `Core #${i}`, c.cpu.clock + ((i * 37) % 60) - 30);
  add("cpu", cpu, "power", "Package", c.cpu.power);
  add("cpu", cpu, "load", "CPU Total", target === "gpu" ? 8 + wobble(s, 4, 3) : 99.6);
  const card = inv.gpus.find((g) => !g.integrated) ?? inv.gpus[0];
  if (card) {
    add("gpu", card.name, "temperature", "GPU Core", c.gpu.temp);
    // NVIDIA's clocks move in steps of 15 MHz.
    add("gpu", card.name, "clock", "GPU Core", Math.round(c.gpu.clock / 15) * 15);
    add("gpu", card.name, "power", "GPU Package", c.gpu.power);
    add("gpu", card.name, "load", "GPU Core", target === "cpu" ? 3 : 99);
  }
  const fans = inv.machine.kind === "laptop" ? "cooler" : "board";
  add(fans, inv.machine.kind === "laptop" ? "Laptop fans" : inv.board.product, "fan", "Fan #1", c.fan);
  if (c.duty) add(fans, inv.board.product, "control", "Fan #1", c.duty);
  return { at, sensors, elevated: true };
}

/** What a demo test looks like from the app, as the helper would answer: started at `begun`, running `speed` times faster. */
export function demoTestSource(o: { inv: () => Inventory; pc: () => PC; now: () => number; speed: number; pollMs: number }): TestSource {
  let run: { req: HelperTestStart; begun: number; stoppedAt?: number; speeds?: DiskSpeeds } | null = null;
  const elapsed = () => (run ? (((run.stoppedAt ?? o.now()) - run.begun) / 1000) * o.speed : 0);
  /** A demo drive test's steps, in test seconds: write, read, then random reads and writes. */
  const steps = [["write", 4], ["read", 8], ["random-read", 11], ["random-write", 14]] as const;
  const state = (): HelperTestState => {
    if (!run) return { running: false };
    const s = elapsed();
    if (run.req.kind === "disk") {
      const sp = run.speeds!;
      const done = run.stoppedAt != null || s >= 14;
      const phase = steps.find(([, until]) => s < until)?.[0] ?? "random-write";
      const past = (name: string) => done || steps.findIndex(([n]) => n === name) < steps.findIndex(([n]) => n === phase);
      return {
        running: !done, kind: "disk", phase, progress: Math.min(1, s / 14), ...(run.stoppedAt != null && s < 14 ? { stopped: true } : {}),
        disk: { drive: run.req.drive, mb: run.req.mb, ...(past("write") ? { seqWrite: sp.seqWrite } : {}), ...(past("read") ? { seqRead: sp.seqRead } : {}), ...(past("random-read") ? { rndRead: sp.rndRead } : {}), ...(past("random-write") ? { rndWrite: sp.rndWrite } : {}) },
      };
    }
    const card = o.inv().gpus.find((g) => !g.integrated) ?? o.inv().gpus[0];
    const total = run.req.seconds;
    return {
      running: run.stoppedAt == null && s < total, kind: "load", phase: "load", progress: Math.min(1, s / total), threads: o.inv().cpu.threads,
      ...(run.req.gpu && card ? { gpu: card.name } : {}), ...(run.stoppedAt != null ? { stopped: true } : {}),
    };
  };
  return {
    start: async (req) => {
      run = { req, begun: o.now(), ...(req.kind === "disk" ? { speeds: demoDiskSpeeds(o.inv(), req.drive) } : {}) };
      return state();
    },
    state: async () => state(),
    stop: async () => { if (run && run.stoppedAt == null) run.stoppedAt = o.now(); return state(); },
    snapshot: () => {
      if (!run) return null;
      const target: LoadTarget = run.req.kind === "load" ? (run.req.cpu && run.req.gpu ? "both" : run.req.gpu ? "gpu" : "cpu") : "cpu";
      return run.req.kind === "load" ? demoLoadSnapshot(o.inv(), elapsed(), target, o.now()) : { at: o.now(), sensors: [], elevated: true };
    },
    pc: o.pc,
    chip: () => undefined,
    now: o.now,
    speed: o.speed,
    pollMs: o.pollMs,
  };
}

/** The results a demo PC starts with: Atlas's drive test of each drive and its load test from two days ago. */
export function demoSeedResults(inv: Inventory, pc: PC, now: number): TestResult[] {
  if (inv.machine.kind !== "tower") return [];
  const day = 864e5;
  const at = now - 2 * day;
  const out: TestResult[] = [];
  for (const [letter, when] of [["C", at - 20 * 60_000], ["D", at - 18 * 60_000]] as const) {
    const d = driveOfLetter(pc, letter);
    if (!d) continue;
    const speeds = demoDiskSpeeds(inv, letter, false);
    const freePct = d.freeGb != null && d.sizeGb ? Math.round((d.freeGb / d.sizeGb) * 100) : undefined;
    const { expect, verdict } = diskVerdict(d, speeds, { maxTemp: d.media === "nvme" ? 58 : 41, freePct });
    out.push({ kind: "disk", id: `demo-disk-${letter}`, at: when, drive: letter, model: d.model, short: shortDriveName(d), media: d.media, ...(d.link ? { link: d.link } : {}), speeds, expect, verdict, maxTemp: d.media === "nvme" ? 58 : 41, ...(freePct != null ? { freePct } : {}) } satisfies DiskTestResult);
  }
  const samples: LoadSample[] = [];
  for (let s = 0; s <= 180; s += 2) samples.push({ s, ...loadSample(demoLoadSnapshot(inv, s, "both", at + s * 1000)) });
  const parts = loadParts(pc, "both").map((p) => partVerdict(samples, { ...p, events: [] }));
  out.push({ kind: "load", id: "demo-load", at, target: "both", minutes: 3, ranFor: 180, gpu: inv.gpus.find((g) => !g.integrated)?.name, samples, parts, events: [] } satisfies LoadTestResult);
  return out;
}
