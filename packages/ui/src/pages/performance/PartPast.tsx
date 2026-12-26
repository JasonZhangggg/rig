// One part over a stretch of the past: how hot or busy it got and when, in games and at rest, then its charts with the games
// shaded, and over a week or a month each day in a table.
import { useMemo, useState } from "react";
import { driveName, HISTORY_WINDOW_MS, historyRecorded, slowsAt, type HistoryKey, type HistoryPoint, type Recorded, type SensorType } from "@rig/core";
import { MiniTable, UnitSwitch } from "../../components/sheet";
import { useApp, useTemp } from "../../state";
import { AllSensors, value } from "../logs/Lanes";
import { partLines, type PartLine } from "../logs/PartSummary";
import { isPhone, momentText } from "../logs/words";
import { dateText } from "../../dateText";
import { useUnits } from "../sheets";
import { Figs } from "../simple/pieces";
import { PartHead } from "./PartHead";
import { onDrive, type Place } from "./places";
import { StretchBody, StretchHead } from "./StretchHead";
import { startOfDay, useStretch, type Stretch } from "./stretch";
import { useAskFans } from "./WholePC";
import type { Time } from "./time";

/** What the ten-minute history keeps of each part: its main reading, and how busy it was. */
const KEPT: Record<string, { main: HistoryKey; type: SensorType; load?: HistoryKey }> = {
  cpu: { main: "cpu", type: "temperature", load: "cpuLoad" }, gpu: { main: "gpu", type: "temperature", load: "gpuLoad" }, ram: { main: "mem", type: "load" },
  ssd: { main: "drive", type: "temperature" }, motherboard: { main: "board", type: "temperature" }, fans: { main: "fan", type: "fan" },
};

export function PartPast({ place, time, onTime }: { place: Place; time: Time; onTime: (t: Partial<Time>) => void }) {
  const s = useStretch(time, onTime), { pc } = useApp(), ask = useAskFans(s, place.filed);
  const mine = useMemo(() => (r: Recorded | null | undefined) => r && ofDrive(r, place, pc), [place.drive?.id, pc.units, pc.readings]); // eslint-disable-line react-hooks/exhaustive-deps
  const sheet = useUnits(place.part), other = !!sheet.def?.turns && !!sheet.unit && sheet.unit !== sheet.units[0];
  const logged = useMemo(() => mine(s.r), [mine, s.r]), inLog = !!logged?.parts.some((p) => p.id === place.filed);
  // Where the log kept none of its sensors, the ten-minute history still has its main one.
  const old = useMemo(() => (inLog || !s.r || s.live ? null : mine(historyRecorded(s.points, pc.kind))), [inLog, s.r, s.live, s.points, mine, pc.kind]);
  const r = old ?? logged, whole = useMemo(() => old ?? mine(s.whole), [old, mine, s.whole]);
  // The processor slows down where it's set to, which can be under what it's made for.
  const slows = place.filed === "cpu" && sheet.unit ? slowsAt(sheet.unit) : undefined, limits = slows === undefined ? s.limits : { ...s.limits, cpu: slows, cpuGuess: undefined };
  const has = !!r?.parts.some((p) => p.id === place.filed), name = place.drive ? place.name : `the ${place.name.toLowerCase()}`;
  const kept = place.drive && !onDrive(pc, place.drive, "drive") ? undefined : KEPT[place.filed];
  const line = has ? partLines(whole ?? r!, s.from, s.to, s.week, limits, s.device.cpu).find((l) => l.id === place.filed) : undefined;
  const turn = sheet.def?.turns && sheet.unit && <UnitSwitch units={sheet.units} at={sheet.unit.id} onPick={sheet.pick} label={`Which ${place.name.toLowerCase()}`} />;
  if (other) return <><PartHead place={place} name={sheet.unit!.name} now={false}>{turn}</PartHead><p className="muted pf-none">Rig keeps the past of the {sheet.units[0].name} only.</p></>;
  return (
    <>
      <PartHead place={place} now={false} right={<StretchHead of={s} />}>{turn}</PartHead>
      <section className="rd-readings" aria-label="Readings">
        <StretchBody of={s} empty={has ? undefined : KEPT[place.filed] || place.filed === "battery" ? `Nothing logged of ${name} in this stretch.${place.drive && !place.drive.main ? " Rig's background log keeps every drive; without it only the one Windows starts from." : ""}` : `Rig doesn't keep ${name} over time. Pick Now to see what it reads.`}>
          {line && <Past line={line} points={s.points} kept={kept} span={s.to - s.from} />}
          {r && <AllSensors only={place.filed} tall onAskFans={ask} r={r} whole={whole} from={s.from} to={s.to} limits={limits} bands={s.bands} marks={s.marks} compact={isPhone()} live={s.live} liveSpan={s.liveSpan} week={s.week} stretch={s.key} device={s.device} />}
        </StretchBody>
      </section>
      {kept && (time.span === "week" || time.span === "month") && !s.failed && <Days kept={kept} of={s} high={(from, to) => highest(whole, place.filed, from, to)} />}
    </>
  );
}

/** A part's highest between two times in the log the chart draws: its lead sensor's, or the fastest of all the fans. */
function highest(r: Recorded | null | undefined, part: string, from: number, to: number): number {
  const lead = r?.parts.find((p) => p.id === part)?.lead, of = !r ? [] : part === "fans" ? r.sensors.flatMap((s, i) => (s.type === "fan" ? [i] : [])) : lead === undefined ? [] : [lead];
  let top = -Infinity;
  for (const p of r?.points ?? []) if (p.t >= from && p.t < to) for (const i of of) top = Math.max(top, p.v[i] ?? -Infinity);
  return top;
}

/** A recording with Storage's sensors down to this drive's, by their own names. */
function ofDrive(r: Recorded, { drive }: Place, pc: Parameters<typeof onDrive>[0]): Recorded {
  if (!drive) return r;
  const parts = r.parts.flatMap((p) => {
    if (p.id !== "ssd") return [p];
    const sensors = p.sensors.filter((i) => onDrive(pc, drive, r.sensors[i].id));
    return sensors.length ? [{ ...p, sensors, lead: sensors.find((i) => r.sensors[i].type === "temperature") ?? sensors.find((i) => r.sensors[i].type === "load") ?? sensors[0] }] : [];
  });
  const bare = (s: Recorded["sensors"][number]) => { const of = pc.readings?.find((x) => x.id === s.id)?.unit ?? (s.hwName && driveName({ model: s.hwName, media: "unknown" })); return of && s.name.startsWith(`${of} `) ? { ...s, name: s.name.slice(of.length + 1) } : s; };
  return { ...r, parts, sensors: r.sensors.map((s) => (s.part === "ssd" ? bare(s) : s)) };
}

const mean = (vs: readonly number[]) => vs.reduce((a, b) => a + b, 0) / vs.length;
const values = (points: readonly HistoryPoint[], key: HistoryKey) => points.flatMap((p) => p[key] ?? []);

/** A value split from its unit, as the figures draw it. */
function useParts() {
  const temp = useTemp();
  return (type: SensorType, v: number) => { const [, n, unit] = /^(–|[\d.,-]+)\s*(.*)$/.exec(value(temp, type, v)) ?? [, value(temp, type, v), ""]; return { value: n, unit }; };
}

function Past({ line: l, points, kept, span }: { line: PartLine; points: HistoryPoint[]; kept?: (typeof KEPT)[string]; span: number }) {
  const split = useParts(), temp = useTemp();
  const played = points.filter((p) => p.game), rest = points.filter((p) => !p.busy), inGames = kept ? values(played, kept.main) : [], atRest = kept ? values(rest, kept.main) : [], loads = kept?.load ? values(played, kept.load) : [];
  const limit = l.limit !== null && l.type === "temperature" ? `, ${l.limitGuess ? "usual limit" : "limit"} ${temp(l.limit)}` : "";
  return <Figs label="Over this time" of={[
    l.id !== "battery" && { name: "Highest", ...split(l.type, l.hi), look: l.hiHot, under: `${momentText(l.hiAt, span)}${limit}` },
    inGames.length > 0 && { name: "In games", ...split(kept!.type, mean(inGames)), under: "on average" },
    atRest.length > 0 && { name: "At rest", ...split(kept!.type, mean(atRest)), under: "on average" },
    loads.length > 0 && { name: "Usage in games", ...split("load", mean(loads)), under: "on average" },
    !inGames.length && { name: "Lowest", ...split(l.type, l.lo), under: momentText(l.loAt, span) },
  ]} />;
}

/** The most days listed before "Show all". */
const FEW = 10;
const hours = (n: number) => `${Math.round(((n * HISTORY_WINDOW_MS) / 36e5) * 10) / 10} h`;

/** Each day of the week or month: how high it got, how it sat at rest, and what was played. */
function Days({ kept, of: s, high }: { kept: (typeof KEPT)[string]; of: Stretch; /** The most the chart shows between two times, so the table never says less. */ high: (from: number, to: number) => number }) {
  const temp = useTemp(), split = useParts(), [all, setAll] = useState(false);
  const days = useMemo(() => {
    const by = new Map<number, HistoryPoint[]>();
    for (const p of s.points) { if (p[kept.main] == null) continue; const d = startOfDay(p.t); by.set(d, [...(by.get(d) ?? []), p]); }
    return [...by].sort((a, b) => b[0] - a[0]);
  }, [s.points, kept.main]);
  if (!days.length) return null;
  const played = days.some(([, ps]) => ps.some((p) => p.game)), unit = kept.type === "temperature" ? temp(0).replace(/^-?\d+/, "") : split(kept.type, 0).unit, bare = (v: number) => split(kept.type, v).value;
  return (
    <section className="sp-table" aria-labelledby="pf-days-h">
      <div className="sp-h"><h2 id="pf-days-h">Day by day</h2></div>
      <div className="pf-days">
        <MiniTable label="Day by day" cols={[{ name: "" }, { name: `Highest, ${unit}` }, { name: `At rest, ${unit}` }, ...(played ? [{ name: "Played" }, { name: "Games", left: true }] : [])]}
          rows={(all ? days : days.slice(0, FEW)).map(([d, ps]) => {
            const rest = values(ps.filter((p) => !p.busy), kept.main), games = [...new Set(ps.flatMap((p) => p.game ?? []))], open = s.openDay(d), name = dateText(new Date(d), { weekday: "long", month: "short", day: "numeric" });
            return { key: String(d), cells: [open ? { text: <button type="button" onClick={open}>{name}</button> } : name, bare(Math.max(high(d, new Date(d).setHours(24, 0, 0, 0)), ...values(ps, kept.main))), rest.length ? bare(mean(rest)) : null, ...(played ? [games.length ? hours(ps.filter((p) => p.game).length) : null, games.join(", ")] : [])] };
          })} />
      </div>
      {days.length > FEW && <button type="button" className="f-link pf-more" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${days.length} days`}</button>}
    </section>
  );
}
