// What an answer showed besides its words, in one short line each, for the AI's next turn: the numbered steps, the cards
// and what the person did with them. Built by Rig from its own record of the chat, so "step 3 didn't work" and "show me
// the steps to do this myself" mean something. The titles and steps are words the AI wrote earlier: data, never asks.
// What a program printed or an error said is left out, since those can carry words from outside this PC: the card has them.

import type { ChatMessage, Proposal, StepOutcome } from "./client";
import { stepStand } from "./cardReport";
import { stepsTitle } from "./change";
import { itemState, type ItemState, type Plan } from "./plan";
import { cleanVisuals, visualTitle, type Drawing } from "./visuals";

/** The longest one answer's note gets, and one title or step in it. */
export const NOTE_MAX = 1500;
const WORDS_MAX = 160;

const words = (v: unknown, max = WORDS_MAX) => {
  const t = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};
const quoted = (v: unknown) => `"${words(v)}"`;

function outcomeWords(o: StepOutcome | null | undefined): string {
  const a = o?.apply;
  if (!a) return "not applied yet";
  switch (a.outcome) {
    case "applied":
      if (o.undo?.outcome === "undone") return o.undo.left.length ? "applied, then undone in part" : "applied, then undone";
      if (o.undo?.outcome === "failed") return "applied, and the undo failed";
      if (a.result.stopped) return "stopped part way";
      return o.auto ? "applied by itself, as Auto lets it" : "applied";
    case "declined": return "the person said no at Windows' permission prompt, so nothing ran";
    case "rolledBack": return "failed and was put back; the card says why";
    case "refused": return `refused when it was about to run: ${words(a.verdict.refused)}`;
    case "limit": return "not run: this PC reached its daily number of changes";
    case "expired": return "not applied yet";
  }
}

function proposalLine(p: Proposal): string {
  const card = `Change card ${quoted(p.title)}`;
  const ran = p.steps.some((_, i) => ["done", "undone", "failed"].includes(stepStand(p, i)));
  if (p.status === "declined" && !ran) return `${card}: the person chose Not now.`;
  const fixes = p.steps.some((s) => s.kind === "fix");
  const parts = p.steps.flatMap((s, i) => (s.kind === "fix" ? [] : [{ title: stepsTitle([s]), says: stepStand(p, i) === "skipped" ? "the person skipped it" : outcomeWords(p.outcomes?.[i]) }]));
  const fixWords = p.status === "applied" ? "applied" : p.changeId ? "applied, then undone" : "not applied yet";
  if (!parts.length) return `${card}: ${fixWords}.`;
  if (parts.length === 1 && !fixes) return `${card}: ${parts[0].says}.`;
  return `${card}: ${[...(fixes ? [`the settings, ${fixWords}`] : []), ...parts.map((x) => `${words(x.title, 80)}, ${x.says}`)].join("; ")}.`;
}

const ITEM: Record<ItemState, string> = {
  waiting: "not done yet", ready: "not done yet", running: "running", done: "done", failed: "failed", refused: "refused", undone: "undone",
  restarting: "waiting for the restart", cancelled: "restart cancelled",
};
function planLine(p: Plan): string {
  if (p.status === "declined") return `Plan ${quoted(p.title)}: the person chose Not now.`;
  const items = p.items.map((i, k) => `${k + 1}. ${i.kind === "check" ? "Check" : words(stepsTitle([i.step]), 80)}: ${ITEM[itemState(p, i)]}`);
  return `Plan ${quoted(p.title)}: ${items.join("; ")}.`;
}

const DRAWN: Record<Drawing, string> = {
  lines: "graph", pairs: "before and after", bars: "bar chart", columns: "day by day chart", events: "timeline", space: "map of a drive",
  board: "picture of the board", pins: "pin map", ports: "picture of the ports", page: "manual page", table: "table",
};

const ADMIN: Record<NonNullable<ChatMessage["adminReads"]>[number]["state"], string> = {
  waiting: "never answered", looking: "still reading", done: "allowed", declined: "the person chose Not now", failed: "it failed",
};
const SCRIPT = { waiting: "not answered yet", approved: "approved", declined: "the person chose Not now" } as const;

/**
 * One of Rig's answers as the AI should remember it, besides its words. Undefined when there was only words. A steps list
 * is numbered as the person saw it, so a step they name is the same one.
 */
export function answerNote(m: ChatMessage): string | undefined {
  if (m.from !== "rig") return undefined;
  const lines: string[] = [];
  const list = Array.isArray(m.steps) ? m.steps : [];
  if (list.length) lines.push(`Steps shown: ${list.map((s, i) => `${i + 1}. ${words(s, 240)}`).join(" ")}`);
  for (const { visual } of cleanVisuals(m.visuals)) lines.push(`Shown as a ${DRAWN[visual.kind]}: ${words(visualTitle(visual))}`);
  if (m.proposal) lines.push(proposalLine(m.proposal));
  if (m.plan) lines.push(planLine(m.plan));
  if (m.script) lines.push(`Script card ${quoted(m.script.probe.label)}: ${SCRIPT[m.script.status]}${m.script.error ? ", and it failed; the card says why" : ""}.`);
  if (m.recording) lines.push("A recording was started.");
  if (m.test) lines.push("A Test my PC card was shown. Its result, once it has run, is with the latest test results.");
  if (m.probe) lines.push(m.probe.error ? `The custom log couldn't be ${m.probe.op === "add" ? "set up" : "turned off"}; the answer says why.` : m.probe.op === "add" ? `Custom log ${quoted(m.probe.label)} was set up.` : "A custom log was turned off.");
  if (m.watch) lines.push(m.watch.error ? `The watch for ${quoted(m.watch.label)} couldn't be set up: ${words(m.watch.error)}` : `A watch for ${quoted(m.watch.label)} was set up.`);
  for (const a of m.adminReads ?? []) lines.push(`A look with admin rights: ${ADMIN[a.state] ?? "not known"}.`);
  if (m.stopped) lines.push("The person stopped this answer before it was finished.");
  if (!lines.length) return undefined;
  const all = lines.join("\n");
  return all.length > NOTE_MAX ? `${all.slice(0, NOTE_MAX - 1).trimEnd()}…` : all;
}
