// What a person can do to one device from its row on My PC's Devices tab, each through Rig's usual card.
//
// Restart and Reinstall are plain commands on Windows' own pnputil, with the rows commands.json already has
// (`/restart-device` tier 2, `/remove-device` tier 3, `/scan-devices` tier 2). Neither can be undone (a restart has
// nothing to put back, and a reinstall removes the device for Windows to find again), so the checker makes both red
// cards, with the exact script, a restore point and the typed word. Each script stops first, without changing anything,
// for a kind of device Windows needs to run (the same list the device shorthand keeps), so a disk or the processor
// can't be restarted or removed from here.
//
// Forget is the native op `bluetoothForget`: Windows' own BluetoothRemoveDevice for one paired device, by its address,
// as the person (helper/RigHelper/BluetoothForget.cs). It can't be undone: the device is paired again from Windows'
// Bluetooth page, so it's tier 3 too.

import type { Command, NativeRule } from "./change";
import { type Device, problemWords } from "./devices";
import { endpointFlow } from "./sound";
import { NEEDED_CLASSES } from "./shorthands/device";
import { plain, quote } from "./shorthands/text";

export type DeviceAction = "restart" | "reinstall";

/** What each does, in the words the menu, the card and Ask use. */
export const DEVICE_ACTION_WORDS: Record<DeviceAction, { label: string; title: (name: string) => string; does: (name: string) => string; done: (name: string) => string; why: string }> = {
  restart: {
    label: "Restart this device",
    title: (n) => `Restart ${n}`,
    done: (n) => `Restarted ${n}`,
    does: (n) => `Restarts ${n}: Windows stops it and starts it again, the way unplugging it would. Nothing else changes.`,
    why: "It's gone for a few seconds while Windows starts it again. Rig can't undo a restart, so it asks you to type the word.",
  },
  reinstall: {
    label: "Reinstall",
    title: (n) => `Reinstall ${n}`,
    done: (n) => `Reinstalled ${n}`,
    does: (n) => `Removes ${n} from Windows and has Windows look for it again, so it sets it up fresh with its driver. Its settings in Windows start over.`,
    why: "Windows sets it up again by itself, which can take a minute. Rig can't put the old setup back, so it asks you to type the word.",
  },
};

/** Device Manager's problem codes that a restart of the device usually clears, and those a fresh setup does. */
const RESTART_CLEARS = new Set([10, 43, 50, 54]);
const REINSTALL_CLEARS = new Set([1, 3, 18, 19, 31, 37, 39, 40]);

/** The action that fits a device's problem code, as the finding's main button, or null when steps fit better. */
export function actionForProblem(code: number | undefined): DeviceAction | null {
  if (!code) return null;
  return RESTART_CLEARS.has(code) ? "restart" : REINSTALL_CLEARS.has(code) ? "reinstall" : null;
}

/** The start of an instance id for a device on Rig's tab that pnputil can restart: not a screen (its id is its name), not a drive. */
const DRIVE_ID = /^(scsi\\disk|usbstor\\|storage\\|ide\\)/i;

/** A device instance id pnputil can take: no wildcard, quote or space trick, letters before its first backslash. */
const okId = (id: string) => id.length >= 3 && id.length <= 400 && plain(id) && !/[*?[\]`'"]/.test(id) && !id.includes("\\\\") && id === id.trim() && /^[A-Za-z][A-Za-z0-9_]*\\./.test(id);

/** Which actions a device's row offers. A screen, a drive, the PC's own Bluetooth radio and an id Rig can't quote get none. */
export function deviceActions(d: Device): DeviceAction[] {
  if (d.kind === "monitor" || !okId(d.id) || DRIVE_ID.test(d.id)) return [];
  return ["restart", "reinstall"];
}

const list = (xs: readonly string[]) => `@(${xs.map(quote).join(", ")})`;

/**
 * The command for one action on one device: it reads the device, stops when it's a kind Windows needs to run, then runs
 * pnputil. `name` is the name the tab showed, for the card's sentence.
 */
export function deviceActionCommand(action: DeviceAction, id: string, name: string): Command | string {
  if (!okId(id)) return "Rig can't name this device safely in a command.";
  if (DRIVE_ID.test(id)) return "Rig doesn't restart or reinstall drives from here, so nothing on them is cut off mid-write.";
  const at = quote(id);
  const guard = [
    `$d = Get-PnpDevice -InstanceId ${at} -ErrorAction Stop`,
    `if ($d.Class -in ${list(NEEDED_CLASSES)}) { throw ${quote("Windows needs this device to run, so Rig won't restart or remove it.")} }`,
  ];
  const run = action === "restart"
    ? [...guard, `pnputil /restart-device ${at}`]
    : [...guard, `pnputil /remove-device ${at}`, "pnputil /scan-devices"];
  return {
    does: DEVICE_ACTION_WORDS[action].does(name.replace(/\s+/g, " ").trim().slice(0, 80) || "this device"),
    read: `Get-PnpDevice -InstanceId ${at} | Format-List -Property FriendlyName, Class, Status, Problem, InstanceId`,
    run: run.join("\n"),
    touches: [{ kind: "device", name: id }],
  };
}

// ----- Forget a Bluetooth device -----

export interface BluetoothForgetOp {
  name: "bluetoothForget";
  /** The device's Bluetooth address: 12 hex digits, capitals, no separators. */
  address: string;
}

/** A paired Bluetooth device's address from its instance id (BTHENUM\DEV_A0B1C2D3E4F5\… or BTHLE\DEV_…), or null for the PC's own radio or a service under a device. */
export function bluetoothAddress(id: string): string | null {
  return /^BTH(?:ENUM|LE)\\DEV_([0-9A-F]{12})\\/i.exec(id)?.[1]?.toUpperCase() ?? null;
}

export const FORGET_WORDS = {
  title: (n: string) => `Forget ${n}`,
  done: "Forgot a Bluetooth device",
  does: (n: string) => `Has Windows forget ${n}: it's unpaired and disconnects. To use it again, pair it again from Windows' Bluetooth page.`,
  why: "Rig can't pair it again for you: you do that from Windows' Bluetooth page, with the device in pairing mode.",
  head: "This unpairs the device, and Rig can't pair it again.",
  undo: "No. Pair it again from Settings, Bluetooth & devices, Add device, with the device in pairing mode.",
  page: "ms-settings:bluetooth",
} as const;

function canonicalForget(raw: Record<string, unknown>): BluetoothForgetOp | string {
  const a = typeof raw.address === "string" ? raw.address.replace(/[:-]/g, "").trim().toUpperCase() : "";
  return /^[0-9A-F]{12}$/.test(a) && a !== "000000000000" ? { name: "bluetoothForget", address: a } : "address must be the device's Bluetooth address, 12 hex digits like A0B1C2D3E4F5.";
}

/** The helper's line: "Paired: WH-1000XM5" or "Not paired". */
export const pairedName = (line: string | undefined) => /^Paired: (.+)$/.exec(line?.trim() ?? "")?.[1] ?? null;

export const bluetoothForgetRule: NativeRule<BluetoothForgetOp> = {
  canonical: canonicalForget,
  tier: () => 3,
  reasons: () => [FORGET_WORDS.why],
  title: () => FORGET_WORDS.done,
  rows: (_op, before, after) => [["Bluetooth", pairedName(before) ? "Paired" : before?.trim() || "As it is now", after === undefined ? "Not paired" : pairedName(after) ? "Still paired" : "Not paired"]],
};

/** A problem finding's button: the action that fits its code, for a device that offers it. */
export function findingAction(d: Device | undefined): DeviceAction | null {
  if (!d) return null;
  const a = actionForProblem(d.problem);
  return a && deviceActions(d).includes(a) ? a : null;
}

/** What a device action will say on the finding's button. */
export const findingLabel = (a: DeviceAction) => (a === "restart" ? "Restart it" : "Reinstall it");

/** The device's problem in the words the card's "why" keeps. */
export const problemWhy = (d: Device) => (d.problem ? `${d.name} ${problemWords(d.problem).short}.` : `You chose this from ${d.name}'s row on the Devices tab.`);

/** A sound device on the tab: an endpoint's instance id, for its row's menu. */
export const isEndpointDevice = (id: string) => /^SWD\\MMDEVAPI\\/i.test(id) && endpointFlow(id.slice("SWD\\MMDEVAPI\\".length).toLowerCase()) !== null;
