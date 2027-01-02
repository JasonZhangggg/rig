// The demo answers these questions with the same builders a real answer uses, over its own PC's month of readings.
import { beforeAll, describe, expect, it } from "vitest";
import type { ChatEvent } from "../../src";
import { DemoClient } from "../../src/demo";

async function ask(text: string, id = "demo-atlas") {
  const events: ChatEvent[] = [];
  await demo.chat(id, [{ id: "1", from: "you", text, at: new Date().toISOString() }] as never, (e) => events.push(e));
  return { text: events.map((e) => (e.type === "text" ? e.text : "")).join(""), visuals: events.flatMap((e) => (e.type === "visual" ? [e.visual] : [])), order: events.map((e) => e.type) };
}
let demo: DemoClient;
beforeAll(async () => { DemoClient.pace = 0; demo = new DemoClient(); await demo.machines(); });

describe("the demo's drawn answers", () => {
  it("shows the temperatures from the last League game, with the same peak in its words", async () => {
    const { text, visuals, order } = await ask("How were my temps while playing League?");
    expect(visuals).toHaveLength(1);
    const v = visuals[0];
    if (v.kind !== "lines") throw new Error(v.kind);
    expect(v.title).toBe("League of Legends");
    expect(text).toContain(`reached ${v.peak!.v}°C at its hottest`);
    expect(order.indexOf("visual")).toBeLessThan(order.indexOf("text"));
  });

  it("sets this Counter-Strike against the one before", async () => {
    const { visuals } = await ask("Did Counter-Strike run hotter than last time?");
    expect(visuals[0]).toMatchObject({ kind: "lines", elapsed: true });
  });

  it("says a game isn't there instead of drawing one", async () => {
    const { text, visuals } = await ask("How were my temps while playing Valorant?");
    expect(visuals).toEqual([]);
    expect(text).toMatch(/Rig didn't see valorant running/);
  });

  it.each([
    ["What happened before it crashed?", "events"], ["What did my PC log this week?", "events"], ["What changed this month?", "events"], ["What's filling up my C: drive?", "space"],
    ["List my drives", "table"], ["Show me my memory sticks", "table"], ["What screens do I have and how fast do they run?", "table"], ["Which drivers are old?", "table"], ["Show all my temperatures", "table"], ["Show me my fans", "table"],
  ])("answers %s with words and a drawing", async (q, kind) => {
    const { text, visuals } = await ask(q);
    expect(visuals.map((v) => v.kind)).toEqual([kind]);
    expect(text).toMatch(/^\S.*\.$/);
    expect(text).not.toMatch(/undefined|NaN|null/);
  });

  it("says why there's nothing to draw for a drive that isn't there", async () => {
    expect(await ask("What's filling up my F: drive?")).toMatchObject({ text: "This PC has no F: drive.", visuals: [] });
  });
});
