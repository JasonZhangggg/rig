// A visual in words: what Claude is told it shows, what Copy copies, and what a screen reader hears in the drawing's
// place. Made from the same figures as the drawing, so the three can't disagree.

import { stretchWords } from "../appLink";
import { spaceText } from "../space";
import { formatTemp, tempsInText, type TempUnit } from "../units";
import type { FigureUnit, LinesVisual, TableVisual, Visual } from "./types";

export interface Words { timeZone?: string; now?: number; unit?: TempUnit }

const one = (v: number) => (Math.round(v * 10) / 10).toLocaleString("en-US");

/** A figure with its unit: "74°C", "61%", "1,240 rpm", "2.5 hours", "3 times". */
export function figure(v: number, unit: FigureUnit, temp: TempUnit = "c"): string {
  switch (unit) {
    case "temp": return formatTemp(v, temp);
    case "percent": return `${Math.round(v)}%`;
    case "rpm": return `${Math.round(v).toLocaleString("en-US")} rpm`;
    case "hours": return v === 1 ? "1 hour" : `${one(v)} hours`;
    case "times": return v === 1 ? "once" : v === 2 ? "twice" : `${Math.round(v)} times`;
    case "seconds": return `${Math.round(v)} s`;
    case "gb": return spaceText(v);
  }
}

/** "Sat, Jan 2, 3:42 PM", in the person's zone. */
export const moment = (t: number, w: Words) => inZone(w, (zone) => new Date(t).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: zone }));
export const day = (t: number, w: Words) => inZone(w, (zone) => new Date(t).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: zone }));
function inZone(w: Words, f: (zone?: string) => string): string {
  try { if (w.timeZone) return f(w.timeZone); } catch { /* not a zone this runtime knows */ }
  return f();
}
const stretch = (s: { from: number; to: number }, w: Words) => stretchWords(s.from, s.to, w.timeZone, w.now);
/** "1 h 20 min into it", for a chart whose times count from the start. */
export const intoIt = (ms: number) => { const m = Math.round(ms / 6e4); return m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`; };

/** The title with when it's from: "League of Legends, yesterday from 8:10 to 9:55 PM". */
export function visualTitle(v: Visual, w: Words = {}): string {
  return [v.title, v.sub, v.span && stretch(v.span, w)].filter(Boolean).join(", ");
}

/** Everything a visual says, a line each. */
export function visualText(v: Visual, w: Words = {}): string {
  const f = (x: number, unit: FigureUnit) => figure(x, unit, w.unit);
  return [visualTitle(v, w), ...rows(v, w, f), ...(v.note ? [tempsInText(v.note, w.unit ?? "c")] : [])].join("\n");
}

function rows(v: Visual, w: Words, f: (x: number, unit: FigureUnit) => string): string[] {
  switch (v.kind) {
    case "lines": return lineRows(v, w, f);
    case "pairs": return [...(v.of && v.unit === "temp" ? [`Limit: ${v.of.guess ? "about " : ""}${f(v.of.v, v.unit)}`] : []), ...v.rows.map((r) => `${r.name}: ${f(r.was, v.unit)} ${v.was.toLowerCase()}, ${f(r.now, v.unit)} ${v.now.toLowerCase()}`)];
    case "bars": return v.rows.map((r) => `${r.name}: ${f(r.v, v.unit)}${r.of == null ? "" : ` of ${r.guess ? "about " : ""}${f(r.of, v.unit)}`}${r.usual == null ? "" : `, ${f(r.usual, v.unit)} most of the time`}${r.says ? `, ${r.says}` : ""}`);
    case "columns": return [...(v.sum == null ? [] : [`In all: ${f(v.sum, v.unit)}`]), ...v.cols.map((c) => `${v.each === "day" ? day(c.t, w) : moment(c.t, w)}: ${c.v == null ? "no readings" : c.v === 0 && v.unit === "times" ? "none" : f(c.v, v.unit)}`)];
    case "events": return v.rows.map((r) => `${moment(r.t, w)}: ${r.title}${r.times && r.times > 1 ? `, ${r.times} times` : ""}${r.says ? `. ${r.says}` : ""}`);
    case "space": return [`${f(v.free, "gb")} free of ${f(v.total, "gb")}`, ...v.parts.map((p) => `${p.name}: ${f(p.gb, "gb")}${p.top?.length ? ` (${p.top.map((t) => `${t.name} ${f(t.gb, "gb")}`).join(", ")})` : ""}`)];
    case "board": return [`Marked on the board: ${v.label}`];
    case "pins": return v.pins.flatMap((p) => (p.name ? [`Pin ${p.n}: ${p.name}${p.lit ? " (marked)" : ""}`] : []));
    case "ports": return v.ports.map((p) => `${p.name}${p.count ? `, ${p.count} of them` : ""}${p.pick ? " (marked)" : ""}: ${p.holds ? `${p.state === "maybe" ? "maybe " : ""}${p.holds}` : { used: "in use", free: "free", maybe: "maybe in use", unknown: "Rig can't see what's in it" }[p.state]}`);
    case "page": return [`Page ${v.page}${v.find ? `, with ${v.find} ringed` : ""}`];
    case "table": return tableRows(v, w);
  }
}

/** A row with each figure's column named, since a cell with nothing in it is left out: "Graphics card: now 48°C, limit 90°C". */
const tableRows = (v: TableVisual, w: Words) =>
  v.rows.map((r) => `${r[0]}: ${r.flatMap((c, i) => (i && c ? [`${(v.head[i] ?? "").toLowerCase()} ${tempsInText(c, w.unit ?? "c")}`.trim()] : [])).join(", ")}`);

function lineRows(v: LinesVisual, w: Words, f: (x: number, unit: FigureUnit) => string): string[] {
  const at = (t: number) => (v.elapsed ? `${intoIt(t)} in` : moment(t, w));
  return [
    ...[...v.lines].reverse().map((l) => {
      const i = v.lines.indexOf(l), from = v.spans?.[i];
      return `${l.name}${from ? ` (${stretch(from, w)})` : ""}: ${l.high == null ? "no readings" : `highest ${f(l.high, v.unit)}${l.lead && v.peak ? ` (${at(v.peak.t)})` : ""}, ${f(l.usual ?? l.high, v.unit)} most of the time`}`;
    }),
    ...(v.limit ? [`Limit: ${v.limit.guess ? "about " : ""}${f(v.limit.v, v.unit)}${v.limit.guess ? ", the usual for parts like it" : ""}`] : []),
    ...(v.marks ?? []).map((m, i) => `${i + 1}. ${at(m.t)}: ${m.label}`),
    ...(v.gaps ?? []).map((g) => `Nothing was recorded ${stretch(g, w)}`),
  ];
}
