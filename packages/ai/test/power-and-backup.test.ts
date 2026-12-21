// Sleep, wake and backups from Ask: the same steps the Sleep and wake tab and the Safety tab offer, and never powercfg
// or shutdown /o as a command.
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

describe("sleep, wake and backups from Ask", () => {
  it("points Ask at {wake}, the wake timer setting, {fileHistory} and the Safety tab's restart", () => {
    const propose = toolDefinitions.find((t) => t.name === "propose_change")!;
    expect(propose.description).toContain("{wake}, never powercfg as a command");
    expect(propose.description).toContain("Wake timers: subgroup SUB_SLEEP, setting RTCWAKE");
    expect(JSON.stringify(propose.input_schema)).toContain("fileHistory");
    expect(SYSTEM).toMatch(/Never powercfg \/devicedisablewake or \/requestsoverride as a command/);
    expect(SYSTEM).toMatch(/Restart into recovery options on the Safety tab.*never propose shutdown \/o/);
    expect(SYSTEM).toContain("Never run wbadmin");
  });

  it("turns {wake} into Rig's own step, keeping only the name and allow", async () => {
    const r = checkProposal({ title: "Stop the network card waking it", why: "x", steps: [{ wake: { device: "Intel(R) Ethernet Controller I225-V", allow: false, run: "powercfg /x" } }] } as unknown as ProposeInput, await context());
    const text = JSON.stringify(r);
    expect(text).toContain('"op":{"name":"wake","device":"Intel(R) Ethernet Controller I225-V","allow":false}');
    expect(text).not.toContain("powercfg");
    expect((r as { tier: number }).tier).toBe(1);
    const app = checkProposal({ title: "Ignore the launcher", why: "x", steps: [{ wake: { app: "PlayHubLauncher.exe", allow: false } }] } as unknown as ProposeInput, await context());
    expect((app as { tier: number }).tier).toBe(2);
  });

  it("turns on File History to a drive, and refuses one that isn't a letter", async () => {
    const r = checkProposal({ title: "Turn on File History", why: "x", steps: [{ fileHistory: { drive: "e:" } }] } as unknown as ProposeInput, await context());
    expect(JSON.stringify(r)).toContain('"op":{"name":"fileHistory","drive":"E"}');
    expect(checkProposal({ title: "x", why: "x", steps: [{ fileHistory: { drive: "\\\\nas\\share" } }] } as unknown as ProposeInput, await context())).toMatch(/^Step 1: fileHistory: A File History step needs drive/);
  });
});
