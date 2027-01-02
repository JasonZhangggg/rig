// The desktop app's client. It reads this PC through the Windows helper,
// keeps temperature history and the change log on disk, makes changes from
// the fix catalog and command steps the helper previewed (saving the undo
// first), and, when signed in, uploads the view so the website shows it and
// reaches the other PCs on the account.

import { ComputerGate } from "./computerGate";
import type { Manual, ManualDiagram, ManualHit, ManualPage, ManualTarget } from "./manuals";
import { searchPages } from "./manualSearch";
import { factsFromManual, type ManualFacts } from "./manualFacts";
import { describeCall, needsRead, NOT_READ, nowFromUndo, powerSettings, validateCall, type ActionCall, type FixApplied, type FixNow } from "./actions";
import { SAVER_SETTINGS, type PowerNow } from "./battery";
import { chargeReadable, chargeReadOf, type ChargeRead } from "./chargeLimit";
import { firmwareStateOf, type FirmwareState } from "./biosCard";
import { openRevert, protectionRow, revertResult, type OpenRevert } from "./protection";
import { appliedHelperStep, canonicalStep, cardTier, changeOf, checkStep, runRows, stepHash, stepsTitle, type Allowed, type AppliedStep, type ApplyReply, type FixStep, type FixUndo, type HelperStep, type PreviewReply, type Step, type StepLink, type StepRpc, type StoredChange, taintedReason, type UndoReply } from "./change";
import { currentCommand } from "./shorthands/policy";
import { checkScript, rulesVersion } from "./check";
import { parseSettingsRead, settingsPartRead, settingsReadScripts, type SettingsRead } from "./windowsSettings";
import { emptySteady, loadLately, READING_GAP_MS, stepSteady, type Steady } from "./steady";
import { believable } from "./sensors";
import { TRACE_GAP_MS, TraceKeeper } from "./sensorTrace";
import { CardVoltKeeper, cleanCardVolts } from "./cardVolts";
import { boardTemp, coolestPart, unplugged } from "./boardTemp";
import { coolerDevice } from "./coolerGuess";
import { emptyAlertState, stepAlerts, USUAL, withAlerts, type AlertState } from "./alerts";
import { troubleNow, type HealthInput } from "./health";
import { powerLimitOf } from "./limits";
import { cleanExplained, explainStop, withExplained, type StopReason, type StopsExplained } from "./oneEach";
import { ApiError, SYNC_SEND_ALL, type BoardLayoutReply, type MachineSync, type ReadLayoutRequest, type SyncReply } from "./api";
import type { CloudClient } from "./cloud";
import type { RigAi } from "./ai";
import { askAi, chatRequest, lookUp, type AiData } from "./aiData";
import { makeExport, type DataExport } from "./export";
import { rangeMs, type ApplyMeta, type Change, type ChatEvent, type ChatMessage, type Log, type Range, type RigClient, type StepProgress } from "./client";
import { HistoryWindow, ownHistory } from "./history";
import { driftChanges, driftIds, driftNotice, type DriftFound } from "./drift";
import { cardChip, mainDrive, windowsDrive, cpuTemp, gpuTemp, mainDriveTemp } from "./limits";
import { HISTORY_WINDOW_MS, type Alert, type DiffRow, type Game, type HistoryPoint, type Issue, type PC } from "./model";
import { Recorder, LOG_INTERVAL_MS, type RecorderLog } from "./recorder";
import { BACKGROUND_DAYS, BackgroundLog, recentReadings, backgroundRecordings, isBackground, type RecorderCursor, type RecorderLink } from "./background";
import { CustomLog, customRecordings, type ProbeStatus } from "./probes";
import { checkRead, READ_LIMITS, type PcRead, type PcReadResult, type PcReadSpec } from "./reads";
import { WatchKeeper, logTimes, type Watch } from "./watches";
import { ADMIN_READ_WAIT_MS, ADMIN_READ_WORDS, adminReadHash, adminReadSays, type AdminReadAsk } from "./adminRead";
import { isLook, lookText, screenLookReply, screenWords, type ScreenLook } from "./screen";
import type { ScreenHelper } from "./computer";
import { actReply, classifiedReply, helperAction, openReply, refusedClassified, refusedResult, shotReply, treeReply, windowNumber, windowsReply } from "./screenReplies";
import { oneEach } from "./oneEach";
import { gameNames, historyFromLog, withLogHistory } from "./logHistory";
import { checkRequest, cleanEvents, cleanProcesses, isServiceChange, limitsOf, toInfo, type PCEvent, type ProcessUse, type RawEvent, type Recording, type RecordingInfo, type RecordingRequest } from "./recordings";
import { costWords, type Inventory, type Snapshot, type SnapshotCost, type StorageScan, type SystemFacts } from "./telemetry";
import { parseBootDisk, type BootDiskRead } from "./bootDisk";
import { cleanSizes, playedFrom, type CleanupRead, type CleanupSizes } from "./freeSpace";
import { cleanFolders, type KnownFolderRead } from "./moveFolders";
import { cleanDupes, cleanSpace, type DupeRead, type SpaceFolder } from "./clearSpace";
import { driveCareScript, parseDriveCare, type DriveCareRead } from "./driveCare";
import { checkupView, type CheckupView } from "./checkup";
import { crashCausesView, type CrashCausesView } from "./crashCauses";
import { cleanScreens, type ScreensRead } from "./screens";
import { cleanInput, type InputRead } from "./inputSettings";
import { gameReadyScript, parseGameReady, schedulingOf, type GameReadyRead } from "./gameReady";
import { sleepWakeView, type SleepWakeView } from "./sleepWake";
import { cleanRunning, type RunningRead } from "./running";
import { readAppsUsed, cleanLook, cleanServices, cleanUsers, cleanStartup, type AppLook, type AppShow, type AppsUsedRead, type PCService, type PcUser, type StartupEntry } from "./appMore";
import type { NetworkCheckReply, NetworkCheckState } from "./network";
import { checkTestRequest, resultLine, type HelperTestStart, type HelperTestState, type TestRequest, type TestView, type TestsOff } from "./pcTest";
import { TestRunner } from "./testRun";
import type { UpdatesCheck } from "./windowsUpdate";
import { cleanDevices, type Device, type DevicesReply } from "./devices";
import { cleanAppUpdates, type AppUpdatesReply } from "./appUpdates";
import { cleanDevSetup, devSetupForModel, type DevSetupReply } from "./devSetup";
import { cleanSoundTest, endpointFlow, SOUND_FAILED, type SoundFlow, type SoundTestReply } from "./sound";
import { cleanDrivers, type DriversReply } from "./drivers";
import { cleanPartFacts, withoutPrivate, type UnitFacts } from "./sheet";
import { suggestUpgrades } from "./upgrades";
import { machineWord } from "./machineWord";
import type { GameRequirements } from "./canItRun";
import { shopFor } from "./shop";
import { spotHistory, withDriveFacts, type SpotLog } from "./smart";
import { writtenPace, type DrivePace, type WrittenLog } from "./driveLife";
import { buildPC, type DayMax, type Identity } from "./view";
import { SLOW_LOUD_APPS } from "./slowLoud";
import { kvChats, type ChatStore } from "./chats";
import { cimTime } from "./plan";

/** How long one part of the settings read may take before the page stops waiting for the rest: the helper gives a read 20 seconds. */
const SETTINGS_PART_MS = 60_000;

/** The elevated Windows helper (or a stand-in). One call at a time, with the slow reads run aside so the sensors don't wait for them (aside.ts). */
export interface HelperLink {
  hello(): Promise<{ version: string; elevated: boolean }>;
  inventory(): Promise<Inventory>;
  facts(): Promise<SystemFacts>;
  snapshot(): Promise<Snapshot>;
  /** What the snapshots since the last call took, for the log. Missing on older helpers. */
  cost?(): Promise<SnapshotCost>;
  /** Makes one catalog change and returns the call that puts it back, and what reading it back showed. */
  apply(call: ActionCall): Promise<FixApplied>;
  /** What a power setting holds now, for the preview. Missing on older helpers. */
  readFix?(call: ActionCall): Promise<FixNow>;
  /** Windows crash and error events since a time. Read-only; missing on helpers from before recordings. */
  events?(sinceMs: number): Promise<RawEvent[]>;
  /** The busiest apps right now, by processor and memory use. Read-only. */
  processes?(): Promise<ProcessUse[]>;
  /** Every app running now, grouped the way Task Manager groups it, with its windows and whether it responds (Running.cs). Read-only; missing on older helpers. */
  running?(): Promise<unknown>;
  /** One process looked at closely, Windows' services, what starts with Windows, who is signed in, and what apps used since `from` (appMore.ts). Read-only, but for `show`, which opens a window and changes nothing. Missing on older helpers. */
  apps?(what: "look" | "services" | "startup" | "users" | "used" | "show", params?: { pid?: number; show?: AppShow; from?: number; to?: number }): Promise<unknown>;
  /**
   * What fills each drive, from the helper's last folder scan; it starts another in the background when that's a day old,
   * or now when `fresh`. Answers at once. Read-only; missing on helpers before 0.1.8.
   */
  storage?(fresh?: boolean): Promise<StorageScan>;
  /** How much the usual safe-to-clear places hold now. Read-only, answers within a few seconds, and never throws for a place it can't read. Missing on older helpers. */
  cleanupSizes?(): Promise<CleanupSizes>;
  /**
   * The connection check: `start` begins one on the helper's own thread (unless one is running) and answers at once, so
   * readings keep coming while it pings; later calls say whether it's still running, and give the last one it finished.
   * Read-only; missing on helpers before the check.
   */
  network?(start: boolean): Promise<NetworkCheckState>;
  /**
   * "Test my PC" (PcTest.cs): `start` begins a drive speed test or a load test on the helper's own threads and answers at
   * once; `state` says how it's going and, at the end, what it measured; `stop` ends it early. It writes only its own
   * temporary file, deleted when it's done. Missing on helpers before the tests.
   */
  test?(method: "start" | "state" | "stop", params?: HelperTestStart): Promise<HelperTestState>;
  /**
   * Windows Update's list (WindowsUpdate.cs): `start` begins a read on the helper's own thread, unless one is running,
   * and answers at once; later calls say whether it's still running, and give the last one finished. Read-only; missing
   * on helpers before it.
   */
  updates?(start: false | "local" | "online"): Promise<UpdatesCheck>;
  /** The devices plugged in, by kind, with problem codes, USB link speed, Bluetooth battery and HDR (Devices.cs). Read-only; missing on older helpers. */
  devices?(): Promise<unknown>;
  /** A chime on one speaker, or how loud one microphone is for half a second (Audio.cs). Changes nothing; missing on older helpers. */
  audio?(method: "play" | "listen", params: { endpoint: string }): Promise<unknown>;
  /** Each device's driver, every maker's package in the driver store and when Windows set each device up (Drivers.cs). Read-only; missing on older helpers. */
  drivers?(): Promise<unknown>;
  /** Every fact of every part for its sheet (PartFacts.cs). Answers at once with what it has and says while it's still reading; `again` reads afresh. Read-only; missing on older helpers. */
  partFacts?(again: boolean): Promise<unknown>;
  /** One read the chat asked for: a registry key, CIM instances, or a command or script that checks as a read. Returns what it found as text. Missing on helpers before live reads. */
  read?(req: PcReadSpec): Promise<string>;
  /** Command and native steps: check, preview, apply, undo and read (StepRpc). Missing on helpers before general commands. */
  step?: StepLink["step"];
  /**
   * How far a folder move has come while the helper runs it, from the small file its worker writes as it copies, read by
   * the desktop app itself (the helper is busy with the move). Null when nothing is copying. Missing outside the desktop app.
   */
  progress?(): Promise<StepProgress | null>;
  /** Stops the download the helper is busy with, the same way: a small file its worker looks for. Missing outside the desktop app. */
  cancel?(): Promise<void>;
}

/** What the app says when the helper is from before computer use. */
export const SCREEN_OLD_HELPER = "This PC's Rig helper can't look at app windows yet. Update Rig, then ask again.";
const NOT_A_WINDOW = "That isn't a window Rig listed. Ask for the windows again.";

/** What the Rig app's approval says when the person chose No at Windows' permission prompt. */
export const APPROVE_DECLINED = "Windows didn't give permission, so the change isn't approved.";
/** The helper stored a step this app fingerprints differently, so the card would show one change and run another. */
export const STEP_DIFFERS = "Rig's helper read this change differently than the Rig app did, so there is nothing to approve. Update Rig, then ask again.";

/** The battery charge limit is read this often at most: a firmware read asks the maker's class, which can be slow. */
const CHARGE_READ_MS = 30 * 60_000;

/** The folder scan is asked for this often, and every few seconds while one runs, so the map fills in when it's done. */
export const SCAN_ASK_MS = 30 * 60_000;
/** How often the app asks whether the connection check is done, and how long it waits before giving up. */
export const NETWORK_POLL_MS = 400;
export const NETWORK_WAIT_MS = 20_000;
export const SCAN_RUNNING_ASK_MS = 15_000;

/** Small on-disk store kept by the desktop shell (SQLite). */
export interface LocalStore {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
  addHistory(p: HistoryPoint): Promise<void>;
  history(sinceMs: number): Promise<HistoryPoint[]>;
  /** May hold changes stored by older versions; LocalClient reads them through changeOf. */
  changes(): Promise<StoredChange[]>;
  putChange(c: Change): Promise<void>;
}

export interface LocalOptions {
  /** How often to read sensors. */
  tickMs?: number;
  /** How often to read sensors while Rig's window is minimised or hidden (setQuiet), unless a recording runs. */
  quietTickMs?: number;
  /** One history point per this many milliseconds (highest temperatures in the window). */
  historyEveryMs?: number;
  /** Upload to the account this often while signed in. */
  syncEveryMs?: number;
  /**
   * Upload this often instead while Rig's window is minimised or hidden (setQuiet). The account's database sleeps
   * only after 5 minutes without a query, so a 5-minute upload from a PC nobody is looking at kept it on all day.
   */
  quietSyncEveryMs?: number;
  /** Settings are re-read this often, and right after every change. */
  factsEveryMs?: number;
  /** Drives and the rest of the inventory are re-read this often, so free space stays current. */
  inventoryEveryMs?: number;
  now?: () => number;
  /** Shows a notification outside the app's window when a recording finishes. */
  notify?: (n: { title: string; body: string }) => void;
  /** Shows a notification when something Rig watches for happens, or a check back is due (watches.ts). Defaults to notify. */
  notifyWatch?: (n: { title: string; body: string }) => void;
  /** Rig's background recorder service, which keeps a log while the app is closed. Missing where there's none. */
  recorder?: RecorderLink | null;
  /** How often to read what the background recorder added. */
  backgroundEveryMs?: number;
  /** Debug log: each step of the first read with its timing, and sensor or sync trouble. */
  log?: Log;
  /**
   * Has Windows ask for permission to run a step that needs admin rights, for the previewed step by its nonce and
   * stepHash. Rejects with APPROVE_DECLINED when the person chose No. Missing where Rig can't ask.
   */
  approveStep?: ((nonce: string, hash: string) => Promise<void>) | null;
  /** The person's own AI, which answers on this device. */
  ai?: RigAi | null;
}

const EVENTS_DAYS = 30;
/** Every part's facts are read this often, and asked for this often and this many times while the helper reads them. */
const UNITS_EVERY_MS = 12 * 3600_000, UNITS_POLL_MS = 1500, UNITS_TRIES = 80;
/** After a read of them that failed or took too long. */
const UNITS_RETRY_MS = 5 * 60_000;
/** The parts of an upload that are left out while they're the same as last time. */
const syncParts = ["inventory", "facts", "changes", "games", "events"] as const;
type SyncPart = (typeof syncParts)[number];
/** History points sent to the account at most at once, after a time signed out or offline: five days. Older ones were never going to be sent. */
const UNSYNCED_MAX = 720;
const BACKGROUND_PAGES = 30;
/** The most events of the month kept: more than a busy PC's updates, services and sleeps come to. */
const EVENTS_KEPT = 3000;
/** What the account gets of Windows' events: the problems, updates and installs, not when the PC slept or which services changed. */
const accountEvents = (list: PCEvent[]) => cleanEvents(oneEach(list).filter((e) => e.kind !== "power" && !isServiceChange(e)));
const EVENTS_EVERY_MS = 5 * 60_000;
/** While the window is hidden, settings and parts are read this often: only the alerts about a filling or failing drive and protection that's off need them. */
const QUIET_PARTS_MS = 30 * 60_000;
/** With no reading for this long, what's shown is called paused, not live. While the window is hidden, readings can come a minute apart (READING_GAP_MS). */
const PAUSED_MS = 15_000;
/** The parts are read again when Rig's window comes to the front and they're older than this, or this long after a read that failed. */
const PARTS_FRESH_MS = 60_000;
/** What reading the sensors costs goes in the log once Rig has settled, and then this often. */
const COST_FIRST_MS = 2 * 60_000, COST_EVERY_MS = 6 * 3600_000;
/** The background recorder's last five minutes: it answers on its next round, five seconds apart, so it's asked this often, this many times. */
const RECENT_ASK_MS = 700, RECENT_TRIES = 18;
/** The cards' voltage table is written down this often while one is at work. */
const VOLTS_SAVE_MS = 5 * 60_000;
/** On battery, the busiest apps are read for the history this often. */
const APPS_EVERY_MS = 2 * 60_000;

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
/** How a read with admin rights reaches the person in Rig's own chat: the card that waits for Look, and its updates. */
interface AdminTalk { ask(a: AdminReadAsk): Promise<boolean>; tell(a: AdminReadAsk): void }
const dayKey = (t: number) => new Date(t).toDateString();

export class LocalClient implements RigClient {
  readonly kind = "desktop" as const;
  readonly caps = { local: true, applyChanges: true };

  private inv: Inventory | null = null;
  private facts: SystemFacts | null = null;
  private factsAt = 0;
  /** When the parts are next due counts from invAt; partsAt is when they were last really read. */
  private invAt = 0;
  private partsAt = -Infinity;
  private partsFailedAt = -Infinity;
  private started!: () => void;
  private readonly firstStart = new Promise<void>((ok) => { this.started = ok; });
  private alertState: AlertState = emptyAlertState();
  private alerts: Alert[] = [];
  /** History the alerts compare against, oldest first. */
  private recent: HistoryPoint[] = [];
  private snap: Snapshot | null = null;
  private trace = new TraceKeeper();
  /** What the graphics cards run at under load, by voltage. On this PC only: nothing uploads it. */
  private volts = new CardVoltKeeper();
  private voltsSaved = 0;
  /** The helper's mark for the graphics drivers the parts were last read with (Snapshot.graphics). */
  private graphics?: string;
  /** Every part's facts for its sheet, and when they were read. Kept in the store, so the next start shows them at once. */
  private units: UnitFacts[] | null = null;
  private unitsAt = -Infinity;
  private unitsReading = false;
  /** How long after that they're read again, and whether the helper's own copy is too old to take then. */
  private unitsWait = UNITS_RETRY_MS;
  private unitsStale = false;
  /** Names the facts as they are now in an upload, and the ones the account keeps (PC.unitsId). */
  private unitsId?: string;
  /** How fast each drive is written to, by its disk number (driveLife.ts). */
  private drivePace?: Record<string, DrivePace>;
  private sentUnits?: string;
  /** When the last reading came in, by this app's clock, and whether the screens were told that readings stopped. */
  private snapAt = 0;
  private saidPaused = false;
  /** A beat came while the last reading was still on its way: the next one starts as soon as that's in. */
  private late = false;
  /** The slower reads behind a reading are under way. */
  private choring = false;
  /** How far apart readings came while Rig showed, for the log. */
  private beats = { n: 0, ms: 0, most: 0 };
  private costAt: number | null = null;
  private earlier = false;
  /** When the last tick ran, to notice the clock being set back. */
  private tickedAt = -Infinity;
  /** The findings about live readings, held from one reading to the next. */
  private steady: Steady = emptySteady();
  /** Board inputs judged to have nothing on them: they stay out until their value moves. */
  private emptyInputs = new Set<string>();
  private identity: Identity & { at?: string } = {};
  private dayMax: DayMax = {};
  private day = "";
  private window: HistoryWindow | null = null;
  /** A laptop's power settings the battery savers look at, read with the facts (they aren't in them). */
  private power: PowerNow = {};
  /** A Dell or HP laptop's battery charge limit, from the helper's firmware read, and when it was read. */
  private charge: ChargeRead | null = null;
  private chargeAt = 0;
  /** When the busiest apps were last read for the history window, while on battery. */
  private appsAt = 0;
  /**
   * The time of the newest history point the account has. Every point is on disk already, in history, so the points the
   * account is behind on are the ones after this: kept as one number, not a growing list rewritten every ten minutes.
   */
  private syncedTo = 0;
  /** Each part of the last upload the account took, as sent, so the next one leaves out what hasn't changed. Empty: send them all. */
  private sentParts = new Map<SyncPart, string>();
  /** Off once a server turned down an upload with parts left out, as one from before it took them does. */
  private partsOk = true;
  private listeners = new Set<(pc: PC) => void>();
  private timers: ReturnType<typeof setInterval>[] = [];
  private ticker: { every: number; timer: ReturnType<typeof setInterval> } | null = null;
  private running = false;
  /** Rig's window is minimised or hidden: read less often, and only tell the screens when the alerts change. */
  private quiet = false;
  private quietAt = Infinity;
  /** The person paused the readings from the icon by the clock (pauseReadings). */
  private held = false;
  /** When the last upload started, on the clock in `now`. */
  private syncedAt = -Infinity;
  private emitted = "";
  private ready: Promise<void> | null = null;
  /** What start() is waiting on, so a stalled first read can say where it's stuck. */
  private step: string | null = null;
  private busy = false;
  private lastError: string | null = null;
  private o: Required<LocalOptions>;
  private recorder: Recorder;
  private recListeners = new Set<(list: RecordingInfo[]) => void>();
  /** Recordings the account hasn't got the latest version of yet. */
  private unsent = new Set<string>();
  /** What the person said each sudden shutdown was, so it isn't counted. */
  private explained: StopsExplained = {};
  /** The graphics card's power limit as it was last seen, and the last time it changed. */
  private cardLimit: { watts: number; changed?: { at: number; from: number } } | null = null;
  private eventLog: { at: number; list: PCEvent[] } | null = null;
  /** When reading Windows' event log last failed. */
  private eventsFailedAt = -Infinity;
  private eventRead: Promise<void> | null = null;
  /** What the background recorder logged, read a little at a time. Kept on this PC only: sync never sends it. */
  private bg = new BackgroundLog();
  private bgCursor: RecorderCursor | null = null;
  private bgAt = -Infinity;
  private bgReading: Promise<void> | null = null;
  private bgRecs: Recording[] = [];
  /** History the app missed, made from the recorder's log (logHistory.ts) and kept in the store. On this PC only: sync sends `recent` alone. */
  private fromLog: HistoryPoint[] = [];
  private pastMade: { recent: HistoryPoint[]; n: number; fromLog: HistoryPoint[]; list: HistoryPoint[] } | null = null;
  private allMade: { windows: PCEvent[] | undefined; log: RawEvent[]; n: number; list: PCEvent[] } | null = null;
  /** What the custom logs wrote, and what the recorder says about them. Kept on this PC only too. */
  private custom = new CustomLog();
  /** What Rig watches for on this PC, kept in the store and looked at with the events (watches.ts). */
  private watcher = new WatchKeeper({
    get: () => this.store.get("watches"), set: (v) => this.store.set("watches", v), now: () => this.o.now(),
    notify: (n) => this.o.notifyWatch(n),
  });
  private customCursor: RecorderCursor | null = null;
  private probeStatus: ProbeStatus[] | null = null;
  /** The helper's last folder scan, and when Rig last asked for it. */
  private scan: StorageScan | null = null;
  private scanAskedAt = -Infinity;
  private scanReading: Promise<void> | null = null;
  /** A liquid cooler's own controller among the devices, from the last time the Devices tab read them: kept in the store, so the cooler drawn is the same after Rig is opened again. */
  private deviceList: Pick<Device, "name" | "id">[] | undefined;
  /** "Test my PC", made on first use. */
  private tests: TestRunner | null = null;
  /** Steps the helper previewed, by nonce: the step as it was checked and the helper's verdict. */
  private previewed = new Map<string, { step: HelperStep; verdict: Allowed; expiresAt: string }>();
  /** The looks the helper answered for the chat, by id, so a screen step is checked here against the look it names. */
  private looks = new Map<string, ScreenLook>();

  /** Changes being made or undone now. What the helper did is only in Changes once it has answered. */
  private changesNow = 0;
  private makingListeners = new Set<() => void>();
  readonly making = {
    get: () => this.changesNow > 0,
    subscribe: (fn: () => void) => { this.makingListeners.add(fn); return () => { this.makingListeners.delete(fn); }; },
  };
  private async whileMaking<T>(work: () => Promise<T>): Promise<T> {
    this.changesNow++;
    this.makingListeners.forEach((f) => f());
    try { return await work(); } finally { this.changesNow--; this.makingListeners.forEach((f) => f()); }
  }

  /** Computer use's calls to the helper, for the app's gate. */
  readonly screen: ScreenHelper = {
    windows: async () => windowsReply(await this.screenCall("screen.windows", {})),
    open: async (app) => (typeof app === "string" && app.length <= 120 ? openReply(await this.screenCall("screen.open", { app })) : refusedResult(screenWords("open-unknown"))),
    shot: async (window) => {
      const n = windowNumber(window);
      return n === null ? refusedResult(NOT_A_WINDOW) : shotReply(await this.screenCall("screen.shot", { window: n }), window);
    },
    tree: async (window, opts = {}) => {
      const n = windowNumber(window);
      if (n === null) return refusedResult(NOT_A_WINDOW);
      return treeReply(await this.screenCall("screen.tree", { window: n, ...(opts.depth !== undefined ? { depth: opts.depth } : {}), ...(opts.find !== undefined ? { find: opts.find } : {}) }), window);
    },
    classify: async (window, action) => {
      const n = windowNumber(window);
      if (n === null) return refusedClassified(NOT_A_WINDOW, action);
      const sent = helperAction(action);
      if (typeof sent === "string") return refusedClassified(sent, action);
      return classifiedReply(await this.screenCall("screen.classify", { window: n, action: sent }), action);
    },
    act: async (nonce) => (/^[0-9a-f]{32}$/.test(nonce) ? actReply(await this.screenCall("screen.act", { nonce })) : refusedResult(screenWords("act-nonce"))),
  };

  /** One computer-use call to the helper. An error from the helper's side is answered as its refusal, so the gate shows it. */
  private async screenCall<K extends "screen.windows" | "screen.shot" | "screen.tree" | "screen.open" | "screen.classify" | "screen.act">(method: K, params: StepRpc[K]["params"]): Promise<unknown> {
    if (!this.link.step) return { refused: SCREEN_OLD_HELPER };
    try {
      return await this.link.step(method, params);
    } catch (e) {
      return { refused: (e instanceof Error ? e.message : String(e)).replace(/[^\x20-\x7e]/g, " ").slice(0, 300) || SCREEN_OLD_HELPER };
    }
  }

  /** Past Ask conversations, in the app's own store on this PC. */
  readonly chatStore: ChatStore;
  /** Computer use's gate, with its mode and Always allows in this PC's store. */
  readonly computer?: ComputerGate;

  constructor(private link: HelperLink, private store: LocalStore, private cloud: CloudClient | null, opts: LocalOptions = {}) {
    this.chatStore = kvChats(store);
    this.o = { tickMs: 1000, quietTickMs: 10_000, historyEveryMs: HISTORY_WINDOW_MS, syncEveryMs: 5 * 60_000, quietSyncEveryMs: 30 * 60_000, factsEveryMs: 30_000, inventoryEveryMs: 10 * 60_000, now: Date.now, notify: () => {}, recorder: null, backgroundEveryMs: 60_000, log: () => {}, approveStep: null, ai: null, ...opts, notifyWatch: opts.notifyWatch ?? opts.notify ?? (() => {}) };
    // Computer use needs the helper's step channel; without it the AI isn't offered app windows at all.
    if (link.step) this.computer = new ComputerGate({ helper: this.screen, store });
    else delete (this.aiData as Partial<AiData>).computer;
    this.recorder = new Recorder({
      pcId: () => this.id, source: link, store, now: () => this.o.now(), limits: () => limitsOf(this.view()), chip: () => this.chip,
      onChange: () => this.emitRecordings(),
      log: opts.recorder?.record ? this.recorderLog(opts.recorder) : null,
      onFinish: (r) => {
        this.o.notify(r.state === "failed"
          ? { title: "Rig's recording stopped", body: "It couldn't collect readings. Open Rig to see why." }
          : { title: "Rig finished recording", body: "Open Performance in Rig to see what it found." });
        void this.sendRecording(r.id);
      },
    });
    if (!cloud?.signInWithBrowser) (this as Partial<Record<"signInWithBrowser", unknown>>).signInWithBrowser = undefined;
    if (!cloud) (this as Partial<Record<"deleteAccount", unknown>>).deleteAccount = undefined;
    if (!link.storage) (this as Partial<Record<"measureDrives", unknown>>).measureDrives = undefined;
    if (!link.cleanupSizes) (this as Partial<Record<"cleanupSizes", unknown>>).cleanupSizes = undefined;
    if (!link.step) for (const k of ["knownFolders", "spaceFolder", "duplicates"] as const) (this as Partial<Record<typeof k, unknown>>)[k] = undefined;
    if (!link.progress) (this as Partial<Record<"stepProgress", unknown>>).stepProgress = undefined;
    if (!link.cancel) (this as Partial<Record<"cancelStep", unknown>>).cancelStep = undefined;
    if (!link.test) for (const k of ["startTest", "stopTest"] as const) (this as Partial<Record<typeof k, unknown>>)[k] = undefined;
    if (!link.updates) (this as Partial<Record<"windowsUpdates", unknown>>).windowsUpdates = undefined;
    if (!link.read) (this as Partial<Record<"bootDisk", unknown>>).bootDisk = undefined;
    if (!link.step) for (const k of ["driveCare", "screens", "keepScreenChange", "inputSettings", "gameReady"] as const) (this as Partial<Record<typeof k, unknown>>)[k] = undefined;
    if (!link.step) (this as Partial<Record<"sleepWake", unknown>>).sleepWake = undefined;
    if (!link.running || !link.step) (this as Partial<Record<"runningApps", unknown>>).runningApps = undefined;
    if (!link.apps || !link.step) for (const k of ["appLook", "services", "startupEntries", "pcUsers", "appsUsed", "showApp"] as const) (this as Partial<Record<typeof k, unknown>>)[k] = undefined;
    if (!link.step) (this as Partial<Record<"securityCheckup" | "crashCauses", unknown>>).securityCheckup = undefined;
    if (!link.step) (this as Partial<Record<"securityCheckup" | "crashCauses", unknown>>).crashCauses = undefined;
  }

  /** The background log as a recording sees it: on and writing, asked through the helper, read back from what's read of the log. */
  private recorderLog(rec: RecorderLink): RecorderLog {
    return {
      ready: async () => { const st = await rec.status(); return !!st.supported && st.service === "running"; },
      ask: (req) => rec.record!(req),
      refresh: () => this.readBackground(true),
      between: (from, to) => this.bg.between(from, to),
      lastT: () => this.bg.lastT,
    };
  }

  /** The graphics card's name, so every graphics reading and each app's graphics share is the card's own. */
  private get chip() { return this.inv ? cardChip(this.inv) : undefined; }
  private driveKept: { model: string; from: number } | null = null;
  /** The shown drive's model, so history follows the drive its page shows (mainDrive). */
  private get drive() { return this.inv ? mainDrive(this.inv) : undefined; }

  /** This PC's id, from the helper's inventory (a hash of Windows' machine id). */
  get id() { return this.inv?.machine.id ?? "this-pc"; }

  /** Reads the PC and starts the sensor, history and sync timers. Safe to call more than once. */
  start(): Promise<void> {
    if (this.ready) return this.ready;
    const ready = this.ready = (async () => {
      const began = performance.now();
      this.o.log("info", "start: reading this PC");
      void this.earlierReadings();
      this.identity = await this.stage("opening Rig's saved data", async () => await this.store.get<Identity>("identity") ?? {});
      this.inv = await this.withSpots(withDriveFacts(await this.stage("reading this PC's parts", () => this.link.inventory())));
      this.partsAt = this.invAt = this.o.now();
      // Settings aren't needed to show the PC, so a slow read doesn't hold it up: the next tick tries again.
      this.facts = await this.stage(`reading this ${this.word}'s settings`, () => this.link.facts()).catch(() => null);
      if (this.facts) { this.factsAt = this.o.now(); await this.readPower(); await this.readCharge(); }
      await this.stage("opening Rig's saved history", async () => {
        this.alertState = await this.store.get<AlertState>("alerts") ?? emptyAlertState();
        this.explained = cleanExplained(await this.store.get("stopsExplained"));
        this.cardLimit = await this.store.get<typeof this.cardLimit>("cardPowerLimit") ?? null;
        await this.followLimit();
        this.volts = new CardVoltKeeper(cleanCardVolts(await this.store.get("cardVolts")));
        this.recent = await this.store.history(this.o.now() - USUAL.baselineFrom * 864e5);
        this.fromLog = (await this.store.get<HistoryPoint[]>("historyFromLog")) ?? [];
        this.syncedTo = await this.store.get<number>("syncedTo") ?? await this.fromUnsynced();
        this.deviceList = await this.store.get<{ name: string; id?: string }[]>("coolerDevices") as typeof this.deviceList ?? undefined;
        this.unsent = new Set(await this.store.get<string[]>("recordingsUnsent") ?? []);
        const kept = await this.store.get<unknown>("partFacts");
        if (kept) this.units = cleanPartFacts(kept, this.o.now()).units;
        await this.recorder.load();
      });
      await this.stage("taking the first sensor reading", () => this.tick());
      this.step = null;
      this.o.log("info", `start: done in ${Math.round(performance.now() - began)} ms${this.lastError ? `, but sensors failed: ${this.lastError}` : ""}`);
      this.running = true;
      this.started();
      this.schedule();
      void this.afterRestart();
      void this.afterUpdate();
      // Watches are looked at as often as Windows' events are read again.
      void this.stepWatches();
      this.timers.push(setInterval(() => void this.stepWatches(), EVENTS_EVERY_MS));
      if (this.cloud) {
        this.timers.push(setInterval(() => this.syncDue(), this.o.syncEveryMs));
        void this.sync();
      }
    })();
    // A start that failed is tried again on the next call.
    ready.catch(() => { if (this.ready === ready) this.ready = null; });
    return ready;
  }

  /** Settles once a start has worked, the first or a later try, so what runs beside Rig (alert notifications) begins then. */
  whenReady(): Promise<void> { return this.firstStart; }

  stop() {
    this.timers.forEach(clearInterval);
    this.timers = [];
    if (this.ticker) clearInterval(this.ticker.timer);
    this.ticker = null;
    this.running = false;
    this.ready = null;
  }

  /**
   * Rig's window was minimised or hidden (true), or shown again (false). While quiet the sensors are read less often
   * (unless a recording runs), settings and parts every half hour, the background log waits, and the screens hear only
   * of alerts starting or ending, so notifications still go out. Showing again brings the screens up to date at once.
   */
  setQuiet(quiet: boolean) {
    if (quiet === this.quiet) return;
    this.quiet = quiet;
    const now = this.o.now(), hidden = now - this.quietAt;
    if (quiet) this.quietAt = now;
    this.schedule();
    // Readings from before the window was hidden aren't shown as paused for the moment the next one takes.
    if (!quiet) { if (!this.pausedNow()) this.emit(); this.partsIfOld(); void this.tick(); if (this.running) { this.syncDue(); if (hidden > TRACE_GAP_MS) void this.earlierReadings(); } }
  }

  /**
   * Pause readings, from the icon by the clock: nothing on this PC is read by itself until it's resumed, as if Rig were
   * closed. A recording the app keeps picks up where it left off, and one the background log keeps goes on.
   */
  pauseReadings(on: boolean) {
    if (on === this.held) return;
    this.held = on;
    this.o.log("info", on ? "sensors: paused by the person" : "sensors: resumed");
    if (!on && this.running) void this.tick();
  }

  /** Whether Rig can keep watch with its window closed: it has started, with the admin rights heat is read with. */
  get canWatch(): boolean { return this.running && !!this.snap?.elevated; }
  /** Whether readings are coming in. */
  get reading(): boolean { return this.running && !this.held && !this.lastError && !this.pausedNow(); }

  /** Rig's window came to the front: something may have changed outside it, so parts read over a minute ago are read again now. */
  async cameToFront(): Promise<void> {
    if (this.running && this.partsIfOld()) await this.tick();
  }

  /** The next tick reads the parts again. */
  private partsDue() { this.invAt = -Infinity; }
  /** The same, only when they were read, or couldn't be, over a minute ago. */
  private partsIfOld(): boolean {
    const old = this.o.now() - Math.max(this.partsAt, this.partsFailedAt) > PARTS_FRESH_MS;
    if (old) this.partsDue();
    return old;
  }

  /** Reads this PC's parts: free space, drives, screens, drivers. A read that fails keeps the last one and is tried again in a minute. */
  private async readParts(): Promise<boolean> {
    const now = this.o.now();
    try {
      this.inv = await this.withSpots(withDriveFacts(await this.link.inventory()));
      this.partsAt = this.invAt = now;
      await this.followLimit();
      return true;
    } catch (e) {
      this.partsFailedAt = now;
      this.invAt = now - this.o.inventoryEveryMs + PARTS_FRESH_MS;
      this.o.log("warn", `parts: couldn't read them, trying again in a minute: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }

  /**
   * Every fact of every part for its sheet: once after a start, again when a graphics driver changed, and twice a day for
   * what does move (a drive's counters, a battery's wear). The helper reads on its own thread, so this asks until it's done.
   */
  private async readUnits(again = false): Promise<void> {
    if (!this.link.partFacts) return;
    this.unitsStale ||= again;
    if (this.unitsReading) return; // That read sees it's stale and goes round once more.
    this.unitsReading = true;
    const began = performance.now();
    let wait = UNITS_RETRY_MS, reading = false;
    try {
      for (let tries = 0; tries < UNITS_TRIES; tries++) {
        // A helper in the middle of a read doesn't start another.
        const afresh = this.unitsStale && !reading;
        const read = cleanPartFacts(await this.link.partFacts(afresh), this.o.now());
        if (afresh) this.unitsStale = false;
        reading = read.reading;
        if (read.units.length) {
          // A helper that just started has the first parts only: the others stay as they were until it's done.
          const has = new Set(read.units.map((u) => u.part));
          this.units = reading ? [...read.units, ...(this.units ?? []).filter((u) => !has.has(u.part))] : read.units;
          this.unitsId = undefined;
          if (!reading) void this.followWrites(this.units);
          this.emit();
        }
        if (!reading && !this.unitsStale) {
          wait = UNITS_EVERY_MS;
          if (read.units.length) await this.store.set("partFacts", read);
          this.o.log("info", `parts: read ${read.units.length} parts' facts in ${Math.round(performance.now() - began)} ms`);
          return;
        }
        if (reading) await new Promise((ok) => setTimeout(ok, UNITS_POLL_MS));
      }
      this.o.log("warn", "parts: the helper is still reading the parts' facts");
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      // An older helper doesn't know the call, and won't until it's updated.
      if (/doesn't know/.test(why)) wait = UNITS_EVERY_MS;
      this.o.log("warn", `parts: couldn't read their facts: ${why}`);
    } finally {
      this.unitsReading = false;
      this.unitsAt = this.o.now();
      this.unitsWait = wait;
    }
  }

  /** Hard drives' bad spots with how many are new, against one count a day kept on this PC. Without the store, the counts alone. */
  private async withSpots(inv: Inventory): Promise<Inventory> {
    if (!inv.disks.some((d) => d.badSpots)) return inv;
    try {
      const { inv: out, log, changed } = spotHistory(inv, await this.store.get<SpotLog>("driveSpots") ?? {}, this.o.now());
      if (changed) await this.store.set("driveSpots", log);
      return out;
    } catch { return inv; }
  }

  /** Keeps what each drive's counters say once a day, for how fast each one is written to. */
  private async followWrites(units: readonly UnitFacts[]) {
    try {
      const { pace, log, changed } = writtenPace(units, await this.store.get<WrittenLog>("driveWrites") ?? {}, this.o.now());
      if (changed) await this.store.set("driveWrites", log);
      const was = this.drivePace;
      this.drivePace = Object.keys(pace).length ? pace : undefined;
      if (was || this.drivePace) this.emit();
    } catch { /* Without the store there's no pace, and the page goes by the drive's whole life. */ }
  }

  /** Notes when the graphics card's power limit moves, so "it stays on since you set it back" can be said. */
  private async followLimit() {
    const now = powerLimitOf(this.inv?.gpus.find((g) => !g.integrated)?.limits), was = this.cardLimit;
    if (!now || now.watts === was?.watts) return;
    this.cardLimit = { watts: now.watts, ...(was ? { changed: { at: this.o.now(), from: was.watts } } : {}) };
    await this.store.set("cardPowerLimit", this.cardLimit).catch(() => {});
  }

  /** What the checks read beside the parts and this moment's readings: the same for Home's findings and the alerts. */
  private evidence(): Pick<HealthInput, "events" | "history" | "now" | "cutTest" | "limitChange"> {
    return { events: this.known(), history: this.past(), now: this.o.now(), cutTest: this.tests?.cut() ?? null, limitChange: this.cardLimit?.changed ?? null };
  }

  /** What the person says a sudden shutdown was: it's left out of the count, on every page, until they take it back. */
  async explainStop(id: string, at: number, why: StopReason | null): Promise<void> {
    if (!(await this.isLocal(id))) return;
    this.explained = explainStop(this.explained, at, why, this.o.now());
    this.allMade = null;
    await this.store.set("stopsExplained", this.explained);
    await this.watchAlerts(this.o.now());
    this.emit();
  }

  /** No reading has come in for a while, so what's held isn't now. */
  private pausedNow() {
    const age = this.o.now() - this.snapAt;
    // A reading from the future: the clock was set back, and nothing has come in since.
    return !!this.snap && (age > (this.quiet ? READING_GAP_MS : PAUSED_MS) || age < -1000);
  }

  /** The clock was set back (a flat board battery, or another system on this PC): everything timed from the old clock is due now. */
  private clockBack(now: number) {
    this.o.log("info", "clock: set back, reading everything again");
    this.factsAt = this.invAt = this.partsFailedAt = this.appsAt = this.scanAskedAt = this.bgAt = this.eventsFailedAt = this.syncedAt = -Infinity;
    this.chargeAt = 0;
    if (this.eventLog) this.eventLog.at = -Infinity;
    this.window = null;
    this.syncedTo = Math.min(this.syncedTo, now);
  }

  /** A reading as every screen gets it: only temperatures that can be true, and no board input that has nothing on it. */
  private believed(raw: Snapshot): Snapshot {
    const s = believable(raw);
    const coolest = coolestPart(s.sensors);
    for (const x of s.sensors) {
      if (x.hw !== "board" || x.type !== "temperature" || x.value == null) continue;
      if (unplugged(x, coolest)) this.emptyInputs.add(x.id);
      // Which part is coolest moves from one reading to the next, so only the input itself moving brings it back.
      else if (x.min !== x.max) this.emptyInputs.delete(x.id);
    }
    return this.emptyInputs.size ? { ...s, sensors: s.sensors.map((x) => (this.emptyInputs.has(x.id) ? { ...x, value: null } : x)) } : s;
  }

  /** Today's highs from what was logged before Rig was closed, by the sensor that stands for each part. */
  private seedDayMax() {
    const s = this.snap, today = ownHistory(this.recent, this.driveKept?.from).filter((p) => dayKey(p.t) === this.day);
    if (!s || !today.length) return;
    const seed = (id: string | undefined, key: "cpu" | "gpu" | "drive" | "board") => {
      const top = Math.max(0, ...today.map((p) => p[key] ?? 0));
      if (id && top > 0 && top < 127) this.dayMax[id] = Math.max(this.dayMax[id] ?? 0, top);
    };
    seed(cpuTemp(s)?.id, "cpu"); seed(gpuTemp(s, this.chip)?.id, "gpu");
    seed(mainDriveTemp(s, this.drive?.model, this.drive?.number)?.id, "drive"); seed(boardTemp(s)?.id, "board");
  }

  /**
   * The timer's upload: every syncEveryMs while Rig's window shows, every quietSyncEveryMs while it's minimised or
   * hidden. Half a timer step of slack, so a tick that lands a moment early isn't put off to the next one.
   */
  private syncDue() {
    if (this.held) return;
    const every = this.quiet ? this.o.quietSyncEveryMs : this.o.syncEveryMs;
    if (this.o.now() - this.syncedAt < every - this.o.syncEveryMs / 2) return;
    void this.sync();
  }

  /** The sensor timer at the pace for now: quick while shown or recording, slower while quiet. */
  private schedule() {
    if (!this.running) return;
    const every = this.quiet && !this.recorder.active() ? this.o.quietTickMs : this.o.tickMs;
    if (this.ticker?.every === every) return;
    if (this.ticker) clearInterval(this.ticker.timer);
    this.ticker = { every, timer: setInterval(() => this.beat(), every) };
  }

  /** The timer's tick. One that finds the last reading still on its way runs right after it, once, so a slow reading costs no more time than it took. */
  private beat() {
    if (this.busy) this.late = true;
    void this.tick();
  }

  /** One step of the first read: named for a stalled screen, and timed in the log. */
  private async stage<T>(step: string, work: () => Promise<T>): Promise<T> {
    this.step = step;
    const t = performance.now();
    const ms = () => Math.round(performance.now() - t);
    try {
      const v = await work();
      this.o.log("info", `start: ${step} took ${ms()} ms`);
      return v;
    } catch (e) {
      this.o.log("error", `start: ${step} failed after ${ms()} ms: ${e instanceof Error ? e.message : String(e)}`);
      throw e;
    }
  }

  /**
   * One sensor read: updates the live view, today's highs and the history window. The slower reads that are due come after it,
   * and the next sensor read doesn't wait for them.
   */
  async tick() {
    if (this.held) return;
    if (this.busy) {
      // One call to the helper can hold up the readings for minutes: the screens hear once that they're not live.
      if (this.pausedNow() && !this.saidPaused) { this.saidPaused = true; this.emit(); }
      return;
    }
    this.busy = true;
    const now = this.o.now();
    try {
      if (now < this.tickedAt - 1000) this.clockBack(now);
      this.tickedAt = now;
      this.snap = this.believed(await this.link.snapshot());
      this.countBeat(this.o.now());
      this.snapAt = this.o.now();
      this.trace.add(this.snap);
      await this.keepVolts(now);
      this.saidPaused = false;
      if (this.lastError) this.o.log("info", "sensors: reading again");
      this.lastError = null;
      if (dayKey(now) !== this.day) { const opened = !this.day; this.day = dayKey(now); this.dayMax = {}; if (opened) { await this.followDrive(now); this.seedDayMax(); } }
      for (const s of this.snap.sensors) if (s.type === "temperature" && s.value != null) this.dayMax[s.id] = Math.max(this.dayMax[s.id] ?? 0, s.value);
      await this.record(now);
      await this.watchAlerts(now);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== this.lastError) this.o.log("warn", `sensors: ${msg}`);
      this.lastError = msg;
    } finally {
      this.busy = false;
    }
    this.emit();
    // A recording still ends on time with no reading this tick, so one whose sensors keep failing says it stopped.
    const read = this.lastError ? null : this.snap;
    if (this.late) { this.late = false; if (this.ticker) void this.tick(); }
    await Promise.all([
      this.recorder.tick(read).catch((e: unknown) => this.o.log("warn", `recording: ${e instanceof Error ? e.message : String(e)}`)),
      this.chores(now, !!read),
    ]);
    this.schedule();
  }

  /** The reads behind a sensor reading that are due: settings, parts, and what only starts here. `ok`: the sensors could be read. */
  private async chores(now: number, ok: boolean): Promise<void> {
    if (this.choring) return;
    this.choring = true;
    let news = false;
    try {
      // They only feed the screens, so they wait while the window is hidden; showing it again catches up.
      // A recording the log keeps is read back from the log even while the window is hidden, so it finishes on time.
      if (ok && (!this.quiet || this.recorder.active()?.kept === "log")) void this.readBackground();
      // The crash alert and checks read Windows' event log, hidden or not; it's cached, so this reads it at most every few minutes.
      if (ok && this.link.events && now - this.eventsFailedAt > EVENTS_EVERY_MS) void this.windowsEvents().catch(() => {});
      if (ok && !this.quiet) void this.readStorage(now).catch(() => {});
      if (ok && !this.quiet && now - this.unitsAt > this.unitsWait) void this.readUnits(this.unitsWait === UNITS_EVERY_MS);
      // Settings and parts mostly feed the screens: while hidden they're read now and then for the alerts that need them,
      // and the first read after showing catches up.
      if (now - this.factsAt > (this.quiet ? Math.max(QUIET_PARTS_MS, this.o.factsEveryMs) : this.o.factsEveryMs)) { this.factsAt = now; this.facts = await this.link.facts().catch(() => this.facts); await this.readPower(); await this.readCharge(); news = true; }
      if (now - this.invAt > (this.quiet ? Math.max(QUIET_PARTS_MS, this.o.inventoryEveryMs) : this.o.inventoryEveryMs)) news = await this.readParts() || news;
      if (ok) news = await this.followGraphics() || news;
      if (ok) await this.batteryApps(now);
      if (ok) await this.logCost(now);
      // What the parts and settings say now, on the reading that's already on screen.
      if (news && this.snap) await this.watchAlerts(this.o.now());
    } catch (e) {
      this.o.log("warn", `chores: ${e instanceof Error ? e.message : String(e)}`);
    } finally { this.choring = false; }
    if (news) this.emit();
  }

  private countBeat(now: number) {
    const gap = now - this.snapAt;
    if (this.quiet || !this.running || gap <= 0 || gap > PAUSED_MS) return;
    this.beats = { n: this.beats.n + 1, ms: this.beats.ms + gap, most: Math.max(this.beats.most, gap) };
  }

  /** How far apart readings come and what they take, in the log a couple of minutes after the start and then every few hours. */
  private async logCost(now: number) {
    this.costAt ??= now + COST_FIRST_MS;
    if (now < this.costAt || !this.link.cost) return;
    this.costAt = now + COST_EVERY_MS;
    const { n, ms, most } = this.beats;
    this.beats = { n: 0, ms: 0, most: 0 };
    const cost = await this.link.cost().catch(() => null);
    this.o.log("info", `sensors: ${n ? `a reading every ${(ms / n / 1000).toFixed(2)} s while Rig shows, ${(most / 1000).toFixed(1)} s at most` : "no readings while Rig showed"}${cost ? `; ${costWords(cost)}` : ""}`);
  }

  /**
   * The last five minutes as the background recorder held them, put in front of Rig's own readings, so a line is there the
   * moment a chart opens. Asked for as Rig starts, and when its window comes back after being hidden. Real readings at their
   * own times, five seconds apart. Without the recorder, the lines start with Rig's first reading.
   */
  private async earlierReadings(): Promise<void> {
    const recent = this.o.recorder?.recent?.bind(this.o.recorder);
    if (!recent || this.earlier || this.held) return;
    this.earlier = true;
    try {
      if (!(await recent(true))) return;
      for (let i = 0; i < RECENT_TRIES; i++) {
        await new Promise((ok) => setTimeout(ok, RECENT_ASK_MS));
        const got = await recent(false);
        if (!got) return;
        if (!got.lines?.length) continue;
        // The first of Rig's own readings says which of the board's inputs have nothing on them.
        for (let w = 0; !this.snap && w < 100; w++) await new Promise((ok) => setTimeout(ok, RECENT_ASK_MS));
        const readings = recentReadings(got.lines).map((s) => believable(s)).map((s) => (this.emptyInputs.size ? { ...s, sensors: s.sensors.filter((x) => !this.emptyInputs.has(x.id)) } : s));
        this.trace.before(readings);
        this.o.log("info", `sensors: ${readings.length} earlier readings from the background recorder`);
        return;
      }
      this.o.log("info", "sensors: the background recorder didn't give its last readings");
    } catch (e) {
      this.o.log("info", `sensors: no earlier readings: ${e instanceof Error ? e.message : String(e)}`);
    } finally { this.earlier = false; }
  }

  /** Adds the reading to the cards' voltage table, and writes it down every few minutes of work. */
  private async keepVolts(now: number) {
    if (!this.volts.add(this.snap!) || Math.abs(now - this.voltsSaved) < VOLTS_SAVE_MS) return;
    this.voltsSaved = now;
    await this.store.set("cardVolts", this.volts.cards).catch(() => {});
  }

  /** A graphics driver put in or updated while Rig is open: the parts are read again right then, not at their next turn. */
  private async followGraphics(): Promise<boolean> {
    const now = this.snap?.graphics, was = this.graphics;
    if (!now || now === was) return false;
    if (!was) { this.graphics = now; return false; }
    if (this.o.now() - this.partsFailedAt < PARTS_FRESH_MS || !(await this.readParts())) return false; // Tried again in a minute.
    this.graphics = now;
    this.factsAt = 0; // Windows Update's list compares its drivers with the one in use now.
    this.o.log("info", "sensors: a graphics driver changed, so the parts were read again");
    void this.readUnits(true);
    return true;
  }

  /**
   * Which drive the recorded drive temperature is of, and from when: it follows the drive Windows runs from, so once that
   * changes, older points are another drive's. Older Rig kept no note and followed the first NVMe drive, which on
   * some PCs is an Optane module or a games drive.
   */
  private async followDrive(now: number) {
    const model = this.inv && windowsDrive(this.inv)?.model;
    if (!model || this.driveKept?.model === model) return;
    const kept = this.driveKept ?? await this.store.get<{ model: string; from: number }>("historyDrive");
    const before = kept?.model ?? (this.inv!.disks.find((d) => d.media === "nvme") ?? this.inv!.disks[0]).model;
    this.driveKept = { model, from: before === model ? kept?.from ?? 0 : now };
    await this.store.set("historyDrive", this.driveKept);
  }

  private async record(now: number) {
    if (!this.window) await this.followDrive(now);
    const w = this.window ??= new HistoryWindow(now, this.chip, this.drive?.model, this.drive?.number);
    if (this.snap) w.add(this.snap);
    if (now - w.from >= this.o.historyEveryMs) {
      const p = w.point();
      this.window = null;
      await this.store.addHistory(p);
      this.recent.push(p);
      const keep = now - USUAL.baselineFrom * 864e5;
      if (this.recent[0]?.t < keep) this.recent = this.recent.filter((x) => x.t >= keep);
    }
  }

  /** On battery, what kept the processor busy, so the battery page can say what drained it. One read every couple of minutes. */
  private async batteryApps(now: number) {
    const w = this.window;
    if (!w?.onBattery || !this.link.processes || now - this.appsAt < APPS_EVERY_MS) return;
    this.appsAt = now;
    const top = await this.link.processes().catch(() => null);
    if (top) w.addApps(cleanProcesses(top, undefined, this.chip));
  }

  /** Moves the alerts on by this reading, and keeps them on disk when one starts or ends so a restart carries on where it left off. */
  private async watchAlerts(now: number) {
    if (!this.inv) return;
    this.steady = stepSteady(this.steady, { inv: this.inv, snap: this.snap, facts: this.facts, history: this.recent, now }, now);
    const { state, alerts } = stepAlerts(this.alertState, { inv: this.inv, snap: this.snap, history: this.recent, now, loadLately: loadLately(this.steady), events: this.known(), trouble: troubleNow({ inv: this.inv, snap: this.snap, facts: this.facts, ...this.evidence() }) });
    this.alertState = state;
    const ids = (xs: Alert[]) => xs.map((a) => `${a.id}@${a.since}`).sort().join();
    const changed = ids(alerts) !== ids(this.alerts);
    this.alerts = alerts;
    if (changed) await this.store.set("alerts", state);
  }

  /** The live view of this PC. */
  view(): PC {
    if (!this.inv) throw new Error("Rig hasn't read this PC yet.");
    const paused = this.pausedNow();
    const { findings: _f, ...built } = buildPC(this.inv, this.snap, this.facts, this.identity, this.dayMax, { ...this.evidence(), scan: this.scan, power: this.power, sleep: this.bg.sleep, charge: this.charge, devices: this.deviceList, driveFrom: this.driveKept?.from, steady: this.steady, paused });
    // An alert about heat or a fan is about now, so it isn't said from readings that stopped; a full or worn drive still is.
    const pc = withAlerts({ ...built, id: this.id, ...(this.units?.length ? { units: this.units } : {}), ...(this.drivePace ? { drivePace: this.drivePace } : {}), ...(this.link.partFacts && this.unitsAt < 0 ? { unitsReading: true as const } : {}) }, paused ? this.alerts.filter((a) => a.kind !== "too-hot" && a.kind !== "fan-stopped") : this.alerts);
    if (paused) pc.summary = `${pc.lastSync}. The temperatures and speeds here are from then.`;
    if (this.lastError && !this.snap) {
      pc.summary = `Rig can't read the sensors right now. ${this.lastError}`;
      pc.issues = [sensorsOff(this.lastError), ...(pc.issues ?? [])];
    }
    return pc;
  }

  private emit() {
    if (!this.inv) return;
    const alerts = this.alerts.map((a) => `${a.id}@${a.since}`).sort().join();
    // Hidden, nobody sees the readings move: only an alert starting or ending is passed on, for the notifications.
    if (this.quiet && alerts === this.emitted) return;
    this.emitted = alerts;
    const pc = this.view();
    this.listeners.forEach((cb) => cb(pc));
  }
  /** Waits for this PC's parts first: until then its id isn't known, and a saved id would look like another PC's. */
  /** "laptop" or "PC" for this machine, once its parts are read. */
  private get word() { return machineWord(this.inv?.machine.kind); }
  private async isLocal(id: string) { await this.start().catch(() => {}); return id === this.id; }
  /** Subscribes to this PC or the account's copy of another, once it's known which the id is. */
  private follow(id: string, here: () => () => void, there: () => () => void) {
    let stop: (() => void) | null = null;
    let stopped = false;
    void this.isLocal(id).then((local) => { if (!stopped) stop = local ? here() : there(); });
    return () => { stopped = true; stop?.(); };
  }
  /** The history points the account is behind on, the newest five days of them. */
  private unsynced(): HistoryPoint[] {
    const behind = this.recent.filter((p) => p.t > this.syncedTo);
    return behind.length > UNSYNCED_MAX ? behind.slice(-UNSYNCED_MAX) : behind;
  }

  /** Where the account had got to, from the list of unsent points older versions of Rig kept. Read once, then replaced by syncedTo. */
  private async fromUnsynced(): Promise<number> {
    const old = await this.store.get<HistoryPoint[]>("unsynced");
    const to = old?.length ? Math.min(...old.map((p) => p.t)) - 1 : this.recent.at(-1)?.t ?? 0;
    await this.store.set("syncedTo", to);
    if (old?.length) await this.store.set("unsynced", []);
    return to;
  }

  private signedIn() { return this.cloud?.signedIn() ?? Promise.resolve(false); }

  /** Uploads this PC to the account so the website shows it. Quietly does nothing when signed out. */
  async sync() {
    if (!this.cloud || !this.inv || !this.facts || !(await this.signedIn())) return;
    this.syncedAt = this.o.now();
    const parts: Required<Pick<MachineSync, SyncPart>> = {
      inventory: this.inv, facts: this.facts, changes: (await this.changes(this.id)).slice(0, 200), games: await this.games(this.id),
      events: accountEvents(await this.windowsEvents().catch(() => [])),
    };
    const json = Object.fromEntries(syncParts.map((k) => [k, JSON.stringify(parts[k])])) as Record<SyncPart, string>;
    const history = this.unsynced();
    const unitsId = this.unitsId ??= uid();
    // Parts the account already has as they are now are left out; `all` sends every part.
    const upload = (all: boolean): MachineSync => {
      const whole = this.view();
      const view: PC = { ...whole, unitsReading: undefined };
      if (whole.units) {
        view.unitsId = unitsId;
        // Serial numbers and the longest lists stay on this PC.
        view.units = all || this.sentUnits !== unitsId ? withoutPrivate(whole.units) : undefined;
      }
      const out: MachineSync = {
        at: view.pausedSince ?? new Date(this.o.now()).toISOString(), view, history,
        identity: { name: this.identity.name, accent: this.identity.accent, cleanedAt: this.identity.cleanedAt, picks: this.identity.picks, edits: this.identity.edits }, identityAt: this.identity.at,
      };
      for (const k of syncParts) if (all || !this.partsOk || this.sentParts.get(k) !== json[k]) Object.assign(out, { [k]: parts[k] });
      return out;
    };
    const payload = upload(false);
    const sent = history.at(-1)?.t;
    try {
      let reply: SyncReply | undefined;
      try {
        reply = await this.cloud.sync(this.id, payload);
      } catch (e) {
        const leftOut = syncParts.some((k) => !(k in payload)) || (!!payload.view.unitsId && !payload.view.units);
        if (!leftOut || !(e instanceof ApiError) || (e.status !== SYNC_SEND_ALL && e.status !== 400)) throw e;
        // 409: the account has no copy of this PC, as after signing in to another account. 400: a server from before it
        // took uploads with parts left out, so they all go every time from now on.
        if (e.status === 400) this.partsOk = false;
        reply = await this.cloud.sync(this.id, upload(true));
      }
      this.sentParts = new Map(syncParts.map((k) => [k, json[k]]));
      this.sentUnits = reply?.keepsUnits ? unitsId : undefined;
      if (sent != null && sent > this.syncedTo) { this.syncedTo = sent; await this.store.set("syncedTo", sent); }
      // Renamed on the website since this PC last changed it: take the website's version.
      if (reply?.identityAt && (!this.identity.at || reply.identityAt > this.identity.at)) {
        this.identity = { ...reply.identity, at: reply.identityAt };
        await this.store.set("identity", this.identity);
        this.emit();
      }
      await this.syncRecordings(reply?.recordings);
    } catch (e) {
      // What the account has is no longer known, so the next round sends everything.
      this.sentParts.clear();
      this.sentUnits = undefined;
      this.o.log("warn", `sync: failed, trying again next round: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** Starts and stops what was asked for on the web, then uploads recordings the account is behind on. */
  private async syncRecordings(asked?: { start: RecordingRequest[]; stop: string[] }) {
    for (const id of asked?.stop ?? []) { await this.recorder.stop(id); this.unsent.add(id); }
    for (const req of asked?.start ?? []) {
      // One at a time: a request that arrives while another runs waits on the server for a later sync.
      if (this.recorder.active() && this.recorder.active()!.id !== req.id) continue;
      await this.recorder.start(req);
      this.unsent.add(req.id);
    }
    const live = this.recorder.active();
    for (const id of new Set([...this.unsent, ...(live ? [live.id] : [])])) await this.sendRecording(id);
  }

  private async sendRecording(id: string) {
    this.unsent.add(id);
    try {
      const r = await this.recorder.get(id);
      if (r && this.cloud && (await this.signedIn())) {
        await this.cloud.putRecording(this.id, r);
        if (r.state !== "recording") this.unsent.delete(id);
      } else if (!r) this.unsent.delete(id);
    } catch { /* stays in the set for the next sync */ }
    await this.store.set("recordingsUnsent", [...this.unsent]).catch(() => {});
  }

  // ----- Account -----
  async account() { return this.cloud ? this.cloud.account().catch(() => null) : null; }
  async signOut() { await this.cloud?.signOut(); }
  /** Deletes the account on the server. What's kept on this PC stays, so Rig keeps working signed out. */
  async deleteAccount() {
    await this.cloud!.deleteAccount();
    this.syncedTo = this.recent.at(-1)?.t ?? this.o.now();
    await this.store.set("syncedTo", this.syncedTo);
  }

  /** The account's data when signed in; otherwise what this PC keeps on disk. */
  async exportData(): Promise<DataExport> {
    if (this.cloud && (await this.signedIn())) return this.cloud.exportData();
    await this.start();
    return makeExport({
      account: null,
      machines: [{
        id: this.id, view: this.view(), inventory: this.inv, facts: this.facts, identity: { name: this.identity.name, accent: this.identity.accent, cleanedAt: this.identity.cleanedAt, picks: this.identity.picks, edits: this.identity.edits },
        changes: await this.changes(this.id), games: await this.games(this.id), history: await this.store.history(0),
        events: await this.events(this.id), recordings: [...await this.recorder.all(), ...this.bgRecs],
      }],
      notes: [`Exported from the Rig app on this ${this.word} while signed out.`],
      now: new Date(this.o.now()),
    });
  }

  async signInWithBrowser() {
    const r = await this.cloud!.signInWithBrowser!();
    return { ...r, done: r.done.then(async (a) => { await this.sync(); return a; }) };
  }

  // ----- PCs -----
  loadingStep() { return this.step; }

  async machines(): Promise<PC[]> {
    await this.start();
    this.step = "loading your other PCs";
    try {
      const others = (await this.signedIn())
        ? await this.cloud!.machines().catch((e: unknown) => { this.o.log("warn", `account: couldn't load other PCs: ${e instanceof Error ? e.message : String(e)}`); return []; })
        : [];
      return [this.view(), ...others.filter((p) => p.id !== this.id)];
    } finally {
      this.step = null;
    }
  }

  watch(id: string, cb: (pc: PC) => void) {
    return this.follow(id, () => {
      this.listeners.add(cb);
      if (this.inv) cb(this.view());
      return () => { this.listeners.delete(cb); };
    }, () => this.cloud?.watch(id, cb) ?? (() => {}));
  }

  traces(id: string) { return id === this.id ? this.trace : null; }
  cardVolts(id: string) { return id === this.id ? this.volts.cards : null; }

  async rename(id: string, patch: Identity) {
    if (!(await this.isLocal(id))) return this.cloud?.rename(id, patch);
    this.identity = { ...this.identity, ...patch, at: new Date(this.o.now()).toISOString() };
    await this.store.set("identity", this.identity);
    this.emit();
    void this.sync();
  }

  async history(id: string, range: Range): Promise<HistoryPoint[]> {
    if (!(await this.isLocal(id))) return this.cloud?.history(id, range) ?? [];
    const since = this.o.now() - rangeMs[range];
    // Rig holds the last month in memory for the alerts, so a chart over it needs no trip to the disk.
    if (rangeMs[range] <= USUAL.baselineFrom * 864e5) return this.past().filter((p) => p.t >= since);
    return withLogHistory(await this.store.history(since), this.fromLog.filter((p) => p.t >= since));
  }

  async upgrades(id: string) {
    if (!(await this.isLocal(id))) return this.cloud?.upgrades(id) ?? [];
    await this.start();
    return suggestUpgrades(this.inv!);
  }

  async shop(id: string) {
    if (!(await this.isLocal(id))) return this.cloud?.shop(id) ?? null;
    await this.start();
    return this.inv ? shopFor(this.inv) : null;
  }

  async games(id: string): Promise<Game[]> {
    if (!(await this.isLocal(id))) return this.cloud?.games(id) ?? [];
    return (await this.store.get<Game[]>("games")) ?? [];
  }

  async changes(id: string): Promise<Change[]> {
    if (!(await this.isLocal(id))) return this.cloud?.changes(id) ?? [];
    return (await this.store.changes()).map(changeOf).sort((a, b) => b.at.localeCompare(a.at));
  }

  // ----- Logs and recordings -----

  /** What Windows' own event log holds. This is what the account gets; the background recorder's log stays here. */
  private async windowsEvents(): Promise<PCEvent[]> {
    const now = this.o.now();
    if (!this.eventLog || now - this.eventLog.at > EVENTS_EVERY_MS) {
      // One read at a time: the sensor loop asks every few seconds while a read can take longer.
      this.eventRead ??= (async () => {
        try {
          // After the first read, only what's newer than the newest event already held (a minute's overlap, which
          // cleanEvents drops as repeats): formatting a month of Windows' events every five minutes is slow.
          const oldest = now - EVENTS_DAYS * 864e5;
          const held = this.eventLog?.list.filter((e) => e.t >= oldest) ?? [];
          // An event from a time that hasn't come yet was logged before the clock was set back, so it can't say what's new.
          const newest = held.find((e) => e.t <= now);
          const since = newest ? Math.max(oldest, newest.t - 60_000) : oldest;
          const raw = await this.link.events?.(since) ?? [];
          this.eventLog = { at: now, list: cleanEvents([...raw, ...held], EVENTS_KEPT) };
          this.eventsFailedAt = -Infinity;
          // A load test the PC turned off in: Windows has now said that it did.
          if (this.link.test) void this.testRunner()?.settle(this.known() ?? []).then(() => this.emit());
        } catch (e) {
          // Said once until it works again: without this read Home can't know about a crash or a sudden shutdown.
          if (this.eventsFailedAt === -Infinity) this.o.log("warn", `events: couldn't read Windows' event log. ${e instanceof Error ? e.message : String(e)}`);
          this.eventsFailedAt = now;
          throw e;
        } finally { this.eventRead = null; }
      })();
      await this.eventRead;
    }
    return this.eventLog!.list;
  }

  /** The busiest apps, from the helper. Only for this PC: another PC's apps aren't synced. */
  async processes(id: string): Promise<ProcessUse[] | null> {
    if (!(await this.isLocal(id)) || !this.link.processes) return null;
    return cleanProcesses(await this.link.processes(), SLOW_LOUD_APPS, this.chip);
  }

  /** Every app running now, from the helper. Only for this PC. */
  async runningApps(id: string): Promise<RunningRead> {
    if (!(await this.isLocal(id)) || !this.link.running) throw new Error("Open Rig on that PC to see what's running there.");
    return cleanRunning(await this.link.running());
  }

  private async appsRead(id: string, what: "look" | "services" | "startup" | "users" | "used" | "show", params?: { pid?: number; show?: AppShow; from?: number; to?: number }): Promise<unknown> {
    if (!(await this.isLocal(id)) || !this.link.apps) throw new Error("Open Rig on that PC to see what's running there.");
    return this.link.apps(what, params);
  }
  async appLook(id: string, pid: number): Promise<AppLook> { return cleanLook(await this.appsRead(id, "look", { pid }), pid); }
  async services(id: string): Promise<PCService[]> { return cleanServices(await this.appsRead(id, "services")); }
  async startupEntries(id: string): Promise<StartupEntry[]> { return cleanStartup(await this.appsRead(id, "startup")); }
  async pcUsers(id: string): Promise<PcUser[]> { return cleanUsers(await this.appsRead(id, "users")); }
  async appsUsed(id: string, from: number, to: number): Promise<AppsUsedRead | null> { return readAppsUsed(() => this.appsRead(id, "used", { from, to })); }
  async showApp(id: string, show: AppShow, pid?: number): Promise<void> { await this.appsRead(id, "show", { show, pid }); }

  /** Windows' event log, plus what the background recorder caught: power events, and anything Windows has since dropped. */
  async events(id: string): Promise<PCEvent[]> {
    if (!(await this.isLocal(id))) return this.cloud?.events(id) ?? [];
    await this.readBackground();
    await this.windowsEvents().catch((e) => { if (!this.bg.events.length) throw e; });
    return this.known() ?? [];
  }

  /**
   * Every event Rig knows of, each thing once (oneEach): the one list behind Logs, Home's findings and score, the week and
   * Ask, so they can't disagree. Undefined until either log was read. Worked out again only when one of them has more.
   */
  private known(): PCEvent[] | undefined {
    const windows = this.eventLog?.list, log = this.bg.events;
    if (!windows && !log.length) return undefined;
    const made = this.allMade;
    if (made && made.windows === windows && made.log === log && made.n === log.length) return made.list;
    const { problems, info } = this.bg.cleanEvents();
    const list = withExplained(oneEach(cleanEvents([...(windows ?? []), ...problems, ...info], EVENTS_KEPT)), this.explained);
    this.allMade = { windows, log, n: log.length, list };
    return list;
  }

  /** The app's history with what the recorder's log adds, oldest first: the one list behind Home, Logs and Games. */
  private past(): HistoryPoint[] {
    const { recent, fromLog, pastMade: made } = this;
    if (made && made.recent === recent && made.n === recent.length && made.fromLog === fromLog) return made.list;
    const list = withLogHistory(recent, fromLog);
    this.pastMade = { recent, n: recent.length, fromLog, list };
    return list;
  }

  /** Adds the history the app missed, from what the recorder's log holds. */
  private async fillHistory(now: number) {
    if (!this.inv) return;
    const fresh = historyFromLog(this.bg, this.recent, gameNames(this.scan, this.past()), now, { chip: this.chip, drive: this.drive?.model, driveNumber: this.drive?.number });
    // What the log no longer holds stays as it was made; the log's week is made again, as a game may be known by name now.
    const from = fresh[0]?.t ?? Infinity, keep = now - USUAL.baselineFrom * 864e5;
    const next = [...this.fromLog.filter((p) => p.t < from - HISTORY_WINDOW_MS && p.t >= keep), ...fresh.filter((p) => p.t >= keep)];
    if (JSON.stringify(next) === JSON.stringify(this.fromLog)) return;
    this.fromLog = next;
    await this.store.set("historyFromLog", next);
  }

  /**
   * Asks the helper what fills each drive. The answer comes at once from its saved scan, so this never holds up a reading;
   * the helper does the slow folder walk on its own thread. Asked every half hour, and every few seconds while a scan runs.
   */
  private readStorage(now: number, fresh = false): Promise<void> {
    if (!this.link.storage) return Promise.resolve();
    if (this.scanReading) return this.scanReading;
    if (!fresh && now - this.scanAskedAt < (this.scan?.running ? SCAN_RUNNING_ASK_MS : SCAN_ASK_MS)) return Promise.resolve();
    this.scanAskedAt = now;
    const was = this.scan;
    return this.scanReading = this.link.storage(fresh)
      .then((s) => {
        this.scan = s;
        if (was?.running && !s.running) this.o.log("info", `storage: folders measured${s.at ? ` at ${new Date(s.at).toISOString()}` : ""}`);
      })
      .catch((e) => {
        this.o.log("warn", `storage: ${e instanceof Error ? e.message : String(e)}`);
        // Nothing says the scan is still going, so the screens stop saying so. It's asked about again in a minute.
        this.scanAskedAt = this.o.now() - SCAN_ASK_MS + 60_000;
        if (this.scan?.running) this.scan = { ...this.scan, running: false };
        throw e;
      })
      .finally(() => { this.scanReading = null; });
  }

  async checkNetwork(id: string): Promise<NetworkCheckReply> {
    if (!(await this.isLocal(id))) return { kind: "unsupported", reason: "elsewhere" };
    const network = this.link.network?.bind(this.link);
    if (!network) return { kind: "unsupported", reason: "update" };
    const began = performance.now();
    let s = await network(true);
    while (s.running) {
      if (performance.now() - began > NETWORK_WAIT_MS) throw new Error("The check took too long. Try again.");
      await new Promise((r) => setTimeout(r, NETWORK_POLL_MS));
      s = await network(false);
    }
    if (!s.reading) throw new Error("Rig couldn't check the connection. Try again.");
    this.o.log("info", `network: checked in ${Math.round(performance.now() - began)} ms (${s.reading.adapter?.kind ?? "not connected"})`);
    return { kind: "done", reading: s.reading };
  }

  /** The test runner, once the helper knows the tests. */
  private testRunner(): TestRunner | null {
    const test = this.link.test?.bind(this.link);
    if (!test) return null;
    return this.tests ??= new TestRunner({
      start: (req) => test("start", req), state: () => test("state"), stop: () => test("stop"),
      snapshot: () => this.snap, pc: () => this.view(), chip: () => this.chip,
      ...(this.link.events ? { events: (since: number) => this.link.events!(since) } : {}),
      // A recording beside a load test, so it's in Logs with the Windows events; skipped when one is running already.
      record: async (minutes, reason) => {
        if (this.recorder.active()) return undefined;
        const req = checkRequest({ reason, minutes }, { id: uid(), by: "you", now: new Date(this.o.now()) });
        return typeof req === "string" ? undefined : (await this.begin(req)).id;
      },
      stopRecording: (rid) => this.recorder.stop(rid),
      now: () => this.o.now(),
    }, this.store);
  }

  watchTests(id: string, cb: (v: TestView | TestsOff) => void) {
    return this.follow(id, () => {
      const r = this.testRunner();
      if (!r) { cb("update"); return () => {}; }
      return r.watch(cb);
    }, () => { cb("elsewhere"); return () => {}; });
  }

  async startTest(id: string, req: TestRequest): Promise<void> {
    if (!(await this.isLocal(id))) throw new Error("Tests run from the Rig app on that PC.");
    const r = this.testRunner();
    if (!r) throw new Error("Update Rig to run tests on this PC.");
    const checked = checkTestRequest(req, this.view());
    if (typeof checked === "string") throw new Error(checked);
    this.o.log("info", `test: ${checked.kind === "disk" ? `drive ${checked.drive}:` : `load ${checked.target} for ${checked.minutes} min`}`);
    await r.start(checked);
  }

  async stopTest(id: string): Promise<void> {
    if (!(await this.isLocal(id))) return;
    await this.tests?.stop();
  }

  /** What Windows reads of this PC's firmware, through the helper's firmware read. It only reads. Null for another PC, or a helper too old to read it; a read that failed throws, so it isn't taken for one that can't be made. */
  async firmware(id: string): Promise<FirmwareState | null> {
    if (!(await this.isLocal(id)) || !this.link.read) return null;
    return firmwareStateOf(await this.link.read({ kind: "firmware" }).catch((e: unknown) => {
      if (/doesn't know/.test(e instanceof Error ? e.message : String(e))) return null;
      throw e;
    }));
  }

  /** A plan's Check step: reads that only look, each checked again here, through the helper as the person. */
  async readPc(id: string, reads: PcRead[]): Promise<PcReadResult[]> {
    if (!(await this.isLocal(id))) return reads.map((r) => ({ id: r.id, ok: false, error: `Rig reads ${this.word}s only from the Rig app on them.` }));
    return this.readForChat(reads);
  }

  /** When Windows last started, from Win32_OperatingSystem's LastBootUpTime through the helper. Null when it can't be read. */
  async bootedAt(id: string): Promise<number | null> {
    if (!(await this.isLocal(id)) || !this.link.read) return null;
    const text = await this.link.read({ kind: "cim", class: "Win32_OperatingSystem", properties: ["LastBootUpTime"] }).catch(() => null);
    try {
      const rows = JSON.parse(String(text ?? "")) as { LastBootUpTime?: unknown }[];
      return cimTime(rows[0]?.LastBootUpTime);
    } catch { return null; }
  }

  async devices(id: string): Promise<DevicesReply> {
    if (!(await this.isLocal(id))) return { kind: "unsupported", reason: "elsewhere" };
    if (!this.link.devices) return { kind: "unsupported", reason: "update" };
    const began = performance.now();
    const read = cleanDevices(await this.link.devices(), this.o.now());
    this.o.log("info", `devices: read ${read.devices.length} in ${Math.round(performance.now() - began)} ms`);
    // Kept for the cooler guess: a liquid cooler's USB controller among them draws a liquid cooler.
    this.deviceList = read.devices.filter(coolerDevice).map(({ name, id }) => ({ name, id }));
    await this.store.set("coolerDevices", this.deviceList).catch(() => {});
    this.emit();
    return { kind: "done", read };
  }

  async appUpdates(id: string): Promise<AppUpdatesReply> {
    if (!(await this.isLocal(id))) return { kind: "unsupported", reason: "elsewhere" };
    if (!this.link.step) return { kind: "unsupported", reason: "update" };
    const began = performance.now();
    let raw: unknown;
    try { raw = await this.link.step("step.appUpdates", {}); }
    catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      // A helper from before this read doesn't know the call.
      if (/doesn't know/.test(m)) return { kind: "unsupported", reason: "update" };
      return { kind: "failed", message: `Rig couldn't list app updates. ${m}` };
    }
    const reply = cleanAppUpdates(raw, this.o.now());
    this.o.log("info", `apps: ${reply.kind === "done" ? `${reply.read.apps.length} updates` : reply.kind} in ${Math.round(performance.now() - began)} ms`);
    return reply;
  }

  async devSetup(id: string): Promise<DevSetupReply> {
    if (!(await this.isLocal(id))) return { kind: "unsupported", reason: "elsewhere" };
    if (!this.link.step) return { kind: "unsupported", reason: "update" };
    let raw: unknown;
    try { raw = await this.link.step("step.devSetup", {}); }
    catch (e) {
      if (/doesn't know/.test(e instanceof Error ? e.message : String(e))) return { kind: "unsupported", reason: "update" };
      throw e;
    }
    return { kind: "done", read: cleanDevSetup(raw, this.o.now()) };
  }

  async soundTest(id: string, flow: SoundFlow, endpoint: string): Promise<SoundTestReply> {
    if (!(await this.isLocal(id))) return { kind: "unsupported", reason: "elsewhere" };
    if (!this.link.audio) return { kind: "unsupported", reason: "update" };
    if (endpointFlow(endpoint) !== flow) return { kind: "failed", reason: "other", message: SOUND_FAILED.other };
    return cleanSoundTest(await this.link.audio(flow === "render" ? "play" : "listen", { endpoint }));
  }

  async drivers(id: string): Promise<DriversReply> {
    if (!(await this.isLocal(id))) return { kind: "unsupported", reason: "elsewhere" };
    if (!this.link.drivers) return { kind: "unsupported", reason: "update" };
    const began = performance.now();
    const read = cleanDrivers(await this.link.drivers(), this.o.now());
    this.o.log("info", `drivers: read ${read.devices.length} devices and ${read.packages.length} packages in ${Math.round(performance.now() - began)} ms`);
    return { kind: "done", read };
  }

  async measureDrives(id: string) {
    if (!(await this.isLocal(id))) throw new Error("Open Rig on that PC to measure its drives.");
    try { await this.readStorage(this.o.now(), true); }
    catch (e) { throw new Error(`Rig couldn't measure the drives. ${e instanceof Error ? e.message : String(e)}`); }
    finally { this.emit(); }
  }

  async cleanupSizes(id: string): Promise<CleanupRead> {
    if (!(await this.isLocal(id))) throw new Error("Open Rig on that PC to see what's safe to clear there.");
    const sizes = cleanSizes(await this.link.cleanupSizes!());
    // The whole history this PC keeps (90 days), so a game can be called unplayed only when the history reaches back that far.
    return { sizes, ...playedFrom(await this.store.history(0)) };
  }

  /** Where the person's known folders are and how big, read by the helper's worker as the person. */
  async knownFolders(id: string): Promise<KnownFolderRead> {
    if (!(await this.isLocal(id))) throw new Error("Open Rig on that PC to see its folders.");
    const read = cleanFolders(await this.stepLink()("step.folders", {}));
    this.o.log("info", `drives: read ${read.folders.length} known folders`);
    return read;
  }

  /** One folder's biggest children, read by the helper's worker as the person. */
  async spaceFolder(id: string, path: string): Promise<SpaceFolder> {
    if (!(await this.isLocal(id))) throw new Error("Open Rig on that PC to see what fills its drives.");
    const began = performance.now();
    const read = cleanSpace(await this.stepLink()("step.space", { path }));
    this.o.log("info", `drives: sized ${read.entries.length} things in a folder in ${Math.round(performance.now() - began)} ms${read.partial ? " (partial)" : ""}`);
    return read;
  }

  /** Files with the same contents, found by the helper's worker as the person. */
  async duplicates(id: string): Promise<DupeRead> {
    if (!(await this.isLocal(id))) throw new Error("Open Rig on that PC to look for duplicates there.");
    const read = cleanDupes(await this.stepLink()("step.dupes", {}));
    this.o.log("info", `drives: found ${read.groups.length} sets of duplicates${read.partial ? " (partial)" : ""}`);
    return read;
  }

  /** How far a folder move has come, read by the desktop app beside the helper, which is busy with the move. */
  async stepProgress(id: string): Promise<StepProgress | null> {
    if (!this.link.progress || !(await this.isLocal(id))) return null;
    const p = await this.link.progress().catch(() => null);
    return p && Number.isSafeInteger(p.done) && Number.isSafeInteger(p.total) && p.total > 0 && p.done >= 0 ? { done: Math.min(p.done, p.total), total: p.total } : null;
  }

  async cancelStep(id: string): Promise<void> {
    if (this.link.cancel && (await this.isLocal(id))) await this.link.cancel();
  }

  /**
   * After a step was applied or undone. Any of them can change free space, a driver or a drive, so the parts are read
   * again: at once after a change to a screen, a folder's place or a new drive, whose pages wait for it, and with the
   * next reading after anything else.
   */
  private async afterStep(step: HelperStep) {
    const op = step.kind === "native" ? step.op.name : null;
    if (op !== "display" && op !== "moveKnownFolder" && op !== "diskSetup") { this.partsDue(); return; }
    await this.readParts();
    if (op === "display") return;
    const measured = this.readStorage(this.o.now(), true).catch(() => {});
    if (op === "diskSetup") await measured;
    else void measured.then(() => this.emit());
  }

  /** Windows Update's list, from the helper's own read of it. A read it starts runs on the helper's thread; this answers at once. */
  async windowsUpdates(id: string, start?: "local" | "online"): Promise<UpdatesCheck> {
    if (!(await this.isLocal(id))) throw new Error("Open Rig on that PC to check its updates.");
    const reply = await this.link.updates!(start ?? false);
    if (start) this.o.log("info", `updates: ${start === "online" ? "checking with Microsoft" : "reading Windows Update's list"}`);
    else if (!reply.running && reply.error) this.o.log("warn", `updates: ${reply.error}`);
    return reply;
  }

  /** The drive rows' care read: Rig's own read-only script, checked here first, run by the helper as the person. */
  async driveCare(id: string): Promise<DriveCareRead> {
    if (!(await this.isLocal(id))) throw new Error("Open Rig on that PC to check its drives.");
    const mine = checkScript(driveCareScript, "read");
    if (mine.status === "refused") throw new Error(mine.refused);
    const reply = await this.stepLink()("command.read", { script: driveCareScript });
    if ("verdict" in reply) throw new Error(reply.verdict.refused);
    const read = parseDriveCare(reply.printed);
    this.o.log("info", `drives: care read (TRIM ${read.trim ?? "unknown"}, weekly optimize ${read.weekly ?? "unknown"}, ${Object.keys(read.last).length} drives optimized)`);
    return read;
  }

  /** The Safety tab's security check-up: the helper's own read, with admin rights, since Defender's history and the hosts file need them. */
  async securityCheckup(id: string): Promise<CheckupView> {
    if (!(await this.isLocal(id))) throw new Error("Open Rig on that PC to check it for problems.");
    const raw = await this.stepLink()("step.checkup", {});
    const view = checkupView(raw && typeof raw === "object" ? raw : {}, this.o.now());
    const n = (x: unknown[] | null) => (x ? String(x.length) : "not read");
    this.o.log("info", `checkup: defender ${view.defender.state}, ${n(view.threats)} threats, ${n(view.autoruns)} start by themselves, hosts ${view.hosts.state}, ${n(view.extensions)} extensions`);
    return view;
  }

  /** Each blue screen's likely driver: the helper reads the small dumps in Windows' Minidump folder, which only an admin may open. */
  async crashCauses(id: string): Promise<CrashCausesView> {
    if (!(await this.isLocal(id))) throw new Error("Open Rig on that PC to read its crash dumps.");
    const raw = await this.stepLink()("step.crashes", {});
    const view = crashCausesView(raw && typeof raw === "object" ? raw : {}, this.o.now());
    this.o.log("info", `crashes: ${view.dumps.length} dumps, ${view.dumps.filter((d) => d.cause).length} with a likely driver${view.top ? `; most often ${view.top.file} (${view.top.count})` : ""}`);
    return view;
  }

  /** Where each screen sits and what it offers, read by the helper's worker as the person. */
  async screens(id: string): Promise<ScreensRead> {
    if (!(await this.isLocal(id))) throw new Error("Open Rig on that PC to see its screens.");
    const read = cleanScreens(await this.stepLink()("step.displays", {}));
    this.o.log("info", `screens: read ${read.screens.length}`);
    return read;
  }

  /** Keeps a screen change, so the helper doesn't put it back by itself. */
  async keepScreenChange(id: string, undoId: string): Promise<"kept" | "reverted" | "unknown"> {
    if (!(await this.isLocal(id))) return "unknown";
    const reply = await this.stepLink()("step.keep", { id: undoId });
    const outcome = reply?.outcome === "kept" || reply?.outcome === "reverted" ? reply.outcome : "unknown";
    this.o.log("info", `screens: ${outcome === "kept" ? "kept a change" : outcome === "reverted" ? "the helper had already put a change back" : "no change to keep"}`);
    return outcome;
  }

  /** The keyboards and pointer settings, read by the helper's worker as the person. */
  async inputSettings(id: string): Promise<InputRead> {
    if (!(await this.isLocal(id))) throw new Error("Open Rig on that PC to see its keyboard and mouse settings.");
    const read = cleanInput(await this.stepLink()("step.input", {}));
    this.o.log("info", `input: read ${read.keyboards.length} keyboards`);
    return read;
  }

  /** The Ready for games read: Rig's own read-only script, checked here first, run by the helper as the person. */
  async gameReady(id: string): Promise<GameReadyRead> {
    if (!(await this.isLocal(id))) throw new Error("Open Rig on that PC to check it for games.");
    const mine = checkScript(gameReadyScript, "read");
    if (mine.status === "refused") throw new Error(mine.refused);
    const reply = await this.stepLink()("command.read", { script: gameReadyScript });
    if ("verdict" in reply) throw new Error(reply.verdict.refused);
    const read = parseGameReady(reply.printed);
    if (!read) throw new Error("The read didn't finish. Try again in a moment.");
    this.o.log("info", "games: read the Ready for games values");
    return { ...read, scheduling: schedulingOf(this.inv?.gpus ?? []) };
  }

  /** The Sleep and wake tab's read: the helper's own, with admin rights, since Windows lists what keeps a PC awake only to an admin. */
  async sleepWake(id: string): Promise<SleepWakeView> {
    if (!(await this.isLocal(id))) throw new Error("Open Rig on that PC to see what wakes it.");
    const raw = await this.stepLink()("step.power", {});
    const view = sleepWakeView(raw && typeof raw === "object" ? raw : {}, this.o.now());
    this.o.log("info", `power: ${view.awake.length} keeping it awake, ${view.wakes.length} wakes this week, ${view.timers.length} wake timers, ${view.devices.length} devices may wake it${view.missing.length ? `; couldn't read ${view.missing.join(", ")}` : ""}`);
    return view;
  }

  /** Reads what the background recorder added since the last read, at most once a minute (on every call while its first read runs). */
  private readBackground(force = false): Promise<void> {
    const rec = this.o.recorder;
    if (!rec) return Promise.resolve();
    if (this.bgReading) return this.bgReading;
    // While the log keeps a recording, it's read every few seconds so the recording's page keeps up.
    const every = this.recorder.active()?.kept === "log" ? Math.min(this.o.backgroundEveryMs, 2 * LOG_INTERVAL_MS) : this.o.backgroundEveryMs;
    if (!force && this.o.now() - this.bgAt < every) return Promise.resolve();
    this.bgReading = (async () => {
      const now = this.o.now();
      const from = now - BACKGROUND_DAYS * 864e5;
      try {
        let added = 0;
        for (let i = 0; i < BACKGROUND_PAGES; i++) {
          const page = await rec.read(from, this.bgCursor);
          this.bg.ingest(page.records, this.chip);
          // A week's first read comes in many pages: finished days are thinned as they arrive, so they're never all held in full.
          this.bg.settle(now);
          added += page.records.length;
          this.bgCursor = page.cursor ?? this.bgCursor;
          if (!page.more) break;
        }
        if (rec.readCustom) {
          for (let i = 0; i < BACKGROUND_PAGES; i++) {
            const page = await rec.readCustom(from, this.customCursor).catch(() => null);
            if (!page) break;
            this.custom.ingest(page.records);
            added += page.records.length;
            this.customCursor = page.cursor ?? this.customCursor;
            if (!page.more) break;
          }
          const st = await rec.status().catch(() => null);
          const list = st?.probes?.list ?? null;
          const was = JSON.stringify(this.probeStatus);
          this.probeStatus = list && list.filter((p) => !st?.mine || !p.owner || p.owner === st.mine);
          if (JSON.stringify(this.probeStatus) !== was) added++;
        }
        if (added || this.bgAt === -Infinity) {
          this.bg.trim(from);
          this.custom.trim(from);
          await this.fillHistory(now);
          this.bgRecs = this.inv ? [...backgroundRecordings(this.bg, this.id, limitsOf(this.view()), now), ...customRecordings(this.custom, this.id, now, this.probeStatus ?? undefined)] : [];
          this.emitRecordings();
        }
      } catch { /* no recorder here (not Windows), or its log can't be read right now */ }
      this.bgAt = now;
    })().finally(() => { this.bgReading = null; });
    return this.bgReading;
  }

  /** Recordings started by the person or the chat, then the background recorder's, newest first; one that's running stays on top. */
  private recordingList(): RecordingInfo[] {
    const mine = this.recorder.list();
    const bg = this.bgRecs.map(toInfo);
    const at = (r: RecordingInfo) => r.startedAt ?? Date.parse(r.createdAt);
    return [...mine.filter((r) => r.state === "pending" || r.state === "recording"), ...[...mine.filter((r) => r.state !== "pending" && r.state !== "recording"), ...bg].sort((a, b) => at(b) - at(a))];
  }

  private emitRecordings() { const list = this.recordingList(); this.recListeners.forEach((cb) => cb(list)); }

  watchRecordings(id: string, cb: (list: RecordingInfo[]) => void) {
    return this.follow(id, () => {
      this.recListeners.add(cb);
      if (this.inv) cb(this.recordingList());
      return () => { this.recListeners.delete(cb); };
    }, () => this.cloud?.watchRecordings(id, cb) ?? (() => {}));
  }

  /** The custom logs this PC's recorder runs for this Windows account, or null when it can't run any (no recorder, or it's off). */
  private async customLogs(): Promise<ProbeStatus[] | null> {
    const rec = this.o.recorder;
    if (!rec?.probes) return null;
    const st = await rec.status().catch(() => null);
    if (!st?.supported || !st.service) return null;
    const list = st.probes?.list ?? [];
    return list.filter((p) => !st.mine || !p.owner || p.owner === st.mine);
  }

  /** Sets up or turns off a custom log the chat asked for. Scripts never come this way: the person approves them. Returns why it failed, if it did. */
  private async applyProbe(e: Extract<ChatEvent, { type: "probe" }>): Promise<string | undefined> {
    const rec = this.o.recorder;
    if (!rec?.probes) return `This ${this.word}'s background recorder can't keep custom logs.`;
    try {
      if (e.op === "add") {
        if (e.probe.source.kind === "script") return "A script runs only once you approve it.";
        await rec.probes({ op: "add", probe: e.probe });
      } else await rec.probes({ op: "remove", id: e.id });
      // Show it in Logs and Settings without waiting for the next read.
      this.bgAt = -Infinity;
      void this.readBackground(true);
      return undefined;
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  }

  /** Reads the recorder again now: after the person approves, pauses or turns off a custom log. */
  refreshBackground() { this.bgAt = -Infinity; return this.readBackground(true); }

  async recording(id: string, rid: string): Promise<Recording | null> {
    if (!(await this.isLocal(id))) return this.cloud?.recording(id, rid) ?? null;
    if (isBackground(rid)) { const r = this.bgRecs.find((x) => x.id === rid); return r ? structuredClone(r) : null; }
    return this.recorder.get(rid);
  }

  async startRecording(id: string, req: { reason: string; minutes: number; question?: string }): Promise<RecordingInfo> {
    if (!(await this.isLocal(id))) {
      if (!this.cloud) throw new Error("Sign in to record on another PC.");
      return this.cloud.startRecording(id, req);
    }
    await this.start();
    const checked = checkRequest(req, { id: uid(), by: "you", now: new Date(this.o.now()) });
    if (typeof checked === "string") throw new Error(checked);
    return this.begin(checked);
  }

  private async begin(req: RecordingRequest): Promise<RecordingInfo> {
    const info = await this.recorder.start(req);
    this.schedule();
    void this.sendRecording(req.id);
    return info;
  }

  async stopRecording(id: string, rid: string): Promise<void> {
    if (!(await this.isLocal(id))) return this.cloud?.stopRecording(id, rid);
    await this.recorder.stop(rid);
  }

  // ----- Changes -----
  private async local(id: string) {
    if (!(await this.isLocal(id))) throw new Error("Changes are made from the Rig app on that PC.");
  }

  /** Reads the power settings the battery savers look at, on a laptop whose helper can read them. A failed read keeps what was there. */
  private async readPower() {
    if (this.inv?.machine.kind !== "laptop" || !this.link.readFix) return;
    const out: PowerNow = {};
    for (const id of SAVER_SETTINGS) {
      const info = powerSettings.find((p) => p.id === id)!;
      const now = await this.link.readFix({ kind: "power.setting", subgroup: info.subgroup, setting: info.setting, ac: 0, dc: 0 }).catch(() => null);
      const was = this.power[id];
      if (now) out[id] = { ac: now.ac, dc: now.dc };
      else if (was) out[id] = was;
    }
    this.power = out;
  }

  /** How Windows starts and the disk it starts from, from the helper's firmware read: it only reads. */
  async bootDisk(id: string): Promise<BootDiskRead | null> {
    if (!(await this.isLocal(id))) throw new Error("Open Rig on that PC to check how it starts.");
    if (!this.link.read) return null;
    const read = parseBootDisk(await this.link.read({ kind: "firmware" }));
    this.o.log("info", `boot: ${read ? `${read.bootMode}, disk ${read.disk?.style ?? "not known"}${read.gptCheck ? `, GPT check ${read.gptCheck.ok ? "passed" : `code ${read.gptCheck.code}`}` : ""}, memory test ${read.memoryTest ?? "not known"}` : "no boot read from this helper"}`);
    return read;
  }

  /**
   * Reads the battery charge limit through the helper's firmware read, on a Dell or HP laptop, at most every half hour
   * or at once after a change (`fresh`). It's a read of the maker's own class: nothing changes. A failed read keeps what was there.
   */
  private async readCharge(fresh = false) {
    if (!this.inv || !chargeReadable(this.inv) || !this.link.read) return;
    if (!fresh && this.chargeAt && this.o.now() - this.chargeAt < CHARGE_READ_MS) return;
    this.chargeAt = this.o.now();
    const text = await this.link.read({ kind: "firmware" }).catch(() => null);
    if (text != null) this.charge = chargeReadOf(text);
  }

  private async freshFacts() {
    this.facts = await this.link.facts();
    this.factsAt = this.o.now();
    return this.facts;
  }

  async preview(id: string, steps: Step[]): Promise<DiffRow[]> {
    const calls = fixes(steps).map((s) => s.call);
    await this.local(id);
    await this.start();
    for (const c of calls) { const bad = validateCall(c); if (bad) throw new Error(bad); }
    const facts = await this.freshFacts();
    const rows: DiffRow[] = [];
    // The facts don't hold most power settings, so the helper reads those now.
    for (const c of calls) rows.push(describeCall(c, facts, this.inv!.displays, needsRead(c) && this.link.readFix ? await this.link.readFix(c) : undefined, this.inv!.machine.kind !== "laptop"));
    return rows;
  }

  /**
   * Runs fix calls in order: a step's own call, or the call that puts it back. If one fails, the ones before it are put
   * back and nothing is left half done. Each comes back with what the helper saw when it read the change back.
   */
  private async run(todo: { step: FixStep; call: ActionCall; rows: DiffRow[] }[]): Promise<AppliedFix[]> {
    const done: AppliedFix[] = [];
    try {
      for (const { step, call, rows } of todo) {
        const r = await this.link.apply(call);
        const problem = r.verify && !r.verify.ok ? r.verify.problem : undefined;
        done.push({ step, undo: { kind: "fix", call: r.undo }, rows, ...(problem ? { unverified: problem } : {}) });
      }
      return done;
    } catch (e) {
      for (const a of [...done].reverse()) await this.link.apply(a.undo.call).catch(() => {});
      throw new Error(`${e instanceof Error ? e.message : String(e)} Nothing was changed.`);
    } finally {
      await this.freshFacts().catch(() => {});
      await this.readPower();
      await this.readParts();
      this.emit();
    }
  }

  apply(id: string, steps: Step[], meta: ApplyMeta): Promise<Change> { return this.whileMaking(() => this.applyFixes(id, steps, meta)); }
  private async applyFixes(id: string, steps: Step[], meta: ApplyMeta): Promise<Change> {
    const rows = await this.preview(id, steps);
    const tier = cardTier(steps);
    if (tier === "refused") throw new Error("Rig won't make this change.");
    const fixed = fixes(steps);
    const applied = (await this.run(fixed.map((step, i) => ({ step, call: step.call, rows: [rows[i]] })))).map((a) => (this.inv ? withBefore(a, this.facts, this.inv) : a));
    const change: Change = {
      id: uid(), machineId: this.id, at: new Date(this.o.now()).toISOString(), title: meta.title ?? stepsTitle(steps),
      by: meta.by, status: "applied", why: meta.why ?? "", result: unverified(applied), diff: applied.flatMap((a) => a.rows), tier, applied, from: meta.from,
    };
    await this.store.putChange(change);
    void this.sync();
    return change;
  }

  private async change(id: string, changeId: string) {
    await this.local(id);
    const c = (await this.store.changes()).map(changeOf).find((x) => x.id === changeId);
    if (!c) throw new Error("That change isn't in the log.");
    return c;
  }

  undo(id: string, changeId: string): Promise<Change> { return this.whileMaking(() => this.undoChange(id, changeId)); }
  private async undoChange(id: string, changeId: string): Promise<Change> {
    const c = await this.change(id, changeId);
    if (c.status !== "applied") return c;
    for (const a of [...c.applied].reverse()) {
      if (a.undo.kind === "fix") continue;
      const u = await this.helperUndo(a.undo.id);
      if (u.outcome !== "undone") throw new Error(undoTrouble(u));
    }
    const back = await this.run(appliedFixes(c.applied.filter((a) => a.step.kind === "fix")).reverse().map((a) => ({ step: a.step, call: a.undo.call, rows: a.rows })));
    const next: Change = { ...c, status: "undone", result: unverified(back) };
    await this.store.putChange(next);
    void this.sync();
    return next;
  }

  redo(id: string, changeId: string): Promise<Change> { return this.whileMaking(() => this.redoChange(id, changeId)); }
  private async redoChange(id: string, changeId: string): Promise<Change> {
    const c = await this.change(id, changeId);
    if (c.status === "applied") return c;
    if (c.applied.some((a) => a.step.kind !== "fix")) throw new Error("Rig makes a command change again only from a new card. Ask Rig in the chat.");
    const applied = await this.run(appliedFixes(c.applied).map((a) => ({ step: a.step, call: a.step.call, rows: a.rows })));
    const next: Change = { ...c, status: "applied", applied, result: unverified(applied) };
    await this.store.putChange(next);
    void this.sync();
    return next;
  }

  /** What the helper checked after this PC restarted following a firmware change: each goes on its change in the log, and out as a notification. */
  private async afterRestart() {
    const helper = this.link.step?.bind(this.link);
    if (!helper) return;
    let found: { id: string; says: string }[];
    try { found = (await helper("firmware.after", {})).found ?? []; } catch { return; }
    if (!found.length) return;
    const all = (await this.store.changes()).map(changeOf);
    for (const f of found) {
      const c = all.find((x) => x.applied.some((a) => a.undo.kind !== "fix" && a.undo.id === f.id));
      this.o.log("info", `change: checked after the restart${c ? "" : ", and the change isn't in the log"}`);
      this.o.notify({ title: "Rig checked a firmware change", body: f.says });
      if (c) await this.store.putChange({ ...c, result: f.says });
    }
    this.emit();
    void this.sync();
  }

  /**
   * When Windows has updated since Rig last started, asks the helper which kept changes moved since Rig made them. It only
   * reads: each one found gets a note on its change and one notification, and is made again only from a new card.
   */
  private async afterUpdate() {
    try {
      const helper = this.link.step?.bind(this.link);
      const build = this.inv?.machine.os.build;
      if (!helper || !build) return;
      const was = await this.store.get<string>("windowsBuild");
      if (was === build) return;
      const ids = driftIds((await this.store.changes()).map(changeOf));
      let found: DriftFound[];
      try { found = ids.length ? (await helper("step.drift", { ids })).found ?? [] : []; } catch { return; }
      if (was) {
        const { put, news } = driftChanges((await this.store.changes()).map(changeOf), ids, found, build, this.o.now());
        this.o.log("info", `change: Windows updated to ${build}, ${news.length} kept ${news.length === 1 ? "change" : "changes"} newly moved since`);
        for (const c of put) await this.store.putChange(c);
        const notice = driftNotice(news);
        if (notice) this.o.notify(notice);
        if (put.length) { this.emit(); void this.sync(); }
      }
      // Kept only once the helper answered and the notes are saved, so a helper too old for this, or a note that couldn't
      // be saved, asks again on the next start.
      await this.store.set("windowsBuild", build);
    } catch (e) {
      this.o.log("warn", `change: couldn't check kept changes after a Windows update (${e instanceof Error ? e.message : String(e)})`);
    }
  }

  private stepLink(): StepLink["step"] {
    if (!this.link.step) throw new Error(`This ${this.word}'s Rig helper is too old for this change. Update Rig, then ask again.`);
    return this.link.step.bind(this.link);
  }

  private helperUndo(undoId: string, force?: boolean): Promise<UndoReply> {
    return this.stepLink()("step.undo", force ? { id: undoId, force: true } : { id: undoId });
  }

  /**
   * Every setting on the Windows settings page, read by the helper with Rig's own read-only scripts, each checked again
   * here first. The scripts run one after another, and `onPart` gets what's read so far after each, so the page fills in
   * as it goes. A part that runs out of time or prints only an error leaves its settings unread, and is logged.
   */
  async readSettings(id: string, onPart?: (read: SettingsRead) => void): Promise<SettingsRead> {
    await this.local(id);
    const helper = this.stepLink();
    const scripts = settingsReadScripts();
    const printed: (string | null)[] = scripts.map(() => null);
    for (const [i, script] of scripts.entries()) {
      const mine = checkScript(script, "read");
      if (mine.status === "refused") throw new Error(mine.refused);
      const started = this.o.now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<"late">((done) => { timer = setTimeout(() => done("late"), SETTINGS_PART_MS); });
      const reply = await Promise.race([helper("command.read", { script }), late]).finally(() => clearTimeout(timer));
      const part = `settings: part ${i + 1} of ${scripts.length}`;
      if (reply === "late") {
        // The helper answers one call at a time, so the rest would only wait behind this one.
        this.o.log("warn", `${part} got no answer in ${SETTINGS_PART_MS / 1000} seconds; the rest stay unread`);
        break;
      }
      if ("verdict" in reply) throw new Error(reply.verdict.refused);
      printed[i] = reply.printed;
      const took = this.o.now() - started;
      if (!settingsPartRead(reply.printed)) this.o.log("warn", `${part} wasn't read after ${took} ms: ${reply.printed.trim().slice(0, 300)}`);
      else if (took > 5000) this.o.log("info", `${part} took ${took} ms`);
      onPart?.(parseSettingsRead(printed));
    }
    return parseSettingsRead(printed);
  }

  previewStep(id: string, step: HelperStep, tainted: boolean): Promise<PreviewReply> {
    return this.previewAs(id, step, tainted, false);
  }

  private async previewAs(id: string, asked: HelperStep, tainted: boolean, byPerson: boolean): Promise<PreviewReply> {
    await this.local(id);
    const step: HelperStep = asked.kind === "command" && asked.cmd ? { ...asked, cmd: currentCommand(asked.cmd) } : asked;
    const helper = this.stepLink();
    const now = this.o.now();
    for (const [k, l] of this.looks) if (!(Date.parse(l.expiresAt) > now)) this.looks.delete(k);
    const mine = checkStep(step, { tainted, looks: [...this.looks.values()], byPerson });
    if (mine.status === "refused") return { outcome: "refused", verdict: mine };
    const canonical = canonicalStep(step) as HelperStep;
    const reply = await helper("step.preview", { step: canonical });
    if (reply.outcome !== "ready") return reply;
    // The helper runs what it stored, so a card is shown only for the step this app fingerprints the same way.
    if (reply.hash !== (await stepHash(canonical))) return { outcome: "refused", verdict: { status: "refused", why: "refused", refused: STEP_DIFFERS, commands: [], rulesVersion } };
    // The helper can't see the chat, so the reason a red card asks for its typed word after outside text is added here.
    const shown = reply.verdict.tier === 3 && tainted && !reply.verdict.reasons.includes(taintedReason)
      ? { ...reply, verdict: { ...reply.verdict, reasons: [...reply.verdict.reasons, taintedReason] } } : reply;
    for (const [n, p] of this.previewed) if (!(Date.parse(p.expiresAt) > now)) this.previewed.delete(n);
    this.previewed.set(reply.nonce, { step: canonical, verdict: reply.verdict, expiresAt: reply.expiresAt });
    return shown;
  }

  applyStep(id: string, nonce: string, meta: ApplyMeta): Promise<ApplyReply> { return this.whileMaking(() => this.applyHeld(id, nonce, meta)); }
  private async applyHeld(id: string, nonce: string, meta: ApplyMeta): Promise<ApplyReply> {
    await this.local(id);
    const helper = this.stepLink();
    const held = this.previewed.get(nonce);
    if (!held) return { outcome: "expired" };
    if (held.verdict.admin) {
      if (!this.o.approveStep) throw new Error("This copy of Rig can't ask Windows for permission. Update Rig, then ask again.");
      try {
        await this.o.approveStep(nonce, await stepHash(held.step));
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        if (why.trim() === APPROVE_DECLINED) {
          this.o.log("info", "change: Windows' permission prompt was answered No");
          return { outcome: "declined" };
        }
        throw new Error(why);
      }
    }
    this.previewed.delete(nonce);
    let reply: ApplyReply;
    try {
      reply = await helper("step.apply", { nonce });
    } finally {
      await this.freshFacts().catch(() => {});
      if (held.step.kind === "native" && held.step.op.name === "firmware") await this.readCharge(true);
      await this.afterStep(held.step);
      this.emit();
    }
    this.o.log("info", `change: ${held.step.kind} ${reply.outcome}`);
    if (reply.outcome !== "applied") return reply;
    const rows = runRows(reply.result, held.step);
    const applied = appliedHelperStep(held.step, reply.undo, rows, { before: reply.result.before, after: reply.result.after }, reply.result.revert);
    const change: Change = {
      id: uid(), machineId: this.id, at: new Date(this.o.now()).toISOString(), title: meta.title ?? stepsTitle([held.step]),
      by: meta.by, status: "applied", why: meta.why ?? "", result: "", diff: rows, tier: held.verdict.tier, applied: [applied], from: meta.from,
    };
    await this.store.putChange(change);
    void this.sync();
    return reply;
  }

  undoStep(id: string, undoId: string, force?: boolean): Promise<UndoReply> { return this.whileMaking(() => this.undoHeld(id, undoId, force)); }
  private async undoHeld(id: string, undoId: string, force?: boolean): Promise<UndoReply> {
    await this.local(id);
    const c = (await this.store.changes()).map(changeOf).find((x) => x.applied.some((a) => a.undo.kind !== "fix" && a.undo.id === undoId));
    if (!c || c.status !== "applied") return { outcome: "unknown" };
    let reply: UndoReply;
    try {
      reply = await this.helperUndo(undoId, force);
    } finally {
      await this.freshFacts().catch(() => {});
      if (c.applied.some((a) => a.step.kind === "native" && a.step.op.name === "firmware")) await this.readCharge(true);
      for (const a of c.applied) if (a.step.kind !== "fix") await this.afterStep(a.step);
      this.emit();
    }
    this.o.log("info", `change: undo ${reply.outcome}${force ? " (put back anyway)" : ""}`);
    if (reply.outcome === "undone") {
      await this.store.putChange({ ...c, status: "undone" });
      void this.sync();
    }
    return reply;
  }

  async safeModeState(id: string): Promise<{ next: boolean | null; now: boolean } | null> {
    await this.local(id);
    if (!this.link.step) return null;
    return this.stepLink()("safeMode.state", {}).catch(() => null);
  }

  /**
   * The protections that are off because of a change made here. Asks the helper how its ledger stands first, and
   * files every change whose protection is back on as undone, with how that came about.
   */
  async reverts(id: string): Promise<OpenRevert[]> {
    await this.local(id);
    const open = async () => (await this.store.changes()).map(changeOf).filter((c) => c.status === "applied")
      .flatMap((c) => c.applied.flatMap((a) => (a.step.kind === "native" && a.undo.kind === "native" && "revert" in a && a.revert ? [{ c, undoId: a.undo.id, row: a.step.op.name === "protection" ? a.step.op.id : "", revert: a.revert }] : [])));
    const mine = await open();
    if (mine.length === 0 || !this.link.step) return [];
    const reply = await this.stepLink()("protection.reverts", {}).catch(() => null);
    if (!reply?.readable) return mine.flatMap((m) => openRevert(m.c.id, m.undoId, m.row, m.revert, false));
    let changed = false;
    for (const m of mine) {
      const end = reply.ended.find((e) => e.id === m.revert.id);
      const gone = !end && !m.revert.kept && !reply.waiting.some((w) => w.id === m.revert.id);
      const name = protectionRow(m.row)?.name ?? "The protection";
      if (end?.how === "kept") {
        if (m.revert.kept) continue;
        await this.store.putChange({ ...m.c, applied: m.c.applied.map((a) => ("revert" in a && a.revert?.id === m.revert.id ? { ...a, revert: { ...a.revert, kept: true as const } } : a)) });
      } else if (end) await this.store.putChange({ ...m.c, status: "undone", result: revertResult(end.how, end.why, end.at, name) });
      else if (gone) await this.store.putChange({ ...m.c, status: "undone", result: `${name} is back on.` });
      else continue;
      changed = true;
    }
    if (!changed) return mine.flatMap((m) => openRevert(m.c.id, m.undoId, m.row, m.revert, true));
    void this.sync();
    this.emit();
    return (await open()).flatMap((m) => openRevert(m.c.id, m.undoId, m.row, m.revert, true));
  }

  /**
   * Reads the person's second choice, keeping a protection off past its time, for its own card. It is a step of its
   * own, checked as theirs, and then applied, approved at Windows' prompt and logged like any other.
   */
  async previewKeepOff(id: string, changeId: string): Promise<PreviewReply> {
    const was = (await this.reverts(id)).find((r) => r.changeId === changeId && !r.kept);
    if (!was) return { outcome: "refused", verdict: { status: "refused", why: "refused", refused: "It is already back on, so there is nothing to keep off.", commands: [], rulesVersion } };
    return this.previewAs(id, { kind: "native", op: { name: "protectionKeep", id: was.row.id } }, false, true);
  }

  /** Windows' System Restore window, opened as the person, only from the button they pressed under a roll back's steps. */
  previewOpenSystemRestore(id: string): Promise<PreviewReply> {
    return this.previewAs(id, { kind: "native", op: { name: "openSystemRestore" } }, false, true);
  }

  // ----- Manuals -----
  // Signed in, manuals live on the account, so the website and the chat see
  // them: every call goes to the server. Signed out, this PC keeps its own
  // list and page text on disk and searches it here. Manuals saved while
  // signed out stay on this PC; they aren't uploaded when you sign in later.

  private async localManuals(): Promise<Manual[]> { return (await this.store.get<Manual[]>("manuals")) ?? []; }
  private async putLocalManuals(list: Manual[]) { await this.store.set("manuals", list); }
  private pagesKey(mid: string) { return `manualPages:${mid}`; }
  private async localManual(id: string, mid: string): Promise<Manual> {
    const m = (await this.isLocal(id)) ? (await this.localManuals()).find((x) => x.id === mid) : undefined;
    if (!m) throw new Error(`That manual isn't on this ${this.word}.`);
    return m;
  }

  async manuals(id: string): Promise<Manual[]> {
    if (await this.signedIn()) return this.cloud!.manuals(id);
    return (await this.isLocal(id)) ? (await this.localManuals()).sort((a, b) => b.addedAt.localeCompare(a.addedAt)) : [];
  }

  async gameRequirements(game: string): Promise<GameRequirements | null> {
    const cloud: RigClient | null = this.cloud;
    if (cloud?.gameRequirements && (await this.signedIn())) return cloud.gameRequirements(game);
    throw new Error("Sign in so Rig can look up a game's requirements.");
  }

  async findManual(id: string, target: ManualTarget): Promise<Manual | null> {
    // Read through RigClient: the server's lookup is optional on the interface.
    const cloud: RigClient | null = this.cloud;
    if (cloud?.findManual && (await this.signedIn())) return cloud.findManual(id, target);
    throw new Error("Sign in so Rig can look up manuals on the maker's site. You can still add a PDF you have.");
  }

  async addManualLink(id: string, target: ManualTarget, url: string): Promise<Manual> {
    const cloud: RigClient | null = this.cloud;
    if (cloud?.addManualLink && (await this.signedIn())) return cloud.addManualLink(id, target, url);
    throw new Error("Sign in so Rig can get the manual from that address. You can still add a PDF you have.");
  }

  async addManualFile(id: string, target: ManualTarget, file: { name: string; bytes: number }): Promise<Manual> {
    if (await this.signedIn()) return this.cloud!.addManualFile(id, target, file);
    if (!(await this.isLocal(id))) throw new Error("Sign in to add manuals to your other PCs.");
    const m: Manual = {
      id: `local-${uid()}`, machineId: id, part: target.part, kind: target.kind, maker: target.maker, model: target.model,
      title: file.name.replace(/\.pdf$/i, "").trim() || `${target.maker} ${target.model}`.trim(), source: "added", indexed: false, diagrams: [],
      addedAt: new Date(this.o.now()).toISOString(), bytes: file.bytes,
    };
    await this.putLocalManuals([m, ...(await this.localManuals())]);
    return m;
  }

  async manualFile(id: string, mid: string): Promise<ArrayBuffer> {
    if (await this.signedIn()) return this.cloud!.manualFile(id, mid);
    await this.localManual(id, mid);
    throw new Error(`This PDF was added from a file, so only the copy on this ${this.word} has it.`);
  }

  async saveManualPages(id: string, mid: string, pages: ManualPage[], diagrams: ManualDiagram[]): Promise<Manual> {
    if (await this.signedIn()) return this.cloud!.saveManualPages(id, mid, pages, diagrams);
    const m = await this.localManual(id, mid);
    const next: Manual = { ...m, pageCount: Math.max(m.pageCount ?? 0, pages.length), indexed: true, diagrams };
    await this.store.set(this.pagesKey(mid), pages);
    await this.putLocalManuals((await this.localManuals()).map((x) => (x.id === mid ? next : x)));
    return next;
  }

  async searchManuals(id: string, query: string, opts?: { manualId?: string; limit?: number }): Promise<ManualHit[]> {
    if (await this.signedIn()) return this.cloud!.searchManuals(id, query, opts);
    if (!(await this.isLocal(id))) return [];
    const docs = await Promise.all((await this.localManuals()).map(async (manual) => ({ manual, pages: (await this.store.get<ManualPage[]>(this.pagesKey(manual.id))) ?? [] })));
    return searchPages(docs, query, opts);
  }

  async manualPage(id: string, mid: string, n: number): Promise<ManualPage | null> {
    if (await this.signedIn()) return this.cloud!.manualPage(id, mid, n);
    if (!(await this.isLocal(id))) return null;
    return (await this.store.get<ManualPage[]>(this.pagesKey(mid)))?.find((p) => p.n === n) ?? null;
  }

  async removeManual(id: string, mid: string): Promise<void> {
    if (await this.signedIn()) return this.cloud!.removeManual(id, mid);
    if (!(await this.isLocal(id))) return;
    await this.putLocalManuals((await this.localManuals()).filter((x) => x.id !== mid));
    await this.store.set(this.pagesKey(mid), null);
  }

  // Board layouts are read on the server, once per board model, so they need an account.
  async boardLayout(id: string, maker: string, model: string): Promise<BoardLayoutReply> {
    return this.cloud && (await this.signedIn()) ? this.cloud.boardLayout(id, maker, model) : { status: "none" };
  }
  async readBoardLayout(id: string, mid: string, page: ReadLayoutRequest): Promise<BoardLayoutReply> {
    return this.cloud && (await this.signedIn()) ? this.cloud.readBoardLayout(id, mid, page) : { status: "none" };
  }
  /** The person's AI reads a board manual's facts here, from its pages kept here or on the account. Throws with no AI. */
  manualFacts(id: string, mid: string): Promise<ManualFacts | null> {
    return lookUp(this.o.ai ?? undefined, async (ai) => {
      const m = (await this.manuals(id)).find((x) => x.id === mid);
      return m?.indexed ? factsFromManual(ai, m, (n) => this.manualPage(id, mid, n)) : null;
    });
  }

  // ----- Chat -----
  /** Asks the person's AI. About this PC, it gets the live view and reads the PC right away through the helper. */
  async chat(id: string, history: ChatMessage[], onEvent: (e: ChatEvent) => void, signal?: AbortSignal) {
    const live = (await this.isLocal(id)) ? await this.liveAsk() : null;
    // Custom log changes are made here, on the PC, in the order they came; the answer's events wait for them.
    let applying: Promise<void> = Promise.resolve();
    const send = (f: () => void | Promise<void>) => { applying = applying.then(f).catch(() => {}); };
    // A read that needs admin rights waits for the person's Look on its card in this chat, then for Windows' prompt.
    const ask = (a: AdminReadAsk) => {
      onEvent({ type: "adminRead", ask: a });
      return new Promise<boolean>((resolve) => {
        const done = (yes: boolean) => { clearTimeout(timer); signal?.removeEventListener("abort", stop); this.adminAsks.delete(a.id); resolve(yes); };
        const stop = () => done(false);
        const timer = setTimeout(stop, ADMIN_READ_WAIT_MS);
        signal?.addEventListener("abort", stop);
        this.adminAsks.set(a.id, done);
      });
    };
    const chatId = history.find((m) => m.from === "you")?.id;
    await askAi(this.o.ai ?? undefined, chatRequest(id, history, live ?? undefined), (e) => {
      if (e.type === "probe" && live) send(async () => onEvent({ ...e, error: await this.applyProbe(e) }));
      else if (e.type === "watch" && live) send(async () => {
        const w = { ...e.watch, machineId: this.id, ...(chatId ? { chatId } : {}) };
        const error = await this.addWatch(this.id, w).then(() => undefined, (x: unknown) => (x instanceof Error ? x.message : String(x)));
        onEvent({ ...e, watch: w, ...(error ? { error } : {}) });
      });
      else send(() => onEvent(e));
    }, signal, live?.reads ? (reads) => this.readForChat(reads, { ask, tell: (a) => onEvent({ type: "adminRead", ask: a }) }) : undefined);
    await applying;
  }

  // ----- Watches -----

  async watches(id: string): Promise<Watch[]> { return (await this.isLocal(id)) ? this.watcher.list() : []; }
  async addWatch(id: string, w: Watch): Promise<Watch> {
    if (!(await this.isLocal(id))) throw new Error("Rig watches from the Rig app on the PC itself.");
    const kept = await this.watcher.add({ ...w, machineId: this.id });
    void this.stepWatches();
    return kept;
  }
  async stopWatch(id: string, wid: string) { if (await this.isLocal(id)) await this.watcher.stop(wid); }
  async seenWatch(id: string, wid: string) { if (await this.isLocal(id)) await this.watcher.seen(wid); }

  /** Looks at every watch against the events and custom logs Rig holds now. Never throws. */
  private async stepWatches(): Promise<void> {
    if (this.held) return;
    try {
      if (!(await this.watcher.list()).some((w) => w.state === "watching")) return;
      const events = await this.events(this.id);
      await this.watcher.step(events, (log) => logTimes(this.custom, log));
    } catch (e) {
      this.o.log("warn", `watches: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** The person's Look or Not now on a "Look with admin rights" card. */
  answerAdminRead(askId: string, yes: boolean) {
    this.adminAsks.get(askId)?.(yes);
  }
  private adminAsks = new Map<string, (yes: boolean) => void>();

  /**
   * One read with admin rights: the person's Look on its card, the helper's nonce for exactly this read, Windows' prompt
   * approving that nonce by the read's fingerprint, then the helper runs it once. Each step's outcome goes to the card.
   */
  private async adminReadForChat(id: string, script: string, admin: AdminTalk | undefined): Promise<PcReadResult> {
    if (!admin) return { id, ok: false, error: ADMIN_READ_WORDS.ownChatOnly };
    const step = this.link.step?.bind(this.link);
    if (!step) return { id, ok: false, error: ADMIN_READ_WORDS.oldHelper };
    const card: AdminReadAsk = { id: `ar-${uid()}`, script, says: adminReadSays(script), state: "waiting" };
    const end = (state: AdminReadAsk["state"], error: string, words = error): PcReadResult => {
      admin.tell({ ...card, state, ...(state === "failed" ? { error: words } : {}) });
      return { id, ok: false, error };
    };
    if (!(await admin.ask(card))) return end("declined", ADMIN_READ_WORDS.declined);
    if (!this.o.approveStep) return end("failed", ADMIN_READ_WORDS.noPrompt);
    admin.tell({ ...card, state: "looking" });
    try {
      const held = await step("read.admin.preview", { script });
      if ("verdict" in held) return end("failed", held.verdict.refused);
      if (held.hash !== (await adminReadHash(script))) return end("failed", STEP_DIFFERS);
      try {
        await this.o.approveStep(held.nonce, held.hash);
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        if (why.trim() === APPROVE_DECLINED) return end("declined", ADMIN_READ_WORDS.promptNo);
        return end("failed", why);
      }
      const ran = await step("read.admin.run", { nonce: held.nonce });
      if ("verdict" in ran) return end("failed", ran.verdict.refused);
      if ("outcome" in ran) return ran.outcome === "declined" ? end("declined", ADMIN_READ_WORDS.promptNo) : end("failed", "The look waited too long. Ask again.");
      admin.tell({ ...card, state: "done" });
      return { id, ok: true, text: String(ran.printed ?? "").slice(0, READ_LIMITS.resultChars) };
    } catch (e) {
      const why = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      return end("failed", /unknown method|not found/i.test(why) ? ADMIN_READ_WORDS.oldHelper : why);
    }
  }

  /** What an ask about this PC sends with the conversation: its live view, and what the app here can show and do. */
  private async liveAsk() {
    if (!this.inv || !this.facts) return null;
    const probes = await this.customLogs();
    const watches = await this.watcher.list().catch((): Watch[] => []);
    return { view: this.view(), facts: this.facts, ...(probes ? { probes } : {}), watches, ...(this.link.read || this.link.step ? { reads: true } : {}), steps: true, recipes: true, ...(this.link.step ? { plans: true } : {}), ...(this.link.test ? { tests: true, testResults: this.testRunner()!.view().results.slice(0, 6).map((r) => ({ at: r.at, line: resultLine(r) })) } : {}) };
  }

  /** What the person's AI reads while it answers: this PC from here, other PCs from the account. */
  readonly aiData: AiData = {
    machine: async (id) => {
      if (await this.isLocal(id)) return this.inv ? { view: this.view(), facts: this.facts, inventory: this.inv } : null;
      return this.cloud && (await this.signedIn()) ? this.cloud.aiData.machine(id) : null;
    },
    events: (id) => this.events(id),
    recordings: async (id) => ((await this.isLocal(id)) ? this.recordingList() : this.cloud && (await this.signedIn()) ? this.cloud.aiData.recordings(id) : []),
    recording: (id, rid) => this.recording(id, rid),
    record: async (id, req) => {
      if (!(await this.isLocal(id))) {
        if (!this.cloud || !(await this.signedIn())) throw new Error("Sign in to record on another PC.");
        return this.cloud.aiData.record(id, req);
      }
      const busy = this.recorder.list().find((r) => r.state === "pending" || r.state === "recording");
      return busy ? { info: busy, created: false } : { info: await this.begin(req), created: true };
    },
    cardVolts: (id) => this.cardVolts(id),
    history: (id, range = "7d") => this.history(id, range),
    boardLayout: (id, maker, model) => this.boardLayout(id, maker, model),
    manuals: (id) => this.manuals(id),
    changes: (id) => this.changes(id),
    searchManuals: (id, q, o) => this.searchManuals(id, q, o),
    manualPage: (id, mid, n) => this.manualPage(id, mid, n),
    computer: (who) => this.computer!.host(who),
    forgetComputer: (chat) => this.computer?.forget(chat),
    here: async () => {
      await this.start().catch(() => {});
      const live = await this.liveAsk();
      if (!live) return null;
      return {
        req: chatRequest(this.id, [], live),
        ...(live.reads ? { read: (reads: PcRead[]) => this.readForChat(reads) } : {}),
        settle: async (e: ChatEvent) => (e.type === "probe" ? { ...e, error: await this.applyProbe(e) } : e),
      };
    },
  };

  /** Runs the chat's reads through the helper, checked again here first. Each answers with what it found or why it couldn't. */
  private async readForChat(reads: PcRead[], admin?: AdminTalk): Promise<PcReadResult[]> {
    const out: PcReadResult[] = [];
    for (const r of reads.slice(0, READ_LIMITS.perRound)) {
      const id = typeof r?.id === "string" ? r.id.slice(0, 100) : "";
      const { id: _id, ...rest } = r ?? {};
      const spec = checkRead(rest);
      if (typeof spec === "string") { out.push({ id, ok: false, error: spec }); continue; }
      const command = this.link.step?.bind(this.link);
      if (spec.kind === "screen") { out.push(await this.lookForChat(id, spec)); continue; }
      if (spec.kind === "devSetup") {
        if (!command) { out.push({ id, ok: false, error: `This ${this.word}'s Rig helper can't read WSL or Windows features yet. Update Rig.` }); continue; }
        try { out.push({ id, ok: true, text: JSON.stringify(devSetupForModel(cleanDevSetup(await command("step.devSetup", {}), this.o.now()))).slice(0, READ_LIMITS.resultChars) }); }
        catch (e) { out.push({ id, ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 500) }); }
        continue;
      }
      if ((spec.kind === "cmdlet" || spec.kind === "script") && spec.admin) { out.push(await this.adminReadForChat(id, spec.kind === "cmdlet" ? spec.command : spec.script, admin)); continue; }
      const script = spec.kind === "cmdlet" ? spec.command : spec.kind === "script" ? spec.script : null;
      if (!(script !== null && command) && !this.link.read) { out.push({ id, ok: false, error: `This ${this.word}'s Rig helper can't look at settings yet. Update Rig.` }); continue; }
      try {
        let text: string;
        if (script !== null && command) {
          const reply = await command("command.read", { script });
          if ("verdict" in reply) { out.push({ id, ok: false, error: reply.verdict.refused }); continue; }
          text = reply.printed;
        } else text = await this.link.read!(spec);
        out.push({ id, ok: true, text: String(text ?? "").slice(0, READ_LIMITS.resultChars) });
      } catch (e) {
        out.push({ id, ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 500) });
      }
    }
    return out;
  }

  /** A look in an app's window for the chat, through the helper. Its answer is parsed here, and a look it found is kept for the card. */
  private async lookForChat(id: string, spec: Extract<PcReadSpec, { kind: "screen" }>): Promise<PcReadResult> {
    if (!this.link.step) return { id, ok: false, error: `This ${this.word}'s Rig helper can't look in an app's window yet. Update Rig.` };
    try {
      const look = screenLookReply(await this.link.step("screen.look", { app: spec.app, goal: spec.goal }));
      if (!look) return { id, ok: false, error: "Rig's helper answered with something that isn't a look." };
      if (isLook(look)) {
        if (this.looks.size >= 32) this.looks.delete(this.looks.keys().next().value!);
        this.looks.set(look.lookId, look);
      }
      return { id, ok: true, text: lookText(look), look };
    } catch (e) {
      return { id, ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 500) };
    }
  }
}

/** On Home while Rig has read the parts but not one sensor, so missing temperatures say why and what to do. */
const sensorsOff = (error: string): Issue => ({
  id: "sensors-off", severity: "warn", part: "cpu", title: "Rig can't read the temperatures or fans",
  body: `They come from Rig's helper, which works beside Rig, and it isn't answering. Everything else here still works. It said: ${error}`,
  action: "See what to do", go: "chat", ask: "Rig can't read my temperatures or fan speeds. What should I try?",
});

type AppliedFix = Extract<AppliedStep, { undo: FixUndo }>;

/** A power setting's row, when the preview couldn't read the value before: the helper read it just before the change, and the undo holds it. */
function withBefore(a: AppliedFix, facts: SystemFacts | null, inv: Inventory): AppliedFix {
  const now = a.rows[0]?.[1] === NOT_READ ? nowFromUndo(a.undo.call) : undefined;
  return now ? { ...a, rows: [describeCall(a.step.call, facts, inv.displays, now, inv.machine.kind !== "laptop")] } : a;
}

/** What to tell the person when a fix didn't hold when Rig read it back. */
function unverified(applied: AppliedFix[]): string {
  const seen = applied.flatMap((a) => (a.unverified ? [a.unverified] : []));
  return seen.length ? `Rig read it back afterwards and it didn't hold: ${seen.join(" ")} Windows or another app may have changed it back.` : "";
}

const noCommands = () => new Error("A command step runs from its own card in the chat.");

function undoTrouble(u: UndoReply): string {
  if (u.outcome === "drifted") return `Something else changed ${u.changed.join(", ")} since, so Rig didn't put it back. Undo it from its card in the chat to put it back anyway.`;
  if (u.outcome === "failed") return `Undo didn't finish: ${u.error}`;
  return "Rig no longer has the saved copy for this change, so it can't undo it from here.";
}

function fixes(steps: Step[]): FixStep[] {
  return steps.map((s) => { if (s.kind !== "fix") throw noCommands(); return s; });
}

function appliedFixes(applied: AppliedStep[]): AppliedFix[] {
  return applied.map((a) => { if (a.step.kind !== "fix") throw noCommands(); return a as AppliedFix; });
}

/** A LocalStore in memory, for tests and for running the desktop UI in a browser. */
export class MemoryStore implements LocalStore {
  private kv = new Map<string, unknown>();
  private points: HistoryPoint[] = [];
  private log = new Map<string, StoredChange>();
  async get<T>(k: string) { return (this.kv.has(k) ? structuredClone(this.kv.get(k)) : null) as T | null; }
  async set(k: string, v: unknown) { this.kv.set(k, structuredClone(v)); }
  async addHistory(p: HistoryPoint) { this.points.push(p); }
  async history(since: number) { return this.points.filter((p) => p.t >= since); }
  async changes() { return [...this.log.values()].map((c) => structuredClone(c)); }
  async putChange(c: StoredChange) { this.log.set(c.id, structuredClone(c)); }
}
