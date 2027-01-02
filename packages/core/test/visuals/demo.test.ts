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
    expect(text).toMatch(/Rig saw no game called "valorant"/);
  });
});
