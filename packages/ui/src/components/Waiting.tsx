import { useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { ADMIN_READ_WORDS, type AdminReadAsk, type Prompt } from "@rig/core";
import { useAi } from "../ai/store";
import { useActions, useData, useUI } from "../state";
import { setStopKeys, useComputer } from "../computer";
import { useSheetPlace } from "./DetailSheet";
import { AdminReadCard } from "../pages/chat/AdminReadCard";
import { DrivingBar, PermissionCard, promptTitle } from "../pages/chat/PermissionCard";

/** Everything an answer can't go on without: the cards about apps, and a look with admin rights. */
function useWaits(): { prompts: Prompt[]; reads: AdminReadAsk[]; chatId: string } {
  const { s } = useComputer();
  const { chat, answering } = useData("chat", "answering");
  const last = chat[chat.length - 1];
  const reads = useMemo(() => (answering && last?.pending ? (last.adminReads ?? []).filter((a) => a.state === "waiting" || a.state === "looking") : []), [answering, last]);
  return { prompts: s?.prompts ?? [], reads, chatId: chat.find((m) => m.from === "you" && !m.report)?.id ?? "" };
}

/** How many of Rig's questions wait on the person, for the count on Ask in the sidebar. */
export function useWaitingCount(): number {
  const { prompts, reads } = useWaits();
  return prompts.length + reads.filter((a) => a.state === "waiting").length;
}

/** What a card says in a Windows notification: Rig's own words, never the app's or the AI's. */
const said = (p: Prompt) => `${p.by === "claude-code" ? "Claude Code asks: " : p.by === "mcp" ? `${p.from ?? "An AI app"} asks: ` : ""}${promptTitle(p)}`;

/**
 * Rig's questions wherever the person is. An answer stops until its card is answered, so away from Ask the card comes to
 * them, in the corner of any page, with which app Rig is using and Stop. With Rig's window behind another, Windows says
 * so (the host's `tell`), and one key stops Rig from anywhere while it uses an app. On Ask the cards are in the
 * conversation, so only one that isn't shown there (another chat's) comes up here. While a sheet is open the card is in
 * the sheet, over its foot, since everything behind it takes no press.
 */
export function Waiting() {
  const { host, stopAnswer } = useActions();
  const { c, s } = useComputer();
  const ui = useUI();
  const { answering } = useData("answering");
  const mcp = useAi().state.mode === "mcp";
  const { prompts, reads, chatId } = useWaits();
  const sheet = useSheetPlace();
  const onAsk = !sheet && (ui.route === "chat" || (ui.askPanel && !mcp));
  const shown = (p: Prompt) => onAsk && (mcp || p.by === "mcp" || p.chatId === chatId);
  const mine = prompts.filter((p) => !shown(p));
  const first = mine[0];
  const read = onAsk ? undefined : reads[0];
  const more = mine.length + (read ? 1 : 0) - 1;
  const using = s?.driving ?? s?.wants ?? null;

  // Each new question is told once.
  const told = useRef(new Set<string>());
  useEffect(() => {
    const now = [...prompts.map((p) => ({ id: p.id, body: said(p) })), ...reads.filter((a) => a.state === "waiting").map((a) => ({ id: a.id, body: ADMIN_READ_WORDS.title }))];
    for (const n of now) {
      if (told.current.has(n.id)) continue;
      told.current.add(n.id);
      host.tell?.({ title: "Rig needs your answer", body: n.body, waits: true });
    }
  }, [host, prompts, reads]);

  // The key that stops Rig is taken from Windows only while Rig uses an app, and given back after.
  const stop = useRef(() => {});
  stop.current = () => { c?.stop(); if (answering) stopAnswer(); };
  const busy = !!using;
  useEffect(() => {
    if (!busy || !host.stopKey) return;
    let live = true, off = () => {};
    void host.stopKey(() => stop.current()).then((k) => {
      if (!k) return;
      if (!live) { k.off(); return; }
      off = k.off;
      setStopKeys(k.keys);
    }, () => {});
    return () => { live = false; off(); setStopKeys(null); };
  }, [busy, host]);

  // Answered from the keyboard, the card goes and the next may come a moment later: the keyboard waits on this box, or on
  // the page while the box is gone, and comes back with the next question. Never on nothing.
  const box = useRef<HTMLElement>(null);
  const keys = useRef<"here" | "lent" | null>(null);
  useEffect(() => {
    const at = document.activeElement, main = sheet?.closest<HTMLElement>(".detail") ?? document.getElementById("main"), lost = !at || at === document.body;
    if (!lost && box.current?.contains(at)) { keys.current = "here"; return; }
    if (!lost && !(keys.current === "lent" && at === main)) { keys.current = null; return; }
    if (!keys.current) return;
    (box.current ?? main)?.focus({ preventScroll: true });
    keys.current = box.current ? "here" : "lent";
  });

  // The box is last on the page, so F6, Windows' own key for the next part of a window, goes to it, and back again.
  const from = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const at = document.activeElement as HTMLElement | null;
      if (e.key !== "F6" || e.ctrlKey || e.altKey || e.metaKey || !box.current || box.current.closest("[inert]")) return;
      e.preventDefault();
      if (!box.current.contains(at)) { from.current = at; box.current.focus({ preventScroll: true }); return; }
      const back = from.current?.isConnected && from.current !== document.body ? from.current : document.getElementById("main");
      back?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  if (!first && !read && (onAsk || !using)) return null;
  const card = (
    <aside ref={box} className="waiting" aria-label="Rig is waiting for you" aria-keyshortcuts="F6" tabIndex={-1} onFocus={() => { keys.current = "here"; }}
      onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) keys.current = null; }}>
      <p className="sr-only" role="status">{first || read ? `${(first ? said(first) : ADMIN_READ_WORDS.title).replace(/[^.?!]$/, "$&.")} Press F6 to go to it.` : ""}</p>
      {first ? <PermissionCard key={first.id} prompt={first} onAnswer={(a) => c?.answer(first.id, a)} /> : read && <AdminReadCard key={read.id} a={read} live />}
      {more > 0 && <p className="waiting-more">{more === 1 ? "1 more question after this." : `${more} more questions after this.`}</p>}
      {!onAsk && <DrivingBar toAsk />}
    </aside>
  );
  return sheet ? createPortal(card, sheet) : card;
}

/** A file dropped where nothing takes it does nothing. Without this the window would open the file in place of Rig. */
export function useNoStrayDrops() {
  useEffect(() => {
    const files = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
    // Heard last, so a box that takes the file has said so by now.
    const over = (e: DragEvent) => { if (e.defaultPrevented || !files(e)) return; e.preventDefault(); e.dataTransfer!.dropEffect = "none"; };
    const drop = (e: DragEvent) => { if (files(e)) e.preventDefault(); };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => { window.removeEventListener("dragover", over); window.removeEventListener("drop", drop); };
  }, []);
}
