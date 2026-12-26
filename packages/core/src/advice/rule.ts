import type { Advice } from "./model";
import type { Facts } from "./facts";

/** A page a rule's figures come from, opened and checked on `read` (a date). */
export interface AdviceSource { url: string; what: string; read: string }

export interface Rule {
  /** What it writes on its advice, or the start of it: "mem.tighter". */
  id: string;
  /** Its advice can make the PC unstable, so a "try" is left out while the gate is shut (gate.ts). */
  tunes?: boolean;
  advise(l: Facts): Advice[] | Advice | null;
}
/** One body of knowledge: its rules, and every page they rest on. */
export interface RuleBook { sources: Record<string, AdviceSource>; rules: Rule[] }

/** For a table keyed by name, so a rule can cite sources.x.url. */
export const sources = <T extends Record<string, AdviceSource>>(s: T): T => s;
