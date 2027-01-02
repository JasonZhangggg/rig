// An app and a process as rows of a table: the columns they can show, and what each says.
import { APP_COLUMNS, columnText, columnTotal, columnValue, isProc, procApp, runningKind, statusWord, type AppColumnId, type AppProc, type AppRow, type RunningApp, type RunningRead } from "@rig/core";
import { clock, shortDay } from "../../logs/words";
import { startOfDay } from "../stretch";
import type { Cell, Col, Line } from "./Table";
import { appMenu, endKey, procMenu, type Here } from "./menus";
import type { Use } from "./useRunning";

type Totals = RunningRead["totals"];
/** Windows fills memory on purpose, so only from here is it running short. */
const MEMORY_SHORT = 0.92;
/** A cell is full at these rates, in KB/s: a busy SSD's everyday reading and writing, and a hundred-megabit line. */
const DRIVE_FULL_KBPS = 100 * 1024, NET_FULL_KBPS = 12.5 * 1024;
const share = (id: AppColumnId, v: number, t: Totals): number | undefined => {
  switch (id) {
    case "cpu": case "gpu": return v / 100;
    case "memory": return t.memTotalMb ? v / t.memTotalMb : 0;
    case "disk": return v / DRIVE_FULL_KBPS;
    case "network": return v / NET_FULL_KBPS;
    default: return undefined;
  }
};
export const USES: readonly Use[] = ["cpu", "gpu", "memory", "disk", "network"];
export const useOf = (col?: string) => USES.find((u) => u === col);
/** "9:40 AM" today, with its day before that. */
export const since = (t: number) => (startOfDay(t) === startOfDay(Date.now()) ? clock(t) : `${shortDay(t)}, ${clock(t)}`);

/** The columns this PC's helper has something for, each under the whole PC's figure. */
export function appCols(rows: readonly AppRow[], t: Totals, procs: boolean): Col[] {
  return APP_COLUMNS.filter((c) => (procs || !c.procOnly) && (c.id === "status" || rows.some((r) => columnValue(r, c.id) !== undefined))).map((c) => {
    const all = columnTotal(c.id, t);
    return { id: c.id, name: c.name, words: c.words, ...(all === undefined ? {} : { all: c.id === "cpu" || c.id === "gpu" ? `${Math.round(all)}%` : columnText(c.id, all, since) }), look: c.id === "memory" && t.memUsedMb >= t.memTotalMb * MEMORY_SHORT, ...(c.id === "started" ? { wide: 112 } : c.id === "cpuTime" ? { wide: 104 } : c.id === "pid" ? { wide: 60 } : {}) };
  });
}
export function appCells(r: AppRow, cols: readonly Col[], t: Totals): Record<string, Cell> {
  return Object.fromEntries(cols.map((c) => { const id = c.id as AppColumnId, v = columnValue(r, id); return [id, { text: columnText(id, v ?? (id === "gpu" || id === "network" ? 0 : undefined), since), ...(typeof v === "number" ? { share: share(id, v, t) } : {}) }]; }));
}

/** The icon Windows shows for it, or where it gave none a plain one: a cog for a service, a window for the rest. */
export function AppIcon({ app }: { app: Pick<RunningApp, "icon" | "service"> }) {
  if (app.icon) return <img className="rn-icon" src={app.icon} alt="" width={20} height={20} />;
  return <svg className="rn-icon is-plain" viewBox="0 0 24 24" width={20} height={20} aria-hidden="true">{app.service ? <><circle cx="12" cy="12" r="3" /><path d="M10.2 3.5h3.6l.5 2.3 1.9 1.1 2.3-.7 1.8 3.1-1.8 1.6v2.2l1.8 1.6-1.8 3.1-2.3-.7-1.9 1.1-.5 2.3h-3.6l-.5-2.3-1.9-1.1-2.3.7-1.8-3.1 1.8-1.6v-2.2L3.7 9.3l1.8-3.1 2.3.7 1.9-1.1z" /></> : <><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M3.5 9h17M6.5 6.8h.01M9 6.8h.01" /></>}</svg>;
}

/** What's unusual about it, beside its name. A Status column says the rest of it, so this leaves it out then. */
export function Marks({ row, ended, status }: { row: AppRow; ended?: boolean; status?: boolean }) {
  if (ended) return <span className="chip quiet">Ended</span>;
  const s = statusWord(row), set = row.priority && row.priority !== "Normal" && runningKind(isProc(row) ? procApp(row) : row) === "app";
  return <>{!status && s === "Efficiency mode" && <svg className="rn-eco" viewBox="0 0 20 20" role="img" aria-label={s}><title>{s}</title><path d="M4.5 15.5c1-4 3.500-6 7-7M6 13.500c-1.500-5 2-9 10-9 0 8-4 11.500-10 9z" /></svg>}{!status && s && s !== "Efficiency mode" && <span className={`chip ${s === "Not responding" ? "bad" : "no-dot quiet"}`}>{s}</span>}{set && <span className="chip no-dot quiet">{row.priority} priority</span>}</>;
}
const marks = (r: AppRow, ended?: boolean) => `${ended}|${statusWord(r)}|${r.priority}`;

/** What a row copies: its name, then each column as it's shown. */
const copied = (name: string, cells: Record<string, Cell>, cols: readonly Col[]) => () => [name, ...cols.map((c) => cells[c.id]?.text ?? "")].join("\t");
interface Of { cols: readonly Col[]; totals: Totals; here: Here; procs: readonly AppProc[] }

export function appLine(a: RunningApp, { cols, totals, here }: Of, { ended, expanded, expand }: { ended?: boolean; expanded?: boolean; expand?: (to: boolean) => void } = {}): Line {
  const cells = appCells(a, cols, totals), status = cols.some((c) => c.id === "status"), at = { kind: "app", key: a.key } as const;
  return {
    key: a.key, label: a.name, icon: <AppIcon app={a} />, name: <><b>{a.name}</b><Marks row={a} ended={ended} status={status} /></>, look: `${marks(a, ended)}|${status}|${!!a.icon}`, cells,
    className: ended ? "is-gone" : a.hung ? "is-hung" : undefined, expanded, expand, open: (col) => here.open({ ...at, use: useOf(col) }), end: ended ? undefined : () => endKey(a, at, here),
    menu: () => (ended ? [] : appMenu(a, here, { copyText: copied(a.name, cells, cols), expand: expand && !expanded ? () => expand(true) : undefined })),
  };
}
/** One of an app's windows, under it. */
export const windowLine = (a: RunningApp, title: string, i: number, { here }: Of): Line => ({
  key: `${a.key}/window/${i}`, label: title, sub: true, className: "is-bare", look: title, cells: {}, icon: <svg className="rn-icon is-plain is-small" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M3.5 9h17" /></svg>, name: <span className="rn-title">{title}</span>,
  open: () => here.open({ kind: "app", key: a.key }), end: () => endKey(a, { kind: "app", key: a.key }, here),
  menu: () => [here.show && { label: `Switch to ${a.name}`, run: () => here.show!("front", a.procs?.find((p) => p.window)?.pid ?? a.pids[0]) }, "line", { label: "Copy its title", run: () => void navigator.clipboard?.writeText(title) }],
});
/** A process: under its app, or on its own among all of them. */
export function procLine(p: AppProc, { cols, totals, here, procs }: Of, { sub, ended }: { sub?: boolean; ended?: boolean } = {}): Line {
  const cells = appCells(p, cols, totals), has = (id: string) => cols.some((c) => c.id === id), name = p.name ?? p.exe, at = { kind: "proc", pid: p.pid } as const;
  const own = sub && name === p.app.name ? p.exe : name, beside = sub && !has("pid") ? `PID ${p.pid}` : "";
  return {
    key: `pid:${p.pid}`, label: own, sub, icon: sub ? <i className="rn-icon is-small" /> : <AppIcon app={p.app} />, name: <>{sub ? <span className="rn-title">{own}</span> : <b>{own}</b>}{beside && <span className="rn-by">{beside}</span>}<Marks row={p} ended={ended} status={has("status")} /></>, look: `${own}|${beside}|${marks(p, ended)}|${has("status")}`, cells,
    className: ended ? "is-gone" : undefined, open: (col) => here.open({ ...at, use: useOf(col) }), end: ended ? undefined : () => endKey(procApp(p), at, here), menu: () => (ended ? [] : procMenu(p, procs, here, copied(`${name} (${p.pid})`, cells, cols))),
  };
}
