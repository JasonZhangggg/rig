import { useEffect, useMemo, useRef } from "react";
import { ADMIN_READ_WORDS, type AdminReadAsk, type Prompt } from "@rig/core";
import { useAi } from "../ai/store";
import { useActions, useData, useUI } from "../state";
import { setStopKeys, useComputer } from "../computer";
import { AdminReadCard } from "../pages/chat/AdminReadCard";
import { DrivingBar, PermissionCard, promptTitle } from "../pages/chat/PermissionCard";

/** A longer answer than this says it's done, when Rig isn't in front. */
const LONG_ANSWER_MS = 20_000;



/** Everything an answer can't go on without: the cards about apps, and a look with admin rights. */
function useWaits(): { prompts: Prompt[]; reads: AdminReadAsk[]; chatId: string } {
  const { s } = useComputer();
  const { chat, answering } = useData("chat", "answering");
  const last = chat[chat.length - 1];
  const reads = useMemo(() => (answering && last?.pending ? (last.adminReads ?? []).filter((a) => a.state === "waiting" || a.state === "looking") : []), [answering, last]);
  return { prompts: s?.prompts ?? [], reads, chatId: chat.find((m) => m.from === "you")?.id ?? "" };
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
 * conversation, so only one that isn't shown there (another chat's) comes up here.
 */
export function Waiting() {
  const { host, stopAnswer } = useActions();
  const { c, s } = useComputer();
  const ui = useUI();
  const { answering } = useData("answering");
  const mcp = useAi().state.mode === "mcp";
  const { prompts, reads, chatId } = useWaits();
  const onAsk = ui.route === "chat" || (ui.askPanel && !mcp);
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

  // An answer that took a while says it's done.
  const began = useRef(0);
  const { chat } = useData("chat");
  useEffect(() => {
    if (answering) { began.current = Date.now(); return; }
    const long = began.current && Date.now() - began.current >= LONG_ANSWER_MS;
    began.current = 0;
    const last = chat[chat.length - 1];
    if (!long || last?.from !== "rig" || last.stopped) return;
    host.tell?.({ title: last.error ? "Rig couldn't finish its answer" : "Rig answered", body: last.error ? "Open Ask to try again." : last.proposal || last.plan ? "It suggests a change for you to look over." : "It's in Ask." });
  }, [answering]); // eslint-disable-line react-hooks/exhaustive-deps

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

  if (!first && !read && (onAsk || !using)) return null;
  return (
    <aside className="waiting" aria-label="Rig is waiting for you">
      <p className="sr-only" role="status">{first ? said(first) : read ? ADMIN_READ_WORDS.title : ""}</p>
      {first ? <PermissionCard key={first.id} prompt={first} onAnswer={(a) => c?.answer(first.id, a)} /> : read && <AdminReadCard key={read.id} a={read} live />}
      {more > 0 && <p className="waiting-more">{more === 1 ? "1 more question after this." : `${more} more questions after this.`}</p>}
      {!onAsk && <DrivingBar toAsk />}
    </aside>
  );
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
