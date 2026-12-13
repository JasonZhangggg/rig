// The chat's repair recipes: no params, one to a card.
import { describe, expect, it } from "vitest";
import { buildPC } from "@rig/core";
import { SimulatedLink, fixtures } from "@rig/core/demo";
import { checkProposal, type ChatContext } from "../src/chat";

type ProposeInput = Parameters<typeof checkProposal>[0];

async function context(): Promise<ChatContext> {
  const link = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts, { now: () => Date.now() });
  const [inventory, facts, snap] = await Promise.all([link.inventory(), link.facts(), link.snapshot()]);
  const { findings: _f, ...view } = buildPC(inventory, snap, facts);
  return { view, facts, inventory, live: true, commandSteps: true, recipeSteps: true } as ChatContext;
}
const card = (ids: string[], params: Record<string, unknown> = {}) => ({ title: "Fix", why: "x", steps: ids.map((id) => ({ recipe: { id, params } })) }) as unknown as ProposeInput;

describe("repairs in the chat", () => {
  it("says a repair takes no params when given some", async () => {
    expect(checkProposal(card(["resetWindowsUpdate"], { state: "on" }), await context())).toBe("Step 1: recipe: resetWindowsUpdate takes no params: give it {}");
  });

  it("allows one repair on its own card", async () => {
    const r = checkProposal(card(["repairWindowsStore"]), await context());
    expect(typeof r === "string" ? r : r.tier).toBe(3);
  });

  it("refuses a repair with other steps on the same card", async () => {
    const ctx = await context();
    expect(checkProposal(card(["resetWindowsUpdate", "resetNetwork", "repairWindowsStore", "repairSystemFiles"]), ctx)).toMatch(/^A repair recipe goes on a card of its own/);
    expect(checkProposal({ title: "x", why: "x", steps: [{ recipe: { id: "repairWindowsStore", params: {} } }, { recipe: { id: "fileExtensions", params: { state: "show" } } }] } as unknown as ProposeInput, ctx)).toMatch(/^A repair recipe goes on a card of its own/);
  });
});
