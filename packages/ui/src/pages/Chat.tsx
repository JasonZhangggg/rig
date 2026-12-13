import { memo, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { cleanAskContext, type ChatMessage } from "@rig/core";
import { useActions, useData, useStillPC, useTempText } from "../state";
import { RecordingCard } from "./logs/RecordingCard";
import { ChatBar } from "./chat/ChatBar";
import { FirmwareRestart } from "./chat/FirmwareRestart";
import { ProbeNote, ScriptCard } from "./chat/ScriptCard";
import { Composer } from "./chat/Composer";
import { FollowUps, notAsked, StarterGrid, useStarters } from "./chat/starters";
import { Sources } from "./chat/Sources";
import { Answer } from "./chat/Answer";
import { useBoardLinks, type BoardLinks } from "./board/boardStage";
import { Activity, Thinking } from "./chat/Activity";
import { ProposalCard } from "./chat/ProposalCard";
import { AskInClaude } from "./chat/AskInClaude";
import { AiFix } from "./chat/AiFix";
import { AiWith } from "../ai/AiNeeded";
import { useAi } from "../ai/store";

/** Ask, as its own page or, with `panel`, beside another page (components/AskPanel.tsx). Both show the same chat. */
export function Chat({ panel = false }: { panel?: boolean }) {
  return useAi().state.mode === "mcp" ? <AskInClaude /> : <AskRig panel={panel} />;
}

function AskRig({ panel }: { panel: boolean }) {
  const { client, clearChat } = useActions();
  const pc = useStillPC();
  const data = useData("answering", "chat");
  const starters = useStarters();
  const box = useRef<HTMLTextAreaElement>(null);
  const empty = data.chat.length === 0;
  // Beside a page the conversation scrolls in its own box; on the Ask page, the window does.
  const scroller = useRef<HTMLDivElement>(null);
  useStickToBottom(data.chat, data.answering, panel ? scroller : null);
  const arrived = useArrivals(data.chat);
  const board = useBoardLinks();
  // While Rig's AI can't answer, a question asked waits in the box: a follow-up pressed then would take its place.
  const { store, state } = useAi();
  const blocked = !!store?.askBlock(state);
  const next = data.answering || blocked ? [] : notAsked(starters, data.chat);
  const startOver = () => { clearChat(); box.current?.focus(); };
  const [leaving, setLeaving, glide] = useHandOff(empty);
  // Beside a page, the page keeps its own title as the one top heading.
  const Title = panel ? "h2" : "h1";
  const Part = panel ? "h3" : "h2";
  return (
    <div className={`page chat-page${empty ? " is-empty" : ""}${leaving ? " is-leaving" : ""}`}>
      <ChatBar onNew={startOver} panel={panel} />
      <div className="chat-main" ref={scroller}>
        {empty ? (
          <div className="chat-hello">
            <Title>What's going on with {pc.name}?</Title>
            <p>Ask in your own words. Rig reads {pc.name}'s temperatures, settings and parts, and checks your parts' manuals.</p>
          </div>
        ) : (
          <>
            <Title className="sr-only">Ask Rig about {pc.name}</Title>
            <Part className="sr-only">Conversation</Part>
            <div className="thread">
              {data.chat.map((m, i) => <Message key={m.id} m={m} last={i === data.chat.length - 1} fresh={arrived.has(m.id)} board={board} />)}
            </div>
          </>
        )}
        <div className="chat-dock">
          {!empty && <FollowUps starters={next} />}
          <AiFix />
          <Composer ref={box} big={empty} />
          <p className="chat-rules">
            <AiWith />
            Rig can be wrong, so check what it says. Nothing changes without your yes. Undo anything in <a href="#changes">Changes</a>.
            {!client.caps.applyChanges && <> Fixes are made from the Rig app on {pc.name}.</>}
          </p>
        </div>
        {empty && <StarterGrid starters={starters} onLeave={(on) => { if (on) glide(); setLeaving(on); }} />}
        <AnswerStatus chat={data.chat} answering={data.answering} />
      </div>
    </div>
  );
}

/**
 * From the empty page to the conversation, when a starter is pressed: the greeting and starters fade, then the message
 * box glides from the middle of the page down to its place at the foot. `glide` notes where the box was.
 */
function useHandOff(empty: boolean): [boolean, (on: boolean) => void, () => void] {
  const [leaving, setLeaving] = useState(false);
  const from = useRef<number | null>(null);
  useLayoutEffect(() => {
    const was = from.current;
    from.current = null;
    if (empty || was == null) return;
    const el = document.querySelector<HTMLElement>(".chat-composer");
    if (!el || typeof el.animate !== "function") return;
    el.animate([{ transform: `translateY(${was - el.getBoundingClientRect().top}px)` }, { transform: "none" }], { duration: 320, easing: "cubic-bezier(0.32, 0.72, 0, 1)" });
  }, [empty]);
  const glide = () => { from.current = document.querySelector(".chat-composer")?.getBoundingClientRect().top ?? null; };
  // A question that didn't go out, like one held while Rig's AI isn't set up, leaves the box where it is.
  const set = (on: boolean) => { setLeaving(on); if (!on) requestAnimationFrame(() => { from.current = null; }); };
  return [leaving, set, glide];
}

/**
 * The messages that came in while the page was open: a question just sent and Rig's answer to it. Those settle in as
 * they arrive; what was there when the page opened, or a past chat just opened, is read, not watched arriving.
 */
function useArrivals(chat: ChatMessage[]): ReadonlySet<string> {
  const known = useRef<Set<string> | null>(null);
  const fresh = useRef(new Set<string>());
  if (!known.current) known.current = new Set(chat.map((m) => m.id));
  const added = chat.filter((m) => !known.current!.has(m.id));
  // Asking adds the question with Rig's answer still to come; opening a past chat adds only finished messages.
  const live = added.some((m) => m.pending);
  for (const m of added) { known.current.add(m.id); if (live) fresh.current.add(m.id); }
  return fresh.current;
}

/**
 * Keeps the newest message in view while Rig answers, unless the person has scrolled up to read. `box` is the
 * conversation's own scroller beside a page; null is the window.
 */
function useStickToBottom(chat: ChatMessage[], answering: boolean, box: RefObject<HTMLElement> | null) {
  const stick = useRef(true);
  const seen = useRef(0);
  const room = useRef<[HTMLElement, number] | null>(null);
  const scroller = () => box?.current ?? document.scrollingElement ?? document.documentElement;
  useEffect(() => {
    const on = () => { const el = scroller(); stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140; };
    const from: HTMLElement | Window = box?.current ?? window;
    from.addEventListener("scroll", on, { passive: true });
    return () => from.removeEventListener("scroll", on);
  }, [box]); // eslint-disable-line react-hooks/exhaustive-deps
  const last = chat[chat.length - 1];
  useLayoutEffect(() => {
    if (chat.length > seen.current) stick.current = true;
    seen.current = chat.length;
    if (!stick.current || !chat.length) return;
    const el = scroller();
    // An answer taller than the space under the bar, like a change card, is read from its start: the question stays
    // just under the bar, and the view stops following, so what the change does is on screen before its buttons.
    const you = [...(box?.current ?? document).querySelectorAll<HTMLElement>(".thread .msg.you")].pop();
    if (you) {
      const below = el.scrollHeight - el.scrollTop - el.clientHeight;
      // The question's margin is read once a question, not on every word of the answer.
      if (room.current?.[0] !== you) room.current = [you, parseFloat(getComputedStyle(you).scrollMarginTop) || 0];
      const [, margin] = room.current;
      const top = you.getBoundingClientRect().top - (box?.current ? el.getBoundingClientRect().top : 0);
      if (top - below < margin) {
        // Set directly in a box: scrollIntoView would move the window under it too.
        if (box?.current) el.scrollTop += top - margin;
        else you.scrollIntoView({ block: "start" });
        stick.current = false;
        return;
      }
    }
    el.scrollTop = el.scrollHeight;
  }, [chat.length, last?.text, last?.activity?.length, last?.steps, last?.sources, last?.proposal, last?.script, last?.restart, answering]);
}

/**
 * One message. While Rig writes, only the message being written is a new object, so the ones above it, change cards
 * and all, aren't drawn again for every word.
 */
const Message = memo(function Message({ m, last, fresh, board }: { m: ChatMessage; last: boolean; fresh: boolean; board: BoardLinks | null }) {
  const inUnit = useTempText();
  const isNew = fresh ? " is-new" : "";
  // Who said it, for a screen reader: the bubble's place and color say it on screen.
  if (m.from === "you") {
    const about = cleanAskContext(m.context).filter((c) => c.label);
    return (
      <>
        <span className="sr-only">You asked:</span>
        <div className={`msg you${isNew}`}>
          {about.length > 0 && <ul className="msg-about" aria-label="About">{about.map((c, i) => <li key={i} className="about-chip">{inUnit(c.label)}</li>)}</ul>}
          <div className="bubble">{m.text}</div>
        </div>
      </>
    );
  }
  const text = inUnit(m.text);
  // Words fade in only in an answer watched arriving: one already under way when Ask opens shows as it stands.
  return (
    <div className={`msg claude${m.error ? " error" : ""}${isNew}`}>
      <span className="sr-only">Rig said:</span>
      <div className="body">
        {/* Words that are only spaces don't count as written yet: Thinking's clock and steps carry on. */}
        <Activity id={m.id} steps={m.activity} live={!!m.pending} written={text.trim() ? m.text.length : 0} />
        {text.trim() ? <Answer text={text} board={board} live={m.pending && fresh} /> : m.pending && !m.activity?.length ? <Thinking id={m.id} /> : null}
        {m.steps && <ol className="steps">{m.steps.map((s) => <li key={s}>{inUnit(s)}</li>)}</ol>}
        {m.steps && m.firmwareSetup && <FirmwareRestart m={m} />}
        {m.sources && <Sources sources={m.sources} />}
        {m.proposal && <ProposalCard p={m.proposal} />}
        {m.recording && <RecordingCard request={m.recording} />}
        {m.probe && <ProbeNote m={m} />}
        {m.script && <ScriptCard m={m} />}
        {m.error && !m.pending && last && <Retry id={m.id} />}
      </div>
    </div>
  );
});

/**
 * What a screen reader hears while Rig answers: once when it starts, once when it's done, not every word as it streams
 * in. The answer itself is read from the thread.
 */
function AnswerStatus({ chat, answering }: { chat: ChatMessage[]; answering: boolean }) {
  const [said, setSaid] = useState("");
  const was = useRef(answering);
  const last = chat[chat.length - 1];
  useEffect(() => {
    if (was.current === answering) return;
    was.current = answering;
    if (answering) { setSaid("Rig is answering."); return; }
    if (!last || last.from !== "rig") { setSaid(""); return; }
    setSaid(last.error ? "Rig couldn't answer. Retry is under the message."
      : last.proposal || last.script || last.restart ? "Rig answered and suggests a change. Review it before anything changes."
      : "Rig answered.");
  }, [answering, last]);
  return <p className="sr-only" role="status">{said}</p>;
}

/** Under the newest answer when it failed: asks the same question again. */
function Retry({ id }: { id: string }) {
  const { retry } = useActions();
  return (
    <div className="msg-retry">
      <button type="button" className="btn sm" onClick={() => retry(id)}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        Retry
      </button>
    </div>
  );
}
