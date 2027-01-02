// The demo's answers about its PC's recorded history, each from the same builder a real answer uses.
import { beforeAll, describe, expect, it } from "vitest";
import { figure, type ChatEvent, type Visual } from "../../src";
import { DemoClient } from "../../src/demo";

let demo: DemoClient;
beforeAll(async () => { DemoClient.pace = 0; demo = new DemoClient(); await demo.machines(); });

async function ask(text: string, id = "demo-atlas") {
  const events: ChatEvent[] = [];
  await demo.chat(id, [{ id: "1", from: "you", text, at: new Date().toISOString() }] as never, (e) => events.push(e));
  return { text: events.map((e) => (e.type === "text" ? e.text : "")).join(""), visuals: events.flatMap((e) => (e.type === "visual" ? [e.visual] : [])) };
}
/** The figure the drawing leads with, as the answer's words should give it. */
const leads = (v: Visual) => v.kind === "pairs" ? figure(v.rows[0].now, v.unit) : v.kind === "bars" ? figure(v.rows[0].v, v.unit) : v.kind === "columns" ? String(v.cols[v.lead!].v) : "";

describe("the demo's answers from its history", () => {
  it.each([
    ["Did turning off Widgets free memory?", "pairs", "Memory in use"],
    ["Is it running hotter since the driver update?", "pairs", "Graphics card temperature"],
    ["Which game runs hottest?", "bars", "Graphics card at its hottest, by game"],
    ["What do I play most?", "bars", "Hours played, by game"],
    ["How much did I play this week?", "columns", "Hours played each day"],
    ["Is it getting hotter lately?", "columns", "Graphics card, hottest each day"],
    ["Is it starting slower?", "columns", "Time to reach the desktop, each start"],
    ["Are my temps OK right now?", "bars", "Temperatures against each part's limit"],
  ])("draws %s", async (q, kind, title) => {
    const { text, visuals } = await ask(q);
    expect(visuals).toHaveLength(1);
    expect(visuals[0]).toMatchObject({ kind, title });
    expect(text).toContain(leads(visuals[0]));
  });

  it("counts the month's crashes", async () => {
    const { text, visuals: [v] } = await ask("How often has it crashed this month?");
    if (v?.kind !== "columns") throw new Error(text);
    expect(v.cols).toHaveLength(30);
    expect(text.toLowerCase()).toContain(figure(v.cols.reduce((n, c) => n + (c.v ?? 0), 0), "times"));
  });

  it.each([
    ["Did cleaning the dust help?", "demo-atlas", /doesn't know when that was/],
    ["How often has it crashed this month?", "demo-comet", /hasn't read Windows' event log/],
    ["Is it starting slower?", "demo-comet", /can't see how long Windows takes to start/],
  ])("says why there's nothing to draw for %s on %s", async (q, pc, why) => {
    const { text, visuals } = await ask(q, pc);
    expect(visuals).toEqual([]);
    expect(text).toMatch(why);
  });
});
