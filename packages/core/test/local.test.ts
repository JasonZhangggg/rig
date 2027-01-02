import { describe, expect, it, vi } from "vitest";
import { APPROVE_DECLINED, ApiError, SETTING_RECIPES, settingsReadScripts, windowsRead, SYNC_SEND_ALL, STEP_DIFFERS, checkStep, policyCommand, recipeCommand, stepHash, fixSteps, LocalClient, MemoryStore, type ActionCall, type Allowed, type ApplyReply, type Change, type ChatEvent, type Command, type StepRpc, type HelperLink, type HelperStep, type MachineSync, type PC, type PcRead, type PcReadResult, type PcReadSpec, type PreviewReply, type Snapshot, type Step, type UndoReply } from "../src";
import { SimulatedLink, fixtures } from "../src/demo";
import type { CloudClient } from "../src/cloud";
import type { ChatRequest, ReadNow, RigAi } from "../src";

/** A pretend AI on this PC that asks the PC for `reads` once while it answers, and records what it was asked and found. */
function readingAi(reads: PcRead[]) {
  const asks: { req: ChatRequest; read?: ReadNow; results?: PcReadResult[] }[] = [];
  const ai = {
    ask: async (req: ChatRequest, onEvent: (e: ChatEvent) => void, _s?: AbortSignal, read?: ReadNow) => {
      const ask: (typeof asks)[number] = { req, read };
      asks.push(ask);
      onEvent({ type: "text", text: "Let me look." });
      if (read && reads.length) ask.results = await read(reads);
      onEvent({ type: "text", text: " Done." });
      onEvent({ type: "done" });
    },
  } as unknown as RigAi;
  return { ai, asks };
}

function setup(over: Partial<HelperLink> = {}, cloud: CloudClient | null = null, ai: RigAi | null = null) {
  let t = new Date("2026-11-17T20:00:00").getTime();
  const sim = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts, { now: () => t });
  const link: HelperLink = {
    hello: () => sim.hello(), inventory: () => sim.inventory(), facts: () => sim.facts(), snapshot: () => sim.snapshot(), apply: (c) => sim.apply(c), ...over,
  };
  const store = new MemoryStore();
  const client = new LocalClient(link, store, cloud, { tickMs: 1e9, syncEveryMs: 1e9, now: () => t, ai });
  return { client, store, sim, advance: (ms: number) => { t += ms; }, now: () => t };
}

describe("LocalClient", () => {
  it("shows this PC with its own id", async () => {
    const { client } = setup();
    const [pc] = await client.machines();
    client.stop();
    expect(pc.id).toBe(fixtures.atlas.inv.machine.id);
    expect(pc.parts?.cpu.temp).toBeGreaterThan(20);
  });

  it("tells a firmware read that failed from one this helper can't make", async () => {
    const id = fixtures.atlas.inv.machine.id;
    const failed = setup({ read: async () => { throw new Error("The helper didn't answer in time."); } }).client;
    await expect(failed.firmware(id)).rejects.toThrow("The helper didn't answer in time.");
    failed.stop();
    const old = setup({ read: async () => { throw new Error("Rig's helper doesn't know that kind of read."); } }).client;
    expect(await old.firmware(id)).toBeNull();
    old.stop();
  });

  it("reads Windows' event log into the PC's findings", async () => {
    const at = new Date("2026-11-17T20:00:00").getTime();
    const off = (daysAgo: number) => ({ t: at - daysAgo * 864e5, log: "System" as const, source: "Microsoft-Windows-Kernel-Power", id: 41, level: "critical" as const, message: "The system has rebooted without cleanly shutting down first." });
    const { client } = setup({ events: async () => [off(1), off(4)] });
    await client.events(fixtures.atlas.inv.machine.id);
    const [pc] = await client.machines();
    client.stop();
    expect(pc.issues?.find((i) => i.id === "shutdowns")?.title).toBe("The PC turned off without shutting down twice");
    expect(pc.breakdown?.map((b) => b.label)).toContain("Crashes and errors");
  });

  it("leaves out a shutdown the person explained, on every page, and remembers it after Rig opens again", async () => {
    const at = new Date("2026-11-17T20:00:00").getTime(), id = fixtures.atlas.inv.machine.id;
    const off = (daysAgo: number) => ({ t: at - daysAgo * 864e5, log: "System" as const, source: "Microsoft-Windows-Kernel-Power", id: 41, level: "critical" as const, message: "The system has rebooted without cleanly shutting down first." });
    const { client, store } = setup({ events: async () => [off(1), off(4)] });
    await client.events(id);
    await client.explainStop(id, off(1).t, "button");
    await client.explainStop(id, off(4).t, "power");
    const stops = async (c: LocalClient) => (await c.machines())[0].issues?.filter((i) => i.id === "shutdowns").length;
    expect(await stops(client)).toBe(0);
    expect((await client.events(id)).filter((e) => e.id === 41)).toHaveLength(2);
    // Taking it back counts it again.
    await client.explainStop(id, off(1).t, null);
    await client.explainStop(id, off(4).t, null);
    expect(await stops(client)).toBe(1);
    await client.explainStop(id, off(1).t, "button");
    client.stop();
    expect(Object.values((await store.get<Record<string, unknown>>("stopsExplained"))!)).toHaveLength(1);
  });

  it("reads only new Windows events after the first read, and keeps the earlier ones", async () => {
    const at = new Date("2026-11-17T20:00:00").getTime();
    const ev = (t: number, id: number) => ({ t, log: "System" as const, source: "Microsoft-Windows-Kernel-Power", id, level: "critical" as const, message: "The system has rebooted without cleanly shutting down first." });
    const asked: number[] = [];
    let log = [ev(at - 4 * 864e5, 41), ev(at - 864e5, 41)];
    const { client, advance } = setup({ events: async (since) => { asked.push(since); return log.filter((e) => e.t >= since); } });
    const id = fixtures.atlas.inv.machine.id;
    expect(await client.events(id)).toHaveLength(2);
    // Six minutes on, one new event: the read asks from the newest held one (less a minute), not a month back.
    advance(6 * 60_000);
    log = [...log, ev(at + 5 * 60_000, 6008)];
    const all = await client.events(id);
    client.stop();
    expect(asked[0]).toBe(at - 30 * 864e5);
    expect(asked[1]).toBe(at - 864e5 - 60_000);
    expect(all.map((e) => e.t)).toEqual([at + 5 * 60_000, at - 864e5, at - 4 * 864e5]);
  });

  it("shows the PC when its settings can't be read", async () => {
    const { client } = setup({ facts: () => Promise.reject(new Error("Settings are slow.")) });
    const [pc] = await client.machines();
    client.stop();
    expect(pc.parts?.cpu.temp).toBeGreaterThan(20);
  });

  it("says which step the first read is waiting on", async () => {
    let answer = () => {};
    const { client, sim } = setup({ inventory: () => new Promise((r) => { answer = () => r(sim.inventory()); }) });
    const pcs = client.machines();
    await vi.waitFor(() => expect(client.loadingStep()).toBe("reading this PC's parts"));
    answer();
    await pcs;
    client.stop();
    expect(client.loadingStep()).toBeNull();
  });

  it("logs each step of the first read, and the one that failed", async () => {
    const lines: string[] = [];
    let t = 0;
    const sim = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts, { now: () => t });
    const link: HelperLink = { hello: () => sim.hello(), inventory: () => sim.inventory(), facts: () => Promise.reject(new Error("Settings are slow.")), snapshot: () => sim.snapshot(), apply: (c) => sim.apply(c) };
    const client = new LocalClient(link, new MemoryStore(), null, { tickMs: 1e9, now: () => (t += 1000), log: (level, msg) => lines.push(`${level} ${msg}`) });
    await client.start();
    client.stop();
    expect(lines.some((l) => /^info start: reading this PC's parts took \d+ ms$/.test(l))).toBe(true);
    // The time is read from the real clock, so a slow machine can take a millisecond or two.
    expect(lines.some((l) => /^error start: reading this PC's settings failed after \d+ ms: Settings are slow\.$/.test(l))).toBe(true);
    expect(lines.at(-1)).toMatch(/^info start: done in \d+ ms$/);
  });

  it("shows this PC when it's opened by its saved id before its parts are read", async () => {
    let answer = () => {};
    const cloud = { signedIn: async () => false, watch: vi.fn(() => () => {}), watchRecordings: vi.fn(() => () => {}), changes: vi.fn(async () => []) } as unknown as CloudClient;
    const { client, sim } = setup({ inventory: () => new Promise((r) => { answer = () => r(sim.inventory()); }) }, cloud);
    const id = fixtures.atlas.inv.machine.id;
    const seen: string[] = [];
    const stop = client.watch(id, (pc) => seen.push(pc.id));
    const stopRecordings = client.watchRecordings(id, () => {});
    const changes = client.changes(id);
    await vi.waitFor(() => expect(client.loadingStep()).toBe("reading this PC's parts"));
    answer();
    await vi.waitFor(() => expect(seen).toContain(id));
    await changes;
    stop(); stopRecordings(); client.stop();
    expect(cloud.watch).not.toHaveBeenCalled();
    expect(cloud.watchRecordings).not.toHaveBeenCalled();
    expect(cloud.changes).not.toHaveBeenCalled();
  });

  it("tries again after a start that failed", async () => {
    let fail = true;
    const { client, sim } = setup({ inventory: () => (fail ? Promise.reject(new Error("Rig's helper didn't answer in time.")) : sim.inventory()) });
    await expect(client.machines()).rejects.toThrow("didn't answer in time");
    fail = false;
    const [pc] = await client.machines();
    client.stop();
    expect(pc.id).toBe(fixtures.atlas.inv.machine.id);
  });

  it("previews, applies, undoes and redoes a change", async () => {
    const { client, sim } = setup();
    await client.start();
    const id = client.id;
    const call: ActionCall = { kind: "windows.gameMode", enabled: !(await sim.facts()).gameMode };
    const rows = await client.preview(id, fixSteps([call]));
    expect(rows[0][0]).toMatch(/game mode/i);

    const change = await client.apply(id, fixSteps([call]), { by: "you" });
    expect((await sim.facts()).gameMode).toBe(call.enabled);
    expect((await client.changes(id))[0].id).toBe(change.id);

    expect((await client.undo(id, change.id)).status).toBe("undone");
    expect((await sim.facts()).gameMode).toBe(!call.enabled);
    expect((await client.redo(id, change.id)).status).toBe("applied");
    expect((await sim.facts()).gameMode).toBe(call.enabled);
    client.stop();
  });

  it("puts earlier steps back when a later one fails", async () => {
    const { client, sim } = setup({
      apply: async (c) => { if (c.kind === "display.refreshRate") throw new Error("The display said no."); return sim.apply(c); },
    });
    await client.start();
    const before = await sim.facts();
    const calls: ActionCall[] = [{ kind: "windows.gameMode", enabled: !before.gameMode }, { kind: "display.refreshRate", display: fixtures.atlas.inv.displays[0].name, hz: 165 }];
    await expect(client.apply(client.id, fixSteps(calls), { by: "rig" })).rejects.toThrow(/Nothing was changed/);
    expect((await sim.facts()).gameMode).toBe(before.gameMode);
    expect(await client.changes(client.id)).toHaveLength(0);
    client.stop();
  });

  it("keeps the tier and the chat answer a change came from", async () => {
    const { client, sim } = setup();
    await client.start();
    const call: ActionCall = { kind: "windows.gameMode", enabled: !(await sim.facts()).gameMode };
    const change = await client.apply(client.id, fixSteps([call]), { by: "rig", from: { proposalId: "p1", messageId: "m1" } });
    expect((await client.changes(client.id))[0]).toMatchObject({ id: change.id, tier: 1, from: { proposalId: "p1", messageId: "m1" }, applied: [{ step: { kind: "fix", call } }] });
    client.stop();
  });

  it("reads, undoes and redoes a change stored before steps", async () => {
    const { client, store, sim } = setup();
    await client.start();
    const was = (await sim.facts()).gameMode;
    const call: ActionCall = { kind: "windows.gameMode", enabled: !was };
    await sim.apply(call);
    const row: [string, string, string] = ["Game Mode", was ? "On" : "Off", was ? "Off" : "On"];
    await store.putChange({ id: "old", machineId: client.id, at: "2026-11-01T10:00:00.000Z", title: "Turned Game Mode on", by: "you", status: "applied", why: "", result: "", diff: [row],
      applied: [{ call, undo: { kind: "windows.gameMode", enabled: was }, row }] });
    expect((await client.changes(client.id))[0]).toMatchObject({ tier: 1, applied: [{ step: { kind: "fix", call }, undo: { kind: "fix", call: { kind: "windows.gameMode", enabled: was } }, rows: [row] }] });
    expect((await client.undo(client.id, "old")).status).toBe("undone");
    expect((await sim.facts()).gameMode).toBe(was);
    expect((await client.redo(client.id, "old")).status).toBe("applied");
    expect((await sim.facts()).gameMode).toBe(!was);
    client.stop();
  });

  it("makes a command step only from its own card, not with Rig's fixes", async () => {
    const { client, sim } = setup();
    await client.start();
    const was = (await sim.facts()).gameMode;
    const steps: Step[] = [...fixSteps([{ kind: "windows.gameMode", enabled: !was }]), { kind: "command", cmd: { does: "Turns off menu delay.", read: "Get-Date", run: "Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name MenuShowDelay -Value 0", touches: [{ kind: "registry", key: "HKCU\\Control Panel\\Desktop" }] } }];
    await expect(client.preview(client.id, steps)).rejects.toThrow("A command step runs from its own card in the chat.");
    await expect(client.apply(client.id, steps, { by: "rig" })).rejects.toThrow("A command step runs from its own card in the chat.");
    expect((await sim.facts()).gameMode).toBe(was);
    expect(await client.changes(client.id)).toHaveLength(0);
    client.stop();
  });

  it("refuses anything outside the fix catalog", async () => {
    const { client } = setup();
    await client.start();
    await expect(client.preview(client.id, fixSteps([{ kind: "registry.write", key: "x" } as unknown as ActionCall]))).rejects.toThrow();
    client.stop();
  });

  it("keeps one history point per window with the highest temperatures", async () => {
    const { client, store, advance } = setup();
    await client.start();
    for (let i = 0; i < 6; i++) { advance(2 * 60_000); await client.tick(); }
    const pts = await store.history(0);
    expect(pts).toHaveLength(1);
    expect(pts[0].cpu).toBeGreaterThan(30);
    expect(await client.history(client.id, "24h")).toHaveLength(1);
    client.stop();
  });

  it("keeps the fastest fan and the game played most in each window", async () => {
    const reads: { game: string | null; fans: number[] }[] = [
      { game: null, fans: [900, 0] },
      { game: "Hades II", fans: [1400, 2100] },
      { game: "Hades II", fans: [1300, 1900] },
      { game: "Balatro", fans: [1000, 800] },
      { game: null, fans: [700, 0] },
    ];
    let i = 0;
    const snapshot = async (): Promise<Snapshot> => {
      const r = reads[Math.min(i++, reads.length - 1)];
      return {
        at: 0, elevated: true, game: r.game,
        sensors: r.fans.map((rpm, n) => ({ id: `/fan/${n}`, hw: "board", hwName: "Board", type: "fan", name: `Fan #${n + 1}`, value: rpm })),
      };
    };
    const { client, store, advance } = setup({ snapshot });
    await client.start();
    for (let n = 0; n < 5; n++) { advance(2 * 60_000); await client.tick(); }
    const [p] = await store.history(0);
    expect(p).toMatchObject({ fan: 2100, game: "Hades II", busy: true, cpu: null, gpu: null });
    client.stop();
  });

  it("records no fan or game when the PC reports neither", async () => {
    const quiet = async (): Promise<Snapshot> => ({ at: 0, elevated: true, sensors: [{ id: "/fan/0", hw: "gpu", hwName: "GPU", type: "fan", name: "GPU Fan", value: 0 }] });
    const { client, store, advance } = setup({ snapshot: quiet });
    await client.start();
    for (let n = 0; n < 6; n++) { advance(2 * 60_000); await client.tick(); }
    expect((await store.history(0))[0]).toMatchObject({ fan: null, game: null, busy: false });
    client.stop();
  });

  it("shows a graphics driver installed while Rig is open right away, not at the next read of the parts", async () => {
    // Before: Windows' basic driver. Then NVIDIA's goes in, and the helper's mark for the graphics drivers changes.
    let mark = "before", reads = 0;
    const gpu = () => (mark === "before" ? { name: "Microsoft Basic Display Adapter", vendor: "nvidia" as const, basicDriver: true, integrated: false } : { name: "NVIDIA GeForce GTX 1080", vendor: "nvidia" as const, driverVersion: "566.36", driverDate: "Dec 3, 2026", integrated: false });
    let fail = false;
    const { client, sim, advance } = setup({
      snapshot: async () => ({ ...(await sim.snapshot()), graphics: mark }),
      inventory: async () => { reads++; if (fail) throw new Error("busy"); return { ...fixtures.atlas.inv, gpus: [gpu()] }; },
    });
    await client.start();
    const driver = async () => (await client.machines())[0].parts!.gpu.driver!.installed;
    advance(2000); await client.tick();
    expect(await driver()).toBe("Windows' basic driver");
    const before = reads;
    advance(2000); await client.tick();
    expect(reads).toBe(before);
    // A read that fails while Windows is still busy is tried again a minute later, not with every reading.
    mark = "after"; fail = true;
    advance(2000); await client.tick();
    const tried = reads;
    advance(2000); await client.tick();
    expect(reads).toBe(tried);
    fail = false;
    advance(60_000); await client.tick();
    expect(await driver()).toBe("NVIDIA 566.36");
    client.stop();
  });

  it("reads the graphics card's facts once more when its driver changes while they're being read", async () => {
    // An install takes the old driver out and puts the new one in, so Windows' drivers change twice, half a minute apart.
    let mark = "old", asked = 0, reading = false, driver = "";
    const { client, sim, advance } = setup({
      snapshot: async () => ({ ...(await sim.snapshot()), graphics: mark }),
      // As the helper does it: a read starts when there's none yet or one is asked for, and `again` during a read starts no other.
      partFacts: async (again) => {
        if (!reading && (!driver || again)) { asked++; driver = mark; reading = mark === "none"; }
        return { reading, at: 1, units: [{ part: "gpu", id: "card", name: "NVIDIA GeForce RTX 3070", main: true, facts: { "gpu.driver.version": driver } }] };
      },
    });
    await client.start();
    const shown = async () => (await client.machines())[0].units?.[0].facts["gpu.driver.version"];
    advance(2000); await client.tick();
    await vi.waitFor(async () => expect(await shown()).toBe("old"));
    mark = "none";
    advance(2000); await client.tick();
    await vi.waitFor(async () => expect(await shown()).toBe("none"));
    mark = "new";
    advance(60_000); await client.tick();
    reading = false;
    await vi.waitFor(async () => expect(await shown()).toBe("new"), 5000);
    expect(asked).toBe(3);
    client.stop();
  }, 10_000);

  it("knows how fast a drive is written to once it has watched it for two weeks", async () => {
    let day = 0;
    const { client, advance } = setup({
      partFacts: async () => ({ reading: false, at: 1, units: [{ part: "ssd", id: "0", name: "Samsung SSD 990 PRO 2TB", kind: "nvme", main: true, facts: { "ssd.written": 14e12 + day * 25e9, "ssd.hours": 3000 + day * 6 } }] }),
    });
    await client.start();
    const pace = async () => (await client.machines())[0].drivePace;
    for (day = 1; day <= 20; day++) { advance(864e5); await client.tick(); await new Promise((r) => setTimeout(r, 0)); if (day === 5) expect(await pace()).toBeUndefined(); }
    await vi.waitFor(async () => expect((await pace())?.["0"]).toMatchObject({ gbADay: expect.closeTo(25, 0), hoursADay: expect.closeTo(6, 0) }));
    client.stop();
  });

  it("uploads to the account, and says what to do when no AI is chosen to chat with", async () => {
    const synced: MachineSync[] = [];
    const cloud = { signedIn: async () => true, sync: async (_id: string, p: MachineSync) => { synced.push(p); }, machines: async () => [], account: async () => null } as unknown as CloudClient;
    const { client } = setup({}, cloud);
    await client.start();
    await vi.waitFor(() => expect(synced.length).toBeGreaterThan(0));
    expect(synced[0].view.id).toBe(client.id);
    client.stop();

    const off = setup();
    const events: ChatEvent[] = [];
    await off.client.chat(off.client.id, [{ id: "1", from: "you", text: "hi" }], (e) => events.push(e));
    expect(events).toEqual([{ type: "error", message: "Choose how Rig's AI runs in Settings, then try again." }, { type: "done" }]);
  });

  it("runs the chat's reads through the helper right away, while the answer goes on", async () => {
    const { ai, asks } = readingAi([
      { id: "r1", kind: "registry", key: "HKCU\\Control Panel\\Desktop", value: "WallPaper" },
      { id: "r2", kind: "script", script: "Remove-Item -Path 'C:\\Temp' -Recurse" },
      { id: "r3", kind: "cim", class: "Win32_BIOS" },
    ]);
    const read = vi.fn(async (r: PcReadSpec) => {
      if (r.kind === "cim") throw new Error("WMI isn't answering.");
      return '{"data":"C:\\\\Pictures\\\\sea.jpg"}';
    });
    const { client } = setup({ read }, null, ai);
    await client.start();
    const events: ChatEvent[] = [];
    await client.chat(client.id, [{ id: "1", from: "you", text: "What's my wallpaper?" }], (e) => events.push(e));
    client.stop();

    expect(asks).toHaveLength(1);
    expect(asks[0].req.reads).toBe(true);
    // This app shows command steps, so the AI may offer them; older apps don't say so and only get fixes.
    expect(asks[0].req.steps).toBe(true);
    expect(asks[0].req.view?.id).toBe(client.id);
    // The helper only got the reads that check as reads here too, without the chat's ids.
    expect(read.mock.calls.map(([r]) => r)).toEqual([{ kind: "registry", key: "HKCU\\Control Panel\\Desktop", value: "WallPaper" }, { kind: "cim", class: "Win32_BIOS" }]);
    const results = asks[0].results!;
    expect(results[0]).toEqual({ id: "r1", ok: true, text: '{"data":"C:\\\\Pictures\\\\sea.jpg"}' });
    expect(results[1]).toMatchObject({ id: "r2", ok: false });
    expect(results[2]).toEqual({ id: "r3", ok: false, error: "WMI isn't answering." });
    expect(events.map((e) => e.type)).toEqual(["text", "text", "done"]);
  });

  it("gives the AI no live reads when the helper is older", async () => {
    const { ai, asks } = readingAi([]);
    const { client } = setup({}, null, ai);
    await client.start();
    await client.chat(client.id, [{ id: "1", from: "you", text: "hi" }], () => {});
    client.stop();
    expect(asks[0].req.view).toBeDefined();
    expect(asks[0].req.reads).toBeUndefined();
    expect(asks[0].read).toBeUndefined();
  });

  it("exports this PC from disk when signed out, and the account when signed in", async () => {
    const { client, advance } = setup();
    await client.start();
    for (let i = 0; i < 3; i++) { advance(10 * 60_000); await client.tick(); }
    const out = await client.exportData();
    client.stop();
    expect(out.account).toBeNull();
    expect(out.machines).toHaveLength(1);
    expect(out.machines[0].id).toBe(client.id);
    expect(out.machines[0].history.length).toBeGreaterThan(0);
    expect(client.deleteAccount).toBeUndefined();

    const fromServer = { format: "rig-export/1", machines: [] };
    const cloud = { signedIn: async () => true, exportData: async () => fromServer, sync: async () => ({ identity: {} }), deleteAccount: vi.fn(async () => {}) } as unknown as CloudClient;
    const on = setup({}, cloud);
    expect(await on.client.exportData()).toBe(fromServer);
    await on.client.deleteAccount!();
    expect(cloud.deleteAccount).toHaveBeenCalledTimes(1);
  });
  it("shows the account's own shop list for another of the account's PCs, not this PC's", async () => {
    const theirs = { region: "us", picks: [] };
    const cloud = { signedIn: async () => true, sync: async () => ({ identity: {} }), machines: async () => [], account: async () => null, shop: vi.fn(async () => theirs) } as unknown as CloudClient;
    const { client } = setup({}, cloud);
    await client.start();
    const other = await client.shop("another-pc");
    const own = await client.shop(client.id);
    client.stop();
    expect(other).toBe(theirs);
    expect(cloud.shop).toHaveBeenCalledWith("another-pc");
    expect(own).not.toBe(theirs);
  });

  it("draws a month of this PC's history without reading it from disk again", async () => {
    const { client, store, advance } = setup();
    const t0 = Date.parse("2026-11-17T20:00:00") - 20 * 864e5;
    for (let i = 0; i < 2000; i++) await store.addHistory({ t: t0 + i * 6e5, cpu: 50, gpu: 60, busy: false, fan: null, game: null });
    await client.start();
    for (let i = 0; i < 6; i++) { advance(10 * 60_000); await client.tick(); }
    let reads = 0;
    const read = store.history.bind(store);
    store.history = (since) => { reads++; return read(since); };
    const month = await client.history(client.id, "30d"), week = await client.history(client.id, "7d");
    client.stop();
    expect(reads).toBe(0);
    expect(month).toEqual(await read(Date.parse("2026-11-17T21:00:00") - 30 * 864e5));
    expect(month.length).toBeGreaterThan(2000);
    expect(week).toEqual(month.filter((p) => p.t >= Date.parse("2026-11-17T21:00:00") - 7 * 864e5));
  });

  it("uploads every 5 minutes while Rig shows, every 30 while it's minimised, and at once when it's shown again", async () => {
    let t = new Date("2026-11-17T20:00:00").getTime();
    const uploads: number[] = [];
    const cloud = { signedIn: async () => true, sync: async () => { uploads.push(t); return { identity: {} }; }, machines: async () => [], account: async () => null } as unknown as CloudClient;
    const sim = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts, { now: () => t });
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const client = new LocalClient(sim, new MemoryStore(), cloud, { tickMs: 1e9, quietTickMs: 1e9, now: () => t });
      await client.start();
      await vi.waitFor(() => expect(uploads).toHaveLength(1));
      const minutes = async (n: number) => { for (let i = 0; i < n / 5; i++) { t += 5 * 60_000; vi.advanceTimersByTime(5 * 60_000); await Promise.resolve(); } };
      const settle = () => new Promise((r) => setTimeout(r, 20));
      await minutes(5); await settle();
      expect(uploads).toHaveLength(2);
      client.setQuiet(true);
      await minutes(25); await settle();
      expect(uploads).toHaveLength(2);
      await minutes(5); await settle();
      expect(uploads).toHaveLength(3);
      await minutes(10); await settle();
      client.setQuiet(false); await settle();
      expect(uploads).toHaveLength(4);
      client.stop();
    } finally { vi.useRealTimers(); }
  });

  it("uploads only the parts of this PC that changed since the account last took them", async () => {
    const sent: MachineSync[] = [];
    let answer: (p: MachineSync) => Promise<unknown> = async () => ({ identity: {} });
    const cloud = { signedIn: async () => true, sync: async (_id: string, p: MachineSync) => { sent.push(structuredClone(p)); return answer(p); }, machines: async () => [], account: async () => null } as unknown as CloudClient;
    const { client, advance } = setup({ events: async () => [] }, cloud);
    await client.start();
    await client.sync();
    const parts = (p: MachineSync) => ["inventory", "facts", "changes", "games", "events"].filter((k) => k in p);
    const all = ["inventory", "facts", "changes", "games", "events"];
    expect(parts(sent.at(-1)!)).toEqual(all);
    advance(5 * 60_000);
    await client.tick();
    await client.sync();
    expect(parts(sent.at(-1)!)).toEqual([]);
    expect(sent.at(-1)!.view.parts?.cpu.temp).toBeGreaterThan(20);
    // An upload that didn't get through leaves Rig unsure what the account has, so the next one sends it all.
    answer = async () => { throw new ApiError(0, "Can't reach Rig's server."); };
    await client.sync();
    answer = async () => ({ identity: {} });
    await client.sync();
    expect(sent.slice(-2).map(parts)).toEqual([[], all]);

    // Signed in to an account that hasn't seen this PC: it asks for everything, and gets it straight away.
    answer = async (p) => { if (!("inventory" in p)) throw new ApiError(SYNC_SEND_ALL, "Send all of it."); return { identity: {} }; };
    const before = sent.length;
    await client.sync();
    expect(sent.slice(before).map(parts)).toEqual([[], all]);

    // A server from before it took uploads with parts left out turns them down: everything goes, every time, from then on.
    answer = async (p) => { if (!("inventory" in p)) throw new ApiError(400, "That upload isn't in the shape Rig expects."); return { identity: {} }; };
    await client.sync();
    await client.sync();
    client.stop();
    expect(sent.slice(before + 2).map(parts)).toEqual([[], all, all]);
  });

  it("keeps at most five days of history for the account while signed out", async () => {
    let signedIn = false;
    const synced: MachineSync[] = [];
    const cloud = { signedIn: async () => signedIn, sync: async (_id: string, p: MachineSync) => { synced.push(p); }, machines: async () => [], account: async () => null } as unknown as CloudClient;
    const { client, advance } = setup({}, cloud);
    await client.start();
    // About five and a half days of history windows with nobody signed in.
    for (let n = 0; n < 1600; n++) { advance(10 * 60_000); await client.tick(); }
    signedIn = true;
    await client.sync();
    client.stop();
    expect(synced.at(-1)!.history.length).toBe(720);
  });

  it("writes only a few bytes to disk per history window while signed out, and still sends the missed points after a restart", async () => {
    let signedIn = false;
    const synced: MachineSync[] = [];
    const cloud = { signedIn: async () => signedIn, sync: async (_id: string, p: MachineSync) => { synced.push(p); }, machines: async () => [], account: async () => null } as unknown as CloudClient;
    const { client, store, advance, now } = setup({}, cloud);
    let written = 0;
    const set = store.set.bind(store);
    store.set = async (k, v) => { if (k !== "alerts") written += JSON.stringify(v ?? null).length; return set(k, v); };
    await client.start();
    // A day of history windows with nobody signed in: Rig keeps them for the account without rewriting a growing list each time.
    for (let n = 0; n < 144; n++) { advance(10 * 60_000); await client.tick(); }
    client.stop();
    const points = (await store.history(0)).length;
    expect(points).toBeGreaterThan(50);
    expect(written / points).toBeLessThan(200);
    // Rig restarts on the same PC, then someone signs in: the day's points go up, once.
    const again = new LocalClient(new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts, { now }), store, cloud, { tickMs: 1e9, syncEveryMs: 1e9, now });
    await again.start();
    signedIn = true;
    await again.sync();
    await again.sync();
    again.stop();
    const sent = synced.map((s) => s.history.length);
    expect(sent.at(-2)).toBe(points);
    expect(sent.at(-1)).toBe(0);
  });

  it("sends the points an older version of Rig kept for the account", async () => {
    const synced: MachineSync[] = [];
    const cloud = { signedIn: async () => true, sync: async (_id: string, p: MachineSync) => { synced.push(p); }, machines: async () => [], account: async () => null } as unknown as CloudClient;
    const { client, store } = setup({}, cloud);
    const t0 = new Date("2026-11-17T18:00:00").getTime();
    const old = [0, 1, 2].map((i) => ({ t: t0 + i * 6e5, cpu: 50, gpu: 60, busy: false, fan: null, game: null }));
    for (const p of old) await store.addHistory(p);
    await store.set("unsynced", old.slice(1));
    await client.start();
    await client.sync();
    client.stop();
    expect([...new Set(synced.flatMap((s) => s.history).map((p) => p.t))]).toEqual(old.slice(1).map((p) => p.t));
  });

  it("reads less often and stays still on screen while the window is hidden, but still passes on alerts", async () => {
    vi.useFakeTimers();
    try {
      let reads = 0;
      let t = new Date("2026-11-17T20:00:00").getTime();
      let hot = false;
      const sim = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts, { now: () => t });
      let settingsReads = 0;
      const link: HelperLink = {
        hello: () => sim.hello(), apply: (c) => sim.apply(c),
        inventory: () => { settingsReads++; return sim.inventory(); },
        facts: () => { settingsReads++; return sim.facts(); },
        snapshot: async () => {
          reads++;
          const s = await sim.snapshot();
          // The processor at its limit, for long enough to raise an alert.
          return hot ? { ...s, sensors: s.sensors.map((x) => x.hw === "cpu" && x.type === "temperature" ? { ...x, value: 105 } : x) } : s;
        },
      };
      const client = new LocalClient(link, new MemoryStore(), null, { tickMs: 2000, quietTickMs: 10_000, now: () => t });
      const seen: PC[] = [];
      const stop = client.watch(fixtures.atlas.inv.machine.id, (pc) => seen.push(pc));
      await vi.waitFor(() => expect(seen.length).toBeGreaterThan(0));
      const run = async (ms: number) => { for (let i = 0; i < ms / 1000; i++) { t += 1000; await vi.advanceTimersByTimeAsync(1000); } };

      reads = 0;
      await run(20_000);
      expect(reads).toBe(10);

      client.setQuiet(true);
      const shown = seen.length;
      reads = 0;
      settingsReads = 0;
      await run(60_000);
      expect(reads).toBe(6);
      expect(seen.length).toBe(shown);
      // Settings and parts only feed the screens, so they aren't read while hidden either.
      expect(settingsReads).toBe(0);

      // An alert starting while hidden still reaches the notifications.
      hot = true;
      await run(4 * 60_000);
      expect(seen.length).toBe(shown + 1);
      expect(seen.at(-1)!.alerts?.some((a) => a.kind === "too-hot")).toBe(true);

      // Shown again: the screen is brought up to date at once, then follows every reading.
      client.setQuiet(false);
      expect(seen.length).toBe(shown + 2);
      reads = 0;
      await run(10_000);
      expect(reads).toBeGreaterThanOrEqual(5);
      // The settings and parts are read again too, right behind the first reading.
      expect(settingsReads).toBeGreaterThan(0);
      stop();
      client.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  // Hidden, Rig used to leave Windows' event log and the drives alone, so neither a crash nor a drive filling up was said.
  it("still tells of a crash and a filling drive with its window closed", async () => {
    const crash = { t: new Date("2026-11-17T19:40:00").getTime(), log: "System" as const, source: "Microsoft-Windows-WER-SystemErrorReporting", id: 1001, level: "error" as const, message: "The computer has rebooted from a bugcheck.  The bugcheck was: 0x000000d1 (0x0, 0x0, 0x0, 0x0)." };
    let full = false;
    const sim = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts);
    const { client, advance } = setup({
      events: async () => [crash],
      inventory: async () => { const inv = await sim.inventory(); return full ? { ...inv, volumes: inv.volumes.map((v) => ({ ...v, freeGb: v.sizeGb * 0.05 })) } : inv; },
    });
    client.setQuiet(true);
    const kinds = new Set<string>();
    const stop = client.watch(fixtures.atlas.inv.machine.id, (pc) => pc.alerts?.forEach((a) => kinds.add(a.kind)));
    await client.start();
    const run = async (minutes: number) => { for (let i = 0; i < minutes; i++) { advance(60_000); await client.tick(); await new Promise((r) => setTimeout(r, 0)); } };
    await run(3);
    expect(kinds).toContain("stopped");
    kinds.clear();
    full = true;
    await run(40);
    expect(kinds).toContain("drive-full");
    stop();
    client.stop();
  });

  it("reads nothing while the person has the readings paused, and goes on when they resume", async () => {
    let reads = 0;
    const sim = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts);
    const count = <T>(f: () => Promise<T>) => () => { reads++; return f(); };
    const { client, advance } = setup({ snapshot: count(() => sim.snapshot()), facts: count(() => sim.facts()), inventory: count(() => sim.inventory()), events: count(async () => []) });
    await client.start();
    expect([client.canWatch, client.reading]).toEqual([true, true]);
    client.pauseReadings(true);
    await new Promise((r) => setTimeout(r, 0));
    reads = 0;
    for (let i = 0; i < 60; i++) { advance(60_000); await client.tick(); }
    expect(reads).toBe(0);
    expect(client.reading).toBe(false);
    client.pauseReadings(false);
    await vi.waitFor(() => expect(client.reading).toBe(true));
    expect(reads).toBeGreaterThan(0);
    client.stop();
  });

  it("can't keep watch without admin rights, since heat is read with them", async () => {
    const sim = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts);
    const { client } = setup({ snapshot: async () => ({ ...(await sim.snapshot()), elevated: false }) });
    expect(client.canWatch).toBe(false);
    await client.start();
    expect(client.canWatch).toBe(false);
    client.stop();
  });

  describe("command steps", () => {
    const menuDelay: Command = {
      does: "Turns off the menu delay.",
      read: "Get-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name MenuShowDelay",
      run: "Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name MenuShowDelay -Value 0",
      undo: "Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name MenuShowDelay -Value 400",
      touches: [{ kind: "registry", key: "HKCU:\\Control Panel\\Desktop", value: "MenuShowDelay" }],
    };
    const run = { before: "MenuShowDelay : 400", after: "MenuShowDelay : 0", output: "", alsoChanged: [], touches: [{ touch: { kind: "registry" as const, key: "HKCU\\Control Panel\\Desktop", value: "MenuShowDelay" }, before: "400", after: "0" }] };
    const undoRecord = { kind: "command" as const, id: "u1", script: menuDelay.undo!, outside: [], fingerprint: "f1" };

    /** A helper that answers command calls the way the runner does, and remembers every call in order. */
    function commandHelper(o: { admin?: boolean; drifts?: string[]; storedHash?: string } = {}) {
      const calls: string[] = [];
      const seen: { method: string; params: unknown }[] = [];
      let drifted = !!o.drifts;
      let previewed: HelperStep | null = null;
      const command = async <K extends keyof StepRpc>(method: K, params: StepRpc[K]["params"]): Promise<StepRpc[K]["reply"]> => {
        // Asked once at start, for what is due after a restart; nothing is here.
        if (method === "firmware.after") return { found: [] } as StepRpc[K]["reply"];
        calls.push(method);
        seen.push({ method, params });
        let reply: unknown;
        if (method === "step.preview") {
          previewed = (params as { step: HelperStep }).step;
          const v = checkStep(previewed) as Allowed;
          reply = { outcome: "ready", nonce: "n1", expiresAt: "2026-11-17T20:10:00.000Z", verdict: { ...v, admin: !!o.admin }, read: run.before, touches: [{ touch: run.touches[0].touch, value: "400" }], hash: o.storedHash ?? (await stepHash(previewed)) } satisfies PreviewReply;
        } else if (method === "step.apply") reply = { outcome: "applied", result: run, undo: previewed?.kind === "native" ? { kind: "native", id: "u1", outside: [], fingerprint: "f1" } : undoRecord } satisfies ApplyReply;
        else if (method === "step.undo") {
          const force = (params as { force?: boolean }).force;
          reply = (drifted && !force ? { outcome: "drifted", changed: o.drifts! } : { outcome: "undone", printed: run.before, left: [] }) satisfies UndoReply;
          if (force) drifted = false;
        } else if (method === "command.read") reply = { printed: "MenuShowDelay : 400" };
        return reply as StepRpc[K]["reply"];
      };
      return { command, calls, seen };
    }

    function withCommands(o: { admin?: boolean; drifts?: string[]; storedHash?: string; approve?: (nonce: string, hash: string) => Promise<void> } = {}) {
      const helper = commandHelper(o);
      const sim = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts, { now: () => 0 });
      const link: HelperLink = { hello: () => sim.hello(), inventory: () => sim.inventory(), facts: () => sim.facts(), snapshot: () => sim.snapshot(), apply: (c) => sim.apply(c), step: helper.command };
      const approve = vi.fn(o.approve ?? (async (_nonce: string, _hash: string) => { helper.calls.push("approve"); }));
      const client = new LocalClient(link, new MemoryStore(), null, { tickMs: 1e9, syncEveryMs: 1e9, now: () => new Date("2026-11-17T20:00:00").getTime(), approveStep: approve });
      return { client, helper, approve };
    }
    const meta = { title: "Turns off the menu delay", by: "rig" as const, from: { proposalId: "p1", messageId: "m1" } };

    it("previews, applies and undoes a command that needs no admin rights, and logs it once", async () => {
      const { client, helper, approve } = withCommands();
      await client.start();
      const preview = await client.previewStep(client.id, { kind: "command", cmd: menuDelay }, false);
      expect(preview).toMatchObject({ outcome: "ready", nonce: "n1", read: "MenuShowDelay : 400" });
      // The helper gets the command as Rig stores it: registry keys written HKCU\.
      expect((helper.seen[0].params as { step: { cmd: Command } }).step.cmd.touches[0]).toEqual({ kind: "registry", key: "HKCU\\Control Panel\\Desktop", value: "MenuShowDelay" });
      const applied = await client.applyStep(client.id, "n1", meta);
      expect(applied.outcome).toBe("applied");
      expect(approve).not.toHaveBeenCalled();
      const [change, ...rest] = await client.changes(client.id);
      expect(rest).toHaveLength(0);
      expect(change).toMatchObject({
        title: "Turns off the menu delay", status: "applied", tier: (preview as Extract<PreviewReply, { outcome: "ready" }>).verdict.tier, from: meta.from,
        diff: [["HKCU\\Control Panel\\Desktop\\MenuShowDelay", "400", "0"]],
        applied: [{ step: { kind: "command" }, undo: { kind: "command", id: "u1" }, verify: { before: "MenuShowDelay : 400", after: "MenuShowDelay : 0" } }],
      });
      // A nonce works once.
      expect((await client.applyStep(client.id, "n1", meta)).outcome).toBe("expired");
      expect((await client.undoStep(client.id, "u1")).outcome).toBe("undone");
      expect((await client.changes(client.id)).map((c) => c.status)).toEqual(["undone"]);
      expect(helper.calls).toEqual(["step.preview", "step.apply", "step.undo"]);
      client.stop();
    });

    it("drops an older Rig's look for a work or school from a policy card still waiting, since the helper looks now", async () => {
      const { client, helper } = withCommands();
      await client.start();
      const now = policyCommand({ scope: "machine", key: "Microsoft\\Edge", name: "StartupBoostEnabled", type: "dword", value: 0 }) as Command;
      const old = { ...now, run: `if (Get-ChildItem -LiteralPath 'HKLM:\\SOFTWARE\\Microsoft\\Enrollments') { throw 'This PC is managed by a work or school (it is joined to a domain or enrolled in device management), so Rig won''t change its policies. Ask whoever manages it.' }\n${now.run}` };
      await client.previewStep(client.id, { kind: "command", cmd: old }, false);
      expect((helper.seen[0].params as { step: { cmd: Command } }).step.cmd.run).toBe(now.run);
      client.stop();
    });

    it("says while a change or its undo is being made, until it's in Changes", async () => {
      const { client } = withCommands();
      await client.start();
      await client.previewStep(client.id, { kind: "command", cmd: menuDelay }, false);
      const said: boolean[] = [];
      client.making.subscribe(() => { said.push(client.making.get()); });
      expect(client.making.get()).toBe(false);
      const applied = client.applyStep(client.id, "n1", meta);
      expect(client.making.get()).toBe(true);
      await applied;
      expect(client.making.get()).toBe(false);
      await client.undoStep(client.id, "u1");
      expect(said).toEqual([true, false, true, false]);
      // One that fails is over too.
      await expect(client.undo(client.id, "nothing")).rejects.toThrow();
      expect(client.making.get()).toBe(false);
      client.stop();
    });

    it("takes a native step through the same preview, apply and undo, as the helper stores it", async () => {
      const { client, helper, approve } = withCommands();
      await client.start();
      const sent = { kind: "native", op: { name: "selftest", value: "rig", extra: "dropped" } } as unknown as HelperStep;
      expect((await client.previewStep(client.id, sent, false)).outcome).toBe("ready");
      expect(helper.seen[0].params).toEqual({ step: { kind: "native", op: { name: "selftest", value: "rig" } } });
      expect((await client.applyStep(client.id, "n1", { by: "rig" })).outcome).toBe("applied");
      expect(approve).not.toHaveBeenCalled();
      const [change] = await client.changes(client.id);
      expect(change).toMatchObject({ title: "Ran Rig's self-test change", status: "applied", tier: 2, applied: [{ step: { kind: "native", op: { name: "selftest" } }, undo: { kind: "native", id: "u1" } }] });
      expect((await client.undoStep(client.id, "u1")).outcome).toBe("undone");
      expect(helper.calls).toEqual(["step.preview", "step.apply", "step.undo"]);
      await expect(client.redo(client.id, change.id)).rejects.toThrow("only from a new card");
      client.stop();
    });

    it("puts what the helper checked after a restart on the firmware change, and tells the person", async () => {
      const step = { kind: "native", op: { name: "firmware", setting: "virtualization", value: "on", does: "Turns on virtualization for WSL 2." } } as HelperStep;
      const before = "Virtualization (Intel VT-x or AMD-V): Off\nDrive encryption on drive C: off";
      const says = "After the restart, Windows reads Virtualization (Intel VT-x or AMD-V) as on: the change took.";
      let due: { id: string; says: string }[] = [];
      const helper = async <K extends keyof StepRpc>(method: K, params: StepRpc[K]["params"]): Promise<StepRpc[K]["reply"]> => {
        const replies: Partial<{ [M in keyof StepRpc]: StepRpc[M]["reply"] }> = {
          "firmware.after": { found: due },
          "step.preview": { outcome: "ready", nonce: "n1", expiresAt: "2026-11-17T20:10:00.000Z", verdict: checkStep(step) as Allowed, read: before, touches: [], hash: method === "step.preview" ? await stepHash((params as { step: HelperStep }).step) : "" },
          "step.apply": { outcome: "applied", result: { before, after: before.replace("Off", "On"), output: "", alsoChanged: [], touches: [] }, undo: { kind: "native", id: "u7", outside: [], fingerprint: "f7" } },
        };
        return replies[method] as StepRpc[K]["reply"];
      };
      const sim = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts, { now: () => 0 });
      const link: HelperLink = { hello: () => sim.hello(), inventory: () => sim.inventory(), facts: () => sim.facts(), snapshot: () => sim.snapshot(), apply: (c) => sim.apply(c), step: helper };
      const store = new MemoryStore();
      const approve = vi.fn(async () => {});
      const opts = { tickMs: 1e9, syncEveryMs: 1e9, now: () => new Date("2026-11-17T20:00:00").getTime(), approveStep: approve };
      const first = new LocalClient(link, store, null, opts);
      await first.start();
      expect(await first.previewStep(first.id, step, false)).toMatchObject({ outcome: "ready", verdict: { tier: 3, admin: true } });
      expect((await first.applyStep(first.id, "n1", { by: "rig" })).outcome).toBe("applied");
      expect(approve).toHaveBeenCalledOnce();
      expect((await first.changes(first.id))[0]).toMatchObject({ title: "Set Virtualization (Intel VT-x or AMD-V) to On", result: "", diff: [["Virtualization (Intel VT-x or AMD-V)", "Off", "On"]] });
      first.stop();

      // The PC restarted; the next Rig to start hears what Windows reads now.
      due = [{ id: "u7", says }];
      const notify = vi.fn();
      const next = new LocalClient(link, store, null, { ...opts, notify });
      await next.start();
      await vi.waitFor(() => expect(notify).toHaveBeenCalledWith({ title: "Rig checked a firmware change", body: says }));
      expect((await next.changes(next.id))[0]).toMatchObject({ result: says, status: "applied" });
      next.stop();
    });

    it("after a Windows update, notes which kept changes Windows put back, and tells the person once", async () => {
      const cmd = recipeCommand({ kind: "recipe", id: "edgeStartupBoost", params: { state: "off" } }) as Command;
      const kept = { id: "c9", machineId: fixtures.atlas.inv.machine.id, at: "2026-11-10T09:00:00.000Z", title: "Turned off Edge startup boost", by: "you", status: "applied", why: "", diff: [], result: "", tier: 2,
        applied: [{ step: { kind: "command", cmd }, undo: { kind: "command", id: "u3", outside: [], fingerprint: "f3" }, rows: [] }] } as unknown as Change;
      let build = "26100.2605";
      const asked: string[][] = [];
      let found: StepRpc["step.drift"]["reply"]["found"] = [];
      const helper = async <K extends keyof StepRpc>(method: K, params: StepRpc[K]["params"]): Promise<StepRpc[K]["reply"]> => {
        if (method === "firmware.after") return { found: [] } as StepRpc[K]["reply"];
        if (method === "step.drift") { asked.push((params as { ids: string[] }).ids); return { found } as StepRpc[K]["reply"]; }
        throw new Error(`unexpected ${method}`);
      };
      const sim = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts, { now: () => 0 });
      const link: HelperLink = { hello: () => sim.hello(), inventory: async () => { const inv = await sim.inventory(); return { ...inv, machine: { ...inv.machine, os: { ...inv.machine.os, build } } }; }, facts: () => sim.facts(), snapshot: () => sim.snapshot(), apply: (c) => sim.apply(c), step: helper };
      const store = new MemoryStore();
      await store.putChange(kept);
      const notify = vi.fn();
      const opts = { tickMs: 1e9, syncEveryMs: 1e9, now: () => new Date("2026-11-17T20:00:00").getTime(), notify };

      // The first start only notes the build: there's nothing to compare it with.
      const first = new LocalClient(link, store, null, opts);
      await first.start();
      await vi.waitFor(() => expect(asked).toEqual([["u3"]]));
      first.stop();
      // The same build again asks nothing.
      const same = new LocalClient(link, store, null, opts);
      await same.start();
      same.stop();
      expect(asked).toHaveLength(1);

      build = "26100.2894";
      found = [{ id: "u3", back: ["HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge\\StartupBoostEnabled"], changed: [] }];
      const next = new LocalClient(link, store, null, opts);
      await next.start();
      await vi.waitFor(() => expect(notify).toHaveBeenCalledWith({ title: "A Windows update put back one of your changes", body: "Turned off Edge startup boost. You can make it again from Changes." }));
      expect((await next.changes(next.id))[0]).toMatchObject({ id: "c9", status: "applied", drift: { build: "26100.2894", steps: [{ undoId: "u3", back: [expect.stringContaining("StartupBoostEnabled")], changed: [] }] } });
      next.stop();
      expect(notify).toHaveBeenCalledOnce();
    });

    it("logs a file edit with each value's file, place, before and after, as the helper read them", async () => {
      const path = "C:\\Users\\Sam\\AppData\\Roaming\\Game\\settings.json";
      const before = 'graphics › vsync: true\nFile fingerprint 0123456789ab, 80 bytes\n\nLine 3:\n-     "vsync": true\n+     "vsync": false';
      const after = "graphics › vsync: false\nFile fingerprint ba9876543210, 81 bytes";
      const touch = { kind: "file" as const, path };
      const seen: unknown[] = [];
      const step: StepRpc["step.preview"]["params"]["step"] = { kind: "native", op: { name: "fileEdit", does: "Turns off vertical sync.", path, format: "json", edits: [{ at: ["graphics", "vsync"], value: false }] } };
      const helper = async <K extends keyof StepRpc>(method: K, params: StepRpc[K]["params"]): Promise<StepRpc[K]["reply"]> => {
        if (method !== "firmware.after") seen.push({ method, params });
        const replies: Partial<{ [M in keyof StepRpc]: StepRpc[M]["reply"] }> = {
          "step.preview": { outcome: "ready", nonce: "n1", expiresAt: "2026-11-17T20:10:00.000Z", verdict: checkStep(step) as Allowed, read: before, touches: [{ touch, value: "80 bytes, fingerprint 0123456789ab" }], hash: method === "step.preview" ? await stepHash((params as { step: HelperStep }).step) : "" },
          "step.apply": { outcome: "applied", result: { before, after, output: "", alsoChanged: [], touches: [{ touch, before: "80 bytes, fingerprint 0123456789ab", after: "81 bytes, fingerprint ba9876543210" }] }, undo: { kind: "native", id: "u1", outside: [], fingerprint: "f1" } },
        };
        return replies[method] as StepRpc[K]["reply"];
      };
      const { client } = setup({ step: helper });
      await client.start();
      expect(await client.previewStep(client.id, step, false)).toMatchObject({ outcome: "ready", verdict: { tier: 1 }, read: before });
      expect((await client.applyStep(client.id, "n1", { by: "rig" })).outcome).toBe("applied");
      const [change] = await client.changes(client.id);
      expect(change).toMatchObject({ title: "Changed a value in settings.json", tier: 1, diff: [["settings.json › graphics › vsync", "true", "false"]], applied: [{ undo: { kind: "native", id: "u1" } }] });
      expect(seen).toHaveLength(2);
      client.stop();
    });

    it("shows no card when the helper stored a step this app fingerprints differently", async () => {
      const { client, helper } = withCommands({ storedHash: "0".repeat(64) });
      await client.start();
      expect(await client.previewStep(client.id, { kind: "command", cmd: menuDelay }, false)).toMatchObject({ outcome: "refused", verdict: { refused: STEP_DIFFERS } });
      expect(await client.applyStep(client.id, "n1", meta)).toEqual({ outcome: "expired" });
      expect(helper.calls).toEqual(["step.preview"]);
      client.stop();
    });

    it("refuses a native step Rig doesn't know before the helper sees it", async () => {
      const { client, helper } = withCommands();
      await client.start();
      const unknown = { kind: "native", op: { name: "format-disk" } } as unknown as HelperStep;
      expect(await client.previewStep(client.id, unknown, false)).toMatchObject({ outcome: "refused", verdict: { refused: "This isn't a kind of change Rig makes." } });
      expect(helper.calls).toEqual([]);
      client.stop();
    });

    it("has Windows approve an admin command by its nonce and hash before it runs", async () => {
      const { client, helper, approve } = withCommands({ admin: true });
      await client.start();
      await client.previewStep(client.id, { kind: "command", cmd: menuDelay }, false);
      expect((await client.applyStep(client.id, "n1", meta)).outcome).toBe("applied");
      const stored = (helper.seen[0].params as { step: Step }).step;
      expect(approve).toHaveBeenCalledWith("n1", await stepHash(stored));
      expect(await stepHash(stored)).not.toBe(await stepHash({ kind: "command", cmd: menuDelay }));
      expect(helper.calls).toEqual(["step.preview", "approve", "step.apply"]);
      expect(await client.changes(client.id)).toHaveLength(1);
      client.stop();
    });

    it("changes nothing when the person says No at Windows' prompt, and can ask again", async () => {
      let answer: "no" | "yes" = "no";
      const { client, helper } = withCommands({ admin: true, approve: async () => { if (answer === "no") throw APPROVE_DECLINED; } });
      await client.start();
      await client.previewStep(client.id, { kind: "command", cmd: menuDelay }, false);
      expect(await client.applyStep(client.id, "n1", meta)).toEqual({ outcome: "declined" });
      expect(helper.calls).not.toContain("step.apply");
      expect(await client.changes(client.id)).toHaveLength(0);
      answer = "yes";
      expect((await client.applyStep(client.id, "n1", meta)).outcome).toBe("applied");
      expect(await client.changes(client.id)).toHaveLength(1);
      client.stop();
    });

    it("says a plain error when Windows' approval fails for another reason", async () => {
      const { client, helper } = withCommands({ admin: true, approve: async () => { throw "Rig's helper didn't start."; } });
      await client.start();
      await client.previewStep(client.id, { kind: "command", cmd: menuDelay }, false);
      await expect(client.applyStep(client.id, "n1", meta)).rejects.toThrow("Rig's helper didn't start.");
      expect(helper.calls).not.toContain("step.apply");
      client.stop();
    });

    it("won't put a change back over something that changed it since, until asked to anyway", async () => {
      const { client, helper } = withCommands({ drifts: ["HKCU\\Control Panel\\Desktop\\MenuShowDelay"] });
      await client.start();
      await client.previewStep(client.id, { kind: "command", cmd: menuDelay }, false);
      await client.applyStep(client.id, "n1", meta);
      expect(await client.undoStep(client.id, "u1")).toEqual({ outcome: "drifted", changed: ["HKCU\\Control Panel\\Desktop\\MenuShowDelay"] });
      expect((await client.changes(client.id))[0].status).toBe("applied");
      expect((await client.undoStep(client.id, "u1", true)).outcome).toBe("undone");
      expect((await client.changes(client.id))[0].status).toBe("undone");
      expect(helper.seen.filter((c) => c.method === "step.undo").map((c) => c.params)).toEqual([{ id: "u1" }, { id: "u1", force: true }]);
      client.stop();
    });

    it("shows a tier 3 command after the chat read outside text, with why it asks for the word", async () => {
      const { client, helper } = withCommands();
      await client.start();
      const noUndo: Command = { ...menuDelay, undo: null, touches: [{ kind: "other", name: "The menu delay" }] };
      const shown = await client.previewStep(client.id, { kind: "command", cmd: noUndo }, true);
      expect(shown).toMatchObject({ outcome: "ready", verdict: { tier: 3 } });
      // The helper can't see the chat, so the app adds the reason to the verdict the card shows.
      expect(shown.outcome === "ready" && shown.verdict.reasons).toContain("Rig read text from outside in this chat, like a web page, so it asks you to type the word before this runs.");
      expect(helper.calls).toEqual(["step.preview"]);
      const clean = await client.previewStep(client.id, { kind: "command", cmd: noUndo }, false);
      expect(clean.outcome === "ready" && clean.verdict.reasons.join(" ")).not.toContain("read text from outside");
      client.stop();
    });

    it("runs the chat's script and command reads through the helper's command read", async () => {
      const { ai, asks } = readingAi([{ id: "a", kind: "cmdlet", command: "Get-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name MenuShowDelay" }, { id: "b", kind: "script", script: "Get-Service -Name wuauserv" }]);
      const helper = commandHelper();
      const read = vi.fn(async () => "never");
      const { client } = setup({ read, step: helper.command }, null, ai);
      await client.start();
      await client.chat(client.id, [{ id: "1", from: "you", text: "What's my menu delay?" }], () => {});
      client.stop();
      expect(read).not.toHaveBeenCalled();
      expect(helper.seen.map((c) => c.params)).toEqual([{ script: "Get-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name MenuShowDelay" }, { script: "Get-Service -Name wuauserv" }]);
      expect(asks[0].results).toEqual([{ id: "a", ok: true, text: "MenuShowDelay : 400" }, { id: "b", ok: true, text: "MenuShowDelay : 400" }]);
    });

    it("looks in an app's window through the helper, sends what it parsed, and previews a step only from a look it holds", async () => {
      const lookId = "0123456789abcdef0123456789abcdef";
      const look = { lookId, path: ["NVIDIA Control Panel", "Change resolution", "Output dynamic range"], value: "Limited", options: ["Limited", "Full"], clean: true, expiresAt: "2099-01-01T00:00:00.000Z" };
      const { ai, asks } = readingAi([
        { id: "a", kind: "screen", app: "NVIDIA Control Panel", goal: ["Change resolution", "Output dynamic range"] },
        { id: "b", kind: "screen", app: "NVIDIA Control Panel", goal: ["Broken"] },
        { id: "c", kind: "screen", app: "C:\\Windows\\regedit.exe", goal: ["HKEY_LOCAL_MACHINE"] } as unknown as PcRead,
      ]);
      const seen: { method: string; params: unknown }[] = [];
      const step: HelperStep = { kind: "native", op: { name: "screen", lookId, to: "Full", does: "Sets the output dynamic range to Full." } };
      const helper = async <K extends keyof StepRpc>(method: K, params: StepRpc[K]["params"]): Promise<StepRpc[K]["reply"]> => {
        // Asked once at start, for what is due after a restart; nothing is here.
        if (method === "firmware.after") return { found: [] } as StepRpc[K]["reply"];
        seen.push({ method, params });
        if (method === "screen.look") return ((params as { goal: string[] }).goal[0] === "Broken" ? { lookId: "nope", path: [], extra: true } : { ...look, hops: [{ name: "Change resolution" }] }) as unknown as StepRpc[K]["reply"];
        return { outcome: "ready", nonce: "n1", expiresAt: "2026-11-17T20:10:00.000Z", verdict: checkStep(step, { tainted: false, looks: [look] }) as Allowed, read: "Output dynamic range: Limited", touches: [], hash: await stepHash(step) } as StepRpc[K]["reply"];
      };
      const { client } = setup({ step: helper }, null, ai);
      await client.start();
      expect(await client.previewStep(client.id, step, false)).toMatchObject({ outcome: "refused", verdict: { refused: expect.stringContaining("hasn't looked") } });
      await client.chat(client.id, [{ id: "1", from: "you", text: "Blacks look grey" }], () => {});
      expect(seen.map((c) => c.params)).toEqual([{ app: "NVIDIA Control Panel", goal: ["Change resolution", "Output dynamic range"] }, { app: "NVIDIA Control Panel", goal: ["Broken"] }]);
      const asked = [asks[0].results!];
      expect(asked[0][0]).toEqual({ id: "a", ok: true, text: expect.stringContaining("Path: Change resolution › Output dynamic range"), look });
      expect(asked[0][1]).toEqual({ id: "b", ok: false, error: "Rig's helper answered with something that isn't a look." });
      expect(asked[0][2]).toMatchObject({ id: "c", ok: false });
      expect(await client.previewStep(client.id, step, false)).toMatchObject({ outcome: "ready", verdict: { tier: 3 } });
      expect(await client.previewStep(client.id, { kind: "native", op: { ...step.op, to: "Half" } } as HelperStep, false)).toMatchObject({ outcome: "refused", verdict: { refused: expect.stringContaining("offered") } });
      client.stop();
    });
  });

  describe("the Windows settings read", () => {
    const scripts = settingsReadScripts();
    const firstOf = (i: number) => Number(/'(\d+)='/.exec(scripts[i])?.[1] ?? NaN);
    const recipeAt = (place: number) => { let n = 0; for (const r of SETTING_RECIPES) { n += windowsRead(r).length; if (place < n) return r.id; } throw new Error("none"); };
    const stepWith = (answer: (i: number) => Promise<string>) => {
      const calls: string[] = [];
      const step = (async (method: string, params: { script?: string }) => {
        if (method === "firmware.after") return { found: [] };
        if (method !== "command.read") throw new Error(`unexpected ${method}`);
        const i = scripts.indexOf(params.script!);
        calls.push(String(i));
        return { printed: await answer(i) };
      }) as unknown as HelperLink["step"];
      return { step, calls };
    };

    it("hands the page each part as it's read, and leaves a part that ran out of time unread instead of as Windows comes", async () => {
      const { step } = stepWith(async (i) => (i === 1 ? "The read didn't finish in 20 seconds, so Rig stopped it." : Number.isNaN(firstOf(i)) ? "" : `${firstOf(i)}=1`));
      const logs: string[] = [];
      const { client } = setup({ step });
      (client as unknown as { o: { log: (l: string, m: string) => void } }).o.log = (_l, m) => logs.push(m);
      await client.start();
      const parts: number[] = [];
      const read = await client.readSettings(client.id, (r) => parts.push(r.size));
      client.stop();
      expect(parts).toHaveLength(scripts.length);
      expect(parts[0]).toBeGreaterThan(0);
      expect(parts[0]).toBeLessThan(parts[2]);
      expect(read.has(recipeAt(firstOf(0)))).toBe(true);
      expect(read.has(recipeAt(firstOf(1) + 1))).toBe(false);
      expect(logs.some((m) => /part 2 of \d+ wasn't read/.test(m))).toBe(true);
    });

    it("stops waiting on a part the helper never answers, keeping what it read", async () => {
      vi.useFakeTimers();
      try {
        const { step } = stepWith((i) => (i === 1 ? new Promise<string>(() => {}) : Promise.resolve("")));
        const { client } = setup({ step });
        await client.start();
        const going = client.readSettings(client.id);
        await vi.advanceTimersByTimeAsync(61_000);
        const read = await going;
        client.stop();
        expect(read.has(recipeAt(firstOf(0)))).toBe(true);
        expect(read.has(recipeAt(firstOf(1) + 1))).toBe(false);
        expect(read.has(recipeAt(firstOf(scripts.length - 2)))).toBe(false);
      } finally { vi.useRealTimers(); }
    });
  });
});

