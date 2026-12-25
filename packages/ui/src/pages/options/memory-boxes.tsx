// Look B: CPU-Z's Memory and SPD tabs at once. Every value sits in its box, every stick in a column, all of it in one view.
import type { ReactNode } from "react";
import { factRow, formatTemp, ratingWords, type UnitFacts } from "@rig/core";
import { PartSheet, UnitScope, Doors, type SheetProps } from "../../components/sheet";
import { useTempUnit } from "../../state";
import { channelRate, gb, useMemoryFacts, type Live } from "./memory-facts";

const Box = ({ title, children, className = "" }: { title: string; children: ReactNode; className?: string }) => <section className={`ob-box ${className}`} aria-label={title}><h2>{title}</h2>{children}</section>;
/** A stick's own facts, in the order CPU-Z's SPD tab has them. */
const STICK = ["ram.size", "ram.maker", "ram.part", "ram.form", "ram.ratedSpeed", "ram.now", "ram.ranks", "ram.chipMaker", "ram.chipRevision", "ram.made", "ram.xmp", "ram.expo", "ram.jedecMax", "ram.nominal"];
const NAMES: Record<string, string> = { "ram.ratedSpeed": "Rated", "ram.chipRevision": "Chip code", "ram.jedecMax": "Standard speed", "ram.made": "Date made", "ram.nominal": "Voltage" };

export function MemoryBoxes(props: SheetProps) {
  const m = useMemoryFacts(props), t = m.timings, unit = useTempUnit(), cols = (t?.cols ?? []).slice(0, 4);
  const rate = (f: (mts: number) => string) => cols.map((c) => (c.mts ? f(c.mts) : undefined));
  const rows: [string, (string | undefined)[]][] = [
    ["Clock, MHz", cols.map((c) => (c.mts ? String(c.now && m.clock ? m.clock : c.mts / 2) : undefined))],
    ...(t?.rows ?? []).filter((r) => !r.label.startsWith("Speed") && r.label !== "Real wait").map((r): [string, (string | undefined)[]] => [r.label.replace(/^.*, /, "").replace("Command rate", "CR"), r.cells.slice(0, 4)]),
    ["A channel, GB/s", rate((n) => gb(channelRate(n)))],
    ...(t?.rows ?? []).filter((r) => r.label === "Real wait").map((r): [string, (string | undefined)[]] => ["Real wait, ns", r.cells.slice(0, 4).map((c) => c?.replace(/ ns$/, ""))]),
  ];
  const facts = STICK.map((id) => ({ id, of: m.sticks.map((u) => factRow(u, id)) })), had = facts.filter((f) => f.of.some((r) => r?.value !== undefined));
  const lacks = facts.filter((f) => !had.includes(f) && f.id !== "ram.expo").map((f) => (NAMES[f.id] ?? f.of[0]?.label ?? "").replace(/^(?!XMP)./, (c) => c.toLowerCase()));
  const rated = m.slots.filter((s) => !s.free).map((s) => s.rated && ratingWords(s.rated));
  const heat = m.slots.some((s) => s.temp !== undefined);
  return (
    <PartSheet {...props}>
      <div className="om ob">
        <Box title="Speed" className="ob-speed">
          <div className="ob-lead"><p className="om-big">{m.now ?? "–"}<small>MT/s</small></p><p><b>{m.overclocked ? "Overclocked" : m.rated ? "At its rating" : ""}</b>{m.ratedSay}</p></div>
          <table className="ob-t">
            <thead><tr><th /><th scope="col" className="now">Now</th>{cols.slice(1).map((c) => <th key={c.name} scope="col">{c.name}</th>)}</tr></thead>
            <tbody>{rows.map(([name, cells]) => <tr key={name}><th scope="row">{name}</th>{cells.map((c, i) => <td key={i} className={c === undefined ? "none" : undefined}>{c ?? (i === 0 ? "Not read" : "–")}</td>)}</tr>)}</tbody>
          </table>
        </Box>
        <Box title="In use">
          <div className="ob-lead"><p className="om-big">{gb(m.used.now)}<small>GB</small></p><p><b>{m.used.now !== undefined && m.total ? `${Math.round((m.used.now / m.total) * 100)}%` : ""}</b>of {gb(m.total, 0)} GB</p></div>
          <dl className="ob-use">
            <Use name="Highest" live={{ now: m.used.high }} most={m.total} />
            <Use name="Available" live={m.free} most={m.total} />
            <Use name="Committed" live={m.committed} most={m.promise} />
            <Use name="Page file" live={m.page} most={m.pageSize.now} />
          </dl>
        </Box>
        <Box title="General" className="ob-wide">
          <dl className="ob-line">
            {([["Type", m.type], ["Size", m.total && `${gb(m.total, 0)} GB`], ["Sticks", m.text("ram.sticks")], ["Slots", m.text("ram.slots")], ["Channels", m.channels], ["Voltage", m.volts && `${m.volts.toFixed(2)} V`], ["Processor promises", m.promised && <>{m.promised} MT/s<small> looked up</small></>]] as [string, ReactNode][]).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
        </Box>
        {m.sticks.length > 0 && <Box title="Sticks" className="ob-wide">
          <table className="ob-t is-sticks">
            <thead><tr><th />{m.sticks.map((u: UnitFacts, i) => <th key={u.id} scope="col">{m.slots.filter((s) => !s.free)[i]?.name}</th>)}</tr></thead>
            <tbody>
              {had.map((f) => <tr key={f.id} className={f.id === "ram.part" ? "part" : undefined}><th scope="row">{NAMES[f.id] ?? f.of[0]?.label}</th>{f.of.map((r, i) => <td key={i} className={r?.value === undefined ? "none" : undefined}>{r?.text === undefined ? "–" : f.id === "ram.ratedSpeed" ? rated[i] ?? r.text : r.text}</td>)}</tr>)}
              {heat && <tr><th scope="row">Heat</th>{m.slots.filter((s) => !s.free).map((s, i) => <td key={i}>{s.temp === undefined ? "–" : formatTemp(s.temp, unit)}</td>)}</tr>}
              {lacks.length > 0 && <tr><th scope="row">Not read</th><td colSpan={m.sticks.length} className="none left">{lacks.join(", ").replace(/^./, (c) => c.toUpperCase())}</td></tr>}
            </tbody>
          </table>
        </Box>}
      </div>
      {!m.sticks.length && <UnitScope unit={m.all}><Doors /></UnitScope>}
    </PartSheet>
  );
}

const Use = ({ name, live, most }: { name: string; live: Live; most?: number }) => (live.now === undefined ? null : (
  <div><dt>{name}</dt><dd>{gb(live.now)}<small> of {gb(most, 0)} GB</small></dd><i aria-hidden="true"><b style={{ width: `${Math.min(100, (live.now / (most || live.now)) * 100)}%` }} /></i></div>
));
