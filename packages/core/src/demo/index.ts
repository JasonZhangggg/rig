import { DOWNLOAD_WORDS } from "../download";
import { manualLink, type Manual, type ManualDiagram, type ManualHit, type ManualPage, type ManualTarget } from "../manuals";
import { explainStop, oneEach, withExplained, type StopReason, type StopsExplained } from "../oneEach";
import { troubleNow } from "../health";
import type { ManualFacts } from "../manualFacts";
import { describeCall, type ActionCall } from "../actions";
import { newPlan, type Plan, type PlanPart } from "../plan";
import { RESTART_SECONDS } from "../restart";
import { checkRead, type PcRead, type PcReadResult } from "../reads";
import { suggestedOff } from "../startup";
import { appliedHelperStep, canonicalNative, cardTier, checkStep, fixSteps, runRows, stepsTitle, type AppliedStep, type ApplyReply, type FixStep, type HelperStep, type PreviewReply, type RestorePoint, type RunResult, type Step, type UndoReply } from "../change";
import { DEMO_OPTIMIZED, DEMO_SYSTEM_DISK, demoApply, demoCards, demoTuneCards, demoUndoRecord, demoCardByNonce, demoCardByStep, demoCardByUndo, demoCardFor, demoPreview, demoSettingsRead, demoProposal, demoStamp, demoStep, demoUndo, demoWindowsUpdateCard, rememberDemoCard, DEMO_DOWNLOAD_PAGE } from "./cards";
import { demoDriverCard, demoDrivers } from "./drivers";
import { demoUnits } from "./units";
import { TraceKeeper, TRACE_MS } from "../sensorTrace";
import { demoAppAfter, demoAppLine, demoCores, demoRunning } from "./running";
import { demoAppsUsed, demoLook, demoServiceCard, demoServices, demoStartup, demoUsers } from "./appsMore";
import type { AppLook, AppShow, AppsUsedRead, PCService, PcUser, StartupEntry } from "../appMore";
import { APP_PROCESS_WORDS, appTitle, type RunningRead } from "../running";
import type { DriversReply } from "../drivers";
import type { UpdateList, UpdatesCheck, WindowsUpdateOp } from "../windowsUpdate";
import { rangeMs, type ApplyMeta, type Change, type ChatEvent, type ChatMessage, type RigClient, type Range, type StepProgress } from "../client";
import { HISTORY_WINDOW_MS, type DiffRow, type Game, type HistoryPoint, type OptaneOption, type OptaneView, type PC } from "../model";
import { optaneFirmwareStep, optaneOptionAsked, optaneSteps } from "../optane";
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
import { MADE_NOW_NAME, nextPointAt, rollbackSteps } from "../restorePoints";
import type { RestorePointFacts } from "../recovery";
import { demoSleepLog } from "./battery";
import { MemoryStore } from "../local";
import { ComputerGate } from "../computerGate";
import { DEMO_NIGHT_LIGHT, DEMO_SETTINGS_WINDOW, DemoScreen } from "./screen";
import { kvChats, memoryKV, type ChatStore } from "../chats";
import { demoPastChats } from "./chats";
import { Recorder } from "../recorder";
import { checkRequest, cleanEvents, cleanProcesses, eventTitle, limitsOf, toInfo, toRequest, type PCEvent, type RawEvent, type Recording, type RecordingInfo } from "../recordings";
import { appLink, stretchWords } from "../appLink";
import { cardChip, mainDrive } from "../limits";
import { cleanAttachments, shortName, type Attachment } from "../attachments";
import { adminReadSays, type AdminReadAsk } from "../adminRead";
import { DEMO_FEATURES_READ, demoFeatures } from "./features";
import { WatchKeeper, checkWatch, watchResult, type Watch } from "../watches";

/** The demo watch that checked back after Atlas restarted by itself. */
export const DEMO_RESTART_WATCH = "w-demo-restart";
import { demoBackground } from "./background";
import { isBackground } from "../background";
import { DEMO_RECORDING_ID, demoConversation, demoEvents, demoStops, demoProcesses, demoRead, demoRecording } from "./logs";
import { demoWindows, windowOf } from "./windows";
import { DEMO_FULL_FREE_GB, DEMO_PROFILE as DEMO_PROFILE_PATH, demoCleanup, demoKnownFolders, demoPace, demoScan, type DemoMoved } from "./storage";
import { canonicalMove, folderBlock, KEEP_FREE_GB, KNOWN_FOLDERS, type KnownFolder, type KnownFolderRead, type MoveFolderOp } from "../moveFolders";
import { DEMO_NEW_DRIVE, demoDiskApply, demoDiskPreview } from "./newDrive";
import type { DiskSetupOp } from "../diskSetup";
import { driveName } from "../driveName";
import type { CleanupRead, SpotKind } from "../freeSpace";
import { canonicalCleanup, canonicalRecycle, type CleanPlace, type CleanupOp, type DupeRead, type RecycleOp, type SpaceFolder } from "../clearSpace";
import { demoBytes, demoDrives, demoDupes, demoNode, demoPutBack, demoSpace, demoTake, type DemoNode } from "./space";
import type { BootDiskRead } from "../bootDisk";
import type { DriveCareRead } from "../driveCare";
import { checkupView, type CheckupView } from "../checkup";
import { crashCausesView, type CrashCausesView } from "../crashCauses";
import { demoCheckup, demoCrashes, demoScanCard, demoTaskCard, type DemoScans } from "./security";
import { sleepWakeView, type SleepWakeView } from "../sleepWake";
import type { FileHistoryFacts } from "../backups";
import { demoSleepWake } from "./power";
import { demoPowerSetting } from "./apply";
import type { SettingsRead } from "../windowsSettings";
import { demoNetFixCard, demoNetwork, type DemoNetState } from "./network";
import type { NetworkCheckReply } from "../network";
import type { DevicesReply } from "../devices";
import type { FirmwareState } from "../biosCard";
import { demoDeviceCard, demoDevices, demoLevels } from "./devices";
import { endpointFlow, type SoundFlow, type SoundTestReply } from "../sound";
import { demoGameReady, demoScreensRead, demoSgiFor, DemoSgiOps, isSgiOp, type DemoSgi } from "./screensInput";
import type { ScreensRead } from "../screens";
import type { InputRead } from "../inputSettings";
import type { GameReadyRead } from "../gameReady";
import { demoAppUpdates, demoDevCard, demoDevSetup, isDemoRestart } from "./devSetup";
import type { AppUpdatesReply } from "../appUpdates";
import type { DevSetupReply } from "../devSetup";
import { demoSeedResults, demoTestSource } from "./tests";
import { TestRunner } from "../testRun";
import { checkTestRequest, testableDrives, type TestRequest, type TestView, type TestsOff } from "../pcTest";

const testableDrivesOf = (pc: PC) => testableDrives(pc).map((d) => d.letter);
import { DemoManuals } from "./manualShelf";
import { demoAnswer } from "./answers";
import { demoVisual } from "./visualAsks";
import { pcBoard, type VisualData } from "../visuals";
import { makerName } from "../manualParts";
import atlasInv from "./fixtures/atlas.inventory.json";
import pebbleInv from "./fixtures/pebble.inventory.json";
import cometInv from "./fixtures/comet.inventory.json";
import atlasFacts from "./fixtures/atlas.facts.json";
import pebbleFacts from "./fixtures/pebble.facts.json";
import cometFacts from "./fixtures/comet.facts.json";
import forgeInv from "./fixtures/forge.inventory.json";

export { simulate } from "./simulate";
export { activityAt, type Activity } from "./schedule";
export { applyToFacts } from "./apply";
export { SimulatedLink } from "./link";
export { DEMO_RECORDING_ID, demoEvents, demoProcesses, demoRecording } from "./logs";
export { DemoManuals } from "./manualShelf";
export { demoScan } from "./storage";
export { DEMO_NEW_DRIVE } from "./newDrive";
export { demoNetwork } from "./network";
export { demoDiskSpeeds, demoLoadSnapshot, demoSeedResults } from "./tests";
export { DEMO_SYSTEM_DISK, demoBootCards } from "./cards";
export { demoApply, demoCards, demoDownloadCard, demoInstallerCard, demoSafeModeCard, demoWindowsUpdateCard, demoRestoreCards, demoDriveCareCards, demoTrimCard, DEMO_OPTIMIZED, demoNativeCards, demoPreview, demoProposal, demoStep, demoTuneCards, demoUndo, demoUndoRecord, type AnyDemoCard, type DemoCard, type DemoNativeCard } from "./cards";
export { biosPlaceLine, sampleBiosPlaces, sampleBoardFacts, sampleBoardManual, sampleLaptopGuide, samplePartGuide, render as renderSampleManual } from "./manuals";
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
      updates: s.updates && {
        ...s.updates, lastInstalledAt: at(s.updates.lastInstalledAt), restartSince: at(s.updates.restartSince),
        ...(s.updates.list ? { list: { ...s.updates.list, checkedAt: s.updates.list.checkedAt + by, pausedUntil: at(s.updates.list.pausedUntil ?? undefined) ?? null, recent: s.updates.list.recent.map((u) => ({ ...u, at: u.at + by })) } } : {}),
      },
      backup: s.backup && { ...s.backup, fileHistoryAt: at(s.backup.fileHistoryAt), ...(s.backup.images ? { images: s.backup.images.map((i) => ({ ...i, at: i.at + by })) } : {}) },
      recovery: s.recovery && {
        ...s.recovery,
        restorePoints: s.recovery.restorePoints && {
          ...s.recovery.restorePoints, newestAt: at(s.recovery.restorePoints.newestAt),
          ...(s.recovery.restorePoints.points ? { points: s.recovery.restorePoints.points.map((p) => ({ ...p, at: p.at + by })) } : {}),
        },
      },
    },
  };
}

export const fixtures = {
  atlas: { inv: atlasInv as Inventory, facts: atlasFacts as SystemFacts },
  pebble: { inv: pebbleInv as Inventory, facts: pebbleFacts as SystemFacts },
  /** A gaming laptop with two graphics chips: the Radeon built into its Ryzen, and an RTX 4060 that sleeps when nothing needs it. */
  comet: { inv: cometInv as Inventory, facts: cometFacts as SystemFacts },
  /**
   * An older Intel desktop (MSI Z370-A PRO, Core i7-8700K) with an Intel Optane Memory M10 module that isn't speeding
   * anything up: the board's SATA controller is in AHCI mode, so the module is a small drive of its own with no volume.
   * Windows runs from an NVMe SSD, which Optane can't speed up, beside a SATA SSD it could. Shown with `optane: true`.
   */
  forge: { inv: forgeInv as Inventory, facts: atlasFacts as SystemFacts },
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

/** The helper's name for the restore point it makes before a change (RestorePoints.Create in Commands.cs). */
const BEFORE_A_CHANGE = "Rig: before a change";

/** Windows adds a restore point to the top of the demo PC's list: Rig's own, as type 12 (a settings change). */
function addPoint(r: RestorePointFacts, name: string, at: number) {
  const seq = Math.max(0, ...(r.points ?? []).map((p) => p.seq)) + 1;
  r.points = [{ seq, at, name, type: 12 }, ...(r.points ?? [])];
  r.count = (r.count ?? 0) + 1;
  r.newestAt = at;
  if (r.space) r.space = { ...r.space, usedBytes: r.space.usedBytes + 310 * 1024 ** 2 };
  return r.points[0];
}

/** "C: newest restore point #44 made 2026-12-17 08:39", as the helper reads it before and after Make one now. */
function newestLine(r: RestorePointFacts | undefined) {
  const p = r?.points?.[0];
  return p ? `C: newest restore point #${p.seq} made ${demoStamp(p.at)}` : "C: no restore points yet";
}

/**
 * The restore point the helper names with a change of tier 2 or more, as RestorePoints.Ensure does: none while System
 * Protection is off; the one it made or found within the last day; else a new one, unless Windows made one within its
 * wait, when it names that newest one. So each change links to the point that was there just before it.
 */
function pointBefore(p: DemoPC, now: number): RestorePoint | null {
  const r = p.facts.security?.recovery?.restorePoints;
  if (!r || r.drives?.find((d) => d.drive === "C:")?.on !== true) return null;
  if (p.lastPoint && now - Date.parse(p.lastPoint.at) < DAY_MS) return p.lastPoint;
  const newest = r.points?.[0];
  const made = newest && nextPointAt(r, now) != null ? newest : addPoint(r, BEFORE_A_CHANGE, now);
  p.lastPoint = { seq: made.seq, name: made.name, at: new Date(made.at).toISOString() };
  return p.lastPoint;
}

/**
 * What the demo's restore point cards change in the PC's safety readings, as the helper would read them next: a new
 * restore point from Make one now, System Protection on for C: once it's turned on.
 */
function demoRestoreApplied(facts: SystemFacts, key: string, now: number) {
  const r = facts.security?.recovery?.restorePoints;
  if (!r) return;
  if (key === "restorePoint:make") addPoint(r, MADE_NOW_NAME, now);
  else if (key === "restorePoint:turnOn") {
    r.drives = (r.drives ?? []).map((d) => (d.drive === "C:" ? { ...d, on: true } : d));
    r.space = { usedBytes: 0, maxBytes: 51_200_000_000, driveBytes: 1_024_209_543_168 };
  }
}

interface DemoPC { /** The restore point the helper last made or named before a change (its restore.json). */ lastPoint?: RestorePoint; /** Windows Update's list before each applied update card, by its undo id, so Undo puts it back. */ updatesBefore?: Map<string, UpdateList>; /** While the demo's Check now runs, and whether it asks Microsoft. */ checkingUntil?: number; checkingOnline?: boolean; inv: Inventory; facts: SystemFacts; id: Identity; dust: number; dayMax: DayMax; seen?: Record<string, [number, number]>; trace?: TraceKeeper; changes: Change[]; alerts: AlertState; recent?: { at: number; points: HistoryPoint[] }; today?: { at: number; points: HistoryPoint[] }; recorder: Recorder; scene?: Scene; recListeners: Set<(list: RecordingInfo[]) => void>; scan: StorageScan; bg?: { at: number; recs: Recording[] }; making?: Promise<Recording[]>; /** Until then memory ran five points higher, about 1.6 GB on Atlas: before its kept Widgets change. With the day-to-day spread, Tune measures 4 to 6 points, always over a gigabyte. */ heavierUntil?: number; /** Atlas's C: nearly full, as the web demo shows it. */ full?: boolean; /** Known folders moved in the demo and not undone, each with its undo id. */ moves: (DemoMoved & { id: KnownFolder; undoId: string })[]; /** A folder move copying now: its bytes and when it started, for the progress bar. */ copying?: { total: number; at: number; ms: number }; /** Screens, keyboard and mouse settings and the Ready for games values (screensInput.ts), made when first read. */ sgi?: DemoSgi; /** What's on its drives, folder by folder, once the drill-down first opens. */ space?: Record<string, DemoNode>; /** Old versions of updates were cleared once already. */ updatesTidied?: boolean; /** Gigabytes left in each safe-to-clear place the demo cleared, by kind. */ cleanLeft?: Partial<Record<SpotKind, number>>; /** The Recycle Bin's gigabytes on each drive, once it changed, with what was sent there by undo id. */ bin?: { gb: Record<string, number>; held: Map<string, { taken: { node: DemoNode; parent: string; at: number }[]; drive: string; gb: number }[]> }; /** Its Windows events as last worked out, for the findings. */ log?: { at: number; key: string; list: PCEvent[] }; /** Five sudden shutdowns in its log (?demo&stops), and what the person said each was. */ stops?: boolean; explained?: StopsExplained; /** When Windows last started, and when it starts again after a restart a plan set (cleared by Cancel). */ bootAt: number; bootDue?: number }

/**
 * A busy moment the slow-or-loud check sets going, so it has something to find. `unplugged`: the laptop came off the
 * charger then, at `level` percent, and drains from there.
 */
interface Scene { until: number; act: Activity; unplugged?: { at: number; level: number; watts: number } }

/** Comet's moment: unplugged in a lecture, Baldur's Gate 3 running on the built-in Radeon, the power mode saving battery. */
const COMET_SCENE: Activity = { cpu: 0.45, gpu: 0.9, game: "Baldur's Gate 3", chip: "built-in" };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const uid = () => Math.random().toString(36).slice(2, 10);

/** The native ops of the Apps and setup tab, whose demo cards are made from what the demo PC reads now. */
const DEV_OPS = new Set(["appUpdate", "wsl", "windowsFeature", "userPath", "folderAccess"]);

/** A whole Rig backend in memory, for the website's demo and for development. */
function see(seen: Record<string, [number, number]>, s: Sensor) {
  if (s.value == null) return;
  const [lo, hi] = seen[s.id] ?? [s.value, s.value];
  seen[s.id] = [Math.min(lo, s.value), Math.max(hi, s.value)];
}

function fixesOnly(steps: Step[]): FixStep[] {
  return steps.map((s) => { if (s.kind !== "fix") throw new Error("A command step runs from its own card."); return s; });
}

/** What the demo says before an Optane option's steps, from what Rig read. */
function demoOptaneSays(o: OptaneView, option: OptaneOption): string {
  if (option === "off") return `Your ${o.module} is turned off in Intel's app, not in Windows' settings. Rig doesn't run Intel's tools, so here are the steps.`;
  if (option === "extra") return `Your ${o.module} isn't speeding anything up now, so Windows can use it as a small drive of its own. Disk Management does it in a minute.`;
  const how = o.mode === "raid" ? "Your board's SATA controller is already in RAID mode, so Windows doesn't need reinstalling." : `Acceleration needs the board's SATA controller in RAID mode, and it's in ${o.mode === "ahci" ? "AHCI" : "a mode Rig can't read"} now.`;
  return `${how} ${o.verdict.text}`;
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
  /** When the demo started, to its ten-minute window: dust builds up over the month before it. */
  private readonly born = windowOf(Date.now());
  /** Manuals per PC, in memory. Atlas starts with its board manual found and read. */
  readonly shelf = new DemoManuals();
  /** Nonces work once, as they do in the helper. */
  private used = new Set<string>();
  /** Past Ask conversations, in memory. Atlas starts with a couple. Tests swap it, or take it away as on the website. */
  chatStore?: ChatStore = kvChats(memoryKV());
  /** Computer use over pretend windows: asking about Night light shows a permission card. */
  readonly computer = new ComputerGate({ helper: new DemoScreen(), store: new MemoryStore() });

  /** Setting up a new drive: what each preview read, by its nonce, for the apply. */
  private disks = new Map<string, DiskSetupOp>();
  /** When Scan now last ran on each demo PC. */
  private scans = new Map<string, DemoScans>();
  /** Defender's scan times in the demo PC's settings, the ones its check-up reads. */
  private scanned(facts: SystemFacts, inv: Inventory, scans: DemoScans) {
    const { quickScanAt, fullScanAt } = demoCheckup(inv, scans, Date.now()).defender ?? {};
    if (facts.security?.defender) facts.security = { ...facts.security, defender: { ...facts.security.defender, quickScanAt, fullScanAt } };
  }

  /**
   * `newDrive` fits Atlas with a second NVMe SSD that isn't set up yet (the website's ?demo&newdrive). `optane` adds Forge,
   * an Intel desktop with an idle Optane Memory module, to the demo's PCs (the website's ?demo&optane). `atlasFull`:
   * Atlas's C: is nearly full (58 GB free), with big Videos and Downloads folders and games on it and room on its hard
   * drive, as the website's demo shows it for the storage map's Make room panel. Tests leave it out. `netTrouble: "dns"`:
   * Atlas's website lookups fail until a network fix switches its DNS (the connection check's chain shows it red). `stutter`:
   * Atlas's Game Mode is off, so asking why games stutter gets a plan (the website's ?demo&stutter). `stops`: Atlas turned off by itself five times in the last week, with its graphics card's
   * power limit raised (the website's ?demo&stops).
   */
  /** Something the demo's connection gets wrong until it's fixed (the website's ?demo&net=dns). */
  private netTrouble?: DemoNetState["trouble"];

  constructor(opts: { newDrive?: boolean; optane?: boolean; atlasFull?: boolean; netTrouble?: "dns"; stutter?: boolean; stops?: boolean } = {}) {
    this.netTrouble = opts.netTrouble;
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
      const fresh = freshSecurity(structuredClone(facts), Date.now());
      this.scanned(fresh, inv, {});
      return { inv: structuredClone(inv), facts: fresh, id, dust, dayMax: {}, changes: [], alerts: emptyAlertState(), recorder, recListeners, scan: demoScan(inv, Date.now() - 3 * 36e5, false, full), moves: [], bootAt: Date.now() - 5 * 36e5, ...(full ? { full } : {}) };
    };
    this.pcs = {
      // Atlas's owner already told Rig which graphics card it is, since Windows' ids don't name it, and which cooler: a
      // liquid cooler whose pump and fans run off the board's headers, so no sensor names it.
      "demo-atlas": mk(fixtures.atlas.inv, fixtures.atlas.facts, { name: "Atlas", accent: "#E8692E", picks: { gpu: "msi-ventus2x-4070s-oc", cooler: "arctic-lf3-360" } }, 1),
      "demo-pebble": mk(fixtures.pebble.inv, fixtures.pebble.facts, { name: "Pebble", accent: "#3C7BF0" }, 0),
      "demo-comet": mk(fixtures.comet.inv, fixtures.comet.facts, { name: "Comet", accent: "#7C5CE0" }, 0),
      ...(opts.optane ? { "demo-forge": mk(fixtures.forge.inv, fixtures.forge.facts, { name: "Forge", accent: "#C8A13A" }, 2) } : {}),
    };
    if (opts.newDrive) this.pcs["demo-atlas"].inv.disks.push(structuredClone(DEMO_NEW_DRIVE));
    if (opts.stops) {
      const p = this.pcs["demo-atlas"];
      p.stops = true;
      p.inv.gpus = p.inv.gpus.map((g) => (g.integrated ? g : { ...g, limits: { maxC: null, slowdownC: null, powerW: 242, defaultPowerW: 220 } }));
    }
    if (opts.stutter) this.pcs["demo-atlas"].facts.gameMode = false;
    for (const c of demoPastChats("demo-atlas", "Atlas", Date.now())) void this.chatStore?.save(c);
    const board = this.pcs["demo-atlas"].inv.board;
    this.shelf.seed("demo-atlas", { part: "motherboard", kind: "motherboard", maker: makerName(board.manufacturer), model: board.product, source: "detected" });
    const day = 864e5;
    // At noon, not to the second: made at a new time on every load, it read as a new change on every load.
    this.pcs["demo-atlas"].changes.push({
      id: "seed1", machineId: "demo-atlas", at: new Date(new Date(Date.now() - 5 * day).setHours(12, 0, 0, 0)).toISOString(), title: "Turned off NVIDIA Broadcast at startup", by: "rig", status: "applied",
      why: "It started with Windows but you never use it.", result: "", diff: [["NVIDIA Broadcast", "Starts with Windows", "Off"]],
      tier: 1, applied: [{ step: { kind: "fix", call: { kind: "startup.app", name: "NVIDIA Broadcast", enabled: false } }, undo: { kind: "fix", call: { kind: "startup.app", name: "NVIDIA Broadcast", enabled: true } }, rows: [["NVIDIA Broadcast", "Starts with Windows", "Off"]] }],
    });
    // Turning Widgets off two weeks ago freed memory, so Tune and Changes have a kept change that measured lighter.
    const widgets = demoTuneCards.find((c) => c.key === "widgets")!;
    // Rig made restore point #41 just before it, so the Safety tab's list links that point to this change.
    const atlas = this.pcs["demo-atlas"];
    const p41 = atlas.facts.security?.recovery?.restorePoints?.points?.find((x) => x.name === BEFORE_A_CHANGE);
    const widgetsAt = p41 ? p41.at + 50_000 : Date.now() - 14 * day;
    const point41 = p41 && { seq: p41.seq, name: p41.name, at: new Date(p41.at).toISOString() };
    atlas.heavierUntil = widgetsAt;
    atlas.lastPoint = point41;
    atlas.changes.push({
      id: "seed2", machineId: "demo-atlas", at: new Date(widgetsAt).toISOString(), title: widgets.title, by: "you", status: "applied",
      why: "You chose to stop apps running in the background.", result: "", diff: [["Widgets", "Not set", "Off"]], tier: 2,
      applied: [{ step: { kind: "command", cmd: widgets.cmd }, undo: demoUndoRecord(widgets, point41 ?? null), rows: [["Widgets", "Not set", "Off"]] }],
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
    p.trace?.add(snap);
    // The alerts read a month of history only for its games ("hotter than usual" compares a game with itself), so the
    // demo works out just the windows with a game in them: about one in eight, and the first open doesn't wait on the rest.
    if (!p.recent || now - p.recent.at > HISTORY_WINDOW_MS) p.recent = { at: now, points: this.points(p, now - USUAL.baselineFrom * 864e5, now, (from) => sampled(from).some((at) => activityAt(weekFor(p.inv), at).game)) };
    const log = this.log(p, now), seen = { events: log, history: p.recent.points, now };
    const { state, alerts } = stepAlerts(p.alerts, { inv: p.inv, snap, history: p.recent.points, now, events: log, trouble: troubleNow({ inv: p.inv, snap, facts: p.facts, ...seen }) });
    p.alerts = state;
    // A laptop's last week of sleeps, as its background recorder would have logged them.
    const sleep = demoSleepLog(p.inv, now);
    const { findings: _f, ...pc } = buildPC(p.inv, snap, p.facts, p.id, p.dayMax, { ...seen, scan: p.scan, sleep });
    // The battery page reads today's history (at least the last day, for how long it sits on the charger, and the hour
    // before midnight, for a stretch that started late last night) and the power settings, which the rest of the demo view goes without. Only laptops have one, and only today's windows are worked out.
    if (p.inv.machine.kind === "laptop" && (!p.today || now - p.today.at > HISTORY_WINDOW_MS)) {
      const midnight = new Date(now).setHours(0, 0, 0, 0);
      p.today = { at: now, points: this.points(p, Math.min(midnight - 36e5, now - DAY_MS), now) };
    }
    const battery = batteryView(p.inv, snap, p.facts, { history: p.today?.points ?? [], power: demoSaverPower(p.inv, p.facts), now, sleep, charge: demoChargeRead(p) });
    const units = demoUnits(pc.id.replace("demo-", "") as Parameters<typeof demoUnits>[0]);
    return withAlerts({ ...pc, units, drivePace: demoPace(units), ...(battery ? { battery } : {}), lastSync: `Demo ${machineWord(pc.kind)}` }, alerts);
  }

  /** Made when a page first asks: the six hours the demo has been "open", then the last five minutes as closely as a real PC is read. */
  traces(id: string) {
    const p = this.pcs[id];
    if (!p) return null;
    if (!p.trace) {
      p.trace = new TraceKeeper();
      const now = Date.now(), at = (t: number) => p.trace!.add(simulate(p.inv, t, { dust: p.dust, full: true }));
      for (let t = now - 6 * 36e5; t < now - TRACE_MS; t += HISTORY_WINDOW_MS / 2) at(t);
      for (let t = now - TRACE_MS + 1000; t < now; t += 1000) at(t);
    }
    return p.trace;
  }

  /** A demo PC's readings now: its weekly schedule, or the busy moment the slow-or-loud check set going. */
  private snapshot(p: DemoPC, now: number) {
    const scene = p.scene && now < p.scene.until ? p.scene : undefined;
    const off = scene?.unplugged, fullWh = p.inv.battery?.fullWh ?? 60;
    const battery = off ? { state: "discharging" as const, watts: off.watts, level: Math.max(5, off.level - ((now - off.at) / 36e5) * (off.watts / fullWh) * 100) } : undefined;
    return simulate(p.inv, now, { dust: p.dust, activity: scene?.act, battery, full: true });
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

  /** What runs on a demo PC now, for Right now: following the scene it's in, and the changes made here. */
  private runningNow(p: DemoPC) {
    const now = Date.now();
    const mem = this.snapshot(p, now).sensors.find((s) => s.type === "load" && s.hwName === "Total Memory")?.value;
    return demoRunning(p.inv, p.changes, now, p.scene && now < p.scene.until ? p.scene.act : undefined, mem ?? undefined);
  }

  async runningApps(id: string): Promise<RunningRead> {
    const p = this.pcs[id];
    if (!p) throw new Error("Open Rig on that PC to see what's running there.");
    await sleep(120 * DemoClient.pace);
    return this.runningNow(p);
  }

  private appsPc(id: string): DemoPC {
    const p = this.pcs[id];
    if (!p) throw new Error("Open Rig on that PC to see what's running there.");
    return p;
  }
  async appLook(id: string, pid: number): Promise<AppLook> {
    const p = this.appsPc(id);
    await sleep(200 * DemoClient.pace);
    return demoLook(this.runningNow(p), demoServices(p.changes), pid, p.inv.cpu.threads, demoCores(p.changes, pid));
  }
  async services(id: string): Promise<PCService[]> { const p = this.appsPc(id); await sleep(200 * DemoClient.pace); return demoServices(p.changes); }
  async startupEntries(id: string): Promise<StartupEntry[]> { const p = this.appsPc(id); await sleep(250 * DemoClient.pace); return demoStartup(p.facts.startupApps, this.runningNow(p), Date.now()); }
  async pcUsers(id: string): Promise<PcUser[]> { return demoUsers(this.runningNow(this.appsPc(id))); }
  async appsUsed(id: string, from: number, to: number): Promise<AppsUsedRead | null> { this.appsPc(id); await sleep(300 * DemoClient.pace); return demoAppsUsed(Date.now(), from, to); }
  /** There's no Windows here to show it in. */
  async showApp(id: string, _show: AppShow, _pid?: number): Promise<void> { this.appsPc(id); }

  private emit(id: string) { this.listeners.get(id)?.forEach((cb) => cb(this.view(id))); }

  /** Measures the demo drives again: running for a few seconds, then the same sizes, measured just now. */
  /** The demo's safe-to-clear places. Storage Sense reads as on once the demo's own card for it was applied and not undone. */
  /**
   * Windows Update's list on the demo PCs, from their safety readings. Check now takes a moment and then reads as just
   * checked with Microsoft; nothing new turns up.
   */
  async windowsUpdates(machineId: string, start?: "local" | "online"): Promise<UpdatesCheck> {
    const p = this.pcs[machineId];
    if (!p) throw new Error("Open Rig on that PC to check its updates.");
    await sleep(150 * DemoClient.pace);
    const now = Date.now();
    const u = p.facts.security?.updates;
    if (start && !(p.checkingUntil && p.checkingUntil > now)) { p.checkingUntil = now + Math.max(2, 1200 * DemoClient.pace); p.checkingOnline = start === "online"; }
    const running = !!p.checkingUntil && p.checkingUntil > now;
    if (!running && p.checkingUntil && u?.list) {
      p.checkingUntil = undefined;
      u.list = { ...u.list, checkedAt: now, online: !!p.checkingOnline };
      this.emit(machineId);
    }
    return { running, ...(u?.list ? { list: u.list } : {}) };
  }

  async cleanupSizes(machineId: string): Promise<CleanupRead> {
    const p = this.pcs[machineId];
    if (!p) throw new Error("Open Rig on that PC to see what's safe to clear there.");
    await sleep(300 * DemoClient.pace);
    const on = p.inv.machine.kind === "laptop" || p.changes.some((c) => c.status === "applied" && c.applied.some((a) => a.undo.kind === "command" && a.undo.id === "undo-storageSense"));
    return this.cleanRead(p, demoCleanup(p.inv, Date.now(), on));
  }

  /** The demo's sizes with what its cleanups and the Recycle Bin changed since. */
  private cleanRead(p: DemoPC, read: CleanupRead): CleanupRead {
    const bin = this.binOf(p, read);
    const spots = read.sizes.spots.flatMap((s) => {
      if (s.kind === "recycleBin") return [];
      const left = p.cleanLeft?.[s.kind];
      return left === undefined ? [s] : left > 0 ? [{ ...s, gb: left }] : [];
    });
    for (const [drive, gb] of Object.entries(bin.gb)) if (gb >= 0.05) spots.push({ kind: "recycleBin", gb: Math.round(gb * 10) / 10, drive });
    return { ...read, sizes: { ...read.sizes, spots } };
  }

  private binOf(p: DemoPC, read?: CleanupRead) {
    if (!p.bin) {
      const r = read ?? demoCleanup(p.inv, Date.now(), false);
      const gb: Record<string, number> = {};
      for (const s of r.sizes.spots) if (s.kind === "recycleBin" && s.drive) gb[s.drive] = (gb[s.drive] ?? 0) + s.gb;
      p.bin = { gb, held: new Map() };
    }
    return p.bin;
  }

  private spaceOf(p: DemoPC) {
    return (p.space ??= demoDrives(p.inv.machine.kind === "laptop" ? "laptop" : "tower"));
  }

  /** One folder's biggest children on the demo PC, as the worker would read them as the person. */
  async spaceFolder(machineId: string, path: string): Promise<SpaceFolder> {
    const p = this.pcs[machineId];
    if (!p) throw new Error("Open Rig on that PC to see what fills its drives.");
    await sleep(350 * DemoClient.pace);
    return demoSpace(this.spaceOf(p), path, Date.now());
  }

  /** Duplicates on the demo PC: the same videos, installers and backups in two or three places. */
  async duplicates(machineId: string): Promise<DupeRead> {
    const p = this.pcs[machineId];
    if (!p) throw new Error("Open Rig on that PC to look for duplicates there.");
    await sleep(900 * DemoClient.pace);
    return demoDupes(this.spaceOf(p), Date.now());
  }

  /** The line the helper reads for a cleanup: each place's gigabytes now, "?" where Windows works it out. */
  private cleanupLine(p: DemoPC, op: CleanupOp): string {
    const spots = this.cleanRead(p, demoCleanup(p.inv, Date.now(), false)).sizes.spots;
    const kinds: Record<CleanPlace, SpotKind[]> = { temp: ["userTemp", "windowsTemp"], deliveryOptimization: ["deliveryOptimization"], crashDumps: ["crashDumps"], updateCleanup: [], windowsOld: ["windowsOld"] };
    return op.places.map((pl) => (pl === "updateCleanup" ? `${pl}=?` : `${pl}=${spots.filter((s) => kinds[pl].includes(s.kind)).reduce((n, s) => n + s.gb, 0).toFixed(1)}`)).join("\n");
  }

  /** The line the helper reads for the Recycle Bin, or for items about to go there. */
  private recycleLine(p: DemoPC, op: RecycleOp): string {
    if (op.action === "empty") {
      const gb = Object.values(this.binOf(p).gb).reduce((n, g) => n + g, 0);
      return gb < 0.05 ? "Empty" : `${Math.round(gb * 12.4)} items, ${gb.toFixed(2)} GB`;
    }
    const here = op.paths.map((x) => demoNode(this.spaceOf(p), x)).filter((n): n is DemoNode => !!n);
    const gb = here.reduce((n, x) => n + demoBytes(x), 0) / 1024 ** 3;
    return `${here.length} of ${op.paths.length} here${here.length ? `, ${gb.toFixed(2)} GB` : ""}`;
  }

  /** Previewed cleanups and Recycle Bin steps by nonce, until applied. */
  private cleansWaiting = new Map<string, { step: HelperStep; op: CleanupOp | RecycleOp; read: string }>();

  private cleanPreview(p: DemoPC, step: HelperStep, tainted: boolean): PreviewReply {
    const verdict = checkStep(step, { tainted });
    if (verdict.status === "refused") return { outcome: "refused", verdict };
    const raw = (step as Extract<HelperStep, { kind: "native" }>).op as unknown as Record<string, unknown>;
    const op = (raw.name === "cleanup" ? canonicalCleanup(raw) : canonicalRecycle(raw)) as CleanupOp | RecycleOp;
    const read = op.name === "cleanup" ? this.cleanupLine(p, op) : this.recycleLine(p, op);
    const no = op.name === "recycle" && op.action === "send" && !read.startsWith(`${op.paths.length} of`) ? "Something on the card isn't there any more." : null;
    if (no) return { outcome: "refused", verdict: { status: "refused", why: "refused", refused: `Rig couldn't read what this would change, so there is nothing to approve. ${no}`, commands: [], rulesVersion: verdict.rulesVersion } };
    const nonce = `demo-clean-${uid()}`;
    this.cleansWaiting.set(nonce, { step, op, read });
    return { outcome: "ready", nonce, expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(), verdict, read, touches: [] };
  }

  /** Free space on a demo drive goes up by what a cleanup freed there. */
  private freeUp(p: DemoPC, drive: string, gb: number) {
    if (gb <= 0) return;
    p.inv = { ...p.inv, volumes: p.inv.volumes.map((v) => (v.letter === drive ? { ...v, freeGb: Math.round((v.freeGb + gb) * 10) / 10 } : v)) };
  }

  private async cleanApply(id: string, p: DemoPC, nonce: string, meta: ApplyMeta): Promise<ApplyReply> {
    const waiting = this.cleansWaiting.get(nonce);
    if (!waiting || this.used.has(nonce)) return { outcome: "expired" };
    this.used.add(nonce);
    this.cleansWaiting.delete(nonce);
    const { step, op } = waiting;
    if ((op.name === "cleanup" ? this.cleanupLine(p, op) : this.recycleLine(p, op)) !== waiting.read) {
      return { outcome: "refused", verdict: { status: "refused", why: "refused", refused: "What this would change is different now from when you looked, so nothing ran. Look at it again.", commands: [], rulesVersion: 0 } };
    }
    await sleep((op.name === "cleanup" ? 1600 : 700) * DemoClient.pace);
    const now = Date.now();
    const undoId = `undo-clean-${uid()}`;
    if (op.name === "cleanup") {
      const read = demoCleanup(p.inv, now, false).sizes.spots;
      const left: Partial<Record<SpotKind, number>> = { userTemp: 0.3, windowsTemp: 0.1 };
      const kinds: Record<CleanPlace, SpotKind[]> = { temp: ["userTemp", "windowsTemp"], deliveryOptimization: ["deliveryOptimization"], crashDumps: ["crashDumps"], updateCleanup: [], windowsOld: ["windowsOld"] };
      let freed = op.places.includes("updateCleanup") && !p.updatesTidied ? (p.inv.machine.kind === "laptop" ? 0.6 : 1.4) : 0;
      if (op.places.includes("updateCleanup")) p.updatesTidied = true;
      p.cleanLeft ??= {};
      for (const pl of op.places) for (const k of kinds[pl]) {
        const was = p.cleanLeft[k] ?? read.filter((s) => s.kind === k).reduce((n, s) => n + s.gb, 0);
        const to = Math.min(was, left[k] ?? 0);
        freed += was - to;
        p.cleanLeft[k] = to;
      }
      this.freeUp(p, "C:", freed);
    } else if (op.action === "empty") {
      const bin = this.binOf(p);
      for (const [drive, gb] of Object.entries(bin.gb)) this.freeUp(p, drive, gb);
      bin.gb = {};
      bin.held.clear();
    } else {
      const bin = this.binOf(p);
      const sent: { taken: { node: DemoNode; parent: string; at: number }[]; drive: string; gb: number }[] = [];
      for (const path of op.paths) {
        const taken = demoTake(this.spaceOf(p), path);
        if (!taken) continue;
        const drive = path.slice(0, 2).toUpperCase(), gb = demoBytes(taken.node) / 1024 ** 3;
        bin.gb[drive] = (bin.gb[drive] ?? 0) + gb;
        sent.push({ taken: [taken], drive, gb });
      }
      bin.held.set(undoId, sent);
    }
    p.scan = demoScan(p.inv, now, false, p.full, p.moves);
    const after = op.name === "cleanup" ? this.cleanupLine(p, op) : this.recycleLine(p, op);
    const result: RunResult = { before: waiting.read, after, touches: [], output: "", alsoChanged: [] };
    const tier = cardTier([step]);
    const point = tier !== "refused" && tier >= 2 ? pointBefore(p, now) : null;
    const undo = { kind: "native" as const, id: undoId, outside: [], fingerprint: `demo-${undoId}`, ...(point ? { restorePoint: point } : {}) };
    const rows = runRows(result, step);
    p.changes.unshift({
      id: uid(), machineId: id, at: new Date().toISOString(), title: meta.title ?? stepsTitle([step]), by: meta.by, status: "applied", why: meta.why ?? "", result: "", diff: rows,
      tier: tier === "refused" ? 3 : tier, applied: [appliedHelperStep(step, undo, rows, { before: result.before, after: result.after })], from: meta.from,
    });
    this.emit(id);
    return { outcome: "applied", result, undo };
  }

  /** Puts back what the demo sent to the Recycle Bin, while it's still there. Cleanups and an emptied bin have no undo. */
  private async cleanUndo(id: string, p: DemoPC, undoId: string): Promise<UndoReply> {
    const c = p.changes.find((x) => x.applied.some((a) => a.undo.kind !== "fix" && a.undo.id === undoId));
    if (!c || c.status === "undone") return { outcome: "unknown" };
    const op = c.applied.find((a) => a.undo.kind !== "fix" && a.undo.id === undoId)?.step;
    if (op?.kind === "native" && (op.op.name === "cleanup" || (op.op.name === "recycle" && op.op.action === "empty"))) return { outcome: "failed", error: "This can't be undone: what was cleared is gone." };
    const sent = p.bin?.held.get(undoId);
    if (!sent) return { outcome: "failed", error: "They're no longer in the Recycle Bin, so Rig can't put them back." };
    await sleep(500 * DemoClient.pace);
    for (const s of sent) {
      for (const t of s.taken) demoPutBack(this.spaceOf(p), t);
      p.bin!.gb[s.drive] = Math.max(0, (p.bin!.gb[s.drive] ?? 0) - s.gb);
    }
    p.bin!.held.delete(undoId);
    c.status = "undone";
    this.emit(id);
    return { outcome: "undone", printed: `${sent.length} of ${sent.length} here`, left: [] };
  }

  /**
   * The drive rows' care read on the demo PCs: Windows' weekly optimize is on everywhere, and TRIM too, except on Comet,
   * the laptop, which has it off until its card turns it back on.
   */
  async driveCare(machineId: string): Promise<DriveCareRead> {
    const p = this.pcs[machineId];
    if (!p) throw new Error("Open Rig on that PC to check its drives.");
    await sleep(200 * DemoClient.pace);
    const fixed = p.changes.some((c) => c.status === "applied" && c.applied.some((a) => a.undo.kind === "command" && a.undo.id === "undo-trim"));
    const p2 = (n: number) => String(n).padStart(2, "0");
    const at = (days: number) => { const d = new Date(Date.now() - days * 86_400_000); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} 03:${p2(10 + days)}`; };
    const last: Record<string, string> = {};
    for (const v of p.inv.volumes) { const l = v.letter.replace(":", "").toUpperCase(); if (DEMO_OPTIMIZED[l] !== undefined) last[l] = at(DEMO_OPTIMIZED[l]); }
    // An optimize made here in the demo reads as just now, like Windows' log after the real one. Changes are newest first.
    for (const c of [...p.changes].reverse()) {
      for (const a of c.applied) {
        if (c.status === "applied" && a.step.kind === "native" && a.step.op.name === "driveCare" && a.step.op.action !== "scan") {
          const d = new Date(c.at);
          last[a.step.op.drive] = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
        }
      }
    }
    return { trim: machineId === "demo-comet" && !fixed ? "off" : "on", weekly: "on", last };
  }

  /** The Safety tab's security check-up on a demo PC (demo/security.ts), with any scan run here. */
  async securityCheckup(machineId: string): Promise<CheckupView> {
    const p = this.pcs[machineId];
    if (!p) throw new Error("Open Rig on that PC to check it for problems.");
    await sleep(350 * DemoClient.pace);
    // What was turned off here doesn't start by itself any more: a task on its card, a startup app on Rig's review.
    const off = new Set(p.changes.filter((c) => c.status === "applied").flatMap((c) => c.applied.flatMap((a) => (a.step.kind === "command" ? a.step.cmd.touches.flatMap((t) => (t.kind === "task" ? [t.name.replace(/^\\/, "")] : [])) : a.step.kind === "fix" && a.step.call.kind === "startup.app" && !a.step.call.enabled ? [a.step.call.name] : []))));
    const raw = demoCheckup(p.inv, this.scans.get(machineId) ?? {}, Date.now());
    return checkupView({ ...raw, autoruns: raw.autoruns?.filter((a) => a.kind === "service" || !off.has(a.name)) });
  }

  /** Each blue screen's likely driver on a demo PC: Atlas's two point at NVIDIA's driver. */
  async crashCauses(machineId: string): Promise<CrashCausesView> {
    const p = this.pcs[machineId];
    if (!p) throw new Error("Open Rig on that PC to read its crash dumps.");
    await sleep(250 * DemoClient.pace);
    return crashCausesView(demoCrashes(p.inv, Date.now()));
  }

  private sgiOps = new DemoSgiOps();
  private sgiOf(p: DemoPC): DemoSgi { return (p.sgi ??= demoSgiFor(p.inv)); }

  /** The demo PC's screens, as the helper's worker would read them. */
  async screens(machineId: string): Promise<ScreensRead> {
    const p = this.pcs[machineId];
    if (!p) throw new Error("Open Rig on that PC to see its screens.");
    await sleep(200 * DemoClient.pace);
    return demoScreensRead(p.inv, this.sgiOf(p));
  }

  async keepScreenChange(machineId: string, undoId: string): Promise<"kept" | "reverted" | "unknown"> {
    return this.pcs[machineId] ? this.sgiOps.keep(undoId) : "unknown";
  }

  /** The demo PC's keyboards and pointer settings. */
  async inputSettings(machineId: string): Promise<InputRead> {
    const p = this.pcs[machineId];
    if (!p) throw new Error("Open Rig on that PC to see its keyboard and mouse settings.");
    await sleep(200 * DemoClient.pace);
    return structuredClone(this.sgiOf(p).input);
  }

  /** The values the Games page's Ready for games reads on the demo PC. */
  async gameReady(machineId: string): Promise<GameReadyRead> {
    const p = this.pcs[machineId];
    if (!p) throw new Error("Open Rig on that PC to check it for games.");
    await sleep(200 * DemoClient.pace);
    return demoGameReady(this.sgiOf(p), p.changes);
  }

  /** The Sleep and wake tab's read on a demo PC, in Windows' own words (demo/power.ts), with the changes made here. */
  async sleepWake(machineId: string): Promise<SleepWakeView> {
    const p = this.pcs[machineId];
    if (!p) throw new Error("Open Rig on that PC to see what wakes it.");
    await sleep(250 * DemoClient.pace);
    return sleepWakeView(demoSleepWake(machineId, p.changes, demoPowerSetting(p.inv, p.facts, "wakeTimers")));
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
    return { kind: "done", reading: this.netReading(p) };
  }

  /** The PC's connection now: the demo's trouble, and the DNS a network fix switched it to that's still in place. */
  private netReading(p: DemoPC) {
    const dns = p.changes.find((c) => c.applied.some((a) => a.step.kind === "native" && a.step.op.name === "netFix" && a.step.op.action === "dns"));
    const op = dns?.applied.find((a) => a.step.kind === "native" && a.step.op.name === "netFix")?.step;
    const resolver = dns?.status === "applied" && op?.kind === "native" && op.op.name === "netFix" && op.op.dns && op.op.dns !== "auto" ? op.op.dns : null;
    return demoNetwork(p.inv, Date.now(), { trouble: this.netTrouble, resolver });
  }

  /** Each demo PC's tests, made on first look. Atlas starts with a test of each drive and a load test from two days ago. */
  private testRunners = new Map<string, TestRunner>();
  private testsOf(id: string): TestRunner | null {
    const p = this.pcs[id];
    if (!p) return null;
    let r = this.testRunners.get(id);
    if (!r) {
      // A minute of test takes five seconds on the website; tests set the pace to 0 and it's all but instant.
      const pace = DemoClient.pace;
      r = new TestRunner(demoTestSource({ inv: () => p.inv, pc: () => this.view(id), now: Date.now, speed: pace ? 12 / pace : 600, pollMs: pace ? 400 * pace : 5 }), new MemoryStore());
      const seed = demoSeedResults(p.inv, this.view(id), Date.now());
      if (seed.length) void r.seed(seed);
      this.testRunners.set(id, r);
    }
    return r;
  }

  watchTests(machineId: string, cb: (v: TestView | TestsOff) => void) {
    const r = this.testsOf(machineId);
    if (!r) { cb("elsewhere"); return () => {}; }
    return r.watch(cb);
  }

  async startTest(machineId: string, req: TestRequest): Promise<void> {
    const r = this.testsOf(machineId);
    if (!r) throw new Error("Tests run from the Rig app on that PC.");
    const checked = checkTestRequest(req, this.view(machineId));
    if (typeof checked === "string") throw new Error(checked);
    await r.start(checked);
  }

  async stopTest(machineId: string): Promise<void> { await this.testRunners.get(machineId)?.stop(); }

  /**
   * The demo PCs' firmware as Windows would read it: Atlas in the older BIOS mode, as its boot disk is read (bootDisk),
   * so with no Secure Boot; the others with Secure Boot off, so the BIOS tab has one to show how. The rest is on.
   */
  async firmware(machineId: string): Promise<FirmwareState | null> {
    const p = this.pcs[machineId];
    if (!p) return null;
    await sleep(300 * DemoClient.pace);
    const speeds = p.inv.memory.modules.map((m) => m.speedMhz).filter((v): v is number => !!v);
    const older = machineId === "demo-atlas";
    return { secureBoot: older ? "legacy" : "off", tpm: "on", virtualization: "on", bootMode: older ? "legacy" : "UEFI", ...(speeds.length ? { memorySpeed: Math.min(...speeds) } : {}), driveEncryption: "on" };
  }

  /** Each demo PC's devices, after a short pause like the helper's read. */
  async devices(machineId: string): Promise<DevicesReply> {
    const p = this.pcs[machineId];
    if (!p) return { kind: "unsupported", reason: "elsewhere" };
    await sleep(300 * DemoClient.pace);
    return { kind: "done", read: demoDevices(p.inv, Date.now(), p.changes, p.sgi && demoScreensRead(p.inv, p.sgi).screens) };
  }

  /** The demo's chime plays at once; its microphone hears a voice that rises and falls. */
  async soundTest(machineId: string, flow: SoundFlow, endpoint: string): Promise<SoundTestReply> {
    const p = this.pcs[machineId];
    if (!p) return { kind: "unsupported", reason: "elsewhere" };
    const sound = demoDevices(p.inv, Date.now(), p.changes).sound;
    const list = flow === "render" ? sound?.outputs : sound?.inputs;
    if (endpointFlow(endpoint) !== flow || !list?.some((e) => e.id === endpoint)) return { kind: "failed", reason: "gone", message: "Windows doesn't see it now. Check it's plugged in or connected, then try again." };
    await sleep((flow === "render" ? 900 : 500) * DemoClient.pace);
    return flow === "render" ? { kind: "played" } : { kind: "heard", levels: demoLevels(Date.now()) };
  }

  /** The demo PC's apps with updates, after a pause like winget asking its sources. */
  async appUpdates(machineId: string): Promise<AppUpdatesReply> {
    const p = this.pcs[machineId];
    if (!p) return { kind: "unsupported", reason: "elsewhere" };
    await sleep(900 * DemoClient.pace);
    return { kind: "done", read: demoAppUpdates(p.inv, Date.now(), p.changes) };
  }

  /** The demo PC's WSL, Windows features and PATH, with the changes made here played over them. */
  async devSetup(machineId: string): Promise<DevSetupReply> {
    const p = this.pcs[machineId];
    if (!p) return { kind: "unsupported", reason: "elsewhere" };
    await sleep(300 * DemoClient.pace);
    return { kind: "done", read: demoDevSetup(p.inv, Date.now(), p.changes) };
  }

  /** Each demo PC's drivers, with the driver changes made here played over them, after a short pause like the helper's read. */
  async drivers(machineId: string): Promise<DriversReply> {
    const p = this.pcs[machineId];
    if (!p) return { kind: "unsupported", reason: "elsewhere" };
    await sleep(300 * DemoClient.pace);
    return { kind: "done", read: demoDrivers(p.inv, p.changes, Date.now()) };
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
    }), 1000);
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
    const kept = demoWindows(p.inv, p.dust, this.born, now);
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
        kept.set(from, point);
      }
      out.push(p.heavierUntil && from < p.heavierUntil && point.mem != null ? { ...point, mem: point.mem + 5 } : point);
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
  /** Frame rates Rig measured per game. Nothing measures them yet on a real PC, so the demo has none either. */
  async games(_id: string): Promise<Game[]> { return []; }

  async events(id: string) {
    const p = this.pcs[id];
    return p ? this.log(p, Date.now()) : [];
  }

  async explainStop(id: string, at: number, why: StopReason | null) {
    const p = this.pcs[id];
    if (!p) return;
    p.explained = explainStop(p.explained ?? {}, at, why, Date.now());
    this.emit(id);
  }

  /** A demo PC's Windows events, each thing once: the one list its Logs, findings and alerts read, as on a real PC. Kept for a minute. */
  private log(p: DemoPC, now: number): PCEvent[] {
    const key = `${p.changes.length}|${p.changes.filter((c) => c.status === "applied").length}|${JSON.stringify(p.explained ?? {})}`;
    if (p.log && p.log.key === key && now >= p.log.at && now - p.log.at < 60_000) return p.log.list;
    // A memory test the demo restarted for reads as done, with no errors, right after: the real one logs it after the restart.
    const tests = p.changes.filter((c) => c.status === "applied" && c.applied.some((a) => a.step.kind === "native" && a.step.op.name === "memoryTest" && a.step.op.when === "restartNow"))
      .map((c): RawEvent => ({ t: Date.parse(c.at) + 1000, log: "System", source: "Microsoft-Windows-MemoryDiagnostics-Results", id: 1201, level: "info", message: "The Windows Memory Diagnostic tested the computer's memory and detected no errors." }));
    const list = withExplained(oneEach(cleanEvents([...tests, ...demoEvents(p.inv.machine.kind, now), ...(p.stops ? demoStops(now) : [])])), p.explained ?? {});
    p.log = { at: now, key, list };
    return list;
  }

  /**
   * How the demo PCs start: Atlas the older way (legacy BIOS) from an MBR disk that Windows' check says can be converted,
   * until its card converts it; the others the modern way. The memory test reads as set while a change here set it.
   */
  async bootDisk(machineId: string): Promise<BootDiskRead | null> {
    const p = this.pcs[machineId];
    if (!p) throw new Error("Open Rig on that PC to check how it starts.");
    await sleep(200 * DemoClient.pace);
    const made = (name: string, when?: string) => p.changes.some((c) => c.status === "applied" && c.applied.some((a) => a.step.kind === "native" && a.step.op.name === name && (!when || (a.step.op as { when?: string }).when === when)));
    // A restart to test memory has, in the demo, already happened: only a test for the next restart still waits.
    const memoryTest = made("memoryTest", "nextRestart") ? "set" as const : "not set" as const;
    if (machineId !== "demo-atlas") return { bootMode: "uefi", disk: { number: 0, style: "gpt", serial: "", name: p.inv.disks[0]?.model }, encryption: "off", memoryTest, secureBoot: "off" };
    const converted = made("convertToGpt");
    return {
      bootMode: "legacy", disk: { ...DEMO_SYSTEM_DISK, style: converted ? "gpt" : "mbr" }, encryption: "off", memoryTest, secureBoot: "not supported",
      ...(converted ? {} : { gptCheck: { ok: true, code: 0, says: "Windows' check passed: this disk can be converted." } }),
    };
  }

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
    return fixesOnly(steps).map((s) => describeCall(s.call, p.facts, p.inv.displays, demoNow(p.inv, p.facts, s.call), p.inv.machine.kind !== "laptop"));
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

  private cancelled = false;
  async cancelStep(): Promise<void> { this.cancelled = true; }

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

  /** The demo's plan for stutter in games: Game Mode on where it's off, High performance, a restart, then a check of both. Null when there's nothing to change. */
  private stutterPlan(id: string): Plan | null {
    const p = this.pcs[id];
    const hp = p?.facts.powerPlans.find((x) => /high performance/i.test(x.name) && !x.active);
    if (!p || (p.facts.gameMode && !hp)) return null;
    const fix = (call: ActionCall): PlanPart => ({ step: { kind: "fix", call }, rows: [describeCall(call, p.facts, p.inv.displays, undefined, p.inv.machine.kind !== "laptop")] });
    const parts: PlanPart[] = [
      ...(p.facts.gameMode ? [] : [fix({ kind: "windows.gameMode", enabled: true })]),
      ...(hp ? [fix({ kind: "power.plan", guid: hp.guid })] : []),
      { restart: true },
      { check: [
        ...(p.facts.gameMode ? [] : [{ label: "Game Mode", read: { kind: "registry", key: "HKCU\\Software\\Microsoft\\GameBar", value: "AutoGameModeEnabled" } }]),
        { label: "Power plan", read: { kind: "cmdlet", command: "powercfg /getactivescheme" } },
      ] },
    ];
    const plan = newPlan(uid(), "Fix stutter in games", "Game Mode puts the game first, and High performance keeps the processor from slowing down between frames.", parts);
    return typeof plan === "string" ? null : plan;
  }

  /** A plan's Check reads on the demo PC: Game Mode and the power plan from its settings now; anything else isn't an example. */
  async readPc(id: string, reads: PcRead[]): Promise<PcReadResult[]> {
    const p = this.pcs[id];
    await sleep(250 * DemoClient.pace);
    return reads.map((r): PcReadResult => {
      const spec = checkRead(r);
      if (!p || typeof spec === "string") return { id: r.id, ok: false, error: typeof spec === "string" ? spec : "The demo reads only its own PCs." };
      if (spec.kind === "registry" && /\\GameBar$/i.test(spec.key) && spec.value === "AutoGameModeEnabled") {
        return { id: r.id, ok: true, text: JSON.stringify({ key: "HKCU\\Software\\Microsoft\\GameBar", value: "AutoGameModeEnabled", data: p.facts.gameMode ? 1 : 0, type: "DWord" }) };
      }
      if (spec.kind === "cmdlet" && /^powercfg \/getactivescheme$/i.test(spec.command.trim())) {
        const on = p.facts.powerPlans.find((x) => x.active);
        return on ? { id: r.id, ok: true, text: `Power Scheme GUID: ${on.guid}  (${on.name})` } : { id: r.id, ok: false, error: "No active power plan." };
      }
      return { id: r.id, ok: false, error: "The demo reads only its own examples." };
    });
  }

  /** When Windows last started on the demo PC: a restart a plan set starts it again once its minute is up (sooner at a faster pace). */
  async bootedAt(id: string): Promise<number | null> {
    const p = this.pcs[id];
    if (!p) return null;
    if (p.bootDue && Date.now() >= p.bootDue) { p.bootAt = p.bootDue; p.bootDue = undefined; }
    return p.bootAt;
  }

  /** Reads the way the helper would for one of the demo's example changes. */
  async previewStep(id: string, step: HelperStep, tainted = false): Promise<PreviewReply> {
    if (isSgiOp(step) && this.pcs[id]) {
      await sleep(250 * DemoClient.pace);
      this.sgiOf(this.pcs[id]);
      return this.sgiOps.preview(this.pcs[id] as DemoPC & { sgi: DemoSgi }, step, tainted);
    }
    if (step.kind === "native" && (step.op.name === "cleanup" || step.op.name === "recycle") && this.pcs[id]) {
      await sleep(300 * DemoClient.pace);
      return this.cleanPreview(this.pcs[id], step, tainted);
    }
    if (step.kind === "native" && step.op.name === "moveKnownFolder" && this.pcs[id]) {
      await sleep(300 * DemoClient.pace);
      return this.movePreview(this.pcs[id], step, tainted);
    }
    const p = this.pcs[id];
    if (step.kind === "native" && step.op.name === "diskSetup" && p) {
      await sleep(300 * DemoClient.pace);
      return demoDiskPreview(p.inv, step, tainted, (nonce, op) => this.disks.set(nonce, op));
    }
    const native = step.kind === "native" ? canonicalNative(step.op) : null;
    const op = native && typeof native !== "string" ? native : null;
    // Apps and setup: each card is made from what the demo PC reads now; one the helper would refuse at preview says why.
    if (p && ((op && DEV_OPS.has(op.name)) || isDemoRestart(step))) {
      await sleep(300 * DemoClient.pace);
      const verdict = checkStep(op ? { kind: "native", op } : step, { tainted });
      if (verdict.status === "refused") return { outcome: "refused", verdict };
      const made = demoDevCard(p.inv, p.changes, op ? { kind: "native", op } : step);
      if (typeof made === "string" || !made) return { outcome: "refused", verdict: { status: "refused", why: "refused", refused: `Rig couldn't read what this would change, so there is nothing to approve. ${made ?? "The demo can't make this one."}`, commands: [], rulesVersion: verdict.rulesVersion } };
      return demoPreview(rememberDemoCard(made), tainted);
    }
    // A Windows Update card names the PC's own updates, so it's made for the op from the PC's list.
    if (op?.name === "windowsUpdate" && p) {
      await sleep(300 * DemoClient.pace);
      return demoPreview(demoWindowsUpdateCard(op, p.facts.security?.updates?.list), tainted);
    }
    // A network fix's card is read from the demo PC's connection now.
    if (op?.name === "netFix" && p) {
      await sleep(300 * DemoClient.pace);
      return demoPreview(rememberDemoCard(demoNetFixCard(op, this.netReading(p))), tainted);
    }
    // An app's card is made from what runs on the demo PC now: its state before, and what Apply leaves.
    if (op?.name === "appProcess" && p) {
      const read = this.runningNow(p);
      const cores = p.inv.cpu.threads, line = demoAppLine(read, op, cores, demoCores(p.changes, op.pids[0]));
      const exe = op.exe.toLowerCase(), after = demoAppAfter(op, line, cores);
      const card = rememberDemoCard({ key: `appProcess:${op.action}:${exe}:${Date.now()}`, ask: "", asks: /(?!)/, says: "", title: APP_PROCESS_WORDS[op.action].title(appTitle(op.exe)), op, read: line, values: [], after });
      await sleep(300 * DemoClient.pace);
      return demoPreview(card, tainted);
    }
    // A service's card is made from what it reads now.
    const service = p && step.kind === "command" ? demoServiceCard(step.cmd, p.changes, Date.now() % 1e9) : null;
    if (service) { await sleep(300 * DemoClient.pace); return demoPreview(rememberDemoCard(service), tainted); }
    // A driver op's card is made from what the demo PC reads now, so its Now and After match the picture.
    const made = (p && demoTaskCard(step, demoCheckup(p.inv, {}, Date.now()))) ?? (p && (op?.name === "driverVersion" || op?.name === "driverCleanup") ? demoDriverCard(demoDrivers(p.inv, p.changes, Date.now()), op)
      // The Devices tab's steps are made from what the demo PC reads now, so Now and After match the picture.
      : p && (step.kind === "command" || op?.name === "audioDefault" || op?.name === "bluetoothForget" || op?.name === "printer" || op?.name === "printerAdmin") ? demoDeviceCard(demoDevices(p.inv, Date.now(), p.changes), step)
      : p && op?.name === "defenderScan" ? demoScanCard(op, demoCheckup(p.inv, this.scans.get(id) ?? {}, Date.now()), Date.now())
      : null);
    const card = made ? rememberDemoCard(made) : demoCardByStep(step);
    if (!p || !card) throw new Error("The demo can only read its own example changes.");
    await sleep(300 * DemoClient.pace);
    const reply = demoPreview(card, tainted);
    // Make one now reads the newest restore point from the same list the Safety tab shows.
    return card.key === "restorePoint:make" && reply.outcome === "ready" ? { ...reply, read: newestLine(this.pcs[id].facts.security?.recovery?.restorePoints) } : reply;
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
    if (p && this.sgiOps.owns(nonce)) {
      await sleep(350 * DemoClient.pace);
      const reply = this.sgiOps.apply(id, p as DemoPC & { sgi: DemoSgi }, nonce, meta);
      this.emit(id);
      return reply;
    }
    if (p && nonce.startsWith("demo-clean-")) return this.cleanApply(id, p, nonce, meta);
    const disk = this.disks.get(nonce);
    if (p && disk) return this.applyDisk(id, nonce, disk, meta);
    const card = demoCardByNonce(nonce);
    if (!p || !card || this.used.has(nonce)) return { outcome: "expired" };
    this.used.add(nonce);
    await sleep(400 * DemoClient.pace);
    // Updating apps goes one app at a time, which the card's progress shows.
    if ("op" in card && card.op.name === "appUpdate") {
      const ms = card.op.apps.length * 900 * DemoClient.pace;
      p.copying = { total: card.op.apps.length, at: Date.now(), ms };
      await sleep(ms);
      p.copying = undefined;
    }
    const step = demoStep(card);
    const tier = cardTier([step]);
    // The download comes in over a few seconds, and Cancel stops it.
    if (card.key === "download") {
      const ms = 5000 * DemoClient.pace;
      this.cancelled = false;
      p.copying = { total: 64_800_000, at: Date.now(), ms };
      for (let left = ms; left > 0 && !this.cancelled; left -= 100) await sleep(Math.min(100, left));
      p.copying = undefined;
      if (this.cancelled) return { outcome: "rolledBack", result: { before: DOWNLOAD_WORDS.before, after: DOWNLOAD_WORDS.before, touches: [], output: "", alsoChanged: [] }, sentinels: [], error: DOWNLOAD_WORDS.cancelled };
    }
    const now = Date.now();
    const points = () => p.facts.security?.recovery?.restorePoints;
    const before = newestLine(points());
    // The helper names a restore point only for a step of tier 2 or more; it's made just before the change.
    const reply = demoApply(card, tier !== "refused" && tier >= 2 ? pointBefore(p, now) : null);
    if (reply.outcome !== "applied") return reply;
    demoRestoreApplied(p.facts, card.key, now);
    if (card.key === "restorePoint:make") reply.result = { ...reply.result, before, after: newestLine(points()) };
    if (step.kind === "native" && step.op.name === "windowsUpdate") this.updateApplied(p, step.op, reply.undo.id);
    if (step.kind === "native" && step.op.name === "defenderScan") {
      const scans = { ...this.scans.get(id), [step.op.scan]: now };
      this.scans.set(id, scans);
      this.scanned(p.facts, p.inv, scans);
    }
    const fhOp = step.kind === "native" && step.op.name === "fileHistory" ? step.op : null;
    if (fhOp) this.fileHistoryNow(id, { state: "on", target: `${fhOp.drive}:\\`, targetName: p.inv.volumes.find((v) => v.letter === `${fhOp.drive}:`)?.label });
    // The restart happens once its minute is up, unless Cancel stops it.
    if (step.kind === "native" && step.op.name === "restart") p.bootDue = now + RESTART_SECONDS * 1000 * DemoClient.pace + 500;
    const rows = runRows(reply.result, step);
    p.changes.unshift({
      id: uid(), machineId: id, at: new Date().toISOString(), title: meta.title ?? card.title, by: meta.by, status: "applied", why: meta.why ?? "", result: "", diff: rows,
      tier: tier === "refused" ? 3 : tier, applied: [appliedHelperStep(step, reply.undo, rows, { before: reply.result.before, after: reply.result.after })], from: meta.from,
    });
    this.emit(id);
    return reply;
  }

  /** Sets up the new drive on the demo PC, as the helper would: it then shows with its letter and free space. */
  private async applyDisk(id: string, nonce: string, op: DiskSetupOp, meta: ApplyMeta): Promise<ApplyReply> {
    const p = this.pcs[id];
    this.disks.delete(nonce);
    await sleep(900 * DemoClient.pace);
    const reply = demoDiskApply(p.inv, op);
    if (reply.outcome !== "applied") return reply;
    const step: HelperStep = { kind: "native", op };
    const rows = runRows(reply.result, step);
    p.changes.unshift({
      id: uid(), machineId: id, at: new Date().toISOString(), title: meta.title ?? stepsTitle([step]), by: meta.by, status: "applied", why: meta.why ?? "", result: "", diff: rows,
      tier: 3, applied: [appliedHelperStep(step, reply.undo, rows, { before: reply.result.before, after: reply.result.after })], from: meta.from,
    });
    this.emit(id);
    return reply;
  }

  /** Windows' System Restore window, only from the button the person pressed (the real route's `byPerson`). */
  async previewOpenSystemRestore(id: string): Promise<PreviewReply> {
    const card = demoCardByStep({ kind: "native", op: { name: "openSystemRestore" } });
    if (!this.pcs[id] || !card) throw new Error("The demo can only read its own example changes.");
    await sleep(300 * DemoClient.pace);
    return demoPreview(card, false, true);
  }

  async undoStep(id: string, undoId: string, force?: boolean): Promise<UndoReply> {
    if (this.pcs[id] && undoId.startsWith("undo-move-")) return this.moveUndo(id, this.pcs[id], undoId);
    if (this.pcs[id] && this.sgiOps.ownsUndo(undoId)) {
      await sleep(250 * DemoClient.pace);
      const reply = this.sgiOps.undo(this.pcs[id] as DemoPC & { sgi: DemoSgi }, undoId);
      this.emit(id);
      return reply;
    }
    if (this.pcs[id] && undoId.startsWith("undo-clean-")) return this.cleanUndo(id, this.pcs[id], undoId);
    const card = demoCardByUndo(undoId);
    const c = this.pcs[id]?.changes.find((x) => x.applied.some((a) => a.undo.kind !== "fix" && a.undo.id === undoId));
    if (!card || !c || c.status === "undone") return { outcome: "unknown" };
    await sleep(300 * DemoClient.pace);
    if (card.drifts && !force) return { outcome: "drifted", changed: card.drifts };
    if (card.key === "restart") this.pcs[id].bootDue = undefined;
    const before = this.pcs[id].updatesBefore?.get(undoId);
    if (before && this.pcs[id].facts.security?.updates) this.pcs[id].facts.security!.updates!.list = before;
    if (c.applied.some((a) => a.step.kind === "native" && a.step.op.name === "fileHistory")) this.fileHistoryNow(id, { ...this.pcs[id].facts.security?.backup?.fileHistory, state: "off" });
    c.status = "undone";
    this.emit(id);
    return demoUndo(card);
  }

  /** File History as the next safety read would find it, after a card here turned it on or its undo off. */
  private fileHistoryNow(id: string, fh: FileHistoryFacts) {
    const p = this.pcs[id];
    const sec = p?.facts.security;
    if (!sec) return;
    // A new object, not the old one changed: the app keeps an unchanged part of the view as it was, by identity.
    p.facts.security = { ...sec, backup: { ...sec.backup, fileHistory: fh } };
    this.emit(id);
  }

  /** What an applied Windows Update card changes in the demo PC's list, as the helper would read it next. */
  private updateApplied(p: DemoPC, op: WindowsUpdateOp, undoId: string) {
    const u = p.facts.security?.updates;
    const list = u?.list;
    if (!u || !list) return;
    (p.updatesBefore ??= new Map()).set(undoId, structuredClone(list));
    const now = Date.now();
    const ids = new Set(op.ids ?? []);
    const next: UpdateList = structuredClone(list);
    switch (op.action) {
      case "install": {
        const done = next.waiting.filter((w) => ids.has(w.id));
        next.waiting = next.waiting.filter((w) => !ids.has(w.id));
        next.recent = [...done.map((w) => ({ ...(w.kb ? { kb: w.kb } : {}), title: w.title, kind: w.kind, at: now, ok: true })), ...next.recent];
        u.lastInstalledAt = now;
        if (done.some((w) => w.restart)) { u.restartPending = true; u.restartSince ??= now; }
        break;
      }
      case "hide":
        next.hidden = [...next.waiting.filter((w) => ids.has(w.id)), ...next.hidden];
        next.waiting = next.waiting.filter((w) => !ids.has(w.id));
        break;
      case "unhide":
        next.waiting = [...next.waiting, ...next.hidden.filter((w) => ids.has(w.id))];
        next.hidden = next.hidden.filter((w) => !ids.has(w.id));
        break;
      case "pause": next.pausedUntil = now + (op.weeks ?? 1) * 7 * DAY_MS; break;
      case "resume": next.pausedUntil = null; break;
      case "uninstall":
        // Windows Update's history still lists the install; the helper marks it as removed, waiting for a restart.
        next.recent = next.recent.map((r) => (r.kb === op.kb ? { ...r, removed: "restart" as const } : r));
        u.restartPending = true;
        u.restartSince ??= now;
        break;
    }
    u.list = next;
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
  async manualAtHand(id: string, mid: string): Promise<ArrayBuffer | null> { return this.shelf.file(id, mid).catch(() => null); }
  async saveManualPages(id: string, mid: string, pages: ManualPage[], diagrams: ManualDiagram[]): Promise<Manual> { return this.shelf.save(id, mid, pages, diagrams); }
  async searchManuals(id: string, q: string, opts?: { manualId?: string; limit?: number }): Promise<ManualHit[]> { return this.shelf.search(id, q, opts); }
  async manualPage(id: string, mid: string, n: number): Promise<ManualPage | null> { return this.shelf.page(id, mid, n); }
  async removeManual(id: string, mid: string): Promise<void> { return this.shelf.remove(id, mid); }
  async manualFacts(id: string, mid: string): Promise<ManualFacts | null> { return this.shelf.facts(id, mid); }

  /** Rig switches Night light in the demo's pretend Settings, through the same gate and cards as on a PC. */
  private async driveDemo(history: ChatMessage[], doing: (t: string) => Promise<void>, say: (t: string) => Promise<void>, onEvent: (e: ChatEvent) => void) {
    const host = this.computer.host({ by: "chat", chat: history.find((m) => m.from === "you")?.id ?? "demo" });
    try {
      await doing("Looking at Settings");
      const tree = await host.tree(DEMO_SETTINGS_WINDOW);
      if ("done" in tree) { await say(tree.words); return; }
      await doing("Switching \"Night light\" in Settings");
      const r = await host.act(DEMO_SETTINGS_WINDOW, { via: "element", treeId: tree.treeId, node: DEMO_NIGHT_LIGHT, verb: "toggle" });
      if (r.done && r.change) onEvent({ type: "activity", was: "Switching \"Night light\" in Settings", text: `Switched "Night light" in Settings, ${r.change.from} to ${r.change.to}` });
      await say(r.done ? "Night light is switched in Settings. Your screen shows warmer colors in the evening, which is easier on your eyes." : r.words);
    } finally {
      host.done();
    }
  }

  /**
   * What the demo says about pictures and files on a question. A log is really read: its last line that reports an error
   * is quoted. The demo can't look at pictures, so it says so instead of making something up.
   */
  private async attachedDemo(files: Attachment[], doing: (t: string) => Promise<void>, say: (t: string) => Promise<void>, onEvent: (e: ChatEvent) => void) {
    const texts = files.filter((f) => f.kind === "text"), pictures = files.filter((f) => f.kind === "image");
    const parts: string[] = [];
    for (const f of texts) {
      await doing(`Reading ${shortName(f.name)}`);
      const lines = f.data.split("\n").map((l) => l.trim()).filter(Boolean);
      // The last line that names an error beats one that only mentions a crash, like "Writing crash dump".
      const last = (re: RegExp) => [...lines].reverse().find((l) => re.test(l));
      const bad = last(/\b(error|exception|fatal|access violation|0x[0-9a-f]{8})/i) ?? last(/\b(fail(ed|ure)?|crash(ed)?)\b/i);
      parts.push(bad
        ? `The last problem ${shortName(f.name)} reports is near its end:\n\n“${bad.slice(0, 200)}”\n\nThat's the line to search for, or to show the game's or app's support.`
        : `${shortName(f.name)} has ${lines.length} lines and none of them reports an error. If the problem happened after it was written, start the game or app again, let it go wrong, and attach the log once more.`);
    }
    if (pictures.length) {
      await doing(pictures.length === 1 ? `Looking at ${shortName(pictures[0].name)}` : `Looking at ${pictures.length} pictures`);
      parts.push(`This is the demo, so Rig can't look at ${pictures.length === 1 ? "your picture" : "your pictures"}. In the Rig app your own Claude reads ${pictures.length === 1 ? "it" : "them"}: the error's words, a blue screen's stop code, what a settings page shows.`);
    }
    await say(parts.join("\n\n"));
    onEvent({ type: "sources", sources: files.map((f) => ({ label: shortName(f.name), kind: "Attached" as const })) });
  }

  /** The demo's watch_for: tell each time the screen goes black (a graphics driver reset) or any crash, or check back in a week. */
  private async watchDemo(id: string, q: string, chatId: string | undefined, doing: (t: string) => Promise<void>, say: (t: string) => Promise<void>, onEvent: (e: ChatEvent) => void) {
    const check = /check back|did (the|that|my) fix work/.test(q);
    const what = /black|screen|driver|graphics/.test(q) ? "driverReset" : /blue ?screen/.test(q) ? "blueScreen" : "problems";
    const changes = await this.changes(id);
    const last = check ? changes.find((c) => c.status === "applied") : undefined;
    const w = checkWatch({ what, mode: check ? "check" : "tell", days: 7, ...(last ? { change_id: last.id } : {}) }, { id: `w-${uid()}`, machineId: id, ...(chatId ? { chatId } : {}), now: Date.now(), changes });
    if (typeof w === "string") { await say("Rig couldn't set that up."); return; }
    await doing("Setting up a watch");
    const error = await this.addWatch(id, w).then(() => undefined, (e: unknown) => (e instanceof Error ? e.message : String(e)));
    onEvent({ type: "watch", watch: w, ...(error ? { error } : {}) });
    const ends = new Date(w.endsAt).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
    await say(check
      ? `I'll check back on ${ends}: Rig counts ${w.label} since ${last ? `"${last.title}"` : "today"} against the week before, and a notification brings you back here with the result.`
      : `I'll watch for ${w.label} until ${ends}. Each time it happens, a notification brings you back to this chat.`);
  }

  /** The demo's "Look with admin rights": Windows' features list, shown only once the person presses Look. */
  private async adminReadDemo(laptop: boolean, doing: (t: string) => Promise<void>, say: (t: string) => Promise<void>, onEvent: (e: ChatEvent) => void, signal?: AbortSignal) {
    const script = DEMO_FEATURES_READ;
    await doing("Checking which Windows features are on");
    await say("Windows shows its list of features only to administrators, so Rig needs to look with admin rights. It only reads the list and changes nothing.\n\n");
    const card: AdminReadAsk = { id: `ar-${uid()}`, script, says: adminReadSays(script), state: "waiting" };
    onEvent({ type: "adminRead", ask: card });
    await doing("Waiting for you to look with admin rights");
    const yes = await new Promise<boolean>((resolve) => {
      const stop = () => { this.adminAsks.delete(card.id); resolve(false); };
      signal?.addEventListener("abort", stop, { once: true });
      this.adminAsks.set(card.id, (y) => { signal?.removeEventListener("abort", stop); this.adminAsks.delete(card.id); resolve(y); });
    });
    if (signal?.aborted) return;
    if (!yes) {
      onEvent({ type: "adminRead", ask: { ...card, state: "declined" } });
      await say("Without admin rights Rig can't see the list. You can see it yourself: press the Windows key, type \"Turn Windows features on or off\" and open it; a ticked box is on.");
      return;
    }
    onEvent({ type: "adminRead", ask: { ...card, state: "looking" } });
    await doing("Reading Windows' features with admin rights");
    await sleep(600 * DemoClient.pace);
    onEvent({ type: "adminRead", ask: { ...card, state: "done" } });
    const list = demoFeatures(laptop);
    await say(`Here's what's on:\n\n${list.map((f) => `- **${f.name}**: ${f.on ? "on" : "off"}. ${f.what}`).join("\n")}\n\n${list.find((f) => f.name.startsWith("Windows Subsystem"))?.on ? "WSL is ready to use." : "WSL isn't on yet. It needs Windows Subsystem for Linux and Virtual Machine Platform, then a restart."}`);
  }

  // ----- Watches -----
  private watchKeepers = new Map<string, WatchKeeper>();
  private keeper(id: string): WatchKeeper {
    let k = this.watchKeepers.get(id);
    if (!k) {
      let kept: Watch[] = [];
      let seeded = false;
      k = new WatchKeeper({
        get: async () => {
          // Atlas checked back after it restarted by itself (a past chat): no sudden shutdown since.
          if (!seeded && this.pcs[id]?.inv.machine.kind === "tower") {
            seeded = true;
            const now = Date.now();
            const seed: Watch = { id: DEMO_RESTART_WATCH, machineId: id, chatId: "demo-past-restart", what: "shutdown", label: "sudden shutdowns", mode: "check", createdAt: now - 8 * 864e5, endsAt: now - 3_600_000, since: now - 8 * 864e5, hits: [], state: "watching" };
            const events = await this.events(id);
            kept = [{ ...seed, state: "done", result: watchResult(seed, events, () => [], now - 3_600_000) }];
          }
          return kept;
        },
        set: async (v) => { kept = v; }, now: () => Date.now(), notify: () => {},
      });
      this.watchKeepers.set(id, k);
    }
    return k;
  }
  async watches(id: string): Promise<Watch[]> { const k = this.keeper(id); return k.step(await this.events(id), () => []); }
  async addWatch(id: string, w: Watch): Promise<Watch> { return this.keeper(id).add({ ...w, machineId: id }); }
  async stopWatch(id: string, wid: string) { await this.keeper(id).stop(wid); }
  async seenWatch(id: string, wid: string) { await this.keeper(id).seen(wid); }

  /** The person's Look or Not now on a demo "Look with admin rights" card. */
  answerAdminRead(askId: string, yes: boolean) { this.adminAsks.get(askId)?.(yes); }
  private adminAsks = new Map<string, (yes: boolean) => void>();

  /** What a drawn answer is made from: the same readings, events and manuals the demo's other pages show. */
  private async visualData(id: string): Promise<VisualData> {
    const p = this.pcs[id], view = this.view(id), now = Date.now();
    return {
      view, facts: p.facts, inventory: p.inv, now, history: (range) => this.history(id, range), events: await this.events(id), changes: await this.changes(id),
      recordings: [...p.recorder.list(), ...(await this.background(p)).map(toInfo)], recording: (rid) => this.recording(id, rid),
      manuals: await this.manuals(id), manualPage: (mid, n) => this.manualPage(id, mid, n), board: () => pcBoard(view),
    };
  }

  async chat(id: string, history: ChatMessage[], onEvent: (e: ChatEvent) => void, signal?: AbortSignal) {
    const p = this.pcs[id];
    const q = history[history.length - 1]?.text.toLowerCase() ?? "";
    const say = async (text: string) => {
      for (const w of text.split(/(?<= )/)) { if (signal?.aborted) return; onEvent({ type: "text", text: w }); await sleep(18); }
    };
    const report = history[history.length - 1]?.report;
    if (report) {
      await say(report.end === "done" ? "Done. Check it looks the way you wanted. The card shows what changed."
        : report.end === "failed" ? "That didn't work. The card shows the error and what was put back."
        : "Rig won't make this change, so nothing ran. The card says why.");
      onEvent({ type: "done" });
      return;
    }
    // What Rig is doing, a beat at a time, as the real answers show it.
    const doing = async (text: string, brief?: true) => { if (signal?.aborted) return; onEvent({ type: "activity", text, ...(brief ? { brief } : {}) }); await sleep(700 * DemoClient.pace); };
    const ready = () => doing("Getting a change ready for you to review");
    const display = p.inv.displays.find((d) => d.refreshHz < d.maxRefreshHz);
    const card = demoCardFor(q);
    const blank = p.inv.disks.find((d) => d.blank && d.number != null);
    await doing(`Looking over the readings from ${p.id.name ?? "your PC"}`, true);
    const refused = /steps to do this myself/.test(q) && demoCards.find((c) => c.steps);
    const attached = cleanAttachments(history[history.length - 1]?.attachments);
    const shown = attached.length ? null : await demoVisual(q, await this.visualData(id));
    const answer = demoAnswer(history[history.length - 1]?.text ?? "", this.view(id), p.inv);
    const optaneAsk = optaneOptionAsked(q);
    const optane = optaneAsk ? this.view(id).optane : undefined;
    const stutter = /stutter/.test(q) ? this.stutterPlan(id) : null;
    if (attached.length) {
      await this.attachedDemo(attached, doing, say, onEvent);
    } else if (/tell me if|let me know if|check back|did (the|that|my) fix work|if it happens again|watch for/.test(q)) {
      await this.watchDemo(id, q, history.find((m) => m.from === "you")?.id, doing, say, onEvent);
    } else if (/windows features|optional features|which features|(wsl|hyper-v|windows sandbox|\.net 3\.5|virtual machine platform)\b.*\b(on|installed|turned on|enabled)\b/.test(q)) {
      await this.adminReadDemo(p.inv.machine.kind === "laptop", doing, say, onEvent, signal);
    } else if (shown) {
      await doing(shown.doing);
      if (shown.visual) { await doing("Drawing it for you"); onEvent({ type: "visual", visual: shown.visual }); }
      await say(shown.text);
    } else if (stutter) {
      await doing("Reading Game Mode and the power plan");
      const off = !p.facts.gameMode;
      await say(`Stutter in games often comes from two settings on ${p.id.name ?? "this PC"}: ${off ? "Game Mode is off, so Windows doesn't put the game first, and " : ""}the power plan is ${p.facts.powerPlans.find((x) => x.active)?.name ?? "Balanced"}, which lets the processor slow down between frames. Here's a plan: ${off ? "turn Game Mode on, " : ""}switch to High performance, restart so it all takes hold, then Rig checks again.`);
      await doing("Getting a plan ready for you to review");
      onEvent({ type: "plan", plan: stutter });
    } else if (optane && optaneAsk) {
      await doing("Reading your drives and storage controller");
      await say(demoOptaneSays(optane, optaneAsk));
      await doing("Writing out the steps");
      const ctx = { cpu: p.inv.cpu.name, boardMaker: p.inv.board.manufacturer };
      const at = optaneFirmwareStep(optane, optaneAsk, ctx);
      onEvent({ type: "steps", steps: optaneSteps(optane, optaneAsk, ctx), ...(at ? { firmwareSetup: true, firmwareStep: at } : {}) });
    } else if (refused) {
      await doing("Writing out the steps");
      await say("Here's how to do it yourself in Windows Security. Rig doesn't change anything.");
      onEvent({ type: "steps", steps: refused.steps! });
    } else if (/night light/.test(q)) {
      await this.driveDemo(history, doing, say, onEvent);
    } else if (blank && /\b(new|second|extra|another) (drive|ssd|nvme|hard drive)\b|set (up )?(my|the|a) (new )?(drive|ssd)|initiali[sz]e|(drive|ssd) (doesn't|does not|isn't|won't) show/.test(q)) {
      await doing("Reading your drives");
      await say(`Windows sees your ${driveName(blank)} as Disk ${blank.number}, but it isn't set up yet, so it has no letter and File Explorer doesn't show it. Rig can set it up from empty: one NTFS partition over the whole drive, named Data. Rig checked there's nothing on it, and checks again right before it runs.`);
      await ready();
      const step: HelperStep = { kind: "native", op: { name: "diskSetup", disk: blank.number!, serial: blank.blank!.serial, style: "gpt", fs: "ntfs", label: "Data" } };
      const preview = demoDiskPreview(p.inv, step, false, (nonce, op) => this.disks.set(nonce, op));
      onEvent({ type: "proposal", proposal: { id: uid(), title: "Set up the new drive", why: "So it gets a letter and shows in File Explorer.", steps: [step], tier: 3, rows: [], status: "waiting", previews: [preview] } });
    } else if (/roll (it |the pc |my pc )?back|system restore|go back to a restore point/.test(q)) {
      // Rig never rolls back itself: the steps, with the app's button that opens Windows' own window.
      const newest = p.facts.security?.recovery?.restorePoints?.points?.[0];
      await doing("Reading your restore points");
      await say("Rig doesn't roll back by itself, but Windows' System Restore can. It restarts the PC and removes apps and drivers installed after the point you pick; your files stay.");
      onEvent({ type: "steps", steps: newest ? rollbackSteps(newest) : rollbackSteps({ at: Date.now(), name: "" }), systemRestore: true });
    } else if (/\breddit\b|\bforum\b|share (a |my )?(pc )?report|report (to|for) (share|post)|ask (for help )?online|post (about|for help)|send (my )?specs/.test(q)) {
      // A report to post: Rig builds it itself with personal details left out, from the app's own button.
      await doing("Reading your parts, crashes and drivers");
      await say("People who help on forums ask for the same things first: your parts, temperatures, recent crashes with their stop codes, drivers and what changed. Rig can put all of it in one piece of text for you, with your PC's name, user name, serial numbers and addresses left out.");
      await doing("Writing out the steps");
      onEvent({ type: "steps", steps: ["Press Share a report below.", "Untick anything you'd rather not share. Personal details are left out already.", "Press Copy as text, then paste it into your post under a line saying what goes wrong and when.", "Say what you've tried so far, so nobody suggests it again."], shareReport: true });
    } else if (answer) {
      for (const d of answer.doing) await doing(d);
      await say(answer.text);
      if (answer.steps) { await doing("Writing out the steps"); onEvent({ type: "steps", steps: answer.steps }); }
      if (answer.sources) onEvent({ type: "sources", sources: answer.sources });
    } else if (card?.key === "restartToFirmware") {
      await doing("Reading your BIOS settings");
      // Where the setting is comes from the board's manual when Rig has read it, and the answer says so only then.
      const at = this.shelf.biosPlace(id, "secureBoot");
      if (at) {
        await say(`${card.says} Your board's manual puts it under ${at.path.slice(0, -1).join(", ")} (page ${at.page}).`);
        await doing("Writing out the steps");
        onEvent({ type: "steps", steps: ["Save your work.", "Restart into BIOS with the button below.", `Open ${at.path.join(", then ")}.`, "Set Secure Boot to Enabled.", "Press F10 to save and restart."], firmwareSetup: true });
        onEvent({ type: "sources", sources: [{ kind: "Manual", label: `${at.manual.title}, p. ${at.page}`, url: manualLink(at.manual.id, at.page) }] });
      } else {
        await say(`${card.says} Rig hasn't read this board's manual, so these are the usual steps.`);
        await doing("Writing out the steps");
        onEvent({ type: "steps", steps: card.steps!, firmwareSetup: true });
      }
    } else if (card?.key === "download") {
      await doing("Reading MSI's support page for your board");
      await say(card.says);
      onEvent({ type: "steps", steps: card.steps!, links: [{ label: "MAG B650 TOMAHAWK WIFI drivers on msi.com", url: DEMO_DOWNLOAD_PAGE }] });
      await ready();
      onEvent({ type: "proposal", proposal: demoProposal(card, uid()) });
    } else if (card) {
      await say(card.says);
      await ready();
      onEvent({ type: "proposal", proposal: { ...demoProposal(card, uid()), by: "chat" } });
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
        onEvent({ type: "steps", steps: ["Shut down and unplug the PC.", "Take off the front panel and rinse or vacuum the mesh filter.", "Blow the dust out of the graphics card's fans with short bursts of air.", "Play again and check Performance: the card should stay under 80°C."] });
        onEvent({ type: "sources", sources: [
          { label: "Recording, 45 minutes", kind: "Your PC", url: appLink({ kind: "recording", id: rec.id }) },
          { label: `${eventTitle(reset)}, ${at}`, kind: "Your PC", url: appLink({ kind: "event", t: reset.t, source: reset.source, id: reset.id }) },
        ] });
      } else if (done) {
        await say(`${done.headline ?? "Nothing unusual happened while Rig recorded."} This is the demo, so the readings are made up. Open Performance, Recordings to see its charts.`);
      } else {
        await say("There's no finished recording yet. When one finishes, I'll go through it here.");
      }
    } else if (DemoManuals.asksManual(q)) {
      await doing("Searching your manuals");
      await this.shelf.answer(id, p.id.name ?? "your PC", q, say, onEvent);
      // Where the case's cables go, the board view shows it too.
      if (/front panel|f_panel/.test(q) && this.view(id).board && p.inv.machine.kind !== "laptop") onEvent({ type: "sources", sources: [{ label: "Your board, Cables", kind: "Your PC", url: appLink({ kind: "part", part: "motherboard", tab: "cables" }) }] });
    } else if (/crash|black|freez|restart|blue ?screen|reboot|shut(s|ting)? ?down|turn(s|ed|ing)? (itself )?off (by|on|during|random)|(keeps?|kept) turning off|flicker/.test(q)) {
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
    } else if (/throttl|stress|load test|benchmark|speed test|test my (pc|laptop)|as fast as it should|(drive|ssd|nvme).*(speed|slow|fast)|upgrade work/.test(q)) {
      const disk = /drive|ssd|nvme|disk|speed test/.test(q);
      const letter = disk ? (testableDrivesOf(this.view(id))[0] ?? "C") : "C";
      const req: TestRequest = disk ? { kind: "disk", drive: letter } : { kind: "load", target: this.view(id).parts?.gpu ? "both" : "cpu", minutes: 3 };
      await doing(disk ? "Looking at your drives" : "Looking at your processor and graphics card");
      await say(disk
        ? `The readings can't say how fast ${letter}: really is, but a speed test can. Rig writes a 1 GB file, reads it back, deletes it, and sets the speeds against what a drive like it should do. It changes nothing and takes under a minute.`
        : "The readings at rest can't show it, but a load test can: Rig works the processor and graphics card flat out for three minutes and watches whether each keeps its clock or slows down, and at what temperature. It changes nothing, but the fans will get loud. You can stop it any time.");
      await doing("Getting a test ready", true);
      onEvent({ type: "test", request: req });
    } else if (/startup|slow|boot/.test(q)) {
      await doing("Looking at your startup apps");
      const on = suggestedOff(p.facts.startupApps);
      await say(`${on.length} apps start with Windows that you can open yourself when you need them. Turning them off makes startup faster and frees memory. You can still open each one normally.`);
      await ready();
      const steps = fixSteps(on.map((a) => ({ kind: "startup.app", name: a.name, enabled: false })));
      onEvent({ type: "proposal", proposal: { id: uid(), title: stepsTitle(steps), steps, tier: 1, rows: await this.preview(id, steps), status: "waiting", by: "chat" } });
    } else if (display && /screen|monitor|smooth|(?<![a-z])hz\b|refresh|fps|stutter/.test(q)) {
      await doing("Looking at your displays");
      await say(`Your ${display.name} can run at ${display.maxRefreshHz} Hz, but Windows has it at ${display.refreshHz} Hz. That's a common default after a new cable or driver. Switching makes games and scrolling look smoother and changes nothing else.`);
      await ready();
      const steps = fixSteps([{ kind: "display.refreshRate", display: display.name, hz: display.maxRefreshHz }]);
      onEvent({ type: "proposal", proposal: { id: uid(), title: `Run ${display.name} at ${display.maxRefreshHz} Hz`, steps, tier: 1, rows: await this.preview(id, steps), status: "waiting", by: "chat" } });
    } else if (/graphics card/.test(q) && /up from/.test(q)) {
      // Home's finding about a part running warmer than it used to.
      await doing("Reading your temperature history");
      await doing("Comparing the same game, then and now");
      await say("It's warmer than it used to be in the same game at the same settings, so the card is working the same and cooling worse. That's almost always dust on the intake filters or in the card's fans. It's still under its limit, so nothing is wrong yet, and cleaning takes about ten minutes.");
      await doing("Writing out the steps");
      onEvent({ type: "steps", steps: ["Shut down and unplug the PC.", "Take off the front panel and rinse or vacuum the mesh filter.", "Blow the dust out of the graphics card's fans with short bursts of air.", "Play the same game again and check Performance: it should be back near its usual."] });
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
export { DemoScreen, DEMO_SETTINGS_WINDOW, DEMO_NIGHT_LIGHT } from "./screen";
