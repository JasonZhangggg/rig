import { forwardRef, useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react";
import { ATTACH_ACCEPT, ATTACH_LIMITS, type Attachment } from "@rig/core";
import { useActions, useData, useStillPC } from "../../state";
import { useAi } from "../../ai/store";
import { ModePicker } from "./ModePicker";
import { AttachmentChips } from "./AttachmentChips";
import { readAttachment } from "./attach";

const MAX = 220;

/**
 * The message box. Enter sends, Shift and Enter starts a new line. A picture or file pasted, dropped on it or picked with
 * the paper clip rides on the question as a chip; Rig reads each one once, here, as it's attached.
 */
export const Composer = forwardRef<HTMLTextAreaElement, { big?: boolean }>(function Composer({ big }, outer) {
  const { ask, stopAnswer } = useActions();
  const pc = useStillPC();
  const data = useData("answering");
  const [q, setQ] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [reading, setReading] = useState(0);
  const [problem, setProblem] = useState("");
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const own = useRef<HTMLTextAreaElement | null>(null);
  const answering = data.answering;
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
  }, [q, answering, big]);

  /** Reads what was handed over, in order, up to the most a question takes; what Rig can't take says why. */
  const take = async (list: File[]) => {
    if (!list.length) return;
    setProblem("");
    const room = ATTACH_LIMITS.perMessage - files.length;
    if (room <= 0) { setProblem(`A question takes up to ${ATTACH_LIMITS.perMessage} pictures or files.`); return; }
    if (list.length > room) setProblem(`A question takes up to ${ATTACH_LIMITS.perMessage} pictures or files, so Rig took the first ${room}.`);
    setReading((n) => n + 1);
    try {
      for (const f of list.slice(0, room)) {
        const got = await readAttachment(f);
        if (typeof got === "string") setProblem(got);
        else setFiles((was) => (was.length < ATTACH_LIMITS.perMessage ? [...was, got] : was));
      }
    } finally {
      setReading((n) => n - 1);
      own.current?.focus({ preventScroll: true });
    }
  };
  const ready = !!q.trim() || files.length > 0;
  const send = () => {
    if (answering || reading || !ready) return;
    // While Rig's AI can't answer, the question stays in the box for once it can, pictures and files with it.
    if (blocked && files.length) { ask(q, { attachments: files }); own.current?.focus({ preventScroll: true }); return; }
    ask(q, files.length ? { attachments: files } : undefined);
    // Either way the box keeps the keyboard, so the next question can be typed straight away.
    if (!blocked) { setQ(""); setFiles([]); setProblem(""); }
    own.current?.focus({ preventScroll: true });
  };
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = [...(e.clipboardData?.files ?? [])];
    if (!pasted.length) return;
    // A picture copied from a page can come with its words too: then the words paste as usual and the picture rides along.
    if (!e.clipboardData.getData("text/plain")) e.preventDefault();
    void take(pasted);
  };
  const dragging = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes("Files");
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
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
  return (
    <form className={`chat-composer${big ? " big" : ""}${files.length || reading || problem ? " has-files" : ""}${over ? " is-over" : ""}`} onSubmit={(e) => { e.preventDefault(); send(); }}
      onMouseDown={(e) => { if (onBox(e)) e.preventDefault(); }}
      onClick={(e) => { if (onBox(e)) own.current?.focus({ preventScroll: true }); }}
      onDragOver={(e) => { if (!dragging(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; setOver(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(e) => { if (!dragging(e)) return; e.preventDefault(); setOver(false); void take([...e.dataTransfer.files]); }}>
      {(files.length > 0 || reading > 0 || problem) && (
        <div className="composer-files">
          <AttachmentChips files={files} label="Attached to your question" onRemove={(i) => { setFiles((was) => was.filter((_, n) => n !== i)); setProblem(""); own.current?.focus({ preventScroll: true }); }} />
          {reading > 0 && <p className="faint attach-reading" aria-live="polite">Reading…</p>}
          {problem && <p className="attach-problem" role="alert">{problem}</p>}
        </div>
      )}
      <button type="button" className="chat-attach" aria-label="Attach a picture or file" title="Attach a picture or file: a screenshot, a photo of the screen, a log"
        disabled={files.length >= ATTACH_LIMITS.perMessage} onClick={() => picker.current?.click()}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M14.5 9.5l-5.3 5.3a3.2 3.2 0 0 1-4.5-4.5l6-6a2.2 2.2 0 0 1 3.1 3.1l-5.9 5.9a1.1 1.1 0 0 1-1.6-1.6l5.3-5.3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <input ref={picker} type="file" multiple hidden accept={ATTACH_ACCEPT} aria-hidden="true" tabIndex={-1} data-testid="attach-input"
        onChange={(e) => { const list = [...(e.target.files ?? [])]; e.target.value = ""; void take(list); }} />
      <textarea
        id="ask-chat"
        ref={(el) => { own.current = el; if (typeof outer === "function") outer(el); else if (outer) outer.current = el; }}
        rows={1}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={onKey}
        onPaste={onPaste}
        placeholder={answering ? "Rig is answering. Type your next question, or press Stop." : files.length ? "Ask about it, or just send" : `Ask about ${pc.name}`}
        aria-label="Message"
      />
      <ModePicker />
      {answering ? (
        // While Rig answers, the same place stops it: what's written so far stays, and the box keeps the keyboard.
        <button className="chat-send" type="button" aria-label="Stop answering" title="Stop answering (Esc)"
          onClick={() => { stopAnswer(); own.current?.focus({ preventScroll: true }); }}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="6" y="6" width="8" height="8" rx="1.5" fill="currentColor" /></svg>
        </button>
      ) : (
      <button className="chat-send" type="submit" disabled={!ready || reading > 0} aria-label="Send">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16V4M5 9l5-5 5 5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      )}
    </form>
  );
});
