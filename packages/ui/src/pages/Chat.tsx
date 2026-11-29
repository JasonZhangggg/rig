import { useEffect, useLayoutEffect, useRef } from "react";
import { machineWord, type ChatMessage, type Proposal } from "@rig/core";
import { ChangeCards } from "../components/change";
import { useActions, useData, useStillPC, useTempText } from "../state";
import { RecordingCard } from "./logs/RecordingCard";
import { ChatBar } from "./chat/ChatBar";
import { FirmwareRestart } from "./chat/FirmwareRestart";
import { ProbeNote, ScriptCard } from "./chat/ScriptCard";
import { Composer } from "./chat/Composer";
import { FollowUps, notAsked, StarterGrid, useStarters } from "./chat/starters";
import { Sources } from "./chat/Sources";
import { Answer } from "./chat/Answer";
import { Activity } from "./chat/Activity";

export function Chat() {
  const { client, clearChat } = useActions();
  const pc = useStillPC();
  const data = useData("answering", "chat");
  const starters = useStarters();
  const box = useRef<HTMLTextAreaElement>(null);
  const empty = data.chat.length === 0;
  useStickToBottom(data.chat, data.answering);
  const next = data.answering ? [] : notAsked(starters, data.chat);
  const startOver = () => { clearChat(); box.current?.focus(); };
  return (
    <div className={`page chat-page${empty ? " is-empty" : ""}`}>
      <ChatBar onNew={startOver} />
      <div className="chat-main">
        {empty ? (
          <div className="chat-hello">
            <h1>What's going on with {pc.name}?</h1>
            <p>Ask in your own words. Rig reads {pc.name}'s temperatures, settings and parts, and checks your parts' manuals.</p>
          </div>
        ) : (
          <>
            <h1 className="sr-only">Ask Rig about {pc.name}</h1>
            <div className="thread" aria-live="polite">
              {data.chat.map((m, i) => <Message key={m.id} m={m} last={i === data.chat.length - 1} />)}
            </div>
          </>
        )}
        <div className="chat-dock">
          {!empty && <FollowUps starters={next} />}
          <Composer ref={box} big={empty} />
          <p className="chat-rules">
            Rig shows every change first and waits for your yes. Undo anything in <a href="#changes">Changes</a>, and stop a recording in <a href="#logs">Logs</a>.
            {!client.caps.applyChanges && <> Fixes are made from the Rig app on {pc.name}.</>}
          </p>
        </div>
        {empty && <StarterGrid starters={starters} />}
      </div>
    </div>
  );
}

/** Keeps the newest message in view while Rig answers, unless the person has scrolled up to read. */
function useStickToBottom(chat: ChatMessage[], answering: boolean) {
  const stick = useRef(true);
  const seen = useRef(0);
  useEffect(() => {
    const page = () => document.scrollingElement ?? document.documentElement;
    const on = () => { const el = page(); stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140; };
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  const last = chat[chat.length - 1];
  useLayoutEffect(() => {
    if (chat.length > seen.current) stick.current = true;
    seen.current = chat.length;
    if (!stick.current || !chat.length) return;
    const el = document.scrollingElement ?? document.documentElement;
    el.scrollTop = el.scrollHeight;
  }, [chat.length, last?.text, last?.activity?.length, last?.steps, last?.sources, last?.proposal, last?.script, last?.restart, answering]);
}

function Message({ m, last }: { m: ChatMessage; last: boolean }) {
  const inUnit = useTempText();
  if (m.from === "you") return <div className="msg you"><div className="bubble">{m.text}</div></div>;
  const text = inUnit(m.text);
  return (
    <div className={`msg claude${m.error ? " error" : ""}`}>
      <span className="who-mark" aria-label="Rig">R</span>
      <div className="body">
        <Activity steps={m.activity} live={!!m.pending} written={text.trim().length} />
        {text.trim() ? <Answer text={text} /> : m.pending && !m.activity?.length ? <p className="typing" aria-label="Rig is thinking"><i /><i /><i /></p> : null}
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

function ProposalCard({ p }: { p: Proposal }) {
  const { client, ask, review, declineProposal, commandStep } = useActions();
  const pc = useStillPC();
  return (
    <ChangeCards proposal={p} previews={p.previews} outcomes={p.outcomes} tainted={p.tainted} pcName={pc.name} word={machineWord(pc.kind)} canApply={client.caps.applyChanges}
      onReviewFixes={() => review(p.steps.filter((s) => s.kind === "fix"), { title: p.title, by: "rig", why: p.why, proposalId: p.id })}
      onDecline={() => declineProposal(p.id)}
      onCommandStep={(index, act) => commandStep(p.id, index, act)}
      onSteps={() => ask("Show me the steps to do this myself.")} />
  );
}
