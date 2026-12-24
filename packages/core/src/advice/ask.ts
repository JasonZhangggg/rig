// The advice as Ask gets it: one line a piece, so an answer about timings, limits or fans comes from the rules and this
// PC's own figures, not from what a model remembers of other PCs.
import type { SheetPart } from "../sheet/model";
import { SHUT_WORDS, type Shut } from "./gate";
import { isChange, RISK_WORDS, type Advice } from "./model";

const from = (a: Advice) => `From: ${a.basis.map((b) => b.say).join(" ")}`;
function line(a: Advice): string {
  const head = `[${a.part}] ${a.title}`;
  if (a.state === "right") return `${head}: already right${a.is ? `, ${a.is}` : ""}.${a.why ? ` ${a.why}` : ""}`;
  if (a.state === "blocked") return `${head}: not on this PC. ${a.by}.${a.costs ? ` ${a.costs}.` : ""}${a.why ? ` ${a.why}` : ""}`;
  if (a.state === "waiting") return `${head}: Rig can't say yet. ${a.need}.`;
  if (!isChange(a)) return head;
  const places = [...new Set(a.set.flatMap((s) => s.where ?? []))];
  const set = `${a.set.map((s) => `${s.what} ${s.now ? `${s.now} -> ` : ""}${s.to}`).join("; ")}${places.length ? ` (${places.join("; ")})` : ""}`;
  return `${head}: ${a.state === "careful" ? "put right first" : "worth a try"}. Set: ${set}. Gain: ${a.gain}. Risk: ${RISK_WORDS[a.risk]}.${a.why ? ` Why: ${a.why}` : ""} Steps: ${a.steps.join(" ")} Test: ${a.test.join(" ")} Undo: ${a.undo.join(" ")} ${from(a)}`;
}
/** Every piece for a part, or for the whole PC without one. Where to set it is said once. */
export function adviceForAsk(advice: readonly Advice[], shut: Shut | null, part?: SheetPart): string {
  const list = part ? advice.filter((a) => a.part === part) : advice;
  return [...(shut ? [SHUT_WORDS[shut]] : []), ...list.map(line), ...(list.length ? [] : [`Rig has no tuning advice${part ? ` for ${part}` : ""} on this PC.`])].join("\n");
}
