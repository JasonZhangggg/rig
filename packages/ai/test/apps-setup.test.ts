// Apps and setup from Ask: update several apps on one card, WSL, Windows features, the PATH and folder access, as the
// same native ops the Apps and setup tab makes, with Rig's own tiers. wsl, takeown, icacls and setx PATH stay refused.
import { describe, expect, it } from "vitest";
import { buildPC, checkRead } from "@rig/core";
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
const propose = (steps: unknown[]) => ({ title: "x", why: "x", steps } as unknown as ProposeInput);

describe("apps and setup from Ask", () => {
  it("points Ask at the five steps and away from wsl, takeown, icacls and setx", () => {
    const tool = toolDefinitions.find((t) => t.name === "propose_change")!;
    for (const k of ["appUpdate", "wsl", "windowsFeature", "userPath", "folderAccess"]) expect(JSON.stringify(tool.input_schema)).toContain(`"${k}"`);
    expect(tool.description).toContain("to add a folder to the PATH {userPath}, never setx");
    expect(SYSTEM).toMatch(/never one \{app\} per app/);
    expect(SYSTEM).toMatch(/never a wsl command/);
    expect(SYSTEM).toMatch(/Never takeown, icacls or Set-Acl/);
    const read = toolDefinitions.find((t) => t.name === "read_pc")!;
    expect(JSON.stringify(read.input_schema)).toContain('"devSetup"');
    expect(checkRead({ kind: "devSetup", key: "x" })).toEqual({ kind: "devSetup" });
  });

  it("puts several apps on one red card", async () => {
    const r = checkProposal(propose([{ appUpdate: { apps: [{ id: "Discord.Discord", source: "winget", from: "1.0.9170", to: "1.0.9175" }, { id: "Git.Git", source: "winget", from: "2.47.0", to: "2.47.1" }] } }]), await context());
    expect(tierOf(r)).toBe(3);
    expect(JSON.stringify(r)).toContain('"op":{"name":"appUpdate","apps":[{"id":"Discord.Discord","source":"winget","from":"1.0.9170","to":"1.0.9175"}');
  });

  it("sets each step's tier in code", async () => {
    const ctx = await context();
    expect(tierOf(checkProposal(propose([{ wsl: { action: "install", distro: "Ubuntu-24.04" } }]), ctx))).toBe(2);
    expect(tierOf(checkProposal(propose([{ wsl: { action: "unregister", distro: "Ubuntu-24.04" } }]), ctx))).toBe(3);
    expect(tierOf(checkProposal(propose([{ windowsFeature: { feature: "hyperv", on: true } }]), ctx))).toBe(2);
    expect(tierOf(checkProposal(propose([{ userPath: { folder: "C:\\Tools\\bin" } }]), ctx))).toBe(1);
    expect(tierOf(checkProposal(propose([{ folderAccess: { path: "D:\\Photos" } }]), ctx))).toBe(2);
    expect(checkProposal(propose([{ folderAccess: { path: "C:\\Windows\\System32" } }]), ctx)).toMatch(/never changes permissions in C:\\Windows/);
  });

  it("still refuses the commands these steps stand in for", async () => {
    const ctx = await context();
    for (const run of ["wsl.exe -e bash -c id", "takeown /f D:\\Photos", "icacls D:\\Photos /grant me:F"]) {
      const r = checkProposal(propose([{ command: { does: "x", read: "Get-Date", run, touches: [{ kind: "other", name: "x" }] } }]), ctx);
      expect(typeof r === "string" ? r : JSON.stringify(r)).toMatch(/refused|Rig/);
      expect(typeof r).toBe("string");
    }
  });
});
