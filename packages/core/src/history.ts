// What one HistoryPoint holds, folded from the sensor readings taken during
// its window. The desktop app and the demo both record through this.

import { readBattery } from "./battery";
import { cpuTemp, gpuTemp } from "./health";
import type { HistoryPoint } from "./model";
import type { ProcessUse } from "./recordings";
import { gpuLoad, mainDriveTemp } from "./limits";
import { findSensor, ramSensor, type Snapshot } from "./telemetry";
import { boardTemp } from "./boardTemp";

const max = (a: number | null, b: number | null) => (a == null ? b : b == null ? a : Math.max(a, b));
const round = (v: number | null) => (v == null ? null : Math.round(v));

/** The name that appears most often, or null when none does. Ties go to the first seen. */
export function mostCommon(names: Iterable<string | null | undefined>): string | null {
  const counts = new Map<string, number>();
  for (const n of names) if (n) counts.set(n, (counts.get(n) ?? 0) + 1);
  let top: string | null = null;
  for (const [n, c] of counts) if (top == null || c > counts.get(top)!) top = n;
  return top;
}

/**
 * Windows' own full-screen views, which the helper took for the game in front: the lock screen (LockApp), the sign-in
 * screen, Start, search and the desktop. Nobody plays them, so they name no game and don't make a window busy.
 */
const WINDOWS_SHELL = /^(lockapp|windows default lock screen|logonui|shellexperiencehost|startmenuexperiencehost|searchhost|searchapp|searchui|textinputhost|explorer|dwm|applicationframehost)(\.exe)?$/i;

/** The game a reading or a history window names: null when it names none, or only one of Windows' own screens. */
export const gameOf = (x: { game?: string | null }): string | null => (x.game && !WINDOWS_SHELL.test(x.game.trim()) ? x.game : null);

/** A game ran, or the processor or graphics card worked above 70%. `chip`: the graphics card's name (cardChip), so a second chip's readings don't count as the card's. */
export function isBusy(s: Snapshot, chip?: string): boolean {
  return !!gameOf(s) || (gpuLoad(s, chip)?.value ?? 0) > 70 || (findSensor(s, "cpu", "load", /total/i)?.value ?? 0) > 70;
}

/**
 * The graphics card's average load, in percent, below which a full-screen window isn't a game. A game draws frames
 * all the time; a full-screen tool (a screenshot overlay, a slideshow, a video) leaves the card all but idle.
 */
export const GAME_GPU_LOAD = 10;

/** Whether a window named as a game is one: not one of Windows' own screens, and the card worked while it was in front (when Rig could read the card). */
const played = (game: string | null | undefined, gpu: number | null | undefined) => !!gameOf({ game }) && (gpu == null || gpu >= GAME_GPU_LOAD);

/** The game being played in this reading: a real game in front, with the card at work on it (when Rig could read the card). */
export const gameInFront = (s: Snapshot | null | undefined, chip?: string): string | null =>
  s && played(s.game, gpuLoad(s, chip)?.value) ? gameOf(s) : null;

/**
 * A history window as play. One recorded with a Windows screen, or a full-screen window that left the graphics card
 * idle, as its game names no game and counts as busy only when the processor or graphics card averaged above 70%.
 */
export function asPlayed(p: HistoryPoint): HistoryPoint {
  return p.game && !played(p.game, p.gpuLoad) ? { ...p, game: null, busy: (p.cpuLoad ?? 0) > 70 || (p.gpuLoad ?? 0) > 70 } : p;
}

/**
 * The history with only what belongs to the PC's parts as they are: the drive's temperature is left out of points
 * recorded when another drive was the PC's drive, so its usual and its week are never another drive's.
 */
export function ownHistory(points: HistoryPoint[], driveFrom: number | undefined): HistoryPoint[] {
  return driveFrom && points.some((p) => p.t < driveFrom && p.drive != null) ? points.map((p) => (p.t < driveFrom ? { ...p, drive: null } : p)) : points;
}

/**
 * The readings of one history window: the highest temperatures and fan speed, whether it was busy, and the games seen.
 * `chip` is the graphics card's name (cardChip), so a laptop's built-in graphics never stand in for its dedicated chip.
 * The drive's is its own temperature (mainDriveTemp), the figure its page shows, not the hottest of its sensors.
 */
export class HistoryWindow {
  private cpu: number | null = null;
  private gpu: number | null = null;
  private fan: number | null = null;
  private boardFan: number | null = null;
  private drive: number | null = null;
  private board: number | null = null;
  private loads = { cpuLoad: new Mean(), gpuLoad: new Mean(), mem: new Mean() };
  private busy = false;
  private games: string[] = [];
  /** The card's load while a game was in front, so a full-screen window that leaves it idle isn't kept as one. */
  private gameGpu = new Mean();
  private batt: number | null = null;
  private drain = new Mean(10);
  private hadBattery = false;
  private appUse = new Map<string, number>();
  private appReads = 0;
  private last: number | null = null;

  /** `drive`: the shown drive's model and disk number (mainDrive), so history follows the same drive and sensor as the drive's own page. */
  constructor(readonly from: number, private readonly chip?: string, private readonly driveModel?: string, private readonly driveNumber?: number) {}

  add(s: Snapshot) {
    const ms = this.last == null ? null : s.at > this.last ? Math.min(s.at - this.last, MOST_MS) : LEAST_MS;
    this.last = s.at;
    this.cpu = max(this.cpu, cpuTemp(s)?.value ?? null);
    this.gpu = max(this.gpu, gpuTemp(s, this.chip)?.value ?? null);
    for (const x of s.sensors) {
      if (x.value == null) continue;
      if (x.type !== "fan" || x.value <= 0) continue;
      this.fan = max(this.fan, x.value);
      if (x.hw !== "gpu") this.boardFan = max(this.boardFan, x.value);
    }
    this.drive = max(this.drive, mainDriveTemp(s, this.driveModel, this.driveNumber)?.value ?? null);
    this.board = max(this.board, boardTemp(s)?.value ?? null);
    this.loads.cpuLoad.add(findSensor(s, "cpu", "load", /total/i)?.value, ms);
    this.loads.gpuLoad.add(gpuLoad(s, this.chip)?.value, ms);
    this.loads.mem.add(ramSensor(s, "load", /^memory$/i)?.value, ms);
    // A game makes the window busy only if it holds up as one in point(), so here only the loads count.
    const game = gameOf(s);
    this.busy ||= isBusy(game ? { ...s, game: null } : s, this.chip);
    if (game) { this.games.push(game); this.gameGpu.add(gpuLoad(s, this.chip)?.value, ms); }
    const b = readBattery(s);
    if (b) {
      this.hadBattery = true;
      if (b.level != null) this.batt = b.level;
      if (b.state === "discharging") this.drain.add(b.watts, ms);
    }
  }

  /** On battery the busiest apps are worth keeping, so the battery page can say what drained it. */
  get onBattery() { return this.drain.value() != null; }

  /** The busiest apps at one moment in the window. An app counts when it averaged at least 5% of the whole processor. */
  addApps(top: readonly ProcessUse[]) {
    this.appReads++;
    for (const p of top) this.appUse.set(p.name, (this.appUse.get(p.name) ?? 0) + p.cpu);
  }

  point(): HistoryPoint {
    const top = mostCommon(this.games);
    const game = played(top, this.gameGpu.value()) ? top : null;
    return {
      t: this.from, cpu: round(this.cpu), gpu: round(this.gpu), busy: this.busy || !!game, fan: round(this.fan), boardFan: round(this.boardFan), game,
      cpuLoad: this.loads.cpuLoad.value(), gpuLoad: this.loads.gpuLoad.value(), mem: this.loads.mem.value(), drive: round(this.drive), board: round(this.board),
      ...(this.hadBattery ? { batt: round(this.batt), drain: this.drain.value() } : {}),
      ...(this.onBattery && this.appReads ? this.busyApps() : {}),
    };
  }

  private busyApps(): { apps?: string[] } {
    const apps = [...this.appUse].map(([name, sum]) => [name, sum / this.appReads] as const)
      .filter(([name, cpu]) => cpu >= BUSY_APP && !NOT_APPS.test(name)).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name]) => name);
    return apps.length ? { apps } : {};
  }
}

/** An app's share of the whole processor, averaged over a window, that counts as keeping it busy. */
const BUSY_APP = 5;
/** Windows' own housekeeping, which isn't an app anyone opened. */
const NOT_APPS = /^(idle|system|system idle process|registry|dwm|csrss|svchost|lsass|services|wininit|smss|audiodg|rig|righelper)(\.exe)?$/i;

/** The most one reading counts for: they come a second apart while Rig shows, and up to a minute apart while its window is hidden. */
const MOST_MS = 90_000, LEAST_MS = 1_000;

/**
 * The average of the readings that came in, each for as long as it stood, rounded; null when none did. So the minute Rig was
 * on screen, with a reading a second, doesn't outvote the nine it was hidden behind a game.
 */
class Mean {
  private sum = 0;
  private ms = 0;
  /** The first reading stands as long as the one after it. */
  private first: number | null = null;
  /** `per` steps: 1 rounds to whole numbers, 10 to tenths. */
  constructor(private per = 1) {}
  /** `ms`: since the reading before, or null for the window's first. */
  add(v: number | null | undefined, ms: number | null) {
    if (v == null) return;
    if (ms == null) { this.first = v; return; }
    if (this.first != null) { this.sum += this.first * ms; this.ms += ms; this.first = null; }
    this.sum += v * ms;
    this.ms += ms;
  }
  value() {
    const mean = this.ms ? this.sum / this.ms : this.first;
    return mean == null ? null : Math.round(mean * this.per) / this.per;
  }
}
