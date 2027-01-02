// The one interface every screen talks to. The desktop app, the website and
// the demo each provide their own implementation, so the UI never knows where
// the data comes from.

import type { ComputerCaller } from "./computer";
import type { ComputerControls } from "./computerGate";
import type { BootDiskRead } from "./bootDisk";
import type { DriveCareRead } from "./driveCare";
import type { CheckupView } from "./checkup";
import type { CrashCausesView } from "./crashCauses";
import type { ScreensRead } from "./screens";
import type { InputRead } from "./inputSettings";
import type { GameReadyRead } from "./gameReady";
import type { SleepWakeView } from "./sleepWake";
import type { RunningRead } from "./running";
import type { AppLook, AppShow, AppsUsedRead, PCService, PcUser, StartupEntry } from "./appMore";
import type { ChangeDrift } from "./drift";
import type { UpdatesCheck } from "./windowsUpdate";
import type { ActionCall } from "./actions";
import type { AppliedStep, ApplyReply, HelperStep, PreviewReply, Step, Tier, UndoReply } from "./change";
import type { OpenRevert } from "./protection";
import type { SettingsRead } from "./windowsSettings";
import type { Identity } from "./view";
import type { AskContext } from "./askContext";
import type { DataExport } from "./export";
import type { DiffRow, HistoryPoint, PC, Upgrade, Game } from "./model";
import type { MakerLink } from "./download";
import type { Shop } from "./shop";
import type { GameRequirements } from "./canItRun";
import type { Manual, ManualDiagram, ManualHit, ManualPage, ManualTarget } from "./manuals";
import type { ManualFacts } from "./manualFacts";
import type { BoardLayoutReply, ReadLayoutRequest } from "./api";
import type { PCEvent, ProcessUse, Recording, RecordingInfo, RecordingRequest } from "./recordings";
import type { ProbeSpec } from "./probes";
import type { PcRead } from "./reads";
import type { Attachment } from "./attachments";
import type { AdminReadAsk } from "./adminRead";
import type { Watch } from "./watches";
import type { ScreenLook } from "./screen";
import type { CleanupRead } from "./freeSpace";
import type { DupeRead, SpaceFolder } from "./clearSpace";
import type { KnownFolderRead } from "./moveFolders";
import type { NetworkCheckReply } from "./network";
import type { TestRequest, TestView, TestsOff } from "./pcTest";
import type { DevicesReply } from "./devices";
import type { AppUpdatesReply } from "./appUpdates";
import type { DevSetupReply } from "./devSetup";
import type { SoundFlow, SoundTestReply } from "./sound";
import type { DriversReply } from "./drivers";
import type { FirmwareState } from "./biosCard";
import type { ChatStore } from "./chats";
import type { StopReason } from "./oneEach";
import type { Plan } from "./plan";
import type { CardReport } from "./cardReport";
import type { OutsideKind } from "./outside";
import type { CardVolts } from "./cardVolts";
import type { SensorTraces } from "./sensorTrace";
import type { PcReadResult } from "./reads";
import type { ShownVisual, Visual } from "./visuals";

export interface Proposal {
  id: string;
  title: string;
  why?: string;
  steps: Step[];
  /** The same changes as `steps`, for desktop apps from before steps (0.1.9 and older). Sent only when every step is a fix. */
  calls?: ActionCall[];
  /** The riskiest step's tier, worked out by Rig. */
  tier: Tier;
  rows: DiffRow[];
  status: "waiting" | "applied" | "declined";
  changeId?: string;
  /** What the helper read and checked for each step when the card was made. A fix step has none. */
  previews?: (PreviewReply | null)[];
  /** What happened to each command step once the person applied it. */
  outcomes?: (StepOutcome | null)[];
  /** The steps the person chose to skip, by their place in `steps`: the ones after them can still run. */
  skipped?: number[];
  /** Rig read text from outside this PC earlier in the conversation. */
  tainted?: boolean;
  /** What kinds of text that was, for what the card says (`outsideNotice`). Missing on cards from before Rig kept it. */
  outside?: OutsideKind[];
  /** The looks its screen steps came from, as the helper answered them: the app, the path and the value, all in the app's own words. */
  looks?: ScreenLook[];
  /** Who proposed it, set by Rig's own code: Rig's own chat, a Claude Code run in it, or an AI app over MCP. Only Rig's own chat's cards run on their own in Auto. */
  by?: ComputerCaller["by"];
}

/** One command step after the person pressed Apply, and after Undo if they pressed that too. */
export interface StepOutcome { apply: ApplyReply; undo?: UndoReply; /** Applied without a press, because the person picked Auto. */ auto?: true }

/** The app's own restart into firmware setup, under steps in the chat or on the board's BIOS tab: Rig's read, then what happened when the person pressed it. */
export interface RestartState { preview?: PreviewReply; outcome?: StepOutcome; /** ISO time the restart was set. */ at?: string }

/** Where an answer came from. `url` is a web page, or a place in Rig that Rig linked itself (manualLink, appLink). */
/** `Attached`: a picture or file the person attached to the question. */
export interface Source { label: string; kind: "Manual" | "Maker" | "Your PC" | "Web" | "Attached"; url?: string }

export interface ChatMessage {
  id: string;
  from: "you" | "rig";
  text: string;
  /**
   * Set on a message Rig sent in the person's place once a card settled, with what came of it (cardReport.ts): `text` is
   * the short line the chat shows. Never their own words, so it's no approval of anything.
   */
  report?: CardReport;
  /** What the person was looking at when they asked, shown as chips over the question. Only on theirs. */
  context?: AskContext[];
  /** Pictures and files the person showed Rig with the question, read once as they were attached. Only on theirs. */
  attachments?: Attachment[];
  sources?: Source[];
  /** The graphs, tables and pictures Rig drew for this answer, each where it came in `text`. Read them with `cleanVisuals`. */
  visuals?: ShownVisual[];
  steps?: string[];
  /** Pages and files on makers' own sites, shown as link buttons under the steps. */
  links?: MakerLink[];
  /** The steps are done in firmware setup: the app offers a button that restarts into it. */
  firmwareSetup?: boolean;
  /** Which step, counted from 1, is done in firmware setup, when steps before it come first: the restart button sits at that step. */
  firmwareStep?: number;
  /** The steps roll back with Windows' System Restore: the app offers a button that opens its window. */
  systemRestore?: boolean;
  /** The steps share a report on a forum: the app offers its Share a report button under them. */
  shareReport?: boolean;
  /** The app's own restart into firmware setup, offered under those steps: Rig's read, then what happened when the person pressed it. */
  restart?: RestartState;
  proposal?: Proposal;
  /** A fix in several steps in a row, with a restart and a check after it: where it stands is kept here, with the chat. */
  plan?: Plan;
  /** A recording Rig started with this answer. Its card follows the recording's live state. */
  recording?: RecordingRequest;
  /** A test Rig proposed with this answer ("Test my PC"). It runs only once the person presses Start on its card. */
  test?: TestRequest;
  /** A custom log Rig set up or turned off with this answer, and whether that worked on the PC. */
  probe?: { op: "add" | "remove"; id: string; label?: string; error?: string };
  /** A watch Rig set up with this answer: its card follows the watch's live state from the client. */
  watch?: { id: string; label: string; mode: Watch["mode"]; error?: string };
  /** Reads with admin rights this answer asked for, each waiting on the person's Look or done. */
  adminReads?: AdminReadAsk[];
  /** A script Rig proposed. It runs only once the person approves it, here in Rig. */
  script?: { probe: ProbeSpec; status: "waiting" | "approved" | "declined"; error?: string };
  /** What Rig did while it answered, in order, like "Reading Intel's support page". The newest is going on while it's pending. */
  activity?: ActivityStep[];
  /** How long Rig worked on this answer, in milliseconds, from the question going out to the end. Older answers have none. */
  worked?: number;
  pending?: boolean;
  /** Why Rig couldn't answer, or couldn't finish, in plain words. What it wrote before that stays in `text`. */
  error?: string;
  /** The person stopped this answer. */
  stopped?: boolean;
  /** When it was said, in ms. Chats from before Rig kept it have none. */
  at?: number;
  /**
   * The server's signed note on this answer: whether it, or an answer before it, read outside text.
   * Sent back with the history. An answer of Rig's without a valid one counts as having read outside text.
   */
  seal?: string;
}

/**
 * One thing Rig did while answering. `at` is how much of the answer was written when it started, so words after it mean
 * it's done. `brief` steps show only while Rig works, and stay out of the record on the finished answer.
 */
export interface ActivityStep { text: string; at: number; brief?: true }

/** The chat answer a change came from. */
export interface Provenance { proposalId: string; /** The chat message that showed the card. */ messageId?: string }

export interface Change {
  id: string;
  machineId: string;
  /** ISO time. */
  at: string;
  title: string;
  by: "you" | "rig";
  status: "applied" | "undone";
  why: string;
  diff: DiffRow[];
  result: string;
  tier: Tier;
  applied: AppliedStep[];
  from?: Provenance;
  /** What Rig found moved after a Windows update (drift.ts). Missing when nothing was. */
  drift?: ChangeDrift;
}

/** How far a step that copies files has come: bytes copied of all it copies. */
export interface StepProgress { done: number; total: number }

export interface ApplyMeta { title?: string; why?: string; by: "you" | "rig"; from?: Provenance }

export interface Account { id: string; name: string; email: string }

export type Range = "24h" | "7d" | "30d";
export const rangeMs: Record<Range, number> = { "24h": 864e5, "7d": 7 * 864e5, "30d": 30 * 864e5 };

/** Streamed while Rig answers. */
export type ChatEvent =
  | { type: "text"; text: string }
  /**
   * One thing Rig is doing now, in plain words, like "Looking at your drivers". `brief`: only worth showing while Rig works.
   * Apps from before this ignore it.
   */
  /** `was`: how the step that said so went, in its place ("Switching “Night light”…" becomes "Switched “Night light”…, Off to On"). */
  | { type: "activity"; text: string; brief?: true; was?: string }
  | { type: "sources"; sources: Source[] }
  /** Rig drew something from the PC's own data (visuals/), where the answer's text stands now. Apps from before visuals ignore it. */
  | { type: "visual"; visual: Visual }
  /** `firmwareSetup`: the steps are done in firmware setup, so the app offers to restart into it; at `firmwareStep` when steps before it come first. `systemRestore`: they roll back with System Restore, so the app offers to open it. `links`: makers' pages Rig read for them. `shareReport`: they post a report, so the app offers Share a report. */
  | { type: "steps"; steps: string[]; firmwareSetup?: true; firmwareStep?: number; systemRestore?: true; links?: MakerLink[]; shareReport?: true }
  | { type: "proposal"; proposal: Proposal }
  /** Rig proposed a plan: several steps in a row, a restart and a check. Nothing runs until the person approves each step. Apps from before plans ignore it. */
  | { type: "plan"; plan: Plan }
  /** Rig started a recording. `queued` means the PC picks it up the next time its app checks in. */
  | { type: "recording"; request: RecordingRequest; queued: boolean }
  /** Rig proposed a drive speed test or a load test. Nothing runs until the person presses Start. */
  | { type: "test"; request: TestRequest }
  /** Rig set up or turned off a custom log on this PC. The Rig app on the PC applies it; `error` is set when that failed. */
  | { type: "probe"; op: "add"; probe: ProbeSpec; error?: string }
  | { type: "probe"; op: "remove"; id: string; error?: string }
  /** Rig proposed a script for the background recorder. Nothing runs until the person approves it. */
  | { type: "script"; probe: ProbeSpec }
  /**
   * Desktop only: Rig wants to look at the PC before it goes on. The app runs each read through the helper and asks again
   * with `resume` and the results. The stream ends after this event, without `done`.
   */
  | { type: "reads"; reads: PcRead[]; resume: string }
  /** Rig set up a watch (watches.ts). The Rig app on the PC keeps it; `error` is set when that failed. */
  | { type: "watch"; watch: Watch; error?: string }
  /**
   * Desktop and demo: a read that needs admin rights waits on the person's press (adminRead.ts), and how it went after.
   * The same id again updates the card. The app answers with answerAdminRead.
   */
  | { type: "adminRead"; ask: AdminReadAsk }
  /** Keep this on the answer (ChatMessage.seal) and send it back with the history. */
  | { type: "seal"; seal: string }
  | { type: "error"; message: string }
  | { type: "done" };

export interface Capabilities {
  /** This client is running on the PC itself and can read sensors live. */
  local: boolean;
  /** Changes can be applied and undone from here. */
  applyChanges: boolean;
}

/** Where the app writes its debug log. The desktop app keeps a file; elsewhere it's the console. */
export type Log = (level: "info" | "warn" | "error", message: string) => void;

export interface RigClient {
  readonly kind: "desktop" | "web" | "demo";
  readonly caps: Capabilities;
  /** Desktop and demo: computer use's mode, Always allows, cards and Stop. Missing where Rig can't drive apps. */
  readonly computer?: ComputerControls;
  /** Desktop: whether Rig is making or undoing a change on this PC now, so quitting can warn. `subscribe` calls back when that changes. */
  readonly making?: { get(): boolean; subscribe(fn: () => void): () => void };

  account(): Promise<Account | null>;
  /** Desktop: what the first read of this PC is waiting on, while it's still going. */
  loadingStep?(): string | null;
  signOut(): Promise<void>;
  /** Website: sign in with email, or make an account when `create` is given. */
  signInEmail?(email: string, password: string, create?: { name: string }): Promise<Account>;
  /** Website: go to Google and come back signed in. */
  signInGoogle?(): Promise<void>;
  /** Desktop: show a code, open the website, and finish when the person approves there. */
  signInWithBrowser?(): Promise<{ code: string; url: string; done: Promise<Account> }>;
  /** Website: approve or refuse a desktop sign-in code (from the link the desktop opened). */
  approveDevice?(userCode: string, approve: boolean): Promise<void>;
  /** Deletes the account with all its PCs, their history and chat use. Missing where it can't be done (signed out, the demo). */
  deleteAccount?(): Promise<void>;
  /** Everything kept for the account: its PCs, their settings and recorded history. */
  exportData?(): Promise<DataExport>;

  /** Every PC on the account (or just this one when signed out on the desktop). */
  machines(): Promise<PC[]>;
  /** Live view of one PC. Calls back now and on every change; returns a stop function. */
  watch(machineId: string, cb: (pc: PC) => void): () => void;
  /**
   * Desktop and demo: each sensor's lowest, average and highest since Rig opened, and its last five minutes. The same object
   * every time, so a page can subscribe to it. Null for another PC. Missing on the website, which gets no live readings.
   */
  traces?(machineId: string): SensorTraces | null;
  /** Desktop only: what this PC's graphics cards run at under load, by voltage, for undervolting advice. Kept on the PC, so null for another one. */
  cardVolts?(machineId: string): readonly CardVolts[] | null;
  /** Name, color, the date of the last dust clean, and the models picked for parts Windows can't name. */
  rename(machineId: string, patch: Identity): Promise<void>;

  history(machineId: string, range: Range): Promise<HistoryPoint[]>;
  upgrades(machineId: string): Promise<Upgrade[]>;
  /** Parts that could go in the PC, to check against it. Null before Rig has read its parts. Prices are demo data while Shop.demo is true. */
  shop(machineId: string): Promise<Shop | null>;
  games(machineId: string): Promise<Game[]>;
  /**
   * A game's minimum and recommended requirements, read from its store or publisher page. Null when Rig couldn't find
   * them. Needs the server (signed in), except in the demo; missing where it can't be done.
   */
  gameRequirements?(game: string): Promise<GameRequirements | null>;

  changes(machineId: string): Promise<Change[]>;
  /** Fills in the current values so the person sees exactly what will change. */
  preview(machineId: string, steps: Step[]): Promise<DiffRow[]>;
  apply(machineId: string, steps: Step[], meta: ApplyMeta): Promise<Change>;
  undo(machineId: string, changeId: string): Promise<Change>;
  redo(machineId: string, changeId: string): Promise<Change>;

  /**
   * The busiest apps on the PC right now, as its Rig app reads them. Reading them changes nothing, so it needs no approval.
   * Null where they can't be read from here (the website, or another PC), so a screen can say it needs the Rig app on that PC.
   */
  processes(machineId: string): Promise<ProcessUse[] | null>;
  /** Windows crash, driver, hardware, shutdown and disk events from the last 30 days, newest first. */
  events(machineId: string): Promise<PCEvent[]>;
  /** The PC's recordings, newest first. Calls back now and whenever one changes; returns a stop function. */
  watchRecordings(machineId: string, cb: (list: RecordingInfo[]) => void): () => void;
  /** One recording with its readings and events. */
  recording(machineId: string, id: string): Promise<Recording | null>;
  /** Starts a recording. It only collects readings, so it needs no review. On the web it waits for the PC's app to pick it up. */
  startRecording(machineId: string, req: { reason: string; minutes: number; question?: string }): Promise<RecordingInfo>;
  /** Stops a recording early. What it collected so far is kept. */
  stopRecording(machineId: string, id: string): Promise<void>;
  /** Desktop: reads the background recorder again now, after a custom log was approved, paused or turned off. */
  refreshBackground?(): Promise<unknown>;
  /** Desktop and demo: measures what fills each drive again now, in the background. Only for this PC; the storage map shows it while it runs. */
  measureDrives?(machineId: string): Promise<void>;
  /**
   * Desktop and demo: how much the usual safe-to-clear places hold now (temp files, the Recycle Bin, update caches and the
   * like), and when each game in the recorded history last played. Only reads; only for this PC. Missing on the website.
   */
  cleanupSizes?(machineId: string): Promise<CleanupRead>;
  /**
   * Desktop and demo: where the person's own folders are (Downloads, Documents, Pictures, Videos, Music, Desktop) and how
   * much each holds, read by the helper as the person, for the storage map's Make room panel. Only reads; only for this
   * PC. Missing on the website.
   */
  knownFolders?(machineId: string): Promise<KnownFolderRead>;
  /**
   * Desktop and demo: one folder's biggest children, each sized with what's below it, read by the helper's worker as the
   * person, for the storage map's Biggest on this drive. Only reads; only for this PC. Missing on the website.
   */
  spaceFolder?(machineId: string, path: string): Promise<SpaceFolder>;
  /**
   * Desktop and demo: files with the same size and contents in the person's own folders and on other drives, read by the
   * helper's worker as the person. Only reads; only for this PC. Missing on the website.
   */
  duplicates?(machineId: string): Promise<DupeRead>;
  /**
   * Desktop and demo: how far a step that copies files (a folder move) has come while it runs, in bytes, or null when
   * none is copying. Read beside the running step, not through the helper, which is busy with it. Missing on the website.
   */
  stepProgress?(machineId: string): Promise<StepProgress | null>;
  /** Desktop and demo: stops a download that's running, which then keeps nothing. A folder move goes on. Missing on the website. */
  cancelStep?(machineId: string): Promise<void>;
  /**
   * Desktop and demo: Windows Update's list of waiting, hidden and recent updates, read by the helper on its own thread.
   * `start` begins a read ("local": what Windows found at its own last check; "online": asks Microsoft, as Check now does)
   * unless one is running, and answers at once; later calls say whether it's still running and give the last one
   * finished. Only reads; only for this PC. Missing on the website, where the list comes with the safety facts.
   */
  windowsUpdates?(machineId: string, start?: "local" | "online"): Promise<UpdatesCheck>;
  /**
   * Desktop and demo: how Windows starts (UEFI or legacy), the disk it starts from and whether Windows' own check says it
   * can be converted to GPT, and whether the memory test is set for the next restart. From the helper's firmware read, so
   * it only reads; only for this PC. Null from a helper from before it. Missing on the website.
   */
  bootDisk?(machineId: string): Promise<BootDiskRead | null>;
  /**
   * Desktop and demo: whether Windows sends TRIM to SSDs, whether its weekly optimize is on, and when each drive letter
   * was last optimized, for the storage map's drive rows. Only reads, as the person; only for this PC. Missing on the website.
   */
  driveCare?(machineId: string): Promise<DriveCareRead>;
  /** What stops this PC sleeping now, what woke it lately, its wake timers and the devices allowed to wake it. Only in the Rig app on that PC. */
  sleepWake?(machineId: string): Promise<SleepWakeView>;
  /**
   * Desktop and demo: every app running on the PC this moment, grouped the way Task Manager groups it, with what each
   * uses, its windows and whether one isn't responding, for Logs' Right now view. Only reads; only for this PC. Missing
   * on the website.
   */
  runningApps?(machineId: string): Promise<RunningRead>;
  /**
   * Desktop and demo, with runningApps: one process looked at closely, Windows' services, what starts with Windows and what
   * each cost, who is signed in, and what each app used between two moments as Windows counted it (null where Windows keeps
   * no record). They only read. `showApp` brings an app's window to the front, shows its file or its properties, or opens
   * Windows' Run box: it changes nothing. Only for this PC.
   */
  appLook?(machineId: string, pid: number): Promise<AppLook>;
  services?(machineId: string): Promise<PCService[]>;
  startupEntries?(machineId: string): Promise<StartupEntry[]>;
  pcUsers?(machineId: string): Promise<PcUser[]>;
  appsUsed?(machineId: string, from: number, to: number): Promise<AppsUsedRead | null>;
  showApp?(machineId: string, show: AppShow, pid?: number): Promise<void>;
  /**
   * Desktop and demo: where each screen sits, its resolution and the ones it offers, refresh rate, scale and HDR, for the
   * Devices tab's Screens. Read by the helper's worker as the person; only reads; only for this PC. Missing on the website.
   */
  screens?(machineId: string): Promise<ScreensRead>;
  /**
   * Desktop and demo: keep a screen change, by its undo id, so it doesn't go back by itself. `reverted`: the helper had
   * already put it back, since nothing answered in time.
   */
  keepScreenChange?(machineId: string, undoId: string): Promise<"kept" | "reverted" | "unknown">;
  /**
   * Desktop and demo: the keyboards Windows switches between and the keys that switch them, pointer speed and precision,
   * key repeat, pointer and text size. Read by the worker as the person; only reads; only for this PC.
   */
  inputSettings?(machineId: string): Promise<InputRead>;
  /**
   * Desktop and demo: the Windows values the Games page's Ready for games checklist reads (GPU scheduling, DirectX's game
   * settings, Game Bar's recording, the Windows build), with one fixed read-only script as the person. Only for this PC.
   */
  gameReady?(machineId: string): Promise<GameReadyRead>;
  /**
   * The Safety tab's security check-up: Defender and what it found before, what starts by itself and who signed it, the
   * hosts file, browser extensions, and the apps that used the camera and microphone. Only reads. Only in the Rig app on that PC.
   */
  securityCheckup?(machineId: string): Promise<CheckupView>;
  /** Each blue screen's likely driver, read from the crash dumps Windows kept on that PC. Only reads. Only in the Rig app on that PC. */
  crashCauses?(machineId: string): Promise<CrashCausesView>;
  /**
   * "Is it my PC or my internet?": reads the PC's network adapter and Wi-Fi, and pings its router and the internet from
   * the PC itself. Takes a few seconds and only reads. The website answers that it runs from the Rig app on that PC.
   */
  checkNetwork?(machineId: string): Promise<NetworkCheckReply>;
  /** Desktop and demo: what the person says a sudden shutdown was, by when Windows wrote about it (writtenAt), so it's no longer counted; null takes it back. Kept on the PC. */
  explainStop?(machineId: string, at: number, why: StopReason | null): Promise<void>;
  /**
   * "Test my PC": the test running on the PC and the results kept there, newest first. Calls back now and as a test goes;
   * returns a stop function. Calls back with why tests can't run from here instead: on another PC, or a helper too old.
   * Only the desktop app and the demo have it.
   */
  watchTests?(machineId: string, cb: (v: TestView | TestsOff) => void): () => void;
  /** Starts a drive speed test or a load test on this PC. It changes nothing, but works the PC hard for a while, so a screen starts it only when the person presses Start. */
  startTest?(machineId: string, req: TestRequest): Promise<void>;
  /** Stops the running test. What it measured so far is kept. */
  stopTest?(machineId: string): Promise<void>;
  /** What Windows reads of the PC's firmware (Secure Boot, the security chip, virtualization, boot mode, memory speed), for the board's BIOS tab. Only in the Rig app on that PC; null when this Rig can't read it, and it throws when a read failed. */
  firmware?(machineId: string): Promise<FirmwareState | null>;
  /** The devices plugged into the PC, read when My PC's Devices tab opens. Only reads. Only the desktop app and the demo have it. */
  devices?(machineId: string): Promise<DevicesReply>;
  /** The apps winget lists with a newer version, read by the helper's worker as the person, for My PC's Apps and setup tab. Only reads; winget asks its sources, so it can take half a minute. Only the desktop app and the demo have it. */
  appUpdates?(machineId: string): Promise<AppUpdatesReply>;
  /** WSL and its Linux distributions, five Windows features and both PATHs, for the Apps and setup tab. Only reads. Only the desktop app and the demo have it. */
  devSetup?(machineId: string): Promise<DevSetupReply>;
  /**
   * Plays a short chime on one speaker (`render`), or listens to one microphone for half a second and answers only how
   * loud it was (`capture`). Changes nothing and keeps no sound. Only the desktop app and the demo have it.
   */
  soundTest?(machineId: string, flow: SoundFlow, endpoint: string): Promise<SoundTestReply>;
  /**
   * Which driver each device with a maker's driver uses, when Windows set it up with each, and the older versions still in
   * Windows' driver store, for the Devices tab and the graphics card's page. Only reads. Only the desktop app and the demo have it.
   */
  drivers?(machineId: string): Promise<DriversReply>;

  /** The PC's manuals, newest first. */
  manuals(machineId: string): Promise<Manual[]>;
  /** Looks up the maker's manual for a part and adds it, unread. Null when Rig couldn't find one. Needs the server (signed in), except in the demo. */
  findManual?(machineId: string, target: ManualTarget): Promise<Manual | null>;
  /**
   * Adds the manual at an address the person pasted, once Rig's server has checked it's a PDF on the part's maker's own
   * site. Throws with why it can't use the address. Needs the server (signed in), except in the demo.
   */
  addManualLink?(machineId: string, target: ManualTarget, url: string): Promise<Manual>;
  /** Adds a PDF the person picked. Its file stays on this device (the screens keep a copy); read it next with saveManualPages. */
  addManualFile(machineId: string, target: ManualTarget, file: { name: string; bytes: number }): Promise<Manual>;
  /** The PDF of a found manual, downloaded through Rig's server. Throws for an added file (only the device it was added on has it). */
  manualFile(machineId: string, manualId: string): Promise<ArrayBuffer>;
  /** The same PDF when this client has it without a download, else null. Only the demo does: it makes its manuals itself. */
  manualAtHand?(machineId: string, manualId: string): Promise<ArrayBuffer | null>;
  /** Saves the text read from each page and the diagram pages found, so search and the chat can use them. */
  saveManualPages(machineId: string, manualId: string, pages: ManualPage[], diagrams: ManualDiagram[]): Promise<Manual>;
  /** Searches the PC's manuals (or one of them). Best matches first, at most `limit` (default 20). */
  searchManuals(machineId: string, query: string, opts?: { manualId?: string; limit?: number }): Promise<ManualHit[]>;
  /** The saved text of one page, for showing next to the drawn page. Null when it wasn't read. */
  manualPage(machineId: string, manualId: string, page: number): Promise<ManualPage | null>;
  removeManual(machineId: string, manualId: string): Promise<void>;
  /** A board model's layout, read once from its manual for everyone. Needs the server (signed in). */
  boardLayout?(machineId: string, maker: string, model: string): Promise<BoardLayoutReply>;
  /** Has the server read the layout drawing on a page of a found motherboard manual, unless it's read or being read. */
  readBoardLayout?(machineId: string, manualId: string, page: ReadLayoutRequest): Promise<BoardLayoutReply>;
  /**
   * Has the person's AI read a found motherboard manual's spec and slot pages for the facts Upgrades and the part pages
   * quote, each with its page. Null when there's nothing to read or no fact held up; throws when it couldn't read. The
   * screens keep the answer per manual, so a manual is read once on a device.
   */
  manualFacts?(machineId: string, manualId: string): Promise<ManualFacts | null>;

  /** A conversation to open the chat with (the demo's example). */
  conversation?(machineId: string): ChatMessage[];
  /** Where past conversations are kept on this device. The screens keep them in the browser when a client has none. */
  chatStore?: ChatStore;
  /**
   * Desktop and demo: runs reads that only look (a plan's Check step), each checked again first, through the helper as
   * the person. Each answers with what it found or why it couldn't. Missing on the website.
   */
  readPc?(machineId: string, reads: PcRead[]): Promise<PcReadResult[]>;
  /** Desktop and demo: when Windows last started on this PC, in ms, or null when it can't be read. A plan goes on after its restart from this. */
  bootedAt?(machineId: string): Promise<number | null>;
  /** Has the helper read the current state for a command or native step and check it, so its card can show it. Only where changes can be made. */
  previewStep?(machineId: string, step: HelperStep, tainted: boolean): Promise<PreviewReply>;
  /** Reads what every Windows setting on the settings page is now. It only looks. `onPart` gets what is read so far as the read goes. Only where changes can be made. */
  readSettings?(machineId: string, onPart?: (read: SettingsRead) => void): Promise<SettingsRead>;
  /** Runs a step the helper previewed, by the nonce from its preview. Only where changes can be made. */
  applyStep?(machineId: string, nonce: string, meta: ApplyMeta): Promise<ApplyReply>;
  /** Puts a step back, by the id in its undo record. With `force`, even when something else changed those places since. */
  undoStep?(machineId: string, undoId: string, force?: boolean): Promise<UndoReply>;
  /** The protections that are off because of a change made here, after asking the helper which are back on. */
  reverts?(machineId: string): Promise<OpenRevert[]>;
  /**
   * Whether Windows is set to start in Safe Mode at the next restart (`next`, null when Rig can't tell) and whether this
   * start is one (`now`). Null when the helper can't say. Only where changes can be made.
   */
  safeModeState?(machineId: string): Promise<{ next: boolean | null; now: boolean } | null>;
  /** Reads the person's own second choice to keep one of them off, for its own card; applyStep runs it. Only the Changes page's Keep it off button asks. */
  previewKeepOff?(machineId: string, changeId: string): Promise<PreviewReply>;
  /**
   * Reads the person's own choice to open Windows' System Restore window, for its card; applyStep opens it. Only the
   * button under a roll back's steps asks, on the Safety tab or under the chat's steps. Missing on the website.
   */
  previewOpenSystemRestore?(machineId: string): Promise<PreviewReply>;
  /** Ask Rig. History is the conversation so far, newest last. */
  chat(machineId: string, history: ChatMessage[], onEvent: (e: ChatEvent) => void, signal?: AbortSignal): Promise<void>;
  /** Desktop and demo: the person's Look (true) or Not now (false) on a "Look with admin rights" card. */
  answerAdminRead?(askId: string, yes: boolean): void;
  /** Desktop and demo: what Rig watches for on this PC and what it found (watches.ts). */
  watches?(machineId: string): Promise<Watch[]>;
  /** A watch set up from a card, like Check back in 7 days after a change. */
  addWatch?(machineId: string, w: Watch): Promise<Watch>;
  stopWatch?(machineId: string, id: string): Promise<void>;
  /** The person opened what a watch found: it no longer opens its chat. */
  seenWatch?(machineId: string, id: string): Promise<void>;
}
