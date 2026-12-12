// After a Windows update: a note on a change is cleared once it reads as Rig left it, the person hears once about one
// setting, a change made again is one change, and a check that couldn't be saved is asked again on the next start.
import { describe, expect, it, vi } from "vitest";
import { recipeCommand, LocalClient, MemoryStore, type Change, type Command, type StepRpc, type HelperLink } from "../src";
import { SimulatedLink, fixtures } from "../src/demo";

const cmd = recipeCommand({ kind: "recipe", id: "edgeStartupBoost", params: { state: "off" } }) as Command;
const kept = (id: string, undoId: string, at: string) => ({ id, machineId: fixtures.atlas.inv.machine.id, at, title: "Turned off Edge startup boost", by: "you", status: "applied", why: "", diff: [], result: "", tier: 2,
  applied: [{ step: { kind: "command", cmd }, undo: { kind: "command", id: undoId, outside: [], fingerprint: "f" + undoId }, rows: [] }] }) as unknown as Change;

function rig() {
  const s = { build: "26100.2605", found: [] as StepRpc["step.drift"]["reply"]["found"], asked: [] as string[][] };
  const helper = async <K extends keyof StepRpc>(method: K, params: StepRpc[K]["params"]): Promise<StepRpc[K]["reply"]> => {
    if (method === "firmware.after") return { found: [] } as StepRpc[K]["reply"];
    if (method === "step.drift") { s.asked.push((params as { ids: string[] }).ids); return { found: s.found } as StepRpc[K]["reply"]; }
    throw new Error(`unexpected ${method}`);
  };
  const sim = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts, { now: () => 0 });
  const link: HelperLink = { hello: () => sim.hello(), inventory: async () => { const inv = await sim.inventory(); return { ...inv, machine: { ...inv.machine, os: { ...inv.machine.os, build: s.build } } }; }, facts: () => sim.facts(), snapshot: () => sim.snapshot(), apply: (c) => sim.apply(c), step: helper };
  const store = new MemoryStore();
  const notify = vi.fn();
  let now = new Date("2026-11-17T20:00:00Z").getTime();
  const boot = async () => { const c = new LocalClient(link, store, null, { tickMs: 1e9, syncEveryMs: 1e9, now: () => now, notify }); await c.start(); await new Promise((r) => setTimeout(r, 50)); c.stop(); return c; };
  return { s, store, notify, boot, later: (d: number) => { now += d * 864e5; } };
}
const back = ["HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge\\StartupBoostEnabled"];

describe("drift", () => {
  it("clears a note once a later check finds the change as Rig left it", async () => {
    const r = rig();
    await r.store.putChange(kept("c9", "u3", "2026-11-10T09:00:00.000Z"));
    await r.boot();                                     // first start: records the build
    r.s.build = "26100.2894"; r.s.found = [{ id: "u3", back, changed: [] }]; r.later(1);
    await r.boot();                                     // update 1 put it back
    r.s.build = "26100.3000"; r.s.found = []; r.later(30); // update 2: the helper finds it as Rig left it
    const c = await r.boot();
    const after = (await c.changes(c.id))[0];
    expect(after.drift).toBeUndefined();
  });

  it("tells the person once about something an update put back, not again on every later update", async () => {
    const r = rig();
    await r.store.putChange(kept("c9", "u3", "2026-11-10T09:00:00.000Z"));
    await r.boot();
    r.s.found = [{ id: "u3", back, changed: [] }];
    for (const b of ["26100.2894", "26100.3000", "26100.3100"]) { r.s.build = b; r.later(30); await r.boot(); }
    expect(r.notify).toHaveBeenCalledOnce();
  });

  it("doesn't count the original and the change made again from it as two of your changes", async () => {
    const r = rig();
    await r.store.putChange(kept("c9", "u3", "2026-11-10T09:00:00.000Z"));
    // Made again from the Changes page after an earlier update: a second applied change with the same script.
    await r.store.putChange(kept("c10", "u4", "2026-11-20T09:00:00.000Z"));
    await r.boot();
    // The next update puts the one setting back. The helper's Drift() reports every applied record whose place is back: both.
    r.s.build = "26100.3000"; r.s.found = [{ id: "u3", back, changed: [] }, { id: "u4", back, changed: [] }]; r.later(10);
    await r.boot();
    expect(r.notify).toHaveBeenCalledWith(expect.objectContaining({ title: "A Windows update put back one of your changes" }));
  });
});

describe("drift lost", () => {
  it("asks again on the next start when the notes couldn't be saved", async () => {
    const r = rig();
    await r.store.putChange(kept("c9", "u3", "2026-11-10T09:00:00.000Z"));
    await r.boot();
    r.s.build = "26100.2894"; r.s.found = [{ id: "u3", back, changed: [] }]; r.later(1);
    const put = r.store.putChange.bind(r.store);
    r.store.putChange = async () => { throw new Error("disk full"); };   // Rig can't save the note this time
    await r.boot();
    r.store.putChange = put;
    await r.boot();                                                       // next start, same build
    expect(r.notify).toHaveBeenCalledOnce();
  });
});
