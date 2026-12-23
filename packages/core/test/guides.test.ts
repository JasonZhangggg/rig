// "What's wrong?": every problem gives at most two questions, and one thing to try at a time in plain words, whatever
// the PC says; what Rig reads puts the likely cause first; and nothing asks an AI before the end.
import { describe, expect, it } from "vitest";
import {
  cleanEvents, checkStep, checksDone, GUIDE_QUESTIONS, GUIDE_TRIES, guideCauses, guideFound, guideOf, guideNeeds, guideQuestion, guideRows, GUIDES, helperStep, nextQuestion, oneEach, PROBLEMS,
  type Guide, type GuideAnswers, type GuideCause, type GuideChoice, type GuideFacts, type NetworkReading, type PC, type RawEvent, type SleepWakeView,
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
    expect(c.title).toMatch(/I225-V wakes it$/);
    const name = (c.step.do as { step: { op: { device: string } } }).step.op.device;
    expect((f.sleep as SleepWakeView).devices.map((d) => d.name)).toContain(name);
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
