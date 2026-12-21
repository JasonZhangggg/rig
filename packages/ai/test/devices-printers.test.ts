// Sound, device actions and printers from Ask: the same steps the Devices tab's buttons make, with Rig's own tiers.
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

const tierOf = (r: unknown) => (r as { tier: number }).tier;

describe("sound, devices and printers from Ask", () => {
  it("points Ask at the four steps and at pnputil for a restart, and away from deleting the spool folder", () => {
    const propose = toolDefinitions.find((t) => t.name === "propose_change")!;
    expect(propose.description).toContain("to make a speaker or microphone the default {audioDefault}");
    expect(propose.description).toContain("to clear a printer's stuck jobs or remove a printer {printerAdmin}, never Remove-Item in the spool folder");
    for (const k of ["audioDefault", "bluetoothForget", "printer", "printerAdmin"]) expect(JSON.stringify(propose.input_schema)).toContain(`"${k}"`);
    expect(SYSTEM).toMatch(/pnputil \/restart-device, or pnputil \/remove-device then pnputil \/scan-devices/);
    expect(SYSTEM).toMatch(/Never Remove-Item in the spool folder or Restart-Service Spooler/);
  });

  it("a default speaker is green and keeps only the flow and the endpoint", async () => {
    const r = checkProposal({ title: "Use the headphones", why: "x", steps: [{ audioDefault: { flow: "render", endpoint: "{0.0.0.00000000}.{A1B2C3D4-0000-4000-8000-000000000001}", name: "Headphones" } }] } as unknown as ProposeInput, await context());
    expect(JSON.stringify(r)).toContain('"op":{"name":"audioDefault","flow":"render","endpoint":"{0.0.0.00000000}.{a1b2c3d4-0000-4000-8000-000000000001}"}');
    expect(tierOf(r)).toBe(1);
  });

  it("clearing a printer's jobs is amber, removing one is red, and Windows' own PDF printer is refused", async () => {
    const ctx = await context();
    expect(tierOf(checkProposal({ title: "Clear", why: "x", steps: [{ printerAdmin: { printer: "HP OfficeJet Pro 9015e", action: "clearJobs" } }] } as unknown as ProposeInput, ctx))).toBe(2);
    expect(tierOf(checkProposal({ title: "Remove", why: "x", steps: [{ printerAdmin: { printer: "HP OfficeJet Pro 9015e", action: "remove" } }] } as unknown as ProposeInput, ctx))).toBe(3);
    const pdf = checkProposal({ title: "Remove", why: "x", steps: [{ printerAdmin: { printer: "Microsoft Print to PDF", action: "remove" } }] } as unknown as ProposeInput, ctx);
    expect(pdf).toMatch(/comes with Windows/);
    expect(checkProposal({ title: "Forget", why: "x", steps: [{ bluetoothForget: { address: "nope" } }] } as unknown as ProposeInput, ctx)).toBe("Step 1: bluetoothForget: address must be the device's Bluetooth address, 12 hex digits like A0B1C2D3E4F5.");
  });

  it("a hand-written pnputil restart is a red card", async () => {
    const r = checkProposal({ title: "Restart the controller", why: "x", steps: [{ command: { does: "Restarts the controller.", read: "Get-PnpDevice -InstanceId 'USB\\VID_2DC8&PID_310A\\6&3C4D5E6F&0&4'", run: "pnputil /restart-device 'USB\\VID_2DC8&PID_310A\\6&3C4D5E6F&0&4'", touches: [{ kind: "device", name: "USB\\VID_2DC8&PID_310A\\6&3C4D5E6F&0&4" }] } }] } as unknown as ProposeInput, await context());
    expect(tierOf(r)).toBe(3);
  });
});
