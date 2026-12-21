// Drivers from Ask: a roll back to a version already in Windows' driver store, and old versions removed, as the same
// native steps the Devices tab offers, never a download or a forced delete.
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

const GPU = "PCI\\VEN_10DE&DEV_2783&SUBSYS_51741462&REV_A1\\4&2283F625&0&0019";

describe("drivers from Ask", () => {
  it("tells Ask to switch or remove drivers with Rig's own steps, never a download or a forced delete", () => {
    expect(SYSTEM).toContain("{driverVersion} switches one device to another version of its driver that's already in Windows' driver store");
    expect(SYSTEM).toContain("Never pnputil /delete-driver /force, and nothing downloaded here (a newer driver from the maker is a {download} step).");
    const propose = toolDefinitions.find((t) => t.name === "propose_change")!;
    expect(propose.description).toContain("{driverVersion}");
    expect(propose.description).toContain("{driverCleanup}, never pnputil /delete-driver");
    const schema = JSON.stringify(propose.input_schema);
    expect(schema).toContain("driverVersion");
    expect(schema).toContain("driverCleanup");
  });

  it("turns {driverVersion} into the native step at tier 2, keeping only the device and the package", async () => {
    const r = checkProposal({ title: "Roll back the graphics driver", why: "x", steps: [{ driverVersion: { device: GPU, inf: "OEM31.inf", force: true } }] } as unknown as ProposeInput, await context());
    const text = JSON.stringify(r);
    expect(text).toContain('"op":{"name":"driverVersion"');
    expect(text).toContain('"inf":"oem31.inf"');
    expect(text).not.toContain("force");
    expect((r as { tier: number }).tier).toBe(2);
  });

  it("refuses a driver by path, and a removal without saying whether a copy is kept", async () => {
    const ctx = await context();
    expect(typeof checkProposal({ title: "x", why: "x", steps: [{ driverVersion: { device: GPU, inf: "C:\\Drivers\\nv_dispi.inf" } }] } as unknown as ProposeInput, ctx)).toBe("string");
    expect(typeof checkProposal({ title: "x", why: "x", steps: [{ driverCleanup: { infs: ["oem19.inf"] } }] } as unknown as ProposeInput, ctx)).toBe("string");
    const gone = checkProposal({ title: "x", why: "x", steps: [{ driverCleanup: { infs: ["oem19.inf"], keep: false } }] } as unknown as ProposeInput, ctx);
    expect((gone as { tier: number }).tier).toBe(3);
  });
});
