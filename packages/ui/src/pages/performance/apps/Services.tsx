// Windows' services: whether each runs and how it starts, and starting, stopping and setting them, each on Rig's card.
import type { ReactNode } from "react";
import { finds, inOrder, serviceOff, type PCService } from "@rig/core";
import { MenuButton, RowMenu, type MenuEntry } from "../../../components/Menu";
import { useKept } from "../../../nav";
import { ReadFailed, type Read } from "../../../reads";
import { Loading } from "../../../components/Loading";
import { Facts, Part, Sheet } from "./AppSheet";
import { askService, serviceMenu, startItems, type Ask, type Here } from "./menus";
import { Table, useColumns, useHold, useSort, type Col } from "./Table";

const COLS: readonly Col[] = [
  { id: "what", name: "What it's for", words: true, wide: 200 }, { id: "state", name: "State", words: true, wide: 84 }, { id: "start", name: "Starts", words: true, wide: 132 }, { id: "pid", name: "PID", wide: 64 },
  { id: "group", name: "Group", words: true }, { id: "short", name: "Short name", words: true }, { id: "account", name: "Account", words: true }, { id: "path", name: "File", words: true },
];
const FIRST = ["what", "state", "start", "pid"];
const value = (s: PCService, id: string): string | number | undefined => (id === "title" ? s.title : s[id as "what" | "state" | "start" | "pid" | "group" | "name" | "account" | "path"]);

type Which = "all" | "running" | "stopped";
const WHICH: Record<Which, string> = { all: "All", running: "Running", stopped: "Not running" };
export interface ServiceFilter { which: Which; others?: boolean }
export const useServiceFilter = () => useKept<ServiceFilter>("services.filter", { which: "all" });
/** Which services show: the ones that run or don't, and Windows' own or only the rest. */
export function ServicePick({ at, onPick }: { at: ServiceFilter; onPick: (f: ServiceFilter) => void }) {
  const items = (): MenuEntry[] => [...(Object.keys(WHICH) as Which[]).map((which) => ({ label: WHICH[which], on: at.which === which, run: () => onPick({ ...at, which }) })), "line", { label: "Leave out Windows' own", on: !!at.others, run: () => onPick({ ...at, others: !at.others }) }];
  return <MenuButton label="Which services" className="btn sm ax-which" items={items}>{WHICH[at.which]}{at.others && ", not Windows'"}<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 8 4 4 4-4" /></svg></MenuButton>;
}

export function Services({ read, q, filter, here, open, onEscape }: { read: Read<PCService[]>; q: string; filter: ServiceFilter; here: Here; open: boolean; onEscape: () => void }) {
  const [sort, onSort] = useSort("services", { by: "name", up: true }), columns = useColumns("services", COLS, FIRST), hold = useHold(open, `${sort.by}${sort.up}`);
  if (read.state !== "read") return read.state === "failed" ? <ReadFailed read={read} what="Windows' services" /> : <Loading rows={8} shape="event">Reading Windows' services…</Loading>;
  const by = sort.by === "name" ? "title" : sort.by === "short" ? "name" : sort.by, cols = columns.shown;
  const list = inOrder(read.value.filter((s) => (filter.which === "all" || (s.state === "Stopped") === (filter.which === "stopped")) && (!filter.others || !s.windows) && (!q.trim() || finds(q.trim(), [s.title, s.name, s.what, s.group, s.pid]))), (s) => value(s, by), sort.up, (s) => s.title);
  const lines = hold.order(list, (s) => s.name).map((s) => {
    const cells = Object.fromEntries(cols.map((c) => { const v = value(s, c.id === "short" ? "name" : c.id); return [c.id, { text: v === undefined ? "" : String(v), quiet: c.id === "state" && s.state === "Stopped" }]; }));
    return { key: `service:${s.name}`, label: s.title, name: <b>{s.title}</b>, cells, className: s.state === "Stopped" ? "is-off" : undefined, open: () => here.open({ kind: "service", name: s.name }), menu: () => serviceMenu(s, here, () => [s.title, ...cols.map((c) => cells[c.id].text)].join("\t")) };
  });
  return <Table label="Services" name="Name" all={`${read.value.filter((s) => s.state === "Running").length} of ${read.value.length} running`} sort={sort} onSort={onSort} columns={columns} groups={[{ id: "services", lines }]} hold={hold.on} onEscape={onEscape} empty="No service like that." />;
}

export function ServiceSheet({ service: s, here, canOpen, ask, onAsk, onClose, onDone }: { service: PCService; here: Here; /** Its process is in the list. */ canOpen: boolean; ask: Ask | null; onAsk: (a: Ask | null) => void; onClose: () => void; onDone: () => void }) {
  const act = (words: string, action: "start" | "stop" | "restart"): ReactNode => { const off = serviceOff(s, action); return <button type="button" className="btn sm" disabled={!!off} title={off ?? undefined} onClick={() => onAsk(askService(s, action))}>{words}</button>; };
  const stopped = s.state === "Stopped", off = serviceOff(s, stopped ? "start" : "stop");
  return (
    <Sheet title={s.title} ask={ask} onAsk={onAsk} onClose={onClose} onDone={onDone} actions={<><RowMenu label={s.title} items={() => serviceMenu(s, { ...here, open: (o, a) => (a ? onAsk({ ...a, quick: false }) : here.open(o)) }, undefined, true)} />{stopped ? act("Start…", "start") : <>{act("Restart…", "restart")}{act("Stop…", "stop")}</>}</>}>
      {s.what && <p className="ax-note is-quiet">{s.what}</p>}
      <Part title="This service">
        <Facts label="This service" of={[
          ["State", s.state], ["Starts", s.start, <MenuButton key="s" label={`Starts, ${s.start}`} className="f-link" items={() => startItems(s, onAsk)}>Change</MenuButton>],
          !!s.pid && ["Process", canOpen ? <button key="p" type="button" className="f-link" onClick={() => here.open({ kind: "proc", pid: s.pid! })}>PID {s.pid}</button> : `PID ${s.pid}`],
          ["Group", s.group], ["Short name", s.name === s.title ? undefined : s.name], ["Account", s.account], ["File", s.path],
        ]} />
      </Part>
      {off && <p className="ax-note is-quiet">{off}.</p>}
    </Sheet>
  );
}
