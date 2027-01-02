// "How were my temps while playing League?": Claude asks Rig to draw it, Rig draws its own readings, and the figures go
// back to Claude in words.
import { describe, expect, it } from "vitest";
import { VISUALS_MAX, VISUAL_FIELDS, type AiData, type HistoryPoint, type McpHost, type McpPeer } from "@rig/core";
import { createRigAi } from "../src/engine";
import { ask, atlas, chatSetup, host, lastToolResults, memoryData, of, said } from "./harness";

const MIN = 60_000, start = Math.floor(Date.now() / (10 * MIN)) * 10 * MIN - 180 * MIN;
/** Two hours of League, ending an hour ago, hottest in the middle. */
const history: HistoryPoint[] = Array.from({ length: 12 }, (_, i) => ({ t: start + i * 10 * MIN, cpu: 61, gpu: i === 6 ? 77 : 70, busy: true, game: "League of Legends" }));
const show = (input: unknown) => ({ name: "show_visual", input });

describe("show_visual", () => {
  it("draws the League session in the chat, above the words, and tells Claude its figures", async () => {
    const t = await chatSetup([{ tool: show({ what: "game_session", game: "league" }) }, { text: "They were fine: 77°C at the hottest." }], { history });
    const events = await t.live(ask("How were my temps while playing League?"));
    const [{ visual }] = of(events, "visual");
    expect(visual).toMatchObject({ kind: "lines", title: "League of Legends", peak: { t: start + 60 * MIN, v: 77 } });
    expect(events.findIndex((e) => e.type === "visual")).toBeLessThan(events.findIndex((e) => e.type === "text"));
    expect(said(events)).toBe("They were fine: 77°C at the hottest.");
    expect(lastToolResults(t.seen[1])).toContain("Graphics card: highest 77°C");
    expect(of(events, "activity").map((e) => e.text)).toContain("Drawing it for you");
  });

  it("draws nothing for a game Rig never saw, and tells Claude why", async () => {
    const t = await chatSetup([{ tool: show({ what: "game_session", game: "valorant" }) }, { text: "Rig didn't see it." }], { history });
    expect(of(await t.live(ask("How hot did Valorant run?")), "visual")).toEqual([]);
    expect(lastToolResults(t.seen[1])).toMatch(/Nothing was shown\..*<pc-data>\\nRig didn't see valorant running/);
  });

  it("takes an incident's ref to mean the one the PC block gives it", async () => {
    const t = await chatSetup([{ tool: show({ what: "events", incident: "i2" }) }, { text: "Here." }], { events: [
      { t: start, log: "System", source: "Display", id: 4101, level: "warning", message: "", kind: "driver" },
      { t: start - 90 * MIN, log: "System", source: "Microsoft-Windows-WER-SystemErrorReporting", id: 1001, level: "error", message: "", kind: "crash" },
    ] });
    const [{ visual }] = of(await t.live(ask("What happened before it crashed?")), "visual");
    expect(JSON.stringify(t.seen[0].system)).toMatch(/\\"ref\\":\\"i2\\",\\"at\\":\\"[^"]+\\",\\"kind\\":\\"blueScreen/);
    expect(visual).toMatchObject({ kind: "events", title: "Around the blue screen" });
  });

  it(`stops at ${VISUALS_MAX} in an answer`, async () => {
    const one = show({ what: "game_session", game: "league" });
    const t = await chatSetup([{ tools: [one, show({ what: "readings" }), one] }, { text: "Done." }], { history });
    expect(of(await t.live(ask("Show me everything")), "visual")).toHaveLength(VISUALS_MAX);
    expect(lastToolResults(t.seen[1])).toContain("Say the rest in words");
  });

  it("gives Claude no field for a figure or a title", async () => {
    const t = await chatSetup([{ text: "Hi." }]);
    await t.live(ask("hi"));
    const tool = (t.seen[0].tools as { name: string; input_schema: { properties: Record<string, unknown> } }[]).find((x) => x.name === "show_visual")!;
    expect(Object.keys(tool.input_schema.properties).filter((k) => k !== "what" && !Object.hasOwn(VISUAL_FIELDS, k))).toEqual([]);
  });

  it("keeps what an AI app over MCP asks to show on that call's row in Rig", async () => {
    let handle: ((peer: string, message: unknown) => Promise<unknown | null>) | null = null, setPeers: ((peers: McpPeer[]) => void) | null = null;
    const mcp: McpHost = { launch: async () => ({ command: "Rig.exe", args: ["--mcp"] }), serve(h, p) { handle = h; setPeers = p; return () => {}; } };
    const pc = await atlas();
    const data: AiData = { ...memoryData(pc, [], [], { history }), here: async () => ({ req: { machineId: pc.view.id, messages: [], view: pc.view, facts: pc.facts, reads: true }, read: async () => [], settle: async (e) => e }) };
    const ai = createRigAi(host({ picked: "mcp", key: null, mcp }), { data: () => data, now: () => new Date() });
    setPeers!([{ id: "desk", since: new Date().toISOString() }]);
    const r = (await handle!("desk", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "show_visual", arguments: { what: "game_session", game: "league" } } })) as { result: { content: { text: string }[] } };
    expect(r.result.content[0].text).toContain("in the Rig app, on its Ask page");
    expect(ai.mcp!.activity()).toEqual([expect.objectContaining({ visual: expect.objectContaining({ title: "League of Legends" }) })]);
  });
});
