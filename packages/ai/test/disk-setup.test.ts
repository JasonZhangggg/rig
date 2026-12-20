// Setting up a new drive from Ask: the same op the storage map's Set up this drive makes, only for a disk the PC block
// marks blank, and never a command that partitions or formats.
import { describe, expect, it } from "vitest";
import { buildPC } from "@rig/core";
import { DEMO_NEW_DRIVE, SimulatedLink, fixtures } from "@rig/core/demo";
import { checkProposal, describePC, SYSTEM, toolDefinitions, type ChatContext } from "../src/chat";

type ProposeInput = Parameters<typeof checkProposal>[0];

async function context(): Promise<ChatContext> {
  const f = fixtures.atlas;
  const inv = structuredClone(f.inv);
  inv.disks.push(structuredClone(DEMO_NEW_DRIVE));
  const link = new SimulatedLink(inv, f.facts, { now: () => Date.now() });
  const [inventory, facts, snap] = await Promise.all([link.inventory(), link.facts(), link.snapshot()]);
  const { findings: _f, ...view } = buildPC(inventory, snap, facts);
  return { view, facts, inventory, live: true, commandSteps: true, recipeSteps: true } as ChatContext;
}

const propose = (step: Record<string, unknown>) => ({ title: "Set up the new drive", why: "So it shows in File Explorer.", steps: [{ diskSetup: step }] }) as unknown as ProposeInput;

describe("Setting up a new drive from Ask", () => {
  it("points Ask at {diskSetup} for a blank disk only, and keeps partitioning and formatting never for drives with partitions", () => {
    const tool = toolDefinitions.find((t) => t.name === "propose_change")!;
    expect(tool.description).toContain("to set up a new drive that isn't set up yet {diskSetup}, never a command");
    expect(JSON.stringify(tool.input_schema)).toContain("diskSetup");
    expect(SYSTEM).toMatch(/A disk in the PC block with blank is a new drive.*\{diskSetup\}.*never to wipe or reformat a drive: for a drive that has partitions or files, give the steps with show_steps/);
    expect(SYSTEM).toContain("partitioning or formatting the system drive or any drive that already has partitions");
    expect(SYSTEM).not.toMatch(/boot entries, partitioning or formatting the system drive, or BitLocker/);
  });

  it("shows the new drive's number and serial in the PC block", async () => {
    const block = describePC(await context());
    expect(block).toContain('"blank":{"serial":"S7U4NJ0X402183R","bytes":1000204886016,"style":"raw"}');
  });

  it("turns {diskSetup} into Rig's own red step, keeping only its own fields", async () => {
    const r = checkProposal(propose({ disk: 2, serial: "S7U4NJ0X402183R", fs: "ntfs", label: "Games", script: "diskpart /s wipe.txt" }), await context());
    expect(typeof r).toBe("object");
    const text = JSON.stringify(r);
    expect(text).toContain('"op":{"name":"diskSetup","disk":2,"serial":"S7U4NJ0X402183R","style":"gpt","fs":"ntfs","label":"Games"}');
    expect(text).not.toContain("diskpart");
    expect((r as { tier: number }).tier).toBe(3);
  });

  it("refuses a setup Rig can't make, in plain words", async () => {
    expect(checkProposal(propose({ disk: 2, serial: "S7U4NJ0X402183R", fs: "ntfs", label: "Games", letter: "C" }), await context())).toBe("Step 1: diskSetup: letter must be one drive letter from D to Z.");
    expect(checkProposal(propose({ disk: 2, fs: "ntfs", label: "Games" }), await context())).toMatch(/^Step 1: diskSetup: Windows doesn't report this drive's serial number/);
  });
});
