import { describe, expect, it } from "vitest";
import { measureChange, memoryGbOf, recipeCommand, setSteps, tuneRows, type Change, type Command, type Measure, type PC } from "../src";
import { DemoClient } from "../src/demo";

DemoClient.pace = 0;

const day = 864e5;

async function demo(id: string) {
  const client = new DemoClient();
  const pc = (await client.machines()).find((p) => p.id === id)!;
  return { client, pc, changes: await client.changes(id) };
}

/** A kept change that ran one recipe step, as the changes log keeps it. */
function ran(id: string, title: string, step: ReturnType<typeof setSteps>[number], status: Change["status"] = "applied"): Change {
  const cmd = recipeCommand(step) as Command;
  return {
    id, machineId: "pc", at: new Date(Date.now() - 10 * day).toISOString(), title, by: "you", status, why: "", result: "", diff: [], tier: 2,
    applied: [{ step: { kind: "command", cmd }, undo: { kind: "command", id: `undo-${id}`, outside: [], fingerprint: "f" }, rows: [] }],
  } as unknown as Change;
}

const lighter = (memory: [number, number]): Measure => ({ status: "done", verdict: "lighter", lines: [{ key: "memory", before: memory[0], after: memory[1], change: "less" }, { key: "cpu", before: 8, after: 8, change: "same" }], text: "" });

describe("Tune's rows on the demo desktop", () => {
  it("lists startup apps, the background-apps set and every power plan", async () => {
    const { pc, changes } = await demo("demo-atlas");
    const { trying, plans } = tuneRows({ pc, changes });
    const on = pc.settings!.startup!.filter((a) => a.enabled).length;
    // Atlas's Windows drive has plenty of room, so Free up space isn't worth trying there.
    expect(trying.map((t) => t.tool)).toEqual(["startupApps", "backgroundApps"]);
    expect(trying[0].meta).toMatch(new RegExp(`^${on} of ${pc.settings!.startup!.length} on`));
    // Widgets is already off, kept from two weeks ago, so the set offers the rest.
    expect(trying[1].meta).toBe("Edge startup boost, Edge running after it's closed, Store apps in the background. Frees memory and processor time.");
    expect(plans.map((p) => [p.name, p.active])).toEqual([["Balanced", true], ["High performance", false], ["Power saver", false]]);
    expect(plans[1].hint).toBe("Keeps the processor fast all the time. The PC runs warmer and a little louder.");
  });

  it("doesn't offer the background-apps set, which is policies, on a PC a work or school manages", async () => {
    const { pc, changes } = await demo("demo-atlas");
    const { trying } = tuneRows({ pc: { ...pc, settings: { ...pc.settings, managed: true } }, changes });
    expect(trying.map((t) => t.tool)).toEqual(["startupApps"]);
  });

  it("knows a kept policy by the script an older Rig wrote for it, which looked for a work or school first", async () => {
    const { pc, changes } = await demo("demo-atlas");
    const boost = setSteps("backgroundApps").find((s) => s.id === "edgeStartupBoost")!;
    const kept = ran("b", "Edge startup boost off", boost);
    const cmd = (kept.applied[0].step as { cmd: { run: string } }).cmd;
    const guard = (test: string) => `if (${test}) { throw 'This PC is managed by a work or school (it is joined to a domain or enrolled in device management), so Rig won''t change its policies. Ask whoever manages it.' }\n`;
    cmd.run = `${guard("Get-CimInstance -ClassName Win32_ComputerSystem -Filter 'PartOfDomain = TRUE'")}${guard("Get-ChildItem -LiteralPath 'HKLM:\\SOFTWARE\\Microsoft\\Enrollments' -ErrorAction SilentlyContinue")}${cmd.run}`;
    const rows = tuneRows({ pc, changes: [kept, ...changes] });
    expect(rows.trying.find((t) => t.tool === "backgroundApps")!.steps!.map((s) => s.id)).not.toContain("edgeStartupBoost");
  });

  it("lists Free up space only once the Windows drive is running low", async () => {
    const { pc, changes } = await demo("demo-atlas");
    const free = (freeGb: number) => tuneRows({ pc: { ...pc, drives: [{ system: true, freeGb, sizeGb: 2000 }] }, changes }).trying.find((t) => t.tool === "freeSpace");
    expect(free(1200)).toBeUndefined();
    expect(free(300)).toBeUndefined();
    expect(free(290)).toMatchObject({ title: "Free up space", meta: "290 GB free of 2.0 TB. Windows slows down when the drive is nearly full" });
  });

  it("shows each kept change with what Rig measured from the history", async () => {
    const { client, pc, changes } = await demo("demo-atlas");
    const history = await client.history(pc.id, "30d");
    const measures = new Map(changes.map((c) => [c.id, measureChange(c, history, pc.settings?.boots, Date.now())]));
    const { kept } = tuneRows({ pc, changes, measures, memoryGb: memoryGbOf(pc) });
    expect(kept.map((k) => k.change.title)).toEqual(["Turned off NVIDIA Broadcast at startup", "Widgets off"]);
    expect(kept[1].verdict).toBe("lighter");
    expect(kept[1].gained).toMatch(/^Saved about 1\.\d GB of memory\.$/);
  });

  it("says what a kept change saved in memory the PC has, and drops a set step once it's kept", async () => {
    const { pc, changes } = await demo("demo-atlas");
    const others = changes.filter((c) => c.title !== "Widgets off");
    const boost = setSteps("backgroundApps").find((s) => s.id === "edgeStartupBoost")!;
    const kept = ran("b", "Edge startup boost off", boost);
    const rows = tuneRows({ pc, changes: [kept, ...others], measures: new Map([["b", lighter([40, 37])]]), memoryGb: memoryGbOf(pc) });
    expect(rows.kept.find((k) => k.change.id === "b")).toMatchObject({ gained: "Saved about 980 MB of memory.", verdict: "lighter" });
    expect(rows.trying.find((t) => t.tool === "backgroundApps")!.steps!.map((s) => s.id)).toEqual(["edgeBackground", "widgets", "backgroundStoreApps"]);
    // Undone, it's no longer kept, and the set offers it again.
    const undone = tuneRows({ pc, changes: [{ ...kept, status: "undone" }, ...others] });
    expect(undone.kept.map((k) => k.change.id)).not.toContain("b");
    expect(undone.trying.find((t) => t.tool === "backgroundApps")!.steps).toHaveLength(4);
  });

  it("says plainly when a change made no difference, made it heavier, or is still being measured", async () => {
    const { pc } = await demo("demo-atlas");
    const c = ran("x", "Turned off Widgets", setSteps("backgroundApps")[2]);
    const one = (m?: Measure) => tuneRows({ pc, changes: [c], ...(m ? { measures: new Map([["x", m]]) } : {}) }).kept[0].gained;
    expect(one({ status: "done", verdict: "same", lines: [], text: "" })).toBe("No clear difference yet.");
    expect(one({ status: "done", verdict: "heavier", lines: [{ key: "boot", before: 30_000, after: 38_000, change: "more" }], text: "" })).toBe("Starts about 8 seconds slower. Undo puts it back.");
    expect(one({ status: "waiting", text: "Rig compares once you've restarted and used the PC for a few hours." })).toBe("Rig compares once you've restarted and used the PC for a few hours.");
    expect(one()).toBe("Rig compares the week before with the time since.");
  });
});

describe("Tune's rows on the demo laptop", () => {
  it("names the laptop, and shows its one power plan", async () => {
    const { pc, changes } = await demo("demo-comet");
    expect(pc.kind).toBe("laptop");
    const { kept, trying, plans } = tuneRows({ pc, changes });
    expect(kept).toEqual([]);
    expect(trying[0]).toMatchObject({ tool: "startupApps", meta: "4 of 4 on. Rig suggests turning 2 off" });
    expect(plans).toEqual([{ guid: "381b4222-f694-41f0-9685-ff5bb260df2e", name: "Balanced", active: true, hint: "Fast when you need it, quiet when you don't." }]);
    const saver = tuneRows({ pc: { ...pc, settings: { ...pc.settings!, powerPlans: [...pc.settings!.powerPlans, { guid: "a", name: "Power saver", active: false }] } } as PC, changes });
    expect(saver.plans[1].hint).toBe("Holds the processor back. Quieter and cooler, and the laptop feels slower.");
  });
});
