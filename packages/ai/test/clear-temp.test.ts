// Clearing temp files: Ask proposes the same step the Windows settings page offers, at Rig's strongest check.
import { describe, expect, it } from "vitest";
import { buildPC } from "@rig/core";
import { SimulatedLink, fixtures } from "@rig/core/demo";
import { checkProposal, toolDefinitions, type ChatContext } from "../src/chat";

type ProposeInput = Parameters<typeof checkProposal>[0];

async function context(): Promise<ChatContext> {
  const f = fixtures.atlas;
  const link = new SimulatedLink(f.inv, f.facts, { now: () => Date.now() });
  const [inventory, facts, snap] = await Promise.all([link.inventory(), link.facts(), link.snapshot()]);
  const { findings: _f, ...view } = buildPC(inventory, snap, facts);
  return { view, facts, inventory, live: true, commandSteps: true, recipeSteps: true } as ChatContext;
}

describe("Clearing temp files from Ask", () => {
  it("tells Ask to use {clearTemp}, not a hand-written delete", () => {
    const propose = toolDefinitions.find((t) => t.name === "propose_change")!;
    expect(propose.description).toContain("to clear the person's temp files {clearTemp}");
    expect(JSON.stringify(propose.input_schema)).toContain("clearTemp");
  });

  it("turns {clearTemp} into the page's own step at tier 3, dropping anything sent with it", async () => {
    const r = checkProposal({ title: "Clear temp files", why: "x", steps: [{ clearTemp: { path: "C:\\Windows" } }] } as unknown as ProposeInput, await context());
    expect(typeof r).toBe("object");
    const text = JSON.stringify(r);
    expect(text).toContain('"op":{"name":"clearTemp"}');
    expect(text).not.toContain("C:\\\\Windows");
    expect((r as { tier: number }).tier).toBe(3);
  });
});
