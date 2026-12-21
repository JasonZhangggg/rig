// Making room from Ask: Windows' own Disk Cleanup and the Recycle Bin are Rig's own steps, never a hand-written delete.
import { describe, expect, it } from "vitest";
import { buildPC } from "@rig/core";
import { SimulatedLink, fixtures } from "@rig/core/demo";
import { checkProposal, SYSTEM as systemPrompt, toolDefinitions, type ChatContext } from "../src/chat";

type ProposeInput = Parameters<typeof checkProposal>[0];

async function context(): Promise<ChatContext> {
  const f = fixtures.atlas;
  const link = new SimulatedLink(f.inv, f.facts, { now: () => Date.now() });
  const [inventory, facts, snap] = await Promise.all([link.inventory(), link.facts(), link.snapshot()]);
  const { findings: _f, ...view } = buildPC(inventory, snap, facts);
  return { view, facts, inventory, live: true, commandSteps: true, recipeSteps: true } as ChatContext;
}

const propose = async (steps: unknown[]) => checkProposal({ title: "Free up space", why: "x", steps } as unknown as ProposeInput, await context());

describe("Making room from Ask", () => {
  it("tells Ask to use {cleanup} and {recycle}, never Remove-Item or cleanmgr", () => {
    const tool = toolDefinitions.find((t) => t.name === "propose_change")!;
    expect(tool.description).toContain("Windows' own Disk Cleanup {cleanup}");
    expect(tool.description).toContain("{recycle}");
    expect(JSON.stringify(tool.input_schema)).toContain("deliveryOptimization");
    expect(systemPrompt).toMatch(/never Remove-Item, cleanmgr, DISM or a delete in the Windows or Program Files folders/);
    expect(systemPrompt).toMatch(/the space only comes back once the bin is emptied/);
  });

  it("turns {cleanup} into Windows' Disk Cleanup at amber, and the previous Windows into a red card of its own", async () => {
    const amber = await propose([{ cleanup: { places: ["temp", "deliveryOptimization"] } }]);
    expect(JSON.stringify(amber)).toContain('"op":{"name":"cleanup","places":["temp","deliveryOptimization"]}');
    expect((amber as { tier: number }).tier).toBe(2);
    const red = await propose([{ cleanup: { places: ["windowsOld"] } }]);
    expect((red as { tier: number }).tier).toBe(3);
    expect(typeof await propose([{ cleanup: { places: ["windowsOld", "temp"] } }])).toBe("string");
  });

  it("sends the person's own files to the Recycle Bin with undo, and refuses Windows' folders", async () => {
    const send = await propose([{ recycle: { action: "send", paths: ["D:\\Videos\\old.mp4"] } }]);
    expect((send as { tier: number }).tier).toBe(2);
    expect(String(await propose([{ recycle: { action: "send", paths: ["C:\\Windows\\Temp"] } }]))).toMatch(/Windows' or your apps' own/);
    expect((await propose([{ recycle: { action: "empty" } }]) as { tier: number }).tier).toBe(3);
  });
});
