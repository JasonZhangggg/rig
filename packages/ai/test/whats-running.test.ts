// Ending a frozen or hogging app from Ask: Rig's own step with the app's program and ids, never Stop-Process or
// taskkill, and never Windows' own processes or Rig itself.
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

describe("Ending an app from Ask", () => {
  it("points Ask at {appProcess} with a read of Get-Process first, lower before end, and never Stop-Process", () => {
    const propose = toolDefinitions.find((t) => t.name === "propose_change")!;
    expect(propose.description).toContain("to end an app that's frozen or hogging the PC or lower its priority {appProcess}, never Stop-Process or taskkill");
    expect(JSON.stringify(propose.input_schema)).toContain("appProcess");
    expect(SYSTEM).toMatch(/read Get-Process first .*\{appProcess\} with lower .*end only for an app that isn't responding.*restartExplorer, never end\. Never Stop-Process or taskkill\./);
  });

  it("turns {appProcess} into Rig's own step, keeping only the program and ids", async () => {
    const r = checkProposal({ title: "End Excel", why: "x", steps: [{ appProcess: { action: "end", exe: "EXCEL.EXE", pids: [9120], force: true } }] } as unknown as ProposeInput, await context());
    expect(typeof r).toBe("object");
    expect(JSON.stringify(r)).toContain('"op":{"name":"appProcess","action":"end","exe":"EXCEL.EXE","pids":[9120]}');
    expect((r as { tier: number }).tier).toBe(2);
    const low = checkProposal({ title: "Lower HandBrake", why: "x", steps: [{ appProcess: { action: "lower", exe: "HandBrake.exe", pids: [7412] } }] } as unknown as ProposeInput, await context());
    expect((low as { tier: number }).tier).toBe(1);
  });

  it("refuses Windows' own processes and Rig itself, in plain words", async () => {
    // Another priority and the cores carry what to set, and Realtime is never one of them.
    const at = async (appProcess: Record<string, unknown>) => JSON.stringify(checkProposal({ title: "x", why: "x", steps: [{ appProcess: { exe: "chrome.exe", pids: [5208], ...appProcess } }] } as unknown as ProposeInput, await context()));
    expect(await at({ action: "priority", to: "High" })).toContain('"action":"priority","exe":"chrome.exe","pids":[5208],"to":"High"');
    expect(await at({ action: "cores", cores: [0, 1] })).toContain('"cores":[0,1]');
    expect(await at({ action: "priority", to: "Realtime" })).toMatch(/to must be High/);
    expect(checkProposal({ title: "x", why: "x", steps: [{ appProcess: { action: "end", exe: "lsass.exe", pids: [700] } }] } as unknown as ProposeInput, await context()))
      .toBe("Step 1: appProcess: lsass.exe is part of Windows itself, so Rig leaves it alone: ending it or changing its priority can crash Windows or sign you out.");
    expect(checkProposal({ title: "x", why: "x", steps: [{ appProcess: { action: "end", exe: "rig.exe", pids: [700] } }] } as unknown as ProposeInput, await context()))
      .toBe("Step 1: appProcess: That's Rig itself, so Rig won't end it or change its priority.");
  });
});
