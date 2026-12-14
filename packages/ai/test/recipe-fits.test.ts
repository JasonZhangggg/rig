// Settings meant for some PCs: Ask leaves them off a card for the others, with the reason.
import { describe, expect, it } from "vitest";
import { buildPC } from "@rig/core";
import { SimulatedLink, fixtures } from "@rig/core/demo";
import { checkProposal, type ChatContext } from "../src/chat";

type ProposeInput = Parameters<typeof checkProposal>[0];

async function context(name: keyof typeof fixtures): Promise<ChatContext> {
  const f = fixtures[name];
  const link = new SimulatedLink(f.inv, f.facts, { now: () => Date.now() });
  const [inventory, facts, snap] = await Promise.all([link.inventory(), link.facts(), link.snapshot()]);
  const { findings: _f, ...view } = buildPC(inventory, snap, facts);
  return { view, facts, inventory, live: true, commandSteps: true, recipeSteps: true } as ChatContext;
}
const card = (id: string, params: Record<string, unknown>) => ({ title: "Change", why: "x", steps: [{ recipe: { id, params } }] }) as unknown as ProposeInput;

describe("settings meant for some PCs", () => {
  it("leaves turning hibernation off out on a laptop, and says why", async () => {
    const r = checkProposal(card("hibernation", { state: "off" }), await context("pebble"));
    expect(r).toMatch(/^Step 1: recipe: hibernation isn't meant for .+ \(not for laptops\)/);
  });
  it("still offers turning hibernation back on on a laptop", async () => {
    expect(typeof checkProposal(card("hibernation", { state: "on" }), await context("pebble"))).not.toBe("string");
  });
  it("offers turning hibernation off on a desktop", async () => {
    expect(typeof checkProposal(card("hibernation", { state: "off" }), await context("atlas"))).not.toBe("string");
  });
  it("adds the Ultimate Performance plan only on a desktop, where the card names its cost", async () => {
    expect(checkProposal(card("ultimatePlan", {}), await context("pebble"))).toMatch(/^Step 1: recipe: ultimatePlan isn't meant for .+ \(not for laptops\)/);
    expect(typeof checkProposal(card("ultimatePlan", {}), await context("atlas"))).not.toBe("string");
  });
  it("offers the battery percentage only on a laptop", async () => {
    expect(checkProposal(card("batteryPercent", { state: "shown" }), await context("atlas"))).toMatch(/\(only for laptops\)/);
    expect(typeof checkProposal(card("batteryPercent", { state: "shown" }), await context("comet"))).not.toBe("string");
  });
});
