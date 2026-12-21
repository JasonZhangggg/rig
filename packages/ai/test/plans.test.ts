// Plans from Ask: the tool, Rig's checks of each step (its tier is Rig's own), the restart and check steps, and where a
// plan can't be offered.
import { describe, expect, it } from "vitest";
import { buildPC, type ChatEvent, type Plan } from "@rig/core";
import { SimulatedLink, fixtures } from "@rig/core/demo";
import { checkPlan, describePC, runTool, SYSTEM, toolDefinitions, type ChatContext, type ToolSession } from "../src/chat";

async function context(extra: Partial<ChatContext> = {}): Promise<ChatContext> {
  const f = fixtures.atlas;
  const link = new SimulatedLink(f.inv, f.facts, { now: () => Date.now() });
  const [inventory, facts, snap] = await Promise.all([link.inventory(), link.facts(), link.snapshot()]);
  const { findings: _f, ...view } = buildPC(inventory, snap, facts);
  return { view, facts, inventory, live: true, commandSteps: true, recipeSteps: true, planSteps: true, ...extra } as ChatContext;
}
const session = (): ToolSession => ({ tainted: false, proposed: false, recorded: false, added: { logs: 0, scripts: 0 }, sources: new Map(), seen: new Set(), downloads: new Set(), looks: [], question: "", round: 0, resumes: 0 });

const gameMode = { fix: { kind: "windows.gameMode", enabled: true } };
const check = { check: { reads: [{ label: "Game Mode", read: { kind: "registry", key: "HKCU\\Software\\Microsoft\\GameBar", value: "AutoGameModeEnabled" } }] } };
const red = { command: { does: "Sets a network metric.", read: "Get-NetIPConfiguration -InterfaceAlias Ethernet", run: "Set-NetIPInterface -InterfaceAlias Ethernet -InterfaceMetric 10", touches: [{ kind: "other", name: "Ethernet metric" }] } };

describe("propose_plan", () => {
  it("is offered with change steps, a restart and a check, and the prompt says when to use it", () => {
    const tool = toolDefinitions.find((t) => t.name === "propose_plan")!;
    const schema = JSON.stringify(tool.input_schema);
    for (const k of ["\"restart\"", "\"check\"", "\"reads\"", "\"label\"", "\"registry\"", "\"fix\"", "\"firmware\""]) expect(schema).toContain(k);
    expect(schema).not.toContain("\"test\"");
    expect(tool.description).toContain("a red step and the restart always ask on their own");
    expect(SYSTEM).toContain("propose a plan with propose_plan instead of a card");
    expect(SYSTEM).toContain("That is the only way Rig restarts the PC for a fix.");
  });

  it("checks each step alone, keeps Rig's tier for each, and makes the restart Rig's own op", async () => {
    const p = checkPlan({ title: "Fix it", why: "So it works.", steps: [gameMode, red, { restart: true }, check] }, await context()) as Plan;
    expect(typeof p).toBe("object");
    expect(p.items.map((i) => (i.kind === "change" ? [i.step.kind, i.tier] : ["check", i.reads.length]))).toEqual([["fix", 1], ["command", 3], ["native", 3], ["check", 1]]);
    expect(p.items[2]).toMatchObject({ step: { kind: "native", op: { name: "restart" } } });
    // The fix's row is Rig's own reading of the PC.
    expect((p.items[0] as { rows: string[][] }).rows[0][0]).toBe("Game Mode");
  });

  it("refuses what doesn't belong in a plan, in words the model can act on", async () => {
    const ctx = await context();
    const no = (steps: unknown[]) => checkPlan({ title: "t", why: "", steps }, ctx) as string;
    expect(no([gameMode])).toMatch(/2 to 8 steps/);
    expect(no([gameMode, { restart: true, fix: gameMode.fix }])).toMatch(/^Step 2 must be exactly one of/);
    expect(no([gameMode, { restart: "yes" }])).toMatch(/^Step 2: a restart step is \{restart: true\}/);
    expect(no([gameMode, { test: { kind: "disk", drive: "C:" } }])).toMatch(/^Step 2: a test goes alone/);
    expect(no([{ safeMode: { on: true } }, { restart: true }])).toMatch(/^Step 1: Safe Mode goes on a card of its own/);
    expect(no([gameMode, { memoryTest: { when: "restartNow" } }])).toMatch(/nextRestart.*\{restart: true\}/);
    expect(no([gameMode, { recipe: { id: "repairSystemFiles", params: {} } }])).toMatch(/^Step 2: a repair recipe goes on a card of its own/);
    expect(no([gameMode, { command: { does: "x", read: "Get-Date", run: "Add-MpPreference -ExclusionPath 'D:\\Games'", touches: [] } }])).toMatch(/^Step 2 was refused/);
    expect(no([gameMode, { check: { reads: [{ label: "Log", read: { kind: "log", source: "crashes" } }] } }])).toMatch(/not a log/);
    expect(no([gameMode, { fix: { kind: "windows.gameMode" } }])).toMatch(/^Step 2: /);
  });

  it("holds a plan's download to an address read in this answer, as a card does", async () => {
    const ctx = await context();
    const file = "https://download.msi.com/dvr_exe/mb/intel_rst_w10.zip";
    const download = { download: { url: file, name: "Intel RST driver" } };
    expect(checkPlan({ title: "t", why: "", steps: [download, { restart: true }] }, ctx) as string).toMatch(/^Step 1: download: .*read on a maker's page/);
    const p = checkPlan({ title: "t", why: "", steps: [download, { restart: true }] }, ctx, false, [], new Set([file])) as Plan;
    expect(p.items[0]).toMatchObject({ kind: "change", step: { kind: "native", op: { name: "download", url: file } } });
  });

  it("is only for the Rig app on the PC, new enough to show plans", async () => {
    expect(checkPlan({ steps: [gameMode, check] }, await context({ planSteps: false }))).toMatch(/newer Rig app/);
    expect(checkPlan({ steps: [gameMode, check] }, await context({ live: false }))).toMatch(/not the website/);
    expect(describePC(await context())).toContain("\"planSteps\":true");
  });

  it("shows one plan card per answer, and marks a plan made after outside text", async () => {
    const ctx = await context();
    const events: ChatEvent[] = [];
    const s = { ...session(), tainted: true };
    const out = await runTool("propose_plan", { title: "Fix stutter", why: "x", steps: [gameMode, { restart: true }, check] }, ctx, s, (e) => { events.push(e); }, new Date());
    expect(out).toMatchObject({ content: expect.stringContaining("Shown as a plan card with 3 steps") });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "plan", plan: { title: "Fix stutter", status: "waiting", tainted: true } });
    const again = await runTool("propose_plan", { title: "Again", why: "x", steps: [gameMode, check] }, ctx, s, () => {}, new Date());
    expect(again).toMatchObject({ isError: true, content: expect.stringContaining("Only one card per answer") });
    const card = await runTool("propose_change", { title: "x", why: "x", steps: [gameMode] }, ctx, s, () => {}, new Date());
    expect(card).toMatchObject({ isError: true });
  });
});
