// Store apps that come with Windows: Ask knows each one and removes it with the same step the Windows settings page uses.
import { describe, expect, it } from "vitest";
import { buildPC, STORE_APPS, storeAppStep } from "@rig/core";
import { SimulatedLink, fixtures } from "@rig/core/demo";
import { checkProposal, toolDefinitions, type ChatContext } from "../src/chat";

type ProposeInput = Parameters<typeof checkProposal>[0];

async function context(): Promise<ChatContext> {
  const f = fixtures.atlas;
  const link = new SimulatedLink(f.inv, f.facts, { now: () => Date.now() });
  const [inventory, facts, snap] = await Promise.all([link.inventory(), link.facts(), link.snapshot()]);
  const { findings: _f, ...view } = buildPC(inventory, snap, facts);
  return { view, facts, inventory, live: true, commandSteps: true, recipeSteps: true } as ChatContext;
}

describe("Store apps Ask can remove", () => {
  it("lists every one with its package and Store id, so Ask can check it's installed and name it", () => {
    const propose = toolDefinitions.find((t) => t.name === "propose_change")!.description!;
    for (const a of STORE_APPS) expect(propose).toContain(`${a.title} (package ${a.package}, Store id ${a.store})`);
  });

  it("turns Ask's {app} step into the very command the page shows, at Rig's strongest check", async () => {
    const app = STORE_APPS.find((a) => a.package === "Microsoft.BingNews")!;
    const r = checkProposal({ title: "Remove Microsoft News", why: "x", steps: [{ app: { id: app.store, action: "uninstall", source: "msstore" } }] } as unknown as ProposeInput, await context());
    expect(typeof r).toBe("object");
    const page = storeAppStep(app);
    expect(JSON.stringify(r)).toContain(JSON.stringify(page.kind === "command" ? page.cmd.run : ""));
    expect(JSON.stringify(r)).toContain("Undo tries: it installs a fresh copy from the Store");
  });
});
