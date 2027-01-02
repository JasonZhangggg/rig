// What an answer knows, built on the person's device from what the chat sends (a ChatRequest) and Rig's own data
// (AiData). Nothing here is signed: the device runs the AI itself, so it reads the PC right away and keeps each answer's
// taint as a plain mark on the answer.

import { cleanAttachments, cleanWatches, downloadPlace, makerUrl, oneEach, outsideKinds, type AiData, type Change, type ChatRequest, type ComputerCaller, type Manual, type OutsideKind, type ReadNow } from "@rig/core";
import type { ChatContext, Turn } from "./chat";
import type { PageMatch } from "./manuals";

/**
 * Kept on each answer (ChatMessage.seal): whether the chat had read outside text by the end of it. What kinds it read
 * follow the tainted mark, like "device:tainted:web,command"; the mark alone doesn't say.
 */
export const SEAL = { clean: "device:clean", tainted: "device:tainted" } as const;

/** The mark for an answer whose chat had read these kinds of outside text. */
export const sealFor = (read: OutsideKind[]): string =>
  !read.length ? SEAL.clean : read.every((k) => k === "unknown") ? SEAL.tainted : `${SEAL.tainted}:${read.join(",")}`;

/** What kinds of outside text an answer's mark names. Anything but the clean mark names at least one, if only "unknown". */
function sealKinds(seal: string | undefined): OutsideKind[] {
  if (seal === SEAL.clean) return [];
  return outsideKinds(typeof seal === "string" && seal.startsWith(`${SEAL.tainted}:`) ? seal.slice(SEAL.tainted.length + 1).split(",") : null);
}

/**
 * What kinds of outside text the chat has read before this answer: an earlier answer read some, or the person attached a
 * picture or a file to a question (this one included), which someone else may have written, or a card's
 * result quotes what a program printed. Only this device's clean mark counts as clean: an answer with none, the tainted
 * mark, or an old server's seal counts as having read it, so a lost mark only makes the chat stricter.
 */
export function historyOutside(messages: ChatRequest["messages"]): OutsideKind[] {
  return [...new Set(messages.flatMap((m): OutsideKind[] =>
    m.from === "rig" ? (m.text?.trim() || m.note ? sealKinds(m.seal) : [])
      : [...(cleanAttachments(m.attachments).length ? ["attachment" as const] : []), ...(m.report?.outside ? ["command" as const] : [])]))];
}

/** Whether the chat has read outside text before this answer. */
export const historyTainted = (messages: ChatRequest["messages"]): boolean => historyOutside(messages).length > 0;

/** The answer's context and turn, or why Rig can't answer about this PC, in plain words. */
export async function chatContext(req: ChatRequest, data: AiData, now: Date, read?: ReadNow, by: ComputerCaller["by"] = "chat", app?: string): Promise<{ ctx: ChatContext; turn: Turn } | string> {
  const id = req.machineId;
  const known = await data.machine(id).catch(() => null);
  // The Rig app on the PC sends its live view; elsewhere the answer is about the PC's last upload.
  const base: Pick<ChatContext, "view" | "facts" | "inventory" | "live"> | null = req.view
    ? { view: { ...req.view, online: true, lastSync: now.toISOString() }, facts: req.facts ?? known?.facts ?? null, inventory: known?.inventory ?? null, live: true }
    : known && { view: known.view, facts: known.facts, inventory: known.inventory };
  if (!base) return "Rig hasn't seen this PC yet. Open the Rig app on it while signed in, then ask again.";
  const [events, recordings, manuals, changes] = await Promise.all([
    data.events(id).then(oneEach).catch(() => []), data.recordings(id).catch(() => []), data.manuals(id).catch((): Manual[] => []),
    data.changes ? data.changes(id).catch((): Change[] => []) : [],
  ]);
  const live = !!base.live;
  // Only the newest message counts: once the person writes again, Rig may offer a card for what they ask.
  const report = [...req.messages].reverse().find((m) => m.from === "you")?.report;
  const outside = historyOutside(req.messages);
  const tainted = outside.length > 0;
  // The answer binds this to its tool session, so the gate also knows about the web pages and manuals it read.
  const taint = { now: () => tainted };
  // App windows only from the Rig app on the PC, which reads it live; the app gates them as this caller's.
  const computer = live && read ? data.computer?.({ by, chat: req.chatId ?? "device", tainted: () => taint.now(), ...(app ? { app } : {}) }) : undefined;
  const volts = data.cardVolts?.(id);
  const ctx: ChatContext = {
    ...base, now, events, recordings, manuals, changes, ...(volts ? { volts } : {}), ...(data.history ? { history: (range) => data.history!(id, range) } : {}),
    ...(typeof req.tz === "string" && req.tz.length <= 64 ? { timeZone: req.tz } : {}),
    ...(live && Array.isArray(req.probes) ? { probes: req.probes } : {}),
    ...(live && Array.isArray(req.watches) ? { watches: cleanWatches(req.watches) } : {}),
    ...(live && req.steps === true ? { commandSteps: true, ...(req.recipes === true ? { recipeSteps: true } : {}) } : {}),
    ...(live && req.tests === true ? { testSteps: true } : {}),
    ...(live && req.steps === true && req.plans === true ? { planSteps: true } : {}),
    ...(live && Array.isArray(req.testResults) ? { tests: req.testResults.filter((t) => typeof t?.at === "number" && typeof t.line === "string").slice(0, 6).map((t) => ({ at: t.at, line: t.line.slice(0, 300) })) } : {}),
    ...(live && read ? { readNow: read } : live ? { readsOff: "Rig's helper on this PC can't look at its settings yet. Update Rig." } : {}),
    ...(computer ? { computer, computerTaint: taint } : {}),
    readManualPage: (mid, n) => data.manualPage(id, mid, n),
    ...(data.boardLayout ? { readLayout: async (maker, model) => (await data.boardLayout!(id, maker, model)).layout ?? null } : {}),
    ...(known ? {
      startRecording: (r) => data.record(id, r),
      readRecording: (rid) => data.recording(id, rid),
      searchManuals: (query, part) => searchManuals(data, id, manuals, query, part),
    } satisfies Partial<ChatContext> : {}),
    seal: async (_text, read) => sealFor(read),
    by,
    ...(report ? { afterCard: report.last ? "last" as const : "open" as const } : {}),
  };
  const downloads = Array.isArray(req.downloads) ? [...new Set(req.downloads.flatMap((u) => (downloadPlace({ url: u }) ? [makerUrl(u)!.url] : [])))].slice(0, 50) : [];
  return { ctx, turn: { history: req.messages, tainted, ...(tainted ? { outside } : {}), chat: req.chatId ?? "device", ...(downloads.length ? { downloads } : {}) } };
}

/** The chat's manual search over the client's: the best pages, each with its whole text. `part` is a part key or kind. */
async function searchManuals(data: AiData, id: string, manuals: Manual[], query: string, part?: string): Promise<PageMatch[]> {
  const only = part ? manuals.find((m) => m.indexed && (m.part === part || m.kind === part)) : undefined;
  const hits = await data.searchManuals(id, query, { limit: 4, ...(only ? { manualId: only.id } : {}) });
  const pages = await Promise.all(hits.map(async (h) => {
    const page = await data.manualPage(id, h.manualId, h.page).catch(() => null);
    const manual = manuals.find((m) => m.id === h.manualId);
    return page && { manualId: h.manualId, title: h.title, model: manual?.model ?? "", part: h.part, page: h.page, text: page.text, snippet: h.snippet };
  }));
  return pages.filter((p): p is PageMatch => !!p);
}
