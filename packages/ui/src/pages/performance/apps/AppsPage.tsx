// Performance's Apps, with what Task Manager has: the apps and what each uses this moment, read again every two seconds while
// it's on screen; every process; Windows' services; what starts with Windows; who is signed in; and, with the time over the
// page, what each app used before now. One table for all of them (Table.tsx), one sheet at the side for a row's details, and
// everything that changes the PC on Rig's usual card in it. Windows' own processes, services and Rig itself say why Rig
// leaves them alone. Only in the Rig app on the PC itself.
import { useEffect, useMemo, useRef, useState } from "react";
import { columnValue, finds, groupRunning, inOrder, procsOf, rowWords, RUNNING_EVERY_MS, runningKind, type AppColumnId, type AppProc, type AppRow, type PCService, type PcUser, type RunningApp, type RunningRead } from "@rig/core";
import { FilterBox } from "../../../components/sheet/Find";
import { Loading } from "../../../components/Loading";
import { useKept } from "../../../nav";
import { ReadFailed, readValue, useRead } from "../../../reads";
import { useActions, useAppSelector, useStillPC, useUI } from "../../../state";
import { isNow, type Time } from "../time";
import { AppSheet } from "./AppSheet";
import { exeOf, type Ask, type Here, type Open, type View } from "./menus";
import { Past } from "./Past";
import { prefs, setPrefs, usePrefs } from "./prefs";
import { appCols, appLine, procLine, windowLine } from "./rows";
import { ServicePick, Services, ServiceSheet, useServiceFilter } from "./Services";
import { ReviewButton, Startup, StartupSheet, useStartup, useSwitches } from "./Startup";
import { Table, useColumns, useHold, useSort, type Group, type Line } from "./Table";
import { keepRead, useCanRun, useFresh, useRunning } from "./useRunning";
import { Users } from "./Users";

/** An answer older than this isn't what the apps use now: it shows until the first fresh one, but it isn't called live. */
const LIVE_MS = 3 * RUNNING_EVERY_MS;
const NAMES: Record<View, string> = { apps: "Apps", processes: "Processes", services: "Services", startup: "Startup", users: "Users" };
const FIND: Record<View, string> = { apps: "Find an app", processes: "Find a process", services: "Find a service", startup: "Find a startup app", users: "Find a person" };
const NOW: Time["span"] = "1m";

export function Apps(p: { time: Time; onTime: (t: Partial<Time>) => void }) {
  const pc = useStillPC(), can = useCanRun();
  return can ? <Views {...p} /> : <p className="rn-away muted">{`This shows what each app on ${pc.name} is using now. It needs the Rig app open on ${pc.name}.`}</p>;
}

function Views({ time, onTime }: { time: Time; onTime: (t: Partial<Time>) => void }) {
  const { client, set, toast } = useActions(), ui = useUI(), pc = useStillPC(), past = !isNow(time.span) && !!client.appsUsed;
  const [picked, setView] = useKept<View>("apps.view", "apps"), [finding, setFinding] = useKept<Partial<Record<View, string>>>("apps.find", {});
  const [open, setOpen] = useKept<Open | null>("running.open", ui.runningApp ? { kind: "app", key: ui.runningApp } : null), [ask, setAsk] = useState<Ask | null>(null);
  const live = !past && (picked === "apps" || picked === "processes" || !!open), { from } = useRunning(live ? RUNNING_EVERY_MS : 10_000), read = readValue(from), again = from.again;
  const users = useRead<PcUser[]>("pcUsers", client.pcUsers && ((id) => client.pcUsers!(id)), { onChange: false, everyMs: 30_000 }), people = readValue(users) ?? [];
  const services = useRead<PCService[]>("services", client.services && (picked === "services" || open?.kind === "service") && ((id) => client.services!(id)), { everyMs: 5000 });
  const startup = useStartup(), switches = useSwitches(startup.list), [filter, setFilter] = useServiceFilter();
  const threads = useAppSelector((c) => Number(/(\d+) threads/.exec(c.pc.parts?.cpu?.specs?.find(([k]) => k === "Cores")?.[1] ?? "")?.[1]) || undefined, Object.is);
  if (read) keepRead(read);
  const full = !!read?.apps.some((a) => a.procs?.length), apps = read?.apps ?? [], procs = useMemo(() => procsOf(read?.apps ?? []), [read]);
  const views = (["apps", full && "processes", client.services && "services", (client.startupEntries || startup.list?.length) && "startup", people.length > 1 && "users"] as (View | false)[]).filter((v): v is View => !!v);
  const view = past || !views.includes(picked) ? "apps" : picked, q = finding[view] ?? "", find = (text: string, at = view) => setFinding((was) => ({ ...was, [at]: text }));

  // What another page points at opens, here already or on the way in, with its row in view behind it.
  const pointed = useRef<string | null>(null);
  useEffect(() => {
    if (ui.runningApp) { pointed.current = ui.runningApp; setView("apps"); setOpen({ kind: "app", key: ui.runningApp }); if (!isNow(time.span)) onTime({ span: NOW }); set({ runningApp: null }); }
    if (!pointed.current || !read) return;
    const row = document.getElementById(`rn-${pointed.current}`);
    pointed.current = null;
    row?.scrollIntoView?.({ block: "center" });
  }, [read, ui.runningApp]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ctrl+F goes to the box, as in any app.
  const tools = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "f" && !document.querySelector(".scrim")) { const box = tools.current?.querySelector("input"); if (box) { e.preventDefault(); box.focus(); box.select(); } } };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);

  // An app or a process keeps its details while they're open, even once it's gone (ended), so its card can say what happened.
  const seen = useRef({ apps: new Map<string, RunningApp>(), procs: new Map<number, AppProc>() });
  for (const a of apps) seen.current.apps.set(a.key, a);
  for (const p of procs) seen.current.procs.set(p.pid, p);
  // The process whose details are open. Windows gives an ended one's number to another, which isn't this one.
  const held = useRef<{ of: number; proc?: AppProc }>({ of: 0 });

  const startupOf = (a: Pick<RunningApp, "exe">) => (client.startupEntries ? startup.list?.find((s) => exeOf(s)?.toLowerCase() === a.exe.toLowerCase()) : undefined);
  const here: Here = {
    open: (what, card) => { if (!isNow(time.span)) onTime({ span: NOW }); setAsk(card ?? null); setOpen(what); },
    go: (to, text) => { setOpen(null); setAsk(null); setView(to); if (text !== undefined) find(text, to); },
    show: client.showApp && full ? (what, pid) => { void client.showApp!(pc.id, what, pid).catch((e: unknown) => toast(e instanceof Error && e.message ? e.message : "Windows didn't open it.")); } : undefined,
    startupOf, services: !!client.services, cores: threads,
  };
  const close = () => { setOpen(null); setAsk(null); }, clear = () => find("");
  const runs = (s: { path?: string; command?: string }) => { const exe = exeOf(s)?.toLowerCase(); return exe ? apps.find((a) => a.exe.toLowerCase() === exe) : undefined; };

  const sheet = (): React.ReactNode => {
    if (open?.kind !== "proc") held.current = { of: 0 };
    if (!open || past) return null;
    if (open.kind === "service") { const s = readValue(services)?.find((x) => x.name === open.name); return s && <ServiceSheet key={s.name} service={s} here={here} canOpen={procs.some((p) => p.pid === s.pid)} ask={ask} onAsk={setAsk} onClose={close} onDone={() => { services.again(); again(); }} />; }
    if (open.kind === "startup") { const s = startup.list?.find((x) => x.name === open.name); return s && <StartupSheet key={s.name} entry={s} running={runs(s)} here={here} switches={switches} onClose={close} />; }
    if (open.kind === "proc") {
      const live = procs.find((p) => p.pid === open.pid);
      if (held.current.of !== open.pid) held.current = { of: open.pid, proc: live ?? seen.current.procs.get(open.pid) };
      const now = live && live.started === held.current.proc?.started ? live : undefined, p = now ?? held.current.proc;
      if (now) held.current.proc = now;
      return p && <AppSheet key={p.pid} open={open} app={p.app} proc={p} procs={procs} ended={!now} here={here} ask={ask} onAsk={setAsk} onClose={close} onDone={again} />;
    }
    const now = apps.find((a) => a.key === open.key), a = now ?? seen.current.apps.get(open.key);
    return a && <AppSheet key={a.key} open={open} app={a} procs={procs} ended={!now} here={here} ask={ask} onAsk={setAsk} onClose={close} onDone={again} />;
  };

  const body = () => {
    if (past) return <Past time={time} onTime={onTime} q={q} here={here} running={apps} onEscape={clear} />;
    if (view === "services") return <Services read={services} q={q} filter={filter} here={here} open={open?.kind === "service"} onEscape={clear} />;
    if (view === "startup") return <Startup of={startup} q={q} switches={switches} here={here} runs={runs} open={open?.kind === "startup"} onEscape={clear} />;
    if (view === "users") return <Users list={people.filter((u) => finds(q, [u.name]))} here={here} onEscape={clear} />;
    if (!read) return from.state === "failed" ? <ReadFailed read={from} what="what's running" /> : <Loading rows={8} shape="event">Reading what's running…</Loading>;
    return view === "processes" ? <Processes read={read} procs={procs} q={q} here={here} open={!!open} onEscape={clear} />
      : <AppTable read={read} procs={procs} q={q} here={here} open={open} gone={open?.kind === "app" && !apps.some((a) => a.key === open.key) ? seen.current.apps.get(open.key) : undefined} onEscape={clear} />;
  };
  return (
    <section className="rn" aria-label="Apps">
      <div className="ax-tools" ref={tools}>
        {views.length > 1 && <div className="seg" role="group" aria-label="Show">{views.map((v) => <button key={v} type="button" aria-pressed={v === view} onClick={() => { if (!isNow(time.span) && v !== "apps") onTime({ span: NOW }); setView(v); }}>{NAMES[v]}</button>)}</div>}
        <span className="ax-room" />
        {view === "services" && <ServicePick at={filter} onPick={setFilter} />}
        <FilterBox q={q} onFind={(t) => find(t)} placeholder={FIND[view]} />
        {view === "startup" ? switches.can && <ReviewButton of={switches} /> : here.show && view !== "services" && !past && <button type="button" className="btn sm" onClick={() => here.show!("run")}>Run a new task</button>}
      </div>
      {!past && (view === "apps" || view === "processes") && read && <Reading from={from} />}
      {body()}
      {sheet()}
    </section>
  );
}

function Reading({ from }: { from: ReturnType<typeof useRunning>["from"] }) {
  const live = useFresh(from.state === "read" ? from.at : 0, LIVE_MS);
  return from.state !== "read" ? null : from.failed ? <p className="rn-state">Rig couldn't read it just now. Trying again…</p> : !live ? <p className="rn-state">Reading…</p> : null;
}

const valueOf = (by: string) => (r: AppRow): string | number | undefined => (by === "name" ? r.name ?? r.exe : columnValue(r, by as AppColumnId));
interface TableOf { read: RunningRead; procs: AppProc[]; q: string; here: Here; onEscape: () => void }

function AppTable({ read, procs, q, here, open, gone, onEscape }: TableOf & { open: Open | null; gone?: RunningApp }) {
  const [sort, onSort] = useSort("apps", { by: "cpu", up: false }), flat = !!usePrefs().flat, hold = useHold(!!open, `${sort.by}${sort.up}${flat}`), [wide, setWide] = useKept<string[]>("running.expanded", []);
  const all = useMemo(() => appCols(read.apps, read.totals, false), [read]), cols = useSteady(all), columns = useColumns("apps", cols, ["cpu", "gpu", "memory", "disk", "network"]), shown = useWithFigures(columns.shown, all);
  const words = q.trim(), of = { cols: shown, totals: read.totals, here, procs }, value = valueOf(sort.by), listed = gone ? [...read.apps, gone] : read.apps;
  const mine = (p: AppProc) => finds(words, [p.name, p.exe, p.pid]);
  const lines = (list: RunningApp[]): Line[] => hold.order([...inOrder(list, value, sort.up, (a) => a.name)].sort((a, b) => Number(!!b.hung) - Number(!!a.hung)), (a) => a.key).flatMap((a): Line[] => {
    const own: AppProc[] = (a.procs ?? []).map((p) => ({ ...p, app: a })), inside = own.length > 1 || a.windows.length > 1;
    // What was looked for is one of its processes: it shows with them, so the one found is in sight.
    const found = !!words && inside && !finds(words, [a.name, a.exe, a.publisher, ...a.windows]), on = inside && (wide.includes(a.key) || found);
    const top = appLine(a, of, { ended: a === gone, ...(inside ? { expanded: on, expand: (to: boolean) => setWide((was) => (to ? [...was, a.key] : was.filter((k) => k !== a.key))) } : {}) });
    return on ? [top, ...a.windows.map((w, i) => windowLine(a, w, i, of)), ...(own.length > 1 ? hold.order(inOrder(found ? own.filter(mine) : own, value, sort.up, (p) => String(p.pid)), (p) => `p${p.pid}`).map((p) => procLine(p, of, { sub: true })) : [])] : [top];
  });
  const list = words ? listed.filter((a) => finds(words, rowWords(a))) : [...listed], { apps, background } = groupRunning(list, "cpu"), windows = background.filter((a) => runningKind(a) === "windows");
  const groups: Group[] = flat ? [{ id: "all", lines: lines(list) }] : [{ id: "apps", name: "Apps", lines: lines(apps) }, { id: "background", name: "Background", lines: lines(background.filter((a) => !windows.includes(a))) }, { id: "windows", name: "Windows", lines: lines(windows) }];
  return <Table label="Apps" name="Name" all={`${read.processes} processes`} sort={sort} onSort={onSort} columns={{ ...columns, shown }} more={() => [{ label: "In groups", on: !prefs().flat, stay: true, run: () => setPrefs({ flat: !prefs().flat }) }]} groups={groups} hold={hold.on} onEscape={onEscape} empty="Nothing running is called that." />;
}

function Processes({ read, procs, q, here, open, onEscape }: TableOf & { open: boolean }) {
  const [sort, onSort] = useSort("processes", { by: "cpu", up: false }), hold = useHold(open, `${sort.by}${sort.up}`);
  const all = useMemo(() => appCols(procs, read.totals, true), [procs, read]), cols = useSteady(all), columns = useColumns("processes", cols, ["cpu", "gpu", "memory", "disk", "network", "pid"]), shown = useWithFigures(columns.shown, all);
  const of = { cols: shown, totals: read.totals, here, procs }, list = q.trim() ? procs.filter((p) => finds(q.trim(), rowWords(p))) : procs;
  const lines = hold.order(inOrder(list, valueOf(sort.by), sort.up, (p) => `${p.name ?? p.exe} ${p.pid}`), (p) => String(p.pid)).map((p) => procLine(p, of));
  return <Table label="Processes" name="Name" all={`${read.processes} processes`} sort={sort} onSort={onSort} columns={{ ...columns, shown }} groups={[{ id: "processes", lines }]} hold={hold.on} onEscape={onEscape} empty="No process is called that." />;
}

/** The same columns while the same ones have something to say, so a row isn't drawn again for the figures over them. */
function useSteady<C extends { id: string }>(all: C[]): C[] {
  const was = useRef(all);
  if (was.current.map((c) => c.id).join() !== all.map((c) => c.id).join()) was.current = all;
  return was.current;
}
const useWithFigures = <C extends { id: string }>(shown: C[], all: C[]): C[] => shown.map((c) => all.find((x) => x.id === c.id) ?? c);
