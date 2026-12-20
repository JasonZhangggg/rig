// Safe Mode at the next start: the safeMode native op. The helper (SafeMode.cs) runs only Windows' own
// `bcdedit /set {current} safeboot minimal` to turn it on and `bcdedit /deletevalue {current} safeboot` to turn it off,
// behind Windows' permission prompt, reading the setting before and after. It never restarts the PC. Ask is told to prefer
// it to a bcdedit command, which Rig also allows as a red card.

import type { NativeRule } from "./change";
import type { DiffRow } from "./model";

export interface SafeModeOp {
  name: "safeMode";
  /** True: Windows starts in Safe Mode at each restart until it's turned off. False: it starts as usual again. */
  on: boolean;
}

export const SAFE_MODE_WORDS = {
  op: "A Safe Mode step needs on: true to make Windows start in Safe Mode, or on: false to make it start as usual again.",
  tierOn: "Windows starts in Safe Mode at every restart until this is turned off again. Rig never restarts the PC itself.",
  tierOff: "Windows starts as usual at the next restart.",
  title: (on: boolean) => (on ? "Turned on Safe Mode at the next start" : "Turned off Safe Mode at the next start"),
  place: "Next restart",
  safe: "Safe Mode",
  usual: "Windows as usual",
  inSafeMode: "In Safe Mode most apps don't start, Rig's helper among them, and the internet may not work.",
  howOff: "To turn it off again, open Rig after the restart and use its card, or open System Configuration (msconfig), go to Boot and untick Safe boot.",
  notice: "Windows is set to start in Safe Mode at the next restart.",
} as const;

/** The helper's read: "Next restart: Safe Mode (minimal)" or "Next restart: Windows as usual", then the drive encryption line. */
export const safeModeNext = (read: string | undefined) => /^Next restart: (.+)$/m.exec(read ?? "")?.[1]?.trim();

export const safeModeRule: NativeRule<SafeModeOp> = {
  canonical: (raw) => (typeof raw.on === "boolean" ? { name: "safeMode", on: raw.on } : SAFE_MODE_WORDS.op),
  tier: () => 3,
  admin: true,
  reasons: (op) => [op.on ? SAFE_MODE_WORDS.tierOn : SAFE_MODE_WORDS.tierOff],
  title: (op) => SAFE_MODE_WORDS.title(op.on),
  rows: (op, before, after): DiffRow[] => [[
    SAFE_MODE_WORDS.place,
    safeModeNext(before) ?? (op.on ? SAFE_MODE_WORDS.usual : SAFE_MODE_WORDS.safe),
    safeModeNext(after) ?? (op.on ? SAFE_MODE_WORDS.safe : SAFE_MODE_WORDS.usual),
  ]],
};
