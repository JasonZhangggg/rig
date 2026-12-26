// Who is signed in, where more than one person is.
import { inOrder, memText, shareText, type PcUser } from "@rig/core";
import { copy } from "../../../components/Menu";
import type { Here } from "./menus";
import { since } from "./rows";
import { Table, useColumns, useSort, type Col } from "./Table";

const COLS: readonly Col[] = [{ id: "cpu", name: "Processor" }, { id: "memMb", name: "Memory" }, { id: "processes", name: "Processes" }, { id: "since", name: "Signed in", wide: 112 }, { id: "state", name: "State", words: true }];
export function Users({ list, here, onEscape }: { list: readonly PcUser[]; here: Here; onEscape: () => void }) {
  const [sort, onSort] = useSort("users", { by: "cpu", up: false }), columns = useColumns("users", COLS, COLS.map((c) => c.id));
  const lines = inOrder(list, (u) => (sort.by === "name" ? u.name : u[sort.by as "cpu" | "memMb" | "processes" | "since" | "state"]), sort.up, (u) => u.name).map((u) => {
    const cells = { cpu: { text: u.cpu === undefined ? "" : shareText(u.cpu), share: (u.cpu ?? 0) / 100 }, memMb: { text: u.memMb === undefined ? "" : memText(u.memMb) }, processes: { text: u.processes === undefined ? "" : String(u.processes) }, since: { text: u.since === undefined ? "" : since(u.since) }, state: { text: u.state === "Active" ? (u.me ? "You" : "Signed in") : "Signed in, not here" } };
    const open = () => here.go("processes", u.name);
    return { key: `user:${u.id}`, label: u.name, name: <b>{u.name}</b>, cells, open, menu: () => [{ label: "See its processes", run: open }, { label: "Copy", note: "Ctrl+C", run: () => copy([u.name, ...columns.shown.map((c) => cells[c.id as keyof typeof cells].text)].join("\t")) }] };
  });
  return <Table label="Users" name="Name" sort={sort} onSort={onSort} columns={columns} groups={[{ id: "users", lines }]} onEscape={onEscape} />;
}
