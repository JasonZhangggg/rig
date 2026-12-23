import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { linkWords, shortUrl, wasRead, webUrl, type AppLink, type WebUrl } from "@rig/core";
import { useActions, type Actions } from "../../state";
import { CopyButton } from "../../components/Copy";
import { useModal } from "../../components/modal";

/** The addresses the answer on screen really read: its sources and its steps' links. */
export const ReadCtx = createContext<readonly (string | undefined)[]>([]);

/** Addresses the person already said yes to, so Rig asks about each once. */
const agreed = new Set<string>();

/**
 * A web address in an answer. A page Rig read for that answer opens in one press, in the person's browser. Any other
 * is the AI's word only: a press shows the whole address and asks first. Its words never name another site.
 */
export function WebLink({ at, words }: { at: WebUrl; words?: string }) {
  const read = useContext(ReadCtx);
  const [asking, setAsking] = useState(false);
  const said = words ? linkWords(words, at) : shortUrl(at);
  if (wasRead(at.url, read) || agreed.has(at.url)) {
    return <a className="web-link" href={at.url} target="_blank" rel="noreferrer" title={at.url}>{said}<span className="sr-only"> (opens in your browser)</span></a>;
  }
  return (
    <>
      <button type="button" className="web-link" title={at.url} onClick={() => setAsking(true)}>{said}</button>
      {asking && <LinkAsk at={at} onClose={() => setAsking(false)} />}
    </>
  );
}

function LinkAsk({ at, onClose }: { at: WebUrl; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  useModal(box, true);
  // The question takes focus, so a screen reader starts with it and the first Tab lands on the address's own Copy.
  useEffect(() => { head.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); onClose(); } };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [onClose]);
  return createPortal(
    <div className="scrim" ref={box} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet link-ask" role="dialog" aria-modal="true" aria-labelledby="link-ask-h" aria-describedby="link-ask-p">
        <div className="sheet-head">
          <h2 id="link-ask-h" ref={head} tabIndex={-1} className="plain-h">Open {at.host}?</h2>
          <p id="link-ask-p" className="muted">Rig didn't read this page for its answer, so check the address first.</p>
        </div>
        <p className="link-ask-url"><code>{at.url}</code><CopyButton icon text={at.url} what="the address" className="btn ghost sm msg-act" /></p>
        <div className="sheet-foot">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <a className="btn primary" href={at.url} target="_blank" rel="noreferrer" onClick={() => { agreed.add(at.url); onClose(); }}>Open in browser</a>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** One of Rig's own places named in an answer: a press goes there. */
export function PlaceLink({ link, children }: { link: AppLink; children: ReactNode }) {
  const app = useActions() as Actions | null;
  return app ? <button type="button" className="web-link" onClick={() => app.openLink(link)}>{children}</button> : <>{children}</>;
}

/** Where Rig's own error lines point: the person's key at Anthropic, and Rig's AI settings. */
const OWN = /console\.anthropic\.com|(?<=\bin )Settings\b/g;
const CONSOLE = webUrl("https://console.anthropic.com/")!;

/** Why an answer failed, in Rig's own words, with the places it names as links. */
export function ErrorWords({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(OWN)) {
    out.push(text.slice(at, m.index));
    out.push(m[0] === "Settings"
      ? <PlaceLink key={m.index} link={{ kind: "page", page: "settings", sub: "ai" }}>Settings</PlaceLink>
      : <a key={m.index} className="web-link" href={CONSOLE.url} target="_blank" rel="noreferrer">{m[0]}<span className="sr-only"> (opens in your browser)</span></a>);
    at = m.index + m[0].length;
  }
  out.push(text.slice(at));
  return <>{out}</>;
}
