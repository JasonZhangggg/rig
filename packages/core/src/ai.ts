// How Rig's AI runs. The person picks one of three ways on this device, the first time Rig opens, and can change it in
// Settings. Rig's own server never runs the AI: the answer, the manual and game lookups, and reading a board's layout all
// run on the person's device, with their own Claude.

import type { TestRequest } from "./pcTest";
import type { ChatEvent, ChatMessage, Proposal } from "./client";
import type { ChatRequest, ReadLayoutRequest } from "./api";
import type { GameRequirements } from "./canItRun";
import type { LayoutReading } from "./boardLayout";
import type { FactsReading } from "./manualFacts";
import type { ManualPage, ManualTarget } from "./manuals";
import type { PcRead, PcReadResult } from "./reads";
import type { Visual } from "./visuals";

/**
 * - `mcp`: Rig is a set of tools in the person's own Claude app (Claude Desktop or Claude Code). They ask there; Rig shows
 *   what Claude looked at and every change Claude proposes, for approval here.
 * - `claude-code`: Rig runs the Claude Code that's installed and signed in on this PC, with Rig's tools attached. Claude
 *   Code does the sign-in and the plan's limits; Rig never sees the sign-in.
 * - `api-key`: Rig calls Claude with the person's own Anthropic API key, straight from this device.
 */
export type AiMode = "mcp" | "claude-code" | "api-key";

/** In the order the picker shows them. */
export const AI_MODES: readonly AiMode[] = ["mcp", "claude-code", "api-key"];

export const isAiMode = (v: unknown): v is AiMode => typeof v === "string" && (AI_MODES as readonly string[]).includes(v);

/** Where each way stands right now, for the picker and Settings. */
export type AiStatus =
  | { mode: "api-key"; state: "no-key" }
  /** `end`: the key's last four characters, the only part Rig ever shows again. */
  | { mode: "api-key"; state: "ready"; end: string }
  | { mode: "api-key"; state: "bad-key"; end: string; message: string }
  /** Anthropic couldn't be reached to check the key. The key is kept. */
  | { mode: "api-key"; state: "unreachable"; end: string; message: string }
  /** The website and the demo can't start programs on a PC. */
  | { mode: "claude-code"; state: "unsupported" }
  | { mode: "claude-code"; state: "missing" }
  /** `path`: the claude.exe Rig runs. `chosen`: the person pointed Rig at it, rather than Rig finding it. */
  | { mode: "claude-code"; state: "signed-out"; version: string; path?: string; chosen?: boolean }
  /** `account`: how Claude Code is signed in, in its own words, like "Claude subscription". */
  | { mode: "claude-code"; state: "ready"; version: string; account?: string; path?: string; chosen?: boolean }
  | { mode: "claude-code"; state: "error"; message: string }
  | { mode: "mcp"; state: "unsupported" }
  /** Rig's tools are ready; no AI app has connected yet. */
  | { mode: "mcp"; state: "waiting" }
  /** `apps`: each connected AI app's own name, like "claude-ai" or "claude-code". */
  | { mode: "mcp"; state: "connected"; apps: string[] };

/** What Claude Code reports about itself (`claude --version` and `claude auth status --json`). */
export interface ClaudeCodeInfo {
  installed: boolean;
  version?: string;
  loggedIn?: boolean;
  /** Claude Code's own name for how it's signed in, like "claude.ai" or "oauth_token". */
  authMethod?: string;
  /** The claude.exe Rig found, or the one the person pointed it at. */
  path?: string;
  /** True when the person pointed Rig at `path` themselves. */
  chosen?: boolean;
}

/** One headless Claude Code run (`claude -p`, stream-json out). Rig's tools reach it through Rig's MCP bridge. */
export interface ClaudeCodeRun {
  prompt: string;
  system: string;
  /** Claude Code's built-in tools to allow, like ["WebSearch", "WebFetch"]. Everything else is off. */
  builtIn: string[];
  /** Attach Rig's own tools (through `rig --mcp`), for this run's session. */
  rigTools?: { session: string };
  /** Structured output: the run ends with JSON matching this schema. */
  schema?: object;
  /** Pictures sent with the prompt (stream-json input), like a manual page for the board layout. */
  images?: { data: string; mediaType: "image/png" | "image/jpeg" }[];
}

export interface ClaudeCodeHost {
  info(): Promise<ClaudeCodeInfo>;
  /** Opens a terminal running Claude Code's own sign-in (`claude auth login`). Rig never sees it. */
  openSignIn(): Promise<void>;
  /**
   * Opens a terminal that shows Anthropic's own Claude Code installer command and runs it once the person presses Enter.
   * Only where Rig can start programs on Windows.
   */
  openInstall?(): Promise<void>;
  /**
   * Runs this claude.exe from now on, or goes back to finding Claude Code on its own when `path` is null. Throws in plain
   * words when the file isn't Claude Code.
   */
  choosePath?(path: string | null): Promise<void>;
  /**
   * Runs Claude Code headless. Each line of its stream-json output is passed on as it comes. Throws, in plain words for
   * the screen, when Claude Code isn't installed or never starts.
   */
  run(req: ClaudeCodeRun, onLine: (line: string) => void, signal?: AbortSignal): Promise<{ code: number; stderr: string }>;
}

/** One AI app connected to Rig's tools over MCP. */
export interface McpPeer {
  /** Rig's id for this connection. */
  id: string;
  /** The app's name from its MCP `initialize`, like "claude-ai". */
  app?: string;
  /** Set when Rig started this connection itself for a Claude Code run (`rig --mcp --session <id>`): that run's id. */
  session?: string;
  /** ISO time it connected. */
  since: string;
}

export interface McpHost {
  /** What an AI app runs to reach Rig: Rig's own program with `--mcp`. */
  launch(): Promise<{ command: string; args: string[] }>;
  /**
   * Answers MCP messages from connected AI apps, one JSON-RPC message at a time. `handle` returns the reply, or null for
   * a notification. Returns a stop function.
   */
  serve(handle: (peer: string, message: unknown) => Promise<unknown | null>, onPeers: (peers: McpPeer[]) => void): () => void;
  /** Adds Rig to Claude Desktop's own list of tools, after the person presses the button. */
  addToClaudeDesktop?(): Promise<"added" | "already" | "no-app">;
}

/** What the device Rig runs on offers for the AI. The desktop app, the website and the demo each give their own. */
export interface AiHost {
  readonly where: "desktop" | "web" | "demo";
  /** The person's pick, or null before they've picked. Kept on this device. */
  mode(): Promise<AiMode | null>;
  setMode(mode: AiMode | null): Promise<void>;
  /**
   * The person's Anthropic API key, kept on this device only: Windows Credential Manager in the app, this browser on the
   * website. It's sent nowhere but Anthropic.
   */
  apiKey: { get(): Promise<string | null>; set(key: string | null): Promise<void> };
  claudeCode?: ClaudeCodeHost;
  mcp?: McpHost;
}

/**
 * One thing a connected AI app did with Rig's tools in MCP mode, newest last. Ask shows these, with each proposed change
 * as a card that's approved here, in Rig.
 */
export interface McpActivity {
  id: string;
  peer: string;
  /** The AI app's own name, when it gave one. */
  app?: string;
  /** ISO time. */
  at: string;
  /** The tool it called, like "read_pc". */
  tool: string;
  /** What it did, in plain words, like "Looked at your drivers". */
  text: string;
  /** A change it proposed. Nothing changes until the person approves it here. */
  proposal?: Proposal;
  /** Steps it showed. */
  steps?: string[];
  /** A graph, table or picture it had Rig draw. */
  visual?: Visual;
  /** A test it proposed. It runs only once the person presses Start here. */
  test?: TestRequest;
  /** Why Rig refused the call, in plain words. */
  error?: string;
}

/** A read the chat asks for, run on this PC right now. Only the Rig app on the PC itself can. */
export type ReadNow = (reads: PcRead[]) => Promise<PcReadResult[]>;

/**
 * Rig's AI, running the person's way. Clients call this where they used to call Rig's server for anything Claude does.
 * Every method throws an AiUnavailable when the chosen way isn't ready (no key, Claude Code signed out, or MCP, which
 * runs from the person's own Claude app instead).
 */
export interface RigAi {
  status(mode?: AiMode): Promise<AiStatus>;
  /** Ask Rig. The request is what the chat used to send the server; `read` is given only by the Rig app on that PC. */
  ask(req: ChatRequest, onEvent: (e: ChatEvent) => void, signal?: AbortSignal, read?: ReadNow): Promise<void>;
  /** A part's manual on its maker's site, before Rig's server checks and downloads it. Null when none was found. */
  findManual(target: ManualTarget, signal?: AbortSignal): Promise<{ url: string; title: string } | null>;
  /** A game's requirements and the page they were read from, before Rig's server checks them against that page. */
  findRequirements(game: string, signal?: AbortSignal): Promise<{ requirements: GameRequirements; url: string } | null>;
  /** Reads a motherboard's layout drawing from a manual page. */
  readBoardLayout(page: ReadLayoutRequest, board: { maker: string; model: string }, signal?: AbortSignal): Promise<LayoutReading | null>;
  /** Reads a motherboard manual's spec and slot pages for the facts Upgrades and the part pages quote, each with its page. */
  readManualFacts(pages: ManualPage[], board: { maker: string; model: string }, signal?: AbortSignal): Promise<FactsReading | null>;
  /** MCP mode: what connected AI apps did, kept while Rig runs. Missing where MCP can't run (the website). */
  mcp?: {
    activity(): McpActivity[];
    peers(): McpPeer[];
    /** Calls back whenever either changes. Returns the unsubscribe. */
    subscribe(fn: () => void): () => void;
  };
}

/** Thrown when the chosen way can't run right now. `message` is plain words for the screen. */
export class AiUnavailable extends Error {
  constructor(readonly status: AiStatus | { mode: null }, message: string) { super(message); this.name = "AiUnavailable"; }
}

/** A conversation's history as the AI gets it. */
export type AskHistory = Pick<ChatMessage, "from" | "text" | "seal">[];
