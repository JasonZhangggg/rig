import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { CHAT_TURNS, chatTitle, cleanAdminReads, cleanAskContext, cleanAttachments, cleanVisuals, makerLinks, makerUrl, type Attachment, type ChatMessage, type MakerLink } from "@rig/core";
import { chatKey, useActions, useAppSelector, useData, useStillPC, useTempText, useTempUnit, useUI } from "../state";
import { dateText } from "../dateText";
import { RecordingCard } from "./logs/RecordingCard";
import { TestCard } from "./chat/TestCard";
import { ChatBar } from "./chat/ChatBar";
import { FirmwareRestart } from "./chat/FirmwareRestart";
import { SystemRestoreOpen } from "./chat/SystemRestoreOpen";
import { ShareReportOffer } from "./chat/ShareReportOffer";
import { ProbeNote, ScriptCard } from "./chat/ScriptCard";
import { Composer } from "./chat/Composer";
import { StarterGrid, useStarters } from "./chat/starters";
import { PastChats, Pencil, RecentChats } from "./chat/PastChats";
import { ErrorWords, ReadCtx } from "./chat/links";
import { Sources } from "./chat/Sources";
import { Line, pagesOf, plainAnswer } from "./chat/Answer";
import { AnswerFlow, copyFlow } from "./chat/visuals/AnswerFlow";
import { CopyButton } from "../components/Copy";
import { useBoardLinks, type BoardLinks } from "./board/boardStage";
import { Activity, Thinking } from "./chat/Activity";
import { ProposalCard, toComposer } from "./chat/ProposalCard";
import { AttachmentChips } from "./chat/AttachmentChips";
import { AdminReadCard } from "./chat/AdminReadCard";
import { CheckBack, CheckBackCards, WatchCard } from "./chat/WatchCard";
import { PlanCard } from "./chat/PlanCard";
import { ReportLine } from "./chat/ReportLine";
import { AskInClaude } from "./chat/AskInClaude";
import { AiFix } from "./chat/AiFix";
import { AiWith } from "../ai/AiNeeded";
import { pageZoom, reducedMotion } from "../appearance";
import { useAi } from "../ai/store";
import { useScrollFade } from "../components/scrollFade";
import { ComputerCards, DrivingBar } from "./chat/PermissionCard";
import { OpensOutside } from "../manuals/ManualOutline";

/** Ask, as its own page or, with `panel`, beside another page (components/AskPanel.tsx). Both show the same chat. */
export function Chat({ panel = false }: { panel?: boolean }) {
  const { chat, chatId } = useData("chat", "chatId");
  const { reading } = useUI();
  const mcp = useAi().state.mode === "mcp";
  // A past chat can be read whichever way Rig's AI runs now.
  return mcp && !(chat.length && reading === chatKey({ chat, chatId })) ? <AskInClaude /> : <AskRig panel={panel} read={mcp} />;
}

/** `read`: a past chat, only to read, since questions go to the person's Claude app now. */
function AskRig({ panel, read }: { panel: boolean; read: boolean }) {
  const { client, clearChat, openChat, set } = useActions();
  const pc = useStillPC();
  const data = useData("answering", "chat", "chatId", "chats", "chatsRead", "away", "answered");
  const starters = useStarters();
  const box = useRef<HTMLTextAreaElement>(null);
  const empty = data.chat.length === 0;
  // Beside a page the conversation scrolls in its own box; on the Ask page, the window does.
  const scroller = useRef<HTMLDivElement>(null);
  const latest = useStickToBottom(data.chat, data.answering, panel ? scroller : null, box);
  const fade = useScrollFade(scroller);
  const arrived = useArrivals(data.chat);
  const board = useBoardLinks();
  const [past, setPast] = useState(false);
  const chatId = data.chat.find((m) => m.from === "you" && !m.report)?.id;
  const watchIds = data.chat.flatMap((m) => (m.watch ? [m.watch.id] : [])).join(" ");
  const shownWatches = useMemo(() => new Set(watchIds.split(" ").filter(Boolean)), [watchIds]);
  // Leaving a chat Rig is still answering in keeps what it was allowed there: it isn't done.
  const startOver = () => { if (chatId && !data.answering) client.computer?.forget(chatId); clearChat(); box.current?.focus({ preventScroll: true }); if (!panel) window.scrollTo(0, 0); };
  const closePast = useCallback(() => setPast(false), []);
  const openAll = () => setPast(true);
  // When this chat was, over its first message, unless it's from today.
  const began = data.chat[0]?.at ?? (Date.parse(data.chats.find((c) => c.id === data.chatId)?.startedAt ?? "") || undefined);
  const days = useMemo(() => dayLines(data.chat, began), [data.chat, began]);
  // What the AI is sent with the next question: that one and the turns before it.
  const reads = data.chat.length - (CHAT_TURNS - 1);
  const other = data.away ? { title: chatTitle(data.away.chat), words: "Rig is still answering", id: data.away.chatId ?? data.away.chat[0].id } : data.answered && !empty && data.answered.id !== (data.chatId ?? chatId) ? { ...data.answered, words: data.answered.failed ? "Rig couldn't finish answering" : "Rig answered" } : null;
  const [leaving, setLeaving, glide] = useHandOff(empty);
  const leave = (on: boolean) => { if (on) glide(); setLeaving(on); };
  const hasPast = data.chats.length > 0;
  // Beside a page, the page keeps its own title as the one top heading.
  const Title = panel ? "h2" : "h1";
  const Part = panel ? "h3" : "h2";
  return (
    <div className={`page chat-page${empty ? " is-empty" : ""}${leaving ? " is-leaving" : ""}`}>
      <ChatBar onNew={startOver} onPast={openAll} panel={panel} listed={empty} />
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
              {data.chat.map((m, i) => (
                <Fragment key={m.id}>
                  {days.get(m.id) && <p className="chat-line"><span>{days.get(m.id)}</span></p>}
                  {reads > 0 && i === reads && <p className="chat-line"><span>In a chat this long, Rig reads only from here down</span></p>}
                  <Message m={m} last={i === data.chat.length - 1} fresh={arrived.has(m.id)} board={board} chatId={data.chatId ?? data.chat[0]?.id ?? null} shown={shownWatches} />
                </Fragment>
              ))}
              <ComputerCards chat={chatId ?? ""} />
            </div>
          </>
        )}
        <div className="chat-dock">
          {!empty && <JumpToLatest {...latest} />}
          <AiFix />
          <DrivingBar />
          {other && (
            <p className="other-chat" role="status">
              <span>{other.words} “{other.title}”.</span>
              <button type="button" className="f-link" onClick={() => void openChat(other.id)}>Open it</button>
            </p>
          )}
          {read ? (
            <p className="other-chat">
              <span>Rig's AI runs in your Claude app now, so this chat is only to read.</span>
              <button type="button" className="f-link" onClick={() => set({ reading: null })}>Ask in Claude</button>
            </p>
          ) : <Composer ref={box} big={empty} narrow={panel} />}
        </div>
        {empty && data.chatsRead && (
          <div className="chat-start">
            {hasPast && <StarterGrid brief starters={starters} onLeave={leave} />}
            <p className="chat-rules">
              <AiWith />
              Rig can be wrong, so check what it says. Nothing changes without your yes.
              {!client.caps.applyChanges && <> Fixes are made from the Rig app on {pc.name}.</>}
            </p>
            {hasPast ? <RecentChats onAll={openAll} /> : <StarterGrid starters={starters} onLeave={leave} />}
          </div>
        )}
        <AnswerStatus chat={data.chat} answering={data.answering} />
      </div>
      {past && <PastChats onClose={closePast} />}
    </div>
  );
}

const dayOf = (t: number) => new Date(t).toDateString();
/** The day over the first message said on it, by message id. A chat all from today needs none. */
function dayLines(chat: ChatMessage[], began?: number): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  const now = Date.now(), today = dayOf(now), yesterday = dayOf(now - 864e5);
  let was = today;
  chat.forEach((m, i) => {
    const t = m.at ?? (i ? undefined : began);
    if (!t || dayOf(t) === was) return;
    was = dayOf(t);
    out.set(m.id, was === today ? "Today" : was === yesterday ? "Yesterday" : dateText(t, { weekday: "long", month: "short", day: "numeric", ...(new Date(t).getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }) }));
  });
  return out;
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
    el.animate([{ transform: `translateY(${(was - el.getBoundingClientRect().top) / pageZoom()}px)` }, { transform: "none" }], { duration: 320, easing: "cubic-bezier(0.32, 0.72, 0, 1)" });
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
  // The question, or a card's result sent back, last brought up under the bar: each question is brought up once, so going back down stays down.
  const pinned = useRef<HTMLElement | null>(null);
  // Set while the view glides down after the button: the scrolls on the way aren't the person scrolling.
  const gliding = useRef(0);
  // How tall the conversation was last time: when it grows while the person reads further up, Rig wrote more below.
  const tall = useRef(0);
  const [away, setAway] = useState(false);
  const [unread, setUnread] = useState(false);
  const scroller = () => area?.current ?? document.scrollingElement ?? document.documentElement;
  const below = () => { const el = scroller(); return el.scrollHeight - el.scrollTop - el.clientHeight; };
  const lastQuestion = () => [...(area?.current ?? document).querySelectorAll<HTMLElement>(".thread .msg.you, .thread .report-line")].pop();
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
    const el = scroller();
    // A card's result goes back by itself: the view follows it only from a card at the foot of the chat, and someone
    // reading or pressing further up stays there.
    const result = seen.current > 0 && last?.pending && !!chat[chat.length - 2]?.report;
    if (chat.length > seen.current) stick.current = !result || (lastQuestion()?.getBoundingClientRect().top ?? 0) < el.clientHeight + AWAY_PX;
    seen.current = chat.length;
    if (!chat.length) return;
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
  }, [chat.length, last?.text, last?.activity?.length, last?.steps, last?.visuals, last?.sources, last?.error, last?.proposal, last?.script, last?.restart, answering]);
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
  const unit = useTempUnit();
  const visuals = useMemo(() => cleanVisuals(m.visuals), [m.visuals]);
  const isNew = fresh ? " is-new" : "";
  // Who said it, for a screen reader: the bubble's place and color say it on screen.
  if (m.report) return <ReportLine text={m.text} fresh={fresh} />;
  if (m.from === "you") {
    const about = cleanAskContext(m.context).filter((c) => c.label);
    const files = cleanAttachments(m.attachments);
    return <Yours m={m} about={about.map((c) => inUnit(c.label))} files={files} isNew={isNew} />;
  }
  const text = inUnit(m.text);
  // The restart into firmware setup sits at the step done there when steps before it come first (a backup, an install USB), so it isn't pressed too soon.
  const at = m.firmwareSetup && m.firmwareStep && m.steps && m.firmwareStep <= m.steps.length ? m.firmwareStep : undefined;
  const done = !m.pending;
  const read = [...(m.sources ?? []).map((x) => x.url), ...(m.links ?? []).map((l) => l.url)];
  const pages = pagesOf(m.sources);
  // Words fade in only in an answer watched arriving: one already under way when Ask opens shows as it stands.
  return (
    <div className={`msg claude${last ? " is-last" : ""}${isNew}`}>
      <span className="sr-only">Rig said:</span>
      <ReadCtx.Provider value={read}>
      <div className="body">
        {/* Words that are only spaces don't count as written yet: Thinking's clock and steps carry on. */}
        <Activity id={m.id} steps={m.activity} live={!!m.pending} written={text.trim() ? m.text.length : 0} worked={m.worked} />
        {text.trim() || visuals.length ? <AnswerFlow text={m.text} visuals={visuals} board={board} pages={pages} live={m.pending && fresh} /> : m.pending && !m.activity?.length ? <Thinking id={m.id} /> : null}
        {m.steps && <ol className="answer-list steps">{m.steps.map((s, i) => <li key={s}><Line text={inUnit(s)} board={board} pages={pages} />{at === i + 1 && <FirmwareRestart m={m} step={at} />}</li>)}</ol>}
        {m.links && <StepLinks links={m.links} />}
        {m.steps && m.firmwareSetup && !at && <FirmwareRestart m={m} />}
        {m.steps && m.systemRestore && <SystemRestoreOpen />}
        {m.steps && m.shareReport && <ShareReportOffer />}
        {m.sources && <Sources sources={m.sources} />}
        {cleanAdminReads(m.adminReads).map((a) => <AdminReadCard key={a.id} a={a} live={!!m.pending} />)}
        {m.proposal && <ProposalCard p={m.proposal} />}
        {m.proposal && !m.pending && <><CheckBackCards p={m.proposal} skip={shown} /><CheckBack p={m.proposal} chatId={chatId} /></>}
        {m.watch && <WatchCard m={m} />}
        {m.plan && <PlanCard m={m as ChatMessage & { plan: NonNullable<ChatMessage["plan"]> }} />}
        {m.recording && <RecordingCard request={m.recording} />}
        {m.test && <TestCard req={m.test} />}
        {m.probe && <ProbeNote m={m} />}
        {m.script && <ScriptCard m={m} />}
        {m.error && done && <p className="msg-failed" role="note"><Warn /><span><ErrorWords text={m.error} /></span></p>}
        {m.stopped && done && <p className="msg-stopped">You stopped this answer.</p>}
        {done && <Acts m={m} last={last} copy={text.trim() || m.steps || visuals.length ? copyText(copyFlow(m.text, visuals, unit), m.steps?.map(inUnit), m.links && makerLinks(m.links)) : null} />}
      </div>
      </ReadCtx.Provider>
    </div>
  );
});

/**
 * The makers' pages and files an answer's steps use, as links that open in the browser. Each address is checked again
 * here against Rig's own list of makers' sites, so a stored answer can never show a link to anywhere else.
 */
function StepLinks({ links }: { links: NonNullable<ChatMessage["links"]> }) {
  const safe = makerLinks(links);
  if (!safe.length) return null;
  return (
    <ul className="step-links" aria-label="Links">
      {safe.map((l) => (
        <li key={l.url}>
          <a className="web-link" href={l.url} target="_blank" rel="noreferrer" title={l.url}>{l.label}<OpensOutside /></a>
          <span className="faint">{makerUrl(l.url)!.host.replace(/^www\./, "")}</span>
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
  const last = chat[chat.length - 1], sent = chat[chat.length - 2];
  useEffect(() => {
    if (was.current === answering) return;
    was.current = answering;
    if (answering) { setSaid(sent?.report ? `${sent.text}. Rig is answering.` : "Rig is answering."); return; }
    if (!last || last.from !== "rig") { setSaid(""); return; }
    setSaid(last.error ? "Rig couldn't answer. Try again is under the message."
      : last.proposal || last.script || last.restart ? "Rig answered and suggests a change. Review it before anything changes."
      : "Rig answered.");
  }, [answering, last, sent]);
  return <p className="sr-only" role="status">{said}</p>;
}

const Warn = () => <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 2.2 14.4 13.4H1.6zM8 6.6v3M8 11.4v.1" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const Again = () => <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const time = (t: number) => dateText(t, { hour: "numeric", minute: "2-digit" });

/** A change on this answer was made: asking again would take its card, and its Undo, off the chat. */
const changed = (m: ChatMessage) => m.proposal?.status === "applied" || !!m.proposal?.changeId || !!m.proposal?.outcomes?.some((o) => o?.apply.outcome === "applied") || (!!m.plan && m.plan.status !== "waiting" && m.plan.status !== "declined") || m.script?.status === "approved";

/** Under an answer: Copy, Try again on the newest, and when it was. A failed or stopped one leads with Try again in words. */
function Acts({ m, last, copy }: { m: ChatMessage; last: boolean; copy: string | null }) {
  const { retry } = useActions();
  const { answering } = useData("answering");
  const again = last && !answering && !changed(m);
  if (!copy && !again) return null;
  // The button goes as the new answer starts, so the keyboard moves to the message box.
  const askAgain = () => { retry(m.id); toComposer(); };
  return (
    <div className="msg-acts">
      {again && (m.error || m.stopped) && <button type="button" className="btn sm" onClick={askAgain}><Again />Try again</button>}
      {copy && <CopyButton icon text={copy} what="Rig's answer" className="btn ghost sm msg-act" />}
      {again && !m.error && !m.stopped && <button type="button" className="btn ghost sm msg-act" aria-label="Try again" title="Try again" onClick={askAgain}><Again /></button>}
      {m.at && <time className="msg-time" dateTime={new Date(m.at).toISOString()}>{time(m.at)}</time>}
    </div>
  );
}

/** A question longer than about this many lines folds, with Show more. */
const FOLD_LINES = 12;
const LINE_CHARS = 70;
const tooLong = (t: string) => t.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / LINE_CHARS)), 0) > FOLD_LINES;

/** What the person asked, with what it was about and what they attached. It can be copied, or changed and sent again. */
function Yours({ m, about, files, isNew }: { m: ChatMessage; about: string[]; files: Attachment[]; isNew: string }) {
  const { resend } = useActions();
  const { answering } = useData("answering");
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const pencil = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const long = tooLong(m.text);
  const editing = draft !== null;
  useEffect(() => { const t = field.current; if (editing && t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }, [editing]);
  const close = () => { setDraft(null); requestAnimationFrame(() => pencil.current?.focus()); };
  const send = () => { if (!draft?.trim() || answering) return; setDraft(null); resend(m.id, draft); toComposer(); };
  const made = useAppSelector((c) => editing && c.data.chat.slice(c.data.chat.findIndex((x) => x.id === m.id) + 1).some(changed), Object.is);
  return (
    <>
      <span className="sr-only">You asked:</span>
      <div className={`msg you${isNew}${files.length ? " has-files" : ""}${editing ? " is-editing" : ""}`}>
        {about.length > 0 && <ul className="msg-about" aria-label="About">{about.map((c, i) => <li key={i} className="about-chip">{c}</li>)}</ul>}
        {files.length > 0 && <AttachmentChips files={files} label="You attached" />}
        {editing ? (
          <form className="you-edit" onSubmit={(e) => { e.preventDefault(); send(); }}
            onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}>
            <textarea ref={field} className="input" value={draft} rows={Math.min(10, Math.max(2, Math.ceil(draft.length / LINE_CHARS)))} onChange={(e) => setDraft(e.target.value)} aria-label="Your question" />
            <p className="faint">{made ? "This replaces what came after it in this chat. Changes already made stay made, in Changes." : "This replaces what came after it in this chat."}</p>
            <button type="button" className="btn sm ghost" onClick={close}>Cancel</button>
            <button type="submit" className="btn sm primary" disabled={!draft.trim() || answering}>Send</button>
          </form>
        ) : (
          <>
            {m.text.trim() && <div className={`bubble${long && !open ? " is-folded" : ""}`}>{m.text}</div>}
            {long && <button type="button" className="f-link you-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Show less" : "Show more"}</button>}
            {m.text.trim() && (
              <div className="msg-acts you-acts">
                {m.at && <time className="msg-time" dateTime={new Date(m.at).toISOString()}>{time(m.at)}</time>}
                <button ref={pencil} type="button" className="btn ghost sm msg-act" aria-label="Change your question" title="Change and send again" disabled={answering} onClick={() => setDraft(m.text)}><Pencil /></button>
                <CopyButton icon text={m.text} what="your question" className="btn ghost sm msg-act" />
              </div>
            )}
          </>
        )}
      </div>
    </>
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
