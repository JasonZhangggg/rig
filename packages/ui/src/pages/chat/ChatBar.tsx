import { useApp } from "../../state";
import { PastChats } from "./PastChats";

/** The page's name, past chats and a new one. Live readings stay on Home; Rig reads them itself when it answers. */
export function ChatBar({ onNew }: { onNew: () => void }) {
  const { data } = useApp();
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
      </div>
    </header>
  );
}
