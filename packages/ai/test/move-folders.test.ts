// Moving a folder off a full drive from Ask: Rig's own folder move, never a hand-written copy, and a game's launcher steps.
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

describe("Moving folders from Ask", () => {
  it("points Ask at {moveKnownFolder}, and at OneDrive's and the launcher's own moves", () => {
    const propose = toolDefinitions.find((t) => t.name === "propose_change")!;
    expect(propose.description).toContain("Desktop folder to another drive {moveKnownFolder}");
    expect(JSON.stringify(propose.input_schema)).toContain("moveKnownFolder");
    expect(SYSTEM).toMatch(/\{moveKnownFolder\}.*never Move-Item, robocopy or a symlink.*OneDrive.*launcher's own Move/);
  });

  it("turns {moveKnownFolder} into Rig's own tier 2 step, keeping only the folder and the drive letter", async () => {
    const r = checkProposal({ title: "Move Downloads to D:", why: "x", steps: [{ moveKnownFolder: { folder: "Downloads", to: "d:", script: "robocopy C:\\x D:\\x /MIR" } }] } as unknown as ProposeInput, await context());
    expect(typeof r).toBe("object");
    const text = JSON.stringify(r);
    expect(text).toContain('"op":{"name":"moveKnownFolder","folder":"downloads","to":"D"}');
    expect(text).not.toContain("robocopy");
    expect((r as { tier: number }).tier).toBe(2);
  });

  it("refuses the top of a drive and a folder Rig doesn't move, in plain words", async () => {
    const ctx = await context();
    expect(checkProposal({ title: "x", why: "x", steps: [{ moveKnownFolder: { folder: "videos", to: "D:\\" } }] } as unknown as ProposeInput, ctx))
      .toBe("Step 1: moveKnownFolder: Rig won't move a folder into the top of a drive. Give the drive's letter, and Rig makes a folder for it there.");
    expect(checkProposal({ title: "x", why: "x", steps: [{ moveKnownFolder: { folder: "appdata", to: "D" } }] } as unknown as ProposeInput, ctx))
      .toBe("Step 1: moveKnownFolder: Rig moves only Downloads, Documents, Pictures, Videos, Music and Desktop.");
  });
});
