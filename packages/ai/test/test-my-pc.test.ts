// Test my PC from Ask: a {test} step becomes a card with Start, never a change, and only the Rig app on the PC gets one.
import { describe, expect, it } from "vitest";
import { buildPC, type ChatEvent } from "@rig/core";
import { SimulatedLink, fixtures } from "@rig/core/demo";
import { SYSTEM, describePC, runTool, toolDefinitions, type ChatContext, type ToolSession } from "../src/chat";

async function context(over: Partial<ChatContext> = {}): Promise<ChatContext> {
  const f = fixtures.atlas;
  const link = new SimulatedLink(f.inv, f.facts, { now: () => Date.now() });
  const [inventory, facts, snap] = await Promise.all([link.inventory(), link.facts(), link.snapshot()]);
  const { findings: _f, ...view } = buildPC(inventory, snap, facts);
  return { view, facts, inventory, live: true, commandSteps: true, recipeSteps: true, testSteps: true, ...over } as ChatContext;
}
const session = (): ToolSession => ({ tainted: false, proposed: false, recorded: false, added: { logs: 0, scripts: 0 }, sources: new Map(), seen: new Set(), downloads: new Set(), looks: [], question: "", round: 0, resumes: 0 });

async function propose(steps: unknown[], ctx?: ChatContext) {
  const events: ChatEvent[] = [];
  const s = session();
  const out = await runTool("propose_change", { title: "Test", why: "To see", steps }, ctx ?? await context(), s, (e) => { events.push(e); }, new Date());
  return { out: out as { content: string; isError?: boolean }, events, s };
}

describe("a test from Ask", () => {
  it("tells Ask when to propose a test, and the schema takes one", () => {
    expect(SYSTEM).toContain("propose_change with one {test} step");
    const schema = JSON.stringify(toolDefinitions.find((t) => t.name === "propose_change")!.input_schema);
    expect(schema).toContain("\"test\"");
    expect(schema).toContain("works the processor, the graphics card or both flat out");
  });

  it("a drive test becomes a test card, checked by Rig, with nothing run", async () => {
    const { out, events, s } = await propose([{ test: { kind: "disk", drive: "c:", extra: "format it" } }]);
    expect(out.isError).toBeFalsy();
    expect(events).toEqual([{ type: "test", request: { kind: "disk", drive: "C" } }]);
    expect(out.content).toMatch(/Nothing runs until the person presses Start/);
    expect(s.proposed).toBe(true);
  });

  it("a load test takes 1 to 10 minutes, and goes alone on its card", async () => {
    expect((await propose([{ test: { kind: "load", target: "both", minutes: 45 } }])).out.content).toMatch(/1 to 10/);
    const mixed = await propose([{ test: { kind: "load", target: "cpu" } }, { recipe: { id: "gameMode", params: {} } }]);
    expect(mixed.out).toMatchObject({ isError: true });
    expect(mixed.out.content).toMatch(/alone on its card/);
    expect(mixed.events).toEqual([]);
    expect((await propose([{ test: { kind: "load", target: "cpu" } }])).events).toEqual([{ type: "test", request: { kind: "load", target: "cpu", minutes: 3 } }]);
  });

  it("from the website, or an app that can't run tests, it says where tests run", async () => {
    const web = await propose([{ test: { kind: "disk", drive: "C" } }], await context({ live: false }));
    expect(web.out).toMatchObject({ isError: true });
    expect(web.out.content).toMatch(/Tests run from the Rig app on Atlas/);
    const old = await propose([{ test: { kind: "disk", drive: "C" } }], await context({ testSteps: undefined }));
    expect(old.events).toEqual([]);
  });

  it("the PC block says whether tests can run and holds the latest results in Rig's words", async () => {
    const block = describePC(await context({ tests: [{ at: Date.now(), line: "C: (990 PRO 2 TB) reads at 3,380 MB/s: running at about half the speed it should." }] }));
    expect(block).toContain("\"testSteps\":true");
    expect(block).toContain("reads at 3,380 MB/s: running at about half the speed it should.");
  });
});
