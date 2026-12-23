// The history Rig's own app missed. The app writes a history point every ten minutes, only while it runs, and it names
// the game only when its window fills the screen. The background recorder runs whether or not the app is open, so a day
// the app was closed has readings in the log and none in the history: Home said nothing ran, and a game played then was
// missing from Games. This makes those windows from the log, by the same rules as the app's own (HistoryWindow), and names
// the game in a window that has none when an installed game kept the graphics card busy. It stays on this PC: nothing
// here is sent to the account.

import type { BackgroundLog } from "./background";
import { HistoryWindow, gameOf } from "./history";
import { HISTORY_WINDOW_MS, type HistoryPoint } from "./model";
import type { ProcessUse, RecordingSample } from "./recordings";
import { gameTitle } from "./roomForGames";
import type { Snapshot, StorageScan } from "./telemetry";

/** An app this busy on the graphics card is what's being played, if it's a game. A launcher or an overlay stays far under it. */
export const PLAYING_GPU = 30;

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
/** Whether a program is a game, by its name: "Cyberpunk2077.exe" is Cyberpunk 2077. */
export function isGameExe(exe: string, name: string): boolean {
  const a = stem(exe), b = squash(name);
  return a.length >= 3 && (a === b || (a.length >= 5 && b.length >= 5 && (b.startsWith(a) || a.startsWith(b))));
}

/** "Marathon-Win64-Shipping.exe" and "HaloInfinite.exe" as the game's name is squashed. */
const stem = (exe: string) => squash(exe.replace(/\.exe$/i, "").replace(/[-_ ]?(win(64|32|gdk)|x64|x86|64|dx1[12]|vulkan|shipping|retail|be|eac)(?=$|[-_ ])/gi, ""));

/** The games installed on the PC, by the folder scan's names, and any played before. */
export function gameNames(scan: StorageScan | null | undefined, points: readonly HistoryPoint[]): string[] {
  const installed = [...(scan?.games ?? []), ...(scan?.volumes ?? []).flatMap((v) => v.fills.filter((f) => f.kind === "games").flatMap((f) => (f.top ?? []).map((t) => t.name)))];
  // A game's own title, from when the app saw it in front, comes first: it's the name the history already has.
  return [...new Set([...points.map((p) => gameOf(p)), ...installed.map((n) => gameTitle(n))].filter((n): n is string => !!n))];
}

/** The game among the busiest apps: one that's installed, or played before, and has the graphics card at work. Null when none is. */
export function gameAmong(top: readonly ProcessUse[] | undefined, names: readonly string[]): string | null {
  const busy = (top ?? []).filter((p) => (p.gpu ?? 0) >= PLAYING_GPU).sort((a, b) => b.gpu! - a.gpu!);
  for (const p of busy) {
    const exe = stem(p.name);
    if (exe.length < 3) continue;
    const name = names.find((n) => squash(n) === exe) ?? (exe.length >= 5 ? names.find((n) => squash(n).startsWith(exe) || (squash(n).length >= 5 && exe.startsWith(squash(n)))) : undefined);
    if (name) return name;
  }
  return null;
}

const snapOf = (x: RecordingSample, sensors: BackgroundLog["sensors"], game: string | null): Snapshot =>
  ({ at: x.t, sensors: sensors.map((s, i) => ({ ...s, value: x.all?.[i] ?? null })), game, elevated: true });

/**
 * The history points to add or put in place of the app's own (the same `t`), from what the log holds: each ten-minute
 * window the app wrote nothing for, and each it wrote with no game while an installed one was playing. The window still
 * being filled is left to the app.
 */
export function historyFromLog(log: Pick<BackgroundLog, "samples" | "settled" | "sensors">, points: readonly HistoryPoint[], names: readonly string[], now: number, part: { chip?: string; drive?: string; driveNumber?: number } = {}): HistoryPoint[] {
  const known = [...points].sort((a, b) => a.t - b.t);
  const full = new Set(log.samples.map((s) => s.t));
  const samples = [...[...log.settled.values()].flatMap((d) => d.samples.filter((s) => !full.has(s.t))), ...log.samples].filter((s) => s.all && s.t < now - 2 * HISTORY_WINDOW_MS).sort((a, b) => a.t - b.t);
  const out: HistoryPoint[] = [];
  const played = new Map<HistoryPoint, string[]>();
  let open: HistoryWindow | null = null, k = 0;
  const close = () => { if (open) out.push(open.point()); open = null; };
  for (const x of samples) {
    while (k < known.length && known[k].t + HISTORY_WINDOW_MS <= x.t) k++;
    const p = known[k], game = gameAmong(x.top, names);
    if (p && p.t <= x.t) {
      close();
      if (game && !gameOf(p)) (played.get(p) ?? played.set(p, []).get(p)!).push(game);
      continue;
    }
    // A gap too short for a window of its own, as when Rig restarted, is left: the counts bridge one missed window.
    const last = known[k - 1];
    if (p && last && p.t - last.t < 2 * HISTORY_WINDOW_MS) continue;
    // A window never runs into the app's next one, so no minute is counted twice.
    if (open && (x.t - open.from >= HISTORY_WINDOW_MS)) close();
    open ??= new HistoryWindow(p && p.t - x.t < HISTORY_WINDOW_MS ? p.t - HISTORY_WINDOW_MS : x.t, part.chip, part.drive, part.driveNumber);
    open.add(snapOf(x, log.sensors, game));
  }
  close();
  for (const [p, games] of played) out.push({ ...p, game: games[0], busy: true });
  return out.sort((a, b) => a.t - b.t);
}

/** The app's history with the log's points in it, oldest first: one in place of the app's own where both have the window. */
export function withLogHistory(points: readonly HistoryPoint[], extra: readonly HistoryPoint[]): HistoryPoint[] {
  if (!extra.length) return points as HistoryPoint[];
  const by = new Map(points.map((p) => [p.t, p]));
  for (const p of extra) { const had = by.get(p.t); if (!had || (p.game && !gameOf(had))) by.set(p.t, p); }
  return [...by.values()].sort((a, b) => a.t - b.t);
}
