// An app's or one process's details, at the side: what it uses now and over the last minutes, its windows and processes, which
// file it is and how it was started, who it talks to and the services it runs, and what Rig can do about it. While a card
// waits for an answer it has the sheet to itself.
import { useMemo, useState, type ReactNode } from "react";
import { columnText, columnValue, coreList, cpuTimeText, leftAloneWhy, memText, procApp, runningKind, statusWord, type AppLook, type AppProc, type RunningApp } from "@rig/core";
import { DetailSheet } from "../../../components/DetailSheet";
import { InlineStep } from "../../../components/InlineStep";
import { MenuButton, RowMenu } from "../../../components/Menu";
import { useRead } from "../../../reads";
import { useActions } from "../../../state";
import { BigChart, type BigChartProps } from "../../simple/BigChart";
import { scaleTo } from "../../simple/chartScale";
import { askApp, askCores, canAll, priorityItems, appMenu, type Ask, type Here, type Open } from "./menus";
import { since, USES } from "./rows";
import { appTrail, kept, procTrail, type Use } from "./useRunning";

/** The sheet every row's details are in, or the card that's waiting, in the same place. */
export function Sheet({ title, line, actions, ask, onAsk, onClose, onDone, children }: { title: string; line?: ReactNode; actions?: ReactNode; ask: Ask | null; onAsk: (a: Ask | null) => void; onClose: () => void; onDone: () => void; children: ReactNode }) {
  const off = () => (ask?.quick ? onClose() : onAsk(null));
  return (
    <DetailSheet title={title} line={line} actions={ask ? <button type="button" className="btn" onClick={() => onAsk(null)}>See its details</button> : actions} onClose={onClose}>
      {ask ? <InlineStep key={ask.title} step={ask.step} title={ask.title} why="Picked in Performance's Apps." own={ask.own} rigBuilt={ask.rigBuilt} onClose={off} onDone={onDone} /> : children}
    </DetailSheet>
  );
}

export type Fact = [name: string, value: ReactNode, does?: ReactNode] | false | null | undefined | 0 | "";
/** Facts by name; one with no value isn't there. */
export function Facts({ label, of }: { label: string; of: readonly Fact[] }) {
  const shown = of.filter((f): f is [string, ReactNode, ReactNode?] => !!f && f[1] !== undefined && f[1] !== null && f[1] !== "");
  return shown.length ? <dl className="ax-facts" aria-label={label}>{shown.map(([k, v, does]) => <div key={k}><dt>{k}</dt><dd>{v}</dd>{does}</div>)}</dl> : null;
}
export const Part = ({ title, children }: { title: string; children: ReactNode }) => <section className="ax-part" aria-label={title}><h3>{title}</h3>{children}</section>;

const tenth = (v: number) => (v < 10 ? v.toFixed(1) : String(Math.round(v)));
/** How each measure is drawn: what one of its unit is, and the least the scale covers, so idling isn't drawn as mountains. */
const DRAWN: Record<Use, { name: string; draw: (max: number) => Pick<BigChartProps, "unit" | "say"> & { per: number; least: number } }> = {
  cpu: { name: "Processor", draw: () => ({ unit: "%", per: 1, say: tenth, least: 5 }) }, gpu: { name: "Graphics", draw: () => ({ unit: "%", per: 1, say: tenth, least: 5 }) },
  memory: { name: "Memory", draw: (m) => (m >= 1024 ? { unit: "GB", per: 1024, say: (v) => v.toFixed(1), least: 0.5 } : { unit: "MB", per: 1, say: (v) => String(Math.round(v)), least: 50 }) },
  disk: { name: "Drives", draw: (m) => (m >= 1024 ? { unit: "MB/s", per: 1024, say: tenth, least: 1 } : { unit: "KB/s", per: 1, say: (v) => String(Math.round(v)), least: 50 }) },
  network: { name: "Network", draw: (m) => (m >= 1024 ? { unit: "MB/s", per: 1024, say: tenth, least: 1 } : { unit: "KB/s", per: 1, say: (v) => String(Math.round(v)), least: 50 }) },
};
const nowOf = (r: RunningApp | AppProc, use: Use) => columnValue(r, use) as number | undefined;

/** What it uses now, each a way to draw it, over the last minutes of the picked one. */
function Uses({ row, trail, use, onUse }: { row: RunningApp | AppProc; trail: string; use: Use; onUse: (u: Use) => void }) {
  const has = USES.filter((u) => nowOf(row, u) !== undefined), at = has.includes(use) ? use : has[0], now = nowOf(row, at) ?? 0;
  const raw = kept(trail, at, (v) => v), most = Math.max(now, ...raw.flatMap((p) => p.v ?? [])), { per, least, ...draw } = DRAWN[at].draw(most);
  // A share of the processor or the graphics card is drawn against all of it, as everywhere else.
  const scale = draw.unit === "%" ? { from: 0, to: 100, ticks: [0, 25, 50, 75, 100] } : scaleTo(Math.max(least, most / per));
  return (
    <>
      <div className="ax-uses" role="group" aria-label="What it uses now" style={{ gridTemplateColumns: `repeat(${has.length}, minmax(0, 1fr))` }}>
        {has.map((u) => <button key={u} type="button" aria-pressed={u === at} onClick={() => onUse(u)}><span>{DRAWN[u].name}</span><b>{columnText(u, nowOf(row, u), since)}</b></button>)}
      </div>
      <div className="sp ps-chart ax-chart"><BigChart key={at} {...draw} scale={scale} points={raw.map((p) => ({ t: p.t, v: p.v === null ? null : p.v / per }))} now={now / per} /></div>
    </>
  );
}

/** Which of the processor's cores it may use: a tick each. */
function Cores({ of, all, onPick }: { of: readonly number[]; all: number; onPick: (cores: number[]) => void }) {
  const [on, setOn] = useState(() => new Set(of)), same = on.size === of.length && of.every((c) => on.has(c)), list = Array.from({ length: all }, (_, i) => i);
  return (
    <fieldset className="ax-cores">
      <legend>Cores it may use</legend>
      <div>{list.map((c) => <label key={c}><input type="checkbox" checked={on.has(c)} onChange={() => setOn((was) => { const to = new Set(was); if (!to.delete(c)) to.add(c); return to; })} />{c}</label>)}</div>
      <p>
        <button type="button" className="btn sm" disabled={on.size === all} onClick={() => setOn(new Set(list))}>Tick all</button>
        <button type="button" className="btn sm" disabled={!on.size || same} onClick={() => onPick([...on])}>Use these…</button>
      </p>
    </fieldset>
  );
}

const SHOWN = 6;
function Many<T>({ of, draw }: { of: readonly T[]; draw: (x: T, i: number) => ReactNode }) {
  const [all, setAll] = useState(false);
  return <>{(all ? of : of.slice(0, SHOWN)).map(draw)}{of.length > SHOWN && !all && <li className="is-more"><button type="button" className="f-link" onClick={() => setAll(true)}>{`Show all ${of.length}`}</button></li>}</>;
}

export function AppSheet({ open, app: whole, proc, procs, ended, here, ask, onAsk, onClose, onDone }: {
  open: Extract<Open, { kind: "app" | "proc" }>; /** The app, or the one the process belongs to. */ app: RunningApp; proc?: AppProc; procs: readonly AppProc[]; ended: boolean;
  here: Here; ask: Ask | null; onAsk: (a: Ask | null) => void; onClose: () => void; onDone: () => void;
}) {
  const { client } = useActions(), [use, setUse] = useState<Use>(open.use ?? "cpu"), [pick, setPick] = useState(!!open.pick);
  const app = useMemo(() => (proc ? procApp(proc) : whole), [proc, whole]), one = proc ?? (whole.procs?.length === 1 ? { ...whole.procs[0], app: whole } : undefined);
  const kind = runningKind(app), why = leftAloneWhy(kind), can = kind === "app" && !ended, all = canAll(app), pid = proc?.pid ?? app.pids[0];
  const read = useRead<AppLook>(`appLook:${pid}`, !ended && all && client.appLook && ((id) => client.appLook!(id, pid)));
  const look = read.state === "read" ? read.value : undefined, inApp = proc && whole.pids.length > 1, name = proc ? proc.name ?? proc.exe : app.name;
  const act = (words: string, a: Ask, main?: boolean) => <button type="button" className={main ? "btn sm primary" : "btn sm"} onClick={() => onAsk(a)}>{words}</button>;
  const status = ended ? undefined : statusWord(app), signer = look?.signer === null ? "No one. The file isn't signed" : look?.signer && `${look.signer}${look.trusted === false ? ", which Windows doesn't trust" : ""}`;
  const value = (id: Parameters<typeof columnValue>[1]) => { const v = columnValue(proc ?? whole, id); return v === undefined ? undefined : columnText(id, v, since); };
  const started = proc?.started ?? (columnValue(whole, "started") as number | undefined), everyEco = !!app.eco && (app.procs ?? []).every((p) => p.eco), of = look?.cores, count = look?.allCores;
  const args = look?.command && look.path && look.command.replace(/^"([^"]+)"/, "$1").trim() === look.path ? undefined : look?.command, exes = [app.exe, ...(app.also ?? [])].join(", ");
  const runs = [...(proc ? [] : whole.procs ?? [])].map((p) => ({ ...p, app: whole })).sort((a, b) => (nowOf(b, use) ?? 0) - (nowOf(a, use) ?? 0));
  const line = (inApp || status || ended || proc) && <span className="ax-line">{proc && <span>PID {proc.pid}</span>}{inApp && <span>Part of <button type="button" className="f-link" onClick={() => here.open({ kind: "app", key: whole.key, use })}>{whole.name}</button></span>}{ended ? <span className="chip quiet">Ended</span> : status && status !== "Efficiency mode" && <span className={`chip ${app.hung ? "bad" : "no-dot quiet"}`}>{status}</span>}</span>;
  const actions = !ended && (
    <>
      <RowMenu label={name} items={() => appMenu(app, { ...here, open: (o, a) => (a ? onAsk({ ...a, quick: false }) : "pick" in o && o.pick ? setPick(true) : here.open(o)) }, { proc, procs, sheet: true })} />
      {here.show && app.windows.length > 0 && <button type="button" className="btn sm" onClick={() => here.show!("front", app.procs?.find((p) => p.window)?.pid ?? pid)}>Switch to</button>}
      {can && all && app.windows.length > 0 && act("Close…", askApp(app, "close"))}
      {can && act("End…", askApp(app, "end"), app.hung)}
      {kind === "explorer" && act("Restart File Explorer…", askApp(app, "restartExplorer"))}
    </>
  );
  return (
    <Sheet title={name} line={line || undefined} actions={actions || undefined} ask={ask} onAsk={onAsk} onClose={onClose} onDone={onDone}>
      {app.hung && !ended && <p className="ax-note">{`Windows says ${app.name} isn't responding. It may come back by itself in a minute. If it doesn't, end it.`}</p>}
      {!ended && why && <p className="ax-note is-quiet">{why}</p>}
      {!ended && <Uses row={proc ?? whole} trail={proc ? procTrail(proc.pid) : appTrail(whole.key)} use={use} onUse={setUse} />}
      {app.windows.length > 0 && <Part title={app.windows.length === 1 ? "Window" : `${app.windows.length} windows`}><ul className="ax-list">{app.windows.map((w, i) => <li key={`${i}${w}`}><span>{w}</span></li>)}</ul></Part>}
      {runs.length > 1 && (
        <Part title={`${runs.length} processes`}>
          <ul className="ax-list">{runs.map((p) => <li key={p.pid}><button type="button" onClick={() => here.open({ kind: "proc", pid: p.pid, use })}><span>{p.name === whole.name ? p.exe : p.name ?? p.exe}</span><small>PID {p.pid}</small><b>{columnText(use, nowOf(p, use), since)}</b></button></li>)}</ul>
        </Part>
      )}
      <Part title={proc ? "This process" : "This app"}>
        <Facts label="How it runs" of={[
          app.priority && ["Priority", app.priority, can && <MenuButton label={`Priority, ${app.priority}`} className="f-link" items={() => priorityItems(app, onAsk)}>Change</MenuButton>],
          all && ["Efficiency mode", everyEco ? "On" : app.eco ? "On for some of it" : "Off", can && <button type="button" className="f-link" onClick={() => onAsk(askApp(app, everyEco ? "ecoOff" : "eco"))}>{everyEco ? "Turn off…" : "Turn on…"}</button>],
          !!of && !!count && ["Cores", of.length >= count ? `All ${count}` : `${coreList(of)} of ${count}`, can && <button type="button" className="f-link" aria-expanded={pick} onClick={() => setPick(!pick)}>{pick ? "Hide" : "Choose"}</button>],
        ]} />
        {pick && can && of && count && <Cores key={of.join()} of={of} all={count} onPick={(cores) => { setPick(false); onAsk(askCores(app, cores)); }} />}
        <Facts label="About it" of={[
          started !== undefined && ["Started", since(started)],
          look?.parent && ["Started by", <button key="p" type="button" className="f-link" disabled={!procs.some((p) => p.pid === look.parent!.pid)} onClick={() => here.open({ kind: "proc", pid: look.parent!.pid })}>{look.parent.exe}</button>],
          proc ? null : ["Program", exes],
          ["File", look?.path ?? app.path],
          !!one && ["Command", args],
          signer ? ["Signed by", signer] : ["Publisher", app.publisher],
          ["Version", look?.version],
          !!one?.user && ["Account", `${one.user}${one.admin ? ", as administrator" : ""}`], !one && app.admin && ["Runs as", "Administrator"],
          !!one && !proc && ["PID", String(one.pid)], ["Type", one?.kind],
          ["Processor time", typeof columnValue(proc ?? whole, "cpuTime") === "number" ? cpuTimeText(columnValue(proc ?? whole, "cpuTime") as number) : undefined], ["Committed memory", value("commit")],
          (app.gpuMemMb ?? 0) > 0 && ["Graphics memory", memText(app.gpuMemMb!)], ["Graphics engine", app.gpuEngine], ["Threads", value("threads")], ["Handles", value("handles")],
        ]} />
      </Part>
      {!!look?.services?.length && <Part title={look.services.length === 1 ? "Its service" : `${look.services.length} services`}><ul className="ax-list"><Many of={look.services} draw={(s) => <li key={s.name}>{here.services ? <button type="button" onClick={() => here.open({ kind: "service", name: s.name })}><span>{s.title}</span></button> : <span>{s.title}</span>}</li>} /></ul></Part>}
      {!!one && !!look?.connections?.length && <Part title={look.connections.length === 1 ? "1 connection" : `${look.connections.length} connections`}><ul className="ax-list"><Many of={look.connections} draw={(c, i) => <li key={i}><span>{c.remote ?? `Listens on ${c.local}`}</span><small>{[c.proto, c.state].filter(Boolean).join(", ")}</small></li>} /></ul></Part>}
    </Sheet>
  );
}
