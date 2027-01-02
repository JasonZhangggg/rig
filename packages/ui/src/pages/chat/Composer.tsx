import { forwardRef, useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { ATTACH_ACCEPT, ATTACH_LIMITS, attachKind, neitherWords, PASTE_CHARS, pastedText, readsItself, shortName, type Attachment } from "@rig/core";
import { chatKey, useActions, useAppSelector, useMachineWord, useStillPC, useUI } from "../../state";
import { useAi } from "../../ai/store";
import { usePhone } from "../../components/Sidebar";
import { ModePicker } from "./ModePicker";
import { AttachmentChips } from "./AttachmentChips";
import { readAttachment } from "./attach";
import { pageAbout } from "./aboutPage";

const MAX = 220;
/** The box's words on one line are this tall at most, in px. */
const ONE_LINE = 44;

const CRASHES = "What do this PC's crash dumps and event logs say went wrong?";

const Cross = () => <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>;

/**
 * The message box. Enter sends, Shift and Enter starts a new line, and Up in an empty box brings back the last question.
 * A picture or file pasted, dropped anywhere on Ask or picked with the paper clip rides on the question as a chip; Rig
 * reads each one once, here, as it's attached. What's typed stays with its chat while the person looks at something else.
 */
export const Composer = forwardRef<HTMLTextAreaElement, { big?: boolean; /** Beside a page, where a PC's name would be cut off. */ narrow?: boolean }>(function Composer({ big, narrow }, outer) {
  const { ask, askNext, takeNext, stopAnswer, drafts, set } = useActions();
  const pc = useStillPC();
  const word = useMachineWord();
  const ui = useUI();
  const phone = usePhone();
  // Only what the box needs of the chat, so an answer's words coming in don't draw it again.
  const data = useAppSelector(({ data: d }) => ({
    answering: d.answering, next: d.next, chat: chatKey(d), here: d.chat.some((m) => m.pending), failed: !!d.chat[d.chat.length - 1]?.error,
    asked: [...d.chat].reverse().find((m) => m.from === "you" && !m.report && m.text.trim())?.text,
  }));
  const chat = data.chat;
  const kept = `${pc.id}|${chat}`;
  const [q, setQ] = useState(() => drafts.get(kept)?.q ?? "");
  const [files, setFiles] = useState<Attachment[]>(() => drafts.get(kept)?.files ?? []);
  const [reading, setReading] = useState(0);
  const [problem, setProblem] = useState("");
  /** A crash dump or event log was handed over: Rig reads this PC's own, so it offers to. */
  const [crash, setCrash] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const own = useRef<HTMLTextAreaElement | null>(null);
  const [tall, setTall] = useState(false);
  // The answer under way is in this chat, not in one the person left.
  const answering = data.answering && data.here;
  const waiting = data.next?.chat === chat ? data.next : null;
  const about = pageAbout(ui, pc, word);

  // Another chat on screen has a message box of its own. A new chat takes along what was typed before it.
  const keptAt = useRef(kept);
  useLayoutEffect(() => {
    if (keptAt.current === kept) return;
    const was = keptAt.current;
    keptAt.current = kept;
    const samePC = was.startsWith(`${pc.id}|`);
    if (samePC && chat === "new" && (q || files.length)) { drafts.delete(was); return; }
    // The first question gave this chat its key: the box stays as it is.
    if (samePC && was === `${pc.id}|new` && data.here) { drafts.delete(was); return; }
    const to = drafts.get(kept);
    setQ(to?.q ?? "");
    setFiles(to?.files ?? []);
    setProblem("");
    setCrash("");
  }, [kept]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (keptAt.current !== kept) return;
    if (q || files.length) drafts.set(kept, { q, files }); else drafts.delete(kept);
  }, [kept, q, files, drafts]);
  // A question that waited for an answer that failed comes back here, since it would only fail too. So does one whose
  // answer the person stopped: they decide when Rig goes on.
  useEffect(() => { if (waiting && (waiting.held || (!data.answering && data.failed))) back(); }, [waiting, data.answering, data.failed]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Puts the waiting question back in the box, before anything typed since. */
  const back = () => {
    if (!waiting) return;
    setQ((now) => [waiting.q, now].filter((t) => t.trim()).join("\n"));
    setFiles((now) => [...(waiting.attachments ?? []), ...now].slice(0, ATTACH_LIMITS.perMessage));
    takeNext();
    own.current?.focus({ preventScroll: true });
  };
  // A question Rig's AI couldn't take yet comes back to the box, ready to send once it's set up.
  const { store, state } = useAi();
  const blocked = !!store?.askBlock(state);
  // Once it has gone out by itself, it leaves the box.
  const shownHeld = useRef<string | null>(null);
  useEffect(() => {
    if (state.held == null) {
      const was = shownHeld.current;
      shownHeld.current = null;
      if (was != null) setQ((q) => (q === was ? "" : q));
      return;
    }
    // Words the person typed themselves stay: a starter pressed meanwhile waits behind them, not in their place.
    const typed = own.current?.value ?? "";
    if (!typed.trim() || typed === shownHeld.current || typed === state.held) {
      shownHeld.current = state.held;
      setQ(state.held);
    }
    own.current?.focus({ preventScroll: true });
  }, [state.held]);

  useLayoutEffect(() => {
    const t = own.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${Math.min(t.scrollHeight, MAX)}px`;
    t.style.overflowY = t.scrollHeight > MAX ? "auto" : "hidden";
    // Once the words need a second line the buttons go under them, and stay there until the box is empty again.
    if (!q) setTall(false);
    else if (q.includes("\n") || t.scrollHeight > ONE_LINE) setTall(true);
  }, [q, answering, big, tall]);

  /** Reads what was handed over, in order, up to the most a question takes; what Rig can't take says why. */
  const take = async (list: File[]) => {
    if (!list.length) return;
    setProblem("");
    setCrash("");
    const room = ATTACH_LIMITS.perMessage - files.length;
    if (room <= 0) { setProblem(`A question takes up to ${ATTACH_LIMITS.perMessage} pictures or files.`); return; }
    if (list.length > room) setProblem(`A question takes up to ${ATTACH_LIMITS.perMessage} pictures or files, so Rig took the first ${room}.`);
    setReading((n) => n + 1);
    try {
      const asked = list.slice(0, room);
      const dump = asked.find((f) => readsItself(f.name));
      if (dump) setCrash(shortName(dump.name));
      const neither = asked.filter((f) => f !== dump && !readsItself(f.name) && !attachKind(f.name, f.type));
      const problems = neither.length ? [neitherWords(neither.map((f) => f.name))] : [];
      for (const f of asked) {
        if (neither.includes(f) || readsItself(f.name)) continue;
        const got = await readAttachment(f);
        if (typeof got === "string") problems.push(got);
        else setFiles((was) => (was.length < ATTACH_LIMITS.perMessage ? [...was, got] : was));
      }
      if (problems.length) setProblem(problems.join(" "));
    } finally {
      setReading((n) => n - 1);
      own.current?.focus({ preventScroll: true });
    }
  };
  const ready = !!q.trim() || files.length > 0;
  const send = () => {
    if (reading || !ready) return;
    const rides = { ...(about ? { about: [about.about] } : {}), ...(files.length ? { attachments: files } : {}) };
    if (data.answering) {
      if (waiting) return;
      askNext(q, rides);
      if (about) set({ askAboutDone: about.key });
      empty();
      return;
    }
    // While Rig's AI can't answer, the question stays in the box for once it can, pictures and files with it.
    if (blocked && files.length) { ask(q, rides); own.current?.focus({ preventScroll: true }); return; }
    ask(q, rides);
    if (about && !blocked) set({ askAboutDone: about.key });
    // Either way the box keeps the keyboard, so the next question can be typed straight away.
    if (!blocked) empty();
    own.current?.focus({ preventScroll: true });
  };
  const empty = () => { setQ(""); setFiles([]); setProblem(""); setCrash(""); };
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = [...(e.clipboardData?.files ?? [])];
    if (!pasted.length) {
      // A long paste, like a log, goes along as a file: Rig keeps its end, and the question stays readable.
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (text.length < PASTE_CHARS || files.length >= ATTACH_LIMITS.perMessage) return;
      e.preventDefault();
      setProblem("");
      setFiles((was) => [...was, pastedText(text)]);
      return;
    }
    // A picture copied from a page can come with its words too: then the words paste as usual and the picture rides along.
    if (!e.clipboardData.getData("text/plain")) e.preventDefault();
    void take(pasted);
  };
  // A file can be dropped anywhere on Ask, not only on the box.
  const taking = useRef(take);
  taking.current = take;
  useEffect(() => {
    const page = own.current?.closest<HTMLElement>(".chat-page");
    if (!page) return;
    const files = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes("Files");
    const over = (on: boolean) => page.classList.toggle("is-over", on);
    const onOver = (e: DragEvent) => { if (!files(e)) return; e.preventDefault(); e.dataTransfer!.dropEffect = "copy"; over(true); };
    const onLeave = (e: DragEvent) => { if (!page.contains(e.relatedTarget as Node | null)) over(false); };
    const onDrop = (e: DragEvent) => { if (!files(e)) return; e.preventDefault(); over(false); void taking.current([...e.dataTransfer!.files]); };
    page.addEventListener("dragover", onOver);
    page.addEventListener("dragleave", onLeave);
    page.addEventListener("drop", onDrop);
    return () => { over(false); page.removeEventListener("dragover", onOver); page.removeEventListener("dragleave", onLeave); page.removeEventListener("drop", onDrop); };
  }, []);
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
    if (e.key === "ArrowUp" && !q && !e.nativeEvent.isComposing) {
      if (data.asked) { e.preventDefault(); setQ(data.asked); }
    }
    // Escape stops Rig, as Stop does. Heard here first, so Ask beside a page stays open: the next Escape closes it.
    if (e.key === "Escape" && answering && !e.defaultPrevented && !e.nativeEvent.isComposing) { e.preventDefault(); stopAnswer(); }
  };
  // With the keyboard on nothing in particular, Escape stops Rig too, unless a dialog or menu is open to take it.
  useEffect(() => {
    if (!answering) return;
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || (e.target !== document.body && e.target !== document.documentElement)) return;
      // Ask itself is a dialog on a phone: that one doesn't count.
      if ([...document.querySelectorAll('[aria-modal="true"]')].some((d) => !d.contains(own.current))) return;
      e.preventDefault();
      stopAnswer();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [answering, stopAnswer]);

  // The box is bigger than the text field inside it: a tap anywhere on it, padding included, goes to the field.
  const onBox = (e: { target: EventTarget; currentTarget: EventTarget }) => e.target === e.currentTarget;
  const top = files.length > 0 || reading > 0 || !!problem || !!crash || !!about;
  return (
    <>
    {waiting && (
      <div className="next-up">
        <p><span className="faint">Sends when this answer is done</span><span className="next-q">{waiting.q || shortName(waiting.attachments?.[0]?.name ?? "")}</span></p>
        <button type="button" className="attach-x" aria-label="Don't send it yet" title="Put it back in the box" onClick={back}><Cross /></button>
      </div>
    )}
    <form className={`chat-composer${big ? " big" : tall || files.length ? "" : " slim"}`} onSubmit={(e) => { e.preventDefault(); send(); }}
      onMouseDown={(e) => { if (onBox(e)) e.preventDefault(); }}
      // Reached with Tab, the box shows the same ring as every other control; a click only deepens its edge.
      onKeyUp={(e) => { if (e.key === "Tab") e.currentTarget.dataset.keys = ""; }}
      onPointerDown={(e) => { delete e.currentTarget.dataset.keys; }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) delete e.currentTarget.dataset.keys; }}
      onClick={(e) => { if (onBox(e)) own.current?.focus({ preventScroll: true }); }}>
      {top && (
        <div className="composer-files">
          {about && (
            <p className="about-page">
              <span className="about-chip">About {about.about.label}</span>
              <button type="button" className="attach-x" aria-label={`Don't ask about ${about.about.label}`} title="Leave it out" onClick={() => { set({ askAboutDone: about.key }); own.current?.focus({ preventScroll: true }); }}><Cross /></button>
            </p>
          )}
          <AttachmentChips files={files} label="Attached to your question" onRemove={(i) => { setFiles((was) => was.filter((_, n) => n !== i)); setProblem(""); own.current?.focus({ preventScroll: true }); }} />
          {reading > 0 && <p className="faint attach-reading" aria-live="polite">Reading…</p>}
          {crash && <p className="attach-crash" role="status">Rig reads this {word}'s crashes itself, so it doesn't need {crash}. <button type="button" className="web-link" disabled={data.answering} onClick={() => { setCrash(""); ask(CRASHES); }}>Ask about them</button></p>}
          {problem && <p className="attach-problem" role="alert">{problem}</p>}
        </div>
      )}
      <textarea
        id="ask-chat"
        ref={(el) => { own.current = el; if (typeof outer === "function") outer(el); else if (outer) outer.current = el; }}
        rows={1}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={onKey}
        onPaste={onPaste}
        placeholder={data.answering ? (waiting ? "One is waiting" : "Next question") : files.length ? "Ask about it, or just send" : !big && (narrow || phone) ? "Ask Rig" : `Ask about ${pc.name}`}
        aria-label="Message"
      />
      <button type="button" className="chat-attach" aria-label="Attach a picture or file" title="Attach a picture or file: a screenshot, a photo of the screen, a log"
        disabled={files.length >= ATTACH_LIMITS.perMessage} onClick={() => picker.current?.click()}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M14.5 9.5l-5.3 5.3a3.2 3.2 0 0 1-4.5-4.5l6-6a2.2 2.2 0 0 1 3.1 3.1l-5.9 5.9a1.1 1.1 0 0 1-1.6-1.6l5.3-5.3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <input ref={picker} type="file" multiple hidden accept={ATTACH_ACCEPT} aria-hidden="true" tabIndex={-1} data-testid="attach-input"
        onChange={(e) => { const list = [...(e.target.files ?? [])]; e.target.value = ""; void take(list); }} />
      <ModePicker />
      {answering ? (
        // While Rig answers, the same place stops it: what's written so far stays, and the box keeps the keyboard.
        <button className="chat-send" type="button" aria-label="Stop answering" title="Stop answering (Esc)"
          onClick={() => { stopAnswer(); own.current?.focus({ preventScroll: true }); }}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="6" y="6" width="8" height="8" rx="1.5" fill="currentColor" /></svg>
        </button>
      ) : (
      <button className="chat-send" type="submit" disabled={!ready || reading > 0 || (data.answering && !!waiting)} aria-label="Send">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16V4M5 9l5-5 5 5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      )}
    </form>
    </>
  );
});
