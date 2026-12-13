import { useEffect, useRef, useState, type KeyboardEvent as KeyEvent } from "react";
import { dateText } from "../../dateText";
import { useActions, useData, useMachineWord } from "../../state";
import { useScrollFade } from "../../components/scrollFade";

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

const Clock = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M10 6.2V10l2.6 1.7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
const Bin = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 6h11M8 6V4.5h4V6M6 6l.7 9.5h6.6L14 6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

/**
 * The past chats about this PC, from a button in the chat's top bar: open one to read it or go on, or delete it.
 * Deleting asks once, in the row. A click outside or Escape closes the list.
 */
export function PastChats() {
  const fade = useScrollFade<HTMLUListElement>();
  const { client, openChat, deleteChat } = useActions();
  const { chats, chatId, answering } = useData("chats", "chatId", "answering");
  const word = useMachineWord();
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const close = (focus = true) => { setOpen(false); setAsking(null); if (focus) btn.current?.focus(); };
  useEffect(() => {
    if (!open) return;
    // A button the click took away, like Delete, still counts as inside.
    const click = (e: MouseEvent) => { const t = e.target as Node; if (t.isConnected && !box.current?.contains(t)) close(false); };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      close();
    };
    document.addEventListener("click", click);
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("click", click); document.removeEventListener("keydown", key, true); };
  }, [open]);
  useEffect(() => { if (open && !chats.length) close(false); }, [open, chats.length]);
  // Focus goes to the newest chat when the list opens, and to Keep when a delete asks.
  useEffect(() => { if (open) box.current?.querySelector<HTMLElement>(".past-open")?.focus(); else setCur(null); }, [open]);
  useEffect(() => { if (asking) box.current?.querySelector<HTMLElement>(".past-ask .f-link")?.focus(); }, [asking]);
  // After Keep, focus goes back to that row's bin; after Delete, to the next row, or to the message box when none is left.
  const focusAfter = useRef<{ id: string | null; part: "past-open" | "past-del" } | null>(null);
  useEffect(() => {
    const f = focusAfter.current;
    if (!f || (f.id && !chats.some((c) => c.id === f.id))) return;
    focusAfter.current = null;
    const row = [...(box.current?.querySelectorAll<HTMLElement>("li[data-id]") ?? [])].find((li) => li.dataset.id === f.id);
    const el = f.id ? row?.querySelector<HTMLElement>(`.${f.part}`) : document.querySelector<HTMLElement>(".chat-composer textarea");
    el?.focus();
  }, [asking, chats]);
  const keep = (id: string) => { focusAfter.current = { id, part: "past-del" }; setAsking(null); };
  const remove = (id: string) => {
    const at = chats.findIndex((c) => c.id === id);
    const next = chats[at + 1] ?? chats[at - 1];
    focusAfter.current = { id: next?.id ?? null, part: "past-open" };
    setAsking(null);
    void deleteChat(id);
  };
  // One row at a time takes Tab, its chat then its bin; the arrow keys move between rows, and Delete asks as the bin does.
  const [cur, setCur] = useState<string | null>(null);
  const tabRow = chats.some((c) => c.id === cur) ? cur : (chats.find((c) => c.id === chatId) ?? chats[0])?.id;
  const onKey = (e: KeyEvent<HTMLUListElement>) => {
    const el = e.target as HTMLElement;
    const li = el.closest<HTMLElement>("li[data-id]");
    if (!li || el.closest(".past-ask")) return;
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>(".past-open:not(:disabled)")];
    const at = rows.findIndex((r) => li.contains(r));
    const to = e.key === "ArrowDown" ? at + 1 : e.key === "ArrowUp" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : null;
    if (to != null && rows.length) { e.preventDefault(); rows[(to + rows.length) % rows.length].focus(); return; }
    if (e.key === "ArrowRight" && el.classList.contains("past-open")) { e.preventDefault(); li.querySelector<HTMLElement>(".past-del:not(:disabled)")?.focus(); }
    else if (e.key === "ArrowLeft" && el.classList.contains("past-del")) { e.preventDefault(); li.querySelector<HTMLElement>(".past-open")?.focus(); }
    else if ((e.key === "Delete" || e.key === "Backspace") && !li.querySelector(".past-del:disabled")) { e.preventDefault(); setAsking(li.dataset.id!); }
  };
  if (!chats.length) return null;
  const where = client.kind === "web" ? "in this browser" : `on this ${word}`;
  return (
    <div className="past-chats" ref={box}>
      <button ref={btn} type="button" className="btn ghost sm chat-past" aria-haspopup="dialog" aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
        <Clock />
        Past chats
      </button>
      {open && (
        <div className="sh-menu past-list" role="dialog" aria-label="Past chats">
          <p className="past-head">Kept {where}</p>
          <ul ref={fade} onKeyDown={onKey}>
            {chats.map((c) => (
              <li key={c.id} data-id={c.id} className={c.id === chatId ? "is-open" : undefined} onFocus={() => setCur(c.id)}>
                {asking === c.id ? (
                  <div className="past-ask" role="group" aria-label={`Delete “${c.title}”?`}>
                    <span>Delete this chat?</span>
                    <button type="button" className="btn sm danger" onClick={() => remove(c.id)}>Delete</button>
                    <button type="button" className="f-link" onClick={() => keep(c.id)}>Keep</button>
                  </div>
                ) : (
                  <>
                    <button type="button" className="past-open" disabled={answering} aria-current={c.id === chatId ? "true" : undefined} tabIndex={c.id === tabRow ? 0 : -1}
                      onClick={() => { close(false); if (c.id !== chatId) void openChat(c.id); }}>
                      <b>{c.title}</b>
                      <span>{c.id === chatId ? "Open now" : chatWhen(c.updatedAt)}</span>
                    </button>
                    <button type="button" className="past-del" aria-label={`Delete “${c.title}”`} title="Delete" tabIndex={c.id === tabRow ? 0 : -1} disabled={answering && c.id === chatId} onClick={() => setAsking(c.id)}><Bin /></button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
