// What starts with Windows, what each cost the last time and what Rig says of it. A switch drafts, and Review opens the same
// sheet the startup apps list always did; one from the menu goes straight to it.
import { useEffect, useState } from "react";
import { bootLine, cpuTimeText, finds, fixSteps, inOrder, startupGuide, startupOff, type RunningApp, type StartupAppView, type StartupEntry } from "@rig/core";
import { DetailSheet } from "../../../components/DetailSheet";
import { RowMenu } from "../../../components/Menu";
import { Loading } from "../../../components/Loading";
import { ReadFailed, useRead } from "../../../reads";
import { useActions, useAppSelector } from "../../../state";
import { Facts, Part } from "./AppSheet";
import { startupMenu, type Here, type Switch } from "./menus";
import { AppIcon, since } from "./rows";
import { Table, useColumns, useHold, useSort, type Cell, type Col, type Group } from "./Table";

const WHY = "Picked in the startup apps list.";
const COLS: readonly Col[] = [
  { id: "what", name: "What it is", words: true }, { id: "publisher", name: "Publisher", words: true, wide: 130 }, { id: "impact", name: "Impact", words: true, wide: 76 }, { id: "cpu", name: "Processor time", wide: 108 }, { id: "disk", name: "Drive use" },
  { id: "running", name: "Running", words: true, wide: 76 }, { id: "from", name: "Kept in", words: true }, { id: "scope", name: "Starts for", words: true }, { id: "off", name: "Turned off", wide: 112 }, { id: "on", name: "Starts", wide: 62 },
];
const FIRST = ["publisher", "impact", "cpu", "running", "on"];
const IMPACT = ["None", "Low", "Medium", "High"];

/** What starts with Windows, as Windows says it now; before that, or with an older helper, the names and switches Rig has anyway. */
export function useStartup() {
  const { client } = useActions(), apps = useAppSelector((c) => c.pc.settings?.startup, Object.is);
  const read = useRead<StartupEntry[]>("startupEntries", client.startupEntries && ((id) => client.startupEntries!(id)), { also: JSON.stringify(apps ?? []) });
  const list = read.state === "read" ? read.value : client.startupEntries && read.state !== "failed" ? undefined : apps?.map((a: StartupAppView): StartupEntry => ({ name: a.name, enabled: a.enabled, scope: a.scope }));
  return { read, list };
}

/** The switches as drafted, and the way to Rig's review of them. */
export function useSwitches(list: readonly StartupEntry[] | undefined) {
  const { review, client } = useActions(), [want, setWant] = useState<Record<string, boolean>>({}), [busy, setBusy] = useState(false);
  // One that reads the way it was wanted is done, so a change undone later isn't asked for again.
  useEffect(() => { setWant((was) => { const left = Object.entries(was).filter(([name, on]) => list?.some((s) => s.name === name && s.enabled !== on)); return left.length === Object.keys(was).length ? was : Object.fromEntries(left); }); }, [list]);
  const go = async (picks: Record<string, boolean>) => { if (busy) return; setBusy(true); try { await review(fixSteps(Object.entries(picks).map(([name, enabled]) => ({ kind: "startup.app", name, enabled }))), { by: "you", why: WHY }); } finally { setBusy(false); } };
  return { want, flip: (s: StartupEntry) => setWant((was) => { const { [s.name]: had, ...rest } = was; return had === undefined ? { ...was, [s.name]: !s.enabled } : rest; }), go, busy, can: client.caps.applyChanges, count: Object.keys(want).length };
}
export type Switches = ReturnType<typeof useSwitches>;
export const ReviewButton = ({ of: s }: { of: Switches }) => <button type="button" className={s.count ? "btn sm primary" : "btn sm"} disabled={!s.count || s.busy} onClick={() => void s.go(s.want)}>{s.count > 1 ? `Review ${s.count} changes` : s.count ? "Review 1 change" : "Review changes"}</button>;

const suggest = (s: StartupEntry) => startupGuide(s.title ?? s.name)?.suggest;
const what = (s: StartupEntry) => startupGuide(s.title ?? s.name)?.what;
const value = (s: StartupEntry, id: string): string | number | undefined => {
  switch (id) {
    case "name": return s.title ?? s.name;
    case "what": return what(s);
    case "impact": return s.impact && IMPACT.indexOf(s.impact);
    case "cpu": return s.cpuMs;
    case "disk": return s.diskKB;
    case "running": return s.running === undefined ? undefined : s.running ? "Yes" : "No";
    case "scope": return s.scope === "machine" ? "Everyone" : "You";
    case "off": return s.offAt;
    case "on": return s.enabled ? 1 : 0;
    default: return s[id as "publisher" | "from"];
  }
};
const text = (s: StartupEntry, id: string): string => {
  const v = value(s, id);
  if (v === undefined) return "";
  return id === "impact" ? (s.impact === "None" ? "" : s.impact!) : id === "cpu" ? secs(s.cpuMs!) : id === "disk" ? kb(s.diskKB!) : id === "off" ? since(s.offAt!) : id === "on" ? (s.enabled ? "On" : "Off") : String(v);
};
const secs = (ms: number) => (ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : cpuTimeText(ms / 1000)), kb = (n: number) => (n >= 1024 ? `${(n / 1024).toFixed(1)} MB` : `${Math.round(n)} KB`);

export function Startup({ of: { read, list }, q, switches: sw, here, runs, open, onEscape }: { of: ReturnType<typeof useStartup>; q: string; switches: Switches; here: Here; /** The running app it starts. */ runs: (s: StartupEntry) => RunningApp | undefined; open: boolean; onEscape: () => void }) {
  const [sort, onSort] = useSort("startup", { by: "cpu", up: false }), all = COLS.filter((c) => c.id === "on" || c.id === "scope" || c.id === "what" || list?.some((s) => value(s, c.id) !== undefined));
  const columns = useColumns("startup", all, FIRST), hold = useHold(open || sw.count > 0, `${sort.by}${sort.up}`), boot = useAppSelector((c) => c.pc.settings?.boot, Object.is);
  if (!list) return read.state === "failed" ? <ReadFailed read={read} what="what starts with Windows" /> : <Loading rows={8} shape="event">Reading what starts with Windows…</Loading>;
  const shown = hold.order(inOrder(list.filter((s) => !q.trim() || finds(q.trim(), [s.title, s.name, s.publisher, what(s), s.path])), (s) => value(s, sort.by), sort.up, (s) => s.title ?? s.name), (s) => s.name);
  const line = (s: StartupEntry) => {
    const off = startupOff(s), draft = sw.want[s.name], on = draft ?? s.enabled, name = s.title ?? s.name;
    const cells: Record<string, Cell> = Object.fromEntries(columns.shown.map((c) => [c.id, { text: text(s, c.id), quiet: c.id === "impact" && s.impact !== "High" }]));
    const locked = !!off || !sw.can;
    cells.on = { text: `${on}|${draft}|${locked}|${sw.busy}`, draw: locked ? <span className="rn-state-word" title={off ?? undefined}>{on ? "On" : "Off"}</span> : <button type="button" className="switch set-toggle" role="switch" tabIndex={-1} aria-checked={on} aria-label={`${name} starts with Windows`} disabled={sw.busy} onClick={() => sw.flip(s)}><i /></button> };
    return { key: `startup:${s.name}`, label: name, look: `${draft}`, icon: <AppIcon app={s.icon ? s : runs(s) ?? {}} />, name: <><b>{name}</b>{draft !== undefined && <span className="chip no-dot quiet">{draft ? "On" : "Off"} after review</span>}</>, cells, open: () => here.open({ kind: "startup", name: s.name }), menu: () => startupMenu(s, here, switchOf(sw), runs(s), () => [name, ...columns.shown.map((c) => text(s, c.id))].join("\t")) };
  };
  const off = shown.filter((s) => s.enabled && suggest(s) === "off" && !startupOff(s)), keep = shown.filter((s) => suggest(s) === "keep"), rest = shown.filter((s) => !off.includes(s) && !keep.includes(s));
  const groups: Group[] = [
    { id: "off", name: "Rig suggests turning off", lines: off.map(line), note: sw.can && off.length > 1 && <button type="button" className="f-link" disabled={sw.busy} onClick={() => void sw.go(Object.fromEntries(off.map((s) => [s.name, false])))}>{`Turn off all ${off.length}…`}</button> },
    { id: "rest", name: "Up to you", lines: rest.map(line) }, { id: "keep", name: "Best left on", lines: keep.map(line) },
  ];
  return (
    <>
      <Table label="Startup apps" name="Name" all={`${list.filter((s) => s.enabled).length} of ${list.length} on`} sort={sort} onSort={onSort} columns={columns} groups={groups} hold={hold.on} onEscape={onEscape} empty="Nothing like that starts with Windows." />
      {boot && <p className="rn-foot faint">{bootLine(boot)}.</p>}
    </>
  );
}
export const switchOf = (sw: Switches): Switch => ({ can: sw.can, turn: (name, on) => void sw.go({ [name]: on }) });

export function StartupSheet({ entry: s, running, here, switches: sw, onClose }: { entry: StartupEntry; running?: RunningApp; here: Here; switches: Switches; onClose: () => void }) {
  const off = startupOff(s), says = suggest(s), guide = what(s), name = s.title ?? s.name;
  // The review has the page to itself, so the details go before it comes.
  const turn = () => { onClose(); void sw.go({ [s.name]: !s.enabled }); };
  return (
    <DetailSheet title={name} onClose={onClose} actions={<><RowMenu label={name} items={() => startupMenu(s, here, { can: sw.can, turn }, running)} />{!off && sw.can && <button type="button" className="btn sm" onClick={turn}>{s.enabled ? "Turn off…" : "Turn on…"}</button>}</>}>
      {(guide || says) && <p className="ax-note is-quiet">{[guide, says === "off" ? "Fine to turn off" : says === "keep" ? "Best left on" : null].filter(Boolean).join(". ")}.</p>}
      <Part title="At startup">
        <Facts label="At startup" of={[
          ["Starts with Windows", `${s.enabled ? "Yes" : "No"}${s.offAt ? `, turned off ${since(s.offAt)}` : ""}`], ["Starts for", s.scope === "machine" ? "Everyone on this PC" : "You"],
          s.impact && s.impact !== "None" && ["Impact", s.impact], s.cpuMs !== undefined && ["Processor time", secs(s.cpuMs)], s.diskKB !== undefined && ["Drive use", kb(s.diskKB)],
          s.running !== undefined && ["Running now", s.running && running ? <button key="r" type="button" className="f-link" onClick={() => here.open({ kind: "app", key: running.key })}>Yes</button> : s.running ? "Yes" : "No"],
          ["Publisher", s.publisher], ["Kept in", s.from], ["File", s.path], s.command !== s.path && ["Command", s.command],
        ]} />
      </Part>
      {off && <p className="ax-note is-quiet">{off}.</p>}
    </DetailSheet>
  );
}
