// Keyboard, mouse and ease of use, on the Windows settings page: the keyboards Windows switches between and the keys
// that switch them, pointer speed and Enhance pointer precision, key repeat, and the size of the pointer and of text.
//
// Read by the helper's worker as the person, through the calls Windows' own Settings uses (helper/RigHelper/InputSettings.cs,
// `step.input`): it changes nothing. Each change is the native op `input`, made by the worker with SystemParametersInfo
// and its "tell every window" flag, so it applies the moment it's approved, not after signing out like a registry
// recipe. A keyboard is removed and added back with InstallLayoutOrTip, Windows' own call for it. Each one notes how it
// was, and Undo puts that back exactly.

import type { NativeRule } from "./change";

/** One keyboard Windows switches between: a language and its layout, as "0409:00000409". */
export interface Keyboard {
  id: string;
  /** "English (United States)". */
  language: string;
  /** "US", "United Kingdom". */
  layout: string;
}

export type Hotkey = "altShift" | "ctrlShift" | "grave" | "none";
export const HOTKEYS: readonly Hotkey[] = ["altShift", "ctrlShift", "grave", "none"];
export const HOTKEY_WORDS: Record<Hotkey, string> = { altShift: "Left Alt + Shift", ctrlShift: "Ctrl + Shift", grave: "The ` key", none: "Off" };

export interface InputRead {
  keyboards: Keyboard[];
  /** The keys that switch between languages, or null when Windows didn't say. */
  hotkey: Hotkey | null;
  /** 1 to 20; Windows' own is 10. */
  pointerSpeed: number | null;
  precision: boolean | null;
  /** 0 to 3: 250 ms to 1 s before a held key repeats. */
  repeatDelay: number | null;
  /** 0 to 31: how fast it repeats. */
  repeatRate: number | null;
  /** 1 to 15; 1 is Windows' own size. */
  cursorSize: number | null;
  /** 100 to 225 percent. */
  textSize: number | null;
}

export const POINTER_DEFAULT = 10;
/** A keyboard layout ("0409:00000409") or an input method, like Japanese ("0411:{CLSID}{profile}"). */
export const KEYBOARD_ID = /^[0-9A-Fa-f]{4}:(?:[0-9A-Fa-f]{8}|\{[0-9A-Fa-f-]{36}\}\{[0-9A-Fa-f-]{36}\})$/;

const whole = (v: unknown, min: number, max: number): number | null => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null);
const TEXT = /^[^\x00-\x1f]{1,80}$/;

/** The helper's `step.input` answer, read as outside data. */
export function cleanInput(raw: unknown): InputRead {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const keyboards: Keyboard[] = [];
  for (const k of Array.isArray(o.keyboards) ? o.keyboards.slice(0, 16) : []) {
    if (!k || typeof k !== "object") continue;
    const kk = k as Record<string, unknown>;
    if (typeof kk.id !== "string" || !KEYBOARD_ID.test(kk.id) || keyboards.some((x) => x.id.toUpperCase() === (kk.id as string).toUpperCase())) continue;
    keyboards.push({ id: kk.id.toUpperCase(), language: typeof kk.language === "string" && TEXT.test(kk.language) ? kk.language : kk.id.slice(0, 4), layout: typeof kk.layout === "string" && TEXT.test(kk.layout) ? kk.layout : "" });
  }
  return {
    keyboards,
    hotkey: (HOTKEYS as readonly unknown[]).includes(o.hotkey) ? (o.hotkey as Hotkey) : null,
    pointerSpeed: whole(o.pointerSpeed, 1, 20),
    precision: typeof o.precision === "boolean" ? o.precision : null,
    repeatDelay: whole(o.repeatDelay, 0, 3),
    repeatRate: whole(o.repeatRate, 0, 31),
    cursorSize: whole(o.cursorSize, 1, 15),
    textSize: whole(o.textSize, 100, 225),
  };
}

export const keyboardWords = (k: Keyboard) => (k.layout && !k.language.includes(k.layout) ? `${k.language} · ${k.layout}` : k.language);
export const repeatDelayWords = (d: number) => (d === 3 ? "1 s" : `${250 * (d + 1)} ms`);

// ----- The native op -----

export type InputOp =
  | { name: "input"; set: "pointerSpeed"; value: number }
  | { name: "input"; set: "precision"; on: boolean }
  | { name: "input"; set: "repeat"; delay: number; rate: number }
  | { name: "input"; set: "cursorSize"; value: number }
  | { name: "input"; set: "textSize"; value: number }
  | { name: "input"; set: "hotkey"; key: "altShift" | "ctrlShift" | "none" }
  | { name: "input"; set: "removeKeyboard"; keyboard: string };

export const INPUT_SETS = ["pointerSpeed", "precision", "repeat", "cursorSize", "textSize", "hotkey", "removeKeyboard"] as const;

function canonical(raw: Record<string, unknown>): InputOp | string {
  switch (raw.set) {
    case "pointerSpeed": { const v = whole(raw.value, 1, 20); return v ? { name: "input", set: "pointerSpeed", value: v } : "value must be a whole number from 1 to 20."; }
    case "precision": return typeof raw.on === "boolean" ? { name: "input", set: "precision", on: raw.on } : "on must be true or false.";
    case "repeat": {
      const delay = whole(raw.delay, 0, 3), rate = whole(raw.rate, 0, 31);
      return delay !== null && rate !== null ? { name: "input", set: "repeat", delay, rate } : "delay must be 0 to 3 and rate 0 to 31.";
    }
    case "cursorSize": { const v = whole(raw.value, 1, 15); return v ? { name: "input", set: "cursorSize", value: v } : "value must be a whole number from 1 to 15."; }
    case "textSize": { const v = whole(raw.value, 100, 225); return v ? { name: "input", set: "textSize", value: v } : "value must be a whole number from 100 to 225."; }
    case "hotkey": return raw.key === "altShift" || raw.key === "ctrlShift" || raw.key === "none" ? { name: "input", set: "hotkey", key: raw.key } : "key must be altShift, ctrlShift or none.";
    case "removeKeyboard": return typeof raw.keyboard === "string" && KEYBOARD_ID.test(raw.keyboard) ? { name: "input", set: "removeKeyboard", keyboard: raw.keyboard.toUpperCase() } : "keyboard must be its id, like 0809:00000809.";
    default: return "set must be pointerSpeed, precision, repeat, cursorSize, textSize, hotkey or removeKeyboard.";
  }
}

export const INPUT_WORDS = {
  why: "A setting Windows' own Settings changes, applied now. Rig notes how it was and puts it back exactly.",
  removeWhy: "Takes a keyboard out of the ones Windows switches between, as Settings, Language does. Undo adds the same keyboard back.",
};

const PLACE: Record<InputOp["set"], string> = {
  pointerSpeed: "Pointer speed", precision: "Enhance pointer precision", repeat: "Key repeat", cursorSize: "Pointer size",
  textSize: "Text size", hotkey: "Keys that switch keyboards", removeKeyboard: "Keyboards",
};

export function inputTitle(op: InputOp): string {
  switch (op.set) {
    case "pointerSpeed": return `Set pointer speed to ${op.value} of 20`;
    case "precision": return `Turned Enhance pointer precision ${op.on ? "on" : "off"}`;
    case "repeat": return `Set key repeat to wait ${repeatDelayWords(op.delay)}, speed ${op.rate} of 31`;
    case "cursorSize": return `Set the pointer size to ${op.value} of 15`;
    case "textSize": return `Set text size to ${op.value}%`;
    case "hotkey": return op.key === "none" ? "Stopped keys switching the keyboard" : `Set ${HOTKEY_WORDS[op.key]} to switch keyboards`;
    case "removeKeyboard": return `Removed a keyboard (${op.keyboard})`;
  }
}

export function inputDoes(op: InputOp): string {
  switch (op.set) {
    case "pointerSpeed": return `Sets how far the pointer moves for each move of the mouse to ${op.value} of 20 (Windows' own is ${POINTER_DEFAULT}).`;
    case "precision": return op.on ? "Turns on Enhance pointer precision: the pointer goes further when you move the mouse fast." : "Turns off Enhance pointer precision, so the same mouse move always moves the pointer the same distance. Many gamers prefer it off.";
    case "repeat": return `Sets how long a held key waits before it repeats (${repeatDelayWords(op.delay)}) and how fast it repeats then (${op.rate} of 31).`;
    case "cursorSize": return `Makes the mouse pointer size ${op.value} of 15${op.value === 1 ? ", Windows' own size" : ""}.`;
    case "textSize": return `Makes text in Windows and apps ${op.value}% of its size. Apps that are open may need closing and opening again to show it.`;
    case "hotkey": return op.key === "none"
      ? "Stops Left Alt + Shift and Ctrl + Shift from switching the keyboard, so a slip can't change what your keys type. Windows key + Space still switches."
      : `Makes ${HOTKEY_WORDS[op.key]} switch between keyboards.`;
    case "removeKeyboard": return "Takes this keyboard out of the ones Windows switches between, so your keys can't end up typing its letters.";
  }
}

// What the helper's Preview prints (InputSettings.cs):
//   pointerSpeed "10"; precision "on"/"off"; repeat "1/31"; cursorSize "1"; textSize "100";
//   hotkey "altShift" (one of HOTKEYS); removeKeyboard "0409:00000409=English (United States)|US; 0809:00000809=..."

/** A Preview line as the person reads it. */
export function inputLineWords(op: InputOp, line: string | undefined): string {
  const t = line?.trim() ?? "";
  if (!t) return "As it is now";
  switch (op.set) {
    case "pointerSpeed": case "cursorSize": return /^\d+$/.test(t) ? `${t} of ${op.set === "pointerSpeed" ? 20 : 15}` : t;
    case "precision": return t === "on" ? "On" : t === "off" ? "Off" : t;
    case "repeat": { const m = /^(\d)\/(\d+)$/.exec(t); return m ? `Wait ${repeatDelayWords(Number(m[1]))}, speed ${m[2]} of 31` : t; }
    case "textSize": return /^\d+$/.test(t) ? `${t}%` : t;
    case "hotkey": return (HOTKEYS as readonly string[]).includes(t) ? HOTKEY_WORDS[t as Hotkey] : t;
    case "removeKeyboard": return keyboardsLine(t).map(keyboardWords).join(", ") || "None";
  }
}

/** The keyboards in a removeKeyboard Preview line. */
export function keyboardsLine(line: string): Keyboard[] {
  return line.split("; ").map((part) => /^([0-9A-F]{4}:(?:[0-9A-F]{8}|\{[0-9A-F-]{36}\}\{[0-9A-F-]{36}\}))=([^|]*)\|(.*)$/i.exec(part.trim())).filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ id: m[1].toUpperCase(), language: m[2], layout: m[3] }));
}

function afterWords(op: InputOp, before: string | undefined): string {
  switch (op.set) {
    case "pointerSpeed": return `${op.value} of 20`;
    case "precision": return op.on ? "On" : "Off";
    case "repeat": return `Wait ${repeatDelayWords(op.delay)}, speed ${op.rate} of 31`;
    case "cursorSize": return `${op.value} of 15`;
    case "textSize": return `${op.value}%`;
    case "hotkey": return HOTKEY_WORDS[op.key];
    case "removeKeyboard": return keyboardsLine(before ?? "").filter((k) => k.id !== op.keyboard).map(keyboardWords).join(", ") || "None";
  }
}

export const inputRule: NativeRule<InputOp> = {
  canonical,
  // Each is put back exactly by Rig's own code; a removed keyboard is added back. The helper gives the same.
  tier: () => 1,
  reasons: (op) => [op.set === "removeKeyboard" ? INPUT_WORDS.removeWhy : INPUT_WORDS.why],
  title: inputTitle,
  rows: (op, before, after) => [[PLACE[op.set], inputLineWords(op, before), after === undefined ? afterWords(op, before) : inputLineWords(op, after)]],
};

/** The line the helper would read for this op: the demo reads the same way. */
export function inputLine(op: InputOp, r: InputRead): string {
  switch (op.set) {
    case "pointerSpeed": return String(r.pointerSpeed ?? "");
    case "precision": return r.precision == null ? "" : r.precision ? "on" : "off";
    case "repeat": return r.repeatDelay == null || r.repeatRate == null ? "" : `${r.repeatDelay}/${r.repeatRate}`;
    case "cursorSize": return String(r.cursorSize ?? "");
    case "textSize": return String(r.textSize ?? "");
    case "hotkey": return r.hotkey ?? "";
    case "removeKeyboard": return r.keyboards.map((k) => `${k.id}=${k.language}|${k.layout}`).join("; ");
  }
}

/** What a change does to the settings, as Windows would leave them: the demo applies it with this. */
export function withInputChange(r: InputRead, op: InputOp, removed?: Keyboard): InputRead {
  switch (op.set) {
    case "pointerSpeed": return { ...r, pointerSpeed: op.value };
    case "precision": return { ...r, precision: op.on };
    case "repeat": return { ...r, repeatDelay: op.delay, repeatRate: op.rate };
    case "cursorSize": return { ...r, cursorSize: op.value };
    case "textSize": return { ...r, textSize: op.value };
    case "hotkey": return { ...r, hotkey: op.key };
    case "removeKeyboard": return { ...r, keyboards: removed ? r.keyboards : r.keyboards.filter((k) => k.id !== op.keyboard) };
  }
}

/** Why a keyboard can't be removed, or null: Windows needs one to type with. The helper checks the same. */
export function removeProblem(r: InputRead, id: string): string | null {
  if (!r.keyboards.some((k) => k.id === id.toUpperCase())) return "That keyboard isn't one Windows switches between now.";
  return r.keyboards.length <= 1 ? "It's the only keyboard, and Windows needs one to type with." : null;
}

/** The settings in one line, for the PC block Ask reads. */
export function inputForModel(r: InputRead): string {
  const parts = [
    r.keyboards.length ? `keyboards ${r.keyboards.map((k) => `${keyboardWords(k)} (${k.id})`).join(", ")}` : "",
    r.hotkey ? `switch keys ${HOTKEY_WORDS[r.hotkey]}` : "",
    r.pointerSpeed != null ? `pointer speed ${r.pointerSpeed}/20` : "",
    r.precision != null ? `pointer precision ${r.precision ? "on" : "off"}` : "",
    r.repeatDelay != null && r.repeatRate != null ? `key repeat delay ${r.repeatDelay}/3 rate ${r.repeatRate}/31` : "",
    r.cursorSize != null ? `pointer size ${r.cursorSize}/15` : "",
    r.textSize != null ? `text size ${r.textSize}%` : "",
  ];
  return parts.filter(Boolean).join("; ");
}
