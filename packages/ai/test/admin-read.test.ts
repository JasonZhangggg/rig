// Look with admin rights, as the model sees it: when to ask for it, and what a read without it says.
import { describe, expect, it } from "vitest";
import { buildPC } from "@rig/core";
import { SimulatedLink, fixtures } from "@rig/core/demo";
import { SYSTEM, fenceRead, runTool, toolDefinitions, type ChatContext, type ToolSession } from "../src/chat";

const FEATURES = "Get-WindowsOptionalFeature -Online -FeatureName NetFx3";
const session = (): ToolSession => ({ tainted: false, proposed: false, recorded: false, added: { logs: 0, scripts: 0 }, sources: new Map(), seen: new Set(), downloads: new Set(), looks: [], question: "", round: 0, resumes: 0 });

async function pc(over: Partial<ChatContext> = {}): Promise<ChatContext> {
  const link = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts, { now: () => Date.now() });
  const [inventory, facts, snap] = await Promise.all([link.inventory(), link.facts(), link.snapshot()]);
  const { findings: _f, ...view } = buildPC(inventory, snap, facts);
  return { view, facts, inventory, live: true, commandSteps: true, recipeSteps: true, ...over };
}

describe("reads with admin rights", () => {
  it("offers admin on read_pc and says when to use it", () => {
    const read = toolDefinitions.find((t) => t.name === "read_pc")!;
    expect(JSON.stringify(read.input_schema)).toContain("Get-WindowsOptionalFeature");
    expect(SYSTEM).toMatch(/read with admin: true: the person sees a small green card, "Look with admin rights"/);
  });

  it("tells the model to look again with admin rights after a read Windows answers only to administrators", () => {
    const asPerson = fenceRead({ id: "r1", kind: "cmdlet", command: FEATURES }, { id: "r1", ok: false, error: "The requested operation requires elevation." }, "Atlas");
    expect(asPerson.content).toMatch(/read it again with admin: true\.$/);
    const asAdmin = fenceRead({ id: "r1", kind: "cmdlet", command: FEATURES, admin: true }, { id: "r1", ok: true, text: "State : Enabled" }, "Atlas");
    expect(asAdmin.content).not.toContain("admin: true");
    expect(asAdmin.content).toContain("with admin rights");
    const plain = fenceRead({ id: "r1", kind: "cmdlet", command: "Get-Service -Name wuauserv" }, { id: "r1", ok: true, text: "Running" }, "Atlas");
    expect(plain.content).not.toContain("admin");
  });

  it("refuses admin on a read that doesn't need it, and passes a real one to the PC with the flag", async () => {
    const asked: unknown[] = [];
    const ctx = await pc({ readNow: async (reads) => { asked.push(...reads); return reads.map((r) => ({ id: r.id, ok: true, text: "State : Enabled" })); } });
    const no = await runTool("read_pc", { kind: "cmdlet", command: "Get-Service -Name wuauserv", admin: true }, ctx, session(), () => {}, new Date());
    expect(JSON.stringify(no)).toContain("doesn't need admin rights");
    const yes = await runTool("read_pc", { kind: "cmdlet", command: FEATURES, admin: true }, ctx, session(), () => {}, new Date());
    expect(yes).toMatchObject({ read: { kind: "cmdlet", command: FEATURES, admin: true } });
  });
});
