// "Do I have a virus?" and "which driver caused my blue screen?" from Ask: the Defender scan step, the threat reads at
// tier 0, the crash read's likely driver, and never MpCmdRun or a hosts file write as a command.
import { describe, expect, it } from "vitest";
import { buildPC, checkScript, LOG_RULES } from "@rig/core";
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

describe("security check-up and blue screens from Ask", () => {
  it("points Ask at {defenderScan}, the threat reads, the crash read's likely driver and the Safety tab", () => {
    const propose = toolDefinitions.find((t) => t.name === "propose_change")!;
    expect(propose.description).toContain("to scan with Microsoft Defender {defenderScan}, never MpCmdRun as a command");
    expect(JSON.stringify(propose.input_schema)).toContain("defenderScan");
    expect(SYSTEM).toContain("Get-MpThreatDetection with Get-MpThreat");
    expect(SYSTEM).toMatch(/Rig never writes the hosts file: to put it back, give the steps with show_steps/);
    expect(SYSTEM).toMatch(/likelyDriver, the driver file the dump points at/);
    expect(LOG_RULES.sources.crashes.says).toContain("likelyDriver");
  });

  it("turns {defenderScan} into Rig's own green step, keeping only the kind of scan", async () => {
    const r = checkProposal({ title: "Scan for viruses", why: "x", steps: [{ defenderScan: { scan: "quick", run: "MpCmdRun -Restore -All" } }] } as unknown as ProposeInput, await context());
    const text = JSON.stringify(r);
    expect(text).toContain('"op":{"name":"defenderScan","scan":"quick"}');
    expect(text).not.toContain("Restore");
    expect((r as { tier: number }).tier).toBe(1);
    expect(checkProposal({ title: "x", why: "x", steps: [{ defenderScan: { scan: "offline" } }] } as unknown as ProposeInput, await context())).toMatch(/^Step 1: defenderScan: scan must be quick or full/);
  });

  it("reads Defender's threat history without asking, at tier 0", () => {
    for (const script of ["Get-MpThreatDetection", "Get-MpThreat | Select-Object -Property ThreatName, SeverityID"]) {
      expect(checkScript(script, "read")).toMatchObject({ status: "allowed", tier: 0 });
    }
  });
});
