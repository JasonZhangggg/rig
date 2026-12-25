// "What VBIOS do I have", "is Resizable BAR on", "what are my memory's timings": Ask answers from what the parts' pages show.
import { describe, expect, it } from "vitest";
import { fieldsOf, sheetParts, type HistoryPoint, type Recording, type RecordingInfo, type UnitFacts } from "@rig/core";
import { rtx3070 } from "../../core/test/fixtures/units/gpu";
import { demoUnits } from "../../core/src/demo/units";
import { describePC, runTool, tools, type ChatContext, type ToolSession } from "../src/chat";
import { atlas } from "./harness";
import { NOW as OWNER_NOW, week } from "../../core/test/fixtures/adviceLog";
import { ownerPlay, ownerUnits } from "../../core/test/fixtures/ownerWeek";

const context = async (units: UnitFacts[]): Promise<ChatContext> => { const pc = await atlas(); return { ...pc, view: { ...pc.view, units } }; };
const block = (ctx: ChatContext) => { const t = describePC(ctx); return JSON.parse(t.slice(t.indexOf("\n") + 1).split("\n\nStartup apps.")[0]) as { partFacts: { part: string; name: string; facts: Record<string, Record<string, string>>; resizableBar?: string; more?: string[] }[] }; };
const read = async (ctx: ChatContext, input: Record<string, unknown>) => (await runTool("read_part_facts", input, ctx, {} as ToolSession, () => {}, new Date())) as { content: string; isError?: boolean };

describe("what Ask knows of the parts", () => {
  it("has the graphics card's VBIOS, clocks and Resizable BAR with what to change, and no serial number", async () => {
    const ctx = await context([rtx3070]), card = block(ctx).partFacts[0];
    expect(card).toMatchObject({ part: "gpu", name: "NVIDIA GeForce RTX 3070", facts: { "Graphics card": { "VBIOS version": "94.04.3A.40.6A" }, "Resizable BAR": { "Resizable BAR": "Off", "Resizable BAR on in BIOS": "No (likely)" }, Clocks: { Boost: "1,725 MHz" } } });
    expect(card.resizableBar).toContain("BIOS setup");
    expect(describePC(ctx)).not.toContain("0000000000000");
  });
  it("gives no tool a serial number, an address or a Windows id made from one, over MCP too, which has the same tools", async () => {
    const units = (["atlas", "pebble", "comet", "forge"] as const).flatMap(demoUnits).map((u) => ({
      ...u, id: `${u.id}SECRET`,
      facts: { ...u.facts, ...Object.fromEntries(fieldsOf(u.part).groups.flatMap((g) => g.fields).filter((f) => f.here === "serial").map((f) => [f.id, "SECRET"])) },
    }));
    const ctx = await context(units);
    expect(describePC(ctx)).not.toContain("SECRET");
    for (const part of sheetParts) for (const g of fieldsOf(part).groups) expect((await read(ctx, { part, group: g.title })).content, `${part}: ${g.title}`).not.toContain("SECRET");
  });
  it("has the memory's speed and timings, and reads the rest of a stick when asked", async () => {
    const ctx = await context(demoUnits("atlas")), ram = block(ctx).partFacts.filter((u) => u.part === "ram");
    expect(ram[0].facts.Memory).toMatchObject({ "Speed now": "6000 MT/s", "Timings of that profile": "30-38-38-96 (likely)" });
    const more = ram.find((u) => u.more)!.more!;
    const got = await read(ctx, { part: "ram", group: more[0] });
    expect(got.isError).toBeFalsy();
    expect(got.content).toContain("<pc-data>");
  });
  it("reads a deep group with its tables, and names the groups when there's no such one", async () => {
    const ctx = await context(demoUnits("atlas"));
    expect((await read(ctx, { part: "gpu", group: "Vulkan" })).content).toMatch(/Vulkan version.*maxImageDimension2D/s);
    const wrong = await read(ctx, { part: "gpu", group: "Overclocking" });
    expect(wrong.isError).toBe(true);
    expect(wrong.content).toContain("Memory");
  });
});

describe("tuning advice in Ask", () => {
  const tuning = async (ctx: ChatContext, input: Record<string, unknown> = {}) => ((await runTool("read_tuning", input, ctx, {} as ToolSession, () => {}, new Date(OWNER_NOW))) as { content: string }).content;
  const owner = async (more: Partial<ChatContext> = {}): Promise<ChatContext> => { const pc = await atlas(); return { ...pc, view: { ...pc.view, kind: "tower", units: ownerUnits }, events: [], recordings: [], ...more, now: new Date(OWNER_NOW) }; };
  it("answers what memory timings to try from the kit's own profile, with the risk and the way back", async () => {
    const said = await tuning(await owner(), { part: "ram" });
    expect(said).toMatch(/15-17-17-35 -> 15-16-16-35/);
    expect(said).toMatch(/Can corrupt files/);
    expect(said).toMatch(/JBAT1/);
    expect(said.length).toBeLessThan(4000);
  });
  it("reads the week's log on the PC itself, for its fan curves and watts", async () => {
    const log = { ...week(ownerPlay), id: "bg-d-1" }, info = { id: "bg-d-1", finishedAt: OWNER_NOW } as RecordingInfo;
    const ctx = await owner({ recordings: [info, { ...info, id: "bg-a-1" }], readRecording: async (id) => (id === "bg-d-1" ? (log as unknown as Recording) : Promise.reject(new Error("not a day"))) });
    expect(await tuning(ctx, { part: "gpu" })).toMatch(/Power limit: worth a try.*220 W -> 175 W/);
    expect(await tuning(await owner(), { part: "gpu" })).not.toMatch(/175 W/);
  });
  it("says no more than the page: a quieter fan or a faster clock only with the week's heat to go by", async () => {
    const units = ownerUnits.map((u) => (u.part === "cpu" ? { ...u, facts: { ...u.facts, "cpu.unlocked": "Multiplier unlocked" } } : u)), at = (temp: number) => async () => Array.from({ length: 300 }, (_, k) => ({ t: OWNER_NOW - k * 600_000, cpu: temp, gpu: temp })) as unknown as HistoryPoint[];
    const base = await owner(), ask = (history?: ChatContext["history"]) => tuning({ ...base, view: { ...base.view, units }, ...(history ? { history } : {}) }, { part: "cpu" });
    expect(await ask(at(60))).toMatch(/Raise the all-core clock/);
    expect(await ask(at(95))).not.toMatch(/Raise the all-core clock/);
    expect(await ask()).not.toMatch(/Raise the all-core clock/);
    expect(await ask(() => Promise.reject(new Error("offline")))).not.toMatch(/Raise the all-core clock/);
  });
  it("names no figure for a PC whose parts Rig hasn't read", async () => {
    const pc = await atlas();
    expect(await tuning({ ...pc, view: { ...pc.view, units: undefined } })).toMatch(/hasn't read this PC's parts/);
  });
  it("costs a question little: the tool and its line in the rules are under 700 characters", async () => {
    const tool = tools.find((t) => "name" in t && t.name === "read_tuning")!;
    expect(JSON.stringify(tool).length).toBeLessThan(700);
  });
});
