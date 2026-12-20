// A pretend Claude for tests: each call to the stream answers with the next scripted message, streamed the way Claude's are.
import type { Streamer } from "./chat";

/** One tool call. `toolset` marks a member of a toolset, like "computer", whose name is the member's. */
export type FakeUse = { name: string; input: unknown; toolset?: string };
export type FakeRound = { text?: string; tool?: FakeUse; tools?: FakeUse[]; blocks?: unknown[]; stop?: string; /** Fails after streaming the text, like a dropped connection. */ fail?: boolean };

/** A pretend Claude: each round answers with the next scripted message. `blocks` are server tool blocks, like a web fetch, put before the tool calls. */
export function fakeClaude(rounds: FakeRound[]) {
  const seen: { messages: unknown[]; tools: unknown[]; system?: unknown; params: Record<string, unknown> }[] = [];
  let i = 0;
  const client = {
    beta: {
      messages: {
        stream(params: { messages: unknown[]; tools: unknown[]; system?: unknown }) {
          seen.push({ messages: structuredClone(params.messages), tools: params.tools, system: params.system, params });
          const r = rounds[Math.min(i++, rounds.length - 1)];
          const content: unknown[] = [];
          const events: unknown[] = [];
          if (r.text) {
            content.push({ type: "text", text: r.text, citations: null });
            events.push({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
            events.push({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: r.text } });
          }
          content.push(...(r.blocks ?? []));
          const uses = [...(r.tool ? [r.tool] : []), ...(r.tools ?? [])];
          uses.forEach((u, n) => content.push({ type: "tool_use", id: n ? `tu_${i}_${n}` : `tu_${i}`, name: u.name, input: u.input, ...(u.toolset ? { toolset_name: u.toolset } : {}) }));
          // Tool calls stream as Claude's do: the block opens empty, its input comes as JSON, then it closes.
          content.forEach((b, index) => {
            const block = b as { type: string; input?: unknown };
            if (block.type === "text") return;
            const call = block.type === "tool_use" || block.type === "server_tool_use";
            events.push({ type: "content_block_start", index, content_block: call ? { ...block, input: {} } : block });
            if (call) events.push({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input ?? {}) } });
            events.push({ type: "content_block_stop", index });
          });
          const message = { content, stop_reason: r.stop ?? (uses.length ? "tool_use" : "end_turn") };
          return {
            async *[Symbol.asyncIterator]() { yield* events; if (r.fail) throw new Error("connection dropped"); },
            finalMessage: async () => message,
          };
        },
      },
    },
  };
  return { client: client as unknown as Streamer, seen };
}
