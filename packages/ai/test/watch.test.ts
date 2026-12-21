// watch_for: Ask sets up a watch the Rig app on the PC keeps.
import { describe, expect, it } from "vitest";
import { buildPC, type Change, type ChatEvent } from "@rig/core";
import { SimulatedLink, fixtures } from "@rig/core/demo";
import { SYSTEM, describePC, runTool, type ChatContext, type ToolSession } from "../src/chat";

const session = (): ToolSession => ({ tainted: false, proposed: false, recorded: false, added: { logs: 0, scripts: 0 }, sources: new Map(), seen: new Set(), downloads: new Set(), looks: [], question: "", round: 0, resumes: 0 });
const change = { id: "c1", title: "Roll back the graphics driver", at: "2026-12-20T10:00:00.000Z", by: "rig", status: "applied", why: "", diff: [], result: "", applied: [] } as unknown as Change;

async function pc(over: Partial<ChatContext> = {}): Promise<ChatContext> {
  const link = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts, { now: () => Date.now() });
  const [inventory, facts, snap] = await Promise.all([link.inventory(), link.facts(), link.snapshot()]);
  const { findings: _f, ...view } = buildPC(inventory, snap, facts);
  return { view, facts, inventory, live: true, commandSteps: true, recipeSteps: true, ...over };
}

describe("watch_for", () => {
  it("sends a check back for a change to the PC, once per answer", async () => {
    const events: ChatEvent[] = [];
    const ctx = await pc({ watches: [], changes: [change] });
    const s = session();
    const out = await runTool("watch_for", { what: "driverReset", mode: "check", change_id: "c1" }, ctx, s, (e) => { events.push(e); }, new Date("2026-12-21T12:00:00Z"));
    expect(JSON.stringify(out)).toContain("counts graphics driver resets since \\\"Roll back the graphics driver\\\"");
    expect(events).toMatchObject([{ type: "watch", watch: { what: "driverReset", mode: "check", change: { id: "c1" }, endsAt: Date.parse("2026-12-28T12:00:00Z") } }]);
    const again = await runTool("watch_for", { what: "blueScreen", mode: "tell" }, ctx, s, () => {}, new Date());
    expect(again).toMatchObject({ isError: true });
  });

  it("can watch a custom log added in the same answer", async () => {
    const events: ChatEvent[] = [];
    const ctx = await pc({ watches: [], probes: [] });
    const s = session();
    await runTool("add_custom_log", { label: "GPU over 90", source: { kind: "sensor", match: "GPU Hot Spot" }, every_seconds: 0, fast_seconds: 5, when: { metric: "gpuTemp", op: ">", value: 90 }, hours: 24 }, ctx, s, (e) => { events.push(e); }, new Date());
    const id = (events[0] as Extract<ChatEvent, { type: "probe"; op: "add" }>).probe.id;
    const out = await runTool("watch_for", { what: "log", mode: "tell", log: id, label: "GPU over 90°C", days: 1 }, ctx, s, (e) => { events.push(e); }, new Date());
    expect(out).not.toMatchObject({ isError: true });
    expect(events[1]).toMatchObject({ type: "watch", watch: { what: "log", log: id } });
  });

  it("is only offered from the Rig app on the PC, which lists its watches in the PC block", async () => {
    expect(await runTool("watch_for", { what: "blueScreen", mode: "tell" }, await pc(), session(), () => {}, new Date())).toMatchObject({ isError: true });
    expect(describePC(await pc({ watches: [] }))).toContain('"watches":[]');
    expect(SYSTEM).toContain("watch_for");
  });
});
