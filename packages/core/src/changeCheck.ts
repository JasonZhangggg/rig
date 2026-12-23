// Did trouble follow a change? Rig reads the Windows events it already keeps for the change's own failures (a service
// it changed failing, a device it turned on not starting, a driver or app install going wrong), and counts serious
// incidents in the week since the change against the weeks before. It says what came after a change, never that the
// change caused it. Nothing is run to check; it's read from what's already recorded.

import type { Change } from "./client";
import { incidents, type IncidentKind } from "./incidents";
import type { PCEvent } from "./recordings";

/** How long after a change Rig keeps checking, and how far back it looks for the week before. */
export const CHECK_DAYS = 7;

export interface ChangeCheck {
  /** watching: under a week since the change and nothing found yet. clear: the week, or the time until a Windows update put it back, passed with nothing found. */
  status: "watching" | "clear" | "trouble";
  text: string;
  /** What Rig found, one short line each, the change's own failures first. Empty unless there's trouble. */
  lines: string[];
}

const H = 3_600_000, D = 24 * H;

/** Service Control Manager: a service didn't start, stopped unexpectedly or failed. */
const SERVICE_FAILED = [7000, 7009, 7011, 7023, 7024, 7031, 7034];
/** Kernel-PnP: a device failed to start (411), a driver didn't load (219). */
const DEVICE_FAILED = [411, 219];

const from = (source: RegExp, ids: number[]) => (e: PCEvent) => source.test(e.source) && ids.includes(e.id);
const serviceFailed = from(/^service control manager$/i, SERVICE_FAILED);
const startTypeChanged = from(/^service control manager$/i, [7040]);
const deviceFailed = from(/^microsoft-windows-kernel-pnp$/i, DEVICE_FAILED);
const driverInstallFailed = (e: PCEvent) => from(/^(microsoft-windows-)?userpnp$/i, [20001, 20003])(e) && failedStatus(e.facts?.status);
const appInstallFailed = (e: PCEvent) => from(/^msiinstaller$/i, [1033, 1034])(e) && failedStatus(e.facts?.status);
const failedStatus = (s: string | undefined) => s != null && !/^(0x)?0+$/i.test(s.trim());
const same = (a: string | undefined, b: string) => a != null && a.toLowerCase() === b.toLowerCase();

const commands = (c: Change) => c.applied.flatMap((a) => (a.step.kind === "command" ? [a.step.cmd] : []));
const touched = (c: Change, kind: "service" | "device") => [...new Set(commands(c).flatMap((cmd) => cmd.touches.flatMap((t) => (t.kind === kind ? [t.name] : []))))];
const whole = (yes: boolean) => (yes ? [""] : []);

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);

/**
 * One kind of change and the events after it that are its own trouble. Ranked: an event counts once, for the first
 * watch that claims it, so a device that failed after Rig turned it on isn't counted again as a driver failure.
 */
interface Watch {
  /** What to watch for in this change: service names, device ids, or one "" for the change as a whole. */
  targets(c: Change): string[];
  /** How long after the change its trouble counts, within the week. */
  ms: number;
  /** `names`: the target's other names in the logs, like a service's display name. */
  is(e: PCEvent, target: string, names: string[]): boolean;
  line(n: number, target: string): string;
}

const watches: Watch[] = [
  {
    targets: (c) => touched(c, "service"),
    ms: CHECK_DAYS * D,
    is: (e, name, names) => serviceFailed(e) && (same(e.facts?.service, name) || names.some((n) => same(e.facts?.service, n))),
    line: (n, name) => `The ${name} service failed ${times(n)} since this change.`,
  },
  {
    targets: (c) => touched(c, "device"),
    ms: CHECK_DAYS * D,
    // Kernel-PnP 219 gives the device's instance id as its DriverName.
    is: (e, id) => deviceFailed(e) && (same(e.facts?.device, id) || same(e.facts?.driver, id)),
    line: (n) => `The device failed to start ${times(n)} since this change.`,
  },
  {
    targets: (c) => whole(commands(c).some((cmd) => /\bpnputil\s+\/add-driver\b/i.test(cmd.run))),
    ms: D,
    is: (e) => deviceFailed(e) || driverInstallFailed(e),
    line: (n) => `${count(n, "device or driver failure")} in the day after this change.`,
  },
  {
    targets: (c) => whole(commands(c).some((cmd) => /\bwinget\s+(install|upgrade|uninstall)\b/i.test(cmd.run))),
    ms: H,
    is: (e) => appInstallFailed(e),
    line: (n) => `${count(n, "app install")} failed in the hour after this change.`,
  },
];

/** Incidents worth comparing, in the order they're named. App crashes are left out: too many come and go on their own. */
export const COMPARED: { kind: IncidentKind; one: string }[] = [
  { kind: "blueScreen", one: "blue screen" },
  { kind: "shutdown", one: "sudden shutdown" },
  { kind: "hardware", one: "hardware error" },
  { kind: "driverReset", one: "graphics driver reset" },
  { kind: "disk", one: "disk error" },
];

/** How far back a kind of incident counts as the PC's own habit, and how many after a change stand out from one. */
const BEFORE_DAYS = 28, STANDS_OUT = 3;

/**
 * Serious incidents from `at` until `until` against the same kinds before `at`, one line per kind that stands out:
 * "1 sudden shutdown since this change, none in the week before." `what` names the thing. A PC that already did it in
 * the weeks before would have done it again anyway, so there it takes 3 or more, and more than in all those weeks.
 */
function incidentLines(events: readonly PCEvent[], at: number, until: number, what: string): string[] {
  const found = incidents(events);
  const tally = (kind: IncidentKind, start: number, end: number) => found.filter((i) => i.kind === kind && i.start >= start && i.start < end).length;
  const lines: string[] = [];
  for (const { kind, one } of COMPARED) {
    const after = tally(kind, at, until), before = tally(kind, at - BEFORE_DAYS * D, at);
    if (!before && after) lines.push(`${count(after, one)} since ${what}, none in the week before.`);
    else if (after > before && after >= STANDS_OUT) lines.push(`${count(after, one)} since ${what}, ${before} in the weeks before.`);
  }
  return lines;
}

/**
 * The same check for something that isn't a change Rig made, like a Windows update installed at `at`: serious incidents
 * in the week after it against the weeks before, one line per kind that stands out.
 */
export function troubleAround(at: number, events: readonly PCEvent[], now: number, what: string): string[] {
  return incidentLines(events, at, Math.min(now, at + CHECK_DAYS * D), what);
}

/**
 * Whether Windows logged trouble after `c`, from the PC's events. The time after runs from the change for a week, and
 * stops early when a Windows update put the change back (its drift note), since what came after that isn't the change's.
 */
export function checkChange(c: Change, events: readonly PCEvent[], now: number): ChangeCheck {
  const at = Date.parse(c.at), span = CHECK_DAYS * D;
  const drifted = c.drift ? Date.parse(c.drift.at) : Infinity;
  const until = Math.min(now, drifted, at + span);

  // Windows names a failed service by its display name. When its start type changes, as Rig's service steps do, it logs
  // both names (7040), so those events say which display name is which service.
  const displayNames = (name: string) => events.flatMap((e) => (startTypeChanged(e) && same(e.facts?.key, name) && e.facts?.service ? [e.facts.service] : []));
  const lines: string[] = [];
  const claimed = new Set<PCEvent>();
  for (const w of watches) {
    for (const target of w.targets(c)) {
      const end = Math.min(until, at + w.ms);
      const names = displayNames(target);
      const hits = events.filter((e) => e.t >= at && e.t < end && !claimed.has(e) && w.is(e, target, names));
      hits.forEach((e) => claimed.add(e));
      if (hits.length) lines.push(w.line(hits.length, target));
    }
  }

  lines.push(...incidentLines(events, at, until, "this change"));

  if (lines.length) return { status: "trouble", text: "Windows logged trouble after this change. Undo puts it back.", lines };
  if (until >= at + span) return { status: "clear", text: "No trouble in Windows' logs in the week after this change.", lines };
  if (until < now) return { status: "clear", text: "No trouble in Windows' logs while this change was in place.", lines };
  return { status: "watching", text: "No trouble in Windows' logs so far; Rig keeps checking for a week.", lines };
}

/** A change's check as the chat sees it: the status, and what Rig found when there's trouble. */
export interface LogCheck { status: ChangeCheck["status"]; found?: string[] }

export function changeLogCheck(c: Change, events: readonly PCEvent[], now: number): LogCheck {
  const { status, lines } = checkChange(c, events, now);
  return lines.length ? { status, found: lines } : { status };
}
