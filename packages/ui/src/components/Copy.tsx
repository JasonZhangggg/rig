import { useEffect, useRef, useState } from "react";

/** How long a copy button says it copied. */
const SAID_MS = 1800;

const CopyIcon = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M5.5 5.5V3.5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2M3.5 5.5h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg>
);
const TickIcon = () => (
  <svg className="copy-tick" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

/**
 * A button that copies `text`, then says so for a moment. Where the clipboard is off it says to copy by hand. With
 * `icon` it's the icon alone, which turns into a tick: its words are for a screen reader, unless copying failed.
 */
export function CopyButton({ text, label = "Copy", what, className = "btn ghost sm", icon }: { text: string; label?: string; what?: string; className?: string; icon?: boolean }) {
  const [said, setSaid] = useState<"copied" | "failed" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch { /* no clipboard here: the words are on screen to copy */ }
    setSaid(ok ? "copied" : "failed");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaid(null), SAID_MS);
  };
  return (
    <button type="button" className={`${className} copy-btn${icon ? " copy-icon" : ""}`} data-said={said ?? undefined} aria-label={said ? undefined : what ? `${label} ${what}` : undefined} onClick={() => void copy()}>
      {icon
        // Both icons stay, one over the other, so the copy icon and the tick cross-fade (ai.css).
        ? <span className="copy-icons" aria-hidden="true"><CopyIcon /><TickIcon /></span>
        : said === "copied" ? <TickIcon key="tick" /> : <CopyIcon key="copy" />}
      <span aria-live="polite" className={icon && said !== "failed" ? "sr-only" : undefined}>{said === "copied" ? "Copied" : said === "failed" ? "Select it to copy" : label}</span>
    </button>
  );
}

/** A line of text to copy as it is, like a command or a question, with its copy button. `words` is for a sentence to say, set as text and not as code. */
export function CopyLine({ text, what, block, words }: { text: string; what: string; block?: boolean; words?: boolean }) {
  return (
    <div className={`copy-line${block ? " block" : ""}${words ? " words" : ""}`}>
      {block ? <pre tabIndex={0} aria-label={what}>{text}</pre> : <code>{text}</code>}
      <CopyButton text={text} what={what} />
    </div>
  );
}
