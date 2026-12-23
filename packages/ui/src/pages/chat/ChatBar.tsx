import { useActions, useData, useMachineWord, useUI } from "../../state";
import { navLabel } from "../../components/Shell";
import { goBack } from "../../nav";

const Clock = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M10 6.2V10l2.6 1.7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

/**
 * The page's name, past chats and a new one. Live readings stay on Home; Rig reads them itself when it answers.
 * Beside a page (`panel`) it also opens the same chat as the Ask page, and closes the panel; on the Ask page, it goes
 * back beside the page the person came from.
 */
export function ChatBar({ onNew, onPast, panel = false, listed }: { onNew: () => void; onPast: () => void; panel?: boolean; /** The page lists past chats itself. */ listed?: boolean }) {
  const { set } = useActions();
  const ui = useUI();
  const word = useMachineWord();
  const data = useData("chat", "chats");
  const at = panel ? null : ui.askFrom, from = at?.route;
  const back = at && [at.route, at.route === "pc" ? at.selected : at.sub].filter(Boolean).join("/");
  const beside = from ? `Show beside ${navLabel(from === "history" ? "logs" : from, word)}` : "";
  return (
    <header className="chat-bar">
      {/* The page's name, as on every page. The heading itself is the chat's own, below. */}
      <p className="chat-title" aria-hidden="true">Ask</p>
      <div className="chat-acts">
        {data.chats.length > 0 && !listed && <button type="button" className="btn ghost sm chat-past" aria-haspopup="dialog" onClick={onPast}><Clock />Past chats</button>}
        {data.chat.length > 0 && (
          <button className="btn ghost sm chat-new" type="button" onClick={onNew}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
            New chat
          </button>
        )}
        {from && (
          <button className="btn ghost sm ask-icon ask-beside" type="button" aria-label={beside} title={`${beside} (Ctrl J there)`} onClick={() => { set((u) => ({ askPanel: true, asked: u.asked + 1 })); goBack(back!); }}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4.5h12v11H4zM12 4.5v11" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
          </button>
        )}
        {panel && (
          <>
            <a className="btn ghost sm ask-icon" href="#chat" aria-label="Open as a page" title="Open as a page">
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M11.5 4H16v4.5M16 4l-5 5M8.5 16H4v-4.5M4 16l5-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </a>
            <button className="btn ghost sm ask-icon" type="button" onClick={() => set({ askPanel: false })} aria-label="Close Ask" title="Close Ask">
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 5.5 9 9M14.5 5.5l-9 9" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
            </button>
          </>
        )}
      </div>
    </header>
  );
}
