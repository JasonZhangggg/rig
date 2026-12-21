// Rig's AI, run the way the person picked (ai.ts in @rig/core): their own API key, their own Claude Code, or their own
// Claude app over MCP. Each way is one entry in `ways`; the person's pick, read when it's needed, says which one runs.

import { AiUnavailable, type AiData, type AiHost, type AiMode, type AiStatus, type RigAi } from "@rig/core";
import { apiKeyWay, type AnthropicClient } from "./apiKey";
import { claudeCodeWay } from "./claudeCode";
import { chatContext } from "./context";
import { McpServer, type Here } from "./mcp";

/** One way Rig's AI runs: all of RigAi but MCP's activity, which is the same whichever way is picked. */
export type Way = Omit<RigAi, "status" | "mcp"> & { status(): Promise<AiStatus> };

export interface AiDeps {
  /** Rig's own data, from the client that uses this AI. That client is made after the AI, so it's read when needed. */
  data(): AiData;
  now(): Date;
  /** Anthropic's client for a key. Tests give a pretend one. */
  anthropic?: (apiKey: string) => AnthropicClient | Promise<AnthropicClient>;
}

/** MCP runs in the person's own Claude app; asking and looking things up happen there, not here. */
function mcpWay(host: AiHost, server: McpServer): Way {
  const unavailable = async (words: string): Promise<never> => { throw new AiUnavailable(await mcpStatus(host, server), words); };
  return {
    status: () => mcpStatus(host, server),
    ask: () => unavailable("You picked MCP, so ask Rig in Claude: Rig's tools are there, and any change still comes here for you to approve. To ask here instead, pick another way in Settings."),
    findManual: () => unavailable("You picked MCP, so Rig can't look up manuals by itself. Pick Claude Code or your API key in Settings to find them, or add a PDF you have."),
    findRequirements: () => unavailable("You picked MCP, so Rig can't look up a game's requirements by itself. Pick Claude Code or your API key in Settings."),
    readBoardLayout: () => unavailable("You picked MCP, so Rig can't read the board's drawing by itself. Pick Claude Code or your API key in Settings."),
    readManualFacts: () => unavailable("You picked MCP, so Rig can't read your board's manual by itself. Pick Claude Code or your API key in Settings."),
  };
}

async function mcpStatus(host: AiHost, server: McpServer): Promise<AiStatus> {
  if (!host.mcp) return { mode: "mcp", state: "unsupported" };
  const apps = server.peers().map((p) => p.app ?? "An AI app");
  return apps.length ? { mode: "mcp", state: "connected", apps } : { mode: "mcp", state: "waiting" };
}

/** The conversation an MCP peer's calls belong to, for the app's gate. */
const mcpChat = (peer: string) => `mcp:${peer}`;

export function createRigAi(host: AiHost, deps: AiDeps): RigAi {
  const here = async (peer: string, app?: string): Promise<Here> => {
    const data = deps.data();
    const at = await data.here?.().catch(() => null);
    if (!at) return "Rig's tools work from the Rig app on the PC itself. Open Rig there.";
    const made = await chatContext({ ...at.req, messages: [], chatId: mcpChat(peer) }, data, deps.now(), at.read, "mcp", app);
    return typeof made === "string" ? made : { ctx: made.ctx, settle: at.settle };
  };
  const server = new McpServer({ mode: () => host.mode(), here, left: (peer) => deps.data().forgetComputer?.(mcpChat(peer)), now: deps.now });
  const ways: Record<AiMode, Way> = {
    "api-key": apiKeyWay(host, deps),
    "claude-code": claudeCodeWay(host, deps, server.runs),
    mcp: mcpWay(host, server),
  };
  // Started once: Rig's own Claude Code runs reach their tools this way whichever way is picked.
  host.mcp?.serve((peer, message) => server.handle(peer, message), (peers) => server.setPeers(peers));

  const way = async (): Promise<Way> => {
    const mode = await host.mode();
    if (!mode) throw new AiUnavailable({ mode: null }, "Choose how Rig's AI runs first, in Settings.");
    return ways[mode];
  };

  return {
    async status(mode) {
      if (mode) return ways[mode].status();
      return (await way()).status();
    },
    ask: async (req, onEvent, signal, read) => (await way()).ask(req, onEvent, signal, read),
    findManual: async (target, signal) => (await way()).findManual(target, signal),
    findRequirements: async (game, signal) => (await way()).findRequirements(game, signal),
    readBoardLayout: async (page, board, signal) => (await way()).readBoardLayout(page, board, signal),
    readManualFacts: async (pages, board, signal) => (await way()).readManualFacts(pages, board, signal),
    ...(host.mcp ? { mcp: { activity: () => server.activity(), peers: () => server.peers(), subscribe: (fn: () => void) => server.subscribe(fn) } } : {}),
  };
}
