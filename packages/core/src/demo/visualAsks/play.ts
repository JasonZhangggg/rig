import { figure, type LinesVisual, type Visual } from "../../visuals";
import type { VisualAsk } from ".";

const c = (v: number) => figure(v, "temp");
const lead = (v: LinesVisual) => v.lines.find((l) => l.lead)!;

function heatSays(v: Visual): string {
  if (v.kind !== "lines") return "";
  const l = lead(v), under = v.limit && l.high != null ? v.limit.v - l.high : undefined;
  return `${under != null && under <= 3 ? "It ran hot." : "They were fine."} Your ${l.name.toLowerCase()} reached ${c(l.high!)} at its hottest${under == null ? "" : under > 0 ? `, ${under}° under its limit` : ", which is its limit"}, and sat around ${c(l.usual!)} most of the time.`;
}

const GAMES = /league|counter-?strike|cs ?2|cyberpunk|baldur'?s gate|bg3|valorant/;

export const playAsks: readonly VisualAsk[] = [
  {
    asks: /(compare|hotter|cooler|versus|\bvs\b|than (last|the) time).*(league|counter-?strike|cs ?2|cyberpunk|baldur)|(league|counter-?strike|cs ?2|cyberpunk|baldur).*(compare|hotter|cooler|versus|\bvs\b|than (last|the) time)/,
    doing: "Finding when you played",
    show: (q) => ({ what: "game_session", game: GAMES.exec(q)?.[0], against: "earlier" }),
    says: (v) => {
      if (v.kind !== "lines") return "";
      const [was, now] = v.lines, by = now.high! - was.high!;
      return `${Math.abs(by) < 2 ? "About the same." : by > 0 ? "Yes, a little hotter." : "No, it ran cooler."} It peaked at ${c(now.high!)} this time and ${c(was.high!)} the time before.`;
    },
  },
  {
    asks: /(temps?|temperatures?|hot|heat|cool|fans?|usage).*(while|when|during|playing|in) .*(league|counter-?strike|cs ?2|cyberpunk|baldur|valorant)/,
    doing: "Finding when you played",
    show: (q) => ({ what: "game_session", game: GAMES.exec(q)?.[0].replace(/^./, (c) => c.toUpperCase()), measure: /fan/.test(q) ? "fans" : /usage|busy/.test(q) ? "usage" : "temperature" }),
    says: (v) => (v.kind === "lines" && v.unit === "temp" ? heatSays(v) : v.kind === "lines" ? `It reached ${figure(lead(v).high!, v.unit)} and sat around ${figure(lead(v).usual!, v.unit)} most of the time.` : ""),
  },
  {
    asks: /(temps?|temperatures?|readings?).*(last night|yesterday|today|last 24 hours|this week|past week)/,
    doing: "Reading the last day's log",
    show: (q, d) => {
      const today = new Date(d.now).setHours(0, 0, 0, 0), yesterday = new Date(today).setDate(new Date(today).getDate() - 1);
      if (/week/.test(q)) return { what: "readings", from: new Date(d.now - 7 * 864e5).toISOString() };
      return /yesterday|last night/.test(q) ? { what: "readings", from: new Date(yesterday).toISOString(), to: new Date(today).toISOString() } : { what: "readings" };
    },
    says: heatSays,
  },
];
