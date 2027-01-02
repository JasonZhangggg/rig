// Past Ask conversations, kept on this device so the person can reopen one and keep going.
// The desktop keeps them in its SQLite store; the website and the demo keep them in the browser or in memory.

import type { ChatMessage } from "./client";
import { shortName } from "./attachments";
import { isAsk } from "./cardReport";

/** One saved conversation with Rig about one PC. */
export interface SavedChat {
  id: string;
  machineId: string;
  /** The first question, on one line and cut short, or the name the person gave it (`named`). */
  title: string;
  named?: true;
  /** ISO times. */
  startedAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

/** A saved conversation without its messages, for the list. */
export type ChatSummary = Omit<SavedChat, "messages">;

export interface ChatStore {
  /** The PC's saved conversations, the one used most recently first. */
  list(machineId: string): Promise<ChatSummary[]>;
  get(machineId: string, id: string): Promise<SavedChat | null>;
  /** Adds or replaces one, keeping the newest CHATS_KEEP. */
  save(chat: SavedChat): Promise<void>;
  remove(machineId: string, id: string): Promise<void>;
  /** Gives one a name of the person's own. When it was used stays as it was. */
  rename?(machineId: string, id: string, title: string): Promise<void>;
  /** Every saved conversation with its words, the one used most recently first, for search. */
  words(machineId: string): Promise<ChatWords[]>;
}

/** A saved conversation with what was said in it, on one line, for search. */
export interface ChatWords extends ChatSummary { text: string }

/** A conversation search found, with the words around the first match. */
export interface ChatFind { chat: ChatSummary; snippet: string }

/** How many conversations each PC keeps; the oldest goes when there's one more. */
export const CHATS_KEEP = 100;
/** How many messages of a chat go to the AI with a question, that one included: MAX_TURNS in packages/ai/src/chat.ts. */
export const CHAT_TURNS = 20;
const TITLE_CHARS = 80;
/** How much of a conversation search reads: plenty for every question and answer in a long chat. */
const WORDS_CHARS = 20_000;

/** A conversation's name in the list: its first question, on one line. */
export function chatTitle(messages: ChatMessage[]): string {
  const first = messages.find(isAsk);
  const q = first?.text.replace(/\s+/g, " ").trim() ?? "";
  // A question that was only a picture or a file is named by it.
  const file = first?.attachments?.[0]?.name;
  if (!q) return file ? shortName(file, TITLE_CHARS) : "New chat";
  return q.length > TITLE_CHARS ? `${q.slice(0, TITLE_CHARS - 1).trimEnd()}…` : q;
}

/** What's worth keeping of a conversation: settled messages only, since an answer still coming won't come back. */
export function settledMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages.filter((m) => !m.pending).map(({ pending: _, ...m }) => m);
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * How Rig's own reasons for a failed answer began, up to 0.3.12, which kept them where the answer goes. A new reason
 * is never added here: since then a failed answer keeps its reason apart.
 */
const OLD_REASONS = /^(Rig couldn't (answer|check Claude Code)|Rig can't help with that one|Rig hasn't seen this PC yet|Rig lost its connection|Something went wrong while answering|Ask a question first|This chat got too long|This version of Rig needs|Anthropic (says|is limiting|isn't answering)|Your Anthropic |Add your Anthropic API key|Claude isn't answering right now|Claude Code (isn't|has reached|took too many|stopped before|runs from)|Choose how Rig's AI runs|You picked MCP)[^\n]*$|^[^\n]*Fix it below, then send it again\.$/;
const BROKE_OFF = "This answer broke off.";

/**
 * A conversation's messages as this Rig reads them. Rig used to keep only that an answer failed, with the reason as its
 * words when it had written none: those become the reason, and what it had written stays the answer. An answer stopped
 * before its first word loses the line that stood in for it.
 */
export function readMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((m) => {
    if ((m.error as unknown) === true) {
      const said = m.text.trim();
      return !said || OLD_REASONS.test(said) ? { ...m, error: said || "Rig couldn't answer.", text: "" } : { ...m, error: BROKE_OFF };
    }
    if (m.from === "rig" && !m.stopped && m.text === OLD_STOPPED) return { ...m, stopped: true, text: "" };
    return m;
  });
}
const OLD_STOPPED = "You stopped this answer.";

/** What was said in a conversation, questions and answers, on one line, without the marks that make answers bold or code. */
export function chatText(messages: ChatMessage[]): string {
  return oneLine(messages.map((m) => m.text).join(" ").replace(/[*`]/g, "")).slice(0, WORDS_CHARS);
}

const lowered = new WeakMap<ChatWords, string>();
const lower = (c: ChatWords) => {
  let l = lowered.get(c);
  if (l === undefined) lowered.set(c, (l = `${c.title} ${c.text}`.toLowerCase()));
  return l;
};

/**
 * The conversations that have every word typed, in any order, in the order given, with the words around the first one.
 * Lowercased once per conversation, so typing again only scans.
 */
export function findChats(chats: ChatWords[], query: string, max = 5): ChatFind[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const out: ChatFind[] = [];
  for (const c of chats) {
    if (!terms.every((t) => lower(c).includes(t))) continue;
    const { text, ...chat } = c;
    out.push({ chat, snippet: around(text, terms) });
    if (out.length === max) break;
  }
  return out;
}

/** About a line of a conversation around the first word typed that it has, cut at whole words. */
function around(text: string, terms: string[], before = 30, after = 70): string {
  const l = text.toLowerCase();
  const hits = terms.map((t) => l.indexOf(t)).filter((i) => i >= 0);
  const at = hits.length ? Math.min(...hits) : 0;
  const space = text.indexOf(" ", at - before);
  const from = at <= before ? 0 : space >= 0 && space < at ? space + 1 : at - before;
  const end = at + after;
  const last = text.lastIndexOf(" ", end);
  const to = end >= text.length ? text.length : last > at ? last : end;
  return `${from > 0 ? "…" : ""}${text.slice(from, to).trim()}${to < text.length ? "…" : ""}`;
}

/** A key-value store of JSON values, like the desktop's SQLite store or the browser's localStorage. */
export interface ChatKV {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
}

const listKey = (machineId: string) => `chats.${machineId}`;
const chatKey = (machineId: string, id: string) => `chat.${machineId}.${id}`;

/**
 * Conversations over a key-value store: a small list per PC for the list on screen, and each conversation under its own key,
 * so opening the list doesn't read every message. Writes go one at a time, so two saves never lose each other's list.
 */
export function kvChats(kv: ChatKV): ChatStore {
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(f: () => Promise<T>): Promise<T> => {
    const run = queue.then(f, f);
    queue = run.catch(() => {});
    return run;
  };
  const readList = async (machineId: string) => {
    const list = await kv.get<ChatSummary[]>(listKey(machineId));
    return Array.isArray(list) ? list.filter((c) => c && typeof c.id === "string") : [];
  };
  const newestFirst = (list: ChatSummary[]) => [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  // Each conversation's words as last read, so a search reads again only the ones saved since.
  const read = new Map<string, ChatWords>();
  return {
    list: (machineId) => inTurn(async () => newestFirst(await readList(machineId))),
    get: async (machineId, id) => {
      const c = await kv.get<SavedChat>(chatKey(machineId, id));
      return c && Array.isArray(c.messages) ? { ...c, messages: readMessages(c.messages) } : null;
    },
    save: (chat) => inTurn(async () => {
      const { messages, ...summary } = chat;
      await kv.set(chatKey(chat.machineId, chat.id), { ...chat, messages: settledMessages(messages) });
      const list = newestFirst([summary, ...(await readList(chat.machineId)).filter((c) => c.id !== chat.id)]);
      for (const old of list.slice(CHATS_KEEP)) await kv.set(chatKey(chat.machineId, old.id), null);
      await kv.set(listKey(chat.machineId), list.slice(0, CHATS_KEEP));
    }),
    remove: (machineId, id) => inTurn(async () => {
      await kv.set(listKey(machineId), (await readList(machineId)).filter((c) => c.id !== id));
      await kv.set(chatKey(machineId, id), null);
      read.delete(chatKey(machineId, id));
    }),
    rename: (machineId, id, title) => inTurn(async () => {
      const name = oneLine(title).slice(0, TITLE_CHARS);
      const c = await kv.get<SavedChat>(chatKey(machineId, id));
      if (!name || !c) return;
      await kv.set(chatKey(machineId, id), { ...c, title: name, named: true });
      await kv.set(listKey(machineId), (await readList(machineId)).map((x) => (x.id === id ? { ...x, title: name, named: true as const } : x)));
      read.delete(chatKey(machineId, id));
    }),
    words: async (machineId) => {
      const list = newestFirst(await readList(machineId));
      const all = await Promise.all(list.map(async (summary) => {
        const key = chatKey(machineId, summary.id);
        const known = read.get(key);
        if (known?.updatedAt === summary.updatedAt) return known;
        const c = await kv.get<SavedChat>(key).catch(() => null);
        if (!c || !Array.isArray(c.messages)) return null;
        const w: ChatWords = { ...summary, text: chatText(c.messages) };
        read.set(key, w);
        return w;
      }));
      return all.filter((w): w is ChatWords => w !== null);
    },
  };
}

/** A key-value store in memory, for the demo and tests. */
export function memoryKV(): ChatKV {
  const m = new Map<string, string>();
  return {
    get: async <T>(k: string) => { const v = m.get(k); return v === undefined ? null : (JSON.parse(v) as T); },
    set: async (k, v) => { if (v == null) m.delete(k); else m.set(k, JSON.stringify(v)); },
  };
}
