// What's running, read while something shows it, and kept for the last minutes so an app's details can draw it.
import { useEffect, useState } from "react";
import { procsOf, RUNNING_EVERY_MS, type RunningRead } from "@rig/core";
import { useRead } from "../../../reads";
import { useActions } from "../../../state";
import { useHere } from "../../logs/Recorder";

/** Whether what's running can be read here. Not on the website, or of another PC on the account. */
export function useCanRun() { const { client } = useActions(); return useHere() && !!client.runningApps; }

/** What's running, read every `everyMs` while something shows it. */
export function useRunning(everyMs = RUNNING_EVERY_MS) {
  const { client } = useActions(), can = useCanRun();
  return { can, from: useRead<RunningRead>("runningApps", can && ((id) => client.runningApps!(id)), { onChange: false, everyMs }) };
}

/** Whether something from `at` is younger than `ms`, said anew the moment it no longer is. */
export function useFresh(at: number, ms: number): boolean {
  const [, look] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => look((n) => n + 1), Math.max(0, at + ms - Date.now()));
    return () => clearTimeout(t);
  }, [at, ms]);
  return Date.now() < at + ms;
}

// ----- The last minutes of each app and process -----

export type Use = "cpu" | "gpu" | "memory" | "disk" | "network";
type Point = { t: number } & Partial<Record<Use, number>>;
const KEEP_MS = 5 * 60_000 + 10_000;
/** Longer than this between two reads is a time nobody looked, not a straight line. */
const GAP_MS = 20_000;
let trail = new Map<string, Point[]>(), last = 0;
export const appTrail = (key: string) => `app:${key}`, procTrail = (pid: number) => `pid:${pid}`;

/** Adds a read to what's kept, once, and lets go of what's older than the chart. In memory alone. */
export function keepRead(read: RunningRead) {
  if (read.at <= last) return;
  const gap = read.at - last > GAP_MS && last > 0, next = new Map<string, Point[]>();
  const add = (id: string, x: { cpu: number; gpu?: number; memMb: number; diskKBps: number; netKBps?: number }) => {
    const was = (trail.get(id) ?? []).filter((p) => p.t > read.at - KEEP_MS);
    next.set(id, [...was, ...(gap && was.length ? [{ t: last + 1 }] : []), { t: read.at, cpu: x.cpu, gpu: x.gpu, memory: x.memMb, disk: x.diskKBps, network: x.netKBps }]);
  };
  for (const a of read.apps) add(appTrail(a.key), a);
  for (const p of procsOf(read.apps)) add(procTrail(p.pid), p);
  // One that ended keeps its line while its details may be open.
  for (const [id, was] of trail) if (!next.has(id) && was[was.length - 1].t > read.at - 60_000) next.set(id, was);
  trail = next;
  last = read.at;
}
export const kept = (id: string, use: Use, as: (v: number) => number): { t: number; v: number | null }[] => (trail.get(id) ?? []).map((p) => ({ t: p.t, v: p[use] === undefined ? null : as(p[use]!) }));
