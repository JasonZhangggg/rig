// What Rig can say about a fan input from its readings alone: whether it's the processor's fan, whether a fan is on it
// at all, and the duty the board sets it to. A board's inputs are often named only by number ("Fan #1"); a number
// says nothing about what's plugged in, so only a name that says so makes a fan the processor's.

import type { Snapshot, Sensor } from "./telemetry";

/** The processor's fan: a board input its name calls the CPU fan ("CPU Fan", "CPU_FAN1"), or a cooler's own fan. A bare "Fan #1" is no one's. */
export function cpuFanOf(snap: Snapshot | null | undefined): Sensor | undefined {
  const fans = snap?.sensors.filter((s) => s.type === "fan" && s.value != null) ?? [];
  return fans.find((s) => s.hw === "board" && /\bcpu/i.test(s.name.replace(/_/g, " "))) ?? fans.find((s) => s.hw === "cooler");
}

/**
 * A fan input with a fan on it: spinning now, or seen spinning since the helper started (`max`) or today (`dayMax`).
 * A fan that stops at rest is still there; an input that has never turned has nothing plugged in.
 */
export function fanSeen(s: Pick<Sensor, "value" | "max">, dayMax?: number): boolean {
  return (s.value ?? 0) > 0 || (s.max ?? 0) > 0 || (dayMax ?? 0) > 0;
}

/**
 * The duty, in percent, the board sets a fan to: the control reading beside it. LibreHardwareMonitor numbers a fan input
 * and its control alike (".../fan/1" and ".../control/1"); otherwise a control of the same name on the same device.
 * `controls` are that device's control readings only.
 */
export function dutyOf(fan: { id: string; name: string }, controls: readonly { id: string; name: string; value: number | null }[]): number | undefined {
  const c = controlOf(fan, controls);
  return c?.value == null ? undefined : Math.round(c.value);
}

/** The control reading that sets a fan input, as dutyOf finds it. */
export function controlOf<C extends { id: string; name: string }>(fan: { id: string; name: string }, controls: readonly C[]): C | undefined {
  const twin = fan.id.replace(/\/fan\/(\d+)$/, "/control/$1");
  return (twin !== fan.id ? controls.find((x) => x.id === twin) : undefined) ?? controls.find((x) => x.name === fan.name);
}

/** At or under this duty, in percent, a fan that follows its control runs slowly. */
export const LOW_DUTY = 35;
/** A desktop fan this fast at LOW_DUTY or under isn't following its control; a laptop's small fans run faster. */
export const FIXED_RPM = { tower: 1500, laptop: 3800 } as const;

/**
 * A fan whose speed doesn't follow the duty it's set to: fast while set low. That's how a liquid cooler's pump runs, or a
 * fan on a header that gives it full power whatever the setting, so its speed says nothing about dust or the fan settings.
 */
export function ignoresDuty(f: { rpm: number; duty?: number }, kind: "tower" | "laptop" = "tower"): boolean {
  return f.duty != null && f.duty <= LOW_DUTY && f.rpm >= FIXED_RPM[kind];
}

/** A liquid cooler's pump runs at least this fast; few desktop fans reach it, and a fan that does on a header that ignores its duty is rare. */
export const PUMP_RPM = 2000;
/** Steady: every speed Rig has seen of it stays within this share of its fastest. */
export const STEADY = 0.15;
/** Below this a fan input's reading is noise, or the helper's first read, not something turning. */
const TURNING_RPM = 100;

/**
 * A desktop fan input that runs like a liquid cooler's pump: fast at a low duty (ignoresDuty), never slower than a pump
 * runs, and steady rather than following its control. Steady is what Rig has seen of it: its lowest and highest speeds
 * since the helper started (`min`, `max`), or `held`, the recorded history showing it held this speed while the
 * processor's heat moved. Once it's known to be steady, the lowest duty its control read in that time (`dutyMin`) counts
 * as much as the duty now, so the guess holds while the board raises the duty under load and the pump stays put.
 * A lowest speed under TURNING_RPM (a fan that stops at rest, or the helper's first read) says nothing of how steady it is.
 * Never for a laptop: its small fans run this fast as fans.
 */
export function runsLikePump(f: { rpm: number; min?: number | null; max?: number | null; duty?: number; dutyMin?: number | null; held?: boolean }): boolean {
  const seen = f.min != null && f.min >= TURNING_RPM;
  const slowest = seen ? Math.min(f.rpm, f.min!) : f.rpm;
  const fastest = Math.max(f.rpm, f.max ?? 0);
  if (slowest < PUMP_RPM || fastest - slowest > fastest * STEADY) return false;
  // A control's 0 since start is as often its first read as a duty the board set.
  const lows = [f.duty, (seen || f.held) && f.dutyMin != null && f.dutyMin > 0 ? Math.round(f.dutyMin) : undefined].filter((d): d is number => d != null);
  return ignoresDuty({ rpm: slowest, duty: lows.length ? Math.min(...lows) : undefined }, "tower");
}
