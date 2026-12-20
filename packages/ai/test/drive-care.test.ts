// Drive care from Ask: the same scan and optimize the storage map's rows offer, and the trim recipe, never a repair.
import { describe, expect, it } from "vitest";
import { buildPC } from "@rig/core";
import { SimulatedLink, fixtures } from "@rig/core/demo";
import { checkProposal, SYSTEM, toolDefinitions, type ChatContext } from "../src/chat";

type ProposeInput = Parameters<typeof checkProposal>[0];

async function context(): Promise<ChatContext> {
  const f = fixtures.atlas;
  const link = new SimulatedLink(f.inv, f.facts, { now: () => Date.now() });
  const [inventory, facts, snap] = await Promise.all([link.inventory(), link.facts(), link.snapshot()]);
  const { findings: _f, ...view } = buildPC(inventory, snap, facts);
  return { view, facts, inventory, live: true, commandSteps: true, recipeSteps: true } as ChatContext;
}

describe("Drive care from Ask", () => {
  it("points Ask at {driveCare} and the trim recipe, and tells it to give a repair as steps", () => {
    const propose = toolDefinitions.find((t) => t.name === "propose_change")!;
    expect(propose.description).toContain("to check a drive for errors or optimize it {driveCare}");
    expect(JSON.stringify(propose.input_schema)).toContain("driveCare");
    expect(SYSTEM).toMatch(/\{driveCare\}.*trim recipe.*Never run chkdsk \/f/);
  });

  it("turns {driveCare} into Rig's own step, keeping only the letter and the action", async () => {
    const r = checkProposal({ title: "Scan D: for errors", why: "x", steps: [{ driveCare: { drive: "d", action: "scan", script: "chkdsk D: /f" } }] } as unknown as ProposeInput, await context());
    expect(typeof r).toBe("object");
    const text = JSON.stringify(r);
    expect(text).toContain('"op":{"name":"driveCare","drive":"D","action":"scan"}');
    expect(text).not.toContain("chkdsk");
    expect((r as { tier: number }).tier).toBe(1);
  });

  it("refuses an action Rig doesn't have, in plain words", async () => {
    const r = checkProposal({ title: "Repair D:", why: "x", steps: [{ driveCare: { drive: "D", action: "repair" } }] } as unknown as ProposeInput, await context());
    expect(r).toBe("Step 1: driveCare: action must be scan, retrim or defrag.");
  });
});
