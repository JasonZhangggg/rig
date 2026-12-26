// Performance's list down the side: the apps, the whole PC, each part with what it reads and its last minute as a
// small line, then games and recordings. On a narrow page it's one button that says where you are and opens the same list.
import { useMemo, useState, type ReactNode } from "react";
import type { Reading } from "@rig/core";
import { copy, menuOn } from "../../components/Menu";
import { useTraces } from "../../components/sheet";
import { useMenu } from "../../components/useMenu";
import { useHistoryRead } from "../../reads";
import { useApp, useData, useMachineWord, useStillPC } from "../../state";
import { useLibrary } from "../Games";
import { listed } from "../logs/Recordings";
import { useRunning } from "./apps/useRunning";
import type { Place } from "./places";

const ICONS = {
  apps: "M3.5 4.5h5v4h-5zM3.5 11.5h5v4h-5zM11.5 5.5h5M11.5 8h5M11.5 12.5h5M11.5 15h5", whole: "M2.5 10.5h3l2-5.5 4 10 2-4.5h4",
  games: "M6.5 5.5h7a4.2 4.2 0 0 1 4.1 5l-.6 2.8a2 2 0 0 1-3.5.8L12 12.5H8l-1.5 1.6a2 2 0 0 1-3.5-.8l-.6-2.8a4.2 4.2 0 0 1 4.1-5zM7 7.8v2.4M5.8 9h2.4M13 9h.01", recorded: "M10 4a6 6 0 1 0 .01 0zM10 8a2 2 0 1 0 .01 0z",
};
/** How often the apps are counted while they aren't what's on the page. */
const COUNT_EVERY_MS = 10_000;

export type At = "apps" | "whole" | "games" | "recorded" | string;

export function Rail({ at, places }: { at: At; places: readonly Place[] }) {
  const { pc } = useApp(), still = useStillPC(), word = useMachineWord(), [open, setOpen] = useState(false), box = useMenu(open, () => setOpen(false)), traces = useTraces();
  const { can, from } = useRunning(COUNT_EVERY_MS), apps = from.state === "read" ? from.value.apps.length : undefined;
  const week = useHistoryRead("7d"), played = useLibrary(still, week.points, "7d")?.hours, saved = listed(useData("recordings").recordings), under = saved.some((r) => r.state === "recording");
  const sensors = useMemo(() => (pc.readings ?? []).filter((r) => r.value != null).length, [pc.readings]);
  const items: { id: At; to: string; name: string; line: string; mark: ReactNode; /** Its page on My PC. */ specs?: string }[] = [
    ...(can || at === "apps" ? [{ id: "apps", to: "running", name: "Apps", line: apps === undefined ? "" : `${apps} running`, mark: <Mark d={ICONS.apps} /> }] : []),
    { id: "whole", to: "logs", name: `Whole ${word}`, line: sensors ? `${sensors} sensors` : "", mark: <Mark d={ICONS.whole} /> },
    ...places.map((p) => ({ id: p.id, to: `performance/${p.id}`, name: p.name, line: p.line, specs: p.part === "network" ? undefined : `pc/${p.part}`, mark: traces && <Thumb points={p.lead && traces.get(p.lead.id)?.points} top={p.top ?? (p.least && Math.max(p.least, ...(p.lead ? traces.get(p.lead.id)?.points ?? [] : []).map((x) => (x.v ?? 0) * 1.1))) ?? 100} type={p.lead?.type} /> })),
    { id: "games", to: "games", name: "Games", line: played === undefined ? "" : played > 0 ? `${Math.round(played * 10) / 10} h this week` : "None this week", mark: <Mark d={ICONS.games} /> },
    { id: "recorded", to: "recorded", name: "Recordings", line: under ? "Recording now" : saved.length ? `${saved.length} saved` : "None yet", mark: <Mark d={ICONS.recorded} /> },
  ], here = items.find((i) => i.id === at);
  return (
    <div className={`pf-rail${traces ? "" : " is-plain"}`} ref={box}>
      <button type="button" className="pf-where" aria-expanded={open} onClick={() => setOpen(!open)}><b>{here?.name}</b><span>{here?.line}</span><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 8 4 4 4-4" /></svg></button>
      <nav aria-label="Performance" data-open={open || undefined}>
        {items.map((i) => <a key={i.id} href={`#${i.to}`} aria-current={i.id === at ? "page" : undefined} data-first={i.id === "games" || undefined} onClick={() => setOpen(false)} {...menuOn(i.name, () => [
          { label: "Open", run: () => { location.hash = i.to; } }, i.specs && { label: "Its specs", run: () => { location.hash = i.specs!; } }, "line", i.line && { label: "Copy", run: () => copy(`${i.name}: ${i.line}`) }])}>{traces && i.mark}<span><b>{i.name}</b>{i.line && <> <small>{i.line}</small></>}</span></a>)}
      </nav>
    </div>
  );
}

const Mark = ({ d }: { d: string }) => <svg className="pf-icon" viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>;

const W = 56, H = 41;
/** How far back the small lines go: the same minute as the page's own chart. */
const THUMB_MS = 60_000;
/** The last minute, against all there is of it. A temperature starts from a cool room, so it isn't half a box of nothing. */
function Thumb({ points = [], top, type }: { points?: readonly { t: number; v: number | null }[]; top: number; type?: Reading["type"] }) {
  const end = points[points.length - 1]?.t ?? 0, low = type === "temperature" ? 20 : 0, runs: { t: number; v: number }[][] = [[]];
  for (const p of points) if (end - p.t > THUMB_MS + 2000) continue; else if (p.v === null) runs.push([]); else runs[runs.length - 1].push({ t: p.t, v: p.v });
  const x = (t: number) => W - ((end - t) / THUMB_MS) * W, y = (v: number) => H - 1 - (Math.min(1, Math.max(0, (v - low) / (top - low || 1)))) * (H - 3);
  return (
    <svg className="pf-thumb" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {runs.filter((r) => r.length > 1).map((r) => { const d = r.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join(""); return <g key={r[0].t}><path className="a" d={`${d}L${x(r[r.length - 1].t).toFixed(1)} ${H}L${x(r[0].t).toFixed(1)} ${H}Z`} /><path d={d} /></g>; })}
    </svg>
  );
}
