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
  const twin = fan.id.replace(/\/fan\/(\d+)$/, "/control/$1");
  const c = (twin !== fan.id ? controls.find((x) => x.id === twin) : undefined) ?? controls.find((x) => x.name === fan.name);
  return c?.value == null ? undefined : Math.round(c.value);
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
