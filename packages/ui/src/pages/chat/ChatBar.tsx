import { useApp } from "../../state";
import { PastChats } from "./PastChats";

/**
 * The page's name, past chats and a new one. Live readings stay on Home; Rig reads them itself when it answers.
 * Beside a page (`panel`) it also opens the same chat as the Ask page, and closes the panel.
 */
export function ChatBar({ onNew, panel = false }: { onNew: () => void; panel?: boolean }) {
  const { data, set } = useApp();
  return (
    <header className="chat-bar">
      {/* The page's name, as on every page. The heading itself is the chat's own, below. */}
      <p className="chat-title" aria-hidden="true">Ask</p>
      <div className="chat-acts">
        <PastChats />
        {data.chat.length > 0 && (
          <button className="btn ghost sm chat-new" type="button" onClick={onNew} disabled={data.answering}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
            New chat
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
