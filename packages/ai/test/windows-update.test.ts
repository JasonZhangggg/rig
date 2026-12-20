// Windows Update from Ask: the same install, hide, pause and uninstall the Safety tab offers, by Windows Update's own ids
// and KB numbers from the PC block, never wusa or a command.
import { describe, expect, it } from "vitest";
import { buildPC } from "@rig/core";
import { SimulatedLink, fixtures } from "@rig/core/demo";
import { checkProposal, describePC, SYSTEM, toolDefinitions, type ChatContext } from "../src/chat";

type ProposeInput = Parameters<typeof checkProposal>[0];
const LCU = "6f1c2a7e-3b4d-4c5e-8f90-1a2b3c4d5e6f";

async function context(): Promise<ChatContext> {
  const f = fixtures.atlas;
  const link = new SimulatedLink(f.inv, f.facts, { now: () => Date.now() });
  const [inventory, facts, snap] = await Promise.all([link.inventory(), link.facts(), link.snapshot()]);
  const { findings: _f, ...view } = buildPC(inventory, snap, facts);
  return { view, facts, inventory, live: true, commandSteps: true, recipeSteps: true, now: new Date(1795000000000) } as ChatContext;
}

describe("Windows Update from Ask", () => {
  it("points Ask at {windowsUpdate}, never wusa, and says Rig never restarts the PC", () => {
    const propose = toolDefinitions.find((t) => t.name === "propose_change")!;
    expect(propose.description).toContain("for Windows Update (install, hide, pause, resume or uninstall an update) {windowsUpdate}");
    expect(JSON.stringify(propose.input_schema)).toContain("windowsUpdate");
    expect(SYSTEM).toMatch(/\{windowsUpdate\}, never wusa.*never restarts the PC/);
  });

  it("gives the PC block the waiting updates by id and KB, and which recent ones can be uninstalled, without their titles", async () => {
    const block = describePC(await context());
    const data = JSON.parse(block.split("\n")[1]);
    expect(data.windowsUpdate.restartPending).toBe(true);
    expect(data.windowsUpdate.waiting[0]).toEqual({ id: LCU, kb: "5050575", kind: "security", mb: 672, restart: true });
    expect(data.windowsUpdate.recent.find((u: { kb?: string }) => u.kb === "5046617")).toMatchObject({ kind: "security", canUninstall: true });
    expect(data.windowsUpdate.recent.find((u: { kb?: string }) => u.kb === "2267602")).toMatchObject({ kind: "definition", canUninstall: false });
    expect(block).not.toContain("Cumulative Update");
    expect(block).not.toContain("Realtek");
  });

  it("turns an install into Rig's own step at tier 2, keeping only the action and the ids", async () => {
    const r = checkProposal({ title: "Install the security update", why: "x", steps: [{ windowsUpdate: { action: "install", ids: [LCU.toUpperCase()], script: "wusa /uninstall /kb:1" } }] } as unknown as ProposeInput, await context());
    expect(typeof r).toBe("object");
    const text = JSON.stringify(r);
    expect(text).toContain(`"op":{"name":"windowsUpdate","action":"install","ids":["${LCU}"]}`);
    expect(text).not.toContain("wusa");
    expect((r as { tier: number }).tier).toBe(2);
  });

  it("makes an uninstall the red card, by its KB number alone", async () => {
    const r = checkProposal({ title: "Uninstall KB5046617", why: "x", steps: [{ windowsUpdate: { action: "uninstall", kb: "KB5046617" } }] } as unknown as ProposeInput, await context());
    expect(JSON.stringify(r)).toContain('"op":{"name":"windowsUpdate","action":"uninstall","kb":"5046617"}');
    expect((r as { tier: number }).tier).toBe(3);
  });

  it("refuses a pause longer than Settings allows, in plain words", async () => {
    const r = checkProposal({ title: "Pause updates", why: "x", steps: [{ windowsUpdate: { action: "pause", weeks: 8 } }] } as unknown as ProposeInput, await context());
    expect(r).toBe("Step 1: windowsUpdate: weeks must be a whole number from 1 to 5.");
  });
});
