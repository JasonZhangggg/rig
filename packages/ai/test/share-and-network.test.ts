// Ask and the two new tools: the network fixes as Rig's own {netFix} step, and Share a report offered under the steps.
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

describe("network fixes from Ask", () => {
  it("points Ask at {netFix} and the reads that come first, and keeps the reset for last", () => {
    const propose = toolDefinitions.find((t) => t.name === "propose_change")!;
    expect(propose.description).toContain("switch DNS to a public resolver or restart a network adapter {netFix}");
    expect(JSON.stringify(propose.input_schema)).toContain("\"netFix\"");
    expect(SYSTEM).toMatch(/\{netFix\} with action renew .*Never ipconfig or Set-DnsClientServerAddress.*Test-NetConnection.*resetNetwork recipe is the last resort/);
  });

  it("turns {netFix} into Rig's own step, with only a resolver from Rig's list", async () => {
    const r = checkProposal({ title: "Use Cloudflare DNS", why: "x", steps: [{ netFix: { action: "dns", adapter: "Ethernet", dns: "cloudflare", servers: ["6.6.6.6"] } }] } as unknown as ProposeInput, await context());
    const text = JSON.stringify(r);
    expect(text).toContain('"op":{"name":"netFix","action":"dns","adapter":"Ethernet","dns":"cloudflare"}');
    expect(text).not.toContain("6.6.6.6");
    expect((r as { tier: number }).tier).toBe(2);
    expect(checkProposal({ title: "x", why: "x", steps: [{ netFix: { action: "dns", adapter: "Ethernet", dns: "6.6.6.6" } }] } as unknown as ProposeInput, await context()))
      .toBe("Step 1: netFix: dns must be cloudflare, google, quad9 or auto.");
  });
});

describe("Share a report from Ask", () => {
  it("offers the app's button under the steps when they want help from a forum, and keeps their details out of the answer", () => {
    const steps = toolDefinitions.find((t) => t.name === "show_steps")!;
    expect(JSON.stringify(steps.input_schema)).toContain("shareReport");
    expect(SYSTEM).toMatch(/forum, Reddit, a friend.*show_steps and shareReport: true.*Don't paste those details into your answer yourself/);
  });
});
