// Screens on My PC's Devices tab: where each screen sits, its resolution, refresh rate, scale and HDR, and the changes
// Windows' own Settings makes to them, through Rig's card.
//
// The layout is read by the helper's worker as the person, through Windows' display calls (helper/RigHelper/Screens.cs,
// `step.displays`): it changes nothing. Each change is the native op `display`, made by the worker with the same calls
// Settings uses (ChangeDisplaySettingsEx for a resolution, the main screen and where a screen sits; DisplayConfig for
// scale and HDR). The op carries the screen by the name Rig's inventory gives it and Rig's own fields, never a script.
//
// A screen change can leave a screen black: a resolution or a refresh rate the screen can't show, HDR on a screen that
// says it can but can't. So each one is followed by Windows' own kind of guard: "Keep these settings? Going back in
// 15 s". The card counts down with Keep and Go back, and goes back by itself at 0. The helper holds a guard of its own,
// a little longer, and puts the change back itself if the app never answers (Commands.cs, `step.keep`).

import type { NativeRule } from "./change";

/** How long the card waits for Keep before it goes back, as Windows' own Settings does. */
export const KEEP_SECONDS = 15;

/** The scales Windows offers, in percent. A screen offers a run of them from 100 up to its own most. */
export const SCALES = [100, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500] as const;

export type Side = "left" | "right" | "above" | "below";
export const SIDES: readonly Side[] = ["left", "right", "above", "below"];

/** One resolution a screen offers, with the refresh rates it offers at it, fastest first. */
export interface ScreenMode { width: number; height: number; rates: number[] }

/** One screen as the helper reads it now. Positions and sizes are in the screen's own pixels on Windows' desktop. */
export interface ScreenInfo {
  /** The name Rig's inventory gives it, the one the refresh rate fix and the `display` op take. */
  name: string;
  x: number; y: number; width: number; height: number;
  hz: number;
  primary: boolean;
  /** A laptop's own screen. */
  internal?: boolean;
  /** Percent, or null when Windows didn't say. */
  scale: number | null;
  /** The scales Windows offers for it, and the one it recommends. */
  scales: number[];
  recommended: number | null;
  /** null: the screen can't show HDR. */
  hdr: "on" | "off" | null;
  /** The resolutions it offers, biggest first. */
  modes: ScreenMode[];
}

export interface ScreensRead { screens: ScreenInfo[] }

const whole = (v: unknown, min: number, max: number): number | null => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null);
const NAME = /^[^\x00-\x1f]{1,80}$/;

/** The helper's `step.displays` answer, read as outside data: a screen that doesn't fit is left out, and so is any field. */
export function cleanScreens(raw: unknown): ScreensRead {
  const list = raw && typeof raw === "object" && Array.isArray((raw as { screens?: unknown }).screens) ? (raw as { screens: unknown[] }).screens : [];
  const screens: ScreenInfo[] = [];
  for (const s of list.slice(0, 8)) {
    if (!s || typeof s !== "object") continue;
    const o = s as Record<string, unknown>;
    const x = whole(o.x, -65536, 65536), y = whole(o.y, -65536, 65536), width = whole(o.width, 200, 16384), height = whole(o.height, 200, 16384), hz = whole(o.hz, 1, 1000);
    if (typeof o.name !== "string" || !NAME.test(o.name) || x === null || y === null || !width || !height || !hz) continue;
    if (screens.some((d) => d.name === o.name)) continue;
    const scales = Array.isArray(o.scales) ? o.scales.filter((v): v is number => (SCALES as readonly number[]).includes(v as number)) : [];
    const modes: ScreenMode[] = [];
    for (const m of Array.isArray(o.modes) ? o.modes.slice(0, 40) : []) {
      if (!m || typeof m !== "object") continue;
      const mm = m as Record<string, unknown>;
      const w = whole(mm.width, 200, 16384), h = whole(mm.height, 200, 16384);
      const rates = Array.isArray(mm.rates) ? [...new Set(mm.rates.filter((r): r is number => whole(r, 1, 1000) !== null))].sort((a, b) => b - a).slice(0, 12) : [];
      if (w && h && rates.length && !modes.some((x2) => x2.width === w && x2.height === h)) modes.push({ width: w, height: h, rates });
    }
    modes.sort((a, b) => b.width * b.height - a.width * a.height || b.width - a.width);
    const scale = whole(o.scale, 100, 500);
    const recommended = whole(o.recommended, 100, 500);
    screens.push({
      name: o.name, x, y, width, height, hz, primary: o.primary === true, ...(o.internal === true ? { internal: true } : {}),
      scale: scale !== null && (SCALES as readonly number[]).includes(scale) ? scale : null,
      scales: [...new Set(scales)].sort((a, b) => a - b),
      recommended: recommended !== null && (SCALES as readonly number[]).includes(recommended) ? recommended : null,
      hdr: o.hdr === "on" || o.hdr === "off" ? o.hdr : null,
      modes,
    });
  }
  return { screens };
}

// ----- Words -----

export const resolutionWords = (w: number, h: number) => `${w} × ${h}`;
export const modeWords = (w: number, h: number, hz: number) => `${resolutionWords(w, h)} at ${hz} Hz`;

/** The screen's best resolution: the biggest it offers. */
export const bestMode = (s: Pick<ScreenInfo, "modes">): ScreenMode | undefined => s.modes[0];

/** True when the screen runs below the resolution it's made for, which looks soft. */
export const belowBestResolution = (s: ScreenInfo): boolean => {
  const best = bestMode(s);
  return !!best && best.width * best.height > s.width * s.height;
};

/** The fastest refresh rate at the screen's resolution now. */
export const fastestHere = (s: ScreenInfo): number => Math.max(s.hz, ...(s.modes.find((m) => m.width === s.width && m.height === s.height)?.rates ?? []));

/** Where screen a sits against screen b on the desktop, or "apart" when they don't touch on a side. */
export function sideOf(a: Pick<ScreenInfo, "x" | "y" | "width" | "height">, b: Pick<ScreenInfo, "x" | "y" | "width" | "height">): Side | "apart" {
  const overlapY = a.y < b.y + b.height && b.y < a.y + a.height;
  const overlapX = a.x < b.x + b.width && b.x < a.x + a.width;
  if (overlapY && a.x + a.width === b.x) return "left";
  if (overlapY && a.x === b.x + b.width) return "right";
  if (overlapX && a.y + a.height === b.y) return "above";
  if (overlapX && a.y === b.y + b.height) return "below";
  return "apart";
}

export const SIDE_WORDS: Record<Side | "apart", string> = { left: "Left of", right: "Right of", above: "Above", below: "Below", apart: "Apart from" };

/** Where a screen would sit beside another: the top or left edges lined up, as Settings does when you drop it there. */
export function placeBeside(s: Pick<ScreenInfo, "width" | "height">, other: Pick<ScreenInfo, "x" | "y" | "width" | "height">, side: Side): { x: number; y: number } {
  switch (side) {
    case "left": return { x: other.x - s.width, y: other.y };
    case "right": return { x: other.x + other.width, y: other.y };
    case "above": return { x: other.x, y: other.y - s.height };
    case "below": return { x: other.x, y: other.y + other.height };
  }
}

const overlaps = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Why a screen can't go there, in plain words, or null: it would lie over a third screen. The helper checks the same. */
export function placeProblem(screens: ScreenInfo[], name: string, beside: string, side: Side): string | null {
  const s = screens.find((d) => d.name === name), other = screens.find((d) => d.name === beside);
  if (!s || !other) return "Rig can't find both screens.";
  const at = { ...placeBeside(s, other, side), width: s.width, height: s.height };
  const hit = screens.find((d) => d.name !== name && d.name !== beside && overlaps(at, d));
  return hit ? `It would lie over ${hit.name}. Move ${hit.name} first.` : null;
}

/**
 * The screens as boxes to draw, to scale, in a box `w` wide: Windows' desktop shifted so its top-left is 0,0 and
 * scaled to fit, with room around. Height follows from the layout.
 */
export function layoutBoxes(screens: Pick<ScreenInfo, "name" | "x" | "y" | "width" | "height" | "primary">[], w = 560, pad = 16): { boxes: { name: string; x: number; y: number; w: number; h: number; primary: boolean }[]; height: number } {
  if (!screens.length) return { boxes: [], height: 0 };
  const minX = Math.min(...screens.map((s) => s.x)), minY = Math.min(...screens.map((s) => s.y));
  const maxX = Math.max(...screens.map((s) => s.x + s.width)), maxY = Math.max(...screens.map((s) => s.y + s.height));
  const k = Math.min((w - pad * 2) / (maxX - minX), 180 / (maxY - minY));
  const span = (maxX - minX) * k;
  const left = (w - span) / 2;
  return {
    boxes: screens.map((s) => ({ name: s.name, x: left + (s.x - minX) * k, y: pad + (s.y - minY) * k, w: s.width * k, h: s.height * k, primary: s.primary })),
    height: Math.round((maxY - minY) * k + pad * 2),
  };
}

// ----- The native op -----

export type DisplayOp =
  | { name: "display"; screen: string; set: "mode"; width: number; height: number; hz: number }
  | { name: "display"; screen: string; set: "scale"; scale: number }
  | { name: "display"; screen: string; set: "hdr"; hdr: "on" | "off" }
  | { name: "display"; screen: string; set: "main" }
  | { name: "display"; screen: string; set: "place"; beside: string; side: Side };

export const DISPLAY_SETS = ["mode", "scale", "hdr", "main", "place"] as const;

/** The op as the helper keeps it, or what is wrong with it. The helper's Check gives the same. */
function canonical(raw: Record<string, unknown>): DisplayOp | string {
  const screen = typeof raw.screen === "string" ? raw.screen.trim() : "";
  if (!NAME.test(screen)) return "screen must be a screen's name as Rig lists it.";
  switch (raw.set) {
    case "mode": {
      const width = whole(raw.width, 640, 16384), height = whole(raw.height, 480, 16384), hz = whole(raw.hz, 24, 1000);
      return width && height && hz ? { name: "display", screen, set: "mode", width, height, hz } : "mode needs width, height and hz as whole numbers the screen offers.";
    }
    case "scale": return (SCALES as readonly unknown[]).includes(raw.scale) ? { name: "display", screen, set: "scale", scale: raw.scale as number } : `scale must be one of ${SCALES.join(", ")}.`;
    case "hdr": return raw.hdr === "on" || raw.hdr === "off" ? { name: "display", screen, set: "hdr", hdr: raw.hdr } : "hdr must be on or off.";
    case "main": return { name: "display", screen, set: "main" };
    case "place": {
      const beside = typeof raw.beside === "string" ? raw.beside.trim() : "";
      if (!NAME.test(beside) || beside === screen) return "beside must be another screen's name as Rig lists it.";
      return (SIDES as readonly unknown[]).includes(raw.side) ? { name: "display", screen, set: "place", beside, side: raw.side as Side } : "side must be left, right, above or below.";
    }
    default: return "set must be mode, scale, hdr, main or place.";
  }
}

/** The words for each kind of change, on the card, in the changes log and in Ask. */
export const DISPLAY_WORDS = {
  why: `A screen setting Windows' own Settings changes. Rig notes how it was and puts it back exactly, and goes back by itself after ${KEEP_SECONDS} seconds unless you choose Keep.`,
  keep: `Keep these settings? Going back in`,
  kept: "Kept.",
  back: "Went back to how it was.",
  undo: `Rig puts it back exactly. After the change, it goes back by itself in ${KEEP_SECONDS} seconds unless you choose Keep, so a black screen fixes itself.`,
};

export function displayTitle(op: DisplayOp): string {
  switch (op.set) {
    case "mode": return `Set ${op.screen} to ${modeWords(op.width, op.height, op.hz)}`;
    case "scale": return `Set ${op.screen}'s scale to ${op.scale}%`;
    case "hdr": return `Turned HDR ${op.hdr} on ${op.screen}`;
    case "main": return `Made ${op.screen} the main screen`;
    case "place": return `Moved ${op.screen} ${SIDE_WORDS[op.side].toLowerCase()} ${op.beside}`;
  }
}

/** Rig's own sentence on what the op does. */
export function displayDoes(op: DisplayOp): string {
  switch (op.set) {
    case "mode": return `Sets ${op.screen} to ${modeWords(op.width, op.height, op.hz)}, as Settings, Display does.`;
    case "scale": return `Makes text, apps and other items on ${op.screen} ${op.scale}% of their size. Some open apps catch up once they're opened again.`;
    case "hdr": return op.hdr === "on" ? `Turns on HDR for ${op.screen}, so games and videos made for HDR show brighter highlights and deeper colour.` : `Turns off HDR for ${op.screen}.`;
    case "main": return `Makes ${op.screen} the main screen: the taskbar's clock and new windows go there first.`;
    case "place": return `Tells Windows that ${op.screen} sits ${SIDE_WORDS[op.side].toLowerCase()} ${op.beside}, so the mouse moves across where the screens meet.`;
  }
}

// What the helper's Preview prints, one line each (Screens.cs):
//   mode   "2560x1440@165"
//   scale  "125%"
//   hdr    "HDR on" / "HDR off"
//   main   "Main: DELL S2721DGF"
//   place  "left of DELL S2721DGF" (where the screen sits against `beside` now; "apart from" when they don't meet)

/** A Preview line as the person reads it. */
export function displayLineWords(_op: DisplayOp, line: string | undefined): string {
  const t = line?.trim() ?? "";
  if (!t) return "As it is now";
  const mode = /^(\d+)x(\d+)@(\d+)$/.exec(t);
  if (mode) return modeWords(Number(mode[1]), Number(mode[2]), Number(mode[3]));
  if (/^HDR (on|off)$/.test(t)) return t.endsWith("on") ? "On" : "Off";
  const main = /^Main: (.+)$/.exec(t);
  if (main) return main[1];
  const place = /^(left of|right of|above|below|apart from) (.+)$/.exec(t);
  if (place) return `${place[1].charAt(0).toUpperCase()}${place[1].slice(1)} ${place[2]}`;
  return t;
}

const PLACES: Record<DisplayOp["set"], (op: DisplayOp) => string> = {
  mode: (op) => `${op.screen} resolution`,
  scale: (op) => `${op.screen} scale`,
  hdr: (op) => `${op.screen} HDR`,
  main: () => "Main screen",
  place: (op) => `Where ${op.screen} sits`,
};

function afterWords(op: DisplayOp): string {
  switch (op.set) {
    case "mode": return modeWords(op.width, op.height, op.hz);
    case "scale": return `${op.scale}%`;
    case "hdr": return op.hdr === "on" ? "On" : "Off";
    case "main": return op.screen;
    case "place": return `${SIDE_WORDS[op.side]} ${op.beside}`;
  }
}

export const displayRule: NativeRule<DisplayOp> = {
  canonical,
  // Rig puts each back exactly, and the guard puts it back by itself when nobody answers. The helper gives the same.
  tier: () => 1,
  reasons: () => [DISPLAY_WORDS.why],
  title: displayTitle,
  rows: (op, before, after) => [[PLACES[op.set](op), displayLineWords(op, before), after === undefined ? afterWords(op) : displayLineWords(op, after)]],
};

/** The line the helper would read for this op from a layout: the demo reads the same way, and the UI checks with it. */
export function displayLine(op: DisplayOp, screens: ScreenInfo[]): string {
  const s = screens.find((d) => d.name === op.screen);
  switch (op.set) {
    case "mode": return s ? `${s.width}x${s.height}@${s.hz}` : "";
    case "scale": return s?.scale != null ? `${s.scale}%` : "";
    case "hdr": return s?.hdr ? `HDR ${s.hdr}` : "";
    case "main": { const m = screens.find((d) => d.primary); return m ? `Main: ${m.name}` : ""; }
    case "place": { const b = screens.find((d) => d.name === op.beside); return s && b ? `${SIDE_WORDS[sideOf(s, b)].toLowerCase()} ${b.name}` : ""; }
  }
}

/**
 * What a change does to the layout, as Windows would leave it: the demo applies it with this, and the helper's own code
 * does the same. Making a screen main moves every screen so the main one's top-left is 0,0, as Windows requires.
 */
export function withDisplayChange(screens: ScreenInfo[], op: DisplayOp): ScreenInfo[] {
  const next = screens.map((s) => ({ ...s }));
  const s = next.find((d) => d.name === op.screen);
  if (!s) return next;
  switch (op.set) {
    case "mode": s.width = op.width; s.height = op.height; s.hz = op.hz; break;
    case "scale": s.scale = op.scale; break;
    case "hdr": if (s.hdr) s.hdr = op.hdr; break;
    case "main": {
      const dx = s.x, dy = s.y;
      for (const d of next) { d.x -= dx; d.y -= dy; d.primary = d === s; }
      break;
    }
    case "place": {
      const b = next.find((d) => d.name === op.beside);
      if (!b) break;
      Object.assign(s, placeBeside(s, b, op.side));
      // Windows keeps the main screen's top-left at 0,0.
      const main = next.find((d) => d.primary);
      if (main && (main.x !== 0 || main.y !== 0)) { const dx = main.x, dy = main.y; for (const d of next) { d.x -= dx; d.y -= dy; } }
      break;
    }
  }
  return next;
}

/** What Rig finds worth a look on one screen, worst first: below its best resolution or refresh rate, or HDR off. */
export function screenNotes(s: ScreenInfo): { what: "resolution" | "refresh" | "hdr"; text: string }[] {
  const out: { what: "resolution" | "refresh" | "hdr"; text: string }[] = [];
  const best = bestMode(s);
  if (best && belowBestResolution(s)) out.push({ what: "resolution", text: `Runs at ${resolutionWords(s.width, s.height)}, but it's made for ${resolutionWords(best.width, best.height)}, so it looks soft.` });
  const fast = fastestHere(s);
  if (fast > s.hz && fast >= 75) out.push({ what: "refresh", text: `Runs at ${s.hz} Hz, but can do ${fast} Hz.` });
  if (s.hdr === "off") out.push({ what: "hdr", text: "Can show HDR, and it's off." });
  return out;
}

/** The screens in one line, for the PC block Ask reads: names, modes, scale, HDR and which is main. */
export function screensForModel(read: ScreensRead): string {
  return read.screens.map((s) => `${s.name}${s.primary ? " (main)" : ""}: ${s.width}x${s.height} at ${s.hz} Hz${s.scale ? `, ${s.scale}%` : ""}${s.hdr ? `, HDR ${s.hdr}` : ""}, at ${s.x},${s.y}`).join("; ");
}
