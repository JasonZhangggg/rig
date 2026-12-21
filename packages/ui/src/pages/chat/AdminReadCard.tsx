import { useState } from "react";
import { ADMIN_READ_WORDS, adminReadLine, type AdminReadAsk } from "@rig/core";
import { useActions } from "../../state";

const Shield = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <path d="M8 1.6 2.8 3.5v4.1c0 3.2 2.2 5.6 5.2 6.8 3-1.2 5.2-3.6 5.2-6.8V3.5Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    <path d="m5.6 8 1.7 1.7 3.2-3.3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * "Look with admin rights": a read Windows answers fully only to administrators, waiting on the person. A green card:
 * what it reads in Rig's words, that it changes nothing, the exact read behind Show what runs, and Look, which brings
 * Windows' own prompt. The answer goes on once it's read, or without it after Not now. `live`: the answer still waits.
 */
export function AdminReadCard({ a, live }: { a: AdminReadAsk; live: boolean }) {
  const { client } = useActions();
  const [pressed, setPressed] = useState<"look" | "no" | null>(null);
  const waiting = a.state === "waiting" && live && !pressed;
  const looking = a.state === "looking" || (a.state === "waiting" && pressed === "look" && live);
  const answer = (yes: boolean) => { setPressed(yes ? "look" : "no"); client.answerAdminRead?.(a.id, yes); };
  const status = a.state === "done" ? <span className="state-word ok">Looked</span>
    : looking ? <span className="state-word">Looking…</span>
    : waiting ? <span className="chip ok">Changes nothing</span>
    : <span className="state-word">Not looked at</span>;
  return (
    <section className={`proposal step-card admin-read is-${looking ? "looking" : waiting ? "waiting" : a.state}`} aria-label={ADMIN_READ_WORDS.title}>
      <div className="proposal-head">
        <h3>{ADMIN_READ_WORDS.title}</h3>
        <span className="cc-chips">{status}</span>
      </div>
      <div className="ar-body">
        <p className="ar-line"><Shield /><span>{adminReadLine(a.says)} <span className="faint">{ADMIN_READ_WORDS.changesNothing}</span></span></p>
        <details className="ar-script">
          <summary>Show what runs</summary>
          <pre className="script-text">{a.script}</pre>
        </details>
        {looking && <p className="faint ar-note" aria-live="polite">Choose Yes when Windows asks. Rig reads it once, then the answer goes on.</p>}
        {a.state === "done" && <p className="faint ar-note">Rig read it with admin rights. Nothing changed.</p>}
        {a.state === "failed" && <div className="callout warn" role="alert">{a.error ?? "Rig couldn't look with admin rights."}</div>}
      </div>
      {waiting && (
        <div className="proposal-foot">
          <span className="faint">Windows asks for permission next.</span>
          <button className="btn ghost sm" type="button" onClick={() => answer(false)}>Not now</button>
          <button className="btn primary sm" type="button" onClick={() => answer(true)}>Look</button>
        </div>
      )}
    </section>
  );
}
