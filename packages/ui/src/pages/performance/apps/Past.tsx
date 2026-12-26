// What each app used over a stretch of the past, from Windows' own record of it: processor time, what it read and wrote, and
// what it sent and got.
import { useRef } from "react";
import { cpuTimeText, finds, inOrder, type AppsUsedRead, type AppUsed, type RunningApp } from "@rig/core";
import { Loading } from "../../../components/Loading";
import { ReadFailed, useRead } from "../../../reads";
import { useActions } from "../../../state";
import { clock, dayName } from "../../logs/words";
import { StretchHead } from "../StretchHead";
import { useStretch } from "../stretch";
import type { Time } from "../time";
import { copy } from "../../../components/Menu";
import { searchOnline } from "../../../components/searchOnline";
import type { Here } from "./menus";
import { AppIcon } from "./rows";
import { Table, useColumns, useHold, useSort, type Col } from "./Table";

type Key = "cpuS" | "readMb" | "writeMb" | "downMb" | "upMb" | "frontS";
const NAMES: [Key, string][] = [["cpuS", "Processor time"], ["readMb", "Read"], ["writeMb", "Written"], ["downMb", "Downloaded"], ["upMb", "Uploaded"], ["frontS", "Processor time in front"]];
const size = (mb: number) => (mb < 0.05 ? "0 MB" : mb < 10 ? `${mb.toFixed(1)} MB` : mb < 1024 ? `${Math.round(mb)} MB` : `${(mb / 1024).toFixed(1)} GB`);
const say = (k: Key, v: number) => (k === "cpuS" || k === "frontS" ? cpuTimeText(v) : size(v));

export function Past({ time, onTime, q, here, running, onEscape }: { time: Time; onTime: (t: Partial<Time>) => void; q: string; here: Here; running: readonly RunningApp[]; onEscape: () => void }) {
  const { client } = useActions(), s = useStretch(time, onTime), span = useRef(s);
  span.current = s;
  // The stretch's end moves with the clock, so it's named by what was picked. Windows adds to its record once an hour.
  const read = useRead<AppsUsedRead | null>(`appsUsed:${s.key}`, client.appsUsed && ((id) => client.appsUsed!(id, span.current.from, span.current.to)), { onChange: false, everyMs: 600_000 });
  const [sort, onSort] = useSort("past", { by: "cpuS", up: false }), used = read.state === "read" ? read.value : undefined, sum = (k: Key) => used?.apps.reduce((n, a) => n + (a[k] ?? 0), 0) ?? 0;
  const cols: Col[] = NAMES.filter(([k]) => used?.apps.some((a) => a[k] !== undefined)).map(([id, name]) => ({ id, name, all: say(id, sum(id)), wide: id === "frontS" ? 158 : id === "cpuS" ? 108 : 92 }));
  const columns = useColumns("past", cols, NAMES.slice(0, 5).map(([k]) => k)), hold = useHold(false, `${sort.by}${sort.up}`), title = <StretchHead of={{ ...s, source: "" }} />;
  if (read.state !== "read") return <>{title}{read.state === "failed" ? <ReadFailed read={read} what="what apps used then" /> : <Loading rows={8} shape="event">Reading what apps used…</Loading>}</>;
  if (!used?.apps.length) return <>{title}<p className="muted pf-none">Windows keeps no record of what apps used {used ? "then" : "on this PC"}.</p></>;
  const list = inOrder(used.apps.filter((a) => !q.trim() || finds(q.trim(), [a.name, a.exe])), (a): number | string | undefined => (sort.by === "name" ? a.name : a[sort.by as Key]), sort.up, (a) => a.name);
  const most = Object.fromEntries(NAMES.map(([k]) => [k, sum(k) || 1]));
  const line = (a: AppUsed) => {
    const now = running.find((r) => r.key === a.key || r.exe.toLowerCase() === a.exe?.toLowerCase()), open = now && (() => here.open({ kind: "app", key: now.key }));
    const cells = Object.fromEntries(NAMES.map(([k]) => [k, { text: a[k] === undefined ? "" : say(k, a[k]!), share: k === "frontS" ? undefined : a[k]! / most[k] }]));
    return { key: `past:${a.key}`, label: a.name, name: <b>{a.name}</b>, icon: <AppIcon app={a.icon ? a : now ?? {}} />, look: `${!!(a.icon ?? now?.icon)}`, cells, open, menu: () => [open && { label: "What it uses now", run: open }, a.exe && { label: "Search online", run: () => searchOnline(a.exe, now?.publisher) }, "line" as const, { label: "Copy", note: "Ctrl+C", run: () => copy([a.name, ...columns.shown.map((c) => cells[c.id]?.text ?? "")].join("\t")) }].map((x) => x || null) };
  };
  // Windows forgets after about two months, and a new PC has less: said only when the stretch goes back further than that.
  const short = used.from - s.from > 36e5 && s.to - s.from > 36e5;
  return (
    <>
      {title}
      <Table label="What apps used" name="Name" all={`${used.apps.length} apps`} sort={sort} onSort={onSort} columns={columns} groups={[{ id: "past", lines: hold.order(list, (a) => a.key).map(line) }]} hold={hold.on} onEscape={onEscape} empty="No app like that used anything then." />
      {short && <p className="rn-foot faint">Windows' record starts {dayName(used.from)}, {clock(used.from)}.</p>}
    </>
  );
}
