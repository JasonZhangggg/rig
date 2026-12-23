import { useEffect, useMemo, useRef, useState, type KeyboardEvent as KeyEvent } from "react";
import { dateText } from "../../dateText";
import { findChats, type ChatSummary, type ChatWords } from "@rig/core";
import { useAi } from "../../ai/store";
import { chatKey, useActions, useData, useMachineWord, useUI } from "../../state";
import { DetailSheet } from "../../components/DetailSheet";

const DAY = 864e5;
const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return +d; };

/** When a chat was last used: the time today, "Yesterday", the weekday this week, or the date. */
export function chatWhen(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const days = Math.round((startOfDay(now) - startOfDay(t)) / DAY);
  if (days <= 0) return dateText(t, { hour: "numeric", minute: "2-digit" });
  if (days === 1) return "Yesterday";
  if (days < 7) return dateText(t, { weekday: "long" });
  return dateText(t, new Date(t).getFullYear() === new Date(now).getFullYear() ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
}

/** The groups of the full list: today, yesterday, this week, then by month. */
function groupOf(iso: string, now: number): string {
  const t = Date.parse(iso), days = Math.round((startOfDay(now) - startOfDay(t)) / DAY);
  if (!Number.isFinite(days)) return "Older";
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return "This week";
  return dateText(t, new Date(t).getFullYear() === new Date(now).getFullYear() ? { month: "long" } : { month: "long", year: "numeric" });
}

const Bin = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 6h11M8 6V4.5h4V6M6 6l.7 9.5h6.6L14 6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
export const Pencil = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.8 4.7l2.5 2.5M4.5 15.5l.7-3.2 8.3-8.3a1.2 1.2 0 0 1 1.7 0l.8.8a1.2 1.2 0 0 1 0 1.7l-8.3 8.3z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

/** Where past chats are kept, for the line under their title. */
const useWhere = () => {
  const { client } = useActions();
  const word = useMachineWord();
  return client.kind === "web" ? "Kept in this browser" : `Kept on this ${word}`;
};

type Act = { id: string; what: "delete" | "rename" };

/**
 * Past chats as rows: a press opens one, and its name or the chat itself can be changed or deleted from the two
 * buttons at the row's end. Deleting asks once, in the row. `found` is what a search matched in each.
 */
function ChatRows({ chats, found, onOpen, label, cur, setCur }: { chats: ChatSummary[]; found?: ReadonlyMap<string, string>; onOpen: (id: string) => void; label?: string; cur: string | null; setCur: (id: string) => void }) {
  const { deleteChat, renameChat } = useActions();
  const data = useData("chats", "chat", "chatId", "answering", "away");
  const [act, setAct] = useState<Act | null>(null);
  const box = useRef<HTMLUListElement>(null);
  const here = chatKey(data);
  // While questions go to the person's Claude app, the chat kept from before isn't on screen until it's opened.
  const { reading } = useUI(), mcp = useAi().state.mode === "mcp";
  const open = mcp && reading !== here ? null : here;
  // The chat Rig is answering in can't be deleted under it.
  const busy = data.answering ? (data.away ? chatKey(data.away) : here) : null;
  useEffect(() => {
    if (!act) return;
    const el = box.current?.querySelector<HTMLElement>(act.what === "delete" ? ".past-ask .f-link" : ".past-name");
    el?.focus();
    if (el instanceof HTMLInputElement) el.select();
  }, [act]);
  // Afterwards the keyboard is back on the row's own button; after Delete, on the next chat.
  const after = useRef<{ id: string; part: "past-open" | "past-del" | "past-edit" } | null>(null);
  useEffect(() => {
    const f = after.current;
    if (!f || act) return;
    const row = [...(box.current?.closest("[data-chats]")?.querySelectorAll<HTMLElement>("li[data-id]") ?? [])].find((li) => li.dataset.id === f.id);
    if (!row) return;
    after.current = null;
    row.querySelector<HTMLElement>(`.${f.part}`)?.focus();
  }, [act, chats]);
  const done = (id: string, part: "past-open" | "past-del" | "past-edit") => { after.current = { id, part }; setAct(null); };
  const remove = (id: string) => {
    const at = data.chats.findIndex((c) => c.id === id), next = data.chats[at + 1] ?? data.chats[at - 1];
    if (next) after.current = { id: next.id, part: "past-open" };
    setAct(null);
    void deleteChat(id);
  };
  // One row at a time takes Tab, its chat then its buttons; the arrow keys move between rows, and Delete asks as the bin does.
  const tabRow = chats.some((c) => c.id === cur) ? cur : null;
  const onKey = (e: KeyEvent<HTMLUListElement>) => {
    const el = e.target as HTMLElement;
    const li = el.closest<HTMLElement>("li[data-id]");
    if (!li || el.closest(".past-ask, .past-rename")) return;
    const rows = [...(e.currentTarget.closest("[data-chats]")?.querySelectorAll<HTMLElement>(".past-open") ?? [])];
    const at = rows.findIndex((r) => li.contains(r));
    const to = e.key === "ArrowDown" ? at + 1 : e.key === "ArrowUp" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : null;
    if (to != null && rows.length) { e.preventDefault(); rows[(to + rows.length) % rows.length].focus(); return; }
    const acts = [...li.querySelectorAll<HTMLElement>(".past-open, .past-edit, .past-del:not(:disabled)")];
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (step) { e.preventDefault(); acts[acts.indexOf(el) + step]?.focus(); }
    else if ((e.key === "Delete" || e.key === "Backspace") && li.dataset.id !== busy) { e.preventDefault(); setAct({ id: li.dataset.id!, what: "delete" }); }
  };
  return (
    <ul className="past-rows" ref={box} aria-label={label} onKeyDown={onKey}>
      {chats.map((c) => (
        <li key={c.id} data-id={c.id} className={c.id === open ? "is-open" : undefined} onFocus={() => setCur(c.id)}>
          {act?.id === c.id && act.what === "delete" ? (
            <div className="past-ask" role="group" aria-label={`Delete “${c.title}”?`} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(c.id, "past-del"); } }}>
              <span>Delete this chat?</span>
              <button type="button" className="btn sm danger" onClick={() => remove(c.id)}>Delete</button>
              <button type="button" className="f-link" onClick={() => done(c.id, "past-del")}>Keep</button>
            </div>
          ) : act?.id === c.id ? (
            <form className="past-rename" onSubmit={(e) => { e.preventDefault(); void renameChat(c.id, new FormData(e.currentTarget).get("name") as string); done(c.id, "past-edit"); }}
              onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(c.id, "past-edit"); } }}>
              <input className="input past-name" name="name" defaultValue={c.title} maxLength={80} aria-label="Name of this chat" autoComplete="off" />
              <button type="submit" className="btn sm">Save</button>
            </form>
          ) : (
            <>
              <button type="button" className="past-open" aria-current={c.id === open ? "true" : undefined} tabIndex={c.id === tabRow || (!cur && c === chats[0]) ? 0 : -1} onClick={() => onOpen(c.id)}>
                <b>{c.title}</b>
                {found?.get(c.id) && <span className="past-found">{found.get(c.id)}</span>}
                <span className="past-when">{c.id === open ? "Open now" : chatWhen(c.updatedAt)}</span>
              </button>
              <span className="past-acts">
                <button type="button" className="past-edit" aria-label={`Rename “${c.title}”`} title="Rename" tabIndex={c.id === tabRow ? 0 : -1} onClick={() => setAct({ id: c.id, what: "rename" })}><Pencil /></button>
                <button type="button" className="past-del" aria-label={`Delete “${c.title}”`} title="Delete" tabIndex={c.id === tabRow ? 0 : -1} disabled={c.id === busy} onClick={() => setAct({ id: c.id, what: "delete" })}><Bin /></button>
              </span>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/** On the start screen: the chats used last, and See all. */
const RECENT = 5;
export function RecentChats({ onAll }: { onAll: () => void }) {
  const { openChat } = useActions();
  const { chats } = useData("chats");
  const [cur, setCur] = useState<string | null>(null);
  if (!chats.length) return null;
  return (
    <section className="recent-chats" aria-labelledby="recent-h" data-chats>
      <div className="recent-head">
        <h2 id="recent-h">Past chats</h2>
        <button type="button" className="f-link" aria-haspopup="dialog" onClick={onAll}>See all</button>
      </div>
      <ChatRows chats={chats.slice(0, RECENT)} onOpen={(id) => void openChat(id)} label="Past chats" cur={cur} setCur={setCur} />
    </section>
  );
}

/** Every past chat about this PC, by day, with a search over what was said in them. */
export function PastChats({ onClose }: { onClose: () => void }) {
  const { openChat, chatWords } = useActions();
  const { chats } = useData("chats");
  const where = useWhere();
  const [q, setQ] = useState("");
  const [cur, setCur] = useState<string | null>(null);
  const [words, setWords] = useState<ChatWords[] | null>(null);
  useEffect(() => { let live = true; chatWords().then((w) => live && setWords(w), () => {}); return () => { live = false; }; }, [chatWords, chats]);
  // The last one deleted leaves nothing to list.
  useEffect(() => { if (!chats.length) onClose(); }, [chats.length, onClose]);
  const now = Date.now();
  const hits = useMemo(() => (q.trim() && words ? findChats(words, q, chats.length) : null), [q, words, chats.length]);
  const found = hits && new Map(hits.map((h) => [h.chat.id, h.snippet]));
  const shown = found ? chats.filter((c) => found.has(c.id)) : chats;
  const groups = new Map<string, ChatSummary[]>();
  for (const c of shown) { const g = groupOf(c.updatedAt, now); groups.set(g, [...(groups.get(g) ?? []), c]); }
  const open = (id: string) => { onClose(); void openChat(id); };
  return (
    <DetailSheet title="Past chats" line={where} onClose={onClose}>
      <div data-chats>
        <input className="input past-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search what was said" aria-label="Search past chats" autoComplete="off" spellCheck={false} />
        {[...groups].map(([g, list], i) => (
          <section key={g} className="past-group" aria-label={g}>
            <h3>{g}</h3>
            <ChatRows chats={list} found={found ?? undefined} onOpen={open} cur={cur ?? (i ? "" : null)} setCur={setCur} />
          </section>
        ))}
        {found && !shown.length && <p className="muted past-none" role="status">No chat has those words.</p>}
      </div>
    </DetailSheet>
  );
}
