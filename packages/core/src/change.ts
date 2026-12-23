// A change Rig can make is a list of steps. A step is a fix from the catalog,
// a command, or a native op. A command is a PowerShell change request with a
// script that reads the current state, one that makes the change and, when
// there is one, one that puts it back. A native op is a change PowerShell
// can't make, which the helper's own code makes as the person. Rig works out
// the tier and whether it needs admin rights; the model never sets them. The
// server, the app and the helper all run the same check, and the helper's
// answer is the one shown. Commands and native ops go through the same
// approval in the helper: preview, a nonce, apply, undo.

import { actionInfo, titleFor, validateCall, type ActionCall } from "./actions";
import { checkScript, covers, inspectScript, localFile, placeOf, rulesVersion, ruleWords, textLowersProtection, textNeedsAdmin, textOnNeverList, unpaired, type ScriptUse, type Write } from "./check";
import type { Change } from "./client";
import { driverCleanupRule, driverVersionRule, type DriverCleanupOp, type DriverVersionOp } from "./drivers";
import { diskSetupRule, type DiskSetupOp } from "./diskSetup";
import { driveCareRule, type DriveCareOp } from "./driveCare";
import { netFixRule, type NetFixOp } from "./netFix";
import { appProcessRule, type AppProcessOp } from "./running";
import { canonicalGpu, gpuTitle, GPU_SETTINGS, type GpuOp } from "./gpu";
import { downloadRule, type DownloadOp } from "./download";
import { installerRule, type RunInstallerOp } from "./installer";
import { safeModeRule, type SafeModeOp } from "./safeMode";
import { defenderScanRule, type DefenderScanOp, type CheckupRaw } from "./checkup";
import type { CrashCausesRaw } from "./crashCauses";
import { audioDefaultRule, type AudioDefaultOp } from "./sound";
import { bluetoothForgetRule, type BluetoothForgetOp } from "./deviceActions";
import { printerAdminRule, printerRule, type PrinterAdminOp, type PrinterOp } from "./printers";
import { wakeRule, type SleepWakeRaw, type WakeOp } from "./sleepWake";
import { fileHistoryRule, openWindowsBackupRule, restartToRecoveryRule, type FileHistoryOp, type OpenWindowsBackupOp, type RestartRecoveryOp } from "./backups";
import { appUpdateRule, type AppUpdateOp } from "./appUpdates";
import { folderAccessRule, userPathRule, windowsFeatureRule, wslRule, type FolderAccessOp, type UserPathOp, type WindowsFeatureOp, type WslOp } from "./devSetup";
import { fileEditRule, type FileEditOp } from "./fileEdit";
import { windowsUpdateRule, type WindowsUpdateOp } from "./windowsUpdate";
import { canonicalFirmware, firmwareReasons, firmwareRefused, firmwareRows, firmwareTitle, RESTART_WORDS, type FirmwareOp, type RestartFirmwareOp } from "./firmware";
import type { DiffRow } from "./model";
import { moveFolderRule, type MoveFolderOp } from "./moveFolders";
import { canonicalConvertToGpt, GPT_WORDS, gptRows, type ConvertToGptOp } from "./bootDisk";
import { canonicalMemoryTest, MEMORY_TEST_WORDS, memoryTestRows, type MemoryTestOp } from "./memoryTest";
import { canonicalRestart, RESTART_PC_WORDS, restartRows, type RestartOp } from "./restart";
import { protectionKeepRule, protectionRule, type ProtectionKeepOp, type ProtectionOp, type RevertNote, type RevertsReply } from "./protection";
import rulesJson from "./rules/commands.json";
import { lookTakes, screenWords, type ScreenLook, type ScreenLookReply } from "./screen";
import { openSystemRestoreRule, restorePointRule, type OpenSystemRestoreOp, type RestorePointOp } from "./restorePoints";
import { recipeCommand, type RecipeStep } from "./shorthand";
import { displayRule, type DisplayOp } from "./screens";
import { inputRule, type InputOp } from "./inputSettings";
import { directxRule, type DirectxOp } from "./gameReady";
import { cleanupRule, recycleRule, type CleanupOp, type RecycleOp } from "./clearSpace";

/** 0 read, 1 reversible fix, 2 general or disruptive, 3 no undo or lowers a protection. Never is a refusal, not a tier. */
export type Tier = 0 | 1 | 2 | 3;

export type Step =
  | { kind: "fix"; call: ActionCall }
  | { kind: "command"; cmd: Command }
  | { kind: "native"; op: NativeOp }
  | RecipeStep;
export type FixStep = Extract<Step, { kind: "fix" }>;
export type CommandStep = Extract<Step, { kind: "command" }>;
export type NativeStep = Extract<Step, { kind: "native" }>;
/** The steps the helper previews, approves and undoes by nonce. Fixes go through the catalog's own call; a recipe reaches the helper as the command it compiles to. */
export type HelperStep = CommandStep | NativeStep;

/** The step the helper runs for this one: a recipe's command, or the step itself. */
export function helperStep(step: HelperStep | RecipeStep): HelperStep | string {
  if (step.kind !== "recipe") return step;
  const cmd = recipeCommand(step);
  return typeof cmd === "string" ? cmd : { kind: "command", cmd };
}

/**
 * A change the helper's own code makes: as the person and never elevated, or, for the few ops whose rule says `admin`,
 * in the helper itself after Windows' permission prompt (firmware, the protection ops, and setting up an empty drive). A new op is one member here, one entry in `nativeOps`, and one
 * class in the helper (NativeSteps.cs).
 */
export type NativeOp = SelftestOp | GpuOp | FileEditOp | ScreenOp | FirmwareOp | RestartFirmwareOp | ProtectionOp | ProtectionKeepOp | ClearTempOp | MoveFolderOp | WindowsUpdateOp | DriverVersionOp | DriverCleanupOp | DiskSetupOp | MemoryTestOp | ConvertToGptOp | RestorePointOp | OpenSystemRestoreOp | DriveCareOp | DownloadOp | RunInstallerOp | SafeModeOp | DefenderScanOp | DisplayOp | InputOp | DirectxOp | AudioDefaultOp | BluetoothForgetOp | PrinterOp | PrinterAdminOp | CleanupOp | RecycleOp | WakeOp | FileHistoryOp | OpenWindowsBackupOp | RestartRecoveryOp | NetFixOp | RestartOp | AppProcessOp | AppUpdateOp | WslOp | WindowsFeatureOp | UserPathOp | FolderAccessOp;

/**
 * Deletes the files in the person's own temp folder that haven't changed since before yesterday, as the person and never
 * elevated, skipping files in use and never following links (helper/RigHelper/ClearTemp.cs). Deleted files don't come
 * back, so it has no undo. The op carries nothing: where and which files are the helper's own rule.
 */
export interface ClearTempOp {
  name: "clearTemp";
}

/** The words for clearing temp files, the same on the card, in the changes log and in Ask. */
export const CLEAR_TEMP_WORDS = {
  does: "Deletes the files in your temp folder that haven't changed since before yesterday. Files in use stay.",
  tier: "Deletes files, and Rig can't bring them back.",
  title: "Cleared your temp files",
  place: "Your temp files",
  after: "Deleted",
} as const;

/**
 * Sets one control in an app's window to a value the control offered when Rig looked. The helper kept the walk, the app
 * and the value it read under `lookId`; nothing here says where to press.
 */
export interface ScreenOp {
  name: "screen";
  /** The id `screen.look` answered with. */
  lookId: string;
  /** One of the look's options, or a number in its range written as text. */
  to: string;
  /** Claude's one sentence, shown labelled as Claude's. */
  does: string;
}

/** The helper's self-test op: sets a value under HKCU\Software\RigSelftest. The helper knows it only inside --selftest. */
export interface SelftestOp {
  name: "selftest";
  value: string;
  /** Also writes a Run value, which the helper must catch and put back. */
  run?: true;
}

/** What Rig's own code says about one kind of native op. Nothing here comes from the model. */
export interface NativeRule<O extends NativeOp> {
  /** The op as the helper stores and fingerprints it, with anything Rig doesn't know dropped, or what is wrong with it in plain words. */
  canonical(raw: Record<string, unknown>): O | string;
  tier(op: O): Tier;
  /** It runs in the helper with admin rights, behind Windows' permission prompt, because Windows allows it no other way. */
  admin?: true;
  /** Why this tier. */
  reasons(op: O): string[];
  /** A short past-tense title for the changes log. */
  title(op: O): string;
  /** Why this op is refused in this chat, when it is. */
  refusal?(op: O, ctx: CheckContext): { why: Refusal; refused: string } | undefined;
  /** The places it changes that Rig snapshots and puts back itself, held to the never list. The helper's check gives the same. */
  touches?(op: O): Touch[];
  /** The never-list words that fit the op beyond its touches, or null. The helper's check gives the same. */
  never?(op: O): string | null;
  /** Rows for the card and the changes log: with the state the helper read before and after, once it has. */
  rows?(op: O, before?: string, after?: string): DiffRow[];
}

const LOOK_ID = /^[0-9a-f]{32}$/;
const LINE = /^[\x20-\x7e]{1,80}$/;

export const nativeOps: { [N in NativeOp["name"]]: NativeRule<Extract<NativeOp, { name: N }>> } = {
  selftest: {
    canonical: (raw) =>
      typeof raw.value !== "string" || raw.value.length === 0 || raw.value.length > 64 ? "The self-test op needs a short value." : { name: "selftest", value: raw.value, ...(raw.run === true ? { run: true as const } : {}) },
    tier: () => 2,
    reasons: () => ["Rig's own self-test change."],
    title: () => "Ran Rig's self-test change",
  },
  gpu: {
    canonical: canonicalGpu,
    tier: (op) => GPU_SETTINGS[op.setting].tier,
    reasons: () => ["A graphics driver setting from Rig's own list. Rig notes how it was and puts it back exactly on undo."],
    title: gpuTitle,
  },
  fileEdit: fileEditRule,
  screen: {
    canonical: (raw) =>
      typeof raw.lookId !== "string" || !LOOK_ID.test(raw.lookId) || typeof raw.to !== "string" || !LINE.test(raw.to) || typeof raw.does !== "string" || !raw.does.trim() || raw.does.length > 500
        ? screenWords("op")
        : { name: "screen", lookId: raw.lookId, to: raw.to, does: raw.does },
    tier: () => 3,
    reasons: () => [screenWords("tier")],
    title: (op) => op.does.trim().replace(/\.$/, ""),
    refusal: (op, ctx) => {
      const look = ctx.looks?.find((l) => l.lookId === op.lookId);
      if (!look) return { why: "refused", refused: screenWords("unknown-look") };
      if (!lookTakes(look, op.to)) return { why: "refused", refused: screenWords("not-offered") };
      // The look's own text is outside content unless it was clean, whatever else the chat has read.
      return look.clean ? undefined : { why: "tainted", refused: screenWords("unclean") };
    },
    // The helper reads the control as one line, "Name: value"; a walk the person stopped says so in place of the value after.
    rows: (op, before, after) => {
      const [name, was] = lineParts(before);
      return [[name ?? "Setting", was ?? before ?? "As it is now", after === undefined ? op.to : lineParts(after)[1] ?? after]];
    },
  },
  firmware: {
    canonical: canonicalFirmware,
    tier: () => 3,
    admin: true,
    reasons: firmwareReasons,
    title: firmwareTitle,
    never: firmwareRefused,
    rows: firmwareRows,
  },
  restartToFirmware: {
    canonical: () => ({ name: "restartToFirmware" }),
    tier: () => 3,
    admin: true,
    reasons: () => [RESTART_WORDS.tier],
    title: () => RESTART_WORDS.title,
    rows: () => [RESTART_WORDS.row],
  },
  memoryTest: {
    canonical: canonicalMemoryTest,
    tier: () => 3,
    admin: true,
    reasons: () => [MEMORY_TEST_WORDS.tier],
    title: (op) => MEMORY_TEST_WORDS.title[op.when],
    rows: memoryTestRows,
  },
  restart: {
    canonical: canonicalRestart,
    tier: () => 3,
    admin: true,
    reasons: () => [RESTART_PC_WORDS.tier],
    title: () => RESTART_PC_WORDS.title,
    rows: restartRows,
  },
  convertToGpt: {
    canonical: canonicalConvertToGpt,
    tier: () => 3,
    admin: true,
    reasons: () => [GPT_WORDS.tier],
    title: () => GPT_WORDS.title,
    rows: gptRows,
  },
  protection: protectionRule,
  protectionKeep: protectionKeepRule,
  clearTemp: {
    canonical: () => ({ name: "clearTemp" }),
    tier: () => 3,
    reasons: () => [CLEAR_TEMP_WORDS.tier],
    title: () => CLEAR_TEMP_WORDS.title,
    rows: (_op, before, after) => [[CLEAR_TEMP_WORDS.place, before?.trim() || "As it is now", after?.trim() || CLEAR_TEMP_WORDS.after]],
  },
  moveKnownFolder: moveFolderRule,
  windowsUpdate: windowsUpdateRule,
  driverVersion: driverVersionRule,
  driverCleanup: driverCleanupRule,
  diskSetup: diskSetupRule,
  restorePoint: restorePointRule,
  openSystemRestore: openSystemRestoreRule,
  driveCare: driveCareRule,
  netFix: netFixRule,
  download: downloadRule,
  runInstaller: installerRule,
  safeMode: safeModeRule,
  defenderScan: defenderScanRule,
  display: displayRule,
  input: inputRule,
  directx: directxRule,
  audioDefault: audioDefaultRule,
  bluetoothForget: bluetoothForgetRule,
  printer: printerRule,
  printerAdmin: printerAdminRule,
  cleanup: cleanupRule,
  recycle: recycleRule,
  wake: wakeRule,
  fileHistory: fileHistoryRule,
  openWindowsBackup: openWindowsBackupRule,
  restartToRecovery: restartToRecoveryRule,
  appProcess: appProcessRule,
  appUpdate: appUpdateRule,
  wsl: wslRule,
  windowsFeature: windowsFeatureRule,
  userPath: userPathRule,
  folderAccess: folderAccessRule,
};

/** The control's name and value from the helper's one-line read of it, when it is one. */
function lineParts(line: string | undefined): [string, string] | [] {
  const at = line?.indexOf(": ") ?? -1;
  return line && at > 0 ? [line.slice(0, at), line.slice(at + 2)] : [];
}

const nativeRule = (name: unknown): NativeRule<NativeOp> | undefined =>
  typeof name === "string" && Object.hasOwn(nativeOps, name) ? (nativeOps[name as NativeOp["name"]] as NativeRule<NativeOp>) : undefined;

/** A native op's rows for the card and the changes log, or null when its kind has none of its own. */
export function nativeRows(raw: NativeOp, before?: string, after?: string): DiffRow[] | null {
  const op = canonicalNative(raw);
  return typeof op === "string" ? null : nativeRule(op.name)!.rows?.(op, before, after) ?? null;
}

/** The native op as the helper stores and checks it, or what is wrong with it. */
export function canonicalNative(raw: unknown): NativeOp | string {
  const rule = raw && typeof raw === "object" ? nativeRule((raw as { name?: unknown }).name) : undefined;
  return rule ? rule.canonical(raw as Record<string, unknown>) : "This isn't a kind of change Rig makes.";
}

export const fixSteps = (calls: ActionCall[]): FixStep[] => calls.map((call) => ({ kind: "fix", call }));

export interface Command {
  /** Claude's one sentence, shown labelled as Claude's. */
  does: string;
  /** PowerShell that prints the current state. Must check as tier 0; runs as the person, not elevated. */
  read: string;
  /** PowerShell that makes the change. */
  run: string;
  /** PowerShell that puts it back, when one exists. Checked like `run`. Null reads as absent. */
  undo?: string | null;
  /** What it expects to change. Drives the snapshot. */
  touches: Touch[];
}

/**
 * Registry keys, files and services are snapshotted. The rest aren't, so they need an undo script or the step is tier 3.
 * A registry key may come as HKCU\, HKCU:\, HKEY_CURRENT_USER\ (or the same for HKLM); Rig stores it as HKCU\ or HKLM\.
 */
export type Touch =
  | { kind: "registry"; key: string; value?: string }
  | { kind: "file"; path: string }
  | { kind: "service"; name: string }
  | { kind: "task" | "firewall" | "other"; name: string }
  /** A device by its instance id. Rig reads whether it's on or off, and keeps no copy: the undo script turns it back. */
  | { kind: "device"; name: string };

/** One command Rig found in a script, in plain words for the card, and which of the step's scripts it is in. */
export interface FoundCommand { name: string; says: string; tier: Tier; script: ScriptUse }

/** `never`: one of Rig's hard blocks. `refused`: something Rig can't check. `notRead`: a read script that does more than look. `tainted`: a screen step from a look that held outside text. */
export type Refusal = "never" | "refused" | "notRead" | "tainted";

export interface Refused {
  status: "refused";
  why: Refusal;
  /** Plain words for the person: what was refused and why. */
  refused: string;
  commands: FoundCommand[];
  rulesVersion: number;
}

export interface Allowed {
  status: "allowed";
  tier: Tier;
  /** Runs elevated through the helper. */
  admin: boolean;
  commands: FoundCommand[];
  /** Why this tier. */
  reasons: string[];
  rulesVersion: number;
}

export type Verdict = Refused | Allowed;

export interface CheckContext {
  /** The conversation has read free text from outside (web, manuals, recordings, script output). */
  tainted: boolean;
  /** The looks the helper answered in this chat (`screen.look`). A screen step is checked against the one it names. */
  looks?: ScreenLook[];
  /** The step comes from a button the person pressed in the Rig app, not from Claude. Only the app's own code sets it. */
  byPerson?: boolean;
}

/** Why a red card in a chat that has read outside text asks for its typed word, as one of the card's reasons. */
export const taintedReason = `${ruleWords("tainted")}.`;

/** Programs that run only as the person, never with admin rights (`person` in the rules). */
const asPerson = new Set((rulesJson.commands as unknown as { name: string; person?: boolean }[]).filter((e) => e.person).map((e) => e.name.toLowerCase()));

const refuse = (refused: string, why: Refusal = "refused", commands: FoundCommand[] = []): Refused => ({ status: "refused", why, refused, commands, rulesVersion });
const snapshotted = (t: Touch) => t.kind === "registry" || t.kind === "file" || t.kind === "service";
const wild = (text: string) => /[*?[]/.test(text);

/** A touch as Rig stores it, or null when Rig can't use it. */
function touchOf(t: unknown): Touch | null {
  if (!t || typeof t !== "object") return null;
  const x = t as Record<string, unknown>;
  const text = x.kind === "registry" ? x.key : x.kind === "file" ? x.path : x.name;
  if (typeof text !== "string" || !text.trim() || text.includes("\\\\") || text.startsWith("//") || wild(text)) return null;
  switch (x.kind) {
    case "registry": {
      if (x.value !== undefined && (typeof x.value !== "string" || wild(x.value))) return null;
      const m = /^(?:registry::)?(hkey_current_user|hkcu|hkey_local_machine|hklm)(?::\\|:$|\\|$)(.*)$/i.exec(text);
      if (!m || !m[2].replace(/\\+$/, "")) return null;
      const key = `${/^(hkey_current_user|hkcu)$/i.test(m[1]) ? "HKCU" : "HKLM"}\\${m[2].replace(/\\+$/, "")}`;
      return typeof x.value === "string" ? { kind: "registry", key, value: x.value } : { kind: "registry", key };
    }
    case "file": return localFile(text) ? { kind: "file", path: text } : null;
    case "service": case "task": case "firewall": case "other": case "device": return { kind: x.kind, name: text };
    default: return null;
  }
}

/** The command as the helper stores and checks it, or what is wrong with it. `undo: null` reads as absent, and registry keys are written HKCU\ or HKLM\. */
export function canonicalCommand(raw: unknown): Command | string {
  const cmd = raw as Partial<Command> | null;
  const undo = cmd?.undo ?? undefined;
  if (!cmd || typeof cmd !== "object" || typeof cmd.does !== "string" || !cmd.does.trim() || typeof cmd.read !== "string" || typeof cmd.run !== "string" || !Array.isArray(cmd.touches) || (undo !== undefined && typeof undo !== "string")) {
    return "This change request is missing a part: it needs a sentence, a read script, a change script and a list of what it changes.";
  }
  const touches = cmd.touches.map(touchOf);
  if (touches.includes(null)) return `${ruleWords("touch")}.`;
  return { does: cmd.does, read: cmd.read, run: cmd.run, ...(undo === undefined ? {} : { undo }), touches: touches as Touch[] };
}

export const touchText = (t: Touch) => (t.kind === "registry" ? `${t.key}\\${t.value ?? ""}` : t.kind === "file" ? t.path : t.name);
/** Where a snapshotted touch is, compared the way writes are. */
const touchPlace = (t: Touch) => (t.kind === "registry" ? placeOf(t.key) : t.kind === "file" ? placeOf(t.path) : t.kind === "service" ? placeOf(t.name) : "");
const touchKind = (t: Touch): Write["kind"] => (t.kind === "service" ? "service" : "path");
/** Whether one of a script's writes reaches a snapshotted touch. */
const writesTo = (writes: Write[], t: Touch) => writes.some((w) => w.kind === touchKind(t) && w.places.some((p) => covers(touchPlace(t), p) || covers(p, touchPlace(t))));

/**
 * The snapshotted touches the change script writes to: the only ones Rig's copy can put back. A listed place it doesn't
 * write to, like a driver's .inf that Rig keeps a copy of to check it isn't swapped, has nothing for undo to put back.
 */
export function writtenTouches(cmd: Command): Touch[] {
  const held = cmd.touches.filter(snapshotted);
  if (!held.length) return [];
  const { writes } = inspectScript(cmd.run, "run");
  return held.filter((t) => writesTo(writes, t));
}

/** The verdict on one step. Refusals say in plain words what was refused. */
export function checkStep(step: Step, ctx: CheckContext = { tainted: false }): Verdict {
  switch (step.kind) {
    case "fix": {
      const bad = validateCall(step.call);
      if (bad) return refuse(`This isn't one of Rig's fixes: ${bad}.`);
      return { status: "allowed", tier: actionInfo(step.call.kind).tier, admin: false, commands: [], reasons: ["One of Rig's own fixes, which stores its own undo."], rulesVersion };
    }
    case "command": return checkCommand(step.cmd, ctx);
    case "recipe": {
      const cmd = recipeCommand(step);
      if (typeof cmd === "string") return refuse(`${cmd}.`);
      const v = checkCommand(cmd, ctx);
      return v.status === "allowed" ? { ...v, reasons: ["One of Rig's own recipes, not a command Claude wrote.", ...v.reasons] } : v;
    }
    case "native": {
      const op = canonicalNative(step.op);
      if (typeof op === "string") return refuse(op);
      const rule = nativeRule(op.name)!;
      const no = rule.refusal?.(op, ctx);
      if (no) return refuse(no.refused, no.why);
      // The op's own never list goes first, so the card says why in that kind's own words.
      const own = rule.never?.(op);
      if (own) return refuse(`${own}.`, "never");
      const touches = rule.touches?.(op) ?? [];
      for (const t of touches) {
        const never = textOnNeverList(touchText(t), "run");
        if (never) return refuse(`${never}.`, "never");
      }
      let tier = rule.tier(op);
      const reasons = rule.reasons(op);
      const lowers = touches.map((t) => textLowersProtection(touchText(t))).find((x) => x);
      if (lowers) {
        tier = 3;
        reasons.push(`${lowers}.`);
      }
      // After outside text a red card isn't refused: its typed word is the check, and the card says why it asks.
      if (tier === 3 && ctx.tainted) reasons.push(taintedReason);
      // The helper's worker makes it with the person's own rights, unless Windows allows it only with admin rights.
      return { status: "allowed", tier, admin: rule.admin === true, commands: [], reasons, rulesVersion };
    }
  }
}

function checkCommand(raw: Command, ctx: CheckContext): Verdict {
  const cmd = canonicalCommand(raw);
  if (typeof cmd === "string") return refuse(cmd);
  // What it says it touches is held to the never list first, so a script that hides the place can't get past it.
  for (const t of cmd.touches) {
    const never = textOnNeverList(touchText(t), "run");
    if (never) return refuse(`${never}.`, "never");
  }
  const run = inspectScript(cmd.run, "run");
  const undo = typeof cmd.undo === "string" ? inspectScript(cmd.undo, "undo") : null;
  const parts: [string, Verdict][] = [["The read script", checkScript(cmd.read, "read")], ["The change script", run.verdict]];
  if (undo) parts.push(["The undo script", undo.verdict]);
  const commands = parts.flatMap(([, v]) => v.commands);
  const stopped = parts.find(([, v]) => v.status === "refused" && v.why === "never") ?? parts.find(([, v]) => v.status === "refused");
  if (stopped && stopped[1].status === "refused") return refuse(`${stopped[0]} was refused. ${stopped[1].refused}`, stopped[1].why, commands);

  const allowed = parts.map(([, v]) => v as Allowed);
  let tier = Math.max(...allowed.map((v) => v.tier)) as Tier;
  const reasons = allowed.flatMap((v) => v.reasons);
  const lowers = cmd.touches.map((t) => textLowersProtection(touchText(t))).find((x) => x);
  if (lowers) {
    tier = 3;
    reasons.push(`${lowers}.`);
  }
  if (undo && unpaired(undo.undoes, run.uses).length) {
    tier = 3;
    reasons.push(`${ruleWords("unpaired-undo")}.`);
  }
  // A write is covered when a snapshotted touch holds every place it writes; a touch is used when some write reaches it.
  const held = cmd.touches.filter(snapshotted);
  const covered = (w: Write) => w.kind !== "none" && w.places.length > 0 && w.places.every((p) => held.some((t) => touchKind(t) === w.kind && covers(touchPlace(t), p)));
  // The touch's own text is Claude's, so the reason counts the unused ones instead of naming them.
  const unused = held.filter((t) => !writesTo(run.writes, t)).length;
  if (unused) reasons.push(`${ruleWords("unused-touch")} ${unused === 1 ? "one of them" : `${unused} of them`}.`);
  if (typeof cmd.undo !== "string" && (cmd.touches.length === 0 || held.length < cmd.touches.length || !run.writes.every(covered))) {
    tier = 3;
    reasons.push(`${ruleWords("no-undo")}.`);
  }
  if (tier === 3 && ctx.tainted) reasons.push(taintedReason);
  const admin = allowed.some((v) => v.admin) || cmd.touches.some((t) => t.kind === "service") || cmd.touches.map(touchText).some(textNeedsAdmin);
  // A command Rig doesn't know runs only as the person too, whatever else the step holds.
  if (admin && (run.person || undo?.person || commands.some((c) => asPerson.has(c.name.toLowerCase())))) return refuse(`${ruleWords("as-person")}.`, "refused", commands);
  return { status: "allowed", tier, admin, commands, reasons, rulesVersion };
}

/** The commands.json rows by folded name: the only command names a shape may hold. */
const rowNames = new Map((rulesJson.commands as unknown as { name: string }[]).map((e) => [e.name.toLowerCase(), e.name]));

/**
 * What Rig counts of one general command proposal, to see which recipe to add next: the rows of Rig's command list its
 * change script uses (any other command is "other"), the kinds of place it touches, and the verdict. Only words from
 * Rig's own lists, so nothing Claude wrote and nothing about the PC or the person. `cmd` null: it couldn't be read.
 */
export function commandShape(cmd: Command | null, v: Verdict | null): string {
  const runs = [...new Set((v?.commands ?? []).filter((c) => c.script === "run").map((c) => rowNames.get(c.name.toLowerCase()) ?? "other"))].sort();
  const kinds = [...new Set((cmd?.touches ?? []).map((t) => t.kind))].sort();
  const verdict = !cmd || !v ? "unreadable" : v.status === "allowed" ? `tier ${v.tier}` : `refused ${v.why}`;
  return `runs ${runs.join(" ") || "-"}; touches ${kinds.join(" ") || "-"}; ${verdict}`;
}

/** A card takes the tier of its riskiest step. One refused step refuses the card. */
export function cardTier(steps: Step[], ctx: CheckContext = { tainted: false }): Tier | "refused" {
  let tier: Tier = 0;
  for (const s of steps) {
    const v = checkStep(s, ctx);
    if (v.status === "refused") return "refused";
    if (v.tier > tier) tier = v.tier;
  }
  return tier;
}

/** A short past-tense title for the changes log. */
export function stepsTitle(steps: Step[]): string {
  const calls = steps.flatMap((s) => (s.kind === "fix" ? [s.call] : []));
  if (calls.length === steps.length) return titleFor(calls);
  if (steps.length !== 1) return `${steps.length} changes`;
  const [step] = steps;
  switch (step.kind) {
    case "fix": return titleFor([step.call]);
    case "command": return step.cmd.does.trim().replace(/\.$/, "");
    case "recipe": {
      const cmd = recipeCommand(step);
      return typeof cmd === "string" ? "1 change" : cmd.does.trim().replace(/\.$/, "");
    }
    case "native": {
      const op = canonicalNative(step.op);
      return typeof op === "string" ? "1 change" : nativeRule(op.name)!.title(op);
    }
  }
}

/** Past-tense verbs Rig's own titles start with, and how a question asks for them. */
const NOT_VERB = new Set(["Windows", "Settings", "Updates", "Drivers", "Apps", "Files", "Fans", "Games"]);
const ASK_VERB: Record<string, string> = { Turned: "Turn", Changed: "Change", Capped: "Cap", Removed: "Remove", Kept: "Keep", Ran: "Run", Restarted: "Restart", Converted: "Convert", Set: "Set", Let: "Let", Cleared: "Clear", Installed: "Install", Updated: "Update", Downloaded: "Download", Stopped: "Stop", Started: "Start", Made: "Make", Opened: "Open" };

/**
 * A change's title as the question before it's made: "Turned off 5 startup apps" asks "Turn off 5 startup apps". Titles
 * that start "Shows…" or "Turns…" (a command's own words) ask "Show…" and "Turn…". Anything else stays as it is.
 */
export function askTitle(title: string): string {
  const [first = "", ...rest] = title.split(" ");
  const tail = rest.length ? ` ${rest.join(" ")}` : "";
  if (ASK_VERB[first]) return ASK_VERB[first] + tail;
  if (NOT_VERB.has(first)) return title;
  if (/^[A-Z][a-z]+(ches|shes|sses|xes)$/.test(first)) return first.slice(0, -2) + tail;
  if (/^[A-Z][a-z]+[^su]s$/.test(first)) return first.slice(0, -1) + tail;
  return title;
}

/** The step as the helper stores and checks it, or what is wrong with it. */
export function canonicalStep(step: HelperStep): HelperStep | string {
  switch (step.kind) {
    case "command": {
      const cmd = canonicalCommand(step.cmd);
      return typeof cmd === "string" ? cmd : { kind: "command", cmd };
    }
    case "native": {
      const op = canonicalNative(step.op);
      return typeof op === "string" ? op : { kind: "native", op };
    }
  }
}

// The change log.

export interface VerifyResult {
  /** What `read` printed before and after. */
  before: string;
  after: string;
}

export interface RestorePoint { seq: number; name: string; /** ISO time. */ at: string }

export interface FixUndo { kind: "fix"; call: ActionCall }
/** What the helper keeps for a step it applied, in its admin-only folder. */
interface KeptUndo {
  /** The helper's id for the step, its snapshot and what puts it back. */
  id: string;
  restorePoint?: RestorePoint;
  /** Things that changed outside `touches`. They have no snapshot. */
  outside: string[];
  /** Hash of the state right after the change, so undo can tell whether something else changed it since. */
  fingerprint: string;
}
export interface CommandUndo extends KeptUndo {
  kind: "command";
  /** The undo script's text, to show. The helper runs its own stored copy after it restores the snapshot. */
  script?: string;
}
/** The op's own way back was approved with the step; the helper keeps what it needs for it. */
export interface NativeUndo extends KeptUndo { kind: "native" }
export type HelperUndo = CommandUndo | NativeUndo;
export type UndoRecord = FixUndo | HelperUndo;

export type AppliedStep =
  /** `unverified`: what the helper saw when it read the fix back and the change wasn't there, in plain words. */
  | { step: FixStep; undo: FixUndo; rows: DiffRow[]; unverified?: string }
  | { step: CommandStep; undo: CommandUndo; rows: DiffRow[]; verify?: VerifyResult }
  /** `revert`: a protection turned off for a while, and when it comes back on. */
  | { step: NativeStep; undo: NativeUndo; rows: DiffRow[]; verify?: VerifyResult; revert?: RevertNote };

/** A helper step as the changes log keeps it once applied: the undo record is filed under the step's own kind. */
export function appliedHelperStep(step: HelperStep, undo: HelperUndo, rows: DiffRow[], verify: VerifyResult, revert?: RevertNote): AppliedStep {
  switch (step.kind) {
    case "command": return { step, undo: { ...undo, kind: "command" }, rows, verify };
    case "native": return { step, undo: { ...undo, kind: "native" }, rows, verify, ...(revert ? { revert } : {}) };
  }
}

/** How a change's steps were stored before general commands. */
export interface AppliedCall { call: ActionCall; undo: ActionCall; row: DiffRow }

export const appliedStepOf = (a: AppliedCall): AppliedStep => ({ step: { kind: "fix", call: a.call }, undo: { kind: "fix", call: a.undo }, rows: [a.row] });

/** A change as stored, by this version or by one from before steps and tiers. */
export type StoredChange = Omit<Change, "applied" | "tier"> & { applied: (AppliedStep | AppliedCall)[]; tier?: Tier };

/** Reads a stored change. Changes from before tiers were all catalog fixes, which are tier 1. */
export function changeOf(c: StoredChange): Change {
  return { ...c, tier: c.tier ?? 1, applied: (c.applied ?? []).map((a) => ("step" in a ? a : appliedStepOf(a))) };
}

// The helper's side: four calls over the pipe. The helper owns approval:
// preview stores the step and its verdict under a nonce that works once
// and expires, and apply takes only the nonce and checks again.

/** The current value of one touch as the helper read it. Null means it isn't there. */
export interface TouchValue { touch: Touch; value: string | null }
export interface TouchChange { touch: Touch; before: string | null; after: string | null }

/** The fixed places the helper compares before and after every run. A hit is a never-list write. */
export type Sentinel =
  | "services" | "run" | "ifeo" | "winlogon" | "defenderExclusions" | "localUsers" | "administrators"
  | "rdp" | "winrm" | "rootCertificates" | "hosts" | "proxy" | "scheduledTasks" | "bcd";
export interface SentinelHit { sentinel: Sentinel; before: string; after: string }

export interface RunResult {
  /** What `read` printed before and after; for a native op, the state it changes as the helper's worker read it. */
  before: string;
  after: string;
  touches: TouchChange[];
  /** What `run` printed. Free text from the PC: it counts as outside content. */
  output: string;
  /** What else changed, when the helper could tell. */
  alsoChanged: string[];
  /** A screen step that stopped part way, by the Stop bar or the app: the control may be half set, wasn't read back, `after` says why, and undo is offered. */
  stopped?: true;
  /** A protection turned off for a while: the ledger's id for it and when Rig's service turns it back on (ISO time). */
  revert?: { id: string; dueAt: string };
  /**
   * A screen change (`display`): it stays only if the person chooses Keep within `seconds`, else the card goes back, and
   * the helper puts it back itself a little after that when the app never answers. `id` is the change's undo id, `at`
   * when it was made (ms since 1970), so a card drawn again later doesn't count down again.
   */
  keep?: { id: string; seconds: number; at: number };
}

/** A run's touches as rows for the changes log: what, before, after. */
/** The changes log's rows for a step the helper ran: a native op's own, when it has them, else each touch before and after. */
export const runRows = (r: RunResult, step?: HelperStep): DiffRow[] =>
  (step?.kind === "native" ? nativeRows(step.op, r.before, r.after) : null) ?? r.touches.map((t) => [t.touch.kind === "registry" ? `${t.touch.key}${t.touch.value ? `\\${t.touch.value}` : ""}` : t.touch.kind === "file" ? t.touch.path : t.touch.name, t.before ?? "Not there", t.after ?? "Not there"]);

export type PreviewReply =
  | { outcome: "refused"; verdict: Refused }
  | {
      outcome: "ready";
      nonce: string;
      /** ISO time. */
      expiresAt: string;
      verdict: Allowed;
      /** What `read` printed now; for a native op, the state it changes as the helper's worker read it. */
      read: string;
      touches: TouchValue[];
      /** The fingerprint of the step the helper stored. The app shows the card only when its own stepHash agrees. */
      hash?: string;
    };

export type ApplyReply =
  /** The nonce is unknown, used or too old. Preview again. */
  | { outcome: "expired" }
  /** The check at apply time no longer passes. Nothing ran. */
  | { outcome: "refused"; verdict: Refused }
  /** This PC has had its daily number of tier 2 and 3 changes. Nothing ran. */
  | { outcome: "limit"; /** ISO time when the next one is allowed. */ until: string }
  /** The person said no at Windows' permission prompt. Nothing ran. */
  | { outcome: "declined" }
  | { outcome: "applied"; result: RunResult; undo: HelperUndo }
  /** It ran, then the helper put everything back: a never-list write (`sentinels`) or a failure (`error`). Nothing to undo. */
  | { outcome: "rolledBack"; result: RunResult; sentinels: SentinelHit[]; error?: string; left?: string[] };

export type UndoReply =
  | { outcome: "undone"; /** What `read` printed after. */ printed: string; /** What it couldn't put back. */ left: string[] }
  /** Something else changed these places since the change, so undo would overwrite that. Nothing ran; undo again with `force` to put them back anyway. */
  | { outcome: "drifted"; changed: string[] }
  | { outcome: "unknown" }
  | { outcome: "failed"; error: string; /** The last resort, named for the person. */ restorePoint?: RestorePoint };

/** What an approval behind Windows' prompt is of: every part of the command, each with its length in front. The helper works out the same fingerprint from the command it stored and approves only when the two match. */
export async function commandHash(cmd: Command): Promise<string> {
  const parts = ["rig-command-1", cmd.does, cmd.read, cmd.run, cmd.undo === undefined ? "-" : `+${cmd.undo}`];
  for (const t of cmd.touches) {
    parts.push(t.kind, t.kind === "registry" ? t.key : t.kind === "file" ? t.path : t.name, t.kind === "registry" && t.value !== undefined ? `+${t.value}` : "-");
  }
  return sha256(parts.map((p) => `${p.length}:${p}`).join("\n"));
}

async function sha256(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(d, (x) => x.toString(16).padStart(2, "0")).join("");
}

/**
 * A value written so that no two values share a text: every string and list with its length in front, object keys in
 * order. Only whole numbers, because the app and the helper don't write fractions the same way; an op that needs one
 * carries it as text.
 */
function encoded(v: unknown): string {
  if (v === null) return "z";
  if (typeof v === "string") return `s${v.length}:${v}`;
  if (typeof v === "boolean") return v ? "t" : "f";
  if (typeof v === "number") {
    if (!Number.isSafeInteger(v)) throw new Error("A step can only hold whole numbers.");
    return `n${v};`;
  }
  if (Array.isArray(v)) return `a${v.length}[${v.map(encoded).join("")}]`;
  if (typeof v === "object") {
    const keys = Object.keys(v).filter((k) => (v as Record<string, unknown>)[k] !== undefined).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return `o${keys.length}{${keys.map((k) => encoded(k) + encoded((v as Record<string, unknown>)[k])).join("")}}`;
  }
  throw new Error("A step can only hold text, whole numbers, true or false, lists and objects.");
}

/**
 * What an approval is of: the whole step. The helper works out the same fingerprint from the step it stored and runs or
 * approves it only when the two match. A command keeps the fingerprint it had before native ops ("rig-command-1"), so a
 * Rig app from before them and this helper still agree on it; every other step is "rig-step-1".
 */
export async function stepHash(step: Step): Promise<string> {
  switch (step.kind) {
    case "command": return commandHash(step.cmd);
    case "recipe": {
      // The approval is of what runs: the command the recipe compiles to.
      const cmd = recipeCommand(step);
      return typeof cmd === "string" ? sha256(`rig-step-1\n${encoded(step)}`) : commandHash(cmd);
    }
    case "fix": case "native": return sha256(`rig-step-1\n${encoded(step)}`);
  }
}

/**
 * The helper checks everything again itself except taint: it can't see the chat, so the server and the app add the
 * reason a tainted chat's tier 3 card asks for its typed word. A helper from before native ops answers the same four calls under
 * "command." with `{ cmd }` in place of `{ step }`; this helper still answers those too.
 */
export interface StepRpc {
  "step.check": { params: { step: HelperStep }; reply: { verdict: Verdict } };
  "step.preview": { params: { step: HelperStep }; reply: PreviewReply };
  "step.apply": { params: { nonce: string }; reply: ApplyReply };
  "step.undo": { params: { id: string; /** Put it back even when something else changed it since. */ force?: boolean }; reply: UndoReply };
  /**
   * Walks to a control in an app's window and reads it, pressing nothing but tabs, list rows and tree rows. `app` is a
   * name Rig knows, `ms-settings:` and a page, or the full path of a program; `goal` is the name of each control on the
   * way, ending with the one to read.
   */
  "screen.look": { params: { app: string; goal: string[] }; reply: ScreenLookReply };
  /** Computer use (screenReplies.ts reads the answers): the windows a person could pick, by the helper's number for each. */
  "screen.windows": { params: Record<string, never>; reply: unknown };
  /** One window's picture, scaled to fit 1280x800, starting at its visible frame. */
  "screen.shot": { params: { window: number }; reply: unknown };
  /** One window's controls under a tree id that runs out. */
  "screen.tree": { params: { window: number; depth?: number; find?: string }; reply: unknown };
  /** Opens an app from rules/apps.json by its id or name. */
  "screen.open": { params: { app: string }; reply: unknown };
  /** What one action would land on, and a nonce for it: a control by runtime id or by tree id and node, or a mouse or keyboard action. */
  "screen.classify": { params: { window: number; action: Record<string, unknown> }; reply: unknown };
  /** Does the one action a nonce was issued for. */
  "screen.act": { params: { nonce: string }; reply: unknown };
  /** What is due since this PC last restarted after a firmware change: the id of each change and what Windows reads now. Each is answered once. */
  "firmware.after": { params: Record<string, never>; reply: { found: { id: string; says: string }[] } };
  /** Which of these kept changes moved since Rig made them, by their undo ids. It only reads. Missing on helpers from before it. */
  "step.drift": { params: { ids: string[] }; reply: { found: { id: string; back: string[]; changed: string[] }[] } };
  /** A read on its own, for a live look: it must check as tier 0, and runs as the person. */
  "command.read": { params: { script: string }; reply: { verdict: Refused } | { printed: string } };
  /**
   * A read that needs admin rights, held under a nonce for Windows' prompt to approve by its fingerprint (adminRead.ts):
   * it must check as tier 0 and use a command whose row says admin. Missing on helpers from before it.
   */
  "read.admin.preview": { params: { script: string }; reply: { verdict: Refused } | { nonce: string; hash: string; expiresAt: string } };
  /** Runs the read a nonce holds, once, with admin rights, once Windows' prompt approved it. */
  "read.admin.run": { params: { nonce: string }; reply: { printed: string } | { outcome: "declined" | "expired" } | { verdict: Refused } };
  /** Where the person's known folders are and how much each holds, read by the helper's worker as the person. It only reads. Missing on helpers from before folder moves. */
  "step.folders": { params: Record<string, never>; reply: unknown };
  /** One folder's biggest children, each sized, read by the worker as the person (cleanSpace reads it). It only reads. */
  "step.space": { params: { path: string }; reply: unknown };
  /** Files with the same contents in the person's own folders and on other drives, read by the worker as the person (cleanDupes). It only reads. */
  "step.dupes": { params: Record<string, never>; reply: unknown };
  /** The protections that are off for now and how the last ones ended. Missing on helpers from before them. */
  "protection.reverts": { params: Record<string, never>; reply: RevertsReply };
  /** Whether Windows is set to start in Safe Mode at the next restart (null when Rig can't tell), and whether this start was one. Missing on helpers from before it. */
  "safeMode.state": { params: Record<string, never>; reply: { next: boolean | null; now: boolean } };
  /** The apps `winget upgrade` lists with a newer version, read by the helper's worker as the person. It only reads. Missing on helpers from before it. */
  "step.appUpdates": { params: Record<string, never>; reply: unknown };
  /** WSL and its Linux distributions, five Windows features and both PATHs (DevSetup.cs). It only reads. Missing on helpers from before it. */
  "step.devSetup": { params: Record<string, never>; reply: unknown };
  /** The Safety tab's security check-up: Defender's state and threat history, what starts by itself and who signed it, the hosts file, browser extensions' manifests and camera and microphone use, read by the helper with admin rights. Only reads. Missing on helpers from before it. */
  "step.checkup": { params: Record<string, never>; reply: CheckupRaw };
  /** Each small crash dump's likely driver, read from the dump itself (no debugger, no symbols), with that driver's file details and devices. Only reads. Missing on helpers from before it. */
  "step.crashes": { params: Record<string, never>; reply: CrashCausesRaw };
  /** Where each screen sits, its modes, scale and HDR, read by the helper's worker as the person (screens.ts cleans it). It only reads. */
  "step.displays": { params: Record<string, never>; reply: unknown };
  /** The keyboards, the keys that switch them, pointer speed, key repeat, pointer and text size, read by the worker as the person. It only reads. */
  "step.input": { params: Record<string, never>; reply: unknown };
  /**
   * Keep a screen change, by its undo id: it no longer goes back by itself. `reverted` says the helper had already put it
   * back, since the app didn't answer in time; the change's undo then answers what that put back. Go back is its undo.
   */
  "step.keep": { params: { id: string }; reply: { outcome: "kept" | "reverted" | "unknown" } };
  /** Windows' own text from powercfg's sleep and wake reads, the last week's wake events and the plan's wake timer setting, read by the helper with admin rights. It only reads. Missing on helpers from before it. */
  "step.power": { params: Record<string, never>; reply: SleepWakeRaw };
}

/** The part of the helper link that carries steps. */
export interface StepLink {
  step<K extends keyof StepRpc>(method: K, params: StepRpc[K]["params"]): Promise<StepRpc[K]["reply"]>;
}
