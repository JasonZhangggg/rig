// Restore points from Ask: what the PC block says about them (never their descriptions), {restorePoint} to make one or
// turn System Protection on, and a roll back given as steps with the app's button, never done by Rig.
import { describe, expect, it } from "vitest";
import { buildPC } from "@rig/core";
import { SimulatedLink, fixtures } from "@rig/core/demo";
import { checkProposal, describePC, SYSTEM, toolDefinitions, type ChatContext } from "../src/chat";
import { ask, chatSetup, of } from "./harness";

type ProposeInput = Parameters<typeof checkProposal>[0];

async function context(pc: keyof typeof fixtures = "atlas"): Promise<ChatContext> {
  const f = fixtures[pc];
  const link = new SimulatedLink(f.inv, f.facts, { now: () => Date.now() });
  const [inventory, facts, snap] = await Promise.all([link.inventory(), link.facts(), link.snapshot()]);
  const { findings: _f, ...view } = buildPC(inventory, snap, facts);
  return { view, facts, inventory, live: true, commandSteps: true, recipeSteps: true } as ChatContext;
}

describe("Restore points from Ask", () => {
  it("points Ask at {restorePoint} and at steps with the app's button for a roll back", () => {
    const propose = toolDefinitions.find((t) => t.name === "propose_change")!;
    expect(propose.description).toContain("to make a restore point or turn System Protection on {restorePoint}, never Checkpoint-Computer");
    expect(JSON.stringify(propose.input_schema)).toContain("restorePoint");
    expect(SYSTEM).toMatch(/\{restorePoint\} with action make or turnOn.*Never roll back yourself: give the steps with show_steps and systemRestore: true/);
    expect(JSON.stringify(toolDefinitions.find((t) => t.name === "show_steps")!.input_schema)).toContain("systemRestore");
  });

  it("tells the model what made each restore point and when, never what other programs called it", async () => {
    const block = describePC(await context());
    const data = JSON.parse(block.split("\n")[1]) as { restorePoints: { systemProtection: string; count: number; newest: { seq: number; madeBy: string }[]; canMakeNow: boolean; space: { usedGB: number; maxGB: number } } };
    expect(data.restorePoints).toMatchObject({ systemProtection: "on", count: 4, canMakeNow: true, space: { usedGB: 4.6, maxGB: 93.2 } });
    expect(data.restorePoints.newest.map((p) => [p.seq, p.madeBy])).toEqual([[44, "update"], [43, "driver"], [42, "windows"], [41, "rig"]]);
    expect(block).not.toContain("NVIDIA Graphics Driver 566.36");
    expect(block).not.toContain("Windows Modules Installer");
    const comet = JSON.parse(describePC(await context("comet")).split("\n")[1]) as { restorePoints: { systemProtection: string; canMakeNow: boolean } };
    expect(comet.restorePoints).toMatchObject({ systemProtection: "off", canMakeNow: false });
  });

  it("turns {restorePoint} into Rig's own step with only the action, at an honest tier", async () => {
    const ctx = await context();
    const make = checkProposal({ title: "Make a restore point", why: "x", steps: [{ restorePoint: { action: "make", description: "Totally safe", drive: "D" } }] } as unknown as ProposeInput, ctx);
    expect(JSON.stringify(make)).toContain('"op":{"name":"restorePoint","action":"make"}');
    expect(JSON.stringify(make)).not.toContain("Totally safe");
    expect((make as { tier: number }).tier).toBe(1);
    const on = checkProposal({ title: "Turn on System Protection", why: "x", steps: [{ restorePoint: { action: "turnOn" } }] } as unknown as ProposeInput, ctx);
    expect((on as { tier: number }).tier).toBe(2);
    // Turning it off, or rolling back, isn't something Rig does.
    expect(checkProposal({ title: "Off", why: "x", steps: [{ restorePoint: { action: "turnOff" } }] } as unknown as ProposeInput, ctx)).toBe("Step 1: restorePoint: action must be make or turnOn.");
  });

  it("offers the button that opens System Restore under the steps only in the app on the PC", async () => {
    const steps = ["Save your work.", "Open System Restore and pick yesterday's restore point."];
    const live = await chatSetup([{ tool: { name: "show_steps", input: { steps, systemRestore: true } } }, { text: "." }]);
    expect(of(await live.live(ask("Roll back to yesterday")), "steps")).toEqual([{ type: "steps", steps, systemRestore: true }]);
    const web = await chatSetup([{ tool: { name: "show_steps", input: { steps, systemRestore: true } } }, { text: "." }]);
    expect(of(await web.web(ask("Roll back to yesterday")), "steps")).toEqual([{ type: "steps", steps }]);
  });
});
