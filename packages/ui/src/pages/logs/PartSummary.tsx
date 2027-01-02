import type { CSSProperties } from "react";
import { batteryWord, cpuLimitByDesign, type BatteryView, type PCKind, type PartsView, type Recorded, type SensorType, againstUsual, partState, runsHot, type PartRow, type ReadingUnit } from "@rig/core";
import { useTip, type TipContent } from "../../components/Tip";
import { useTemp } from "../../state";
import { ASLEEP, bandAt, limitRow, readingWords, usualName } from "../overview/PartByPart";
import { value } from "./Lanes";
import { momentText } from "./words";

/** The unit Home's part-by-part list keeps for each kind of reading, so a usual band is only borrowed when it matches. */
const UNIT: Partial<Record<SensorType, ReadingUnit>> = { temperature: "temp", load: "percent", fan: "rpm" };

/** One part over a stretch: its reading at the end, its lowest and highest, and its usual and limit from the week. */
export interface PartLine {
  id: string;
  name: string;
  type: SensorType;
  now: number | null;
  lo: number;
  hi: number;
  /** When it was highest, and lowest. */
  hiAt: number;
  loAt: number;
  /** The first reading in the stretch, so a battery can say whether it ran down or charged. */
  first: number;
  usual: { lo: number; hi: number } | null;
  /** What the band covers: "Its usual while you play". */
  usualName?: string;
  /** It reads inside its usual band now, so it can be called "As usual". */
  inUsual?: boolean;
  limit: number | null;
  /** The limit is only usual for parts like it, not the maker's own figure. */
  limitGuess?: boolean;
  limitKind?: PartRow["limitKind"];
  scale: { min: number; max: number };
  /** "design": a processor at its limit under load, as it's built to run (Home's cpuLimitByDesign). */
  state: "slowing" | "hot" | "design" | "above" | "calm";
  /** Its highest came close to where it slows down, and not as built: the highest is said in rust. */
  hiHot: boolean;
}

/** The processor, so one built to run at its limit reads as Home reads it: its name, the machine's kind, and whether Things to look at flags its heat. */
export interface CpuInfo { name: string; kind?: PCKind; hot?: boolean }

/**
 * Each part's main reading over a stretch, beside its usual from the week and where it slows itself down. Fans read as
 * the fastest fan at each moment, as Home counts them.
 */
export function partLines(r: Recorded, from: number, to: number, week: PartsView | null, limits: { cpu?: number; gpu?: number; cpuGuess?: boolean; gpuGuess?: boolean }, cpu?: CpuInfo): PartLine[] {
  // The processor's load at a moment, for whether its limit was reached as built.
  const cpuPart = r.parts.find((p) => p.id === "cpu");
  const loadIdx = cpuPart?.sensors.filter((i) => r.sensors[i].type === "load") ?? [];
  const load = loadIdx.find((i) => /total|usage/i.test(r.sensors[i].name)) ?? loadIdx[0];
  const loadAt = (t: number) => (load == null ? null : r.points.find((pt) => pt.t === t)?.v[load] ?? null);
  const byDesign = (t: number) => !!cpu && !cpu.hot && cpuLimitByDesign(cpu.name, cpu.kind, loadAt(t));
  return r.parts.flatMap((p): PartLine[] => {
    const type = r.sensors[p.lead].type;
    // Fans read as the fastest fan in the PC, the graphics card's included, as Home's Fans card and its week count them.
    const idx = p.id === "fans" ? r.sensors.flatMap((s, i) => (s.type === "fan" ? [i] : [])) : [p.lead];
    let lo = Infinity, hi = -Infinity, hiAt = 0, loAt = 0, now: number | null = null, nowAt = 0, first: number | null = null;
    for (const pt of r.points) {
      if (pt.t < from || pt.t > to) continue;
      let v: number | null = null;
      for (const i of idx) { const x = pt.v[i]; if (x != null && (v == null || x > v)) v = x; }
      if (v == null) continue;
      now = v;
      nowAt = pt.t;
      first ??= v;
      if (v < lo) { lo = v; loAt = pt.t; }
      if (v > hi) { hi = v; hiAt = pt.t; }
    }
    if (now == null) return [];
    const row = week?.rows.find((x) => x.id === p.id || (p.id === "motherboard" && x.id === "board"));
    const same = row?.unit != null && row.unit === UNIT[type];
    const usual = same ? row!.usual : null;
    const own = type === "temperature" ? (p.id === "cpu" ? limits.cpu : p.id === "gpu" ? limits.gpu : undefined) : undefined;
    const limit = own ?? (same ? row!.limit : null) ?? null;
    const guess = own != null ? (p.id === "cpu" ? limits.cpuGuess : limits.gpuGuess) : same && row!.limitGuess;
    const limitKind = own == null && same ? row!.limitKind : undefined;
    const asBuilt = p.id === "cpu" && type === "temperature";
    const unit = UNIT[type];
    const state: PartLine["state"] = unit ? partState({ now, unit, limit, limitGuess: guess, limitKind, usual, design: asBuilt && byDesign(nowAt) }) : "calm";
    const hiHot = runsHot(hi, limit ?? undefined, { guess }) && !(asBuilt && byDesign(hiAt));
    const band = usual && unit ? { usualName: usualName(week!.usualWhen, p.id), inUsual: againstUsual(now, usual, unit) === "usual" } : {};
    return [{ id: p.id, name: p.name, type, now, lo, hi, hiAt, loAt, first: first!, usual, ...band, limit, ...(guess ? { limitGuess: true } : {}), ...(limitKind ? { limitKind } : {}), state, hiHot, scale: scaleOf(type, [lo, hi, usual?.lo, usual?.hi], limit, same ? row!.scale : null) }];
  });
}

const up = (v: number, step: number) => Math.ceil(v / step) * step;
const down = (v: number, step: number) => Math.floor(v / step) * step;

/** The ends of a part's track: Home's own scale where there is one, widened to take in the stretch. */
function scaleOf(type: SensorType, seen: (number | undefined)[], limit: number | null, home: { min: number; max: number } | null) {
  const xs = seen.filter((v): v is number => v != null);
  if (type === "load" || type === "level" || type === "control") return { min: 0, max: 100 };
  if (type === "fan") return { min: 0, max: up(Math.max(home?.max ?? 0, ...xs, 1000), 500) };
  const top = Math.max(...xs, limit ?? 0);
  const min = Math.min(home?.min ?? Infinity, 20, down(Math.min(...xs), 10));
  const max = Math.max(home?.max ?? 0, up(limit != null ? Math.max(limit + 10, top + 4) : top + 15, 5));
  return { min, max };
}

/**
 * The kind of PC the rows are about, whether it's a laptop, its battery now, and the parts asleep now (a laptop's
 * graphics chip switched off to save power) when the stretch runs up to now.
 */
export interface Device { laptop: boolean; /** Readings paused or the PC went off, so the newest are the last, not now. */ last?: boolean; battery?: BatteryView; asleep?: readonly string[]; cpu?: CpuInfo }

const lower = (s: string) => s[0].toLowerCase() + s.slice(1);

const share = (l: PartLine, v: number) => Math.max(0, Math.min(100, ((v - l.scale.min) / (l.scale.max - l.scale.min || 1)) * 100));

function Track({ l, tip }: { l: PartLine; tip: ReturnType<ReturnType<typeof useTip>["on"]> }) {
  const pos = (v: number) => `${share(l, v)}%`;
  // Tab reaches the row's button, which shows this card, so the track itself is no second stop.
  const { onFocus: _f, onBlur: _b, ...hover } = tip;
  return (
    <span className="pbp-track" aria-hidden="true" {...hover}>
      {l.limit != null && l.limit < l.scale.max && <i className="pbp-zone" style={{ left: pos(l.limit) }} />}
      {l.usual && <i className="pbp-band" style={bandAt(share(l, l.usual.lo), share(l, l.usual.hi))} />}
      <i className="pbp-span" style={{ left: pos(l.lo), width: `max(2px, ${share(l, l.hi) - share(l, l.lo)}%)` } as CSSProperties} />
      {l.id !== "battery" && <i className={`pbp-high${l.hiHot ? " look" : ""}`} style={{ left: pos(l.hi) }} />}
      {l.now != null && <i className={`pbp-dot${l.state === "hot" || l.state === "slowing" ? " look" : ""}`} style={{ left: pos(l.now) }} />}
    </span>
  );
}

function stateWord(l: PartLine, last: boolean): { text: string; look?: boolean; quiet?: boolean } {
  const words = readingWords(l.state, UNIT[l.type] ?? null, last);
  if (l.state === "slowing" || l.state === "hot" || l.state === "design") return words;
  // A highest that came near the limit outranks "as usual", so the word agrees with the line under it.
  if (l.hiHot && l.limit != null) return { text: "Came close to its limit" };
  if (l.state === "above") return words;
  // Calm says so, quietly, so the column always answers how it's doing: "As usual" only for a reading inside the usual
  // on its track, and Home's own word for one under it.
  return { text: l.inUsual ? (last ? "Was as usual" : "As usual") : words.text, quiet: true };
}

/**
 * The whole PC over a stretch, a part to a row as on Home: its reading now, a track with its lowest to highest in the
 * stretch against its usual and where it slows down, and how it's doing in plain words. A row opens that part's charts.
 */
export function PartSummary({ lines, span, live, device, onPick }: { lines: PartLine[]; span: number; live?: boolean; device?: Device; onPick: (id: string) => void }) {
  const temp = useTemp();
  const said = (l: PartLine, v: number) => value(temp, l.type, v);
  const when = (t: number) => momentText(t, span);
  const range = (l: PartLine, a: number, b: number) => (Math.round(a) === Math.round(b) ? said(l, b) : `${said(l, a)} to ${said(l, b)}`);
  const t = useTip();
  const now = live && !device?.last ? "Current" : "Last";
  const limitWords = (d: number) => {
    const by = temp(Math.abs(Math.round(d)), { delta: true, mark: "degree" });
    return Math.round(d) > 0 ? `${by} under its limit` : Math.round(d) === 0 ? "at its limit" : `${by} past its limit`;
  };
  /** The track's marks in figures: where it is, its stretch, its usual and where it slows down. */
  const trackTip = (l: PartLine): TipContent => ({
    title: l.name,
    rows: [
      ...(l.now != null ? [{ name: now, value: said(l, l.now) }] : []),
      { name: "Lowest to highest", value: range(l, l.lo, l.hi) },
      ...(l.usual ? [{ name: l.usualName ?? "Usual", value: range(l, l.usual.lo, l.usual.hi) }] : []),
      ...(l.limit != null ? [limitRow(l, said(l, l.limit))] : []),
    ],
  });
  /** How it's doing, in a word, and the line under it. A battery says whether it's on battery and its drain, or how low it ran. */
  const doing = (l: PartLine): { head: { text: string; look?: boolean }; line: string; look?: boolean } => {
    // A highest that came close to the limit says how close, so the rust has its reason in words.
    if (l.id !== "battery") return { head: stateWord(l, !!device?.last), line: `Highest ${said(l, l.hi)} at ${when(l.hiAt)}${l.hiHot && l.limit != null ? `, ${limitWords(l.limit - l.hi)}` : ""}`, look: l.hiHot };
    const b = live ? device?.battery : undefined;
    const lowest = `Lowest ${said(l, l.lo)} at ${when(l.loAt)}`;
    const head = b?.state ? batteryWord[b.state] : Math.round(l.now!) < Math.round(l.first) ? "Ran down" : Math.round(l.now!) > Math.round(l.first) ? "Charged up" : "Held steady";
    return { head: { text: head }, line: b?.state === "discharging" && b.watts != null ? `Drawing ${b.watts} W` : lowest };
  };
  return (
    <section className="lp-parts" aria-label="Parts">
      <div className="pbp-cols" aria-hidden="true"><span>Part</span><span>{now}</span><span>Lowest to highest</span><span>How it's doing</span></div>
      <ul className="pbp-list">
        {lines.map((line0) => {
          // Asleep now, a part has no reading now: its last one is from before it slept, so it keeps only its stretch.
          const asleep = !!device?.asleep?.includes(line0.id);
          const l: PartLine = asleep ? { ...line0, now: null, state: "calm" } : line0;
          const { head, line, look } = doing(line0);
          const s = asleep ? { text: ASLEEP } : head;
          const [num, unit] = l.now == null ? ["–", ""] : l.type === "fan" ? [Math.round(l.now).toLocaleString("en-US"), " rpm"] : [said(l, l.now), ""];
          return (
            <li key={l.id}>
              <button type="button" className="pbp-row" onClick={() => onPick(l.id)}
                onFocus={(e) => { const track = e.currentTarget.querySelector(".pbp-track"); if (track) t.show(track, trackTip(l)); }} onBlur={t.hide}>
                <span className="pbp-name"><b>{l.name}</b></span>
                <span className="pbp-now"><b className="num">{num}{unit && <small>{unit}</small>}</b></span>
                {/* The track's figures are in its card, under the pointer or on Tab; a screen reader hears them with the row. */}
                <span className="pbp-week"><Track l={l} tip={t.on(trackTip(l))} /></span>
                <span className="sr-only">{range(l, l.lo, l.hi)}{l.usual ? `, ${lower(l.usualName ?? "Usual")} ${range(l, l.usual.lo, l.usual.hi)}` : ""}{l.limit != null && l.type === "temperature" ? `, ${lower(limitRow(l, "").name)} ${limitRow(l, said(l, l.limit)).value}` : ""}</span>
                <span className="pbp-state">
                  {s.text && (("quiet" in s && s.quiet) ? <span className="pbp-calm">{s.text}</span> : <b className={s.look ? "look" : undefined}>{s.text}</b>)}
                  <span className={look ? "look" : undefined}>{line}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {t.node}
    </section>
  );
}
