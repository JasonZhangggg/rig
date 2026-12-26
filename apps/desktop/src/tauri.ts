// Bridges to the Rust side of the desktop app: the Windows helper, the
// on-disk store, the OS keychain, and the person's own Claude.

import { Channel, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ASIDE, readAside, downloadPlace, isAiMode, type AiHost, type ClaudeCodeHost, type ClaudeCodeInfo, type ClaudeCodeRun, type McpHost, type McpPeer, scriptHash, type ActionCall, type StepRpc, type FixApplied, type FixNow, type PcReadSpec, HelperLink, HistoryPoint, Inventory, LocalStore, ProcessUse, RawEvent, RecorderCursor, RecorderLink, RecorderStatus, ProbeEdit, RecordEdit, ProbeSpec, Snapshot, type SnapshotCost, StorageScan, StoredChange, SystemFacts, type NetworkCheckState, CleanupSizes, type StepProgress, type HelperTestStart, type HelperTestState, type UpdatesCheck } from "@rig/core";
import { log } from "./log";

export const inTauri = "__TAURI_INTERNALS__" in window;

const direct = (method: string, params?: unknown) => invoke<unknown>("helper_call", { method, params: params ?? null });
/** A read aside goes in the log by its own name when it takes this long, as the Rust side does for the other calls. */
const SLOW_MS = 2000;
/** One call to the helper. A slow read runs aside there, so the sensors are read in between (aside.ts). */
const call = async <T>(method: string, params?: unknown): Promise<T> => {
  if (!ASIDE.has(method)) return await direct(method, params) as T;
  const t = performance.now(), took = () => Math.round(performance.now() - t);
  try {
    const got = await readAside<T>(direct, method, params);
    if (took() >= SLOW_MS) log("info", `helper: ${method} took ${took()} ms, aside`);
    return got;
  } catch (e) {
    log("warn", `helper: ${method} failed after ${took()} ms, aside: ${e instanceof Error ? e.message : String(e)}`);
    throw e;
  }
};

/** The elevated helper, started by the Rust side on first use. */
export const tauriLink: HelperLink = {
  hello: () => call("hello"),
  inventory: () => call<Inventory>("inventory"),
  facts: () => call<SystemFacts>("facts"),
  snapshot: () => call<Snapshot>("snapshot"),
  cost: () => call<SnapshotCost>("sensors.cost"),
  apply: (c: ActionCall) => call<FixApplied>("apply", { call: c }),
  readFix: (c: ActionCall) => call<FixNow>("fix.read", { call: c }),
  events: (sinceMs: number) => call<RawEvent[]>("events", { sinceMs }),
  processes: () => call<ProcessUse[]>("processes", { top: 8 }),
  running: () => call<unknown>("running"),
  apps: (what, params) => call<unknown>(`apps.${what}`, params ?? null),
  storage: (fresh?: boolean) => call<StorageScan>("storage", { fresh: !!fresh }),
  cleanupSizes: () => call<CleanupSizes>("cleanup.sizes"),
  network: (start: boolean) => call<NetworkCheckState>("network", { start }),
  updates: (start: false | "local" | "online") => call<UpdatesCheck>("updates", { start: !!start, online: start === "online" }),
  devices: () => call<unknown>("devices"),
  audio: (method: "play" | "listen", params: { endpoint: string }) => call<unknown>(`audio.${method}`, params),
  test: (method: "start" | "state" | "stop", params?: HelperTestStart) => call<HelperTestState>(`test.${method}`, params ?? null),
  drivers: () => call<unknown>("drivers"),
  partFacts: (again: boolean) => call<unknown>("partFacts", { again }),
  read: (req: PcReadSpec) => call<{ text: string }>("read", { read: req }).then((r) => r.text),
  step: <K extends keyof StepRpc>(method: K, params: StepRpc[K]["params"]) => call<StepRpc[K]["reply"]>(method, params),
  // Read beside the helper, which is busy with the move it reports on.
  progress: () => invoke<StepProgress | null>("step_progress"),
  cancel: () => invoke<void>("step_cancel"),
};

/** Windows asks for permission to run a step that needs admin rights; the helper approves only the step with this hash. */
export const approveStep = (nonce: string, hash: string) => invoke<void>("command_approve", { nonce, hash });

/** SQLite file in the app's data folder. */
export const tauriStore: LocalStore = {
  get: <T>(key: string) => invoke<T | null>("kv_get", { key }),
  set: (key, value) => invoke("kv_set", { key, value }),
  addHistory: (point) => invoke("history_add", { point }),
  history: (since) => invoke<HistoryPoint[]>("history_since", { since }),
  changes: () => invoke<StoredChange[]>("changes_list"),
  putChange: (change) => invoke("change_put", { change }),
};

/** The sign-in token lives in Windows Credential Manager, not in a file. */
export const tauriToken = {
  get: () => invoke<string | null>("token_get"),
  set: (token: string | null) => invoke<void>("token_set", { token }),
};

/** Rig's background recorder: a Windows service that keeps a log while the app is closed (src-tauri/src/recorder.rs). */
export const tauriRecorder: RecorderLink = {
  status: () => invoke<RecorderStatus>("recorder_status"),
  read: (from: number, cursor: RecorderCursor | null) => invoke("recorder_read", { from, cursor }),
  set: (on: boolean) => invoke<void>("recorder_set", { on }),
  record: (req: RecordEdit) => call("recorder.record", req),
  recent: (ask: boolean) => call<{ off?: true; lines?: unknown[] }>("recorder.recent", { ask }).then((r) => (r.off ? null : r)),
  probes: (req: ProbeEdit) => call<ProbeSpec[]>("recorder.probes", req),
  // The hash is of the script as shown; the helper refuses it if the text it's handed is any different.
  approveAdmin: async (probe: ProbeSpec) => {
    if (probe.source.kind !== "script") throw new Error("Only scripts are approved.");
    return invoke<ProbeSpec[]>("recorder_approve_script", { probe, hash: await scriptHash(probe.source) });
  },
  readCustom: (from: number, cursor: RecorderCursor | null) => invoke("recorder_read_custom", { from, cursor }),
};

/** Starting with Windows, through Tauri's autostart plugin (a Run entry for this user). */
export const tauriAutostart = {
  get: () => invoke<boolean>("plugin:autostart|is_enabled"),
  set: (on: boolean) => invoke<void>(on ? "plugin:autostart|enable" : "plugin:autostart|disable"),
};

/** The key that stops Rig from anywhere while it uses an app (src-tauri/src/stop_key.rs). Null when another program has it. */
export async function tauriStopKey(pressed: () => void): Promise<{ keys: string; off(): void } | null> {
  const unlisten = await listen("stop-key", () => pressed());
  const keys = await invoke<string | null>("stop_key_on").catch(() => null);
  if (!keys) { unlisten(); return null; }
  return { keys, off: () => { unlisten(); void invoke<void>("stop_key_off").catch(() => {}); } };
}

/** Opens the folder with Rig.log. */
export const openLogs = () => invoke<void>("open_logs");

/**
 * Shows a file a download step kept, in its folder. The app works out the place from the address by Rig's own rule, and
 * the shell opens it only when Rig's record of changes has that download applied and the file is where Rig keeps one.
 */
export const openDownload = async (url: string) => {
  const at = downloadPlace({ url });
  if (!at) throw new Error("That isn't a file Rig downloaded.");
  await invoke<void>("open_download", { url, file: at.file });
};

let unlistenMakerSite: (() => void) | null = null;
/** The maker's site in a window of its own (src-tauri/src/maker_site.rs). The PDF the person picks there comes back as an event. */
export const tauriMakerSite = {
  async open(href: string, domains: string[], title: string, onPdf: (url: string) => void): Promise<() => void> {
    // Opening again replaces the window, so only the old listener goes here; closing it too could close the new one.
    unlistenMakerSite?.();
    const unlisten = await listen<{ url: string }>("maker-site-pdf", (e) => onPdf(e.payload.url));
    unlistenMakerSite = unlisten;
    try {
      await invoke<void>("maker_site_open", { url: href, domains, title });
    } catch (e) {
      unlisten();
      throw e;
    }
    return () => {
      if (unlistenMakerSite !== unlisten) return;
      unlisten();
      unlistenMakerSite = null;
      void invoke<void>("maker_site_close");
    };
  },
};

/** An AI app on Rig's MCP pipe, as the Rust side tells of it (src-tauri/src/mcp.rs). */
interface PipePeer { peer: string; session: string | null; since: number }
type McpEvent = (PipePeer & { kind: "peer"; connected: boolean }) | { kind: "message"; peer: string; message: unknown };

const asPeer = (p: PipePeer, app?: string): McpPeer => ({
  id: p.peer,
  since: new Date(p.since).toISOString(),
  ...(app ? { app } : {}),
  ...(p.session ? { session: p.session } : {}),
});

/** The app's own name from an MCP `initialize`, like "claude-ai". */
function initializingApp(message: unknown): string | undefined {
  const m = message as { method?: unknown; params?: { clientInfo?: { name?: unknown } } } | null;
  const name = m?.method === "initialize" ? m.params?.clientInfo?.name : undefined;
  return typeof name === "string" && name ? name : undefined;
}

/** A request the page couldn't answer still gets a JSON-RPC answer, so the AI app isn't left waiting. */
function failed(message: unknown, e: unknown): unknown | null {
  const m = message as { id?: unknown; method?: unknown } | null;
  if (m?.id === undefined || m.id === null || typeof m.method !== "string") return null;
  return { jsonrpc: "2.0", id: m.id, error: { code: -32603, message: e instanceof Error ? e.message : String(e) } };
}

let runs = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The Claude Code installed on this PC, run headless by the Rust side (src-tauri/src/claude.rs). */
const claudeCode: ClaudeCodeHost = {
  info: () => invoke<ClaudeCodeInfo>("claude_code_info"),
  openSignIn: () => invoke<void>("claude_code_sign_in"),
  openInstall: () => invoke<void>("claude_code_install"),
  choosePath: (path) => invoke<void>("claude_code_choose", { path }),
  async run(req: ClaudeCodeRun, onLine: (line: string) => void, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const id = `run-${Date.now()}-${++runs}`;
    let received = 0;
    let finished = false;
    const lines = new Channel<string>();
    lines.onmessage = (line) => { received++; onLine(line); };
    // The run may not have started on the Rust side yet, so keep asking until it stops or ends.
    const stop = async () => {
      while (!finished && !(await invoke<boolean>("claude_code_cancel", { id }))) await sleep(100);
    };
    const onAbort = () => void stop();
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      const done = await invoke<{ code: number; stderr: string; sent: number }>("claude_code_run", { id, req, lines });
      finished = true;
      // The answer can arrive before the last lines; give them a moment.
      for (let waited = 0; received < done.sent && waited < 2000; waited += 20) await sleep(20);
      signal?.throwIfAborted();
      return { code: done.code, stderr: done.stderr };
    } finally {
      finished = true;
      signal?.removeEventListener("abort", onAbort);
    }
  },
};

/** Rig's tools for the person's own Claude app: `Rig.exe --mcp` relays each message here over a pipe. */
const mcp: McpHost = {
  launch: () => invoke<{ command: string; args: string[] }>("mcp_launch"),
  addToClaudeDesktop: () => invoke<"added" | "already" | "no-app">("mcp_add_to_claude_desktop"),
  serve(handle, onPeers) {
    const peers = new Map<string, McpPeer>();
    let stopped = false;
    const report = () => { if (!stopped) onPeers([...peers.values()]); };
    const answer = async (peer: string, message: unknown) => {
      const app = initializingApp(message);
      const known = peers.get(peer);
      if (app && known && known.app !== app) { peers.set(peer, { ...known, app }); report(); }
      let reply: unknown | null;
      try { reply = await handle(peer, message); } catch (e) { reply = failed(message, e); }
      if (reply !== null && reply !== undefined && !stopped) await invoke("mcp_send", { peer, message: reply }).catch(() => {});
    };
    const unlisten = listen<McpEvent>("mcp", ({ payload: e }) => {
      if (stopped) return;
      if (e.kind === "message") { void answer(e.peer, e.message); return; }
      if (e.connected) peers.set(e.peer, asPeer(e, peers.get(e.peer)?.app));
      else peers.delete(e.peer);
      report();
    });
    // Listening first, then telling the Rust side, so it hands over what waited with nothing lost in between.
    void unlisten
      .then(() => (stopped ? [] : invoke<PipePeer[]>("mcp_serve")))
      .then((list) => {
        for (const p of list) if (!peers.has(p.peer)) peers.set(p.peer, asPeer(p));
        report();
      });
    return () => {
      stopped = true;
      void unlisten.then((off) => off());
    };
  },
};

const MODE = "ai.mode";

/** How Rig's AI runs on this PC: the person's pick in the store, their key in Windows Credential Manager. */
export const tauriAi: AiHost = {
  where: "desktop",
  mode: async () => {
    const v = await tauriStore.get<unknown>(MODE);
    return isAiMode(v) ? v : null;
  },
  setMode: (mode) => tauriStore.set(MODE, mode),
  apiKey: {
    get: () => invoke<string | null>("ai_key_get"),
    set: (key) => invoke<void>("ai_key_set", { key }),
  },
  claudeCode,
  mcp,
};
