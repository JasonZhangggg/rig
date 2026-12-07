// How the desktop app runs Rig's AI: the person's pick, their key, their Claude Code and their Claude app over MCP.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { McpPeer } from "@rig/core";

const invoke = vi.fn();
let mcpListener: ((e: { payload: unknown }) => void) | null = null;
const unlisten = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...a: unknown[]) => invoke(...a),
  Channel: class { onmessage: (m: unknown) => void = () => {}; },
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, fn: (e: { payload: unknown }) => void) => {
    if (name === "mcp") mcpListener = fn;
    return unlisten;
  },
}));

import { tauriAi } from "../src/tauri";

type Lines = { onmessage: (line: string) => void };
const settle = () => new Promise((r) => setTimeout(r, 0));
const commands = (name: string) => invoke.mock.calls.filter((c) => c[0] === name).map((c) => c[1]);

beforeEach(() => {
  invoke.mockReset();
  unlisten.mockReset();
  mcpListener = null;
});

describe("the person's pick and key", () => {
  it("keeps the pick in Rig's store and reads anything else as not picked yet", async () => {
    invoke.mockResolvedValueOnce("claude-code").mockResolvedValueOnce("gpt").mockResolvedValueOnce(null);
    expect(await tauriAi.mode()).toBe("claude-code");
    expect(await tauriAi.mode()).toBeNull();
    expect(await tauriAi.mode()).toBeNull();
    expect(commands("kv_get")).toEqual([{ key: "ai.mode" }, { key: "ai.mode" }, { key: "ai.mode" }]);
    await tauriAi.setMode("mcp");
    expect(commands("kv_set")).toEqual([{ key: "ai.mode", value: "mcp" }]);
  });

  it("keeps the key in the keychain, and removes it", async () => {
    invoke.mockResolvedValueOnce("sk-ant-123");
    expect(await tauriAi.apiKey.get()).toBe("sk-ant-123");
    await tauriAi.apiKey.set("sk-ant-456");
    await tauriAi.apiKey.set(null);
    expect(invoke.mock.calls).toEqual([["ai_key_get"], ["ai_key_set", { key: "sk-ant-456" }], ["ai_key_set", { key: null }]]);
  });
});

describe("Claude Code", () => {
  const req = { prompt: "Why is it hot?", system: "You are Rig.", builtIn: ["WebSearch"], rigTools: { session: "s1" } };

  it("passes on each line, including ones that arrive after the run's answer", async () => {
    invoke.mockImplementation(async (cmd: string, args: { lines: Lines }) => {
      if (cmd !== "claude_code_run") return;
      args.lines.onmessage('{"type":"system"}');
      setTimeout(() => args.lines.onmessage('{"type":"result"}'), 30);
      return { code: 0, stderr: "", sent: 2 };
    });
    const seen: string[] = [];
    const done = await tauriAi.claudeCode!.run(req, (l) => seen.push(l));
    expect(done).toEqual({ code: 0, stderr: "" });
    expect(seen).toEqual(['{"type":"system"}', '{"type":"result"}']);
    expect(commands("claude_code_run")[0]).toMatchObject({ req });
  });

  it("stops the run when asked, even before it has started", async () => {
    let end: (v: unknown) => void = () => {};
    let cancels = 0;
    invoke.mockImplementation((cmd: string) => {
      if (cmd === "claude_code_run") return new Promise((r) => (end = r));
      if (cmd === "claude_code_cancel") {
        cancels++;
        if (cancels < 2) return Promise.resolve(false);
        end({ code: -1, stderr: "", sent: 0 });
        return Promise.resolve(true);
      }
    });
    const ac = new AbortController();
    const run = tauriAi.claudeCode!.run(req, () => {}, ac.signal);
    ac.abort();
    await expect(run).rejects.toThrow();
    const ids = commands("claude_code_cancel").map((a) => a.id);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(commands("claude_code_run")[0].id);
  });

  it("asks Claude Code itself whether it's there and signed in", async () => {
    invoke.mockResolvedValueOnce({ installed: true, version: "2.1.3", loggedIn: false });
    expect(await tauriAi.claudeCode!.info()).toEqual({ installed: true, version: "2.1.3", loggedIn: false });
    await tauriAi.claudeCode!.openSignIn();
    expect(invoke.mock.calls.map((c) => c[0])).toEqual(["claude_code_info", "claude_code_sign_in"]);
  });

  it("opens Anthropic's installer, and runs the claude.exe the person points it at", async () => {
    await tauriAi.claudeCode!.openInstall!();
    await tauriAi.claudeCode!.choosePath!("C:\\Tools\\claude.exe");
    await tauriAi.claudeCode!.choosePath!(null);
    expect(invoke.mock.calls).toEqual([
      ["claude_code_install"], ["claude_code_choose", { path: "C:\\Tools\\claude.exe" }], ["claude_code_choose", { path: null }],
    ]);
  });
});

describe("Rig's tools over MCP", () => {
  it("lists who's connected, answers each request, and stops", async () => {
    invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "mcp_serve") return [{ peer: "p1", session: "run-7", since: 0 }];
    });
    const handle = vi.fn(async (_peer: string, message: unknown) => {
      const m = message as { id?: number; method: string };
      if (m.method === "boom") throw new Error("Rig couldn't read that.");
      return m.id === undefined ? null : { jsonrpc: "2.0", id: m.id, result: {} };
    });
    let peers: McpPeer[] = [];
    const stop = tauriAi.mcp!.serve(handle, (p) => (peers = p));
    await settle();
    await settle();
    expect(peers).toEqual([{ id: "p1", session: "run-7", since: "1970-01-01T00:00:00.000Z" }]);

    mcpListener!({ payload: { kind: "peer", peer: "p2", session: null, since: 1000, connected: true } });
    mcpListener!({ payload: { kind: "message", peer: "p2", message: { jsonrpc: "2.0", id: 0, method: "initialize", params: { clientInfo: { name: "claude-ai" } } } } });
    mcpListener!({ payload: { kind: "message", peer: "p2", message: { jsonrpc: "2.0", method: "notifications/initialized" } } });
    mcpListener!({ payload: { kind: "message", peer: "p2", message: { jsonrpc: "2.0", id: 1, method: "boom" } } });
    await settle();
    expect(peers.find((p) => p.id === "p2")).toEqual({ id: "p2", app: "claude-ai", since: "1970-01-01T00:00:01.000Z" });
    expect(commands("mcp_send")).toEqual([
      { peer: "p2", message: { jsonrpc: "2.0", id: 0, result: {} } },
      { peer: "p2", message: { jsonrpc: "2.0", id: 1, error: { code: -32603, message: "Rig couldn't read that." } } },
    ]);

    mcpListener!({ payload: { kind: "peer", peer: "p1", session: "run-7", since: 0, connected: false } });
    expect(peers.map((p) => p.id)).toEqual(["p2"]);

    stop();
    await settle();
    expect(unlisten).toHaveBeenCalled();
    mcpListener!({ payload: { kind: "message", peer: "p2", message: { jsonrpc: "2.0", id: 2, method: "tools/list" } } });
    await settle();
    expect(commands("mcp_send")).toHaveLength(2);
  });

  it("sets Rig up in Claude Desktop only through its own command", async () => {
    invoke.mockResolvedValueOnce({ command: "C:\\Rig\\Rig.exe", args: ["--mcp"] }).mockResolvedValueOnce("added");
    expect(await tauriAi.mcp!.launch()).toEqual({ command: "C:\\Rig\\Rig.exe", args: ["--mcp"] });
    expect(await tauriAi.mcp!.addToClaudeDesktop!()).toBe("added");
    expect(invoke.mock.calls.map((c) => c[0])).toEqual(["mcp_launch", "mcp_add_to_claude_desktop"]);
  });
});
