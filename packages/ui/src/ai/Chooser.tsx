// The three ways as cards to pick from, each with its own live setup under the cards. The first-open picker and
// Settings show this same component.

import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { AI_MODES, type AiMode, type McpPeer } from "@rig/core";
import { arrowKeys } from "../components/modal";
import { CopyLine } from "../components/Copy";
import type { AiState, AiStore } from "./store";
import { WAYS, WayIcon, appName, keyHome, statusChip } from "./ways";

export const CLAUDE_CODE_SETUP = "https://code.claude.com/docs/en/setup";
export const ANTHROPIC_KEYS = "https://console.anthropic.com/settings/keys";
/** A first question to ask in the person's Claude app, to see Rig's tools work. */
export const TRY_ASKING = "Use Rig to check why my PC is loud.";
/** How long Rig keeps checking Claude Code after its sign-in opens. */
const SIGN_IN_WATCH_MS = 3 * 60_000;

export function AiChooser({ store, state, picked, onPick, label }: { store: AiStore; state: AiState; picked: AiMode | null; onPick: (m: AiMode) => void; label: string }) {
  const off = (m: AiMode) => state.status[m]?.state === "unsupported";
  const tabStop = picked && !off(picked) ? picked : AI_MODES.find((m) => !off(m));
  return (
    <div className="ai-chooser">
      <div className="ai-ways" role="radiogroup" aria-label={label} onKeyDown={arrowKeys("radio")}>
        {AI_MODES.map((m) => <WayCard key={m} mode={m} state={state} picked={picked === m} off={off(m)} tabStop={tabStop === m} onPick={() => onPick(m)} />)}
      </div>
      {picked && !off(picked) && (
        <section className="ai-setup" key={picked} aria-label={`Set up: ${WAYS[picked].title}`}>
          {picked === "mcp" ? <McpSetup store={store} state={state} /> : picked === "claude-code" ? <ClaudeCodeSetup store={store} state={state} /> : <ApiKeySetup store={store} state={state} />}
        </section>
      )}
    </div>
  );
}

function WayCard({ mode, state, picked, off, tabStop, onPick }: { mode: AiMode; state: AiState; picked: boolean; off: boolean; tabStop: boolean; onPick: () => void }) {
  const id = useId();
  const way = WAYS[mode];
  const chip = statusChip(state.status[mode]);
  return (
    <button
      type="button" role="radio" className="ai-way" aria-checked={picked} aria-disabled={off || undefined} tabIndex={tabStop ? 0 : -1}
      aria-labelledby={`${id}-t`} aria-describedby={`${id}-l`} onClick={() => { if (!off) onPick(); }}
    >
      <span className="ai-way-top">
        <span className="ai-way-art"><WayIcon mode={mode} /></span>
        {state.mode === mode ? <span className="chip ok no-dot">In use</span> : !off && <span className={`chip ${chip.tone}`}>{chip.text}</span>}
      </span>
      <span className="ai-way-title" id={`${id}-t`}>{way.title}</span>
      <span className="ai-way-line" id={`${id}-l`}>{off ? "Runs from the Rig app on your Windows PC." : way.line}</span>
      <span className="ai-way-facts">
        {way.facts.map(([k, v]) => <span key={k}><i>{k}</i>{v}</span>)}
      </span>
    </button>
  );
}

/** Whether Claude has connected yet, kept live. Waiting has a calm pulse; connected names the app. */
export function ConnectionLine({ peers }: { peers: McpPeer[] }) {
  const names = [...new Set(peers.map((p) => appName(p.app)))];
  return (
    <p className={`ai-conn${peers.length ? " on" : ""}`} role="status">
      <i aria-hidden="true" />
      {peers.length ? `Connected to ${names.join(" and ")}` : "Waiting for Claude to connect…"}
    </p>
  );
}

type Added = "adding" | "added" | "already" | "no-app" | "failed";
const ADDED: Record<Exclude<Added, "adding">, string> = {
  added: "Added. Restart Claude Desktop, and it connects to Rig.",
  already: "Rig is already in Claude Desktop. Restart Claude Desktop if it hasn't connected.",
  "no-app": "Claude Desktop isn't installed on this PC. Install it and try again, or use Claude Code below.",
  failed: "Rig couldn't add itself to Claude Desktop. Add it by hand below.",
};

/** What a Claude app runs to reach Rig, for its settings file and for Claude Code's own command. */
function useLaunch(store: AiStore) {
  const mcp = store.link.host.mcp;
  const [launch, setLaunch] = useState<{ command: string; args: string[] } | null>(null);
  useEffect(() => {
    let live = true;
    mcp?.launch().then((l) => { if (live) setLaunch(l); }, () => {});
    return () => { live = false; };
  }, [mcp]);
  if (!launch) return null;
  return {
    json: JSON.stringify({ mcpServers: { rig: { command: launch.command, args: launch.args } } }, null, 2),
    cli: `claude mcp add rig -- "${launch.command}"${launch.args.map((a) => ` ${a}`).join("")}`,
  };
}

/** The setup snippets for both Claude apps. Settings shows them again once connected. */
export function McpSnippets({ store }: { store: AiStore }) {
  const add = store.link.host.mcp?.addToClaudeDesktop;
  const [added, setAdded] = useState<Added | null>(null);
  const launch = useLaunch(store);
  const press = async () => {
    if (!add || added === "adding") return;
    setAdded("adding");
    try { setAdded(await add()); } catch { setAdded("failed"); }
  };
  const byHand = launch && <CopyLine block text={launch.json} what="Claude Desktop settings" />;
  return (
    <>
      <div className="ai-step">
        <b>Claude Desktop</b>
        {add ? (
          <>
            <div className="ai-row">
              <button type="button" className="btn sm" aria-disabled={added === "adding"} onClick={() => void press()}>{added === "adding" ? "Adding…" : "Add to Claude Desktop"}</button>
              <span className="ai-said" role="status">{added && added !== "adding" ? ADDED[added] : ""}</span>
            </div>
            {byHand && (
              <details className="ai-hand" open={added === "failed" || added === "no-app" || undefined}>
                <summary>Or add it by hand</summary>
                <p className="faint">In Claude Desktop, open Settings, then Developer, then Edit Config. Add this, save, and restart Claude Desktop.</p>
                {byHand}
              </details>
            )}
          </>
        ) : (
          <>
            <p className="faint">In Claude Desktop, open Settings, then Developer, then Edit Config. Add this, save, and restart Claude Desktop.</p>
            {byHand}
          </>
        )}
      </div>
      <div className="ai-step">
        <b>Claude Code</b>
        <p className="faint">Run this once in a terminal.</p>
        {launch && <CopyLine text={launch.cli} what="Claude Code command" />}
      </div>
    </>
  );
}

function McpSetup({ store, state }: { store: AiStore; state: AiState }) {
  return (
    <>
      <ConnectionLine peers={state.peers} />
      <McpSnippets store={store} />
      <div className="ai-step">
        <b>Then try asking Claude</b>
        <CopyLine text={TRY_ASKING} what="question for Claude" />
        <p className="faint">Changes Claude proposes show up on Rig's Ask page. Nothing changes until you approve it here.</p>
      </div>
    </>
  );
}

function Check({ done, title, children }: { done: boolean | null; title: string; children?: ReactNode }) {
  return (
    <li className={`ai-check${done ? " done" : done === null ? " wait" : ""}`}>
      <span className="ai-check-mark" aria-hidden="true">
        {done && <svg viewBox="0 0 16 16" width="12" height="12"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
      </span>
      <div className="ai-check-text">
        <b>{title}<span className="sr-only">{done ? ", done" : done === null ? ", checking" : ", not yet"}</span></b>
        {children}
      </div>
    </li>
  );
}

export function ClaudeCodeSetup({ store, state }: { store: AiStore; state: AiState }) {
  const was = state.status["claude-code"];
  const s = was?.mode === "claude-code" ? was : undefined;
  const checking = state.checking.includes("claude-code");
  const [watching, setWatching] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const ready = s?.state === "ready";
  // After the sign-in opens, Rig looks every couple of seconds, so the list turns over on its own when it's done.
  useEffect(() => {
    if (!watching || ready) { if (ready) setWatching(false); return; }
    const look = setInterval(() => void store.check("claude-code"), 2000);
    const stop = setTimeout(() => setWatching(false), SIGN_IN_WATCH_MS);
    return () => { clearInterval(look); clearTimeout(stop); };
  }, [watching, ready, store]);
  const installed = s?.state === "signed-out" || s?.state === "ready";
  const signIn = async () => {
    setFailed(null);
    try { await store.link.host.claudeCode!.openSignIn(); setWatching(true); } catch (e) {
      setFailed(`Rig couldn't open Claude Code's sign-in. ${e instanceof Error ? e.message : ""} In a terminal, run claude, then /login.`.replace(/\s+/g, " ").trim());
    }
  };
  return (
    <>
      <ul className="ai-checks">
        <Check done={!s ? null : installed} title={installed ? `Installed, version ${s.version}` : s?.state === "missing" ? "Not installed yet" : s?.state === "error" ? "Claude Code didn't answer" : "Installed"}>
          {s?.state === "missing" && <p className="faint">Install it with Anthropic's own steps, then check again. <a href={CLAUDE_CODE_SETUP} target="_blank" rel="noreferrer">How to install Claude Code</a></p>}
          {s?.state === "error" && <p className="faint">{s.message}</p>}
        </Check>
        <Check done={!s ? null : ready} title={ready ? `Signed in${s.account ? ` with your ${s.account}` : ""}` : "Signed in"}>
          {s?.state === "signed-out" && (
            <>
              <div className="ai-row">
                <button type="button" className="btn sm primary" onClick={() => void signIn()}>Sign in to Claude Code</button>
              </div>
              <p className="faint" role="status">{watching ? "Finish signing in in the window that opened. Rig notices on its own." : "Signing in happens in Claude Code itself. Rig never sees it."}</p>
              {failed && <p className="callout warn">{failed}</p>}
            </>
          )}
        </Check>
      </ul>
      <div className="ai-row">
        <button type="button" className="btn ghost sm ai-again" aria-disabled={checking} onClick={() => { if (!checking) void store.check("claude-code"); }}>{checking ? "Checking…" : "Check again"}</button>
      </div>
      <p className="faint ai-terms">Anthropic hasn't said clearly whether apps like Rig may run Claude Code for you.</p>
    </>
  );
}

export function ApiKeySetup({ store, state }: { store: AiStore; state: AiState }) {
  const id = useId();
  const s = state.status["api-key"];
  const checking = state.checking.includes("api-key");
  const end = s && "end" in s ? s.end : null;
  const [value, setValue] = useState("");
  const [show, setShow] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [sent, setSent] = useState(false);
  const form = !end || replacing;
  const check = async (e: FormEvent) => {
    e.preventDefault();
    const key = value.trim();
    if (!key || sent) return;
    setSent(true);
    try {
      await store.setKey(key);
      setValue("");
      setShow(false);
      setReplacing(false);
    } finally { setSent(false); }
  };
  const remove = async () => { setRemoving(false); await store.setKey(null); };
  const busy = sent || (checking && !!end);
  const said = busy ? "Checking with Anthropic…"
    : s?.state === "ready" ? "It works. Rig answers with your key."
    : s?.state === "bad-key" ? "Anthropic didn't accept this key. Check that it was copied whole, or make a new one."
    : s?.state === "unreachable" ? "Rig couldn't reach Anthropic to check it. Your key is kept. Check your internet connection, then check again."
    : "";
  return (
    <>
      {end && !replacing && (
        <div className="ai-key">
          <span className="ai-key-text"><b>Your key</b><code>••••{end}</code></span>
          <span className={`chip ${statusChip(s).tone}`}>{busy ? "Checking…" : statusChip(s).text}</span>
          <span className="ai-key-acts">
            {s?.state !== "ready" && <button type="button" className="btn ghost sm" aria-disabled={busy} onClick={() => { if (!busy) void store.check("api-key"); }}>Check again</button>}
            <button type="button" className="btn ghost sm" onClick={() => setReplacing(true)}>Replace key</button>
            <button type="button" className="btn ghost sm" onClick={() => setRemoving(true)}>Remove key</button>
          </span>
        </div>
      )}
      {removing && (
        <div className="set-danger" role="group" aria-labelledby={`${id}-rm`}>
          <b id={`${id}-rm`}>Remove your key from this device?</b>
          <p>Anthropic shows a key only once, so keep a copy if you'll need it again.</p>
          <div className="set-actions">
            <button type="button" className="btn ghost sm" onClick={() => setRemoving(false)} autoFocus>Keep it</button>
            <button type="button" className="btn sm primary" onClick={() => void remove()}>Remove key</button>
          </div>
        </div>
      )}
      {form && (
        <form className="ai-key-form" onSubmit={(e) => void check(e)}>
          <label className="label" htmlFor={id}>Anthropic API key</label>
          <div className="ai-key-field">
            <input
              id={id} className="input" type={show ? "text" : "password"} value={value} onChange={(e) => setValue(e.target.value)}
              placeholder="sk-ant-…" autoComplete="off" spellCheck={false} autoCapitalize="off" autoFocus={replacing}
            />
            <button type="button" className="btn ghost sm ai-show" aria-controls={id} onClick={() => setShow(!show)}>{show ? "Hide key" : "Show key"}</button>
          </div>
          <div className="ai-row">
            <button type="submit" className="btn sm primary" aria-disabled={!value.trim() || sent}>{sent ? "Checking…" : "Check key"}</button>
            {replacing && <button type="button" className="btn ghost sm" onClick={() => { setReplacing(false); setValue(""); }}>Cancel</button>}
            <a className="ai-link" href={ANTHROPIC_KEYS} target="_blank" rel="noreferrer">Get a key from the Anthropic Console</a>
          </div>
        </form>
      )}
      <p className={`ai-said${s?.state === "ready" && !busy ? " ok" : s?.state === "bad-key" || s?.state === "unreachable" ? " warn" : ""}`} role="status">{said}</p>
      <p className="faint">{keyHome(store.link.host.where)}</p>
    </>
  );
}
