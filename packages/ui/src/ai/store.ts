// Rig's AI as the screens see it: the way the person picked, where each way stands, and what a connected Claude app did.
// One store per AI the app was given, kept outside React so the picker, Settings, Ask and the finders share it.

import { useEffect, useSyncExternalStore } from "react";
import { AI_MODES, AiUnavailable, type AiHost, type AiMode, type AiStatus, type McpActivity, type McpPeer, type RigAi } from "@rig/core";
import { useActions } from "../state";

/** Rig's AI as the app around the screens gives it: what the device offers, and the engine. */
export interface AiLink {
  host: AiHost;
  ai: RigAi;
  /** The client answers Ask by itself, as the web demo's scripted replies do, so a question goes out before a way is picked. */
  answersItself?: boolean;
}

export interface AiState {
  /** The person's pick, null before they've picked, undefined while it's read. */
  mode: AiMode | null | undefined;
  /** The newest check of each way. */
  status: Partial<Record<AiMode, AiStatus>>;
  /** Ways being checked right now. */
  checking: AiMode[];
  /** The first-open picker is open. */
  picker: boolean;
  peers: McpPeer[];
  activity: McpActivity[];
  /** A question asked while Rig's AI couldn't answer it, waiting on the Ask page. */
  held: string | null;
}

/** Why Rig's AI can't answer in the app right now, or null when it can. */
export type AiBlock =
  | { kind: "unpicked" }
  /** The person asks in their own Claude app instead. */
  | { kind: "mcp" }
  | { kind: "not-ready"; status: AiStatus };

export function blockOf(s: Pick<AiState, "mode" | "status">): AiBlock | null {
  if (s.mode === undefined) return null;
  if (s.mode === null) return { kind: "unpicked" };
  if (s.mode === "mcp") return { kind: "mcp" };
  const st = s.status[s.mode];
  // Not checked yet, or the check couldn't tell: let it try. The AI says plainly if it can't.
  return !st || st.state === "ready" || st.state === "error" ? null : { kind: "not-ready", status: st };
}

/** Whether a way can be chosen as it stands: MCP any time, Claude Code once it's ready, the API key once it checked out. */
export function usable(mode: AiMode, status: AiStatus | undefined): boolean {
  if (status?.state === "unsupported") return false;
  if (mode === "mcp") return true;
  return status?.state === "ready";
}

/** Set on this device once the person chose later, so the picker doesn't open over Home on every start. */
const LATER_KEY = "rig.ai.later";
const saidLater = () => { try { return localStorage.getItem(LATER_KEY) === "1"; } catch { return false; } };
const sayLater = (on: boolean) => { try { if (on) localStorage.setItem(LATER_KEY, "1"); else localStorage.removeItem(LATER_KEY); } catch { /* storage unavailable */ } };

export class AiStore {
  private state: AiState = { mode: undefined, status: {}, checking: [], picker: false, peers: [], activity: [], held: null };
  private listeners = new Set<() => void>();
  private runs: Partial<Record<AiMode, number>> = {};

  constructor(readonly link: AiLink) {
    const mcp = link.ai.mcp;
    if (mcp) {
      const read = () => this.patch((s) => ({ peers: mcp.peers(), activity: mcp.activity(), status: { ...s.status, mcp: mcpStatus(s.status.mcp, mcp.peers()) } }));
      read();
      mcp.subscribe(read);
    }
    link.host.mode().then(
      (mode) => this.patch({ mode, picker: mode === null && !saidLater() }),
      () => this.patch({ mode: null, picker: !saidLater() }),
    );
    void this.checkAll();
  }

  get = () => this.state;
  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  private patch(p: Partial<AiState> | ((s: AiState) => Partial<AiState>)) {
    this.state = { ...this.state, ...(typeof p === "function" ? p(this.state) : p) };
    this.listeners.forEach((f) => f());
  }

  /** Checks one way again. A newer check of the same way wins over an older one still running. */
  async check(mode: AiMode): Promise<AiStatus | null> {
    const run = (this.runs[mode] ?? 0) + 1;
    this.runs[mode] = run;
    this.patch((s) => ({ checking: s.checking.includes(mode) ? s.checking : [...s.checking, mode] }));
    let status: AiStatus | null;
    try { status = await this.link.ai.status(mode); } catch (e) {
      status = e instanceof AiUnavailable && "state" in e.status ? e.status : errorStatus(mode, e);
    }
    if (this.runs[mode] !== run) return status;
    // A check that couldn't tell changes nothing an earlier one did tell: a sign-in under way keeps its steps on screen.
    this.patch((s) => ({ checking: s.checking.filter((m) => m !== mode), ...(status && !(status.state === "error" && s.status[mode]) ? { status: { ...s.status, [mode]: status } } : {}) }));
    return status;
  }

  checkAll() { return Promise.all(AI_MODES.map((m) => this.check(m))); }

  async choose(mode: AiMode | null) {
    await this.link.host.setMode(mode);
    if (mode) sayLater(false);
    this.patch({ mode, picker: false });
    if (mode) void this.check(mode);
  }

  openPicker() { this.patch({ picker: true }); }
  /**
   * Choose later: Rig stays usable, AI features say how to set it up, and the picker stops opening by itself on this
   * device. Settings and every AI feature still open it.
   */
  later() {
    if (this.state.mode === null) sayLater(true);
    this.patch({ picker: false });
  }

  /** Keeps the key on this device, then checks it with Anthropic. */
  async setKey(key: string | null) {
    await this.link.host.apiKey.set(key);
    return this.check("api-key");
  }

  /**
   * Why a question on Ask can't go out yet, or null when it can. Where the client answers by itself (the web demo), a
   * question goes out before a way is picked; picking one still shows what each way is like.
   */
  askBlock(s: Pick<AiState, "mode" | "status"> = this.state): AiBlock | null {
    const b = blockOf(s);
    return this.link.answersItself && b?.kind === "unpicked" ? null : b;
  }

  hold(q: string) { this.patch({ held: q }); }
  /** The held question went out, or the person is done with it. */
  dropHeld() { if (this.state.held != null) this.patch({ held: null }); }
}

function mcpStatus(was: AiStatus | undefined, peers: McpPeer[]): AiStatus | undefined {
  if (was?.state === "unsupported") return was;
  if (!was && !peers.length) return undefined;
  return peers.length ? { mode: "mcp", state: "connected", apps: peers.map((p) => p.app ?? "") } : { mode: "mcp", state: "waiting" };
}

function errorStatus(mode: AiMode, e: unknown): AiStatus | null {
  const message = e instanceof Error && e.message ? e.message : "Rig couldn't check this just now.";
  return mode === "claude-code" ? { mode, state: "error", message } : null;
}

const stores = new WeakMap<AiLink, AiStore>();
export const aiStore = (link: AiLink) => {
  let s = stores.get(link);
  if (!s) { s = new AiStore(link); stores.set(link, s); }
  return s;
};

const empty: AiState = { mode: undefined, status: {}, checking: [], picker: false, peers: [], activity: [], held: null };
const noStore = { get: () => empty, subscribe: () => () => {} };

/** Rig's AI, or null where the app wasn't given one (older desktop apps, tests). */
export function useAiStore(): AiStore | null {
  const { host } = useActions();
  return host.ai ? aiStore(host.ai) : null;
}

export function useAi(): { store: AiStore | null; state: AiState } {
  const store = useAiStore();
  const s = store ?? noStore;
  return { store, state: useSyncExternalStore(s.subscribe, s.get) };
}

/**
 * Checks the ways again when a screen that shows them opens, and whenever the window comes back to the front, as it
 * does after installing or signing in somewhere else. `mode` checks only that one; null checks none.
 */
export function useAiRecheck(store: AiStore | null, mode?: AiMode | null) {
  useEffect(() => {
    if (!store || mode === null) return;
    const check = () => void (mode ? store.check(mode) : store.checkAll());
    check();
    const again = () => { if (document.visibilityState !== "hidden") check(); };
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [store, mode]);
}
