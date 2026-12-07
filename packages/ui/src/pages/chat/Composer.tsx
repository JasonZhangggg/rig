import { forwardRef, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useActions, useData, useStillPC } from "../../state";
import { useAi } from "../../ai/store";

const MAX = 220;

/** The message box. Enter sends, Shift and Enter starts a new line. */
export const Composer = forwardRef<HTMLTextAreaElement, { big?: boolean }>(function Composer({ big }, outer) {
  // TODO(state.tsx): `stopAnswer` joins Actions; until it does there is no Stop, and the button stays the spinner.
  const { ask, stopAnswer } = useActions() as ReturnType<typeof useActions> & { stopAnswer?: () => void };
  const pc = useStillPC();
  const data = useData("answering");
  const [q, setQ] = useState("");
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

  const send = () => {
    if (answering || !q.trim()) return;
    ask(q);
    // While Rig's AI can't answer, the question stays in the box for once it can. Either way the box keeps the
    // keyboard, so the next question can be typed straight away.
    if (!blocked) setQ("");
    own.current?.focus({ preventScroll: true });
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
  };

  // The box is bigger than the text field inside it: a tap anywhere on it, padding included, goes to the field.
  const onBox = (e: { target: EventTarget; currentTarget: EventTarget }) => e.target === e.currentTarget;
  return (
    <form className={`chat-composer${big ? " big" : ""}`} onSubmit={(e) => { e.preventDefault(); send(); }}
      onMouseDown={(e) => { if (onBox(e)) e.preventDefault(); }}
      onClick={(e) => { if (onBox(e)) own.current?.focus({ preventScroll: true }); }}>
      <textarea
        id="ask-chat"
        ref={(el) => { own.current = el; if (typeof outer === "function") outer(el); else if (outer) outer.current = el; }}
        rows={1}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={onKey}
        placeholder={answering ? (stopAnswer ? "Rig is answering. Type your next question, or press Stop." : "Rig is answering. You can type your next question.") : `Ask about ${pc.name}`}
        aria-label="Message"
      />
      {answering && stopAnswer ? (
        // While Rig answers, the same place stops it: what's written so far stays, and the box keeps the keyboard.
        <button className="chat-send" type="button" aria-label="Stop answering" title="Stop answering"
          onClick={() => { stopAnswer(); own.current?.focus({ preventScroll: true }); }}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="6" y="6" width="8" height="8" rx="1.5" fill="currentColor" /></svg>
        </button>
      ) : (
      <button className="chat-send" type="submit" disabled={answering || !q.trim()} aria-label={answering ? "Rig is answering" : "Send"}>
        {answering
          ? <span className="chat-spin" aria-hidden="true" />
          : <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16V4M5 9l5-5 5 5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>}
      </button>
      )}
    </form>
  );
});
