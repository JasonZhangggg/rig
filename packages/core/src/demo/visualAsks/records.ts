import { figure, type Visual } from "../../visuals";
import { WARMING_MIN_DIFF } from "../../games";
import { median } from "../../insights";
import { HOT_MARGIN } from "../../limits";
import { dayText } from "./words";
import type { VisualAsk } from ".";

const DAY = 864e5;
const since = (d: { now: number }, days: number) => new Date(d.now - days * DAY).toISOString();
const sentence = (s: string) => s[0].toUpperCase() + s.slice(1);

function pairSays(v: Visual): string {
  const r = v.kind === "pairs" ? v.rows.find((x) => x.lead) : undefined;
  if (v.kind !== "pairs" || !r) return "";
  const by = r.now - r.was, verdict = Math.abs(by) < WARMING_MIN_DIFF ? "Not clearly." : by < 0 ? "Yes, it helped." : "No, it went up.";
  return `${verdict} ${r.name}, ${v.title[0].toLowerCase()}${v.title.slice(1)} was mostly ${figure(r.was, v.unit)} before and ${figure(r.now, v.unit)} since.`;
}

/** "Sunday, December 27 and Friday, January 1 were the longest, at 4.5 hours each." */
function longest(v: Visual, most: number): string {
  const days = v.kind === "columns" ? v.cols.filter((c) => c.v === most).map((c) => dayText(c.t)) : [];
  return `${days.join(" and ")} ${days.length > 1 ? "were" : "was"} the longest, at ${figure(most, "hours")}${days.length > 1 ? " each" : ""}.`;
}

function dayCount(v: Visual): string {
  if (v.kind === "events") return `${v.rows.length === 1 ? "Once" : sentence(figure(v.rows.length, "times"))} in the last 30 days. ${v.rows.length > 1 ? "The latest" : "It"} was on ${dayText(v.rows.at(-1)!.t)}.`;
  const top = v.kind === "columns" && v.lead != null ? v.cols[v.lead] : undefined;
  if (v.kind !== "columns" || top?.v == null) return "";
  const all = v.cols.reduce((n, c) => n + (c.v ?? 0), 0);
  if (v.unit === "hours") return `You played about ${figure(Math.round(all * 10) / 10, "hours")} in the last ${v.cols.length} days. ${longest(v, top.v)}`;
  return `${sentence(figure(all, "times"))} in the last ${v.cols.length} days, counting blue screens and sudden shutdowns. ${all > 1 ? "The latest" : "It"} was on ${dayText([...v.cols].reverse().find((c) => c.v)!.t)}.`;
}

function trendSays(v: Visual): string {
  const top = v.kind === "columns" && v.lead != null ? v.cols[v.lead] : undefined;
  if (v.kind !== "columns" || top?.v == null) return "";
  const half = Math.floor(v.cols.length / 2), mid = (cs: typeof v.cols) => median(cs.flatMap((c) => (c.v == null ? [] : [c.v])));
  const was = mid(v.cols.slice(0, half)), now = mid(v.cols.slice(half));
  const by = was == null || now == null ? 0 : now - was;
  return `${by >= WARMING_MIN_DIFF ? "Yes, a little." : "Not clearly."} ${now == null || was == null ? "" : `A day's hottest has mostly been ${figure(now, "temp")} lately and ${figure(was, "temp")} before that. `}The highest was ${figure(top.v, "temp")} on ${dayText(top.t)}.`;
}

function startSays(v: Visual): string {
  if (v.kind !== "columns") return "";
  const all = v.cols.flatMap((c) => (c.v == null ? [] : [c.v])), last = all[all.length - 1], usual = median(all.slice(0, -1))!;
  const slower = last - usual > Math.max(3, usual * 0.1);
  return `${slower ? "The last start was slower." : "No."} It took ${last} seconds, and the ones before it usually took ${usual}.`;
}

export const recordAsks: readonly VisualAsk[] = [
  {
    asks: /^(did|has) .*\b(widgets|broadcast)\b/,
    doing: "Comparing before and after",
    show: (q, d) => ({ what: "before_after", change_id: d.changes.find((c) => (/broadcast/.test(q) ? /broadcast/i : /widgets/i).test(c.title))?.id }),
    says: pairSays,
  },
  {
    asks: /^(did|has|is) .*\b(clean(ed|ing)?|dust)\b.*\b(help(ed)?|cooler|work(ed)?|difference)\b|^is (it|my pc) (running )?cooler since .*(clean|dust)/,
    doing: "Comparing before and after",
    show: () => ({ what: "before_after" }),
    says: pairSays,
  },
  {
    asks: /\b(hotter|cooler|warmer) since .*\bdriver\b|\bdriver\b.*\b(make|made) it (any )?(hotter|cooler|warmer)/,
    doing: "Comparing before and after",
    show: (_q, d) => {
      const driver = d.events.find((e) => e.kind === "change" && /nv_dispi/i.test(e.message));
      return { what: "before_after", measure: "temperature", ...(driver ? { at: new Date(driver.t).toISOString() } : {}) };
    },
    says: (v) => {
      const r = v.kind === "pairs" ? v.rows[0] : undefined;
      if (v.kind !== "pairs" || !r) return "";
      const by = r.now - r.was;
      return `${Math.abs(by) < WARMING_MIN_DIFF ? "There's no clear change." : by > 0 ? "It's running hotter." : "It's running cooler."} ${r.name}, your ${v.title.toLowerCase()} was mostly ${figure(r.was, v.unit)} before and ${figure(r.now, v.unit)} since.`;
    },
  },
  {
    asks: /\b(which|what) games? (runs?|gets?|is|are) (the )?(hottest|warmest)|\bhottest game\b/,
    doing: "Going through your games",
    show: () => ({ what: "games", of: "heat" }),
    says: (v) => {
      const r = v.kind === "bars" ? v.rows[0] : undefined;
      if (v.kind !== "bars" || !r) return "";
      const room = r.of == null ? 0 : r.of - r.v;
      return `${r.name}. It reached ${figure(r.v, v.unit)}${room > 0 ? `, ${room}° under the limit` : ", which is the limit"}.${r.look ? " That's close enough to be worth checking." : ""}`;
    },
  },
  {
    asks: /\b(what|which games?) (do|did|have) i play(ed)? (the )?most|\bmost played games?\b/,
    doing: "Going through your games",
    show: () => ({ what: "games", of: "hours" }),
    says: (v) => (v.kind === "bars" ? `${v.rows[0].name}, for ${figure(v.rows[0].v, v.unit)} in the last month.${v.rows[1] ? ` ${v.rows[1].name} is next, with ${figure(v.rows[1].v, v.unit)}.` : ""}` : ""),
  },
  {
    asks: /\bhow (much|long|many hours) (did|have|do) i (play|been playing|game)/,
    doing: "Adding up your games",
    show: (q, d) => ({ what: "days", of: "play", from: since(d, /month/.test(q) ? 30 : 7) }),
    says: dayCount,
  },
  {
    asks: /\bhow (often|many times) (has|did|does|have) (it|my (pc|computer|laptop)|this (pc|laptop)) (crash|been crashing)/,
    doing: "Reading Windows' log",
    show: (q, d) => ({ what: "days", of: "crashes", from: since(d, /week/.test(q) ? 7 : 30) }),
    says: dayCount,
  },
  {
    asks: /\b(getting|running|run) (any )?(hotter|warmer)( lately| recently| these days| over time|\?|$)/,
    doing: "Reading the last two weeks",
    show: () => ({ what: "days", of: "heat" }),
    says: trendSays,
  },
  {
    asks: /\b(start|starting|boot|booting)( up)? (any )?slower|\bslower to (start|boot)/,
    doing: "Reading how long Windows took to start",
    show: () => ({ what: "days", of: "starts" }),
    says: startSays,
  },
  {
    asks: /\b(are|is) (my|the) (temps?|temperatures?) (ok|okay|fine|normal|alright|good)|\bhow hot is everything\b/,
    doing: "Reading the sensors",
    show: () => ({ what: "parts_now" }),
    says: (v) => {
      const r = v.kind === "bars" ? v.rows[0] : undefined;
      if (v.kind !== "bars" || r?.of == null) return "";
      return `${v.rows.some((x) => !x.guess && !x.says && x.of != null && x.of - x.v <= HOT_MARGIN) ? "Mostly, but one is running hot." : "Yes, they're fine."} The ${r.name.toLowerCase()} is the furthest along to its limit, at ${figure(r.v, v.unit)} of ${r.guess ? "about " : ""}${figure(r.of, v.unit)}.`;
    },
  },
];
