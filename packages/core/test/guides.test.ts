// "What's wrong?": every problem gives at most two questions, and one thing to try at a time in plain words, whatever
// the PC says; what Rig reads puts the likely cause first; and nothing asks an AI before the end.
import { describe, expect, it } from "vitest";
import {
  cleanEvents, checkStep, checksDone, driveHealth, GUIDE_QUESTIONS, GUIDE_TRIES, guideCauses, guideFound, guideOf, guideNeeds, guideQuestion, guideRows, GUIDES, helperStep, nextQuestion, oneEach, PROBLEMS,
  type Disk, type Guide, type GuideAnswers, type GuideCause, type GuideChoice, type GuideFacts, type Issue, type NetworkReading, type PC, type RawEvent, type SleepWakeView,
} from "../src";
import { DemoClient } from "../src/demo";

DemoClient.pace = 0;
const DAY = 864e5;

/** Everything a guide can read of a demo PC. */
async function factsOf(id: string, opts: ConstructorParameters<typeof DemoClient>[0] = {}): Promise<GuideFacts> {
  const c = new DemoClient(opts);
  // The findings follow the events, so the PC is taken once they're in.
  const events = await c.events(id);
  const pc = await new Promise<PC>((r) => { const end = c.watch(id, (p) => { r(p); setTimeout(() => end()); }); });
  const [net, devices, drivers] = await Promise.all([c.checkNetwork(id), c.devices(id), c.drivers!(id)]);
  return {
    pc, now: Date.now(), events, history: await c.history(id, "30d"), today: await c.history(id, "24h"),
    running: { processes: [], apps: [] }, network: net.kind === "done" ? net.reading : null, sleep: await c.sleepWake(id),
    devices: devices.kind === "done" ? devices.read : null, drivers: drivers.kind === "done" ? drivers.read : null,
    crashes: await c.crashCauses(id), games: await c.gameReady(id), firmware: await c.firmware(id), space: await c.cleanupSizes(id), started: await c.bootedAt(id),
  };
}
/** Every way through a guide's questions. */
function paths(g: Guide, f: GuideFacts, a: GuideAnswers = {}): GuideAnswers[] {
  const q = nextQuestion(g, f, a);
  if (!q) return [a];
  expect(q.of).toBeLessThanOrEqual(GUIDE_QUESTIONS);
  expect(q.choices).not.toBe("reading");
  return (q.choices as readonly GuideChoice[]).flatMap((c) => { if (c.to) { expect(guideOf(c.to.guide)).toBeTruthy(); return []; } return paths(g, f, { ...a, [q.q.id]: c.id }); });
}
const words = (c: GuideCause) => [c.title, c.why ?? "", c.step.title, c.step.detail, ...(c.step.lines ?? []), c.step.ask ?? "", c.step.then ?? "", c.step.do?.kind === "open" ? c.step.do.link.label : c.step.do?.label ?? ""].join(" ");
const titles = (id: string, f: GuideFacts, a: GuideAnswers) => guideCauses(guideOf(id)!, f, a).map((c) => c.step.title);

describe("what's wrong", () => {
  it("covers the twelve problems", () => {
    expect(GUIDES.map((g) => g.id).sort()).toEqual(["crashes", "device", "freezes", "games", "hot", "internet", "loud", "sleep", "slow", "sound", "space", "turns-off"]);
  });

  for (const [name, id, opts] of [["a desktop", "demo-atlas", { atlasFull: true, stops: true, stutter: true }], ["a laptop", "demo-pebble", {}]] as const) {
    it(`gives one plain thing to try at a time on ${name}, whatever is picked`, async () => {
      const f = await factsOf(id, opts);
      // Nothing back but the PC, as on the website for a PC that's off.
      const bare: GuideFacts = { ...Object.fromEntries(Object.keys(f).map((k) => [k, null])), pc: f.pc, now: f.now };
      for (const facts of [f, bare]) for (const g of GUIDES) for (const a of paths(g, facts)) {
        const at = `${g.id} ${JSON.stringify(a)}`, rows = guideRows(g, facts, a), causes = guideCauses(g, facts, a);
        expect(checksDone(rows), at).toBe(true);
        expect(rows.every((r) => r.says && r.label), at).toBe(true);
        expect(causes.length, at).toBeGreaterThan(1);
        expect(causes.length, at).toBeLessThanOrEqual(GUIDE_TRIES);
        expect(new Set(causes.map((c) => c.step.title)).size, at).toBe(causes.length);
        for (const c of causes) {
          expect(words(c), at).not.toMatch(/—|\bAI\b|ask rig|undefined|null|NaN|\bone times\b/i);
          expect(c.step.title, at).toMatch(/^[A-Z].*[^.]$/);
          if (facts.pc.kind === "laptop") expect(words(c), at).not.toMatch(/case fan|side panel|open the side|green socket/);
          // Every change it leads to is one Rig's own checks take.
          const d = c.step.do;
          if (d?.kind === "card") { const built = helperStep(d.step); expect(typeof built, `${at} ${c.id}`).toBe("object"); expect(checkStep(built as never).status, `${at} ${c.id}`).not.toBe("refused"); }
        }
      }
    }, 60_000);
  }

  it("holds a check back until its read is in, and goes on without one that failed", async () => {
    const f = await factsOf("demo-atlas"), g = guideOf("internet")!, a = { who: "works", what: "dead" };
    expect(guideRows(g, { ...f, network: undefined }, a).every((r) => r.state === "reading")).toBe(true);
    const failed = guideRows(g, { ...f, network: null }, a);
    expect(checksDone(failed)).toBe(true);
    expect(failed[0].says).toBe("Couldn't read it");
    expect(titles("internet", { ...f, network: null }, a)).toContain("Restart your router");
    expect(guideNeeds(g, a)).toContain("network");
  });

  it("names what the connection check found first, and the router when nothing in the house works", async () => {
    const bad = await factsOf("demo-atlas", { netTrouble: "dns" });
    const [first] = guideCauses(guideOf("internet")!, bad, { who: "works", what: "dead" });
    expect([first.likely, first.title, first.step.title]).toEqual([true, "Website names don't get looked up", "Clear saved lookups"]);
    const fine = await factsOf("demo-atlas");
    expect(titles("internet", fine, { who: "none", what: "slow" })[0]).toBe("Restart your router");
    // Rig reaches the internet from here, so a page that doesn't load isn't the connection.
    expect(titles("internet", fine, { who: "works", what: "dead" })[0]).toBe("Try another browser and another site");
    // With another device fine, a router that answers badly isn't the first to blame.
    const slow: NetworkReading = { ...fine.network!, gateway: { ...fine.network!.gateway!, avgMs: 90 }, dns: { ...fine.network!.dns, ms: null } };
    expect(guideCauses(guideOf("internet")!, { ...fine, network: slow }, { who: "works", what: "dead" })[0].id).toBe("net/flushDns");
  });

  it("switches sound to the speakers that were meant, and says when Windows doesn't see them", async () => {
    const f = await factsOf("demo-atlas"), other = f.devices!.sound!.outputs.find((e) => !e.isDefault)!;
    const [c] = guideCauses(guideOf("sound")!, f, { what: "all", which: other.id });
    expect(c.step.do).toMatchObject({ kind: "card", step: { op: { name: "audioDefault", flow: "render", endpoint: other.id } } });
    expect(guideCauses(guideOf("sound")!, f, { what: "all", which: "missing" })[0].title).toBe("Windows doesn't see your speakers");
  });

  it("puts the power of the room ahead of the PC when something else goes dark too", async () => {
    const f = await factsOf("demo-atlas", { stops: true });
    expect(titles("turns-off", f, { doing: "load", room: "yes" })[0]).toBe("Try a socket on another circuit");
    expect(titles("turns-off", f, { doing: "load", room: "no" })[0]).toBe("Set the graphics card's power limit back");
    expect(titles("turns-off", f, { doing: "sleep" })[0]).toBe("Keep it from sleeping for a few days");
  });

  it("stops the device that woke it, by Windows' own name for it", async () => {
    const f = await factsOf("demo-atlas"), [c] = guideCauses(guideOf("sleep")!, f, { what: "wakes" });
    expect(c.title).toMatch(/2.5GbE Family Controller wakes it$/);
    const name = (c.step.do as { step: { op: { device: string } } }).step.op.device;
    expect((f.sleep as SleepWakeView).devices.map((d) => d.name)).toContain(name);
  });

  // "Healthy" has to come from the drive, whatever finding there is or isn't.
  it("gives a hard drive's own health to someone who hears clicking, never a guess", async () => {
    const f = await factsOf("demo-atlas"), g = guideOf("loud")!, a = { what: "click" };
    const disk = (d: Partial<Disk>): Disk => ({ model: "ST2000DM008-2FR102", sizeGb: 2000, media: "hdd", number: 3, ...d });
    /** The guide on a PC with only this hard drive beside its own SSD, with what Rig finds about it. */
    const hear = (d: Disk, issues: Issue[] = []) => {
      const facts = { ...f, pc: { ...f.pc, issues, drives: [...f.pc.drives!.filter((x) => x.media !== "hdd"), { model: d.model, disk: d.number, media: d.media, sizeGb: d.sizeGb, volumes: ["D:"], system: false, fills: [], unknown: [], health: driveHealth(d) }] } };
      return { row: guideRows(g, facts, a).find((r) => r.id === "drives")!, causes: guideCauses(g, facts, a) };
    };
    const found = (id: string, title: string): Issue => ({ id, severity: "bad", part: "ssd", title, body: "Back up what matters.", action: "", go: "pc" });

    expect(hear(disk({ status: "healthy" })).row).toMatchObject({ state: "ok", says: "Healthy" });
    expect(hear(disk({})).row).toMatchObject({ state: "quiet", says: "Not reported" });
    // Moved spots with a few failed reads: no finding yet, but not something to call healthy either.
    const watched = hear(disk({ status: "healthy", badSpots: { moved: 60, waiting: 0, unreadable: 0, failedReads: 3 } }));
    expect(watched.row).toMatchObject({ state: "look", says: "Keep an eye on it" });
    expect([watched.causes[0].id, watched.causes[0].likely]).toEqual(["hdd", true]);
    // Wearing out, by the finding Rig has for it.
    const worn = hear(disk({ status: "healthy", healthPercent: 8 }), [found("disk-ST2000DM008-2FR102", "The Seagate is wearing out")]);
    expect(worn.row).toMatchObject({ state: "look", says: "Nearly worn out" });
    expect(worn.causes[0].title).toBe("The Seagate is wearing out");
    expect(hear(disk({ status: "unhealthy" }), [found("disk-status-ST2000DM008-2FR102", "Windows says the Seagate is failing")]).row).toMatchObject({ state: "look", says: "Windows says it's failing" });
    // Errors it couldn't fix have no finding of their own.
    expect(hear(disk({ errors: 4 })).causes[0].title).toBe("The hard drive needs a look");
    // An SSD makes no sound, so one that's wearing out isn't what they hear.
    const ssd = { ...f, pc: { ...f.pc, drives: f.pc.drives!.filter((d) => d.media !== "hdd"), issues: [found("disk-Samsung SSD 990 PRO 2TB", "The Samsung is wearing out")] } };
    expect(guideRows(g, ssd, a).find((r) => r.id === "drives")).toMatchObject({ state: "ok", says: "None inside, so it isn't one" });
    expect(guideRows(g, { ...ssd, pc: { ...ssd.pc, drives: undefined } }, a).find((r) => r.id === "drives")).toMatchObject({ state: "quiet", says: "Not reported" });
  });

  it("counts a drive that's wearing out when it's slow, freezes or a game stutters, after what slows it down now", async () => {
    const f = await factsOf("demo-atlas"), worn: Issue = { id: `disk-${f.pc.drives![0].model}`, severity: "warn", part: "ssd", title: "The drive is wearing out", body: "It reports 12% of its life left.", action: "", go: "upgrades" };
    const facts = { ...f, pc: { ...f.pc, issues: [worn] } };
    for (const [id, a] of [["slow", { when: "always" }], ["freezes", { what: "moment" }], ["games", { what: "stutter", which: "other" }]] as const) {
      expect(guideRows(guideOf(id)!, facts, a).find((r) => r.id === "drive"), id).toMatchObject({ state: "look", says: "One needs a look" });
      expect(guideCauses(guideOf(id)!, facts, a).some((c) => c.title === worn.title), id).toBe(true);
    }
    // Its heat is another check's to say.
    const hot = { ...f, pc: { ...f.pc, issues: [{ ...worn, id: `disk-hot-${f.pc.drives![0].model}` }] } };
    expect(guideRows(guideOf("slow")!, hot, { when: "always" }).find((r) => r.id === "drive")!.says).not.toBe("One needs a look");
  });

  it("says a wake timer is set even when Windows didn't say whether timers are on", async () => {
    const f = await factsOf("demo-atlas"), v = f.sleep as SleepWakeView, timer = { ...v.timers[0], name: "Windows Update" };
    const see = (x: Partial<SleepWakeView>) => { const facts = { ...f, sleep: { ...v, wakes: [], ...x } }; return { says: guideRows(guideOf("sleep")!, facts, { what: "wakes" }).find((r) => r.id === "timers")!, causes: guideCauses(guideOf("sleep")!, facts, { what: "wakes" }) }; };
    const set = see({ timers: [timer], timerSetting: undefined });
    expect(set.says).toMatchObject({ state: "look", says: "1 set" });
    expect(set.causes.find((c) => c.id === "timers")).toMatchObject({ likely: true, title: "Windows Update is set to wake it" });
    expect(see({ timers: [], timerSetting: undefined }).says).toMatchObject({ state: "ok", says: "None set" });
    expect(see({ timers: [timer], timerSetting: { ac: "off", dc: "off" } }).says).toMatchObject({ state: "ok", says: "Off" });
  });

  it("has nobody reach into a desktop that's running", async () => {
    const f = await factsOf("demo-atlas");
    for (const c of guideCauses(guideOf("loud")!, f, { what: "click" }).filter((x) => /fan/.test(x.step.title))) {
      expect(c.step.detail).toMatch(/^Turn it off(,| and) unplug it/);
      expect(c.step.detail).not.toMatch(/PC on|pressing/);
    }
  });

  it("doesn't blame Secure Boot for a game that has run here before", async () => {
    const f = await factsOf("demo-atlas"), firmware = { ...f.firmware!, secureBoot: "off" as const }, g = guideOf("games")!;
    const ran = f.history!.find((p) => p.game)!.game!;
    expect(guideCauses(g, { ...f, firmware }, { what: "start", which: ran }).some((c) => c.id === "secure")).toBe(false);
    expect(guideCauses(g, { ...f, firmware }, { what: "start", which: "other" })[0].id).toBe("secure");
  });

  it("follows one stray error late, and a repeated one early", async () => {
    const f = await factsOf("demo-atlas"), at = (d: number): RawEvent => ({ t: f.now - d * DAY, log: "System", source: "Display", id: 4101, level: "warning", message: "Display driver nvlddmkm stopped responding and has successfully recovered." });
    const see = (n: number) => guideCauses(guideOf("freezes")!, { ...f, pc: { ...f.pc, issues: [] }, events: oneEach(cleanEvents(Array.from({ length: n }, (_, i) => at(i + 2)))) }, { what: "moment" }).find((c) => c.title.startsWith("The graphics driver stopped"));
    expect(see(1)?.likely).toBe(false);
    expect(see(3)?.likely).toBe(true);
  });

  it("says a restart is worth it only when it's been a while", async () => {
    const f = await factsOf("demo-atlas");
    expect(titles("slow", { ...f, started: f.now - 36e5 }, { when: "always" })).not.toContain("Restart it");
    const c = guideCauses(guideOf("slow")!, { ...f, started: f.now - 12 * DAY }, { when: "always" }).find((x) => x.step.title === "Restart it");
    expect([c?.likely, c?.title]).toEqual([true, "It hasn't restarted in 12 days"]);
  });

  it("asks what a test found, not whether it helped", async () => {
    const f = await factsOf("demo-atlas", { stops: true });
    const c = guideCauses(guideOf("turns-off")!, f, { doing: "load", room: "no" }).find((x) => x.about === "load-test")!;
    expect(c.step.ask).toBe("Did it turn off, freeze or stop early?");
  });

  it("starts Ask with what was answered, read, tried and skipped", async () => {
    const f = await factsOf("demo-atlas"), g = guideOf("hot")!, a = { when: "load" }, cs = guideCauses(g, f, a);
    const q = guideQuestion(g, "Atlas", ["When does it get hot? In games or heavy work."], guideRows(g, f, a), cs.slice(0, 1), cs.slice(1, 2));
    expect(q).toMatch(/^Atlas: it gets hot\. When does it get hot\? In games or heavy work\. Rig checked Processor: \d+°C/);
    expect(q).toContain(`I tried these and none helped: ${cs[0].step.title.charAt(0).toLowerCase()}${cs[0].step.title.slice(1)}.`);
    expect(q).toContain("I haven't tried these: ");
  });

  it("starts from search's own words, each at a guide and an answer there is", async () => {
    const f = await factsOf("demo-atlas");
    for (const p of PROBLEMS.filter((x) => x.guide)) {
      const g = guideOf(p.guide!.id)!;
      for (const [q, v] of Object.entries(p.guide!.answers ?? {})) { const c = g.questions.find((x) => x.id === q)!.choices; expect((typeof c === "function" ? c(f, {}) as readonly GuideChoice[] : c).some((x) => x.id === v), p.id).toBe(true); }
    }
    expect(guideFound("turns-off", (await factsOf("demo-atlas", { stops: true })).pc.issues)?.id).toBe("shutdowns");
  });
});
