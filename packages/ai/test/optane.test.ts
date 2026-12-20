// Intel Optane Memory in Ask: the facts and each option's steps in the PC block, and the line that says how to use them.
import { describe, expect, it } from "vitest";
import { buildPC } from "@rig/core";
import { SimulatedLink, fixtures } from "@rig/core/demo";
import { SYSTEM, describePC, type ChatContext } from "../src/chat";

async function context(f = fixtures.forge): Promise<ChatContext> {
  const link = new SimulatedLink(f.inv, f.facts, { now: () => Date.now() });
  const [inventory, facts, snap] = await Promise.all([link.inventory(), link.facts(), link.snapshot()]);
  const { findings: _f, ...view } = buildPC(inventory, snap, facts);
  return { view, facts, inventory, live: true, commandSteps: true, recipeSteps: true } as ChatContext;
}

describe("Optane in Ask", () => {
  it("tells Ask what an Optane module is, how its state is read, and to give its options as steps, never a mode change", () => {
    expect(SYSTEM).toMatch(/Intel Optane Memory module \(the PC block's optane\) is a small, very fast cache/);
    expect(SYSTEM).toMatch(/can't speed up an NVMe drive/);
    expect(SYSTEM).toMatch(/give that option's steps from the PC block with show_steps/);
    expect(SYSTEM).toMatch(/Never offer a command, a \{firmware\} step or Intel's command-line tool for it/);
  });

  it("puts the module, its state, the SATA mode and each option's steps in the PC block", async () => {
    const block = JSON.parse(describePC(await context()).split("\n")[1]) as Record<string, unknown>;
    const optane = block.optane as Record<string, any>;
    expect(optane).toMatchObject({ module: "Intel Optane Memory M10 16 GB", state: "off", sataMode: "ahci", intelApps: [] });
    expect(optane.windowsDrive).toMatchObject({ media: "nvme", canSpeedUp: false });
    expect(Object.keys(optane.options)).toEqual(["extra", "setup"]);
    expect(optane.options.setup.button).toBe("Set up acceleration");
    expect(optane.options.setup.steps[0]).toMatch(/^Back up everything: Intel says switching SATA mode from AHCI to RAID/);
    // The BIOS step's number, so the restart sits there and not after the reinstall; the extra drive never goes into the BIOS.
    expect(optane.options.setup.firmwareStep).toBe(3);
    expect(optane.options.setup.steps[2]).toMatch(/^With the backup and USB ready, restart into the BIOS/);
    expect(optane.options.extra.firmwareStep).toBeUndefined();
    expect((block.hardware as Record<string, any>).storageController).toMatchObject({ mode: "ahci", driver: "storahci" });
  });

  it("leaves Optane out for a PC without one", async () => {
    expect(describePC(await context(fixtures.atlas))).not.toMatch(/"optane"/);
  });
});
