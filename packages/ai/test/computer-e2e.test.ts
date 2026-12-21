// "Turn on night light" from Ask to the helper and back: Rig's AI with the person's key, the real LocalClient and its
// gate, and a pretend helper that answers computer use's calls the way RigHelper does. What the person sees is the
// cards; what the helper sees is which calls reached it.
import { describe, expect, it } from "vitest";
import { LocalClient, MemoryStore, type AiData, type ChatEvent, type HelperLink, type Mode, type Prompt } from "@rig/core";
import { createRigAi } from "../src/engine";
import { anthropic, ask, atlas, host, memoryData, said } from "./harness";

const NONCE = "0123456789abcdef0123456789abcdef";
const TREE = "fedcba9876543210fedcba9876543210";
const SETTINGS = { image: "C:\\Windows\\ImmersiveControlPanel\\SystemSettings.exe", signer: "Microsoft Windows" };
const WINDOW = { window: "1234", title: "Settings", ...SETTINGS, known: "Settings" };

/** RigHelper's answers to the screen verbs, for Settings with Night light off until a toggle lands. */
function fakeHelper() {
  const calls: string[] = [];
  let on = false;
  const answer = (method: string, params: Record<string, unknown>): unknown => {
    switch (method) {
      case "screen.windows": return { windows: [WINDOW] };
      case "screen.open": return params.app === "Settings" ? WINDOW : { refused: "Rig doesn't know that app." };
      case "screen.tree": return {
        window: "1234", treeId: TREE, expiresAt: new Date(Date.now() + 60_000).toISOString(), more: 0,
        root: { id: "n1", kind: "window", name: "Settings", enabled: true, verbs: [], children: [
          { id: "n2", kind: "toggle switch", name: "Night light", automationId: "NightLightToggle", state: on ? "on" : "off", enabled: true, verbs: ["toggle"] },
        ] },
      };
      case "screen.classify": return {
        nonce: NONCE, expiresAt: new Date(Date.now() + 60_000).toISOString(),
        app: { ...SETTINGS, family: "windows.immersivecontrolpanel_cw5n1h2txyewy", listed: true, trusted: true },
        target: { type: "Button", kind: "toggle switch", name: "Night light", automationId: "NightLightToggle", password: false, inDocument: false, resolved: true },
        via: "element", class: "set", clean: true, asks: [],
      };
      case "screen.act":
        on = !on;
        return { outcome: "acted", front: "same" };
      default: throw new Error(`unexpected ${method}`);
    }
  };
  const step = (async (method: string, params: Record<string, unknown>) => { calls.push(method); return answer(method, params); }) as unknown as HelperLink["step"];
  const link = { hello: async () => ({ version: "0", elevated: true }), step } as unknown as HelperLink;
  return { link, calls, on: () => on };
}

/** One answer in the given mode; the person allows the look and presses Allow once on any step card. */
async function nightLight(mode: Mode) {
  const helper = fakeHelper();
  const client = new LocalClient(helper.link, new MemoryStore(), null, { tickMs: 1e9 });
  const gate = client.computer!;
  await gate.setMode(mode);
  const cards: Prompt[] = [];
  gate.subscribe(() => {
    for (const p of gate.state().prompts) {
      if (cards.includes(p)) continue;
      cards.push(p);
      queueMicrotask(() => gate.answer(p.id, p.kind === "look" ? "allow" : "once"));
    }
  });
  const claude = anthropic([
    { tool: { name: "app_open", input: { app: "Settings" } } },
    { tool: { name: "app_tree", input: { window: "1234", find: "Night light" } } },
    { tool: { name: "app_do", input: { window: "1234", treeId: TREE, node: "n2", verb: "toggle" } } },
    { text: "Night light is on." },
  ]);
  const pc = await atlas();
  const data: AiData = { ...memoryData(pc), computer: client.aiData.computer };
  const ai = createRigAi(host(), { data: () => data, now: () => new Date(), anthropic: () => claude.client });
  const events: ChatEvent[] = [];
  await ai.ask(
    { machineId: pc.view.id, messages: ask("Turn on night light"), view: pc.view, facts: pc.facts, reads: true, steps: true, chatId: "c1" },
    (e) => { events.push(e); }, undefined, async (reads) => reads.map((r) => ({ id: r.id, ok: true as const, text: "{}" })),
  );
  const results = claude.seen.slice(1).map((s) => JSON.stringify(s.messages.at(-1)));
  return { helper, gate, cards, events, results };
}

describe("turn on night light, end to end", () => {
  it("Ask every time: one look card for Settings, then a step card, and Allow once runs it", async () => {
    const { helper, gate, cards, events, results } = await nightLight("ask");
    expect(cards.map((c) => c.kind)).toEqual(["look", "act"]);
    expect(cards[0]).toMatchObject({ kind: "look", app: "Settings", opens: true });
    const card = cards[1] as Extract<Prompt, { kind: "act" }>;
    expect(card.ask).toMatchObject({ app: "Settings", doing: "Change a toggle switch in Settings", canAlways: false });
    expect(card.ask.why).toMatch(/Ask every time/);
    expect(helper.calls).toEqual(["screen.open", "screen.tree", "screen.classify", "screen.act"]);
    expect(helper.on()).toBe(true);
    expect(results[1]).toContain("Night light");
    expect(results[2]).toContain("Done");
    expect(said(events)).toBe("Night light is on.");
    // The answer is over, so Stop leaves the chat box.
    expect(gate.state().driving).toBeNull();
  });

  it("Auto: the clean toggle runs without a step card", async () => {
    const { helper, cards, results } = await nightLight("auto");
    expect(cards.map((c) => c.kind)).toEqual(["look"]);
    expect(helper.calls).toEqual(["screen.open", "screen.tree", "screen.classify", "screen.act"]);
    expect(helper.on()).toBe(true);
    expect(results[2]).toContain("Done");
  });

  it("Plan only: nothing opens or acts, and the AI is told why", async () => {
    const { helper, cards, results } = await nightLight("plan");
    expect(cards.map((c) => c.kind)).toEqual(["look"]);
    expect(helper.calls).not.toContain("screen.open");
    expect(helper.calls).not.toContain("screen.act");
    expect(helper.on()).toBe(false);
    expect(results[0]).toContain("Plan only");
    expect(results[2]).toContain("Plan only");
  });
});
