import type { Manual, ManualDiagram, ManualHit, ManualPage, ManualTarget } from "../manuals";
import type { ManualFacts } from "../manualFacts";
import { describeCall } from "../actions";
import { suggestedOff } from "../startup";
import { appliedHelperStep, cardTier, checkStep, fixSteps, runRows, stepsTitle, type AppliedStep, type ApplyReply, type FixStep, type HelperStep, type PreviewReply, type RunResult, type Step, type UndoReply } from "../change";
import { demoApply, demoCards, demoTuneCards, demoUndoRecord, demoCardByNonce, demoCardByStep, demoCardByUndo, demoCardFor, demoPreview, demoSettingsRead, demoProposal, demoStep, demoUndo } from "./cards";
import { rangeMs, type ApplyMeta, type Change, type ChatEvent, type ChatMessage, type RigClient, type Range, type StepProgress } from "../client";
import { HISTORY_WINDOW_MS, type DiffRow, type Game, type HistoryPoint, type PC } from "../model";
import type { Inventory, Sensor, StorageScan, SystemFacts } from "../telemetry";
import { buildPC, type DayMax, type Identity } from "../view";
import { machineWord } from "../machineWord";
import { suggestUpgrades } from "../upgrades";
import type { GameRequirements } from "../canItRun";
import { demoRequirements, demoRequirementsFor } from "./requirements";
import { shopFor } from "../shop";
import { makeExport, type DataExport } from "../export";
import { simulate } from "./simulate";
import { activityAt, weekFor, type Activity } from "./schedule";
import { HistoryWindow } from "../history";
import { emptyAlertState, stepAlerts, USUAL, withAlerts, type AlertState } from "../alerts";
import { applyToFacts, demoNow, demoSaverPower } from "./apply";
import { batteryView } from "../battery";
import { CHARGE_SETTING, chargeReadable, type ChargeRead } from "../chargeLimit";
import { firmwareMakerOf } from "../firmware";
import { demoSleepLog } from "./battery";
import { MemoryStore } from "../local";
import { kvChats, memoryKV, type ChatStore } from "../chats";
import { demoPastChats } from "./chats";
import { Recorder } from "../recorder";
import { checkRequest, cleanEvents, cleanProcesses, eventTitle, limitsOf, toInfo, toRequest, type Recording, type RecordingInfo } from "../recordings";
import { appLink, stretchWords } from "../appLink";
import { cardChip, mainDrive } from "../limits";
import { demoBackground } from "./background";
import { isBackground } from "../background";
import { DEMO_RECORDING_ID, demoConversation, demoEvents, demoProcesses, demoRead, demoRecording } from "./logs";
import { DEMO_FULL_FREE_GB, DEMO_PROFILE as DEMO_PROFILE_PATH, demoCleanup, demoKnownFolders, demoScan, type DemoMoved } from "./storage";
import { canonicalMove, folderBlock, KEEP_FREE_GB, KNOWN_FOLDERS, type KnownFolder, type KnownFolderRead, type MoveFolderOp } from "../moveFolders";
import type { CleanupRead } from "../freeSpace";
import type { SettingsRead } from "../windowsSettings";
import { demoNetwork } from "./network";
import type { NetworkCheckReply } from "../network";
import type { DevicesReply } from "../devices";
import { demoDevices } from "./devices";
import { DemoManuals } from "./manualShelf";
import { demoAnswer } from "./answers";
import { makerName } from "../manualParts";
import atlasInv from "./fixtures/atlas.inventory.json";
import pebbleInv from "./fixtures/pebble.inventory.json";
import cometInv from "./fixtures/comet.inventory.json";
import atlasFacts from "./fixtures/atlas.facts.json";
import pebbleFacts from "./fixtures/pebble.facts.json";
import cometFacts from "./fixtures/comet.facts.json";

export { simulate } from "./simulate";
export { activityAt, type Activity } from "./schedule";
export { applyToFacts } from "./apply";
export { SimulatedLink } from "./link";
export { DEMO_RECORDING_ID, demoEvents, demoProcesses, demoRecording } from "./logs";
export { DemoManuals } from "./manualShelf";
export { demoScan } from "./storage";
export { demoNetwork } from "./network";
export { demoApply, demoCards, demoNativeCards, demoPreview, demoProposal, demoStep, demoTuneCards, demoUndo, demoUndoRecord, type AnyDemoCard, type DemoCard, type DemoNativeCard } from "./cards";
export { sampleBoardFacts, sampleBoardManual, sampleLaptopGuide, samplePartGuide, render as renderSampleManual } from "./manuals";
export { writePdf, PdfPage } from "./pdf";
export { demoRequirements, demoRequirementsFor } from "./requirements";
export { createDemoAi, resetDemoAi, DEMO_CLAUDE_CODE_VERSION, DEMO_CLAUDE_CODE_PATH, DEMO_MCP_APP, type DemoAiOptions } from "./ai";
/** The fixtures' safety readings were taken at a fixed time. Moved so they read as a few minutes ago, and every age stays as written. */
export function freshSecurity(facts: SystemFacts, now: number): SystemFacts {
  const s = facts.security;
  if (!s) return facts;
  const by = now - 5 * 60_000 - s.readAt;
  const at = (t: number | undefined) => (t == null ? t : t + by);
  return {
    ...facts,
    ...(facts.boots ? { boots: facts.boots.map((b) => ({ ...b, t: b.t + by })) } : {}),
    security: {
      ...s, readAt: s.readAt + by,
      updates: s.updates && { ...s.updates, lastInstalledAt: at(s.updates.lastInstalledAt), restartSince: at(s.updates.restartSince) },
      backup: s.backup && { ...s.backup, fileHistoryAt: at(s.backup.fileHistoryAt) },
      recovery: s.recovery && { ...s.recovery, restorePoints: s.recovery.restorePoints && { ...s.recovery.restorePoints, newestAt: at(s.recovery.restorePoints.newestAt) } },
    },
  };
}

export const fixtures = {
  atlas: { inv: atlasInv as Inventory, facts: atlasFacts as SystemFacts },
  pebble: { inv: pebbleInv as Inventory, facts: pebbleFacts as SystemFacts },
  /** A gaming laptop with two graphics chips: the Radeon built into its Ryzen, and an RTX 4060 that sleeps when nothing needs it. */
  comet: { inv: cometInv as Inventory, facts: cometFacts as SystemFacts },
};

const DAY_MS = 864e5;

/**
 * The charge limit as the helper's firmware read would give it, on a demo laptop made a Dell or HP (the demo's own
 * laptops are ASUS, which Rig doesn't set): off, until the demo's own change turns it on.
 */
function demoChargeRead(p: DemoPC): ChargeRead | null {
  const maker = firmwareMakerOf(p.inv.machine.manufacturer);
  if (!maker || !chargeReadable(p.inv)) return null;
  const on = p.changes.some((c) => c.status === "applied" && c.applied.some((a) => a.step.kind === "native" && a.step.op.name === "firmware" && a.step.op.setting === CHARGE_SETTING && a.step.op.value === "on"));
  return { maker, now: on ? "on" : "off", canSet: true };
}

interface DemoPC { inv: Inventory; facts: SystemFacts; id: Identity; dust: number; dayMax: DayMax; seen?: Record<string, [number, number]>; changes: Change[]; alerts: AlertState; recent?: { at: number; points: HistoryPoint[] }; today?: { at: number; points: HistoryPoint[] }; windows?: Map<number, HistoryPoint>; recorder: Recorder; scene?: Scene; recListeners: Set<(list: RecordingInfo[]) => void>; scan: StorageScan; bg?: { at: number; recs: Recording[] }; making?: Promise<Recording[]>; /** Until then memory ran five points higher, about 1.6 GB on Atlas: before its kept Widgets change. With the day-to-day spread, Tune measures 4 to 6 points, always over a gigabyte. */ heavierUntil?: number; /** Atlas's C: nearly full, as the web demo shows it. */ full?: boolean; /** Known folders moved in the demo and not undone, each with its undo id. */ moves: (DemoMoved & { id: KnownFolder; undoId: string })[]; /** A folder move copying now: its bytes and when it started, for the progress bar. */ copying?: { total: number; at: number; ms: number } }

/**
 * A busy moment the slow-or-loud check sets going, so it has something to find. `unplugged`: the laptop came off the
 * charger then, at `level` percent, and drains from there.
 */
interface Scene { until: number; act: Activity; unplugged?: { at: number; level: number; watts: number } }

/** Comet's moment: unplugged in a lecture, Baldur's Gate 3 running on the built-in Radeon, the power mode saving battery. */
const COMET_SCENE: Activity = { cpu: 0.45, gpu: 0.9, game: "Baldur's Gate 3", chip: "built-in" };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const uid = () => Math.random().toString(36).slice(2, 10);

const demoGames: Game[] = [
  { id: "cp2077", name: "Cyberpunk 2077", res: "2560 × 1440", now: { avg: 78, low: 61 }, tuned: { avg: 96, low: 74 }, settings: [["DLSS", "Off", "Quality"], ["Ray tracing", "Ultra", "Medium"], ["Crowd density", "High", "Medium"]], measured: "Sample numbers in the demo" },
  { id: "cs2", name: "Counter-Strike 2", res: "2560 × 1440", now: { avg: 312, low: 168 }, tuned: { avg: 341, low: 205 }, settings: [["NVIDIA Reflex", "On", "On + Boost"], ["Shader detail", "High", "Low"]], measured: "Sample numbers in the demo" },
];

/** A whole Rig backend in memory, for the website's demo and for development. */
function see(seen: Record<string, [number, number]>, s: Sensor) {
  if (s.value == null) return;
  const [lo, hi] = seen[s.id] ?? [s.value, s.value];
  seen[s.id] = [Math.min(lo, s.value), Math.max(hi, s.value)];
}

function fixesOnly(steps: Step[]): FixStep[] {
  return steps.map((s) => { if (s.kind !== "fix") throw new Error("A command step runs from its own card."); return s; });
}

/** The moments a demo history window reads the PC at. */
const sampled = (from: number) => [from, from + HISTORY_WINDOW_MS / 2];

export class DemoClient implements RigClient {
  /** How long approval steps and the chat's steps pretend to take, as a share of the website's pace. Tests set 0. */
  static pace = 1;
  readonly kind = "demo" as const;
  readonly caps = { local: true, applyChanges: true };
  private pcs: Record<string, DemoPC>;
  private listeners = new Map<string, Set<(pc: PC) => void>>();
  private timer: ReturnType<typeof setInterval> | null = null;
  /** When the demo started: dust builds up over the month before it. */
  private readonly born = Date.now();
  /** Manuals per PC, in memory. Atlas starts with its board manual found and read. */
  readonly shelf = new DemoManuals();
  /** Nonces work once, as they do in the helper. */
  private used = new Set<string>();
  /** Past Ask conversations, in memory. Atlas starts with a couple. Tests swap it, or take it away as on the website. */
  chatStore?: ChatStore = kvChats(memoryKV());

  /**
   * `atlasFull`: Atlas's C: is nearly full (58 GB free), with big Videos and Downloads folders and games on it and room on
   * its hard drive, as the website's demo shows it for the storage map's Make room panel. Tests leave it out.
   */
  constructor(opts: { atlasFull?: boolean } = {}) {
    const mk = (inv: Inventory, facts: SystemFacts, id: Identity, dust: number): DemoPC => {
      const full = !!opts.atlasFull && inv.machine.kind === "tower";
      if (full) inv = { ...inv, volumes: inv.volumes.map((v) => (v.letter === "C:" ? { ...v, freeGb: DEMO_FULL_FREE_GB } : v)) };
      const store = new MemoryStore();
      const recListeners = new Set<(list: RecordingInfo[]) => void>();
      // Atlas starts with the recording its example conversation asked for.
      const seed: Recording[] = inv.machine.kind === "tower" ? [demoRecording(inv, Date.now())] : [];
      void store.set("recordings", seed.map(toInfo));
      for (const r of seed) void store.set(`recording:${r.id}`, r);
      const recorder: Recorder = new Recorder({
        pcId: () => inv.machine.id, store, now: Date.now, limits: () => limitsOf(this.view(inv.machine.id)), chip: () => cardChip(inv),
        source: { events: async (since) => demoEvents(inv.machine.kind, Date.now(), since), processes: async () => demoProcesses(inv, Date.now()) },
        onChange: () => { const p = this.pcs[inv.machine.id]; if (p) recListeners.forEach((cb) => cb(this.recordingList(p))); },
      });
      return { inv: structuredClone(inv), facts: freshSecurity(structuredClone(facts), Date.now()), id, dust, dayMax: {}, changes: [], alerts: emptyAlertState(), recorder, recListeners, scan: demoScan(inv, Date.now() - 3 * 36e5, false, full), moves: [], ...(full ? { full } : {}) };
    };
    this.pcs = {
      // Atlas's owner already told Rig which graphics card it is, since Windows' ids don't name it, and which cooler: a
      // liquid cooler whose pump and fans run off the board's headers, so no sensor names it.
      "demo-atlas": mk(fixtures.atlas.inv, fixtures.atlas.facts, { name: "Atlas", accent: "#E8692E", picks: { gpu: "msi-ventus2x-4070s-oc", cooler: "arctic-lf3-360" } }, 1),
      "demo-pebble": mk(fixtures.pebble.inv, fixtures.pebble.facts, { name: "Pebble", accent: "#3C7BF0" }, 0),
      "demo-comet": mk(fixtures.comet.inv, fixtures.comet.facts, { name: "Comet", accent: "#7C5CE0" }, 0),
    };
    for (const c of demoPastChats("demo-atlas", "Atlas", Date.now())) void this.chatStore?.save(c);
    const board = this.pcs["demo-atlas"].inv.board;
    this.shelf.seed("demo-atlas", { part: "motherboard", kind: "motherboard", maker: makerName(board.manufacturer), model: board.product, source: "detected" });
    const day = 864e5;
    this.pcs["demo-atlas"].changes.push({
      id: "seed1", machineId: "demo-atlas", at: new Date(Date.now() - 5 * day).toISOString(), title: "Turned off NVIDIA Broadcast at startup", by: "rig", status: "applied",
      why: "It started with Windows but you never use it.", result: "", diff: [["NVIDIA Broadcast", "Starts with Windows", "Off"]],
      tier: 1, applied: [{ step: { kind: "fix", call: { kind: "startup.app", name: "NVIDIA Broadcast", enabled: false } }, undo: { kind: "fix", call: { kind: "startup.app", name: "NVIDIA Broadcast", enabled: true } }, rows: [["NVIDIA Broadcast", "Starts with Windows", "Off"]] }],
    });
    // Turning Widgets off two weeks ago freed memory, so Tune and Changes have a kept change that measured lighter.
    const widgets = demoTuneCards.find((c) => c.key === "widgets")!;
    const widgetsAt = Date.now() - 14 * day;
    this.pcs["demo-atlas"].heavierUntil = widgetsAt;
    this.pcs["demo-atlas"].changes.push({
      id: "seed2", machineId: "demo-atlas", at: new Date(widgetsAt).toISOString(), title: widgets.title, by: "you", status: "applied",
      why: "You chose to stop apps running in the background.", result: "", diff: [["Widgets", "Not set", "Off"]], tier: 2,
      applied: [{ step: { kind: "command", cmd: widgets.cmd }, undo: demoUndoRecord(widgets), rows: [["Widgets", "Not set", "Off"]] }],
    });
  }

  private view(id: string): PC {
    const p = this.pcs[id];
    const now = Date.now();
    const snap = this.snapshot(p, now);
    for (const s of snap.sensors) if (s.type === "temperature" && s.value != null) p.dayMax[s.id] = Math.max(p.dayMax[s.id] ?? 0, s.value);
    // Lowest and highest of each sensor since Rig started, as the hardware monitor keeps them. The demo "started" six hours ago.
    if (!p.seen) {
      p.seen = {};
      for (let t = now - 6 * 36e5; t < now; t += HISTORY_WINDOW_MS / 2) for (const s of simulate(p.inv, t, { dust: p.dust }).sensors) see(p.seen, s);
    }
    for (const s of snap.sensors) { see(p.seen, s); [s.min, s.max] = p.seen[s.id] ?? [null, null]; }
    // The alerts read a month of history only for its games ("hotter than usual" compares a game with itself), so the
    // demo works out just the windows with a game in them: about one in eight, and the first open doesn't wait on the rest.
    if (!p.recent || now - p.recent.at > HISTORY_WINDOW_MS) p.recent = { at: now, points: this.points(p, now - USUAL.baselineFrom * 864e5, now, (from) => sampled(from).some((at) => activityAt(weekFor(p.inv), at).game)) };
    const { state, alerts } = stepAlerts(p.alerts, { inv: p.inv, snap, history: p.recent.points, now });
    p.alerts = state;
    // A laptop's last week of sleeps, as its background recorder would have logged them.
    const sleep = demoSleepLog(p.inv, now);
    const { findings: _f, ...pc } = buildPC(p.inv, snap, p.facts, p.id, p.dayMax, { scan: p.scan, sleep });
    // The battery page reads today's history (at least the last day, for how long it sits on the charger, and the hour
    // before midnight, for a stretch that started late last night) and the power settings, which the rest of the demo view goes without. Only laptops have one, and only today's windows are worked out.
    if (p.inv.machine.kind === "laptop" && (!p.today || now - p.today.at > HISTORY_WINDOW_MS)) {
      const midnight = new Date(now).setHours(0, 0, 0, 0);
      p.today = { at: now, points: this.points(p, Math.min(midnight - 36e5, now - DAY_MS), now) };
    }
    const battery = batteryView(p.inv, snap, p.facts, { history: p.today?.points ?? [], power: demoSaverPower(p.inv, p.facts), now, sleep, charge: demoChargeRead(p) });
    return withAlerts({ ...pc, ...(battery ? { battery } : {}), lastSync: `Demo ${machineWord(pc.kind)}` }, alerts);
  }

  /** A demo PC's readings now: its weekly schedule, or the busy moment the slow-or-loud check set going. */
  private snapshot(p: DemoPC, now: number) {
    const scene = p.scene && now < p.scene.until ? p.scene : undefined;
    const off = scene?.unplugged, fullWh = p.inv.battery?.fullWh ?? 60;
    const battery = off ? { state: "discharging" as const, watts: off.watts, level: Math.max(5, off.level - ((now - off.at) / 36e5) * (off.watts / fullWh) * 100) } : undefined;
    return simulate(p.inv, now, { dust: p.dust, activity: scene?.act, battery });
  }

  /**
   * The busiest apps on a demo PC. So "Why is it slow or loud?" has something to find whenever it's tried, checking Atlas
   * finds it in a game with a Windows Security scan running beside it: in its evening game if it's playing one, else in
   * Cyberpunk for the next quarter of an hour, which its readings and Home show too. Checking Comet finds it unplugged for
   * the next quarter of an hour, with Baldur's Gate 3 on its built-in graphics.
   */
  async processes(id: string) {
    const p = this.pcs[id];
    if (!p) return null;
    const now = Date.now();
    // Checking the gaming laptop finds it unplugged, with a game Windows sent to the built-in graphics.
    if (weekFor(p.inv) === "gaming") {
      if (!(p.scene && now < p.scene.until)) { p.scene = { until: now + 15 * 60_000, act: COMET_SCENE, unplugged: { at: now, level: 46, watts: 38 } }; this.emit(id); }
      return cleanProcesses(demoProcesses(p.inv, now, p.scene.act), Infinity, cardChip(p.inv));
    }
    if (p.inv.machine.kind !== "tower") return cleanProcesses(demoProcesses(p.inv, now), Infinity, cardChip(p.inv));
    const act = p.scene && now < p.scene.until ? p.scene.act : activityAt(p.inv.machine.kind, now);
    if (!act.game) { p.scene = { until: now + 15 * 60_000, act: { cpu: 0.55, gpu: 1, game: "Cyberpunk 2077" } }; this.emit(id); }
    const playing = p.scene && now < p.scene.until ? p.scene.act : act;
    return [...demoProcesses(p.inv, now, playing), { name: "MsMpEng.exe", cpu: 9.6, memMb: 380 }].sort((a, b) => b.cpu - a.cpu);
  }

  private emit(id: string) { this.listeners.get(id)?.forEach((cb) => cb(this.view(id))); }

  /** Measures the demo drives again: running for a few seconds, then the same sizes, measured just now. */
  /** The demo's safe-to-clear places. Storage Sense reads as on once the demo's own card for it was applied and not undone. */
  async cleanupSizes(machineId: string): Promise<CleanupRead> {
    const p = this.pcs[machineId];
    if (!p) throw new Error("Open Rig on that PC to see what's safe to clear there.");
    await sleep(300 * DemoClient.pace);
    const on = p.inv.machine.kind === "laptop" || p.changes.some((c) => c.status === "applied" && c.applied.some((a) => a.undo.kind === "command" && a.undo.id === "undo-storageSense"));
    return demoCleanup(p.inv, Date.now(), on);
  }

  async measureDrives(machineId: string) {
    const p = this.pcs[machineId];
    if (!p) throw new Error("Open Rig on that PC to measure its drives.");
    if (p.scan.running) return;
    p.scan = { ...p.scan, running: true };
    this.emit(machineId);
    await sleep(4000);
    p.scan = demoScan(p.inv, Date.now(), false, p.full, p.moves);
    this.emit(machineId);
  }

  /** The connection check, after a pause like the real one's pings. Pebble's Wi-Fi is weak; Atlas is on a cable and fine. */
  async checkNetwork(machineId: string): Promise<NetworkCheckReply> {
    const p = this.pcs[machineId];
    if (!p) return { kind: "unsupported", reason: "elsewhere" };
    await sleep(2400 * DemoClient.pace);
    return { kind: "done", reading: demoNetwork(p.inv, Date.now()) };
  }

  /** Each demo PC's devices, after a short pause like the helper's read. */
  async devices(machineId: string): Promise<DevicesReply> {
    const p = this.pcs[machineId];
    if (!p) return { kind: "unsupported", reason: "elsewhere" };
    await sleep(300 * DemoClient.pace);
    return { kind: "done", read: demoDevices(p.inv, Date.now()) };
  }

  async account() { return { id: "demo", name: "You", email: "demo@rig.app" }; }
  async signOut() {}

  /** The demo PCs and a month of their made-up history, so the download can be tried. Deleting the demo account isn't offered. */
  async exportData(): Promise<DataExport> {
    const machines = await Promise.all(Object.entries(this.pcs).map(async ([id, p]) => ({
      id, view: this.view(id), inventory: p.inv, facts: p.facts, identity: { ...p.id },
      changes: await this.changes(id), games: await this.games(id), history: await this.history(id, "30d"),
      events: await this.events(id), recordings: [...await p.recorder.all(), ...await this.background(p)],
    })));
    return makeExport({ account: await this.account(), machines, notes: ["Made-up data from Rig's demo."] });
  }

  async machines(): Promise<PC[]> {
    const live = Object.keys(this.pcs).map((id) => this.view(id));
    const den: PC = { id: "demo-den", name: "Den PC", kind: "tower", accent: "#2E9E6B", nickname: "Family desktop", os: "Windows 10 Home 22H2", health: 64, lastSync: "Last seen 3 days ago", online: false, summary: "Windows 10 no longer gets security updates." };
    return [...live, den];
  }

  watch(id: string, cb: (pc: PC) => void) {
    if (!this.pcs[id]) return () => {};
    const set = this.listeners.get(id) ?? new Set();
    set.add(cb);
    this.listeners.set(id, set);
    cb(this.view(id));
    this.timer ??= setInterval(() => this.listeners.forEach((_, k) => {
      this.emit(k);
      void this.pcs[k].recorder.tick(this.snapshot(this.pcs[k], Date.now()));
    }), 2000);
    return () => {
      set.delete(cb);
      if ([...this.listeners.values()].every((s) => s.size === 0) && this.timer) { clearInterval(this.timer); this.timer = null; }
    };
  }

  async rename(id: string, patch: Identity) { Object.assign(this.pcs[id].id, patch); this.emit(id); }

  /** Ten-minute windows over the range, recorded the way the desktop app records them. Dust builds up over the month. */
  async history(id: string, range: Range): Promise<HistoryPoint[]> {
    const p = this.pcs[id];
    if (!p) return [];
    const now = Date.now();
    return this.points(p, now - rangeMs[range], now);
  }

  /** Each window is worked out once and kept, since a closed window never changes: a month is thousands of them. */
  private points(p: DemoPC, since: number, now: number, only?: (from: number) => boolean): HistoryPoint[] {
    const kept = p.windows ??= new Map();
    const first = Math.ceil(since / HISTORY_WINDOW_MS) * HISTORY_WINDOW_MS;
    const out: HistoryPoint[] = [];
    for (let from = first; from + HISTORY_WINDOW_MS <= now; from += HISTORY_WINDOW_MS) {
      if (only && !only(from)) continue;
      let point = kept.get(from);
      if (!point) {
        const dust = p.dust * Math.max(0, 1 - (this.born - from) / rangeMs["30d"]);
        const w = new HistoryWindow(from, cardChip(p.inv), mainDrive(p.inv)?.model, mainDrive(p.inv)?.number);
        for (const at of sampled(from)) w.add(demoRead(p.inv, at, now, dust));
        if (w.onBattery) for (const at of sampled(from)) w.addApps(demoProcesses(p.inv, at));
        point = w.point();
        if (p.heavierUntil && from < p.heavierUntil && point.mem != null) point = { ...point, mem: point.mem + 5 };
        kept.set(from, point);
      }
      out.push(point);
    }
    for (const from of kept.keys()) if (from < now - rangeMs["30d"] - HISTORY_WINDOW_MS) kept.delete(from);
    return out;
  }

  async upgrades(id: string) { return suggestUpgrades(this.pcs[id].inv); }
  async shop(id: string) { const p = this.pcs[id]; return p ? shopFor(p.inv) : null; }
  /** Samples read once from the Steam store, for a few games; others aren't in the demo. */
  async gameRequirements(game: string): Promise<GameRequirements | null> {
    await sleep(900);
    const r = demoRequirementsFor(game);
    if (!r) throw new Error(`The demo has requirements for ${demoRequirements.map((x) => x.game).join(", ").replace(/, ([^,]*)$/, " and $1")}. Try one of those.`);
    return r;
  }
  /** Atlas's sample frame rates, measured at its screen's size. Other demo PCs have none. */
  async games(id: string) { return this.pcs[id].inv.machine.kind === "tower" ? demoGames : []; }

  async events(id: string) { const p = this.pcs[id]; return p ? cleanEvents(demoEvents(p.inv.machine.kind, Date.now())) : []; }

  watchRecordings(id: string, cb: (list: RecordingInfo[]) => void) {
    const p = this.pcs[id];
    if (!p) return () => {};
    p.recListeners.add(cb);
    void p.recorder.load().then(() => p.recListeners.has(cb) && cb(this.recordingList(p)));
    return () => { p.recListeners.delete(cb); };
  }

  /** Atlas's background log, made again every few minutes so today's day log keeps up. It's made in the background, and
   * whoever watches the recordings hears again once it's there. */
  private background(p: DemoPC): Promise<Recording[]> {
    const now = Date.now();
    if (p.bg && Math.abs(now - p.bg.at) <= 5 * 60_000) return Promise.resolve(p.bg.recs);
    if (!p.making) {
      p.making = demoBackground(p.inv, now, p.dust, limitsOf(this.view(p.inv.machine.id))).then((recs) => {
        p.bg = { at: now, recs };
        p.making = undefined;
        p.recListeners.forEach((cb) => cb(this.recordingList(p)));
        return recs;
      }, (e) => { p.making = undefined; throw e; });
    }
    return p.making;
  }

  /** Recordings started by the person or the chat, then the background recorder's, newest first; one that's running stays on top. */
  private recordingList(p: DemoPC): RecordingInfo[] {
    const mine = p.recorder.list();
    if (!p.bg || Math.abs(Date.now() - p.bg.at) > 5 * 60_000) void this.background(p).catch(() => {});
    const bg = (p.bg?.recs ?? []).map(toInfo);
    const at = (r: RecordingInfo) => r.startedAt ?? Date.parse(r.createdAt);
    const live = (r: RecordingInfo) => r.state === "pending" || r.state === "recording";
    return [...mine.filter(live), ...[...mine.filter((r) => !live(r)), ...bg].sort((a, b) => at(b) - at(a))];
  }

  async recording(id: string, rid: string) {
    const p = this.pcs[id];
    if (!p) return null;
    if (isBackground(rid)) { const r = (await this.background(p)).find((x) => x.id === rid); return r ? structuredClone(r) : null; }
    await p.recorder.load();
    return p.recorder.get(rid) ?? null;
  }

  async startRecording(id: string, req: { reason: string; minutes: number; question?: string }, by: "you" | "rig" = "you"): Promise<RecordingInfo> {
    const checked = checkRequest(req, { id: uid(), by, now: new Date() });
    if (typeof checked === "string") throw new Error(checked);
    return this.pcs[id].recorder.start(checked);
  }

  async stopRecording(id: string, rid: string) { await this.pcs[id]?.recorder.stop(rid); }

  conversation(id: string) { return id === "demo-atlas" ? demoConversation(this.pcs[id].inv, Date.now()) : []; }

  async changes(id: string) { return [...(this.pcs[id]?.changes ?? [])].sort((a, b) => b.at.localeCompare(a.at)); }

  async preview(id: string, steps: Step[]): Promise<DiffRow[]> {
    const p = this.pcs[id];
    return fixesOnly(steps).map((s) => describeCall(s.call, p.facts, p.inv.displays, demoNow(p.inv, p.facts, s.call)));
  }

  async apply(id: string, steps: Step[], meta: ApplyMeta): Promise<Change> {
    const p = this.pcs[id];
    const rows = await this.preview(id, steps);
    await sleep(400 * DemoClient.pace);
    const applied: AppliedStep[] = fixesOnly(steps).map((step, i) => ({ step, undo: { kind: "fix", call: applyToFacts(p.inv, p.facts, step.call) }, rows: [rows[i]] }));
    const tier = cardTier(steps);
    const change: Change = { id: uid(), machineId: id, at: new Date().toISOString(), title: meta.title ?? stepsTitle(steps), by: meta.by, status: "applied", why: meta.why ?? "", result: "", diff: rows, tier: tier === "refused" ? 3 : tier, applied, from: meta.from };
    p.changes.unshift(change);
    this.emit(id);
    return change;
  }

  /** The demo account's known folders, where they are now and how big, as the helper's worker would read them. */
  async knownFolders(machineId: string): Promise<KnownFolderRead> {
    const p = this.pcs[machineId];
    if (!p) throw new Error("Open Rig on that PC to see its folders.");
    await sleep(250 * DemoClient.pace);
    return { folders: demoKnownFolders(p.inv, !!p.full, Object.fromEntries(p.moves.map((m) => [m.id, m.to]))) };
  }

  /** How far the demo's folder move has come: it copies at a steady pace for a few seconds. */
  async stepProgress(machineId: string): Promise<StepProgress | null> {
    const c = this.pcs[machineId]?.copying;
    if (!c) return null;
    const share = c.ms > 0 ? Math.min(1, (Date.now() - c.at) / c.ms) : 1;
    return { done: Math.round(c.total * share), total: c.total };
  }

  /** Where a known folder is in the demo, and where a move would take it: the helper's read for the card. */
  private moveRead(p: DemoPC, op: MoveFolderOp): { line: string; folder: ReturnType<typeof demoKnownFolders>[number]; target: string } {
    const folder = demoKnownFolders(p.inv, !!p.full, Object.fromEntries(p.moves.map((m) => [m.id, m.to]))).find((f) => f.id === op.folder)!;
    const target = op.to.length === 1 ? `${op.to}:\\Users\\Alex\\${KNOWN_FOLDERS[op.folder].name}` : op.to;
    return { line: folder.path === target ? folder.path : `${folder.path}\nto ${target}`, folder, target };
  }

  /** Why the demo's helper wouldn't move this folder, in its words, when it wouldn't. */
  private moveRefusal(p: DemoPC, op: MoveFolderOp, folder: { path: string; gb: number; oneDrive?: boolean }): string | null {
    const name = KNOWN_FOLDERS[op.folder].name;
    if (folder.oneDrive) return folderBlock({ kind: "folder", id: op.folder, name, gb: folder.gb, oneDrive: true })!.why;
    const letter = `${op.to.charAt(0)}:`;
    if (folder.path.toUpperCase().startsWith(letter.toUpperCase())) return `${name} is already on ${letter}`;
    const vol = p.inv.volumes.find((v) => v.letter.toUpperCase() === letter.toUpperCase());
    if (!vol) return `Rig can't find ${letter} on this PC.`;
    if (vol.freeGb - folder.gb < KEEP_FREE_GB) return `${letter} has ${Math.round(vol.freeGb)} GB free, and ${name} needs ${Math.round(folder.gb)} GB with room to spare, so Rig didn't move it.`;
    return null;
  }

  /** Free space moves with a folder: `sign` 1 for the move, -1 for its undo. */
  private shiftSpace(p: DemoPC, m: DemoMoved, sign: 1 | -1) {
    p.inv = { ...p.inv, volumes: p.inv.volumes.map((v) => (v.letter === m.from ? { ...v, freeGb: v.freeGb + sign * m.gb } : v.letter === m.to ? { ...v, freeGb: v.freeGb - sign * m.gb } : v)) };
    p.scan = demoScan(p.inv, Date.now(), false, p.full, p.moves);
  }

  private movePreview(p: DemoPC, step: HelperStep, tainted: boolean): PreviewReply {
    const verdict = checkStep(step, { tainted });
    if (verdict.status === "refused") return { outcome: "refused", verdict };
    const op = canonicalMove((step as Extract<HelperStep, { kind: "native" }>).op as unknown as Record<string, unknown>) as MoveFolderOp;
    const { line, folder } = this.moveRead(p, op);
    const no = this.moveRefusal(p, op, folder);
    if (no) return { outcome: "refused", verdict: { status: "refused", why: "refused", refused: `Rig couldn't read what this would change, so there is nothing to approve. ${no}`, commands: [], rulesVersion: verdict.rulesVersion } };
    const nonce = `demo-move-${uid()}`;
    this.movesWaiting.set(nonce, { step, read: line });
    return { outcome: "ready", nonce, expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(), verdict, read: line, touches: [] };
  }

  /** Previewed folder moves by nonce, until applied. */
  private movesWaiting = new Map<string, { step: HelperStep; read: string }>();

  private async moveApply(id: string, p: DemoPC, nonce: string, meta: ApplyMeta): Promise<ApplyReply> {
    const waiting = this.movesWaiting.get(nonce);
    if (!waiting || this.used.has(nonce)) return { outcome: "expired" };
    this.used.add(nonce);
    this.movesWaiting.delete(nonce);
    const step = waiting.step as Extract<HelperStep, { kind: "native" }>;
    const op = step.op as MoveFolderOp;
    const { folder, target } = this.moveRead(p, op);
    const ms = 5000 * DemoClient.pace;
    p.copying = { total: Math.round(folder.gb * 1024 ** 3), at: Date.now(), ms };
    await sleep(ms);
    p.copying = undefined;
    const undoId = `undo-move-${uid()}`;
    const m = { id: op.folder, name: KNOWN_FOLDERS[op.folder].name, gb: folder.gb, from: `${folder.path.charAt(0).toUpperCase()}:`, to: `${target.charAt(0).toUpperCase()}:`, undoId };
    p.moves.push(m);
    this.shiftSpace(p, m, 1);
    const result: RunResult = { before: waiting.read, after: target, touches: [], output: "", alsoChanged: [] };
    const undo = { kind: "native" as const, id: undoId, outside: [], fingerprint: `demo-${undoId}`, restorePoint: { seq: 42, name: `Rig: before "${meta.title ?? stepsTitle([step])}"`, at: new Date().toISOString() } };
    const rows = runRows(result, step);
    p.changes.unshift({
      id: uid(), machineId: id, at: new Date().toISOString(), title: meta.title ?? stepsTitle([step]), by: meta.by, status: "applied", why: meta.why ?? "", result: "", diff: rows,
      tier: 2, applied: [appliedHelperStep(step, undo, rows, { before: result.before, after: result.after })], from: meta.from,
    });
    this.emit(id);
    return { outcome: "applied", result, undo };
  }

  private async moveUndo(id: string, p: DemoPC, undoId: string): Promise<UndoReply> {
    const at = p.moves.findIndex((m) => m.undoId === undoId);
    const c = p.changes.find((x) => x.applied.some((a) => a.undo.kind !== "fix" && a.undo.id === undoId));
    if (at < 0 || !c || c.status === "undone") return { outcome: "unknown" };
    const m = p.moves[at];
    const back = p.inv.volumes.find((v) => v.letter === m.from);
    if (back && back.freeGb - m.gb < KEEP_FREE_GB) {
      return { outcome: "failed", error: `${m.from} has ${Math.round(back.freeGb)} GB free, and ${m.name} needs ${Math.round(m.gb)} GB there with room to spare. Make room on ${m.from} first. Nothing moved.` };
    }
    p.copying = { total: Math.round(m.gb * 1024 ** 3), at: Date.now(), ms: 4000 * DemoClient.pace };
    await sleep(4000 * DemoClient.pace);
    p.copying = undefined;
    p.moves.splice(at, 1);
    this.shiftSpace(p, m, -1);
    c.status = "undone";
    this.emit(id);
    return { outcome: "undone", printed: `${DEMO_PROFILE_PATH}\\${m.name}`, left: [] };
  }

  /** Reads the way the helper would for one of the demo's example changes. */
  async previewStep(id: string, step: HelperStep, tainted = false): Promise<PreviewReply> {
    if (step.kind === "native" && step.op.name === "moveKnownFolder" && this.pcs[id]) {
      await sleep(300 * DemoClient.pace);
      return this.movePreview(this.pcs[id], step, tainted);
    }
    const card = demoCardByStep(step);
    if (!this.pcs[id] || !card) throw new Error("The demo can only read its own example changes.");
    await sleep(300 * DemoClient.pace);
    return demoPreview(card, tainted);
  }

  /** The settings page's reads on the demo PC: Windows as it comes, with the changes made here that are still made. */
  async readSettings(id: string): Promise<SettingsRead> {
    const p = this.pcs[id];
    if (!p) throw new Error("The demo can only read its own PCs.");
    await sleep(300 * DemoClient.pace);
    return demoSettingsRead(p.changes);
  }

  /** Answers the way the helper would for one of the demo's example changes. Nothing on the demo PC changes. */
  async applyStep(id: string, nonce: string, meta: ApplyMeta): Promise<ApplyReply> {
    const p = this.pcs[id];
    if (p && nonce.startsWith("demo-move-")) return this.moveApply(id, p, nonce, meta);
    const card = demoCardByNonce(nonce);
    if (!p || !card || this.used.has(nonce)) return { outcome: "expired" };
    this.used.add(nonce);
    await sleep(400 * DemoClient.pace);
    const reply = demoApply(card);
    if (reply.outcome !== "applied") return reply;
    const step = demoStep(card);
    const rows = runRows(reply.result, step);
    const tier = cardTier([step]);
    p.changes.unshift({
      id: uid(), machineId: id, at: new Date().toISOString(), title: meta.title ?? card.title, by: meta.by, status: "applied", why: meta.why ?? "", result: "", diff: rows,
      tier: tier === "refused" ? 3 : tier, applied: [appliedHelperStep(step, reply.undo, rows, { before: reply.result.before, after: reply.result.after })], from: meta.from,
    });
    this.emit(id);
    return reply;
  }

  async undoStep(id: string, undoId: string, force?: boolean): Promise<UndoReply> {
    if (this.pcs[id] && undoId.startsWith("undo-move-")) return this.moveUndo(id, this.pcs[id], undoId);
    const card = demoCardByUndo(undoId);
    const c = this.pcs[id]?.changes.find((x) => x.applied.some((a) => a.undo.kind !== "fix" && a.undo.id === undoId));
    if (!card || !c || c.status === "undone") return { outcome: "unknown" };
    await sleep(300 * DemoClient.pace);
    if (card.drifts && !force) return { outcome: "drifted", changed: card.drifts };
    c.status = "undone";
    this.emit(id);
    return demoUndo(card);
  }

  async undo(id: string, changeId: string) {
    const p = this.pcs[id];
    const c = p.changes.find((x) => x.id === changeId)!;
    [...c.applied].reverse().forEach((a) => { if (a.undo.kind === "fix") applyToFacts(p.inv, p.facts, a.undo.call); });
    c.status = "undone";
    this.emit(id);
    return { ...c };
  }

  async redo(id: string, changeId: string) {
    const p = this.pcs[id];
    const c = p.changes.find((x) => x.id === changeId)!;
    c.applied = c.applied.map((a) => (a.step.kind === "fix" ? { ...a, step: a.step, undo: { kind: "fix", call: applyToFacts(p.inv, p.facts, a.step.call) } } : a));
    c.status = "applied";
    this.emit(id);
    return { ...c };
  }

  // ----- Manuals -----
  async manuals(id: string): Promise<Manual[]> { return this.shelf.list(id); }
  async findManual(id: string, target: ManualTarget): Promise<Manual | null> { return this.shelf.find(id, target); }
  /** The file itself stays with the screens (their copy on this device); the demo only records that it was added. */
  async addManualLink(id: string, target: ManualTarget, url: string): Promise<Manual> { return this.shelf.link(id, target, url); }
  async addManualFile(id: string, target: ManualTarget, file: { name: string; bytes: number }): Promise<Manual> { return this.shelf.add(id, target, file); }
  async manualFile(id: string, mid: string): Promise<ArrayBuffer> { await sleep(300); return this.shelf.file(id, mid); }
  async saveManualPages(id: string, mid: string, pages: ManualPage[], diagrams: ManualDiagram[]): Promise<Manual> { return this.shelf.save(id, mid, pages, diagrams); }
  async searchManuals(id: string, q: string, opts?: { manualId?: string; limit?: number }): Promise<ManualHit[]> { return this.shelf.search(id, q, opts); }
  async manualPage(id: string, mid: string, n: number): Promise<ManualPage | null> { return this.shelf.page(id, mid, n); }
  async removeManual(id: string, mid: string): Promise<void> { return this.shelf.remove(id, mid); }
  async manualFacts(id: string, mid: string): Promise<ManualFacts | null> { return this.shelf.facts(id, mid); }

  async chat(id: string, history: ChatMessage[], onEvent: (e: ChatEvent) => void, signal?: AbortSignal) {
    const p = this.pcs[id];
    const q = history[history.length - 1]?.text.toLowerCase() ?? "";
    const say = async (text: string) => {
      for (const w of text.split(/(?<= )/)) { if (signal?.aborted) return; onEvent({ type: "text", text: w }); await sleep(18); }
    };
    // What Rig is doing, a beat at a time, as the real answers show it.
    const doing = async (text: string, brief?: true) => { if (signal?.aborted) return; onEvent({ type: "activity", text, ...(brief ? { brief } : {}) }); await sleep(700 * DemoClient.pace); };
    const ready = () => doing("Getting a change ready for you to review");
    const display = p.inv.displays.find((d) => d.refreshHz < d.maxRefreshHz);
    const card = demoCardFor(q);
    await doing(`Looking over the readings from ${p.id.name ?? "your PC"}`, true);
    const refused = /steps to do this myself/.test(q) && demoCards.find((c) => c.steps);
    const answer = demoAnswer(history[history.length - 1]?.text ?? "", this.view(id), p.inv);
    if (refused) {
      await doing("Writing out the steps");
      await say("Here's how to do it yourself in Windows Security. Rig doesn't change anything.");
      onEvent({ type: "steps", steps: refused.steps! });
    } else if (answer) {
      for (const d of answer.doing) await doing(d);
      await say(answer.text);
      if (answer.steps) { await doing("Writing out the steps"); onEvent({ type: "steps", steps: answer.steps }); }
      if (answer.sources) onEvent({ type: "sources", sources: answer.sources });
    } else if (card?.key === "restartToFirmware") {
      await doing("Reading your BIOS settings");
      await say(card.says);
      await doing("Writing out the steps");
      onEvent({ type: "steps", steps: card.steps!, firmwareSetup: true });
    } else if (card) {
      await say(card.says);
      await ready();
      onEvent({ type: "proposal", proposal: demoProposal(card, uid()) });
    } else if (/recording|what did (it|rig) find/.test(q)) {
      await p.recorder.load();
      const done = p.recorder.list().find((r) => r.state === "done" || r.state === "cancelled");
      if (done?.id === DEMO_RECORDING_ID) {
        await doing("Reading what the recording caught");
        await doing("Checking Windows' logs for graphics driver resets");
        const rec = (await p.recorder.get(done.id))!;
        const reset = rec.events[0];
        const gpu = rec.samples.filter((s) => s.t < reset.t).at(-1)?.gpu ?? 85;
        const limit = limitsOf(this.view(id)).gpu ?? 88;
        const at = new Date(reset.t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
        await say(`Found it. At ${at} Windows logged that the graphics driver stopped responding and recovered. That's the black screen.\n\nIt wasn't random: the graphics card had been climbing for half an hour and was at ${gpu}°C, ${limit - gpu}° under its ${limit}°C limit, running flat out in Cyberpunk 2077. Its load fell to 4% for about twenty seconds, then the game carried on. The same reset is in the log from a week earlier, also on a Cyberpunk evening.\n\nA card that runs this close to its limit at the same settings usually has dust in the way. Clean the intake filters first; if it still happens, a clean install of the graphics driver is the next step.`);
        await doing("Writing out the steps");
        onEvent({ type: "steps", steps: ["Shut down and unplug the PC.", "Take off the front panel and rinse or vacuum the mesh filter.", "Blow the dust out of the graphics card's fans with short bursts of air.", "Play again and check Logs: the card should stay under 80°C."] });
        onEvent({ type: "sources", sources: [
          { label: "Recording, 45 minutes", kind: "Your PC", url: appLink({ kind: "recording", id: rec.id }) },
          { label: `${eventTitle(reset)}, ${at}`, kind: "Your PC", url: appLink({ kind: "event", t: reset.t, source: reset.source, id: reset.id }) },
        ] });
      } else if (done) {
        await say(`${done.headline ?? "Nothing unusual happened while Rig recorded."} This is the demo, so the readings are made up. Open Logs to see the recording's charts.`);
      } else {
        await say("There's no finished recording yet. When one finishes, I'll go through it here.");
      }
    } else if (DemoManuals.asksManual(q)) {
      await doing("Searching your manuals");
      await this.shelf.answer(id, p.id.name ?? "your PC", q, say, onEvent);
      // Where the case's cables go, the board view shows it too.
      if (/front panel|f_panel/.test(q) && this.view(id).board && p.inv.machine.kind !== "laptop") onEvent({ type: "sources", sources: [{ label: "Your board, Cables", kind: "Your PC", url: appLink({ kind: "part", part: "motherboard", tab: "cables" }) }] });
    } else if (/crash|black|freez|restart|blue ?screen|reboot|shut ?down|flicker/.test(q)) {
      await p.recorder.load();
      if (p.recorder.active()) {
        await say("I'm already recording. Check back when it finishes and I'll go through what it caught.");
      } else {
        await doing("Checking Windows' logs for crashes");
        await doing("Starting a recording");
        const info = await this.startRecording(id, { reason: "Watch temperatures, load and Windows events to catch it happening.", minutes: 1, question: history[history.length - 1]?.text }, "rig");
        const back = new Date(info.endsAt!).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
        await say(`I can't tell from the latest readings alone, so I've started recording: temperatures, how hard each part works, the busiest apps and anything Windows logs. Nothing on the PC changes.\n\nOn your own PC I'd record for half an hour or more. This is the demo, so it's one minute: check back at ${back}.`);
        onEvent({ type: "recording", request: toRequest(info), queued: false });
      }
    } else if (/startup|slow|boot/.test(q)) {
      await doing("Looking at your startup apps");
      const on = suggestedOff(p.facts.startupApps);
      await say(`${on.length} apps start with Windows that you can open yourself when you need them. Turning them off makes startup faster and frees memory. You can still open each one normally.`);
      await ready();
      const steps = fixSteps(on.map((a) => ({ kind: "startup.app", name: a.name, enabled: false })));
      onEvent({ type: "proposal", proposal: { id: uid(), title: stepsTitle(steps), steps, tier: 1, rows: await this.preview(id, steps), status: "waiting" } });
    } else if (display && /screen|monitor|smooth|(?<![a-z])hz\b|refresh|fps|stutter/.test(q)) {
      await doing("Looking at your displays");
      await say(`Your ${display.name} can run at ${display.maxRefreshHz} Hz, but Windows has it at ${display.refreshHz} Hz. That's a common default after a new cable or driver. Switching makes games and scrolling look smoother and changes nothing else.`);
      await ready();
      const steps = fixSteps([{ kind: "display.refreshRate", display: display.name, hz: display.maxRefreshHz }]);
      onEvent({ type: "proposal", proposal: { id: uid(), title: `Run ${display.name} at ${display.maxRefreshHz} Hz`, steps, tier: 1, rows: await this.preview(id, steps), status: "waiting" } });
    } else if (/graphics card/.test(q) && /up from/.test(q)) {
      // Home's finding about a part running warmer than it used to.
      await doing("Reading your temperature history");
      await doing("Comparing the same game, then and now");
      await say("It's warmer than it used to be in the same game at the same settings, so the card is working the same and cooling worse. That's almost always dust on the intake filters or in the card's fans. It's still under its limit, so nothing is wrong yet, and cleaning takes about ten minutes.");
      await doing("Writing out the steps");
      onEvent({ type: "steps", steps: ["Shut down and unplug the PC.", "Take off the front panel and rinse or vacuum the mesh filter.", "Blow the dust out of the graphics card's fans with short bursts of air.", "Play the same game again and check Logs: it should be back near its usual."] });
      onEvent({ type: "sources", sources: [{ label: "Your temperature history, 30 days", kind: "Your PC" }] });
    } else if (/what (did|has) rig change|last change|what changed/.test(q)) {
      await doing("Looking at what Rig changed");
      const [last] = await this.changes(id);
      if (!last) await say(`Rig hasn't changed anything on ${p.id.name ?? "this PC"} yet. Every change starts as a card you review, and you can undo it in Changes.`);
      else {
        const when = new Date(last.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
        await say(`The last change was "${last.title}" at ${when}${last.status === "undone" ? ", and it's undone now" : ""}. Open it to see the old and new values${last.status === "undone" ? "" : ", or undo it"} in Changes.`);
        onEvent({ type: "sources", sources: [{ label: `Change: ${last.title}`, kind: "Your PC", url: appLink({ kind: "change", id: last.id }) }] });
      }
    } else if (/loud|hot|fan|temp|noise|dust/.test(q)) {
      await doing("Looking at your temperatures");
      await doing("Looking at your fans");
      await doing("Reading your temperature history");
      // About noise, the loudest stretch last night, as a real answer cites it: Logs opens on it with the fans' charts.
      const night = new Date();
      night.setDate(night.getDate() - 1);
      const from = night.setHours(21, 40, 0, 0), to = from + 15 * 60_000;
      const loud = /loud|fan|noise/.test(q) ? stretchWords(from, to) : null;
      await say(`${loud ? `The fans were loudest last night from ${loud}, while the graphics card worked hard. ` : ""}Some noise while gaming is normal. A steady rise in graphics card temperature at the same settings usually means dust on the intake filters, and cleaning them takes about five minutes.`);
      await doing("Writing out the steps");
      onEvent({ type: "steps", steps: ["Shut down and unplug the PC.", "Take off the front panel; most pull off from the bottom edge.", "Slide the mesh filter out and rinse or vacuum it.", "Let it dry fully, then put it back."] });
      onEvent({ type: "sources", sources: [
        ...(loud ? [{ label: `${p.id.name ?? "Your PC"}'s readings, ${stretchWords(from, to, undefined, Date.now())}`, kind: "Your PC" as const, url: appLink({ kind: "logs", part: "fans", from, to, at: from + 8 * 60_000 }) }] : []),
        { label: "Your temperature history, 30 days", kind: "Your PC" },
      ] });
    } else {
      await say("This is the demo, so I'm answering from sample data. On your own PC I read your parts' manuals and live readings, and I can make fixes after you say yes. Try asking why it's loud, why startup is slow, or whether the screen could look smoother.");
    }
    onEvent({ type: "done" });
  }
}
