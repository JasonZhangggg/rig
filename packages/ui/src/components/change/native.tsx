import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { APP_UPDATE_WORDS, appOutcomes, DEV_WORDS, FEATURES, featureLine, featureRestarts, folderLine, pathFolders, type AppUpdateOp, type FolderAccessOp, type UserPathOp, type WindowsFeatureOp, type WslOp, SCAN_WORDS, scanLineParts, type DefenderScanOp, FORGET_WORDS, jobsLine, pairedName, PRINTER_WORDS, soundLine, type AudioDefaultOp, type BluetoothForgetOp, type PrinterAdminOp, type PrinterOp, addressState, dnsOwner, dnsState, NET_FIX_WORDS, type NetFixOp, atLabel, KNOWN_FOLDERS, moveLetter, moveRead, MOVE_WORDS, type MoveFolderOp, installOutcome, stateWords, WINDOWS_UPDATE_WHY, type WindowsUpdateOp, bytesWords, bytesGb, canonicalNative, downloadPlace, type DownloadOp, installerFile, INSTALLER_WORDS, INSTALLERS, type RunInstallerOp, SAFE_MODE_WORDS, type SafeModeOp, cleanupCount, DRIVER_WORDS, packageWords, parseCleanupLine, parseSwitchLine, type DriverCleanupOp, type DriverVersionOp, DISK_SETUP_WORDS, diskLine, diskStateWords, doneWords, FS_NAME, FS_WHY, plannedWords, spaceText, type DiskSetupOp, GPT_WORDS, MEMORY_TEST_WORDS, gptRows, memoryTestRows, type ConvertToGptOp, type MemoryTestOp, newestLine, OPEN_RESTORE_WORDS, pointWhen, RESTORE_POINT_WORDS, type OpenSystemRestoreOp, type RestorePointOp, DRIVE_CARE_WORDS, fragmentation, scanNext, scanState, scanWords, type DriveCareOp, FIRMWARE_MAKER_NAMES, FIRMWARE_MAKERS, firmwareRows, firmwareSealed, firmwareSetting, GPU_SETTINGS, gpuValueSays, lookApp, lookControl, lookSteps, nativeRows, protectionRow, RESTART_WORDS, CLEAR_TEMP_WORDS, revertWords, type FileEditOp, type FirmwareOp, type GpuOp, type GpuSetting, type NativeOp, type ClearTempOp, type ProtectionKeepOp, type ProtectionOp, type RestartFirmwareOp, type RunResult, type ScreenLook, type ScreenOp, type SelftestOp, type RestartOp, RESTART_PC_WORDS, type HelperStep, type RecipeStep } from "@rig/core";
import { APP_PROCESS_WORDS, appLine, appTitle, findApp, type AppProcessOp, type RunningApp } from "@rig/core";
import { useAppNames } from "../../reads";
import { useActions, useAppSelector } from "../../state";
import { driveOf as fhDrive, fileHistoryLine, FILE_HISTORY_WORDS, OPEN_BACKUP_WORDS, RECOVERY_WORDS, WAKE_WORDS, type FileHistoryOp, type OpenWindowsBackupOp, type RestartRecoveryOp, type WakeOp } from "@rig/core";
import { CLEAN_WORDS, CLEANUP_WORDS, cleanupFreed, RECYCLE_WORDS, recycleRead, type CleanupOp, type RecycleOp } from "@rig/core";
import { DIRECTX_KEYS, DISPLAY_WORDS, displayDoes, HOTKEY_WORDS, inputDoes, KEEP_SECONDS, modeWords, SIDE_WORDS, type DirectxOp, type DisplayOp, type InputOp } from "@rig/core";
import { Claim, Printed } from "./parts";
import { Countdown } from "./Revert";
import { clip, undoPlan, type RedKind } from "./words";

/** One value a native op changes: where, as it is (or was), and as it will be (or came out). */
export interface NativeChange { place: string; before: string; after: string }

/**
 * What differs between kinds of native op on a card. Everything else (tier, approval, undo) is the same card. `look` is
 * what the helper found in an app's window, for a screen step whose proposal carries it.
 */
interface NativePart<O extends NativeOp> {
  /** Rig's own sentence on what it does, made from the op, for a kind whose op carries no sentence of Claude's, or one Rig offers itself. */
  does?(op: O): string | undefined;
  /** The card's heading, like a command card's: "Changes Vertical sync for game.exe". */
  title(op: O, look?: ScreenLook): string;
  /**
   * What it changes and where, above the values, from the op and the helper's read. `note` says whose words the value
   * is; `tone` shows the value as a status (a dot in its colour), for a fact the step only reads, like a drive's health.
   */
  where(op: O, read?: string, look?: ScreenLook): { label: string; value: string; full?: string; note?: string; tone?: "ok" | "warn" }[];
  /** Each value, from the helper's read before and, once it ran, after. */
  changes(op: O, before?: string, after?: string, look?: ScreenLook): NativeChange[];
  /** What else the person should see from the helper's read. */
  more?(op: O, read: string | undefined, pcName: string, look?: ScreenLook, word?: string): ReactNode;
  /** A tier 3 card's words, when it isn't the usual "lowers a protection" with Undo. */
  red?(op: O, word?: string): NativeRed;
  /** What the person ticks to say they're ready, from the helper's read, or null when nothing needs ticking. */
  confirm?(op: O, read: string | undefined): string | null;
  /** What the result says once it ran, in place of the values before and after; `undone` once Undo put it back. */
  done?(op: O, result: RunResult, look?: ScreenLook, undone?: boolean): ReactNode;
  /** What Undo does once it ran, when it isn't putting back exactly what Rig read before. Says the same as `red.undo`. */
  back?(op: O, look?: ScreenLook): string;
  /** What Rig checked before the card could be approved, from the helper's read: shown beside the risk, never folded away. */
  checked?(op: O, read: string | undefined): ReactNode;
  /** The Undo button's own words, or "none" when the step has nothing to undo; for some kinds, from the op. */
  button?: string | "none" | ((op: O) => string | "none" | undefined);
  /** The Undo button's words while it runs, with a button of its own. */
  busy?: string;
  /** A tier 1 or 2 card's answer to "Can it be undone", when it isn't Rig's usual copy and Undo: like a scan, which changes nothing. */
  undo?(op: O): string;
  /** It changes nothing Undo could put back, so the Changes page offers no Undo for it either; for some kinds, from the op. */
  nothing?: true | ((op: O) => boolean);
  /** For a step that only looks, like a scan: what the card says under What changes, in place of values before and after. */
  still?(op: O): string;
  /**
   * What it found, first on the card once it ran, in place of a value before and after: for a step that only looks.
   * `chip` is the card's status in place of Applied.
   */
  found?(op: O, result: RunResult): { node: ReactNode; chip: { tone: "ok" | "warn" | "quiet"; text: string } } | null;
  /** A tier 1 or 2 card's answer to "Can it be undone", when it isn't Rig's usual copy and Undo: like a scan, which changes nothing. */
  undo?(op: O): string;
  /** The short pair the result leads with once it ran, when the values are too long to read at a glance (folder paths). */
  readBack?(op: O, before?: string, after?: string): { name: string; before: string; after: string } | null;
}

/**
 * A tier 3 card's lead and its answer to "Can it be undone". `kind` picks Rig's usual words; `words` replaces them, and a
 * part with its own words also says what Undo can reach once the change ran.
 */
export interface NativeRed { kind: RedKind; undo: string; noUndo: boolean; words?: { head: string; chip: string; word: string }; /** The rule's reasons in shorter words, for what `words.head` says already. */ instead?: Readonly<Record<string, string | null>> }

const fileName = (path: string) => path.split("\\").filter(Boolean).pop() ?? path;

/** The setting's value in the helper's one line, "Vertical sync for game.exe: Off (the driver's default)", or null. */
function gpuNow(s: GpuSetting, line: string | undefined, value: string): string | null {
  if (!line?.trim()) return null;
  const says = [...Object.values(s.values).map((v) => v.says), ...(gpuValueSays(s, value) ? [gpuValueSays(s, value)!] : [])];
  const known = says.find((x) => line.includes(`: ${x} (`) || line.endsWith(`: ${x}`));
  if (known) return known;
  const m = /: ([^:]+?)(?: \([^()]*\))?$/.exec(line.trim());
  return m ? m[1] : line.trim();
}

const gpu: NativePart<GpuOp> = {
  title: (op) => `Changes ${GPU_SETTINGS[op.setting].name} for ${op.app ?? "all programs"}`,
  where: (op) => [{ label: "Setting", value: GPU_SETTINGS[op.setting].name }, { label: "Program", value: op.app ?? "All programs" }],
  changes: (op, before, after) => {
    const s = GPU_SETTINGS[op.setting];
    return [{ place: s.name, before: gpuNow(s, before, op.value) ?? "As it is now", after: gpuNow(s, after, op.value) ?? gpuValueSays(s, op.value) ?? op.value }];
  },
  more: (op, read, pcName) => {
    const s = GPU_SETTINGS[op.setting];
    return (
      <>
        <p className="cc-note">{s.says}{s.nextStart && ` It takes effect the next time ${op.app ?? "a program"} starts.`}</p>
        {read && <Printed label={`NVIDIA's settings now (on ${pcName})`} text={read} />}
      </>
    );
  },
};

const fileEdit: NativePart<FileEditOp> = {
  title: (op) => `Changes ${op.edits.length === 1 ? "a value" : `${op.edits.length} values`} in ${fileName(op.path)}`,
  where: (op) => [{ label: "File", value: fileName(op.path), full: op.path }],
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([, was, to], i) => ({ place: atLabel(op.edits[i].at), before: was, after: to })),
  more: (_op, read, pcName) => {
    const lines = read?.split("\n\n").slice(1).join("\n\n").trim();
    return lines ? <Printed label={`The lines that change (on ${pcName})`} text={lines} /> : null;
  },
};

const selftest: NativePart<SelftestOp> = {
  title: () => "Runs Rig's self-test change",
  where: () => [],
  changes: (op, before, after) => [{ place: "Test value", before: before?.trim() || "As it is now", after: after?.trim() || op.value }],
};

const appWords = "names and values in the app's own words";
const inApp = (look?: ScreenLook) => (look ? lookApp(look) : "the app");

const screen: NativePart<ScreenOp> = {
  title: (_op, look) => `Changes a setting in ${look ? lookApp(look) : "an app's window"}`,
  where: (_op, _read, look) => (look ? [{ label: "App", value: lookApp(look) }, { label: "Path", value: lookSteps(look), note: appWords }] : []),
  changes: (op, before, after, look) => {
    const [name, was, to] = (nativeRows(op, before, after) ?? [])[0] ?? [];
    return [{ place: look ? lookControl(look) : name ?? "Setting", before: before === undefined ? look?.value || "As it is now" : was ?? before, after: to ?? op.to }];
  },
  more: (_op, _read, _pcName, look) => (
    <p className="cc-note">Rig will click through {look ? `${lookApp(look)}'s` : "the app's"} window to set it, the way you would. A Stop bar shows at the top of the screen while it does; press Stop to end it at once.</p>
  ),
  red: () => ({ kind: "unsure", undo: "Not for sure. Undo walks the same path in the app and sets the old value again, which can miss if the app changed.", noUndo: false }),
  done: (op, result, look) => {
    const control = look ? lookControl(look) : "the setting";
    if (result.stopped) {
      return (
        <>
          <div className="cc-first" role="status"><b>Rig stopped part way.</b></div>
          <p className="cc-note">{clip(result.after, 240)}</p>
        </>
      );
    }
    return <p className="cc-note" role="status">Rig set {control} to {op.to} in {inApp(look)} and read it back.</p>;
  },
  back: (_op, look) => {
    const control = look ? lookControl(look) : "the setting";
    return `Rig can't promise this undo. It walks the same path in ${inApp(look)} and sets ${look?.value ? `${control} back to ${look.value}` : `${control} back`}, which can miss if the app changed.`;
  },
};

/** The maker the helper's firmware read names, like "Dell". */
const firmwareMaker = (read: string | undefined) => /^Maker: (.+)$/m.exec(read ?? "")?.[1]?.trim();

export const sealedLine = "Drive encryption (BitLocker) is on. Windows may ask for its recovery key at the next start.";
export const recoveryKey = "I have my BitLocker recovery key.";

const firmware: NativePart<FirmwareOp> = {
  // A setting Rig offers itself (the battery charge limit) has its own sentence in the table, shown in place of Claude's.
  does: (op) => firmwareSetting(op.setting)?.does?.[op.value],
  title: (op) => {
    const s = firmwareSetting(op.setting);
    return s ? `Changes ${s.name} in firmware` : "Changes a firmware setting";
  },
  where: (op, read) => {
    const maker = firmwareMaker(read);
    return [{ label: "Setting", value: firmwareSetting(op.setting)?.name ?? op.setting }, ...(maker ? [{ label: "Maker", value: maker }] : [])];
  },
  changes: (op, before, after) => firmwareRows(op, before, after).map(([place, was, to]) => ({ place, before: was, after: to })),
  more: (op, read, _pcName, _look, word = "PC") => {
    const s = firmwareSetting(op.setting);
    const maker = FIRMWARE_MAKERS.find((m) => FIRMWARE_MAKER_NAMES[m] === firmwareMaker(read));
    const asks = maker && s?.makers[maker]?.asks;
    return (
      <>
        <p className="cc-note">{s?.says} It applies at the next restart. Rig won't restart the {word} for you.</p>
        {asks && <p className="cc-note">{asks}</p>}
        {firmwareSealed(read) && <p className="cc-note cc-no" role="note">{sealedLine}</p>}
      </>
    );
  },
  red: (op) => {
    const s = firmwareSetting(op.setting);
    return s?.undo === false
      ? { kind: "none", words: { head: "This changes a firmware setting, and Rig won't change it back.", chip: "Firmware", word: "firmware" }, undo: `No. Rig won't turn ${s.name} off again. You can in firmware setup.`, noUndo: true }
      : { kind: "lowers", words: { head: "This changes a firmware setting.", chip: "Firmware", word: "firmware" }, undo: "Yes. Undo sets the old value back, and that also applies at the next restart.", noUndo: false };
  },
  confirm: (_op, read) => (firmwareSealed(read) ? recoveryKey : null),
};

const restartToFirmware: NativePart<RestartFirmwareOp> = {
  title: () => "Restarts into BIOS setup",
  where: () => [],
  changes: () => [{ place: RESTART_WORDS.row[0], before: RESTART_WORDS.row[1], after: RESTART_WORDS.row[2] }],
  more: (_op, read) => (firmwareSealed(read) ? <p className="cc-note cc-no" role="note">{sealedLine}</p> : null),
  red: (_op, word = "PC") => ({ kind: "lowers", words: { head: `This restarts your ${word} in one minute.`, chip: `Restarts the ${word}`, word: "restart" }, undo: "Cancel stops the restart during that minute.", noUndo: false }),
  confirm: (_op, read) => (firmwareSealed(read) ? recoveryKey : null),
};

const rowName = (id: string) => protectionRow(id)?.name ?? "A protection";
export const TURN_BACK_ON = "Turn it back on now";

const protection: NativePart<ProtectionOp> = {
  does: (op) => `Turns ${rowName(op.id)} off for ${revertWords(op.revertAfter)}, then back on by itself.`,
  title: (op) => `Turns off ${rowName(op.id)} for ${revertWords(op.revertAfter)}`,
  where: (op) => [{ label: "Protection", value: rowName(op.id) }, { label: "Off for", value: revertWords(op.revertAfter) }],
  changes: (op, before, after) => [{ place: rowName(op.id), before: before?.trim() || "On", after: after?.trim() || `Off for ${revertWords(op.revertAfter)}` }],
  more: (op, _read, _pcName, _look, word = "PC") => (
    <>
      <p className="cc-note">{protectionRow(op.id)?.risk}</p>
      <p className="cc-note">Rig turns it back on by itself after {revertWords(op.revertAfter)}, also if the {word} restarts or Rig is closed. You can turn it back on sooner in Changes. Keeping it off is a separate choice only you can make there.</p>
    </>
  ),
  red: (_op, word = "PC") => ({ kind: "lowers", undo: `Yes. Rig turns it back on by itself, and ${TURN_BACK_ON} does it sooner. Until then, the ${word} is less protected.`, noUndo: false }),
  done: (op, result, _look, undone) => (
    <p className="cc-note" role="status">
      {undone ? `${rowName(op.id)} is back on.` : <>{rowName(op.id)} is off. {result.revert ? <Countdown dueAt={result.revert.dueAt} /> : `Rig turns it back on by itself after ${revertWords(op.revertAfter)}.`}</>}
    </p>
  ),
  back: () => "It comes back on by itself. You can also turn it back on sooner.",
  button: TURN_BACK_ON,
};

const protectionKeep: NativePart<ProtectionKeepOp> = {
  does: (op) => `Stops Rig from turning ${rowName(op.id)} back on by itself. It stays off until you turn it back on.`,
  title: (op) => `Keeps ${rowName(op.id)} off`,
  where: (op) => [{ label: "Protection", value: rowName(op.id) }],
  changes: (op, before, after) => [{ place: rowName(op.id), before: before?.trim() || "Off for now", after: after?.trim() || "Off until you turn it back on" }],
  red: () => ({ kind: "lowers", undo: `Yes. ${TURN_BACK_ON} in Changes turns it on again.`, noUndo: false }),
  button: "none",
};

const clearTemp: NativePart<ClearTempOp> = {
  does: () => CLEAR_TEMP_WORDS.does,
  title: () => "Clears your temp files",
  where: () => [{ label: "Folder", value: "Your own temp folder" }],
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  more: () => <p className="cc-note">Programs leave files here while they work, and Windows doesn't always clear them. Rig deletes only the ones that haven't changed since before yesterday, skips any a program still has open, and never touches anything outside the folder.</p>,
  red: () => ({ kind: "none", words: { head: "This deletes files, and Rig can't bring them back.", chip: "Deletes files", word: "delete" }, undo: "No. Deleted files can't come back.", noUndo: true }),
  done: (_op, result) => <p className="cc-note" role="status">Rig cleared your temp files. Left now: {result.after.trim() || "nothing"}.</p>,
  button: "none",
};

const folderName = (op: MoveFolderOp) => KNOWN_FOLDERS[op.folder].name;
/** The drive a folder's path is on, like "C:". */
const driveOf = (path: string | undefined) => (path && /^[A-Za-z]:/.test(path) ? `${path.charAt(0).toUpperCase()}:` : null);

/** One of the person's own folders moved to another drive, the way Windows' Location tab moves it (KnownFolders.cs). */
const moveKnownFolder: NativePart<MoveFolderOp> = {
  does: (op) => `Moves your ${folderName(op)} folder to ${moveLetter(op)}:, the way Windows' own Location tab does, so Windows and your apps find it there.`,
  title: (op) => `Moves ${folderName(op)} to ${moveLetter(op)}:`,
  // The paths, from where it is to where it goes, are the change list's single row just below.
  where: (op) => [{ label: "Folder", value: folderName(op) }],
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  more: (op) => (
    <p className="cc-note">Rig copies every file to {moveLetter(op)}:, checks each copy, then points Windows and your apps at the new place. The old copy goes only after that. A big folder takes a while, so leave the PC on until it's done.</p>
  ),
  done: (op, result, _look, undone) => {
    const from = driveOf(moveRead(result.before).now);
    return <p className="cc-note" role="status">{undone ? `${folderName(op)} is back${from ? ` on ${from}` : ""}.` : `${folderName(op)} now lives on ${moveLetter(op)}:. Windows, File Explorer and your apps use the new place.`}</p>;
  },
  readBack: (op, before, after) => {
    const from = driveOf(moveRead(before).now), to = driveOf(moveRead(after).now);
    return from && to ? { name: folderName(op), before: from, after: to } : null;
  },
  back: (op) => `Undo moves ${folderName(op)} back the same way. That needs as much free room again on the drive it came from.`,
  undo: () => `Yes. ${MOVE_WORDS.undo}`,
};

const updatesWord = (n: number) => (n === 1 ? "1 Windows update" : `${n} Windows updates`);

/**
 * Windows Update from the Safety tab: installing the chosen updates, hiding or showing one, pausing or resuming, and
 * uninstalling a recent one. An install and an uninstall have no undo; the rest put back what was there.
 */
const windowsUpdate: NativePart<WindowsUpdateOp> = {
  does: (op) => {
    switch (op.action) {
      case "install": return "Downloads and installs the updates you ticked, the way Settings, Windows Update does.";
      case "hide": return "Has Windows stop offering this update. It stays hidden until you show it again.";
      case "unhide": return "Has Windows offer this hidden update again.";
      case "pause": return `Pauses Windows Update for ${op.weeks === 1 ? "1 week" : `${op.weeks} weeks`}, the way Settings, Windows Update, Pause updates does.`;
      case "resume": return "Ends the pause, so Windows installs updates by itself again.";
      case "uninstall": return `Removes update KB${op.kb} from Windows, the way Settings' Uninstall updates does.`;
    }
  },
  title: (op) => {
    switch (op.action) {
      case "install": return `Installs ${updatesWord(op.ids?.length ?? 0)}`;
      case "hide": return "Hides a Windows update";
      case "unhide": return "Shows a hidden Windows update again";
      case "pause": return `Pauses Windows updates for ${op.weeks === 1 ? "1 week" : `${op.weeks} weeks`}`;
      case "resume": return "Resumes Windows updates";
      case "uninstall": return `Uninstalls update KB${op.kb}`;
    }
  },
  // Each update is a row of its own under What changes, so only a setting or a KB number needs naming above them.
  where: (op) => op.action === "uninstall" ? [{ label: "Update", value: `KB${op.kb}` }] : op.action === "pause" || op.action === "resume" ? [{ label: "Setting", value: "Pause updates", note: "Settings, Windows Update" }] : [],
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  more: (op) => {
    switch (op.action) {
      case "install": return <p className="cc-note">It can take 10 to 30 minutes, and the card waits for it. You can keep working.</p>;
      case "pause": return <p className="cc-note">Windows installs nothing while it's paused, security fixes included. When the pause ends, it catches up by itself.</p>;
      case "uninstall": return <p className="cc-note">A restart finishes it. Rig won't restart your PC.</p>;
      default: return null;
    }
  },
  red: (op) => op.action === "uninstall"
    ? { kind: "none", words: { head: "This uninstalls a Windows update, and Rig can't put it back.", chip: "Uninstalls an update", word: "uninstall" }, undo: "No. You can install it again from Waiting once Windows offers it.", noUndo: true }
    : op.action === "install"
      ? { kind: "none", undo: "Not in one step.", noUndo: true }
      : { kind: "lowers", undo: "Yes. Undo puts it back as it was.", noUndo: false },
  undo: (op) => {
    switch (op.action) {
      case "install": return "Not in one step. Afterwards, an update with a KB number can be uninstalled from Recent updates. Drivers and Defender's definitions can't.";
      case "hide": return "Yes. Undo shows it again.";
      case "unhide": return "Yes. Undo hides it again.";
      case "pause": return "Yes. Undo puts the pause back as it was.";
      case "resume": return "Yes. Undo pauses updates again as before.";
      default: return WINDOWS_UPDATE_WHY[op.action];
    }
  },
  done: (op, result) => {
    if (op.action === "install") {
      const each = installOutcome(op, result.after);
      const restart = each.some((e) => e.restart);
      return (
        <div className="wu-done" role="status">
          <ul className="cc-plain" aria-label="Each update">
            {each.map((e) => (
              <li key={e.name} className={e.ok ? "wu-done-ok" : "wu-done-no"}>
                <b>{e.name}</b> {e.ok ? (e.restart ? "installed, restart to finish" : "installed") : stateWords(e.state)}
                {e.ok && <span className="faint"> · {e.uninstall ? "can be uninstalled from Recent updates" : "can't be uninstalled here"}</span>}
              </li>
            ))}
          </ul>
          {restart && <p className="cc-note">Restart to finish. Rig won't restart your PC: Windows does it outside your active hours, or restart when it suits you.</p>}
        </div>
      );
    }
    if (op.action === "uninstall") {
      const restart = /restart needed/.test(result.after);
      return <p className="cc-note" role="status">Windows removed KB{op.kb}.{restart ? " Restart to finish: Rig won't restart your PC." : ""}</p>;
    }
    return null;
  },
  button: (op) => (op.action === "install" || op.action === "uninstall" ? "none" : undefined),
};

/** A device switched to another version of its driver, from the Devices tab or the graphics card's page. */
const driverVersion: NativePart<DriverVersionOp> = {
  does: () => DRIVER_WORDS.switchDoes,
  title: () => "Switches a driver to another version",
  where: (op, read) => {
    const line = parseSwitchLine(read);
    return line ? [{ label: "Device", value: line.device }] : [{ label: "Package", value: op.inf }];
  },
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  more: (_op, read) => {
    const line = parseSwitchLine(read);
    return (
      <>
        {line?.to && <p className="cc-note">Both are in Windows' driver store already, from {line.to.provider || "the maker"}. Nothing is downloaded, and Rig makes a restore point first.</p>}
        <p className="cc-note">{DRIVER_WORDS.switchUpdate} The screen may flicker or go dark for a moment while a graphics driver switches.</p>
      </>
    );
  },
  done: (_op, result, _look, undone) => {
    const now = parseSwitchLine(result.after)?.now;
    return <p className="cc-note" role="status">{undone ? "Switched back." : now ? `The device uses ${packageWords(now)} now.` : "Windows switched the driver."}</p>;
  },
  back: (_op) => "Undo switches the device back to the driver it used before, which stays in the driver store.",
};

/** Old driver versions no device uses, removed from the driver store, with or without a copy kept for undo. */
const driverCleanup: NativePart<DriverCleanupOp> = {
  does: (op) => `${DRIVER_WORDS.cleanDoes}${op.keep ? " Rig keeps a copy first." : ""}`,
  title: (op) => (op.infs.length === 1 ? "Removes an old driver version" : `Removes ${op.infs.length} old driver versions`),
  where: (op) => [{ label: "Copy for undo", value: op.keep ? DRIVER_WORDS.copies : "None" }],
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  more: (_op, read) => {
    const items = parseCleanupLine(read).filter((p) => !p.gone);
    if (!items.length) return null;
    return (
      <ul className="cc-plain cc-drivers" aria-label="What goes">
        {items.map((p) => <li key={p.inf}><b>{p.original}</b> {p.version} <span className="faint">{p.inf}, {bytesWords(p.bytes ?? 0)}</span></li>)}
      </ul>
    );
  },
  // Only a removal with no copy kept is tier 3; with a copy, Undo adds them back, so the Changes page offers it.
  red: (op) => (op.keep
    ? { kind: "lowers", undo: "Yes. Undo adds them back from Rig's copy.", noUndo: false }
    : { kind: "none", words: { head: "This removes old drivers, and Rig can't bring them back.", chip: "Removes drivers", word: "remove" }, undo: `No. ${DRIVER_WORDS.goneWhy}`, noUndo: true }),
  done: (op, result, _look, undone) => (
    <p className="cc-note" role="status">
      {undone ? "Rig added them back to Windows' driver store." : `Removed from Windows' driver store. Left now: ${cleanupCount(result.after).toLowerCase()}.${op.keep ? ` Rig's copy is in ${DRIVER_WORDS.copies} until you undo or delete it.` : ""}`}
    </p>
  ),
  back: () => "Undo adds them back to Windows' driver store from Rig's copy. No device is switched to them.",
};

/** What the helper checked before the card could be approved, as a short list a person can scan. */
export function DiskChecks({ op, read }: { op: DiskSetupOp; read?: string }) {
  const line = diskLine(read);
  if (!line) return null;
  const checks = [
    line.state === "raw" ? "Never set up: no partitions and no file system of any kind" : "No partitions and nothing on it",
    "Not the drive Windows starts from",
    `The drive you picked: serial ${line.serial}`,
    `${spaceText(bytesGb(line.bytes))}, the size Windows reported`,
  ];
  return (
    <div className="ds-checks">
      <ul className="ds-check-list" aria-label={`What Rig checked on Disk ${op.disk}`}>
        {checks.map((c) => <li key={c}><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>{c}</li>)}
      </ul>
      <p className="faint ds-again">Rig checks all of this again right before it runs.</p>
    </div>
  );
}

const diskSetup: NativePart<DiskSetupOp> = {
  does: (op) => `Sets up Disk ${op.disk} from empty as ${plannedWords(op)}, so it shows in File Explorer.`,
  title: (op) => `Sets up Disk ${op.disk} as a new drive`,
  where: (op, read) => {
    const line = diskLine(read);
    return [{ label: "Drive", value: line?.model || `Disk ${op.disk}` }, ...(line ? [{ label: "Size", value: spaceText(bytesGb(line.bytes)) }] : [])];
  },
  changes: (op, before, after) => [{ place: `Disk ${op.disk}`, before: diskStateWords(diskLine(before)) ?? "Not set up", after: diskStateWords(diskLine(after)) ?? plannedWords(op) }],
  more: (op) => <p className="cc-note">{FS_NAME[op.fs]}: {FS_WHY[op.fs]} Windows makes it GPT, with one partition over the whole drive.</p>,
  checked: (op, read) => <DiskChecks op={op} read={read} />,
  red: () => ({ kind: "none", words: { head: DISK_SETUP_WORDS.head, chip: DISK_SETUP_WORDS.chip, word: DISK_SETUP_WORDS.word }, undo: DISK_SETUP_WORDS.noUndo, noUndo: true }),
  confirm: (_op, read) => {
    const line = diskLine(read);
    return `This is the new drive I put in${line?.model ? `: ${line.model}` : ""}.`;
  },
  done: (op, result) => (
    <>
      <p className="cc-note" role="status">{doneWords(op, result.after)}</p>
      <p className="faint">{DISK_SETUP_WORDS.noUndo}</p>
    </>
  ),
  back: () => DISK_SETUP_WORDS.noUndo,
  button: "none",
};

/** A fact's dot: green fine, amber worth knowing, red the step that matters most. Written out, as the stylesheet check reads them. */
export const FACT_TONE = { ok: "is-ok", warn: "is-warn", bad: "is-bad" } as const;

const RESTART_SECONDS = 60;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** The minute before the restart, counted from when the card showed it was set, as the firmware restart's card counts it. `next`: what happens after. */
function RestartClock({ next }: { next: string }) {
  const [from] = useState(Date.now);
  const [now, setNow] = useState(from);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, RESTART_SECONDS - Math.floor((now - from) / 1000));
  return <p className="cc-refused" role="timer" aria-live="off">{left > 0 ? `Restarting in ${clock(left)}. Save your work now.` : "Restarting now."} {next}</p>;
}

const memoryTest: NativePart<MemoryTestOp> = {
  does: () => MEMORY_TEST_WORDS.does,
  title: (op) => (op.when === "restartNow" ? "Restarts and tests memory" : "Tests memory at the next restart"),
  where: (op) => [{ label: "When", value: op.when === "restartNow" ? "Restart in 1 minute" : "The next time you restart" }],
  changes: (op, before, after) => memoryTestRows(op, before, after).map(([place, was, to]) => ({ place, before: was, after: to })),
  more: (op, _read, _pcName, _look, word = "PC") => (
    <ul className="gm-facts" aria-label="Before you start">
      <li className="is-ok">Your files and settings stay. The test only reads memory.</li>
      <li className="is-warn">It takes about 15 to 30 minutes before Windows starts. You can't use the {word} meanwhile.</li>
      <li className="is-ok">Windows logs the result, and Rig shows it on the memory page.</li>
      {op.when === "restartNow" && <li className="is-bad">The {word} restarts one minute after you press Apply. Save your work first.</li>}
    </ul>
  ),
  red: (op, word = "PC") => op.when === "restartNow"
    ? { kind: "lowers", words: { head: `This restarts your ${word} in one minute and tests its memory.`, chip: `Restarts the ${word}`, word: "restart" }, undo: MEMORY_TEST_WORDS.undo.restartNow, noUndo: false }
    : { kind: "lowers", words: { head: "This changes how Windows starts once: the next restart runs Windows' memory test first.", chip: "Next restart", word: "test" }, undo: MEMORY_TEST_WORDS.undo.nextRestart, noUndo: false },
  done: (op, _result, _look, undone) => (undone
    ? <p className="cc-note" role="status">{op.when === "restartNow" ? "Restart cancelled. The next restart starts Windows as usual." : "The memory test is off the next restart."}</p>
    : op.when === "restartNow" ? <RestartClock next="The memory test runs first, then Windows starts." /> : <p className="cc-note" role="status">Windows' memory test runs the next time you restart. Rig shows the result on the memory page after.</p>),
  back: (op) => MEMORY_TEST_WORDS.undo[op.when],
  button: (op) => (op.when === "restartNow" ? "Cancel restart" : undefined),
  busy: "Cancelling…",
};

/** A plan's Restart step: a plain restart in a minute, with Cancel. */
const restart: NativePart<RestartOp> = {
  does: () => RESTART_PC_WORDS.does,
  title: (_op) => "Restarts the PC",
  where: () => [{ label: "When", value: "In 1 minute, with Cancel" }],
  // Once it's set, the countdown says it all: no values read back under it.
  changes: (_op, _before, after) => (after === undefined ? [{ place: RESTART_PC_WORDS.row[0], before: RESTART_PC_WORDS.row[1], after: RESTART_PC_WORDS.row[2] }] : []),
  more: (_op, _read, _pcName, _look, word = "PC") => (
    <ul className="gm-facts" aria-label="Before you restart">
      <li className="is-bad">Open apps close when the {word} restarts. Save your work first.</li>
      <li className="is-ok">Nothing else changes. The steps before it take effect.</li>
      <li className="is-ok">Once Windows starts again, Rig opens the plan where it stopped and checks it worked.</li>
    </ul>
  ),
  red: (_op, word = "PC") => ({ kind: "lowers", words: { head: `This restarts your ${word} in one minute.`, chip: `Restarts the ${word}`, word: "restart" }, undo: RESTART_PC_WORDS.undo, noUndo: false }),
  done: (_op, _result, _look, undone) => (undone
    ? <p className="cc-note" role="status">Restart cancelled. Nothing else changed.</p>
    : <RestartClock next="Rig goes on with the plan once Windows starts again." />),
  back: () => RESTART_PC_WORDS.undo,
  button: "Cancel restart",
  busy: "Cancelling…",
};

const convertToGpt: NativePart<ConvertToGptOp> = {
  does: () => "Converts the disk Windows starts from to GPT with Windows' own converter, keeping every file, so the BIOS can then start it the modern way (UEFI).",
  title: () => "Converts the system disk to GPT",
  where: (op, read) => {
    const name = /^Disk \d+ \(([^)]+)\):/m.exec(read ?? "")?.[1];
    return [{ label: "Disk", value: `Disk ${op.disk}${name ? `, ${name}` : ""}` }];
  },
  changes: (op, before, after) => gptRows(op, before, after).map(([place, was, to]) => ({ place, before: was, after: to })),
  more: () => (
    <ul className="gm-facts" aria-label="Before you convert">
      {GPT_WORDS.facts.map((f) => <li key={f.text} className={FACT_TONE[f.tone]}>{f.text}</li>)}
    </ul>
  ),
  red: () => ({ kind: "none", words: { head: "This converts the disk Windows starts from, and it can't be undone. Switch the BIOS to UEFI right after.", chip: "Can't be undone", word: "convert" }, undo: GPT_WORDS.undo, noUndo: true }),
  confirm: () => "I'll switch the BIOS to UEFI right after, before Windows needs to start again.",
  done: () => <p className="cc-note" role="status">The disk is GPT now, and your files are where they were. Next: switch the BIOS to UEFI. Until you do, Windows won't start.</p>,
  button: "none",
};

/** The drive the helper's restore point line is about: "C: newest restore point …" is C:. */
const lineDrive = (read: string | undefined) => /^([A-Z]:) /.exec(read ?? "")?.[1];

/** Making a restore point, or turning System Protection on, from the Safety tab. Neither has an Undo. */
const restorePoint: NativePart<RestorePointOp> = {
  does: (op) => RESTORE_POINT_WORDS[op.action].does,
  title: (op) => RESTORE_POINT_WORDS[op.action].title,
  where: (_op, read) => { const d = lineDrive(read); return d ? [{ label: "Drive", value: d }] : []; },
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  undo: (op) => RESTORE_POINT_WORDS[op.action].undo,
  done: (op, result) => {
    if (op.action === "turnOn") {
      const d = lineDrive(result.after) ?? "the drive Windows is on";
      return <p className="cc-note" role="status">{`System Protection is on for ${d}. Windows makes restore points before updates and driver installs now, and Rig can make one before a change.`}</p>;
    }
    const n = newestLine(result.after);
    return <p className="cc-note" role="status">{`Windows made a restore point${n ? `: ${pointWhen(new Date(n.at.replace(" ", "T")).getTime())}` : ""}. It's at the top of the list on the Safety tab.`}</p>;
  },
  button: "none",
  nothing: true,
};

/** Windows' own System Restore window, from the button under a roll back's steps. Rig rolls nothing back itself. */
const openSystemRestore: NativePart<OpenSystemRestoreOp> = {
  does: () => OPEN_RESTORE_WORDS.does,
  title: () => OPEN_RESTORE_WORDS.title,
  where: () => [{ label: "Program", value: "System Restore (rstrui.exe), part of Windows" }],
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  undo: () => OPEN_RESTORE_WORDS.undo,
  done: () => <p className="cc-note" role="status">System Restore is open. Follow the steps there: pick the restore point, then Next and Finish. Nothing changes if you close it.</p>,
  button: "none",
  nothing: true,
};

/** A drive's error scan or optimize, from its row on the storage map. Each changes no file, so none has an undo. */
const driveCare: NativePart<DriveCareOp> = {
  does: (op) => DRIVE_CARE_WORDS[op.action].does(op.drive),
  title: (op) => DRIVE_CARE_WORDS[op.action].title(op.drive),
  // A scan changes nothing, so the drive's health shows as a fact read now, not as a value it changes.
  where: (op, read) => [
    { label: "Drive", value: `${op.drive}:` },
    ...(op.action === "scan" && read?.trim() ? [{ label: "Health now", value: scanWords(read), tone: scanState(read) === "healthy" ? "ok" as const : "warn" as const }] : []),
  ],
  changes: (op, before, after) => op.action === "scan" ? [] : (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  still: (op) => (op.action === "scan" ? "Nothing" : ""),
  more: (op, read) => {
    if (op.action !== "defrag") return null;
    const f = fragmentation(read);
    if (!f) return null;
    return <p className="cc-note">{f.suggested ? `Windows checked ${op.drive}: and suggests optimizing it: ${f.percent}% of it is in pieces.` : `Windows checked ${op.drive}: and says it doesn't need optimizing now: only ${f.percent}% is in pieces. You can still go ahead.`}</p>;
  },
  // The risk line already says why (no file changes), so the undo column only answers the question.
  undo: () => "Nothing to undo.",
  found: (op, result) => {
    if (op.action !== "scan") return null;
    const state = scanState(result.after);
    const next = scanNext(state, op.drive, op.drive === "C");
    const tone = state === "healthy" ? "ok" : state === "unknown" || state === "scanNeeded" ? "quiet" : "warn";
    return {
      chip: { tone, text: state === "healthy" ? "No errors" : tone === "warn" ? "Needs a fix" : "Scanned" },
      node: (
        <div className={`cc-found ${tone}`} role="status">
          <p className="cc-found-head">{next.head}</p>
          <p className="cc-note">{next.text}</p>
          {next.steps.length > 0 && <ol className="cc-steps" aria-label={`How to fix ${op.drive}:`}>{next.steps.map((s) => <li key={s}>{s}</li>)}</ol>}
        </div>
      ),
    };
  },
  done: (op, result) => {
    if (op.action === "scan") return null;
    if (op.action === "retrim") return <p className="cc-note" role="status">Windows retrimmed {op.drive}:, so the SSD knows which space is free.</p>;
    const f = fragmentation(result.after);
    return <p className="cc-note" role="status">Windows optimized {op.drive}:{f ? `. It's ${f.percent}% fragmented now` : ""}.</p>;
  },
  button: "none",
  nothing: true,
};

/** A Microsoft Defender scan, from the Safety tab's check-up or Ask. It only looks, so there's nothing to undo. */
const defenderScan: NativePart<DefenderScanOp> = {
  does: (op) => SCAN_WORDS[op.scan].does,
  title: (op) => SCAN_WORDS[op.scan].title,
  where: (op, read) => {
    const p = scanLineParts(read);
    return [
      { label: "Scanner", value: "Microsoft Defender, part of Windows" },
      ...(p.last ? [{ label: op.scan === "quick" ? "Last quick scan" : "Last full scan", value: p.last }] : []),
    ];
  },
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  undo: () => "Nothing to undo.",
  found: (op, result) => {
    if (op.scan !== "quick") return null;
    const was = scanLineParts(result.before).threats ?? 0, now = scanLineParts(result.after).threats;
    const fresh = now == null ? null : Math.max(0, now - was);
    return {
      chip: fresh === 0 ? { tone: "ok", text: "Nothing found" } : fresh == null ? { tone: "quiet", text: "Scanned" } : { tone: "warn", text: fresh === 1 ? "Found 1 threat" : `Found ${fresh} threats` },
      node: (
        <div className={`cc-found ${fresh === 0 ? "ok" : fresh == null ? "quiet" : "warn"}`} role="status">
          <p className="cc-found-head">{fresh === 0 ? "Defender's quick scan found nothing" : fresh == null ? "Defender finished its quick scan" : `Defender found ${fresh === 1 ? "a threat" : `${fresh} threats`}`}</p>
          <p className="cc-note">{fresh ? "See Found before on the Safety tab for what it is and what Defender did about it." : "No threat in the places threats usually hide. A full scan checks every file."}</p>
        </div>
      ),
    };
  },
  done: (op) => (op.scan === "full" ? <p className="cc-note" role="status">Defender is scanning every file in the background. It takes an hour or more; what it finds shows under Found before on the Safety tab.</p> : null),
  button: "none",
  nothing: true,
};

/** A network fix from the connection check's chain. Only a DNS switch has an undo; the rest Windows sets up again itself. */
const netFix: NativePart<NetFixOp> = {
  does: (op) => NET_FIX_WORDS[op.action].does(op),
  title: (op) => NET_FIX_WORDS[op.action].title(op),
  where: (op) => (op.adapter ? [{ label: "Connection", value: op.adapter }] : [{ label: "Where", value: "Every connection on this PC" }]),
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  undo: (op) => (op.action === "dns" ? "Yes: Undo puts back the DNS servers it uses now." : "Nothing to undo."),
  done: (op, result) => {
    switch (op.action) {
      case "flushDns": return <p className="cc-note" role="status">Windows cleared its saved lookups. Sites look their address up again the next time they load.</p>;
      case "renew": { const a = addressState(result.after); return <p className="cc-note" role="status">{a.state === "ok" ? `${op.adapter} has the address ${a.ip} from your router.` : `Your router didn't hand ${op.adapter} an address. Restart the router, then check again.`}</p>; }
      case "restartAdapter": return <p className="cc-note" role="status">{/: connected/.test(result.after) ? `${op.adapter} is back on and connected.` : `${op.adapter} is back on. Windows is still connecting.`}</p>;
      case "dns": return null;
    }
  },
  // The servers' addresses are too long for the big pair, so it says whose they are: "Your router → Cloudflare".
  readBack: (op, before, after) => {
    if (op.action !== "dns") return null;
    const was = dnsState(before), now = dnsState(after);
    return was && now ? { name: "DNS", before: dnsOwner(was.servers, was.byHand) ?? "None", after: dnsOwner(now.servers, now.byHand) ?? "None" } : null;
  },
  button: (op) => (op.action === "dns" ? undefined : "none"),
  nothing: (op) => op.action !== "dns",
};

/** Ending an app, restarting File Explorer, or an app's priority, from Logs' Right now or from Ask. */
const appProcess: NativePart<AppProcessOp> = {
  // One process alone isn't the app and all it runs.
  does: (op) => { const says = APP_PROCESS_WORDS[op.action].does(appTitle(op.exe)); return op.pids.length === 1 ? says.replace(" and all its processes", "") : says; },
  title: (op) => APP_PROCESS_WORDS[op.action].title(appTitle(op.exe)),
  where: (op, read) => {
    const line = appLine(read);
    return [
      { label: "App", value: `${appTitle(op.exe)} (${op.exe})` },
      ...(op.action === "end" || op.action === "restartExplorer" ? [{ label: "Processes", value: `${op.pids.length}` }] : []),
      ...(line && !line.running ? [{ label: "Now", value: "Not running", tone: "warn" as const }] : []),
    ];
  },
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  more: (op) => (op.action === "end" ? <AppWindows op={op} /> : null),
  undo: (op) => APP_PROCESS_WORDS[op.action].undo,
  done: (op, result, _look, undone) => {
    const name = appTitle(op.exe);
    const line = appLine(result.after);
    if (undone) return null;
    switch (op.action) {
      case "end": return <p className="cc-note" role="status">{line && !line.running ? `${name} is closed. Rig checked: none of its processes are running.` : `Windows didn't end all of ${name}. It may run as administrator: close it from its own window, or in Task Manager.`}</p>;
      case "restartExplorer": return <p className="cc-note" role="status">{line?.running ? "File Explorer is running again: the taskbar and desktop are back." : "File Explorer didn't start again. Press Ctrl+Shift+Esc, choose Run new task, type explorer and press Enter."}</p>;
      case "lower": return <p className="cc-note" role="status">{`${name} runs at Below normal priority now, so your other apps go first. It goes back to normal when it restarts, or with Undo.`}</p>;
      case "normal": return <p className="cc-note" role="status">{`${name} runs at Normal priority again.`}</p>;
      case "close": return <p className="cc-note" role="status">{line && !line.running ? `${name} is closed.` : `${name} is still open. It may be asking you to save.`}</p>;
      default: return null;
    }
  },
  button: (op) => (op.action === "end" || op.action === "restartExplorer" ? "none" : undefined),
  nothing: (op) => op.action === "end" || op.action === "restartExplorer",
};

/** The app's open windows as Rig reads them now, with whether it responds, so the card shows what closes with it. */
function AppWindows({ op }: { op: AppProcessOp }) {
  const { client } = useActions();
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const [app, setApp] = useState<RunningApp | null | undefined>(undefined);
  useEffect(() => {
    if (!client.runningApps) return;
    let live = true;
    client.runningApps(pcId).then((r) => live && setApp(findApp(r.apps, op.exe) ?? null), () => live && setApp(null));
    return () => { live = false; };
  }, [client, pcId, op.exe]);
  // One process of an app, without a window of its own: none of them closes.
  if (!app || (app.procs && !app.procs.some((p) => p.window && op.pids.includes(p.pid)))) return null;
  return (
    <div className="cc-app">
      {app.windows.length > 0 && (
        <>
          <p className="cc-tag">{app.windows.length === 1 ? "Its window closes" : `Its ${app.windows.length} windows close`}</p>
          <ul className="cc-app-windows" aria-label="Open windows">{app.windows.map((w, i) => <li key={`${i}${w}`}>{clip(w, 80)}</li>)}</ul>
        </>
      )}
    </div>
  );
}

/** Where a download comes from and goes, by Rig's own rule for the address. The card never shows a place Claude named. */
const placeOf = (op: DownloadOp) => downloadPlace(op) ?? { host: "", file: "", folder: undefined };

const download: NativePart<DownloadOp> = {
  does: (op) => `Downloads ${fileName(placeOf(op).file)} from ${placeOf(op).host}, checks it and keeps it. Rig doesn't run it.`,
  title: (op) => `Downloads ${fileName(placeOf(op).file)} from ${placeOf(op).host}`,
  where: (op) => {
    const { host, file, folder } = placeOf(op);
    return [
      { label: "File", value: op.what, note: "Claude's words" },
      { label: "From", value: host, full: op.url },
      { label: "Kept as", value: fileName(file), full: file },
      ...(folder ? [{ label: "Unpacked to", value: fileName(folder), full: folder }] : []),
      { label: "Maker's checksum", value: op.sha256 ? "Listed on the maker's page" : "None listed", ...(op.sha256 ? { full: `SHA-256 ${op.sha256}` } : {}) },
    ];
  },
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place: fileName(place), before: was, after: to })),
  more: (op) => (
    <p className="cc-note">
      Rig takes the file only from {placeOf(op).host}, over a secure connection. It keeps it only if {op.sha256 ? "its checksum is the one the maker's page lists and " : ""}it's signed by a maker Rig knows; otherwise Rig deletes it. Rig never runs a file it downloads.
    </p>
  ),
  done: (op, result, _look, undone) => undone ? null : (
    <p className="cc-note" role="status">Rig downloaded and checked {fileName(placeOf(op).file)}. {result.after.trim()} It's in {placeOf(op).file.slice(0, placeOf(op).file.lastIndexOf("\\"))}. Rig didn't run it.</p>
  ),
  back: () => "Undo deletes the file Rig kept and what it unpacked. A file that changed since stays.",
  button: "Delete the download",
};

const runInstaller: NativePart<RunInstallerOp> = {
  does: (op) => `Starts ${installerFile(op)}, which Rig downloaded, once it has checked it's still the same file and the same maker signed it. You click through the installer yourself.`,
  title: (op) => `Runs the installer ${installerFile(op)}`,
  where: (op) => [
    { label: "Installs", value: op.what, note: "Claude's words" },
    { label: "File", value: installerFile(op), full: op.place },
  ],
  // The helper's read is of the file, which the installer doesn't change: there's nothing to read back.
  changes: (op, _before, after) => (after === undefined ? [{ place: installerFile(op), before: INSTALLER_WORDS.before, after: "Starts once you approve" }] : []),
  more: (_op, read, pcName) => (
    <>
      <p className="cc-note">Rig makes a restore point first, then starts the installer with nothing added of its own, behind Windows' permission prompt. Its window opens for you to click through, and Rig waits for it to close, for up to {INSTALLERS.minutes} minutes.</p>
      {read && <Printed label={`The file Rig checked (on ${pcName})`} text={read} />}
    </>
  ),
  red: () => ({ kind: "none", words: { head: "This runs an installer, and Rig can't undo what it does.", chip: "Runs an installer", word: "install" }, undo: INSTALLER_WORDS.undo, noUndo: true,
    instead: { [INSTALLER_WORDS.tier]: null } }),
  done: (op, result) => <p className="cc-note" role="status">Rig started {installerFile(op)}. {result.output.trim()}</p>,
  button: "none",
};

const safeMode: NativePart<SafeModeOp> = {
  does: (op) => (op.on ? SAFE_MODE_WORDS.tierOn : SAFE_MODE_WORDS.tierOff),
  title: (op) => (op.on ? "Turns on Safe Mode, until it's turned off" : "Turns off Safe Mode at the next start"),
  where: () => [{ label: "Setting", value: "How Windows starts at the next restart" }],
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  more: (op, read, _pcName, _look, word = "PC") => (
    <>
      {op.on && <p className="cc-note">{SAFE_MODE_WORDS.inSafeMode} Rig won't restart the {word}; you do.</p>}
      {op.on && <p className="cc-note">{SAFE_MODE_WORDS.howOff}</p>}
      {op.on && firmwareSealed(read) && <p className="cc-note cc-no" role="note">{sealedLine}</p>}
    </>
  ),
  red: (op, word = "PC") => (op.on
    ? { kind: "lowers", words: { head: `This makes your ${word} start in Safe Mode every time, until it's turned off.`, chip: "Changes how Windows starts", word: "safe" }, undo: "Yes. Undo makes Windows start as usual again, from Rig while Windows runs as usual, or from System Configuration in Safe Mode.", noUndo: false }
    : { kind: "lowers", words: { head: "This makes Windows start as usual again.", chip: "Changes how Windows starts", word: "usual" }, undo: "Yes. Undo sets Safe Mode for the next start again.", noUndo: false }),
  confirm: (op, read) => (op.on && firmwareSealed(read) ? recoveryKey : null),
  done: (op, _result, _look, undone) => (undone ? null : (
    <p className="cc-note" role="status">{op.on ? `Windows starts in Safe Mode at the next restart. Rig didn't restart it. ${SAFE_MODE_WORDS.howOff}` : "Windows starts as usual at the next restart."}</p>
  )),
  back: (op) => (op.on ? "Undo makes Windows start as usual again." : "Undo sets Safe Mode for the next start again."),
};


// ----- Apps and setup (packages/core/src/appUpdates.ts, devSetup.ts) -----

const appsWord = (n: number) => (n === 1 ? "1 app" : `${n} apps`);

const appUpdate: NativePart<AppUpdateOp> = {
  does: (op) => `Updates ${op.apps.length === 1 ? "1 app" : `${op.apps.length} apps, one at a time,`} with winget.`,
  title: (op) => `Updates ${appsWord(op.apps.length)}`,
  where: () => [{ label: "With", value: "winget, as you", note: "Windows' App Installer" }],
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  more: () => <p className="cc-note">An app that's open may not update: close it first. It can take a few minutes per app, and the card shows which one it's on.</p>,
  red: (op) => ({ kind: "unsure", words: { head: `This runs ${op.apps.length === 1 ? "an app's own installer" : `${op.apps.length} apps' own installers`}, and Rig can't promise to put the old versions back.`, chip: "Runs app installers", word: "update" }, undo: `Not for sure. ${APP_UPDATE_WORDS.undo}`, noUndo: false,
    instead: { [APP_UPDATE_WORDS.tier]: `${op.apps.length === 1 ? "It accepts the app's licence" : "They accept each app's licence"} for you.`, [APP_UPDATE_WORDS.person]: "An installer that needs admin rights asks with Windows' own prompt." } }),
  done: (op, result, _look, undone) => {
    if (undone) return <p className="cc-note" role="status">Rig put back the old versions it could.</p>;
    const each = appOutcomes(op, result.after, result.output);
    const ok = each.filter((e) => e.outcome === "updated").length;
    return (
      <div className="ap-done" role="status">
        <p className="cc-note"><b>{ok === each.length ? `All ${appsWord(ok)} updated.` : `${ok} of ${each.length} updated.`}</b>{ok < each.length && " The others stayed as they were."}</p>
        <ul className="cc-plain ap-done-list" aria-label="Each app">
          {each.map((e) => (
            <li key={e.item.id} data-ok={e.outcome === "updated" || undefined}>
              <span className="ap-done-dot" aria-hidden="true" />
              <b><AppName id={e.item.id} /></b> {e.outcome === "updated" ? `${e.item.from} → ${e.now ?? e.item.to}` : e.outcome === "notStarted" ? `not started${e.why ? `: ${e.why}` : ""}` : `didn't update${e.why ? `: ${e.why}` : ""}`}
            </li>
          ))}
        </ul>
      </div>
    );
  },
  back: () => APP_UPDATE_WORDS.undo,
  // The result leads with how many updated, not the first app's versions: each app's line is under it.
  readBack: (op, _before, after) => {
    if (after === undefined) return null;
    const ok = appOutcomes(op, after, undefined).filter((e) => e.outcome === "updated").length;
    return { name: "Apps", before: `${op.apps.length} to update`, after: `${ok} updated` };
  },
};

const WSL_DOES: Record<WslOp["action"], (op: WslOp) => string> = {
  install: (op) => `Installs ${op.distro} in WSL from Microsoft's own list.`,
  update: () => "Updates WSL itself from Microsoft.",
  shutdown: () => "Stops every Linux running in WSL now.",
  setDefault: (op) => `Makes ${op.distro} the Linux that opens when you type wsl.`,
  unregister: (op) => `Removes ${op.distro} from WSL, with every file in it.`,
};

const wsl: NativePart<WslOp> = {
  does: (op) => WSL_DOES[op.action](op),
  title: (op) => ({ install: `Installs ${op.distro}`, update: "Updates WSL", shutdown: "Shuts down WSL", setDefault: `Makes ${op.distro} the default Linux`, unregister: `Removes ${op.distro}` })[op.action],
  where: (op) => (op.distro ? [{ label: "Linux", value: op.distro }] : [{ label: "Part", value: "WSL" }]),
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  more: (op) => op.action === "install" ? <p className="cc-note">Once it's in, open {op.distro} from Start once to pick your Linux user name.</p>
    : op.action === "shutdown" ? <p className="cc-note">Anything unsaved in a running Linux is lost. Each starts again the next time you open it.</p>
    : op.action === "update" ? <p className="cc-note">Windows may ask for permission while it updates.</p> : null,
  // Only removing a Linux is red; the others' answer to "Can it be undone" is `undo` below.
  red: (op) => op.action === "unregister"
    ? { kind: "none", words: { head: `This deletes ${op.distro ?? "this Linux"} and every file in it.`, chip: "Deletes a Linux", word: "delete" }, undo: "No. Rig can't bring its files back. Copy out anything you want to keep first.", noUndo: true }
    : { kind: "lowers", undo: "Yes.", noUndo: op.action === "update" || op.action === "shutdown" },
  undo: (op) => op.action === "install" ? "Yes. Undo removes it again, with every file in it." : op.action === "setDefault" ? "Yes. Undo makes the one before the default again." : op.action === "update" ? "No. WSL can't go back to the version before." : "There's nothing to undo: each Linux starts again when you open it.",
  button: (op) => (op.action === "update" || op.action === "shutdown" ? "none" : undefined),
  done: (op, result, _look, undone) => (undone || op.action !== "install" ? null : <p className="cc-note" role="status">{result.output?.trim() || `${op.distro} is installed.`}</p>),
};

const windowsFeature: NativePart<WindowsFeatureOp> = {
  does: (op) => `Turns ${op.on ? "on" : "off"} ${FEATURES[op.feature].name}, the way Turn Windows features on or off does.`,
  title: (op) => `Turns ${op.on ? "on" : "off"} ${FEATURES[op.feature].name}`,
  where: (op) => [{ label: "Feature", value: FEATURES[op.feature].name, note: "Turn Windows features on or off" }],
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  more: (op) => (
    <>
      <p className="cc-note">{FEATURES[op.feature].does}{op.on && FEATURES[op.feature].caution ? ` ${FEATURES[op.feature].caution}` : ""}</p>
      <p className="cc-note">{DEV_WORDS.restart}</p>
    </>
  ),
  undo: (op) => `Yes. Undo turns it ${op.on ? "off" : "on"} again, and a restart finishes that too.`,
  done: (op, result, _look, undone) => (undone ? null : featureRestarts(featureLine(result.after))
    ? <p className="cc-note" role="status">{FEATURES[op.feature].name} is {op.on ? "on" : "off"} once you restart. Rig didn't restart your PC.</p>
    : <p className="cc-note" role="status">{FEATURES[op.feature].name} is {op.on ? "on" : "off"}.</p>),
};

const userPath: NativePart<UserPathOp> = {
  does: (op) => `Adds ${op.folder} to the end of your PATH, so programs in it run by name.`,
  title: () => "Adds a folder to your PATH",
  where: (op) => [{ label: "Folder", value: op.folder }, { label: "Where", value: "The end of your own PATH", note: "never the PC's, never ahead of another" }],
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  more: (op, read) => {
    const list = pathFolders(read);
    if (!read) return null;
    return (
      <ol className="ap-path cc-plain" aria-label="Your PATH after this change">
        {list.map((f, i) => <li key={`${i}:${f}`}>{f}</li>)}
        <li className="ap-path-new"><b>+ {op.folder}</b></li>
      </ol>
    );
  },
  undo: () => "Yes. Undo removes exactly this folder from your PATH.",
  done: (op, _result, _look, undone) => (undone ? null : <p className="cc-note" role="status">Programs you open from now on find what's in {op.folder}. A terminal that's open now needs opening again.</p>),
};

const folderAccess: NativePart<FolderAccessOp> = {
  does: (op) => `Gives your own account Full control of ${op.path} and what inside takes its permissions from it. Nobody else gets access, and the owner stays as it is.`,
  title: () => "Gives your account access to a folder",
  where: (op, read) => {
    const l = folderLine(read);
    return [{ label: "Folder", value: op.path }, ...(l ? [{ label: "Owner", value: l.owner, note: "stays as it is", ...(l.old ? { tone: "warn" as const } : {}) }] : [])];
  },
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  more: () => <p className="cc-note">This is what fixes "Access denied" on a drive from an old PC. Rig only adds your account: no other account, and no one else's access goes.</p>,
  undo: () => "Yes. Undo puts the folder's permissions back exactly as they were.",
  done: (op, result, _look, undone) => (undone ? null : <p className="cc-note" role="status">{result.output?.trim() || `Your account can open ${op.path} now.`}</p>),
};

const rowsOf = (op: NativeOp, before?: string, after?: string): NativeChange[] => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to }));

/** A screen's resolution, scale, HDR, whether it's the main one, or where it sits: kept only once the person chooses Keep. */
const display: NativePart<DisplayOp> = {
  does: displayDoes,
  title: (op) => {
    switch (op.set) {
      case "mode": return `Sets ${op.screen} to ${modeWords(op.width, op.height, op.hz)}`;
      case "scale": return `Sets ${op.screen}'s scale to ${op.scale}%`;
      case "hdr": return `Turns HDR ${op.hdr} on ${op.screen}`;
      case "main": return `Makes ${op.screen} the main screen`;
      case "place": return `Moves ${op.screen} ${SIDE_WORDS[op.side].toLowerCase()} ${op.beside}`;
    }
  },
  where: (op) => [{ label: "Screen", value: op.screen }],
  changes: rowsOf,
  // The result leads with the part that changed, short enough to read at a glance: the rate alone when the resolution stays.
  readBack: (op, before, after) => {
    const m = (l?: string) => /^(\d+)x(\d+)@(\d+)$/.exec(l?.trim() ?? "");
    const b = m(before), a = m(after);
    if (op.set !== "mode" || !b || !a) return null;
    return b[1] === a[1] && b[2] === a[2]
      ? { name: "Refresh rate", before: `${b[3]} Hz`, after: `${a[3]} Hz` }
      : { name: "Resolution", before: `${b[1]} × ${b[2]}`, after: `${a[1]} × ${a[2]}` };
  },
  more: () => <p className="cc-note">{`Once it changes, Rig asks whether to keep it. With no answer in ${KEEP_SECONDS} seconds it goes back by itself, so a screen that goes black comes back.`}</p>,
  undo: () => DISPLAY_WORDS.undo,
};

/** One keyboard, mouse or size setting, applied now. */
const input: NativePart<InputOp> = {
  does: inputDoes,
  title: (op) => {
    switch (op.set) {
      case "pointerSpeed": return `Sets pointer speed to ${op.value} of 20`;
      case "precision": return `Turns Enhance pointer precision ${op.on ? "on" : "off"}`;
      case "repeat": return "Changes how held keys repeat";
      case "cursorSize": return `Sets the pointer size to ${op.value} of 15`;
      case "textSize": return `Sets text size to ${op.value}%`;
      case "hotkey": return op.key === "none" ? "Stops keys switching the keyboard" : `Makes ${HOTKEY_WORDS[op.key]} switch keyboards`;
      case "removeKeyboard": return "Removes a keyboard";
    }
  },
  // The list under it names the setting; only a keyboard's id needs saying.
  where: (op) => (op.set === "removeKeyboard" ? [{ label: "Keyboard", value: op.keyboard }] : []),
  changes: rowsOf,
  more: (op) => (op.set === "removeKeyboard" ? <p className="cc-note">Your files and other keyboards stay as they are. Undo adds the same keyboard back.</p> : <p className="cc-note">It applies the moment you approve: no signing out.</p>),
};

/** One key of DirectX's own settings for every game. */
const directx: NativePart<DirectxOp> = {
  does: (op) => (op.on ? DIRECTX_KEYS[op.setting].on : DIRECTX_KEYS[op.setting].off),
  title: (op) => `Turns ${DIRECTX_KEYS[op.setting].name} ${op.on ? "on" : "off"}`,
  where: () => [{ label: "Where", value: "Settings, Display, Graphics" }],
  changes: rowsOf,
  more: () => <p className="cc-note">Games pick it up the next time they start. Rig changes only this one setting and keeps the others, like Auto HDR, as they are.</p>,
};

/** A speaker or microphone made the default for apps and calls, from the Devices tab's Sound tiles. */
const audioDefault: NativePart<AudioDefaultOp> = {
  does: (op) => (op.flow === "render"
    ? "Makes this speaker the one apps play through, for music, games and calls, the way Windows' sound settings do."
    : "Makes this microphone the one apps listen to, for calls and recording, the way Windows' sound settings do."),
  title: (op) => (op.flow === "render" ? "Changes the default speaker" : "Changes the default microphone"),
  where: (op, read) => { const s = soundLine(read); return s ? [{ label: op.flow === "render" ? "Speaker" : "Microphone", value: s.picked }] : []; },
  changes: rowsOf,
  // Windows' names run long ("Speakers (Realtek USB Audio)"), so the read back leads with the part before the brackets.
  readBack: (op, before, after) => {
    const b = soundLine(before)?.default, a = soundLine(after)?.default;
    const short = (n: string) => n.replace(/\s*\(.*\)\s*$/, "") || n;
    return b && a ? { name: op.flow === "render" ? "Default speaker" : "Default microphone", before: short(b), after: short(a) } : null;
  },
  done: (op, result, _look, undone) => {
    if (undone) return null;
    const now = soundLine(result.after)?.default;
    return <p className="cc-note" role="status">{now ? `${now} is the default ${op.flow === "render" ? "speaker" : "microphone"} now, for apps and calls.` : "Windows changed the default."}</p>;
  },
};

/** A paired Bluetooth device forgotten, from its row on the Devices tab. It's paired again in Windows. */
const bluetoothForget: NativePart<BluetoothForgetOp> = {
  does: () => FORGET_WORDS.does("the device"),
  title: () => "Forgets a Bluetooth device",
  where: (op, read) => [{ label: "Device", value: pairedName(read) ?? "Not paired now" }, { label: "Address", value: op.address.replace(/(..)(?!$)/g, "$1:") }],
  changes: rowsOf,
  red: () => ({ kind: "none", words: { head: FORGET_WORDS.head, chip: "Can't undo", word: "forget" }, undo: FORGET_WORDS.undo, noUndo: true }),
  done: () => <p className="cc-note" role="status">Windows forgot it. To use it again, put it in pairing mode and add it in Settings, Bluetooth &amp; devices.</p>,
  button: "none",
};

/** The default printer or a test page, from a printer's tile on the Devices tab. */
const printer: NativePart<PrinterOp> = {
  does: (op) => PRINTER_WORDS[op.action].does(op.printer),
  title: (op) => (op.action === "default" ? "Changes the default printer" : "Prints a test page"),
  where: (op, read) => [
    { label: "Printer", value: op.printer },
    ...(op.action === "testPage" && read?.includes(": ") ? [{ label: "Now", value: read.slice(read.lastIndexOf(": ") + 2), tone: /^Ready$/.test(read.slice(read.lastIndexOf(": ") + 2)) ? "ok" as const : "warn" as const }] : []),
  ],
  changes: (op, before, after) => (op.action === "testPage" ? [] : rowsOf(op, before, after)),
  still: (op) => (op.action === "testPage" ? "Nothing on this PC: it prints one page" : ""),
  undo: (op) => (op.action === "testPage" ? "Nothing to undo." : "Yes. Undo sets the default printer back, and whether Windows picks it."),
  done: (op, _result, _look, undone) => (undone ? null : op.action === "testPage"
    ? <p className="cc-note" role="status">{`Windows sent the test page to ${op.printer}. If nothing comes out, check the printer's own screen or lights.`}</p>
    : <p className="cc-note" role="status">{`${op.printer} is the default printer now. Windows won't change it by itself.`}</p>),
  button: (op) => (op.action === "testPage" ? "none" : undefined),
  nothing: (op) => op.action === "testPage",
};

/** Clearing a printer's stuck jobs, or removing a printer, from its tile. Neither has an undo. */
const printerAdmin: NativePart<PrinterAdminOp> = {
  does: (op) => PRINTER_WORDS[op.action].does(op.printer),
  title: (op) => (op.action === "clearJobs" ? "Clears stuck print jobs" : "Removes a printer"),
  where: (op) => [{ label: "Printer", value: op.printer }],
  changes: rowsOf,
  undo: (op) => (op.action === "clearJobs" ? "No. The jobs are cancelled: print them again from their app." : "No. Add it again from Settings, Bluetooth & devices, Printers & scanners."),
  red: (op) => (op.action === "remove"
    ? { kind: "none", words: { head: `This removes ${op.printer} from Windows, and Rig can't add it back.`, chip: "Can't undo", word: "remove" }, undo: "No. Add it again from Settings, Bluetooth & devices, Printers & scanners, Add device.", noUndo: true }
    : { kind: "none", words: { head: "This cancels the jobs, and Rig can't bring them back.", chip: "Can't undo", word: "clear" }, undo: "No. The jobs are cancelled: print them again from their app.", noUndo: true }),
  done: (op, result) => {
    if (op.action === "remove") return <p className="cc-note" role="status">{`${op.printer} is removed. Its driver stays in Windows, so adding it again is quick.`}</p>;
    const was = jobsLine(result.before), left = jobsLine(result.after);
    return <p className="cc-note" role="status">{left ? `${left} still waiting. Restart the PC to clear them.` : `Rig cancelled ${was === 1 ? "1 job" : `${was ?? "the"} jobs`}. Once the printer is ready, print them again from their app.`}</p>;
  },
  button: "none",
  nothing: true,
};

/** A device stopped from waking the PC, or an app's requests to keep it awake ignored, from the Sleep and wake tab. */
const wake: NativePart<WakeOp> = {
  does: (op) => ("device" in op
    ? (op.allow ? `Lets ${op.device} wake the PC from sleep again.` : `Stops ${op.device} waking the PC from sleep. It still works as usual while the PC is on.`)
    : (op.allow ? `Lets ${op.app} keep the PC awake again.` : `Tells Windows to ignore ${op.app} when it asks to keep the PC or its screen awake, so the PC sleeps on time.`)),
  title: (op) => ("device" in op ? WAKE_WORDS.deviceTitle(op.device, op.allow) : WAKE_WORDS.appTitle(op.app, op.allow)),
  where: (op) => ("device" in op ? [{ label: "Device", value: op.device }] : [{ label: "App", value: op.app }]),
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  more: (op) => ("app" in op && !op.allow ? <p className="cc-note">If it's downloading or playing something, that may stop once the PC sleeps. Undo lets it keep the PC awake again.</p> : null),
  back: (op) => ("device" in op ? (op.allow ? `Undo stops ${op.device} waking the PC again.` : `Undo lets ${op.device} wake the PC again.`) : (op.allow ? `Undo has Windows ignore ${op.app} again.` : `Undo lets ${op.app} keep the PC awake again.`)),
};

/** File History turned on to a drive, from the Safety tab's backup card. */
const fileHistory: NativePart<FileHistoryOp> = {
  does: (op) => `Turns on File History, which copies the folders in your user folder to ${op.drive}: every hour and keeps older versions.`,
  title: (op) => FILE_HISTORY_WORDS.title(op.drive),
  where: (op, read) => {
    const drive = read?.split("\n").find((l) => /^[A-Z]:\\/.test(l));
    return [{ label: "Copies to", value: drive ? drive.replace(/: Windows can copy to it,?/, ",").replace(/([\d,]+) GB free/, (_, gb: string) => `${spaceText(Number(gb.replace(/,/g, "")))} free`) : `${op.drive}:` }];
  },
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  more: (op, read, _pcName, _look, word = "PC") => {
    const now = fileHistoryLine(read);
    return (
      <>
        {now?.state === "on" && <p className="cc-note">File History copies to {fhDrive(now.target ?? "")} now. This moves it to {op.drive}:.</p>}
        <p className="cc-note">If {op.drive}: is inside this {word}, it keeps your files safe when the drive Windows is on fails, but not from theft, a fire or a power surge. A drive you keep elsewhere is safer.</p>
      </>
    );
  },
  done: (op, _result, _look, undone) => (undone
    ? <p className="cc-note" role="status">File History is off. The copies it made stay on {op.drive}:.</p>
    : <p className="cc-note" role="status">File History is on. Its first copy starts within the hour; keep {op.drive}: connected.</p>),
  back: (op) => `Undo turns File History off. The copies on ${op.drive}: stay.`,
};

/** Settings opened at Windows Backup, from the Safety tab. */
const openWindowsBackup: NativePart<OpenWindowsBackupOp> = {
  does: () => OPEN_BACKUP_WORDS.why,
  title: () => OPEN_BACKUP_WORDS.title,
  where: () => [{ label: "Opens", value: "Settings, Windows Backup" }],
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  undo: () => "Nothing to undo: Rig only opens Settings. Close it to leave everything as it is.",
  done: () => <p className="cc-note" role="status">Settings is open at Windows Backup. Choose what to back up there; nothing changes if you close it.</p>,
  button: "none",
  nothing: true,
};

/** A restart into Windows' recovery options, from the Safety tab's own button. */
const restartToRecovery: NativePart<RestartRecoveryOp> = {
  title: () => "Restarts into recovery options",
  where: () => [],
  changes: () => [{ place: RECOVERY_WORDS.row[0], before: RECOVERY_WORDS.row[1], after: RECOVERY_WORDS.row[2] }],
  more: (_op, read) => (firmwareSealed(read) ? <p className="cc-note cc-no" role="note">{sealedLine}</p> : null),
  red: (_op, word = "PC") => ({ kind: "lowers", words: { head: `This restarts your ${word} in one minute.`, chip: `Restarts the ${word}`, word: "restart" }, undo: "Cancel stops the restart during that minute.", noUndo: false }),
  confirm: (_op, read) => (firmwareSealed(read) ? recoveryKey : null),
};

/** One entry per kind of native op. A new op is one more entry here. */

const placesWords = (op: CleanupOp) => op.places.map((p) => CLEAN_WORDS[p].short);
const listOf = (w: string[]) => (w.length <= 1 ? w[0] ?? "" : `${w.slice(0, -1).join(", ")} and ${w[w.length - 1]}`);

/** Windows' own Disk Cleanup for the places the person ticked (Space.cs). The previous Windows is the only red one. */
const cleanup: NativePart<CleanupOp> = {
  does: (op) => op.places[0] === "windowsOld"
    ? "Has Windows' own Disk Cleanup remove the copy of your previous Windows that the last big update left."
    : `Has Windows' own Disk Cleanup clear ${listOf(placesWords(op))}.`,
  title: (op) => (op.places[0] === "windowsOld" ? "Removes the previous version of Windows" : `Clears ${op.places.length === 1 ? CLEAN_WORDS[op.places[0]].short : `${op.places.length} of Windows' places`}`),
  where: () => [{ label: "Done by", value: "Windows' own Disk Cleanup" }],
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  more: () => <p className="cc-note">{CLEANUP_WORDS.how}</p>,
  red: () => ({ kind: "none", words: { head: "This removes your previous Windows, and you can't go back to it.", chip: "Can't come back", word: "remove" }, undo: CLEANUP_WORDS.oldNoUndo, noUndo: true }),
  undo: () => CLEANUP_WORDS.noUndo,
  done: (op, result) => {
    const freed = cleanupFreed(result.before, result.after);
    return <p className="cc-note" role="status">{op.places[0] === "windowsOld" ? "Windows removed the previous version of Windows." : `Windows cleared ${listOf(placesWords(op))}.`}{freed != null && freed >= 0.1 ? ` That freed about ${spaceText(freed)}.` : ""}</p>;
  },
  button: "none",
  nothing: true,
};

/** Files to the Recycle Bin and back, or the Recycle Bin emptied: the shell's own delete, as the person (Space.cs). */
const recycle: NativePart<RecycleOp> = {
  does: (op) => (op.action === "empty" ? "Empties your Recycle Bin on every drive, the way Empty Recycle Bin does." : `Moves ${op.paths.length === 1 ? "it" : `these ${op.paths.length}`} to the Recycle Bin, the way Delete in File Explorer does.`),
  title: (op) => (op.action === "empty" ? "Empties the Recycle Bin" : `Sends ${op.paths.length === 1 ? fileName(op.paths[0]) : `${op.paths.length} items`} to the Recycle Bin`),
  where: (op) => op.action === "empty" ? [{ label: "Where", value: "Your Recycle Bin, every drive" }]
    : op.paths.length === 1 ? [{ label: "Item", value: fileName(op.paths[0]), full: op.paths[0] }] : [{ label: "Items", value: `${op.paths.length}`, full: op.paths.join("\n") }],
  changes: (op, before, after) => (nativeRows(op, before, after) ?? []).map(([place, was, to]) => ({ place, before: was, after: to })),
  more: (op) => op.action === "empty" ? <p className="cc-note">{RECYCLE_WORDS.emptyHow}</p> : (
    <>
      {op.paths.length > 1 && <ul className="cc-list" aria-label="What goes to the Recycle Bin">{op.paths.slice(0, 8).map((p) => <li key={p} title={p}>{fileName(p)}</li>)}{op.paths.length > 8 && <li className="faint">and {op.paths.length - 8} more</li>}</ul>}
      <p className="cc-note">{RECYCLE_WORDS.sendHow} The space comes back once the Recycle Bin is emptied.</p>
    </>
  ),
  red: (op) => (op.action === "empty"
    ? { kind: "none", words: { head: "This empties the Recycle Bin, and what's in it is gone for good.", chip: "Can't come back", word: "empty" }, undo: RECYCLE_WORDS.emptyUndo, noUndo: true }
    : { kind: "unsure", undo: RECYCLE_WORDS.sendUndo, noUndo: false }),
  back: () => "Put back moves each one from the Recycle Bin to where it was, as long as it's still there.",
  undo: (op) => (op.action === "empty" ? RECYCLE_WORDS.emptyUndo : RECYCLE_WORDS.sendUndo),
  done: (op, result, _look, undone) => {
    if (op.action === "empty") return <p className="cc-note" role="status">The Recycle Bin is empty. Its space is free again.</p>;
    if (undone) return <p className="cc-note" role="status">{op.paths.length === 1 ? "It's" : "They're"} back where {op.paths.length === 1 ? "it was" : "they were"}.</p>;
    const r = recycleRead(result.after);
    const left = r.here ?? 0;
    return <p className="cc-note" role="status">{left > 0 ? `${left} of ${op.paths.length} couldn't go: an app may have them open. ` : ""}In the Recycle Bin now. The space comes back once you empty it.</p>;
  },
  button: (op) => (op.action === "empty" ? "none" : "Put back"),
  busy: "Putting back…",
};

export const nativeParts: { [N in NativeOp["name"]]: NativePart<Extract<NativeOp, { name: N }>> } = { selftest, gpu, fileEdit, screen, firmware, restartToFirmware, protection, protectionKeep, clearTemp, moveKnownFolder, windowsUpdate, driverVersion, driverCleanup, diskSetup, memoryTest, restart, convertToGpt, restorePoint, openSystemRestore, driveCare, download, runInstaller, safeMode, wake, fileHistory, openWindowsBackup, restartToRecovery, netFix, appProcess, cleanup, recycle, audioDefault, bluetoothForget, printer, printerAdmin, display, input, directx, defenderScan, appUpdate, wsl, windowsFeature, userPath, folderAccess };

/** The op's kind, when this copy of Rig knows it. A newer Rig may send kinds this one doesn't. */
export const knownNative = (raw: unknown) => {
  const name = raw && typeof raw === "object" ? (raw as { name?: unknown }).name : undefined;
  return typeof name === "string" && Object.hasOwn(nativeParts, name);
};

/** The op as Rig keeps it, with the part that shows it and, for a screen step, the look it came from; or null when Rig can't use it. */
export function nativeOf(raw: unknown, looks?: ScreenLook[]): { op: NativeOp; part: NativePart<NativeOp>; look?: ScreenLook } | null {
  const op = canonicalNative(raw);
  if (typeof op === "string" || !knownNative(op)) return null;
  const look = op.name === "screen" ? looks?.find((l) => l.lookId === op.lookId) : undefined;
  return { op, part: nativeParts[op.name] as NativePart<NativeOp>, ...(look ? { look } : {}) };
}

/** Whether Rig won't put this native op back, by its part's own words. */
export function nativeNoUndo(raw: unknown): boolean {
  const n = nativeOf(raw);
  const nothing = n?.part.nothing;
  return !!n?.part.red?.(n.op).noUndo || (typeof nothing === "function" ? nothing(n!.op) : !!nothing);
}

/** Whether Undo can put a step that ran back: one of Rig's recipes can, a command or op only with a way back. */
export function stepCanUndo(s: HelperStep | RecipeStep): boolean {
  if (s.kind === "recipe") return true;
  if (s.kind === "command") return undoPlan(s.cmd, []).kind !== "none";
  if (nativeNoUndo(s.op)) return false;
  const part = nativeParts[s.op.name] as { button?: string | ((op: unknown) => string | undefined) };
  return (typeof part.button === "function" ? part.button(s.op) : part.button) !== "none";
}

/** Rig's own sentence on a native op, when its kind makes one, or null. */
export function nativeOwnDoes(raw: unknown): string | null {
  const n = nativeOf(raw);
  return n?.part.does?.(n.op) ?? null;
}

/** Claude's sentence on a native op, whatever its kind. */
export const nativeDoes = (raw: unknown): string => {
  const does = raw && typeof raw === "object" ? (raw as { does?: unknown }).does : undefined;
  return typeof does === "string" ? does : "";
};

/** An app by the name Windows shows for it, where Rig has read it, with its id on hover. */
function AppName({ id }: { id: string }) {
  const name = useAppNames()?.get(id.toLowerCase());
  return name ? <span title={id}>{name}</span> : <>{id}</>;
}

/** Each value as "place: before → after". */
export function ChangeList({ changes, label = "What changes" }: { changes: NativeChange[]; label?: string }) {
  const names = useAppNames();
  return (
    <ul className="cc-list" aria-label={label}>
      {changes.map((c) => (
        <li key={c.place} className="cc-edit">
          {names?.has(c.place.toLowerCase()) ? <span><AppName id={c.place} />:</span> : <Claim text={`${c.place}:`} max={64} />}
          <span className="cc-values">
            <span className="cc-before" title={clip(c.before, 40) !== c.before ? c.before : undefined}>{clip(c.before, 40)}</span>
            <span className="cc-arrow" aria-hidden="true">→</span><span className="sr-only"> changed to </span>
            <b title={clip(c.after, 40) !== c.after ? c.after : undefined}>{clip(c.after, 40)}</b>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Where a native op changes things, and each value it changes, as the helper read it. */
export function NativeWhat({ op, part, read, look }: { op: NativeOp; part: NativePart<NativeOp>; read?: string; look?: ScreenLook }) {
  return (
    <>
      {part.where(op, read, look).map((w) => (
        <p key={w.label} className="cc-where-line">
          <span className="cc-tag">{w.label}</span> {w.tone ? <span className={`chip ${w.tone}`}>{w.value}</span> : <b>{w.value}</b>}{w.note && <span className="faint"> ({w.note})</span>}
          {w.full && w.full !== w.value && <Claim className="cc-where" text={w.full} max={96} />}
        </p>
      ))}
      {part.still?.(op) ? <p className="cc-still">{part.still(op)}</p> : <ChangeList changes={part.changes(op, read, undefined, look)} />}
    </>
  );
}
