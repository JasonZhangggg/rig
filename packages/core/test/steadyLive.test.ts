import { describe, expect, it } from "vitest";
import { canonicalStep, isSetting, LocalClient, stepHash, type HelperLink, type HelperStep, type PC } from "../src";
import { changes, inv, rig, snap, type R } from "./livePc";

const MIN = 60_000, HOUR = 60 * MIN;
const ids = (pc: PC) => (pc.issues ?? []).filter((i) => i.severity !== "ok").map((i) => i.id);
const titles = (pc: PC) => (pc.alerts ?? []).map((a) => a.title);
const clock = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const dice = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

describe("when readings stop", () => {
  it("says since when, stops calling them live, and drops heat and fan warnings", async () => {
    let fail = false;
    const r = rig({ link: { snapshot: async () => { if (fail) throw new Error("Rig's helper didn't answer in time."); return snap(r.c.t, { cpu: 100, load: 100 }); } } });
    await r.client.start(); await r.run(130_000);
    const before = r.client.view();
    expect(before).toMatchObject({ lastSync: "Live on this PC" });
    expect(before.pausedSince).toBeUndefined();
    expect(titles(before).join()).toMatch(/staying at/);
    expect(ids(before)).toContain("cpu-hot");
    const last = r.c.t; fail = true;
    await r.run(HOUR, 10_000);
    const pc = r.client.view();
    expect(pc.pausedSince).toBe(new Date(last).toISOString());
    expect(pc.lastSync).toBe(`Readings paused since ${clock(last)}`);
    expect(pc.summary).toContain(`Readings paused since ${clock(last)}`);
    expect(titles(pc)).toEqual([]);
    expect(ids(pc)).not.toContain("cpu-hot");
    expect(pc.breakdown!.find((b) => b.label === "Temperatures")!.note).toMatch(/^Not read since/);
    fail = false; await r.run(4000);
    expect(r.client.view()).toMatchObject({ lastSync: "Live on this PC" });
    expect(r.client.view().pausedSince).toBeUndefined();
    r.client.stop();
  });

  it("tells the screens while one long helper call holds the readings up", async () => {
    let free!: () => void; let hold = false;
    const r = rig({ link: { snapshot: async () => { if (hold) await new Promise<void>((ok) => { free = ok; }); return snap(r.c.t, {}); } } });
    await r.client.start(); await r.run(4000);
    const heard: PC[] = []; r.client.watch("jason", (pc) => heard.push(pc)); await Promise.resolve(); await new Promise((ok) => setTimeout(ok, 0));
    hold = true; heard.length = 0;
    r.c.t += 2000; const stuck = r.client.tick();
    for (let i = 0; i < 20; i++) { r.c.t += 2000; await r.client.tick(); }
    expect(heard.map((p) => p.lastSync)).toEqual([expect.stringMatching(/^Readings paused since/)]);
    hold = false; free(); await stuck;
    r.client.stop();
  });

  it("uploads the time of the readings it holds, not now", async () => {
    let fail = false; const sent: { at: string; view: PC }[] = [];
    const r = rig({ link: { snapshot: async () => { if (fail) throw new Error("no"); return snap(r.c.t, {}); } } });
    const cloud = { signedIn: async () => true, sync: async (_: string, p: never) => { sent.push(p); return undefined; }, machines: async () => [] };
    const client = new LocalClient(r.link, r.store, cloud as never, { tickMs: 1e9, syncEveryMs: 1e9, now: () => r.c.t });
    await client.start(); await client.sync(); const last = r.c.t; fail = true;
    for (let i = 0; i < 30; i++) { r.c.t += 10_000; await client.tick(); }
    await client.sync();
    expect(sent.at(-1)!.at).toBe(new Date(last).toISOString());
    expect(sent.at(-1)!.view.pausedSince).toBe(new Date(last).toISOString());
    client.stop();
  });

  it("keeps reading temperatures while Windows' parts read fails, and doesn't ask for the parts every time", async () => {
    let bad = false;
    const r = rig({ inventory: () => { if (bad) throw new Error("Rig's helper didn't answer in time."); return inv(); } });
    await r.client.start(); bad = true; await r.run(29 * MIN);
    expect(r.c.t - Date.parse(r.client.view().seenAt!)).toBeLessThan(5000);
    expect(r.calls.filter((x) => x === "inventory").length).toBeLessThan(25);
    r.client.stop();
  });

  it("asks a failing Windows event log again every few minutes, not at every reading", async () => {
    let n = 0;
    const r = rig({ link: { events: async () => { n++; throw new Error("Windows wouldn't let Rig read its event log."); } } });
    await r.client.start(); n = 0; await r.run(10 * MIN);
    expect(n).toBeLessThanOrEqual(2);
    // The Events page's own Try again still asks at once.
    n = 0; await r.client.events("jason").catch(() => {}); expect(n).toBe(1);
    r.client.stop();
  });
});

describe("a temperature near a line", () => {
  it("doesn't make the finding and the score come and go", async () => {
    let v = 93; const rnd = dice(7);
    const r = rig({ read: () => { v += (93.5 - v) * 0.05 + (rnd() - 0.5) * 1.6; return { cpu: Math.round(v), load: 55 }; } });
    await r.client.start(); const warm: boolean[] = [], score: number[] = [];
    await r.run(HOUR, 2000, (pc) => { warm.push(ids(pc).includes("cpu-warm")); score.push(pc.health); });
    expect(warm).toContain(true);
    expect(changes(warm)).toBeLessThan(10); // was 171
    expect(changes(score)).toBeLessThan(10);
    r.client.stop();
  });

  it("goes from warm to at its limit and back without a gap, and leaves soon after it cools", async () => {
    let cpu = 95; const r = rig({ read: () => ({ cpu, load: 55 }) }); await r.client.start();
    await r.run(MIN); expect(ids(r.client.view())).toContain("cpu-warm");
    const heat: string[] = []; const see = (pc: PC) => heat.push(ids(pc).filter((x) => /^cpu-/.test(x)).join());
    cpu = 100; await r.run(MIN, 2000, see); cpu = 95; await r.run(MIN, 2000, see);
    expect(heat.every((x) => x === "cpu-warm" || x === "cpu-hot")).toBe(true);
    expect(changes(heat)).toBe(2);
    cpu = 50; await r.run(MIN); expect(ids(r.client.view()).filter((x) => /^cpu-/.test(x))).toEqual([]);
    r.client.stop();
  });

  it("doesn't call a cooler loose because the load ended a moment before the heat did", async () => {
    let n = 0; const seq: R[] = [...Array(40).fill({ cpu: 100, load: 100 }), { cpu: 100, load: 12 }, { cpu: 99, load: 12 }, { cpu: 90, load: 5 }];
    const r = rig({ read: () => seq[n++] ?? { cpu: 60, load: 5 } }); await r.client.start(); const said: string[] = [];
    await r.run(2 * MIN, 2000, (pc) => said.push(...pc.issues!.map((i) => i.title)));
    expect(said.join()).not.toMatch(/barely working|slowing down to stay cool/);
    // Hot at rest for a while is still the cooler.
    n = 1e6; const r2 = rig({ read: () => ({ cpu: 100, load: 12 }) }); await r2.client.start(); await r2.run(MIN);
    expect(r2.client.view().issues!.map((i) => i.title).join()).toMatch(/barely working/);
    r.client.stop(); r2.client.stop();
  });
});

describe("a problem that one odd reading interrupts", () => {
  const laptop = () => inv({ machine: { ...inv().machine, kind: "laptop" }, cpu: { ...inv().cpu, name: "Intel(R) Core(TM) i7-12700H" } });
  /** The share of readings, after the first two minutes, that show it. */
  const share = async (r: ReturnType<typeof rig>, shows: (pc: PC) => boolean, step = 2000) => {
    let n = 0, all = 0; await r.client.start(); await r.run(2 * MIN + 4000, step); await r.run(20 * MIN, step, (pc) => { all++; if (shows(pc)) n++; }); r.client.stop(); return n / all;
  };

  it("a laptop at its limit doing nothing (a dead fan) is said, though something small runs every 20 seconds", async () => {
    let n = 0; const read = () => ({ cpu: 100, load: ++n % 10 === 0 ? 36 : 8, clock: 3000 });
    expect(await share(rig({ read, inventory: laptop }), (pc) => pc.issues!.some((i) => /barely working/.test(i.title)))).toBeGreaterThan(0.95);
    n = 0;
    expect(await share(rig({ read, inventory: laptop }), (pc) => titles(pc).some((t) => /^Processor is staying at/.test(t)))).toBeGreaterThan(0.95);
  });

  it("a hot spot far over the core is said, though the game's load dips for a moment every 20 seconds", async () => {
    let n = 0; const spot = { id: "/gpu-nvidia/0/temperature/2", hw: "gpu" as const, hwName: "NVIDIA GeForce GTX 1080", type: "temperature" as const, name: "GPU Hot Spot", value: 101, min: 101, max: 101 };
    const r = rig({ read: () => ({ gpu: 68, gpuLoad: ++n % 10 === 0 ? 62 : 97, extra: [spot], game: "Hades II" }) });
    expect(await share(r, (pc) => ids(pc).includes("gpu-hotspot-gap"))).toBeGreaterThan(0.95);
  });

  it("a laptop working hard at its limit stays as built, though its load drops for a moment", async () => {
    let n = 0; const r = rig({ read: () => ({ cpu: 100, load: ++n % 10 === 0 ? 20 : 95, clock: 4300 }), inventory: laptop });
    expect(await share(r, (pc) => ids(pc).includes("cpu-hot") || titles(pc).length > 0)).toBe(0);
  });
});

describe("readings a minute apart, as when Rig is minimised for long", () => {
  it("still finds what's hot, and uploads it as live", async () => {
    const r = rig({ read: () => ({ cpu: 100, load: 95, clock: 1500 }) });
    await r.client.start(); r.client.setQuiet(true);
    let hot = 0, all = 0; await r.run(HOUR, MIN, (pc) => { all++; if (ids(pc).includes("cpu-hot")) hot++; });
    expect(hot).toBeGreaterThanOrEqual(all - 2);
    r.c.t += 50_000; const pc = r.client.view();
    expect(pc.pausedSince).toBeUndefined();
    expect(titles(pc).join()).toMatch(/staying at/);
    // Opening Rig again doesn't start the wait over: it's there from the first reading.
    r.client.setQuiet(false); await new Promise((ok) => setTimeout(ok, 20)); await r.client.tick();
    expect(ids(r.client.view())).toContain("cpu-hot");
    r.client.stop();
  });

  it("goes once it has cooled", async () => {
    let cpu = 100; const r = rig({ read: () => ({ cpu, load: 95, clock: 1500 }) });
    await r.client.start(); r.client.setQuiet(true); await r.run(10 * MIN, MIN); cpu = 60; await r.run(3 * MIN, MIN);
    expect(ids(r.client.view())).not.toContain("cpu-hot");
    r.client.stop();
  });
});

describe("readings that can't be true", () => {
  it("one absurd reading is no peak, no warning and no history", async () => {
    let n = 0; const r = rig({ read: () => (n++ === 5 ? { cpu: 255, gpu: 255, load: 5 } : { load: 5 }) }); await r.client.start();
    const score: number[] = []; await r.run(MIN, 2000, (pc) => score.push(pc.health)); await r.run(HOUR, 10_000);
    const pc = r.client.view();
    expect(changes(score)).toBe(0);
    expect(pc.parts!.cpu.tempMax).toBe(45);
    expect(pc.parts!.gpu!.tempMax).toBe(40);
    expect(Math.max(...(await r.store.history(0)).map((x) => x.cpu ?? 0))).toBe(45);
    r.client.stop();
  });

  it("a drive that gives no temperature has none, not 0° and not its own warning line", async () => {
    const r = rig({ read: () => ({ optane: 0, nvme: 0, sata: 0 }) }); await r.client.start(); await r.run(MIN);
    const pc = r.client.view();
    expect(pc.parts!.ssd.temp).toBeUndefined();
    expect(pc.drives!.map((d) => d.temp ?? null)).toEqual([null, null, null]);
    expect(ids(pc).filter((x) => /^disk-hot/.test(x))).toEqual([]);
    r.client.stop();
  });

  it("a processor right at its limit keeps its own limit, though its distance to it reads 0", async () => {
    const r = rig({ read: () => ({ cpu: 100, load: 100 }) }); await r.client.start(); await r.run(MIN);
    expect(r.client.view().parts!.cpu).toMatchObject({ temp: 100, limit: 100 });
    expect(r.client.view().readings!.find((x) => x.name === "CPU Core #1 Distance to TjMax")?.value).toBe(0);
    r.client.stop();
  });

  it("a drive's warning and critical lines aren't listed as readings", async () => {
    const r = rig(); await r.client.start(); await r.run(4000);
    expect(r.client.view().readings!.filter((x) => /(warning|critical) temperature/i.test(x.name))).toEqual([]);
    expect(isSetting({ type: "temperature", name: "Critical Temperature" })).toBe(true);
    expect(isSetting({ type: "temperature", name: "Composite Temperature" })).toBe(false);
    r.client.stop();
  });

  it("a board input with nothing on it doesn't blink in and out", async () => {
    let n = 0, aux = 22, auxMax = 22;
    const r = rig({ read: () => { const c = 31 + (n++ % 4); return { gpu: c, aux, auxMin: 22, auxMax }; } }); await r.client.start();
    const shown: boolean[] = []; const see = (pc: PC) => shown.push(pc.readings!.some((x) => x.name === "Temperature #2"));
    await r.run(HOUR, 2000, see);
    expect(changes(shown)).toBeLessThanOrEqual(1); // was 900
    expect(shown.at(-1)).toBe(false);
    aux = 25; auxMax = 25; await r.run(4000, 2000, see); // It moved, so something is there.
    expect(shown.at(-1)).toBe(true);
    r.client.stop();
  });
});

describe("after something changes", () => {
  const stepLink = (apply: () => void): Partial<HelperLink> => ({ step: (async (m: string, q: { step: HelperStep }) => {
    if (m === "step.preview") return { outcome: "ready", nonce: "a".repeat(32), hash: await stepHash(canonicalStep(q.step) as HelperStep), expiresAt: "2027-01-01T00:00:00Z", verdict: { status: "allowed", tier: 1, admin: false, commands: [], reasons: [], rulesVersion: 1, why: "" }, before: "" };
    if (m === "step.apply") { apply(); return { outcome: "applied", undo: { kind: "native", id: "u1" }, result: { before: "", after: "", printed: "", rows: [] } }; }
    if (m === "step.undo") { apply(); return { outcome: "undone" }; }
    return {};
  }) as never });

  it("shows the free space right after Rig clears some", async () => {
    let free = 40; const r = rig({ link: stepLink(() => { free = 300; }), inventory: () => inv({ volumes: [{ letter: "C:", disk: 2, sizeGb: 893, freeGb: free }] }) });
    await r.client.start(); await r.run(20_000); expect(ids(r.client.view())).toContain("vol-C:");
    const pre = await r.client.previewStep("jason", { kind: "native", op: { name: "clearTemp" } } as never, false);
    if (pre.outcome !== "ready") throw new Error("no preview");
    await r.client.applyStep("jason", pre.nonce, { by: "you" } as never);
    await r.run(4000);
    expect(ids(r.client.view())).not.toContain("vol-C:");
    expect(r.client.view().stats!.find((x) => x.label === "Storage")!.value).toBe(66);
    r.client.stop();
  });

  it("keeps a worn SATA drive's alert through a fix", async () => {
    const worn = () => inv({ disks: inv().disks.map((d) => (d.number === 0 ? { ...d, healthPercent: undefined, smart: [{ id: 202, current: 12, worst: 12, raw: 88 }] } : d)) });
    const r = rig({ inventory: worn, link: { apply: async (c: { enabled: boolean }) => ({ undo: { ...c, enabled: !c.enabled }, verify: { ok: true } }) } as never });
    await r.client.start(); await r.run(10_000); expect(titles(r.client.view()).join()).toMatch(/wearing out/);
    await r.client.apply("jason", [{ kind: "fix", call: { kind: "windows.gameMode", enabled: false } }] as never, { by: "you" } as never);
    const n: number[] = []; await r.run(5 * MIN, 2000, (pc) => n.push(titles(pc).length));
    expect(new Set(n)).toEqual(new Set([1]));
    r.client.stop();
  });

  it("reads the parts again when Rig's window comes to the front, at most once a minute", async () => {
    let gone = false; const usb = inv({ disks: [...inv().disks, { model: "Samsung T7", media: "ssd", sizeGb: 1000, number: 3, external: true, status: "healthy" }] });
    const r = rig({ inventory: () => (gone ? inv() : usb) }); await r.client.start(); await r.run(2 * MIN); gone = true; r.calls.length = 0;
    await r.client.cameToFront(); await r.run(2000);
    expect(r.client.view().drives!.some((d) => /T7/.test(d.model))).toBe(false);
    for (let i = 0; i < 5; i++) { await r.client.cameToFront(); await r.run(2000); }
    expect(r.calls.filter((x) => x === "inventory")).toHaveLength(1);
    r.client.stop();
  });

  it("doesn't read the parts again at every look while that read keeps failing", async () => {
    let bad = false; const r = rig({ inventory: () => { if (bad) throw new Error("x"); return inv(); } });
    await r.client.start(); bad = true; r.calls.length = 0; r.c.t += 61_000;
    for (let i = 0; i < 50; i++) { r.c.t += 1000; await r.client.cameToFront(); }
    expect(r.calls.filter((x) => x === "inventory").length).toBeLessThanOrEqual(2); // was 50
    r.client.stop();
  });

  it("says when measuring the drives fails, and stops saying it's measuring", async () => {
    let bad = false; const r = rig({ link: { storage: async () => { if (bad) throw new Error("Rig's helper didn't answer in time."); return { running: true, volumes: [] } as never; } } });
    await r.client.start(); await r.run(4000); expect(r.client.view().drives!.some((d) => d.scanning)).toBe(true);
    bad = true;
    await expect(r.client.measureDrives!("jason")).rejects.toThrow("Rig couldn't measure the drives. Rig's helper didn't answer in time.");
    expect(r.client.view().drives!.some((d) => d.scanning)).toBe(false);
    r.client.stop();
  });
});

describe("opening Rig again", () => {
  it("doesn't take another drive's hottest today for the main drive's", async () => {
    // Older Rig logged the Optane module's temperature; the main drive is the NVMe at 41°.
    const r = rig({ read: () => ({ optane: 58, nvme: 41 }) });
    for (let i = 0; i < 12; i++) await r.store.addHistory({ t: r.c.t - 3 * HOUR + i * 10 * MIN, cpu: 50, gpu: 45, drive: 58, busy: false });
    await r.client.start(); await r.run(MIN);
    expect(r.client.view().parts!.ssd).toMatchObject({ temp: 41, tempMax: 41 });
    // The processor's and the card's own are still remembered.
    expect(r.client.view().parts!.cpu.tempMax).toBe(50);
    r.client.stop();
  });

  it("says it's ready once a start works, even after one that failed, so alert notifications go on", async () => {
    let bad = true; const r = rig({ inventory: () => { if (bad) throw new Error("Rig's helper didn't answer in time."); return inv(); } });
    let on = 0; void r.client.whenReady().then(() => { on++; });
    await r.client.start().catch(() => {}); expect(on).toBe(0);
    bad = false; await r.client.machines(); await Promise.resolve();
    expect(on).toBe(1);
    r.client.stop();
  });

  it("remembers today's hottest", async () => {
    let hot = true; const r = rig({ read: () => ({ cpu: hot ? 92 : 45, optane: hot ? 70 : 40, nvme: hot ? 70 : 40, load: 80 }) }); await r.client.start();
    await r.run(30 * MIN, 10_000); hot = false; await r.run(MIN); r.client.stop();
    const again = new LocalClient(r.link, r.store, null, { tickMs: 1e9, now: () => r.c.t }); await again.start();
    expect(again.view().parts!.ssd.tempMax).toBe(70); expect(again.view().parts!.cpu.tempMax).toBe(92); again.stop();
    r.c.t += 24 * HOUR; const next = new LocalClient(r.link, r.store, null, { tickMs: 1e9, now: () => r.c.t }); await next.start();
    expect(next.view().parts!.ssd.tempMax).toBe(40); next.stop();
  });

  it("draws the same cooler as before, without opening the Devices tab again", async () => {
    let list = [{ name: "NZXT Kraken X63", kind: "other", id: "USB\\VID_1E71&PID_2007\\1", ok: true }, { name: "My headphones", kind: "audio", id: "x", ok: true }];
    const r = rig({ link: { devices: async () => ({ devices: list }) as never } }); await r.client.start(); await r.client.devices("jason");
    const drawn = r.client.view().cooler; expect(drawn?.liquid).toBe(true); r.client.stop();
    const again = new LocalClient(r.link, r.store, null, { tickMs: 1e9, now: () => r.c.t }); await again.start();
    expect(again.view().cooler).toEqual(drawn);
    // Only the cooler is kept, not everything plugged in.
    expect(JSON.stringify(await r.store.get("coolerDevices"))).not.toContain("headphones");
    list = []; await again.devices("jason"); again.stop();
    const third = new LocalClient(r.link, r.store, null, { tickMs: 1e9, now: () => r.c.t }); await third.start();
    expect(third.view().cooler?.liquid).toBeUndefined(); third.stop();
  });
});

describe("the clock set back", () => {
  it("doesn't call readings live while the call it was set back during still hangs", async () => {
    let hold = false; let free = () => {};
    const r = rig({ link: { snapshot: async () => { if (hold) await new Promise<void>((ok) => { free = ok; }); return snap(r.c.t, {}); } } });
    await r.client.start(); await r.run(10_000);
    hold = true; const waiting = r.client.tick(); r.c.t -= 2 * HOUR;
    for (let i = 0; i < 12; i++) { r.c.t += 5000; await r.client.tick(); }
    expect(r.client.view().lastSync).toMatch(/^Readings paused/);
    hold = false; free(); await waiting; await r.run(4000);
    expect(r.client.view().lastSync).toBe("Live on this PC");
    r.client.stop();
  });

  it("goes on reading, logging and ending alerts right away", async () => {
    let hot = true; const r = rig({ read: () => (hot ? { cpu: 100, load: 90 } : { cpu: 45 }) }); await r.client.start(); await r.run(5 * MIN);
    expect(titles(r.client.view()).length).toBe(1);
    hot = false; r.c.t -= 8 * HOUR; r.calls.length = 0; const from = r.c.t; let last = from;
    await r.run(HOUR, 10_000, (pc, t) => { if (titles(pc).length) last = t; });
    expect(last - from).toBeLessThanOrEqual(3 * MIN);
    expect(r.calls.filter((x) => x === "facts").length).toBeGreaterThan(50);
    expect(r.calls.filter((x) => x === "inventory").length).toBeGreaterThanOrEqual(5);
    expect((await r.store.history(0)).filter((x) => x.t <= r.c.t).length).toBeGreaterThanOrEqual(5);
    r.client.stop();
  });

  it("still lists a shutdown Windows logged after an event from the future", async () => {
    const t0 = new Date("2026-12-22T14:00:00").getTime();
    const ev = (t: number) => ({ t, log: "System" as const, source: "Microsoft-Windows-Kernel-Power", id: 41, level: "critical" as const, message: "The system has rebooted without cleanly shutting down first." });
    let log = [ev(t0 + 8 * HOUR)]; const r = rig({ link: { events: async (since: number) => log.filter((e) => e.t >= since) } });
    await r.client.start(); await r.run(6 * MIN, 10_000); log = [...log, ev(r.c.t)]; const at = r.c.t; await r.run(12 * MIN, 10_000);
    expect((await r.client.events("jason")).some((e) => e.t === at)).toBe(true);
    r.client.stop();
  });
});
