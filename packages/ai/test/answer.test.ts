// Ask in the Rig app on the PC itself: reads run right away and the answer goes on, and Rig's tools work the same for a
// host that calls them one at a time over MCP.
import { describe, expect, it } from "vitest";
import { buildPC, type ChatEvent, type PcRead, type PcReadResult, type ScreenLook } from "@rig/core";
import { SimulatedLink, fixtures } from "@rig/core/demo";
import { answer, runRead, runTool, toolDefinitions, type ChatContext, type ToolSession } from "../src/chat";
import { fakeClaude, type FakeRound } from "../src/testing";

const lookId = "0123456789abcdef0123456789abcdef";
const look: ScreenLook = {
  lookId, path: ["NVIDIA Control Panel", "Change resolution", "Output dynamic range"], value: "Limited", options: ["Limited", "Full"], clean: true, expiresAt: "2099-01-01T00:00:00.000Z",
};
const lookAt = { stage: "look", app: "NVIDIA Control Panel", goal: ["Change resolution", "Output dynamic range"] };
const deleteFolder = {
  does: "Deletes the old installer folder.", read: "Test-Path -Path 'C:\\Installers\\old'", run: "Remove-Item -Path 'C:\\Installers\\old' -Recurse",
  touches: [{ kind: "file", path: "C:\\Installers\\old" }],
};
const gameMode = { kind: "registry", key: "HKCU\\Software\\Microsoft\\GameBar", value: "AutoGameModeEnabled" };

const of = <T extends ChatEvent["type"]>(events: ChatEvent[], type: T) => events.filter((e): e is Extract<ChatEvent, { type: T }> => e.type === type);
const lastToolResults = (seen: { messages: unknown[] }) => JSON.stringify(seen.messages.at(-1));

async function pc(over: Partial<ChatContext> = {}): Promise<ChatContext> {
  const link = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts, { now: () => Date.now() });
  const [inventory, facts, snap] = await Promise.all([link.inventory(), link.facts(), link.snapshot()]);
  const { findings: _f, ...view } = buildPC(inventory, snap, facts);
  return { view, facts, inventory, live: true, commandSteps: true, recipeSteps: true, ...over };
}

/** The Rig app on the PC asks; the PC answers each read with `reply`. */
async function askOnPc(rounds: FakeRound[], reply: (r: PcRead) => PcReadResult) {
  const claude = fakeClaude(rounds);
  const asked: PcRead[][] = [];
  const ctx = await pc({ readNow: async (reads) => { asked.push(reads); return reads.map(reply); } });
  const events: ChatEvent[] = [];
  await answer(claude.client, ctx, { history: [{ from: "you", text: "Is Game Mode on?" }] }, (e) => { events.push(e); });
  return { ...claude, events, asked, ctx };
}

const session = (over: Partial<ToolSession> = {}): ToolSession => ({
  tainted: false, proposed: false, recorded: false, added: { logs: 0, scripts: 0 }, sources: new Map(), seen: new Set(), downloads: new Set(), looks: [], question: "", round: 0, resumes: 0, ...over,
});

describe("reading the PC while answering, from the Rig app on it", () => {
  it("reads right away and answers in the same call, with the PC's answer fenced as data", async () => {
    const t = await askOnPc(
      [{ tool: { name: "read_pc", input: gameMode } }, { text: "Game Mode is on." }],
      (r) => ({ id: r.id, ok: true, text: "AutoGameModeEnabled : 1" }),
    );
    expect(t.asked).toEqual([[{ ...gameMode, id: "tu_1" }]]);
    expect(lastToolResults(t.seen[1])).toContain("<pc-data>\\nAutoGameModeEnabled : 1\\n</pc-data>");
    expect(of(t.events, "reads")).toHaveLength(0);
    expect(of(t.events, "text").map((e) => e.text).join("")).toBe("Game Mode is on.");
    expect(t.events.at(-1)).toEqual({ type: "done" });
  });

  it("tells Claude the PC didn't answer when the read fails on the PC's side", async () => {
    const claude = fakeClaude([{ tool: { name: "read_pc", input: gameMode } }, { text: "I couldn't look." }]);
    const ctx = await pc({ readNow: async () => { throw new Error("helper stopped"); } });
    await answer(claude.client, ctx, { history: [{ from: "you", text: "Is Game Mode on?" }] }, () => {});
    expect(lastToolResults(claude.seen[1])).toContain("The PC didn't answer this read");
  });

  it("still allows only so many reads at once", async () => {
    const t = await askOnPc(
      [{ tools: Array.from({ length: 8 }, () => ({ name: "read_pc", input: gameMode })) }, { text: "." }],
      (r) => ({ id: r.id, ok: true, text: "1" }),
    );
    expect(t.asked[0]).toHaveLength(6);
    expect(lastToolResults(t.seen[1])).toContain("At most 6 reads at a time.");
  });

  it("counts a look that isn't clean as outside text, so a change that can't be undone after it asks for its typed word", async () => {
    const t = await askOnPc(
      [{ tool: { name: "drive_app", input: lookAt } }, { tool: { name: "propose_change", input: { title: "Delete", why: "x", steps: [{ command: deleteFolder }] } } }, { text: "." }],
      (r) => ({ id: r.id, ok: true, text: "", look: { ...look, clean: false } }),
    );
    expect(lastToolResults(t.seen[1])).toContain("this chat now counts as having read outside text");
    expect(lastToolResults(t.seen[2])).toContain("This chat has read outside text and this change can't be undone, so its card says so and asks the person to type a word");
    expect(of(t.events, "proposal")).toMatchObject([{ proposal: { tier: 3, tainted: true } }]);
  });
});

describe("Rig's tools for another host", () => {
  it("lists Rig's own tools, leaving web search and fetch to the host", () => {
    const names = toolDefinitions.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["propose_change", "read_pc", "drive_app", "show_steps", "start_recording", "search_manuals"]));
    expect(names).not.toContain("web_search");
    expect(names).not.toContain("web_fetch");
  });

  it("shows a proposed change as a card for approval in Rig, and refuses a second one", async () => {
    const ctx = await pc();
    const s = session();
    const events: ChatEvent[] = [];
    const emit = (e: ChatEvent) => { events.push(e); };
    const input = { title: "Turn on Game Mode", why: "Smoother games.", steps: [{ fix: { kind: "windows.gameMode", enabled: true } }] };
    expect(await runTool("propose_change", input, ctx, s, emit, new Date())).toEqual({ content: expect.stringContaining("Shown as a card with Review and Not now") });
    expect(of(events, "proposal")[0].proposal).toMatchObject({ title: "Turn on Game Mode", status: "waiting", steps: [{ kind: "fix", call: { kind: "windows.gameMode", enabled: true } }] });
    expect(await runTool("propose_change", input, ctx, s, emit, new Date())).toEqual({ content: "Only one card per answer. Mention the other idea in words.", isError: true });
  });

  it("marks each card with who made it and whether the chat read outside text, and says when Auto may make it", async () => {
    const input = { title: "Turn on Game Mode", why: "Smoother games.", steps: [{ fix: { kind: "windows.gameMode", enabled: true } }] };
    const card = async (over: Partial<ChatContext>, tainted = false) => {
      const events: ChatEvent[] = [];
      const out = await runTool("propose_change", input, await pc(over), session({ tainted }), (e) => { events.push(e); }, new Date());
      return { out, proposal: of(events, "proposal")[0].proposal };
    };
    const auto = { mode: () => "auto" } as unknown as NonNullable<ChatContext["computer"]>;
    const mine = await card({ by: "chat", computer: auto });
    expect(mine.proposal).toMatchObject({ by: "chat" });
    expect(mine.proposal.tainted).toBeUndefined();
    expect(mine.out).toMatchObject({ content: expect.stringContaining("Auto is on, so the app may make this small change on its own") });
    const read = await card({ by: "chat", computer: auto }, true);
    expect(read.proposal).toMatchObject({ by: "chat", tainted: true });
    expect(read.out).toMatchObject({ content: expect.stringContaining("Nothing has changed yet.") });
    expect((await card({ by: "claude-code", computer: auto })).out).toMatchObject({ content: expect.stringContaining("Nothing has changed yet.") });
  });

  it("offers a change that can't be undone once the session has read outside text, marked so its card asks for the typed word", async () => {
    const events: ChatEvent[] = [];
    const out = await runTool("propose_change", { title: "Delete", why: "x", steps: [{ command: deleteFolder }] }, await pc(), session({ tainted: true }), (e) => { events.push(e); }, new Date());
    expect(out).toEqual({ content: expect.stringContaining("This chat has read outside text and this change can't be undone, so its card says so and asks the person to type a word") });
    expect(of(events, "proposal")).toMatchObject([{ proposal: { tier: 3, tainted: true } }]);
    // A hard block stays refused, whatever the session has read.
    const blocked = await runTool("propose_change", { title: "Keys", why: "x", steps: [{ command: { ...deleteFolder, run: "cmdkey /list" } }] }, await pc(), session({ tainted: true }), () => {}, new Date());
    expect(blocked).toMatchObject({ isError: true, content: expect.stringContaining("reads or changes saved passwords") });
  });

  it("hands a read back to the host, which runs it on the PC and gets the same fenced answer", async () => {
    const ctx = await pc({ readNow: async (reads) => reads.map((r) => ({ id: r.id, ok: true, text: "AutoGameModeEnabled : 1" })) });
    const s = session();
    const out = await runTool("read_pc", gameMode, ctx, s, () => {}, new Date());
    expect(out).toEqual({ read: gameMode });
    if (!("read" in out)) throw new Error("expected a read");
    const read = await runRead(out.read, "call_1", ctx, s);
    expect(read.isError).toBeUndefined();
    expect(read.content).toContain(`What Rig read on ${ctx.view.name}`);
    expect(read.content).toContain("<pc-data>\nAutoGameModeEnabled : 1\n</pc-data>");
  });

  it("taints the session from a look that isn't clean, through the same read", async () => {
    const ctx = await pc({ readNow: async (reads) => reads.map((r) => ({ id: r.id, ok: true, text: "", look: { ...look, clean: false } })) });
    const s = session();
    const out = await runTool("drive_app", lookAt, ctx, s, () => {}, new Date());
    if (!("read" in out)) throw new Error("expected a read");
    await runRead(out.read, "call_1", ctx, s);
    expect(s.tainted).toBe(true);
    expect(s.looks).toEqual([{ ...look, clean: false }]);
  });
});
