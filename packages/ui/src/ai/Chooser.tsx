// The three ways as one list of cards to pick from: a name and one grey line (what it costs, or where it runs), the one
// Rig suggests first. The picker's first step shows this; Continue opens the picked way's setup as its second step.
// Settings and Ask show a way's setup on its own.

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { AI_MODES, type AiMode, type McpPeer } from "@rig/core";
import { arrowKeys } from "../components/modal";
import { CopyLine } from "../components/Copy";
import { type AiState, type AiStore } from "./store";
import { APP_ONLY, CLAUDE_SIGN_UP, COST, RECOMMENDED, WAYS, appName, keyHome, statusNote } from "./ways";

export const CLAUDE_CODE_SETUP = "https://code.claude.com/docs/en/setup";
export const CLAUDE_CODE_INSTALL = "irm https://claude.ai/install.ps1 | iex";
export const CLAUDE_CODE_LOGIN = "claude auth login";
export const ANTHROPIC_KEYS = "https://console.anthropic.com/settings/keys";
/** A first question to ask in the person's Claude app, to see Rig's tools work. */
export const TRY_ASKING = "Use Rig to check why my PC is loud.";
/** How long Rig keeps checking Claude Code after its sign-in opens. */
const SIGN_IN_WATCH_MS = 3 * 60_000;

const radioKeys = arrowKeys("radio");

export function AiChooser({ store, state, picked, onPick, label }: { store: AiStore; state: AiState; picked: AiMode | null; onPick: (m: AiMode) => void; label: string }) {
  const off = (m: AiMode) => state.status[m]?.state === "unsupported";
  const tabStop = picked && !off(picked) ? picked : AI_MODES.find((m) => !off(m));
  // The ways that run here, the suggested one first; then the ones that don't.
  const here = AI_MODES.filter((m) => !off(m)).sort((a, b) => Number(b === RECOMMENDED) - Number(a === RECOMMENDED));
  const order = [...here, ...AI_MODES.filter(off)];
  const keys = (e: KeyboardEvent<HTMLDivElement>) => { if ((e.target as HTMLElement).getAttribute("role") === "radio") radioKeys(e); };
  return (
    <>
    <div className="ai-ways" role="radiogroup" aria-label={label} onKeyDown={keys}>
      <div className="ai-group">
        {order.map((m) => <WayRow key={m} mode={m} store={store} state={state} picked={picked === m} off={off(m)} tabStop={tabStop === m} onPick={() => onPick(m)}
          meta={off(m) ? APP_ONLY : m === RECOMMENDED && here.length > 1 ? `Suggested. ${COST[m]}` : COST[m]} />)}
      </div>
    </div>
    <p className="ai-hint ai-none">No Claude account? <a href={CLAUDE_SIGN_UP} target="_blank" rel="noreferrer">Get one at claude.ai</a>, then come back.</p>
    </>
  );
}

function WayRow({ mode, state, picked, off, tabStop, onPick, meta }: { mode: AiMode; store: AiStore; state: AiState; picked: boolean; off: boolean; tabStop: boolean; onPick: () => void; meta: string }) {
  const id = useId();
  const way = WAYS[mode];
  // A pick made from the keyboard shows at once: someone stepping through the list shouldn't wait on each one.
  const pick = (e: MouseEvent<HTMLButtonElement>) => {
    if (off) return;
    e.currentTarget.closest(".ai-ways")?.toggleAttribute("data-instant", e.detail === 0);
    onPick();
  };
  // Beside the name: that it's the one in use, or where it stands.
  const note = state.mode === mode ? { text: "In use", tone: "plain" } : statusNote(state.status[mode]);
  return (
    <div className="ai-way">
      <button
        type="button" role="radio" className="ai-way-pick" aria-checked={picked} aria-disabled={off || undefined} tabIndex={tabStop ? 0 : -1}
        aria-labelledby={`${id}-t`} aria-describedby={`${id}-l${note ? ` ${id}-n` : ""}`} onClick={pick}
      >
        <span className="ai-radio" aria-hidden="true" />
        <span className="ai-way-text">
          <span className="ai-way-title" id={`${id}-t`}>{way.title}</span>
          <span className="ai-way-line" id={`${id}-l`}>{meta}</span>
        </span>
        {note && <span className={`ai-note ${note.tone}`} id={`${id}-n`}>{note.text}</span>}
      </button>
    </div>
  );
}

/**
 * One way's live setup. `lead` makes its own next step the dark button. The picker leads with it until the way can be
 * used, then with its own Use button, so one dark button at a time says what's next. `first` is for someone setting
 * the way up for the first time.
 */
export function WaySetup({ mode, store, state, lead, first }: { mode: AiMode; store: AiStore; state: AiState; lead?: boolean; first?: boolean }) {
  return mode === "mcp" ? <McpSetup store={store} state={state} first={first} lead={lead} /> : mode === "claude-code" ? <ClaudeCodeSetup store={store} state={state} lead={lead} /> : <ApiKeySetup store={store} state={state} lead={lead} />;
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
  "no-app": "Claude Desktop isn't installed on this PC. Install it and try again, or use Claude Code.",
  failed: "Rig couldn't add itself to Claude Desktop. Add it by hand below.",
};
const BY_HAND = "In Claude Desktop, open Settings, then Developer, then Edit Config. Add this, save, and restart Claude Desktop.";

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

/** How to add Rig to a Claude app, one app at a time. `lead` makes Add to Claude Desktop the dark button. */
export function McpSnippets({ store, lead }: { store: AiStore; lead?: boolean }) {
  const add = store.link.host.mcp?.addToClaudeDesktop;
  const [app, setApp] = useState<"desktop" | "code">("desktop");
  const [added, setAdded] = useState<Added | null>(null);
  const [hand, setHand] = useState(false);
  const id = useId();
  const launch = useLaunch(store);
  const press = async () => {
    if (!add || added === "adding") return;
    setAdded("adding");
    try { setAdded(await add()); } catch { setAdded("failed"); }
  };
  const byHand = launch && <CopyLine block text={launch.json} what="Claude Desktop settings" />;
  // Rig opens the lines to add by hand itself when its own button couldn't do it.
  const byHandOpen = hand || added === "failed";
  return (
    <div className="ai-apps">
      <div className="seg" role="group" aria-label="Which Claude app">
        <button type="button" aria-pressed={app === "desktop"} onClick={() => setApp("desktop")}>Claude Desktop</button>
        <button type="button" aria-pressed={app === "code"} onClick={() => setApp("code")}>Claude Code</button>
      </div>
      {app === "code" ? (
        <>
          <p className="ai-hint">Run this once in a terminal.</p>
          {launch && <CopyLine text={launch.cli} what="Claude Code command" />}
        </>
      ) : add ? (
        <>
          <div className="ai-row">
            <button type="button" className={`btn sm${lead ? " primary" : ""}`} aria-disabled={added === "adding"} onClick={() => void press()}>{added === "adding" ? "Adding…" : "Add to Claude Desktop"}</button>
            {byHand && <button type="button" className="btn ghost sm" aria-expanded={byHandOpen} aria-controls={id} onClick={() => setHand(!byHandOpen)}>Add it by hand…</button>}
          </div>
          <p className="ai-said" role="status">{added && added !== "adding" ? ADDED[added] : ""}</p>
          {byHand && byHandOpen && (
            <div className="ai-hand" id={id}>
              <p className="ai-hint">{BY_HAND}</p>
              {byHand}
            </div>
          )}
        </>
      ) : (
        <>
          <p className="ai-hint">{BY_HAND}</p>
          {byHand}
        </>
      )}
    </div>
  );
}

/**
 * Whether Claude has connected, then how to add Rig to it. Once it has, the steps fold behind one button, and `first`
 * offers a first question to ask.
 */
export function McpSetup({ store, state, first, lead }: { store: AiStore; state: AiState; first?: boolean; lead?: boolean }) {
  const connected = state.peers.length > 0;
  // Steps that were open while waiting stay open when Claude connects, so nothing moves under the person's hands.
  const [steps, setSteps] = useState(!connected);
  const ask = connected && first && <CopyLine words text={TRY_ASKING} what="question for Claude" />;
  if (!steps) {
    return (
      <>
        <div className="ai-conn-row">
          <ConnectionLine peers={state.peers} />
          <button type="button" className="btn ghost sm" onClick={() => setSteps(true)}>Add another Claude app…</button>
        </div>
        {ask && <div className="ai-try"><p className="ai-hint">Now ask Claude something, like this.</p>{ask}</div>}
      </>
    );
  }
  return (
    <ol className="ai-checks">
      <Check n={1} done={connected} title="Add Rig to your Claude app">
        <McpSnippets store={store} lead={lead && !connected} />
      </Check>
      {/* Done once Claude has used one of Rig's tools, which is what asking it something does. */}
      <Check n={2} done={state.activity.length > 0} title="Ask Claude something">
        <ConnectionLine peers={state.peers} />
        {ask}
      </Check>
    </ol>
  );
}

/** One numbered step. Its number turns into a tick once it's done, so the list reads as how far along it is. */
function Check({ n, done, title, children }: { n: number; done: boolean | null; title: ReactNode; children?: ReactNode }) {
  return (
    <li className={`ai-check${done ? " done" : done === null ? " wait" : ""}`}>
      <span className="ai-check-mark" aria-hidden="true">
        {!done && n}
        {done && <svg viewBox="0 0 16 16" width="10" height="10"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
      </span>
      <div className="ai-check-text">
        <b>{title}<span className="sr-only">{done ? ", done" : done === null ? ", checking" : ", not yet"}</span></b>
        {children}
      </div>
    </li>
  );
}

/** A terminal's prompt, on the buttons that open one: what happens next happens in a window of its own. */
const Terminal = () => (
  <svg className="ai-term" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 4.5 6.5 8 3 11.5M8.5 11.5h4.5" />
  </svg>
);

/**
 * Points Rig at the claude.exe to run. Only the app can check a path, so what to fix comes back from it in plain words.
 * `chosen` offers going back to Rig finding Claude Code on its own.
 */
function ClaudePath({ store, chosen, onDone }: { store: AiStore; chosen?: boolean; onDone: () => void }) {
  const id = useId();
  const choose = store.link.host.claudeCode!.choosePath!;
  const [value, setValue] = useState("");
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const use = async (path: string | null) => {
    if (sent) return;
    setSent(true);
    setProblem("");
    try {
      await choose(path);
      await store.check("claude-code");
      onDone();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
      field.current?.focus();
    } finally { setSent(false); }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!value.trim()) { field.current?.focus(); return; }
    void use(value);
  };
  return (
    <div className="ai-path">
      <form className="ai-key-form" onSubmit={submit}>
        <label className="sr-only" htmlFor={id}>Path to claude.exe</label>
        <div className="ai-key-field">
          <input
            id={id} ref={field} className="input" value={value} onChange={(e) => setValue(e.target.value)} autoFocus
            placeholder={"C:\\Users\\you\\.local\\bin\\claude.exe"} autoComplete="off" spellCheck={false} autoCapitalize="off"
            aria-invalid={problem ? true : undefined} aria-describedby={`${id}-h`}
          />
        </div>
        <button type="submit" className="btn primary" aria-disabled={sent}>{sent ? "Checking…" : "Use this file"}</button>
        <button type="button" className="btn ghost" onClick={onDone}>Cancel</button>
      </form>
      <p className="ai-hint" id={`${id}-h`}>In File Explorer, hold Shift, right-click claude.exe, and pick Copy as path.</p>
      {problem && <p className="callout warn" role="alert">{problem}</p>}
      {chosen && (
        <div className="ai-row"><button type="button" className="btn ghost sm" aria-disabled={sent} onClick={() => void use(null)}>Let Rig find Claude Code again</button></div>
      )}
    </div>
  );
}

export function ClaudeCodeSetup({ store, state, lead }: { store: AiStore; state: AiState; lead?: boolean }) {
  const was = state.status["claude-code"];
  const s = was?.mode === "claude-code" ? was : undefined;
  const cc = store.link.host.claudeCode;
  const checking = state.checking.includes("claude-code");
  // Which window Rig opened, so it can say what to finish there and look until it's done.
  const [watching, setWatching] = useState<"install" | "sign-in" | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const ready = s?.state === "ready";
  const installed = s?.state === "signed-out" || s?.state === "ready";
  const done = watching === "install" ? installed : ready;
  // After a window opens, Rig looks every couple of seconds, so the list turns over on its own when it's done.
  useEffect(() => {
    if (!watching) return;
    if (done) { setWatching(null); return; }
    const look = setInterval(() => void store.check("claude-code"), 2000);
    const stop = setTimeout(() => setWatching(null), SIGN_IN_WATCH_MS);
    return () => { clearInterval(look); clearTimeout(stop); };
  }, [watching, done, store]);
  const open = async (what: "install" | "sign-in") => {
    setFailed(null);
    try {
      await (what === "install" ? cc!.openInstall!() : cc!.openSignIn());
      setWatching(what);
    } catch (e) {
      const why = e instanceof Error ? e.message : "";
      setFailed((what === "install"
        ? `Rig couldn't open the installer. ${why} Install Claude Code with Anthropic's own steps instead.`
        : `Rig couldn't open Claude Code's sign-in. ${why} In a terminal, run claude, then /login.`).replace(/\s+/g, " ").trim());
    }
  };
  const again = <button type="button" className="btn ghost sm" aria-disabled={checking} onClick={() => { if (!checking) void store.check("claude-code"); }}>{checking ? "Checking…" : "Check again"}</button>;
  const canPick = !!cc?.choosePath;
  const pathLine = installed && s.path && canPick && (
    <div className="ai-where">
      <code title={s.path}>{s.path}</code>
      {!picking && <button type="button" className="btn ghost sm" onClick={() => setPicking(true)}>Use a different file…</button>}
    </div>
  );
  return (
    <>
      <ol className="ai-checks">
        <Check n={1} done={!s ? null : installed} title={installed ? `Installed, version ${s.version}` : s?.state === "missing" ? "Not installed yet" : s?.state === "error" ? "Claude Code didn't answer" : "Looking for Claude Code…"}>
          {pathLine}
          {s?.state === "missing" && !picking && (cc?.openInstall ? (
            <>
              <p className="ai-hint" role="status">
                {watching === "install" ? "Finish installing in the window that opened. Rig notices on its own." : "Rig opens a window with Anthropic's own installer. Check the command there, then press Enter to run it."}
              </p>
              <div className="ai-row">
                <button type="button" className={`btn sm${lead ? " primary" : ""}`} onClick={() => void open("install")}><Terminal />Install Claude Code</button>
                {again}
              </div>
            </>
          ) : (
            <>
              <p className="ai-hint">Run this in PowerShell, or follow Anthropic's own steps. Then check again.</p>
              <CopyLine text={CLAUDE_CODE_INSTALL} what="install command" />
              <div className="ai-row"><a className={`btn sm${lead ? " primary" : ""}`} href={CLAUDE_CODE_SETUP} target="_blank" rel="noreferrer">How to install Claude Code</a>{again}</div>
            </>
          ))}
          {s?.state === "missing" && !picking && (
            <p className="ai-hint ai-elsewhere">
              Rig looks in Windows, on your PATH and where installers put it. Claude Code in WSL or in the Claude app doesn't count, because Rig can't run those.
              {canPick && <> <button type="button" className="linkish" onClick={() => setPicking(true)}>Point Rig at claude.exe…</button></>}
            </p>
          )}
          {s?.state === "error" && (
            <>
              <p className="ai-hint">{s.message}</p>
              <div className="ai-row ai-hang">{again}{canPick && !picking && <button type="button" className="btn ghost sm" onClick={() => setPicking(true)}>Point Rig at claude.exe…</button>}</div>
            </>
          )}
          {picking && <ClaudePath store={store} chosen={installed && s.chosen} onDone={() => setPicking(false)} />}
          {failed && s?.state === "missing" && <p className="callout warn">{failed}</p>}
        </Check>
        <Check n={2} done={!s ? null : ready} title={ready ? `Signed in${s.account ? ` with your ${s.account}` : ""}` : s?.state === "signed-out" ? "Not signed in yet" : "Signed in"}>
          {s?.state === "signed-out" && (
            <>
              <p className="ai-hint" role="status">{watching === "sign-in" ? "Finish signing in in the window that opened. Rig notices on its own." : "Signing in happens in Claude Code itself. Rig never sees it."}</p>
              <div className="ai-row"><button type="button" className={`btn sm${lead ? " primary" : ""}`} onClick={() => void open("sign-in")}><Terminal />Sign in to Claude Code</button>{again}</div>
              {failed && <p className="callout warn">{failed}</p>}
              <p className="ai-hint">Or run this in a terminal.</p>
              <CopyLine text={CLAUDE_CODE_LOGIN} what="sign-in command" />
            </>
          )}
        </Check>
      </ol>
      <p className="ai-hint ai-terms">Anthropic's terms don't say whether apps like Rig may run Claude Code for you. If you'd rather not risk it, use your Claude app or an API key.</p>
    </>
  );
}

export function ApiKeySetup({ store, state, lead }: { store: AiStore; state: AiState; lead?: boolean }) {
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
  const field = useRef<HTMLInputElement>(null);
  const check = async (e: FormEvent) => {
    e.preventDefault();
    const key = value.trim();
    // With nothing typed, Check key points at the field instead of sitting greyed out.
    if (!key) { field.current?.focus(); return; }
    if (sent) return;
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
  const stands = busy ? { text: "Checking with Anthropic…", tone: "plain" }
    : s?.state === "ready" ? { text: "It works", tone: "ok" }
    : s?.state === "bad-key" ? { text: "Not accepted", tone: "warn" }
    : s?.state === "unreachable" ? { text: "Couldn't check it", tone: "warn" }
    : null;
  const why = s?.state === "bad-key" ? "Anthropic didn't accept this key. Check that it was copied whole, or make a new one."
    : s?.state === "unreachable" ? "Rig couldn't reach Anthropic to check it. Your key is kept. Check your internet connection, then check again."
    : "";
  // A key that works keeps its actions quietly beside it. One that doesn't says why first, then what to do about it.
  const works = s?.state === "ready";
  const acts = (
    <>
      {!works && <button type="button" className="btn ghost sm" aria-disabled={busy} onClick={() => { if (!busy) void store.check("api-key"); }}>Check again</button>}
      <button type="button" className="btn ghost sm" onClick={() => setReplacing(true)}>Replace key…</button>
      <button type="button" className="btn ghost sm" onClick={() => setRemoving(true)}>Remove key…</button>
    </>
  );
  const keyForm = (
    <form className="ai-key-form" onSubmit={(e) => void check(e)}>
      <label className="sr-only" htmlFor={id}>Anthropic API key</label>
      <div className="ai-key-field">
        <input
          id={id} ref={field} className="input" type={show ? "text" : "password"} value={value} onChange={(e) => setValue(e.target.value)}
          placeholder="Paste your key, sk-ant-…" autoComplete="off" spellCheck={false} autoCapitalize="off" autoFocus={replacing}
        />
        <button type="button" className="btn ghost sm ai-show" aria-controls={id} onClick={() => setShow(!show)}>{show ? "Hide key" : "Show key"}</button>
      </div>
      <button type="submit" className={`btn${lead ? " primary" : ""}`} aria-disabled={sent}>{sent ? "Checking…" : "Check key"}</button>
      {replacing && <button type="button" className="btn ghost" onClick={() => { setReplacing(false); setValue(""); }}>Cancel</button>}
    </form>
  );
  return (
    <>
      {end && !replacing && (
        <div className="ai-key">
          <span className="ai-key-text">Your key <code>••••{end}</code></span>
          <span className={`ai-note ${stands?.tone ?? "plain"}`} role="status">{stands?.text}</span>
          {works && <span className="ai-key-acts">{acts}</span>}
        </div>
      )}
      {why && <p className="ai-said" role="status">{why}</p>}
      {end && !replacing && !works && <div className="ai-row">{acts}</div>}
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
      {form && !end ? (
        <ol className="ai-checks">
          <Check n={1} done={false} title="Make a key">
            <div className="ai-row"><a className="btn sm" href={ANTHROPIC_KEYS} target="_blank" rel="noreferrer">Get a key from the Anthropic Console</a></div>
          </Check>
          <Check n={2} done={false} title="Paste it here">
            {keyForm}
            <p className="ai-hint">{keyHome(store.link.host.where)}</p>
          </Check>
        </ol>
      ) : form && keyForm}
      {end && (
        <p className="ai-hint">
          {keyHome(store.link.host.where)}
          {form && <> <a href={ANTHROPIC_KEYS} target="_blank" rel="noreferrer">Get a key from the Anthropic Console</a></>}
        </p>
      )}
    </>
  );
}
