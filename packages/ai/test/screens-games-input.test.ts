// Screens, keyboard and mouse, and Ready for games from Ask: the {display}, {input} and {directx} steps keep only Rig's
// own fields, the reads that come first, and what the prompt tells Ask about each.
import { describe, expect, it } from "vitest";
import { buildPC, checkRead, checkStep, helperStep, type RecipeStep } from "@rig/core";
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

const propose = async (steps: unknown[]) => checkProposal({ title: "x", why: "x", steps } as unknown as ProposeInput, await context());

describe("Screens, keyboard and mouse, and games from Ask", () => {
  it("names the three steps and the two reads, and says a screen change asks to be kept", () => {
    const tool = toolDefinitions.find((t) => t.name === "propose_change")!;
    expect(tool.description).toContain("{display}");
    expect(tool.description).toContain("{input}");
    expect(tool.description).toContain("{directx}");
    for (const k of ["display", "input", "directx"]) expect(JSON.stringify(tool.input_schema)).toContain(`"${k}"`);
    const read = toolDefinitions.find((t) => t.name === "read_pc")!;
    expect(JSON.stringify(read.input_schema)).toContain('"screens","input"');
    expect(SYSTEM).toMatch(/read_pc kind screens.*\{display\}.*goes back by itself in 15 seconds/);
    expect(SYSTEM).toMatch(/types the wrong characters.*hotkey none or removing the keyboard/);
    expect(SYSTEM).toMatch(/hags recipe.*backgroundRecording recipe.*\{directx\}/);
    expect(checkRead({ kind: "screens" })).toEqual({ kind: "screens" });
    expect(checkRead({ kind: "input" })).toEqual({ kind: "input" });
  });

  it("turns each into Rig's own green step, dropping anything else", async () => {
    const display = JSON.stringify(await propose([{ display: { screen: "LG 27GP850", set: "mode", width: 2560, height: 1440, hz: 165, script: "x" } }]));
    expect(display).toContain('"op":{"name":"display","screen":"LG 27GP850","set":"mode","width":2560,"height":1440,"hz":165}');
    const input = await propose([{ input: { set: "hotkey", key: "none", extra: 1 } }]);
    expect(JSON.stringify(input)).toContain('"op":{"name":"input","set":"hotkey","key":"none"}');
    expect((input as { tier: number }).tier).toBe(1);
    const dx = JSON.stringify(await propose([{ directx: { setting: "windowedGames", on: true } }]));
    expect(dx).toContain('"op":{"name":"directx","setting":"windowedGames","on":true}');
  });

  // A game starting without Game Bar makes Windows ask for an app to open an ms-gamingoverlay link. Ask answered it with a
  // policy for everyone on the PC.
  it("answers the ms-gamingoverlay pop-up with a change to the person's own account, never a policy, and promises nothing", async () => {
    expect(SYSTEM).toMatch(/ms-gamingoverlay.*gameRecording recipe/);
    expect(SYSTEM).toMatch(/\{policy\} for one value.*own account/);
    const tool = JSON.stringify(toolDefinitions.find((t) => t.name === "propose_change")!);
    expect(tool).toMatch(/gameRecording \(Game Bar recording\):[^.]*\.[^.]*may also stop[^.]*ms-gamingoverlay/);
    const p = (await propose([{ recipe: { id: "gameRecording", params: { state: "off" } } }])) as { tier: number; steps: RecipeStep[] };
    expect(p.tier).toBe(2);
    expect(p.steps).toHaveLength(1);
    expect(checkStep(p.steps[0])).toMatchObject({ status: "allowed", admin: false });
    const step = helperStep(p.steps[0]);
    const touches = typeof step !== "string" && step.kind === "command" ? step.cmd.touches : [];
    expect(touches).toHaveLength(2);
    for (const t of touches) expect(t.kind === "registry" && t.key).toMatch(/^HKCU\\(?!Software\\Policies)/);
  });

  it("refuses what Rig doesn't offer, in plain words", async () => {
    expect(await propose([{ display: { screen: "LG 27GP850", set: "scale", scale: 110 } }])).toBe("Step 1: display: scale must be one of 100, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500.");
    expect(await propose([{ input: { set: "removeKeyboard", keyboard: "all" } }])).toBe("Step 1: input: keyboard must be its id, like 0809:00000809.");
    expect(await propose([{ directx: { setting: "autoHdr", on: true } }])).toBe("Step 1: directx: setting must be windowedGames or vrr.");
  });
});
