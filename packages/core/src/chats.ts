// Past Ask conversations, kept on this device so the person can reopen one and keep going.
// The desktop keeps them in its SQLite store; the website and the demo keep them in the browser or in memory.

import type { ChatMessage } from "./client";

/** One saved conversation with Rig about one PC. */
export interface SavedChat {
  id: string;
  machineId: string;
  /** The first question, on one line and cut short. */
  title: string;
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
}

/** How many conversations each PC keeps; the oldest goes when there's one more. */
export const CHATS_KEEP = 100;
const TITLE_CHARS = 80;

/** A conversation's name in the list: its first question, on one line. */
export function chatTitle(messages: ChatMessage[]): string {
  const q = messages.find((m) => m.from === "you")?.text.replace(/\s+/g, " ").trim() ?? "";
  if (!q) return "New chat";
  return q.length > TITLE_CHARS ? `${q.slice(0, TITLE_CHARS - 1).trimEnd()}…` : q;
}

/** What's worth keeping of a conversation: settled messages only, since an answer still coming won't come back. */
export function settledMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages.filter((m) => !m.pending).map(({ pending: _, ...m }) => m);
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
  return {
    list: (machineId) => inTurn(async () => newestFirst(await readList(machineId))),
    get: async (machineId, id) => {
      const c = await kv.get<SavedChat>(chatKey(machineId, id));
      return c && Array.isArray(c.messages) ? c : null;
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
    }),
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
