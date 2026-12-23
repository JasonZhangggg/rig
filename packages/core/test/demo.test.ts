import { afterEach, describe, expect, it, vi } from "vitest";
import { driverRows, eventTitle, fanTrend, insightContext, manualLink, weekEvenings, weekTemps, type HistoryPoint, type ChatEvent, type PC, type Proposal, type WeekEvenings } from "../src";
import { DemoClient, fixtures } from "../src/demo";
import { demoBattery } from "../src/demo/battery";

DemoClient.pace = 0;

afterEach(() => { vi.useRealTimers(); });

/** The demo on Tuesday 17 November 2026 at 9 PM, local time, with each PC's last week. */
async function demoWeek(id: string): Promise<{ pc: PC; points: HistoryPoint[] }> {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 17, 21, 0));
  const demo = new DemoClient();
  const pc = (await demo.machines()).find((p) => p.id === id)!;
  return { pc, points: await demo.history(id, "7d") };
}

const sessions = (e: WeekEvenings) => e.days.map((d) => d.sessions.map((s) => [s.game, s.kind, s.start, s.hours]));

describe("demo history", () => {
  it("gives the desktop a week of evening games, one hot evening and an update in the background", async () => {
    const { pc, points } = await demoWeek("demo-atlas");
    const ctx = insightContext(pc);
    expect(sessions(weekEvenings(points, ctx))).toEqual([
      [["Cyberpunk 2077", "hot", 0.5, 4]],
      [["Baldur's Gate 3", "played", 2, 3]],
      [["Baldur's Gate 3", "played", 1, 4.5]],
      [["Baldur's Gate 3", "played", 3, 4.5]],
      [["Counter-Strike 2", "played", 1.5, 2.5]],
      [[null, "background", 2, 1]],
      [["Counter-Strike 2", "played", 1, 2]],
    ]);

    const temps = weekTemps(points, ctx);
    expect(temps.subject).toBe("gpu");
    expect(temps.days.every((d) => d.idle != null && d.typical != null && d.peak != null)).toBe(true);
    expect(temps.peak).toBe(temps.days[0].peak);
  });

  it("gives the laptop processor-only history with exports and light games", async () => {
    const { pc, points } = await demoWeek("demo-pebble");
    const ctx = insightContext(pc);
    expect(points.every((p) => p.gpu === null)).toBe(true);
    expect(sessions(weekEvenings(points, ctx))).toEqual([
      [[null, "background", 3, 1]],
      [["Stardew Valley", "played", 0, 2.5]],
      // Its Core Ultra 7 155H runs to 110°C, so exports in the low 90s aren't hot for it.
      [[null, "background", 2, 2]],
      [["Minecraft", "played", 1.5, 3.5]],
      [["Stardew Valley", "played", 1, 2]],
      [["Minecraft", "played", 2, 1.5]],
      [[null, "background", 1.5, 1.5]],
    ]);
    expect(weekTemps(points, ctx).subject).toBe("cpu");
  });

  it("spins the fans up in the evenings", async () => {
    const { pc, points } = await demoWeek("demo-atlas");
    const { columns } = fanTrend(points, insightContext(pc));
    expect(columns.every((c) => c.rpm != null)).toBe(true);
    const at = (hour: number) => columns.filter((c) => new Date(c.from).getHours() === hour);
    expect(at(6).every((c) => c.level! < 0.5)).toBe(true);
    expect(Math.max(...at(18).map((c) => c.level!))).toBe(1);
  });
  it("reads the same month as before for the PC page and the data download", async () => {
    // The readings follow the clock, so the month is pinned in one time zone.
    const zone = process.env.TZ;
    process.env.TZ = "UTC";
    try {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(2026, 10, 17, 21, 0));
      const demo = new DemoClient();
      await demo.machines();
      const month = async (id: string) => {
        const m = await demo.history(id, "30d");
        const sum = (k: keyof HistoryPoint) => Math.round(m.reduce((s, p) => s + (Number(p[k]) || 0), 0));
        return { points: m.length, cpu: sum("cpu"), gpu: sum("gpu"), fan: sum("fan"), cpuLoad: sum("cpuLoad"), mem: sum("mem"), busy: m.filter((p) => p.busy).length };
      };
      // Memory ran 5 points higher before Atlas turned Widgets off, just after its restore point two weeks ago: 2291 windows.
      // The hot Wednesday evening warms more as it goes on, and the card holds itself a degree under its limit.
      expect(await month("demo-atlas")).toEqual({ points: 4320, cpu: 205128, gpu: 204361, fan: 4910765, cpuLoad: 82417, mem: 141161 + 5 * 2291, busy: 648 });
      expect(await month("demo-pebble")).toEqual({ points: 4320, cpu: 253682, gpu: 0, fan: 9662040, cpuLoad: 76781, mem: 259527, busy: 390 });
    } finally {
      if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
    }
  });
});

describe("demo alerts", () => {
  it("shows the desktop's graphics card running hotter than it used to, and nothing on the laptop", async () => {
    const { pc } = await demoWeek("demo-atlas");
    expect(pc.alerts).toEqual([expect.objectContaining({ id: "hotter-than-usual:gpu", severity: "warn", title: "Graphics card runs hotter than it used to" })]);
    expect(pc.alerts![0].detail).toMatch(/^In .+ it's been at \d+°C lately, up from its usual \d+°C\./);
    expect(new Date(pc.alerts![0].since).getTime()).toBeLessThan(Date.now() - 864e5);
    expect(pc.health).toBeGreaterThanOrEqual(75);
    // Beside its two blue screens, which Home says too.
    expect(pc.issues!.map((i) => i.id)).toContain("crashes");
    expect(pc.summary).toBe("2 things need a look.");
    // The temperatures it quotes are the ones the month of history on the PC page shows.
    const month = await new DemoClient().history("demo-atlas", "30d");
    const game = /^In (.+?) it's/.exec(pc.alerts![0].detail)![1], day = 864e5;
    const temps = (from: number, to: number) => month.filter((x) => x.busy && x.game === game && x.gpu != null && Date.now() - x.t >= from * day && Date.now() - x.t < to * day).map((x) => x.gpu!);
    const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    expect(pc.alerts![0].detail).toContain(`at ${Math.round(median(temps(0, 7)))}°C lately, up from its usual ${Math.round(median(temps(14, 30)))}°C`);
    const { pc: laptop } = await demoWeek("demo-pebble");
    expect(laptop.alerts).toBeUndefined();
  });
});

describe("the demo's approval cards", () => {
  it("has one of each: a registry command, an admin firewall rule, an uninstall, a refusal and a recipe", async () => {
    const { demoCards, demoPreview } = await import("../src/demo");
    const seen = Object.fromEntries(demoCards.map((c) => { const p = demoPreview(c); return [c.key, p.outcome === "ready" ? `tier ${p.verdict.tier}${p.verdict.admin ? " admin" : ""}` : p.verdict.why]; }));
    expect(seen).toEqual({ registry: "tier 2", firewall: "tier 2 admin", uninstall: "tier 3", refused: "never", rollback: "tier 3", recipe: "tier 2", storageSense: "tier 2" });
  });

  it("brings each card up from its question, and a nonce works once", async () => {
    const { demoCards, demoPreview } = await import("../src/demo");
    const demo = new DemoClient();
    for (const c of demoCards) {
      const events: string[] = [];
      await demo.chat("demo-atlas", [{ id: "q", from: "you", text: c.ask }], (e) => { if (e.type === "proposal") events.push(e.proposal.title); });
      expect(events).toEqual([c.title]);
    }
    const meta = { by: "rig" as const };
    const registry = demoCards.find((c) => c.key === "registry")!;
    const read = await demo.previewStep("demo-atlas", { kind: "command", cmd: registry.cmd });
    expect(read).toEqual({ ...demoPreview(registry), nonce: expect.stringMatching(/^demo-registry-/), expiresAt: expect.any(String) });
    const nonce = read.outcome === "ready" ? read.nonce : "";
    expect((await demo.applyStep("demo-atlas", nonce, meta)).outcome).toBe("applied");
    expect((await demo.applyStep("demo-atlas", nonce, meta)).outcome).toBe("expired");
    expect((await demo.changes("demo-atlas"))[0].title).toBe("Show seconds on the taskbar clock");
    expect((await demo.undoStep("demo-atlas", "undo-registry")).outcome).toBe("undone");
    expect((await demo.changes("demo-atlas"))[0].status).toBe("undone");
  });

  it("answers a download with the maker's page as a link and a card at amber, applied and deleted again like any step", async () => {
    const { demoDownloadCard, demoPreview } = await import("../src/demo");
    const demo = new DemoClient();
    const events: ChatEvent[] = [];
    await demo.chat("demo-atlas", [{ id: "q", from: "you", text: demoDownloadCard.ask }], (e) => { events.push(e); });
    const steps = events.find((e) => e.type === "steps");
    expect(steps).toMatchObject({ links: [{ label: "MAG B650 TOMAHAWK WIFI drivers on msi.com", url: "https://www.msi.com/Motherboard/MAG-B650-TOMAHAWK-WIFI/support" }] });
    expect(events.find((e) => e.type === "proposal")).toMatchObject({ proposal: { tier: 2, steps: [{ kind: "native", op: { name: "download" } }] } });
    expect(demoPreview(demoDownloadCard)).toMatchObject({ outcome: "ready", verdict: { tier: 2, admin: false }, read: "Not downloaded yet" });
    // The card still shows after the chat read a web page, which finding the file takes.
    expect(demoPreview(demoDownloadCard, true).outcome).toBe("ready");
  });

  it("has a graphics setting, a settings file, an app window change, a firmware change and a restart into firmware setup, each brought up, applied and undone like a command", async () => {
    const { demoNativeCards, demoPreview, demoStep } = await import("../src/demo");
    const demo = new DemoClient();
    const meta = { by: "rig" as const };
    expect(demoNativeCards.map((c) => { const p = demoPreview(c); return [c.key, p.outcome === "ready" ? `tier ${p.verdict.tier}` : p.verdict.why]; })).toEqual([["gpu", "tier 1"], ["fileEdit", "tier 1"], ["screen", "tier 3"], ["firmware", "tier 3"], ["restartToFirmware", "tier 3"]]);
    for (const c of demoNativeCards) {
      const events: string[] = [];
      const proposals: Proposal[] = [];
      await demo.chat("demo-atlas", [{ id: "q", from: "you", text: c.ask }], (e) => {
        if (e.type === "proposal") { events.push(e.proposal.title); proposals.push(e.proposal); }
        if (e.type === "steps") events.push(e.firmwareSetup ? "steps with the restart button" : "steps");
      });
      // The restart takes nothing from the chat: it comes only from the app's button under firmware setup steps.
      expect(events).toEqual([c.key === "restartToFirmware" ? "steps with the restart button" : c.title]);
      // A screen card carries the look it came from, so the card can show the app's path and value.
      if (proposals.length) expect(proposals[0].looks).toEqual(c.look ? [c.look] : undefined);
      const read = await demo.previewStep("demo-atlas", demoStep(c));
      expect(read.outcome === "ready" && read.read).toBe(c.read);
      expect((await demo.applyStep("demo-atlas", read.outcome === "ready" ? read.nonce : "", meta)).outcome).toBe("applied");
      expect((await demo.changes("demo-atlas"))[0].applied[0].undo.kind).toBe("native");
      expect((await demo.undoStep("demo-atlas", `undo-${c.key}`)).outcome).toBe("undone");
    }
  }, 20_000);

  it("says where the board's manual puts Secure Boot, on the page the manual says it, and only claims the manual when it was read", async () => {
    const demo = new DemoClient();
    const answer = async (pc: string) => {
      const events: ChatEvent[] = [];
      await demo.chat(pc, [{ id: "q", from: "you", text: "How do I turn on Secure Boot?" }], (e) => events.push(e));
      const steps = events.find((e) => e.type === "steps");
      const sources = events.find((e) => e.type === "sources");
      return { text: events.map((e) => (e.type === "text" ? e.text : "")).join(""), steps: steps?.type === "steps" ? steps.steps : [], sources: sources?.type === "sources" ? sources.sources : [] };
    };
    const atlas = await answer("demo-atlas");
    expect(atlas.text).toBe("This PC's maker doesn't let Windows change Secure Boot, so it's done in BIOS setup. Your board's manual puts it under Settings, Security (page 2).");
    expect(atlas.steps).toEqual(["Save your work.", "Restart into BIOS with the button below.", "Open Settings, then Security, then Secure Boot.", "Set Secure Boot to Enabled.", "Press F10 to save and restart."]);
    // The manual's own page says the same place, and the answer links to it.
    const [manual] = await demo.manuals("demo-atlas");
    expect(atlas.sources).toEqual([{ kind: "Manual", label: `${manual.title}, p. 2`, url: manualLink(manual.id, 2) }]);
    const page = await demo.manualPage("demo-atlas", manual.id, 2);
    expect(page!.text.replace(/\s+/g, " ")).toContain("Secure Boot: in BIOS setup, open Settings, then Security, then Secure Boot.");
    // Each setting the BIOS tab links to is on its own page of the sample manual, as in a real one.
    const pageOf = async (q: string) => (await demo.searchManuals("demo-atlas", q, { manualId: manual.id, limit: 1 }))[0]?.page;
    expect([await pageOf("EXPO"), await pageOf("Secure Boot"), await pageOf("fTPM"), await pageOf("SVM Mode"), await pageOf("Boot Mode Select")]).toEqual([7, 2, 2, 6, 3]);
    // Pebble has no board manual read: the usual places, and no word about a manual's steps.
    const pebble = await answer("demo-pebble");
    expect(pebble.text).toBe("This PC's maker doesn't let Windows change Secure Boot, so it's done in BIOS setup. Rig hasn't read this board's manual, so these are the usual steps.");
    expect(pebble.steps).toContain("Find Secure Boot, usually under Security or Boot.");
    expect(pebble.sources).toEqual([]);
  });

  it("won't take a rolled-back card's nonce twice", async () => {
    const { demoCards } = await import("../src/demo");
    const demo = new DemoClient();
    const rollback = demoCards.find((c) => c.key === "rollback")!;
    const read = await demo.previewStep("demo-atlas", { kind: "command", cmd: rollback.cmd });
    const nonce = read.outcome === "ready" ? read.nonce : "";
    expect((await demo.applyStep("demo-atlas", nonce, { by: "rig" })).outcome).toBe("rolledBack");
    expect((await demo.applyStep("demo-atlas", nonce, { by: "rig" })).outcome).toBe("expired");
  });

  it("shows a firewall undo that something else got to first, and puts it back anyway when asked", async () => {
    const { demoCards } = await import("../src/demo");
    const demo = new DemoClient();
    const firewall = demoCards.find((c) => c.key === "firewall")!;
    const read = await demo.previewStep("demo-atlas", { kind: "command", cmd: firewall.cmd });
    await demo.applyStep("demo-atlas", read.outcome === "ready" ? read.nonce : "", { by: "rig" });
    expect(await demo.undoStep("demo-atlas", "undo-firewall")).toEqual({ outcome: "drifted", changed: ["The firewall rule Minecraft server"] });
    expect((await demo.changes("demo-atlas"))[0].status).toBe("applied");
    expect((await demo.undoStep("demo-atlas", "undo-firewall", true)).outcome).toBe("undone");
    expect((await demo.changes("demo-atlas"))[0].status).toBe("undone");
  });

  it("shows a tier 3 card, with why it asks for the word, when the chat read outside text", async () => {
    const { demoCards } = await import("../src/demo");
    const demo = new DemoClient();
    const uninstall = demoCards.find((c) => c.key === "uninstall")!;
    const read = await demo.previewStep("demo-atlas", { kind: "command", cmd: uninstall.cmd }, true);
    expect(read.outcome === "ready" && read.verdict.tier).toBe(3);
    expect(read.outcome === "ready" && read.verdict.reasons.join(" ")).toContain("asks you to type the word");
    expect((await demo.previewStep("demo-atlas", { kind: "command", cmd: uninstall.cmd }, false)).outcome).toBe("ready");
  });
});

describe("the demo's answers", () => {
  it("answers Home's graphics card finding from its own question, not the demo's catch-all", async () => {
    const demo = new DemoClient();
    const pc = (await demo.machines())[0];
    const finding = pc.alerts?.find((a) => a.part === "gpu" && a.ask);
    expect(finding).toBeTruthy();
    let text = "";
    const steps: string[][] = [];
    await demo.chat(pc.id, [{ id: "q", from: "you", text: finding!.ask! }], (e) => { if (e.type === "text") text += e.text; if (e.type === "steps") steps.push(e.steps); });
    expect(text).not.toMatch(/This is the demo/);
    expect(text).toMatch(/dust/);
    expect(steps).toHaveLength(1);
  });
});

// Each answer types itself out a word at a time, so these take a few seconds.
describe("the demo's answers to Rig's own buttons and starters", { timeout: 20_000 }, () => {
  /** Asks the demo one question, as the button or starter would, and gathers what comes back. */
  async function ask(text: string, pcId = "demo-atlas") {
    const demo = new DemoClient();
    const got = { text: "", steps: [] as string[], sources: [] as string[], proposals: [] as string[] };
    await demo.chat(pcId, [{ id: "q", from: "you", text }], (e) => {
      if (e.type === "text") got.text += e.text;
      if (e.type === "steps") got.steps.push(...e.steps);
      if (e.type === "sources") got.sources.push(...e.sources.map((x) => x.label));
      if (e.type === "proposal") got.proposals.push(e.proposal.title);
    });
    return got;
  }
  const catchAll = /This is the demo, so I'm answering from sample data/;

  it("answers the board's \"Ask if there's a newer one\" with the BIOS version and the maker's page, not Secure Boot", async () => {
    const demo = new DemoClient();
    const pc = (await demo.machines()).find((p) => p.id === "demo-atlas")!;
    const row = driverRows(pc).find((r) => r.what === "BIOS")!;
    // Manuals and drivers asks this; the board's BIOS tab asks the same with the part's kind in it.
    for (const q of [row.ask!.question, row.ask!.question.replace("newer BIOS", "newer motherboard BIOS")]) {
      const a = await ask(q);
      expect(a.text).toContain("BIOS 7D75v1H, released Mar 2026");
      expect(a.text).toMatch(/MSI's support page/);
      expect(a.text).toMatch(/Rig never updates or flashes firmware itself/);
      expect(a.text).not.toMatch(/Secure Boot/);
      expect(a.steps).toEqual([]);
      expect(a.sources).toEqual(["MSI MAG B650 TOMAHAWK WIFI, BIOS", "MSI support"]);
    }
    // Secure Boot still gets its own steps.
    expect((await ask("How do I turn on Secure Boot?")).text).toMatch(/Secure Boot/);
  });

  it("says plainly that Rig doesn't overclock, and doesn't offer the monitor's 165 Hz for MHz", async () => {
    const a = await ask("Overclock my graphics card by 200 MHz");
    expect(a.text).toMatch(/^Rig doesn't overclock/);
    expect(a.proposals).toEqual([]);
    // A screen question in Hz still gets the refresh rate change.
    expect((await ask("Can my monitor run at 165Hz?")).proposals).toEqual(["Run LG 27GP850 at 165 Hz"]);
  });

  it("answers Ask on each Windows event with what it means, not the demo's catch-all", async () => {
    const demo = new DemoClient();
    const events = await demo.events("demo-atlas");
    // The question Logs > Events asks (eventQuestion in the app).
    const question = (title: string) => `Windows logged "${title}" on Atlas on Nov 12 at 9:14 PM. What does it mean, and should I do anything?`;
    const titles = [...new Set(events.map(eventTitle))];
    expect(titles).toEqual(expect.arrayContaining(["Turned off without shutting down", "The graphics driver stopped and recovered"]));
    for (const t of titles) expect((await ask(question(t))).text).not.toMatch(catchAll);

    const off = await ask(question("Turned off without shutting down"));
    expect(off.text).toMatch(/didn't get to shut down/);
    expect(off.text).toMatch(/power supply or heat/);
    const reset = await ask(question("The graphics driver stopped and recovered"));
    expect(reset.text).toMatch(/screen going black/);
    expect(reset.text).toMatch(/near its 90°C limit/);
    expect(reset.steps).toContain("If it happens again, do a clean install of the graphics driver from NVIDIA's site.");
   }, 20_000);

  it("answers Home's \"How hot is too hot\" with each part's limit and what's normal", async () => {
    const a = await ask("How hot is too hot for Atlas?");
    expect(a.text).toMatch(/its processor at 89°C and its graphics card at 90°C/);
    expect(a.text).toMatch(/up to about 10° under those is normal/);
    expect(a.text).not.toMatch(/dust/);
    expect(a.sources).toEqual(["Processor, Heat", "Graphics card, Heat"]);
    // A laptop whose card limit is Rig's guess says so.
    expect((await ask("How hot is too hot for Comet?", "demo-comet")).text).toMatch(/graphics card at about 88°C.*\n\n.*laptops run closer/s);
  });

  it("answers the slow or loud check's \"Ask about settings\" with game settings, not dust", async () => {
    const a = await ask("Cyberpunk 2077 keeps my graphics card at 97% and the fans get loud. Which settings would make it quieter without losing much?");
    expect(a.text).toMatch(/^Cyberpunk 2077 keeps the graphics card at 97%/);
    expect(a.text).not.toMatch(/dust/);
    expect(a.steps).toEqual([
      "Cap the frame rate just under your screen's refresh rate: 162 fps on its 165 Hz.",
      "Turn on DLSS at Quality.",
      "Lower shadows and volumetric fog or clouds one step. They cost the most for the least you'd see.",
    ]);
    expect((await ask("What settings should I use for my games?")).steps).toHaveLength(3);
  });

  it("answers the builder starters: what to upgrade first, and where the front panel cables go", async () => {
    const up = await ask("What should I upgrade first?");
    expect(up.text).not.toMatch(catchAll);
    expect(up.text).toMatch(/the graphics card makes the biggest difference/);
    expect(up.text).toMatch(/With 32 GB of memory/);
    expect(up.text).toMatch(/Open Upgrades for Rig's pick for Atlas/);

    const fp = await ask("Where do the front panel cables plug in?");
    expect(fp.text).toMatch(/front panel header, F_PANEL.*\(page 9\)/);
    expect(fp.sources).toContain("Your board, Cables");
  });
});

describe("the demo laptop's battery", () => {
  afterEach(() => { vi.useRealTimers(); });
  const hhmm = (t: number) => new Date(t).toTimeString().slice(0, 5);

  it("is on battery at about 58% whenever the demo opens, at any hour", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    for (let m = 0; m < 24 * 60; m += 15) {
      const t = new Date(2026, 11, 4, 0, m).getTime();
      vi.setSystemTime(t);
      const b = demoBattery(structuredClone(fixtures.pebble.inv), t)!;
      expect({ at: hhmm(t), state: b.state }).toEqual({ at: hhmm(t), state: "discharging" });
      expect(Math.abs(b.level - 58)).toBeLessThan(3);
    }
  });

  it("stays on battery when the clock has moved on since it was first read", () => {
    const inv = structuredClone(fixtures.pebble.inv);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 19, 9, 0));
    expect(demoBattery(inv, Date.now())!.state).toBe("discharging");
    vi.setSystemTime(new Date(2026, 11, 4, 22, 50));
    expect(demoBattery(inv, Date.now())!.state).toBe("discharging");
  });
});

describe("the demo agrees with itself", () => {
  // Changes showed a new "1" every time the demo was opened: its newest change was made afresh, a few seconds later.
  it("made its newest change at the same time each time it's opened that day", async () => {
    const newest = async () => (await new DemoClient().changes("demo-atlas"))[0].at;
    const now = new Date(2026, 11, 23, 9, 0).getTime();
    vi.useFakeTimers({ toFake: ["Date"], now });
    try {
      const first = await newest();
      vi.setSystemTime(now + 5 * 36e5);
      expect(await newest()).toBe(first);
    } finally { vi.useRealTimers(); }
  });

  // Right now said 62% of memory was in use while Memory said 28%.
  it("says the same share of memory in use under Right now as its memory sensor reads", async () => {
    const c = new DemoClient();
    for (const pc of (await c.machines()).filter((m) => ["demo-atlas", "demo-pebble"].includes(m.id))) {
      const { memUsedMb, memTotalMb } = (await c.runningApps!(pc.id)).totals;
      expect(Math.abs((memUsedMb / memTotalMb) * 100 - pc.parts!.ram.load!)).toBeLessThan(3);
    }
  });
});
