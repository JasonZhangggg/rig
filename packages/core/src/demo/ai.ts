// A pretend AI for the demo and the UI tests, so every state of the three ways can be seen with nothing real behind it.
// The key check passes for "sk-ant-…" keys of 20 characters or more, unless the key has "bad" in it, and a key with
// "offline" in it can't reach Anthropic. Claude Code is installed and signed out until its sign-in is opened, or, with
// `claudeCode: "missing"`, not installed until its installer is opened. Choosing MCP
// connects a pretend Claude Desktop after a few seconds, which then looks around and proposes one of the demo's fixes.

import { AiUnavailable, isAiMode, type AiHost, type AiMode, type AiStatus, type McpActivity, type McpPeer, type RigAi } from "../ai";
import type { ChatEvent } from "../client";
import { demoCards, demoPreview, demoProposal } from "./cards";
import { demoRequirementsFor } from "./requirements";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface DemoAiOptions {
  /** "web" pretends to be the website, where only the API key can run. */
  where?: "demo" | "web";
  /** Where the pick, the key and Claude Code's sign-in are kept. This browser's localStorage by default. */
  storage?: Store;
  /** How long a pretend check takes, and how long after MCP is chosen Claude connects. Tests make these short. */
  checkMs?: number;
  connectMs?: number;
  /** When given, Claude connects once this settles instead of after connectMs, so a test can look before it does. */
  connectWhen?: Promise<unknown>;
  /** How long after the sign-in or the installer opens Claude Code reads as signed in or installed. */
  signInMs?: number;
  /** "missing" starts the demo with Claude Code not installed. */
  claudeCode?: "installed" | "missing";
}

const MODE = "rig-ai-mode";
const KEY = "rig-ai-key";
const SIGNED_IN = "rig-ai-claude-code";
const INSTALLED = "rig-ai-claude-code-installed";
const CHOSEN = "rig-ai-claude-code-path";
const KEYS = [MODE, KEY, SIGNED_IN, INSTALLED, CHOSEN];

export const DEMO_CLAUDE_CODE_VERSION = "2.1.0";
/** Where the demo's Claude Code is, until the person points Rig at another. */
export const DEMO_CLAUDE_CODE_PATH = "C:\\Users\\you\\.local\\bin\\claude.exe";
/** What the demo's Claude Desktop is called over MCP. */
export const DEMO_MCP_APP = "claude-ai";

/** Forgets the demo's pick, key and sign-in, so the picker shows again. */
export function resetDemoAi(storage: Store = localStorage) {
  for (const k of KEYS) storage.removeItem(k);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createDemoAi(opts: DemoAiOptions = {}): { host: AiHost; ai: RigAi } {
  const where = opts.where ?? "demo";
  const store = opts.storage ?? localStorage;
  const checkMs = opts.checkMs ?? 700;
  const connectMs = opts.connectMs ?? 3000;
  const signInMs = opts.signInMs ?? 2500;
  const desk = where !== "web";
  if (opts.claudeCode === "missing" && store.getItem(INSTALLED) === null) store.setItem(INSTALLED, "0");
  const installed = () => store.getItem(INSTALLED) !== "0" || store.getItem(CHOSEN) !== null;
  const path = () => store.getItem(CHOSEN) ?? DEMO_CLAUDE_CODE_PATH;

  let peers: McpPeer[] = [];
  let activity: McpActivity[] = [];
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((f) => f());
  let timers: ReturnType<typeof setTimeout>[] = [];
  let waiting = false;
  let n = 0;

  const modeNow = (): AiMode | null => { const m = store.getItem(MODE); return isAiMode(m) ? m : null; };

  const disconnect = () => {
    waiting = false;
    timers.forEach(clearTimeout);
    timers = [];
    if (peers.length) { peers = []; changed(); }
  };
  /** Claude Desktop connects, looks over the PC, then proposes a fix. Nothing changes until it's approved in Rig. */
  const connect = () => {
    if (!desk || peers.length || timers.length || waiting) return;
    const peer = "demo-peer";
    const at = (ms: number, f: () => void) => { timers.push(setTimeout(f, ms)); };
    const add = (a: Omit<McpActivity, "id" | "peer" | "app" | "at">) => {
      activity = [...activity, { id: `demo-act-${++n}`, peer, app: DEMO_MCP_APP, at: new Date().toISOString(), ...a }];
      changed();
    };
    const card = demoCards.find((c) => c.key === "registry")!;
    const run = (after: number) => {
      at(after, () => { peers = [{ id: peer, app: DEMO_MCP_APP, since: new Date().toISOString() }]; changed(); });
      at(after + 900, () => add({ tool: "read_pc", text: "Looked at your temperatures, fans and startup apps" }));
      at(after + 1800, () => add({ tool: "search_manuals", text: "Searched your motherboard's manual for the clock settings" }));
      at(after + 2800, () => add({
        tool: "propose_change", text: `Proposed a change: ${card.title}`,
        // Rig can't see what else Claude read, so every change from a Claude app is treated as after outside text.
        proposal: { ...demoProposal(card, `demo-mcp-${++n}`), tainted: true, by: "mcp", previews: [demoPreview(card, true)] },
      }));
      at(after + 3400, () => { timers = []; });
    };
    if (!opts.connectWhen) return run(connectMs);
    waiting = true;
    void opts.connectWhen.then(() => { if (!waiting) return; waiting = false; run(0); });
  };

  const keyStatus = async (): Promise<AiStatus> => {
    const key = store.getItem(KEY);
    if (!key) return { mode: "api-key", state: "no-key" };
    await sleep(checkMs);
    const end = key.slice(-4);
    if (/offline/i.test(key)) return { mode: "api-key", state: "unreachable", end, message: "Rig couldn't reach Anthropic to check the key." };
    if (!key.startsWith("sk-ant-") || key.length < 20 || /bad/i.test(key)) return { mode: "api-key", state: "bad-key", end, message: "Anthropic didn't accept this key." };
    return { mode: "api-key", state: "ready", end };
  };

  const status = async (mode?: AiMode): Promise<AiStatus> => {
    const m = mode ?? modeNow();
    if (!m) throw new AiUnavailable({ mode: null }, "Choose how Rig's AI runs first.");
    if (m === "api-key") return keyStatus();
    if (m === "claude-code") {
      if (!desk) return { mode: "claude-code", state: "unsupported" };
      await sleep(checkMs / 2);
      if (!installed()) return { mode: "claude-code", state: "missing" };
      const at = { path: path(), ...(store.getItem(CHOSEN) !== null ? { chosen: true } : {}) };
      return store.getItem(SIGNED_IN) === "1"
        ? { mode: "claude-code", state: "ready", version: DEMO_CLAUDE_CODE_VERSION, account: "Claude subscription", ...at }
        : { mode: "claude-code", state: "signed-out", version: DEMO_CLAUDE_CODE_VERSION, ...at };
    }
    if (!desk) return { mode: "mcp", state: "unsupported" };
    return peers.length ? { mode: "mcp", state: "connected", apps: peers.map((p) => p.app ?? "An AI app") } : { mode: "mcp", state: "waiting" };
  };

  /** The chosen way, ready to answer, or why not. */
  const ready = async () => {
    const m = modeNow();
    if (!m) throw new AiUnavailable({ mode: null }, "Choose how Rig's AI runs first.");
    const s = await status(m);
    if (s.mode === "mcp") throw new AiUnavailable(s, "Rig's AI runs in your Claude app. Ask there.");
    if (s.state !== "ready") throw new AiUnavailable(s, s.mode === "api-key" ? "Your Anthropic API key isn't working yet." : "Claude Code isn't ready yet.");
  };

  const host: AiHost = {
    where: desk ? "demo" : "web",
    mode: async () => modeNow(),
    setMode: async (mode) => {
      if (mode) store.setItem(MODE, mode); else store.removeItem(MODE);
      if (mode === "mcp") connect(); else disconnect();
    },
    apiKey: {
      get: async () => store.getItem(KEY),
      set: async (key) => { if (key) store.setItem(KEY, key.trim()); else store.removeItem(KEY); },
    },
    ...(desk ? {
      claudeCode: {
        info: async () => installed()
          ? { installed: true, version: DEMO_CLAUDE_CODE_VERSION, loggedIn: store.getItem(SIGNED_IN) === "1", authMethod: "claude.ai", path: path(), chosen: store.getItem(CHOSEN) !== null }
          : { installed: false },
        // The person signs in, or installs, in the terminal Rig opens. Here it just takes a moment.
        openSignIn: async () => { setTimeout(() => store.setItem(SIGNED_IN, "1"), signInMs); },
        openInstall: async () => { setTimeout(() => store.setItem(INSTALLED, "1"), signInMs); },
        // Like the app: only a file called claude.exe, and never one inside WSL.
        choosePath: async (p) => {
          await sleep(checkMs / 2);
          if (p === null) { store.removeItem(CHOSEN); return; }
          const t = p.trim().replace(/^"|"$/g, "");
          if (/^[\\/]{2}wsl/i.test(t)) throw new Error("That's Claude Code inside WSL, and Rig can't run it from there. Install Claude Code in Windows instead.");
          if (!/(^|[\\/])claude\.(exe|cmd)$/i.test(t)) throw new Error("That isn't Claude Code. Pick the file called claude.exe.");
          store.setItem(CHOSEN, t);
        },
        run: async () => ({ code: 1, stderr: "The demo doesn't run Claude Code." }),
      },
      mcp: {
        launch: async () => ({ command: "C:\\Program Files\\Rig\\Rig.exe", args: ["--mcp"] }),
        serve: () => () => {},
        addToClaudeDesktop: (() => {
          let added = false;
          return async () => { await sleep(checkMs / 2); if (added) return "already" as const; added = true; return "added" as const; };
        })(),
      },
    } : {}),
  };

  const ai: RigAi = {
    status,
    async ask(_req, onEvent: (e: ChatEvent) => void, signal) {
      await ready();
      for (const w of "This is the demo, so Rig's AI answers from sample data.".split(/(?<= )/)) {
        if (signal?.aborted) return;
        onEvent({ type: "text", text: w });
        await sleep(18);
      }
    },
    async findManual(t) {
      await ready();
      return { url: `https://example.com/manuals/${encodeURIComponent(t.model)}.pdf`, title: `${t.maker} ${t.model} manual` };
    },
    async findRequirements(game) {
      await ready();
      const requirements = demoRequirementsFor(game);
      return requirements ? { requirements, url: requirements.source.url } : null;
    },
    async readBoardLayout() { await ready(); return null; },
    async readManualFacts() { await ready(); return null; },
    ...(desk ? {
      mcp: {
        activity: () => activity,
        peers: () => peers,
        subscribe: (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; },
      },
    } : {}),
  };

  if (modeNow() === "mcp") connect();
  return { host, ai };
}
