// What every piece of advice must hold, whichever rule wrote it. Used by each rule book's tests.
import { WORDS, isChange, type Advice } from "../src";
import { COMMA_CLOCK } from "./commaClock";

/** Signs such as -> and > aren't words. */
const count = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length;
export function adviceProblems(a: Advice): string[] {
  const out: string[] = [];
  const line = (what: string, s: string | undefined, most: number) => {
    if (s === undefined) return;
    if (!s.trim()) out.push(`${a.id}: empty ${what}`);
    if (count(s) > most) out.push(`${a.id}: ${what} has ${count(s)} words, at most ${most}: ${s}`);
    if (/undefined|NaN|\bnull\b|—|–|\{|\}/.test(s)) out.push(`${a.id}: ${what} reads "${s}"`);
    if (COMMA_CLOCK.test(s)) out.push(`${a.id}: ${what} has a comma in a clock: ${s}`);
  };
  line("title", a.title, WORDS.title);
  line("why", a.why, WORDS.why);
  if (!a.basis.length) out.push(`${a.id}: no source`);
  for (const b of a.basis) {
    line("basis", b.say, WORDS.line);
    if ("url" in b && !/^https:\/\//.test(b.url)) out.push(`${a.id}: source without a page`);
  }
  if (isChange(a)) {
    line("gain", a.gain, WORDS.gain);
    if (!a.set.length) out.push(`${a.id}: nothing to set`);
    for (const [what, list] of [["step", a.steps], ["test", a.test], ["undo", a.undo]] as const) {
      if (!list.length) out.push(`${a.id}: no ${what}`);
      for (const s of list) line(what, s, WORDS.line);
    }
    for (const s of a.set) for (const x of [s.what, s.now, s.to, s.where]) line("setting", x, WORDS.why);
  }
  if (a.state === "right") line("value", a.is, WORDS.why);
  if (a.state === "blocked") { line("by", a.by, WORDS.why); line("costs", a.costs, WORDS.why); }
  if (a.state === "waiting") line("need", a.need, WORDS.why);
  return out;
}
/** As the page shows it at first: "Tighter timings: 15-17-17-35 -> 15-16-16-35 | First wait 10.0 -> 9.3 ns | Can corrupt files". */
export const adviceLine = (a: Advice) => `${a.state} ${a.title}: ${isChange(a) ? `${a.set.map((s) => `${s.what} ${s.now ? `${s.now} -> ` : ""}${s.to}`).join(", ")} | ${a.gain} | ${a.risk}` : a.state === "right" ? a.is ?? "" : a.state === "blocked" ? a.by : a.need}`;
