import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { cleanAdminReads, cleanAskContext, cleanAttachments, makerLinks, makerUrl, type ChatMessage, type MakerLink } from "@rig/core";
import { useActions, useData, useStillPC, useTempText } from "../state";
import { RecordingCard } from "./logs/RecordingCard";
import { TestCard } from "./chat/TestCard";
import { ChatBar } from "./chat/ChatBar";
import { FirmwareRestart } from "./chat/FirmwareRestart";
import { SystemRestoreOpen } from "./chat/SystemRestoreOpen";
import { ShareReportOffer } from "./chat/ShareReportOffer";
import { ProbeNote, ScriptCard } from "./chat/ScriptCard";
import { Composer } from "./chat/Composer";
import { FollowUps, notAsked, StarterGrid, useStarters } from "./chat/starters";
import { Sources } from "./chat/Sources";
import { Answer, plainAnswer } from "./chat/Answer";
import { CopyButton } from "../components/Copy";
import { useBoardLinks, type BoardLinks } from "./board/boardStage";
import { Activity, Thinking } from "./chat/Activity";
import { ProposalCard } from "./chat/ProposalCard";
import { AttachmentChips } from "./chat/AttachmentChips";
import { AdminReadCard } from "./chat/AdminReadCard";
import { CheckBack, CheckBackCards, WatchCard } from "./chat/WatchCard";
import { PlanCard } from "./chat/PlanCard";
import { AskInClaude } from "./chat/AskInClaude";
import { AiFix } from "./chat/AiFix";
import { AiWith } from "../ai/AiNeeded";
import { reducedMotion } from "../appearance";
import { useAi } from "../ai/store";
import { useScrollFade } from "../components/scrollFade";
import { ComputerCards, DrivingBar } from "./chat/PermissionCard";
import { OpensOutside } from "../manuals/ManualOutline";

/** Ask, as its own page or, with `panel`, beside another page (components/AskPanel.tsx). Both show the same chat. */
export function Chat({ panel = false }: { panel?: boolean }) {
  return useAi().state.mode === "mcp" ? <AskInClaude /> : <AskRig panel={panel} />;
}

function AskRig({ panel }: { panel: boolean }) {
  const { client, clearChat } = useActions();
  const pc = useStillPC();
  const data = useData("answering", "chat", "chatId");
  const starters = useStarters();
  const box = useRef<HTMLTextAreaElement>(null);
  const empty = data.chat.length === 0;
  // Beside a page the conversation scrolls in its own box; on the Ask page, the window does.
  const scroller = useRef<HTMLDivElement>(null);
  const latest = useStickToBottom(data.chat, data.answering, panel ? scroller : null, box);
  const fade = useScrollFade(scroller);
  const arrived = useArrivals(data.chat);
  const board = useBoardLinks();
  // While Rig's AI can't answer, a question asked waits in the box: a follow-up pressed then would take its place.
  const { store, state } = useAi();
  const blocked = !!store?.askBlock(state);
  const next = data.answering || blocked ? [] : notAsked(starters, data.chat);
  const chatId = data.chat.find((m) => m.from === "you")?.id;
  const watchIds = data.chat.flatMap((m) => (m.watch ? [m.watch.id] : [])).join(" ");
  const shownWatches = useMemo(() => new Set(watchIds.split(" ").filter(Boolean)), [watchIds]);
  const startOver = () => { if (chatId) client.computer?.forget(chatId); clearChat(); box.current?.focus(); };
  const [leaving, setLeaving, glide] = useHandOff(empty);
  // Beside a page, the page keeps its own title as the one top heading.
  const Title = panel ? "h2" : "h1";
  const Part = panel ? "h3" : "h2";
  return (
    <div className={`page chat-page${empty ? " is-empty" : ""}${leaving ? " is-leaving" : ""}`}>
      <ChatBar onNew={startOver} panel={panel} />
      <div className="chat-main" ref={fade}>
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
              {data.chat.map((m, i) => <Message key={m.id} m={m} last={i === data.chat.length - 1} fresh={arrived.has(m.id)} board={board} chatId={data.chatId ?? data.chat[0]?.id ?? null} shown={shownWatches} />)}
              <ComputerCards chat={chatId ?? ""} />
            </div>
          </>
        )}
        <div className="chat-dock">
          {!empty && <JumpToLatest {...latest} />}
          {!empty && <FollowUps starters={next} />}
          <AiFix />
          <DrivingBar />
          <Composer ref={box} big={empty} />
          <p className="chat-rules">
            <AiWith />
            Rig can be wrong, so check what it says. Nothing changes without your yes, and each card says whether it can be undone. See them all in <a href="#changes">Changes</a>.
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

/** How far from the foot of the thread the person has to have scrolled before Jump to the newest shows. */
const AWAY_PX = 240;

type Latest = { away: boolean; unread: boolean; jump: (byKeys: boolean) => void };

/**
 * Keeps the newest message in view while Rig answers, unless the person has scrolled up to read. Then `away` is set,
 * `unread` once Rig has written more below them, and `jump` takes them back down and follows again. `area` is the
 * conversation's own scroller beside a page; null is the window. `composer` takes the keyboard after a jump.
 */
function useStickToBottom(chat: ChatMessage[], answering: boolean, area: RefObject<HTMLElement> | null, composer: RefObject<HTMLTextAreaElement>): Latest {
  const stick = useRef(true);
  const seen = useRef(0);
  const room = useRef<[HTMLElement, number] | null>(null);
  // The question last brought up under the bar: each question is brought up once, so going back down stays down.
  const pinned = useRef<HTMLElement | null>(null);
  // Set while the view glides down after the button: the scrolls on the way aren't the person scrolling.
  const gliding = useRef(0);
  // How tall the conversation was last time: when it grows while the person reads further up, Rig wrote more below.
  const tall = useRef(0);
  const [away, setAway] = useState(false);
  const [unread, setUnread] = useState(false);
  const scroller = () => area?.current ?? document.scrollingElement ?? document.documentElement;
  const below = () => { const el = scroller(); return el.scrollHeight - el.scrollTop - el.clientHeight; };
  const lastQuestion = () => [...(area?.current ?? document).querySelectorAll<HTMLElement>(".thread .msg.you")].pop();
  useEffect(() => {
    const on = () => {
      const b = below();
      if (gliding.current && b >= 140) return;
      stick.current = b < 140;
      setAway(b > AWAY_PX);
      if (b < 140) setUnread(false);
    };
    const from: HTMLElement | Window = area?.current ?? window;
    from.addEventListener("scroll", on, { passive: true });
    return () => from.removeEventListener("scroll", on);
  }, [area]); // eslint-disable-line react-hooks/exhaustive-deps
  const last = chat[chat.length - 1];
  useLayoutEffect(() => {
    if (chat.length > seen.current) stick.current = true;
    seen.current = chat.length;
    if (!chat.length) return;
    const el = scroller();
    const grew = el.scrollHeight > tall.current;
    tall.current = el.scrollHeight;
    // Rig went on writing while the person reads further up: the button says there's more below. An answer growing
    // under the person, read from its question or after they scrolled up, can leave the newest words out of sight
    // without a scroll: the button shows then too. The dot goes by what grew, since the last words and the sources can
    // land with the end of the answer.
    if (!stick.current) { const b = below(); setAway(b > AWAY_PX); if (grew && b > AWAY_PX) setUnread(true); return; }
    // An answer taller than the space under the bar, like a change card, is read from its start: the question stays
    // just under the bar, and the view stops following, so what the change does is on screen before its buttons.
    const you = lastQuestion();
    if (you) {
      const gap = below();
      // The question's margin is read once a question, not on every word of the answer.
      if (room.current?.[0] !== you) room.current = [you, parseFloat(getComputedStyle(you).scrollMarginTop) || 0];
      const [, margin] = room.current;
      const top = you.getBoundingClientRect().top - (area?.current ? el.getBoundingClientRect().top : 0);
      if (pinned.current !== you && top - gap < margin) {
        pinned.current = you;
        // Set directly in a box: scrollIntoView would move the window under it too.
        if (area?.current) el.scrollTop += top - margin;
        else you.scrollIntoView({ block: "start" });
        stick.current = false;
        return;
      }
    }
    el.scrollTop = el.scrollHeight;
  }, [chat.length, last?.text, last?.activity?.length, last?.steps, last?.sources, last?.proposal, last?.script, last?.restart, answering]);
  const jump = (byKeys: boolean) => {
    stick.current = true;
    // Going down is the person's choice: the question isn't brought back up under them after it.
    pinned.current = lastQuestion() ?? null;
    setUnread(false);
    const el = scroller();
    const glide = !reducedMotion();
    window.clearTimeout(gliding.current);
    if (glide) gliding.current = window.setTimeout(() => { gliding.current = 0; }, 900);
    el.scrollTo({ top: el.scrollHeight, behavior: glide ? "smooth" : "auto" });
    // The button hides once the view is down: someone on the keyboard carries on in the message box.
    if (byKeys) composer.current?.focus({ preventScroll: true });
  };
  return { away, unread, jump };
}

/**
 * One message. While Rig writes, only the message being written is a new object, so the ones above it, change cards
 * and all, aren't drawn again for every word.
 */
const Message = memo(function Message({ m, last, fresh, board, chatId, shown }: { m: ChatMessage; last: boolean; fresh: boolean; board: BoardLinks | null; chatId: string | null; shown: ReadonlySet<string> }) {
  const inUnit = useTempText();
  const isNew = fresh ? " is-new" : "";
  // Who said it, for a screen reader: the bubble's place and color say it on screen.
  if (m.from === "you") {
    const about = cleanAskContext(m.context).filter((c) => c.label);
    const files = cleanAttachments(m.attachments);
    return (
      <>
        <span className="sr-only">You asked:</span>
        <div className={`msg you${isNew}${files.length ? " has-files" : ""}`}>
          {about.length > 0 && <ul className="msg-about" aria-label="About">{about.map((c, i) => <li key={i} className="about-chip">{inUnit(c.label)}</li>)}</ul>}
          {files.length > 0 && <AttachmentChips files={files} label="You attached" />}
          {m.text.trim() && <div className="bubble">{m.text}</div>}
        </div>
      </>
    );
  }
  const text = inUnit(m.text);
  // The restart into firmware setup sits at the step done there when steps before it come first (a backup, an install USB), so it isn't pressed too soon.
  const at = m.firmwareSetup && m.firmwareStep && m.steps && m.firmwareStep <= m.steps.length ? m.firmwareStep : undefined;
  const done = !m.pending && !m.error && !!text.trim();
  // Words fade in only in an answer watched arriving: one already under way when Ask opens shows as it stands.
  return (
    <div className={`msg claude${m.error ? " error" : ""}${last ? " is-last" : ""}${isNew}`}>
      <span className="sr-only">Rig said:</span>
      <div className="body">
        {/* Words that are only spaces don't count as written yet: Thinking's clock and steps carry on. */}
        <Activity id={m.id} steps={m.activity} live={!!m.pending} written={text.trim() ? m.text.length : 0} worked={m.worked} />
        {text.trim() ? <Answer text={text} board={board} live={m.pending && fresh} /> : m.pending && !m.activity?.length ? <Thinking id={m.id} /> : null}
        {m.steps && <ol className="steps">{m.steps.map((s, i) => <li key={s}>{inUnit(s)}{at === i + 1 && <FirmwareRestart m={m} step={at} />}</li>)}</ol>}
        {m.links && <StepLinks links={m.links} />}
        {m.steps && m.firmwareSetup && !at && <FirmwareRestart m={m} />}
        {m.steps && m.systemRestore && <SystemRestoreOpen />}
        {m.steps && m.shareReport && <ShareReportOffer />}
        {m.sources && <Sources sources={m.sources} />}
        {done && <div className="msg-acts"><CopyButton icon text={copyText(text, m.steps?.map(inUnit), m.links && makerLinks(m.links))} what="Rig's answer" className="btn ghost sm msg-copy" /></div>}
        {cleanAdminReads(m.adminReads).map((a) => <AdminReadCard key={a.id} a={a} live={!!m.pending} />)}
        {m.proposal && <ProposalCard p={m.proposal} />}
        {m.proposal && !m.pending && <><CheckBackCards p={m.proposal} skip={shown} /><CheckBack p={m.proposal} chatId={chatId} /></>}
        {m.watch && <WatchCard m={m} />}
        {m.plan && <PlanCard m={m as ChatMessage & { plan: NonNullable<ChatMessage["plan"]> }} />}
        {m.recording && <RecordingCard request={m.recording} />}
        {m.test && <TestCard req={m.test} />}
        {m.probe && <ProbeNote m={m} />}
        {m.script && <ScriptCard m={m} />}
        {m.error && !m.pending && last && <Retry id={m.id} />}
      </div>
    </div>
  );
});

/**
 * The makers' pages and files an answer's steps use, as buttons that open in the browser. Each address is checked again
 * here against Rig's own list of makers' sites, so a stored answer can never show a link to anywhere else.
 */
function StepLinks({ links }: { links: NonNullable<ChatMessage["links"]> }) {
  const safe = makerLinks(links);
  if (!safe.length) return null;
  return (
    <ul className="step-links" aria-label="Links">
      {safe.map((l) => (
        <li key={l.url}>
          <a className="btn ghost sm" href={l.url} target="_blank" rel="noreferrer" title={l.url}>{l.label}<OpensOutside /></a>
          <span className="faint">{makerUrl(l.url)!.host}</span>
        </li>
      ))}
    </ul>
  );
}

/** What Copy under an answer copies: its words as they read, then its numbered steps, then its links with their addresses. */
function copyText(text: string, steps?: string[], links?: MakerLink[]): string {
  const parts = [plainAnswer(text)];
  if (steps?.length) parts.push(steps.map((s, i) => `${i + 1}. ${s}`).join("\n"));
  if (links?.length) parts.push(links.map((l) => `${l.label}: ${l.url}`).join("\n"));
  return parts.join("\n\n");
}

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

/**
 * A round button over the message box once the person has scrolled up from the newest message, with a dot when Rig has
 * written more down there. It stays in the page while hidden, so it can ease in and out.
 */
function JumpToLatest({ away, unread, jump }: Latest) {
  return (
    <button type="button" className={`chat-jump${away ? " is-shown" : ""}${unread ? " has-new" : ""}`}
      onClick={(e) => { if (e.detail) e.currentTarget.blur(); jump(e.detail === 0); }}
      aria-hidden={!away} tabIndex={away ? 0 : -1} aria-label={unread ? "Go to the newest message, Rig wrote more" : "Go to the newest message"}>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 3v10M3.5 8.5 8 13l4.5-4.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>
  );
}
