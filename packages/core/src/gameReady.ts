// Ready for games: the Windows settings that matter for frame rate and stutter, gathered on the Games page as one
// verdict ("Ready for games: 5 of 7") with each setting's value now, what Rig suggests and its own change.
//
// Each change goes through the machinery that already owns it, so nothing here runs anything itself:
//   Game Mode          the catalog fix windows.gameMode
//   GPU scheduling     the recipe hags (HwSchMode), after a restart
//   Windowed games     the native op `directx` (below): one key of DirectX's own settings string
//   Variable refresh   the native op `directx`
//   Game Bar captures  the recipe backgroundRecording (Game Bar's record-what-happened, which records all the time)
//   Power plan         the catalog fix power.plan
//   Refresh rate       the catalog fix display.refreshRate
// The values are read with one fixed read-only script (gameReadyScript), as the person, and need no approval.
//
// Windows keeps "Optimizations for windowed games" and "Variable refresh rate" in one text value,
// HKCU\Software\Microsoft\DirectX\UserGpuPreferences\DirectXUserGlobalSettings, like "SwapEffectUpgradeEnable=1;VRROptimizeEnable=0;".
// A registry recipe would write the whole text and wipe the other keys in it (Auto HDR among them), so the `directx`
// op is the helper's own code: it changes the one key, keeps the rest as they were, and Undo writes back the exact text.

import { refreshFix, type ActionCall } from "./actions";
import type { NativeRule, Step } from "./change";
import type { RecipeStep } from "./shorthand";
import type { FirmwareState } from "./biosCard";
import type { HelpLink } from "./model";

// ----- The native op -----

export type DirectxKey = "windowedGames" | "vrr";
export const DIRECTX_KEYS: Record<DirectxKey, { key: string; name: string; on: string; off: string }> = {
  windowedGames: {
    key: "SwapEffectUpgradeEnable", name: "Optimizations for windowed games",
    on: "Turns on Optimizations for windowed games, so games in a window or borderless window show frames sooner, as in full screen.",
    off: "Turns off Optimizations for windowed games.",
  },
  vrr: {
    key: "VRROptimizeEnable", name: "Variable refresh rate",
    on: "Turns on Windows' variable refresh rate for games that don't ask for it themselves, so a G-SYNC or FreeSync screen keeps them smooth.",
    off: "Turns off Windows' variable refresh rate for games that don't ask for it themselves.",
  },
};

/** One key of DirectX's own settings for every game, on or off. The rest of its settings stay as they are. */
export interface DirectxOp { name: "directx"; setting: DirectxKey; on: boolean }

function canonical(raw: Record<string, unknown>): DirectxOp | string {
  if (raw.setting !== "windowedGames" && raw.setting !== "vrr") return "setting must be windowedGames or vrr.";
  return typeof raw.on === "boolean" ? { name: "directx", setting: raw.setting, on: raw.on } : "on must be true or false.";
}

// The helper's Preview prints the key's value: "on", "off", or "not set" (Windows decides).
const lineWords = (line: string | undefined) => {
  const t = line?.trim();
  return t === "on" ? "On" : t === "off" ? "Off" : t === "not set" ? "Not set (Windows decides)" : t || "As it is now";
};

export const directxRule: NativeRule<DirectxOp> = {
  canonical,
  // The helper writes back the exact text on undo. It gives the same tier.
  tier: () => 1,
  reasons: () => ["A graphics setting from Settings, Display, Graphics. Rig changes only this one key and puts back the exact value on undo. Games pick it up the next time they start."],
  title: (op) => `Turned ${DIRECTX_KEYS[op.setting].name} ${op.on ? "on" : "off"}`,
  rows: (op, before, after) => [[DIRECTX_KEYS[op.setting].name, lineWords(before), after === undefined ? (op.on ? "On" : "Off") : lineWords(after)]],
};

/** What one key reads in DirectX's settings text: on, off, or null when it isn't there. */
export function directxValue(text: string | null | undefined, setting: DirectxKey): boolean | null {
  const m = new RegExp(`(?:^|;)\\s*${DIRECTX_KEYS[setting].key}=(\\d+)`).exec(text ?? "");
  return m ? m[1] !== "0" : null;
}

/** The settings text with one key set and the others kept, as the helper writes it. */
export function withDirectx(text: string | null | undefined, setting: DirectxKey, on: boolean): string {
  const key = DIRECTX_KEYS[setting].key;
  const parts = (text ?? "").split(";").map((p) => p.trim()).filter(Boolean).filter((p) => !p.startsWith(`${key}=`));
  return [...parts, `${key}=${on ? 1 : 0}`].map((p) => `${p};`).join("");
}

// ----- The read -----

/** What the read prints, one value per line, nothing for a value that isn't set. `end=1` says the whole script ran. */
export const gameReadyScript = [
  "Get-ItemProperty -LiteralPath 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers' -Name 'HwSchMode' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty 'HwSchMode' | ForEach-Object { 'hags=' + $_ }",
  "Get-ItemProperty -LiteralPath 'HKCU:\\Software\\Microsoft\\DirectX\\UserGpuPreferences' -Name 'DirectXUserGlobalSettings' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty 'DirectXUserGlobalSettings' | ForEach-Object { 'dx=' + $_ }",
  "Get-ItemProperty -LiteralPath 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR' -Name 'AppCaptureEnabled' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty 'AppCaptureEnabled' | ForEach-Object { 'capture=' + $_ }",
  "Get-ItemProperty -LiteralPath 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR' -Name 'HistoricalCaptureEnabled' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty 'HistoricalCaptureEnabled' | ForEach-Object { 'history=' + $_ }",
  "Get-ItemProperty -LiteralPath 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\GameDVR' -Name 'AllowGameDVR' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty 'AllowGameDVR' | ForEach-Object { 'policy=' + $_ }",
  "Get-ItemProperty -LiteralPath 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion' -Name 'CurrentBuild' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty 'CurrentBuild' | ForEach-Object { 'build=' + $_ }",
  "'end=1'",
].join("\n");

export interface GameReadyRead {
  /**
   * HwSchMode, what Settings or Rig last asked for: 2 on, 1 off. Null is not set, which says nothing: a newer driver has it
   * on by default without the value.
   */
  hags: number | null;
  /** Whether the graphics card can schedule its own work and does now, from Windows itself. Null when Windows didn't say. */
  scheduling?: { supported: boolean; on: boolean } | null;
  /** DirectX's settings text, or null when it isn't set. */
  dx: string | null;
  /** Game Bar captures at all (AppCaptureEnabled), and recording all the time (HistoricalCaptureEnabled). */
  capture: number | null;
  history: number | null;
  /** The machine policy that turns Game Bar recording off for everyone. */
  policy: number | null;
  build: number | null;
}

/** The read's printed text, or null when it didn't finish. */
export function parseGameReady(printed: string): GameReadyRead | null {
  const lines = printed.split(/\r?\n/);
  if (!lines.some((l) => l.trim() === "end=1")) return null;
  const get = (k: string) => lines.find((l) => l.startsWith(`${k}=`))?.slice(k.length + 1).trim() ?? null;
  const num = (k: string) => { const v = get(k); return v !== null && /^-?\d+$/.test(v) ? Number(v) : null; };
  return { hags: num("hags"), dx: get("dx"), capture: num("capture"), history: num("history"), policy: num("policy"), build: num("build") };
}

/** What Windows says of the card games run on: the graphics card, else the processor's own graphics. */
export function schedulingOf(gpus: { integrated: boolean; scheduling?: { supported: boolean; on: boolean } | null }[]): { supported: boolean; on: boolean } | null {
  const s = (gpus.find((g) => !g.integrated) ?? gpus[0])?.scheduling;
  return s && typeof s.supported === "boolean" && typeof s.on === "boolean" ? { supported: s.supported, on: s.on } : null;
}

// ----- The rows -----

export type ReadyId = "secureBoot" | "tpm" | "gameMode" | "hags" | "windowedGames" | "vrr" | "captures" | "powerPlan" | "refresh";

export interface ReadyRow {
  id: ReadyId;
  name: string;
  /** What it does for games, in one line. */
  why: string;
  now: string;
  /** What Rig suggests, when it isn't that already. */
  suggest?: string;
  ready: boolean;
  /** The change that makes it ready, when it isn't: Rig's own, through the card or review sheet that owns it. */
  step?: Step;
  /** The kind of change that makes it ready, whether or not it is: a page finds Rig's own change by it, for Undo. Missing where only the person can change it. */
  want?: Step;
  /** Where the person changes it, when Rig can't. */
  open?: HelpLink;
  /** When it takes effect, when it isn't at once. */
  when?: string;
  /** Rig can't tell whether it's missing: it only does something on some screens, or Windows doesn't say what it is now. So it isn't counted. */
  maybe?: true;
  /** A short note beside the suggestion. */
  note?: string;
}

export interface ReadyInput {
  read: GameReadyRead;
  gameMode: boolean | undefined;
  plans: { guid: string; name: string; active: boolean }[] | undefined;
  displays: { name: string; refreshHz: number; maxRefreshHz?: number }[];
  kind: "tower" | "laptop";
  /** What Windows reads of the firmware. Undefined while it's read, null where it can't be. */
  firmware?: Pick<FirmwareState, "secureBoot" | "tpm"> | null;
}

const ON_OFF = (b: boolean) => (b ? "On" : "Off");
export const HAGS_ON: RecipeStep = { kind: "recipe", id: "hags", params: { state: "on" } };
export const RECORDING_OFF: RecipeStep = { kind: "recipe", id: "backgroundRecording", params: { state: "off" } };
const directxStep = (setting: DirectxKey): Step => ({ kind: "native", op: { name: "directx", setting, on: true } });
const fix = (call: ActionCall): Step => ({ kind: "fix", call });

/** Windows 11's first build: windowed game optimizations are in its Settings only. */
const WINDOWS_11 = 22000;

/** The checklist, in Rig's order: the ones that matter most for smooth games first. */
export function readyRows(i: ReadyInput): ReadyRow[] {
  const rows: ReadyRow[] = [];
  const { read, firmware: fw } = i;
  // Some games' anti-cheat won't start at all without these two, whatever else is set.
  const bios: HelpLink | undefined = i.kind === "laptop" ? undefined : { label: "See BIOS", go: "pc", part: "motherboard", tab: "bios" };
  if (fw && fw.secureBoot !== "unknown") {
    const on = fw.secureBoot === "on";
    rows.push({ id: "secureBoot", name: "Secure Boot", why: "Battlefield 6, Valorant and some other games won't start without it.", now: ON_OFF(on), ready: on, ...(on ? {} : { suggest: "On", ...(bios ? { open: bios } : {}), note: fw.secureBoot === "legacy" ? "Windows starts in the older BIOS mode here, which has to change first." : "It's turned on in the BIOS." }) });
  }
  if (fw && fw.tpm !== "unknown") {
    const on = fw.tpm === "on";
    rows.push({ id: "tpm", name: "Security chip (TPM)", why: "The same games look for it.", now: fw.tpm === "none" ? "Off, or not there" : ON_OFF(on), ready: on, ...(on ? {} : { suggest: "On", ...(bios ? { open: bios } : {}), note: "It's turned on in the BIOS." }) });
  }

  if (i.gameMode !== undefined) {
    rows.push({
      id: "gameMode", name: "Game Mode", why: "Windows holds back updates and background work while you play.",
      now: ON_OFF(i.gameMode), ready: i.gameMode, want: fix({ kind: "windows.gameMode", enabled: true }), ...(i.gameMode ? {} : { suggest: "On", step: fix({ kind: "windows.gameMode", enabled: true }) }),
    });
  }

  // Windows itself says what the card does now. The registry value only says what was asked for, so a different one there
  // is a change that waits for a restart, and a missing one alone is never taken for off.
  const card = read.scheduling ?? null;
  const asked = read.hags === 2 ? true : read.hags === 1 ? false : null;
  const waits = card !== null && asked !== null && asked !== card.on;
  const hagsOn = asked ?? card?.on ?? null;
  if (card?.supported !== false) rows.push({
    id: "hags", name: "Hardware-accelerated GPU scheduling", why: "The graphics card schedules its own work, which can cut a little lag.",
    now: hagsOn === null ? "Rig can't tell" : `${ON_OFF(hagsOn)}${waits ? " after a restart" : ""}`, ready: hagsOn === true, want: HAGS_ON,
    ...(hagsOn ? {} : hagsOn === null ? { maybe: true as const } : { suggest: "On", step: HAGS_ON, when: "after a restart", note: "Needs a graphics card from about 2016 on (GTX 10, RX 5000, Arc) and its current driver." }),
  });

  if (read.build === null || read.build >= WINDOWS_11) {
    const w = directxValue(read.dx, "windowedGames");
    rows.push({
      id: "windowedGames", name: "Optimizations for windowed games", why: "Games in a window or borderless show frames as soon as in full screen.",
      now: w === null ? "Off or not chosen" : ON_OFF(w), ready: w === true, want: directxStep("windowedGames"),
      ...(w === true ? {} : { suggest: "On", step: directxStep("windowedGames"), when: "the next time a game starts" }),
    });
  }

  const v = directxValue(read.dx, "vrr");
  rows.push({
    id: "vrr", name: "Variable refresh rate", why: "A G-SYNC or FreeSync screen keeps older games smooth too.",
    now: v === null ? "Off or not chosen" : ON_OFF(v), ready: v === true, want: directxStep("vrr"),
    ...(v === true ? {} : { suggest: "On", step: directxStep("vrr"), when: "the next time a game starts", maybe: true, note: "Only does something on a screen with G-SYNC or FreeSync." }),
  });

  // Game Bar's recording costs frames only when it records all the time (Record what happened).
  const off = read.policy === 0 || read.capture === 0 || read.history !== 1;
  rows.push({
    id: "captures", name: "Game Bar captures", why: "Recording the last 30 seconds all the time costs a few frames.",
    now: read.policy === 0 ? "Off for everyone" : read.capture === 0 ? "Off" : read.history === 1 ? "Recording all the time" : "Only when you ask",
    ready: off, want: RECORDING_OFF, ...(off ? {} : { suggest: "Only when you ask", step: RECORDING_OFF, note: "Win + Alt + R still records a clip when you want one." }),
  });

  const active = i.plans?.find((p) => p.active);
  if (active) {
    const saver = /saver/i.test(active.name);
    const best = i.kind === "tower" ? i.plans!.find((p) => /^(high performance|ultimate performance)$/i.test(p.name.trim())) ?? i.plans!.find((p) => /^balanced$/i.test(p.name.trim())) : i.plans!.find((p) => /^balanced$/i.test(p.name.trim()));
    rows.push({
      id: "powerPlan", name: "Power plan", why: "Power saver keeps the processor slow, even in games.",
      now: active.name, ready: !saver, want: fix({ kind: "power.plan", guid: (best ?? active).guid }),
      ...(saver && best ? { suggest: best.name, step: fix({ kind: "power.plan", guid: best.guid }) } : {}),
    });
  }

  const slow = i.displays.map((d) => ({ d, f: d.maxRefreshHz ? refreshFix({ name: d.name, refreshHz: d.refreshHz, maxRefreshHz: d.maxRefreshHz }) : undefined })).find((x) => x.f);
  const first = i.displays[0];
  if (first) {
    rows.push({
      id: "refresh", name: "Refresh rate", why: "A faster screen shows more of the frames your graphics card makes.",
      now: slow ? `${slow.d.refreshHz} Hz` : `${first.refreshHz} Hz`, ready: !slow, want: fix(slow?.f ?? { kind: "display.refreshRate", display: first.name, hz: first.maxRefreshHz ?? first.refreshHz }),
      ...(slow ? { suggest: `${slow.d.maxRefreshHz} Hz`, step: fix(slow.f!), note: i.displays.length > 1 ? `On ${slow.d.name}.` : undefined } : {}),
    });
  }
  return rows;
}

/** The verdict at the top: how many of the checks are ready, and what to say. */
export function readyVerdict(all: ReadyRow[]): { ready: number; total: number; headline: string; tone: "ok" | "look" } {
  const rows = all.filter((r) => !r.maybe);
  const ready = rows.filter((r) => r.ready).length;
  const total = rows.length;
  return { ready, total, headline: ready === total ? `Ready for games: all ${total} set` : `Ready for games: ${ready} of ${total}`, tone: ready === total ? "ok" : "look" };
}

/** The checklist in one line, for the PC block Ask reads. */
export function readyForModel(rows: ReadyRow[]): string {
  return rows.map((r) => `${r.name}: ${r.now}${r.ready || !r.suggest ? "" : ` (Rig suggests ${r.suggest}${r.maybe ? ", only for a screen with G-SYNC or FreeSync" : ""})`}`).join("; ");
}
