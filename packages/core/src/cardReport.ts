// What a change card came to, sent back to Rig's AI by itself once every step has settled, the way a coding agent gets
// the result of a command it asked for: on success it says what happened and what to check, on failure it gets the real
// error and may offer another way, which is a new card with its own approval.
//
// How it ends: a card the person turned down sends nothing. A refusal, and a PC its work or school manages, goes back
// with no more cards allowed, so it's explained and never worked around. So does the MAX_CARDS'th card in a row without a
// word from the person. What a program printed is data, and the chat counts as having read outside text once it's sent.

import { nativeRows, stepsTitle, type Step, type Touch, type TouchChange } from "./change";
import type { ChatMessage, Proposal, StepOutcome } from "./client";
import { DOWNLOAD_WORDS } from "./download";
import { errorReason } from "./errorWords";
import { isRestart, itemState, stoppedAt, type Plan } from "./plan";
import { readTaints } from "./reads";
import { settingName, settingValue } from "./settingWords";

/** How many cards in a row Rig's AI may offer without a word from the person. */
export const MAX_CARDS = 3;
const PRINTED_MAX = 1200;
const VALUE_MAX = 120;

/** Whether a message is the person's own. A result Rig sent back sits in their place, and never counts as their words. */
export const isAsk = (m: Pick<ChatMessage, "from"> & { report?: unknown }): boolean => m.from === "you" && !m.report;

/** The person's newest question, past any results Rig sent back since. */
export const lastAsk = <M extends Parameters<typeof isAsk>[0]>(chat: readonly M[]): M | undefined => [...chat].reverse().find(isAsk);

export type CardEnd = "done" | "failed" | "refused";

export interface CardReport {
  /** The message whose card this is about. */
  messageId: string;
  end: CardEnd;
  /** What came of each step, for the AI, in Rig's words, with values and a program's words quoted. */
  text: string;
  /** The answer can't offer another card: Rig refused, the PC is managed, or this was the last try. */
  last?: true;
  /** `text` quotes what a program printed, so the chat has read outside text from here on. */
  outside?: true;
}

/** Where one step of a card stands. */
export type StepStand = "open" | "done" | "failed" | "refused" | "undone" | "skipped";

type Card = Pick<Proposal, "steps" | "status"> & { changeId?: string; skipped?: number[]; previews?: Proposal["previews"]; outcomes?: (StepOutcome | null | undefined)[] };

export function stepStand(p: Card, i: number): StepStand {
  if (p.steps[i].kind === "fix") return p.status === "applied" ? "done" : p.status === "declined" ? "skipped" : p.changeId ? "undone" : "open";
  const o = p.outcomes?.[i], a = o?.apply;
  if (a?.outcome === "applied") return o!.undo?.outcome === "undone" ? "undone" : a.result.stopped ? "failed" : "done";
  if (a?.outcome === "rolledBack") return a.error?.includes(DOWNLOAD_WORDS.cancelled) ? "skipped" : "failed";
  if (p.status === "declined" || p.skipped?.includes(i)) return "skipped";
  // One refused as it was about to run can be looked at again, so the card still waits for the person.
  if (p.previews?.[i]?.outcome === "refused" && a?.outcome !== "refused") return "refused";
  return "open";
}

const clip = (v: string, max = VALUE_MAX) => { const t = v.replace(/\s+/g, " ").trim(); return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t; };
const quoted = (v: string, max = VALUE_MAX) => JSON.stringify(clip(v, max));
const touchWords = (t: Touch) => (t.kind === "registry" ? `${t.key}\\${t.value ?? ""}` : t.kind === "file" ? t.path : t.name);

/** A registry value's text can be anyone's, the same as when Rig's AI reads it: only a number, a word of Rig's or a settings key's own value is plain. */
const someonesWords = (c: TouchChange) => c.touch.kind === "registry" && [c.before, c.after].some((v) => v !== null && !/^(0x)?[0-9a-f]{1,64}$/i.test(v) && settingValue(c.touch, v) === v)
  && readTaints({ kind: "registry", key: c.touch.key, ...(c.touch.value !== undefined ? { value: c.touch.value } : {}) });

interface Said { line: string; outside?: true; blocked?: true; quiet?: true }

/** One helper step's outcome as the AI reads it. */
function outcomeSaid(step: Step, o: StepOutcome | null | undefined, refused?: string): Said {
  const a = o?.apply;
  if (refused) return { line: `Rig refused it, and nothing ran. Rig's reason: ${refused}`, blocked: true };
  if (!a) return { line: "not run" };
  if (a.outcome === "refused") return { line: `Rig refused it when it was about to run, and nothing ran. Rig's reason: ${a.verdict.refused}`, blocked: true };
  if (a.outcome === "limit") return { line: "not run: this PC reached its daily number of changes", blocked: true };
  if (a.outcome === "applied") {
    if (o.undo?.outcome === "undone") return { line: "it ran, and the person undid it" };
    // The person's Stop, or something in the app's way: what it says can hold the app's own words.
    if (a.result.stopped) return { line: `it stopped part way, and Rig didn't finish it: ${quoted(a.result.after)}`, blocked: true, outside: true };
    const rows = step.kind === "native" ? (nativeRows(step.op, a.result.before, a.result.after) ?? []).map(([n, b, c]) => `${n}: ${quoted(b)} before, ${quoted(c)} now`)
      : a.result.touches.map((t) => { const n = settingName(t.touch); return `${n ? `${n} (${touchWords(t.touch)})` : touchWords(t.touch)}: ${quoted(settingValue(t.touch, t.before))} before, ${quoted(settingValue(t.touch, t.after))} now`; });
    const moved = a.result.touches.some((t) => t.before !== t.after) || a.result.before !== a.result.after;
    const more = a.result.alsoChanged.length;
    return {
      line: `it ran${rows.length ? `. Rig read it back: ${rows.join("; ")}` : ""}${moved ? "" : ". Nothing reads differently from before"}${more ? `. ${more} other ${more === 1 ? "thing" : "things"} changed too; the card lists ${more === 1 ? "it" : "them"}` : ""}`,
      // A screen change asks the person to keep it or go back, and they can see it: nothing to report.
      ...(a.result.keep ? { quiet: true } : {}),
      // A settings file's old value and an app's own window are other programs' words.
      ...((step.kind === "native" && (step.op.name === "fileEdit" || step.op.name === "screen")) || (step.kind !== "native" && a.result.touches.some(someonesWords)) ? { outside: true } : {}),
    };
  }
  if (a.outcome === "rolledBack") {
    const why = errorReason(a.result.output || (a.error ?? ""));
    const left = a.left?.length ? ` ${a.left.length} ${a.left.length === 1 ? "thing" : "things"} couldn't be put back; the card lists ${a.left.length === 1 ? "it" : "them"}.` : "";
    if (a.sentinels.length) return { line: `it changed something Rig never lets a change touch, so Rig stopped it and put back what it had saved.${left}`, blocked: true };
    const back = `it failed, and Rig put back what it had saved.${left}`;
    if (why.own) return { line: `${back} Why: ${why.words}`, ...(why.blocked ? { blocked: true } : {}) };
    const printed = clip([a.error, a.result.output].filter(Boolean).join(" "), PRINTED_MAX);
    return { line: `${back} What it printed, quoted: ${JSON.stringify(printed)}`, outside: true };
  }
  return { line: "not run" };
}

function proposalReport(p: Proposal): (Omit<CardReport, "messageId" | "last"> & { blocked: boolean }) | null {
  const stands = p.steps.map((_, i) => stepStand(p, i));
  const stop = stands.findIndex((s) => s === "failed" || s === "refused");
  // Rig can refuse a later step while an earlier one still waits for the person, who may run that one yet.
  if (stop < 0 ? stands.includes("open") || !stands.includes("done") : stands.slice(0, stop).includes("open")) return null;
  const end: CardEnd = stop < 0 ? "done" : (stands[stop] as "failed" | "refused");
  const said = p.steps.map((s, i): Said => {
    if (stands[i] === "skipped" && p.outcomes?.[i]?.apply.outcome !== "limit") return { line: "the person skipped it" };
    if (s.kind === "fix") return { line: stands[i] === "done" ? "it was applied, and Rig checked it" : stands[i] === "undone" ? "it was applied, and the person undid it" : "not run" };
    const pv = p.previews?.[i];
    return outcomeSaid(s, p.outcomes?.[i], pv?.outcome === "refused" && !p.outcomes?.[i] ? pv.verdict.refused : undefined);
  });
  if (end === "done" && said.some((x) => x.quiet)) return null;
  const n = p.steps.length;
  const head = `Change card ${quoted(p.title)}: ${end === "done" ? (n > 1 ? "every step is settled" : "it ran") : `stopped at step ${stop + 1} of ${n}${stop + 1 < n ? "; nothing after it ran" : ""}`}.`;
  return { end, text: [head, ...said.map((x, i) => `${i + 1}. ${quoted(stepsTitle([p.steps[i]]))}: ${x.line}.`.replace(/\.\.$/, "."))].join("\n"), blocked: said.some((x) => x.blocked), ...(said.some((x) => x.outside) ? { outside: true as const } : {}) };
}

function planReport(p: Plan): (Omit<CardReport, "messageId" | "last"> & { blocked: boolean }) | null {
  if (p.undone || (p.status !== "done" && p.status !== "stopped")) return null;
  const stop = stoppedAt(p), st = stop >= 0 ? itemState(p, p.items[stop]) : null;
  if (p.status === "stopped" && st !== "failed" && st !== "refused") return null;
  const said = p.items.map((i): Said & { title: string } => {
    if (i.kind === "check") return { title: "Check", line: i.after ? i.reads.map((r, k) => `${clip(r.label, 60)}: ${quoted(i.before?.[k]?.value ?? "not read")} before, ${quoted(i.after![k]?.value ?? "not read")} now`).join("; ") : "not run", ...(i.after && i.reads.some((r) => readTaints(r.read)) ? { outside: true } : {}) };
    if (isRestart(i) && itemState(p, i) === "done") return { title: "Restart", line: "Windows restarted" };
    const title = stepsTitle([i.step]);
    if (i.step.kind === "fix") return { title, line: i.error ? `it failed: ${quoted(i.error, 300)}` : i.changeId ? "it was applied, and Rig checked it" : "not run", ...(i.error ? { outside: true } : {}) };
    return { title, ...outcomeSaid(i.step, i.outcome, i.preview?.outcome === "refused" && !i.outcome ? i.preview.verdict.refused : undefined) };
  });
  const at = stop >= 0 ? p.items[stop] : undefined;
  const end: CardEnd = p.status === "done" ? "done" : st === "refused" || (at?.kind === "change" && at.outcome?.apply.outcome === "refused") ? "refused" : "failed";
  const head = `Plan ${quoted(p.title)}: ${end === "done" ? "every step is done" : `stopped at step ${stop + 1} of ${p.items.length}; nothing after it ran`}.`;
  return { end, text: [head, ...said.map((x, i) => `${i + 1}. ${quoted(x.title)}: ${x.line}.`.replace(/\.\.$/, "."))].join("\n"), blocked: said.some((x) => x.blocked), ...(said.some((x) => x.outside) ? { outside: true as const } : {}) };
}

/**
 * What to tell Rig's AI about the card on this message, or null while a step still waits, when nothing ran, or when it
 * was told already. `chat` is the conversation the message is in, oldest first.
 */
export function cardReport(chat: ChatMessage[], messageId: string): CardReport | null {
  const at = chat.findIndex((m) => m.id === messageId);
  const m = chat[at];
  if (!m || m.from !== "rig" || chat.some((x) => x.report?.messageId === messageId)) return null;
  const r = m.proposal ? proposalReport(m.proposal) : m.plan ? planReport(m.plan) : null;
  if (!r) return null;
  const { blocked, ...rest } = r;
  const asked = chat.slice(0, at).map(isAsk).lastIndexOf(true);
  const cards = chat.slice(asked + 1, at + 1).filter((x) => x.from === "rig" && (x.proposal || x.plan)).length;
  return { messageId, ...rest, ...(blocked || cards >= MAX_CARDS ? { last: true as const } : {}) };
}

/** The line the chat shows where the result went back. */
export const reportLine = (end: CardEnd) => (end === "done" ? "Rig told Claude the change is done" : end === "failed" ? "Rig sent Claude the error" : "Rig told Claude why it said no");
