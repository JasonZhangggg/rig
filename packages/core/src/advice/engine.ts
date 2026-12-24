// Every rule asked about one PC, in the order to act on: what to put right first, what's worth a try, what Rig still has
// to see, what this PC can't do, and what's right already.
import { shut, type Shut } from "./gate";
import { factsOf } from "./facts";
import { isChange, type Advice, type AdviceInput, type AdviceState } from "./model";
import type { RuleBook } from "./rule";
import type { SheetPart } from "../sheet/model";
import { biosRules } from "./rules/bios";
import { cpuRules } from "./rules/cpu";
import { memoryRules } from "./rules/memory";
import { gpuRules } from "./rules/gpu";
import { fanRules } from "./rules/fans";
import { psuRules } from "./rules/psu";
import { screenRules } from "./rules/screen";
import { driveRules } from "./rules/drives";
import { networkRules } from "./rules/network";
import { soundRules } from "./rules/sound";
import { batteryRules } from "./rules/battery";

export const RULE_BOOKS: readonly RuleBook[] = [
  memoryRules, cpuRules, biosRules,
  gpuRules, fanRules, psuRules, screenRules, driveRules, networkRules, soundRules, batteryRules,
];

const STATES: AdviceState[] = ["careful", "try", "waiting", "blocked", "right"];

export interface Tuning { advice: Advice[]; /** Why nothing that could make the PC unstable is in it. */ shut: Shut | null }
export const adviceFor = (input: AdviceInput): Advice[] => tuningOf(input).advice;

/** The advice, and why some of it is held back, from one look at the PC. */
export function tuningOf(input: AdviceInput): Tuning {
  const look = factsOf(input), closed = shut(look);
  // What a virtual machine says of its parts is made up.
  if (closed === "vm") return { advice: [], shut: closed };
  const all = RULE_BOOKS.flatMap((b) => b.rules).flatMap((r) => {
    const said = r.advise(look), list = said === null ? [] : Array.isArray(said) ? said : [said];
    return r.tunes && closed ? list.filter((a) => a.state !== "try" && a.state !== "waiting") : list;
  });
  // Sorting is stable, so what's equal stays in the order of the books.
  return { advice: all.sort((a, b) => STATES.indexOf(a.state) - STATES.indexOf(b.state) || a.order - b.order), shut: closed };
}
export const adviceForPart = (input: AdviceInput, part: SheetPart) => adviceFor(input).filter((a) => a.part === part);

/** The pieces that change something, without the notes. */
export const changesIn = (advice: readonly Advice[]) => advice.filter(isChange);
