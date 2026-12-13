import { useEffect, useLayoutEffect, useRef } from "react";
import { useActions, useUI } from "../state";
import { Chat } from "../pages/Chat";
import { useAi } from "../ai/store";
import { isInert, pressedLast, useModal } from "./modal";
import { usePhone } from "./Sidebar";

/**
 * Ask beside the page you're on, so an answer sits next to what it explains. A question asked from any page opens it
 * (`send` in state.tsx). On a wide screen it's a column of its own (styles/shell.css) and the page stays live beside it;
 * on a phone it covers the screen and holds the keyboard until it closes. Escape or Close puts it away and the keyboard
 * back on what opened it. The Ask page is the same chat at full size, so the panel is never shown on it.
 */
export function AskPanel() {
  const ui = useUI();
  // Asked of Claude in the person's own Claude app, there's no answer to show beside the page (the Ask page says how).
  const mcp = useAi().state.mode === "mcp";
  return ui.askPanel && ui.route !== "chat" && !mcp ? <Panel /> : null;
}

function Panel() {
  const { set } = useActions();
  const ui = useUI();
  const phone = usePhone();
  const box = useRef<HTMLElement>(null);
  const back = useRef<HTMLElement | null>(null);
  useModal(box, phone);

  // Each question asked from the page brings the keyboard here, to the message box (a phone's keyboard would cover the
  // answer, so there it's Close), remembering what was pressed to ask.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || el.contains(document.activeElement)) return;
    const at = document.activeElement;
    back.current = at instanceof HTMLElement && at !== document.body ? at : pressedLast();
    (el.querySelector<HTMLElement>(phone ? "button.ask-icon" : "#ask-chat") ?? el).focus({ preventScroll: true });
  }, [ui.asked]); // eslint-disable-line react-hooks/exhaustive-deps

  // Closing puts the keyboard back where it was, unless it has already moved on to the page.
  useLayoutEffect(() => {
    const el = box.current;
    return () => {
      const at = document.activeElement;
      if (at && at !== document.body && !el?.contains(at)) return;
      const to = back.current?.isConnected && !isInert(back.current) ? back.current : document.getElementById("main");
      to?.focus({ preventScroll: true });
    };
  }, []);

  // On a phone it covers the page, so the phone's Back closes it rather than changing the page under it.
  useEffect(() => {
    if (!phone) return;
    history.pushState({ ...history.state, rigAsk: true }, "");
    const onPop = () => { if (!history.state?.rigAsk) set({ askPanel: false }); };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      if (history.state?.rigAsk) history.back();
    };
  }, [phone, set]);

  // On a phone it covers the page, so a link in an answer that opens another page shows that page.
  const where = `${ui.route}|${ui.sub ?? ""}|${ui.selected ?? ""}`;
  const was = useRef(where);
  useEffect(() => {
    if (was.current === where) return;
    was.current = where;
    if (phone) set({ askPanel: false });
  }, [where, phone, set]);

  return (
    <aside ref={box} className="ask-panel" aria-label="Ask" tabIndex={-1} {...(phone ? { role: "dialog", "aria-modal": true } : {})}
      onFocus={(e) => { const from = e.relatedTarget; if (from instanceof HTMLElement && !box.current?.contains(from)) back.current = from; }}
      onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented && !e.nativeEvent.isComposing) { e.preventDefault(); set({ askPanel: false }); } }}>
      <Chat panel />
    </aside>
  );
}
