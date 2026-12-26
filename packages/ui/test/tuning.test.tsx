// Tuning, as a person sees it on Tune: a line for each setting by part, the setting drawn and moved inside its limits,
// the card for a phone, and the run of one change across a restart.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardVolts, PC, PCEvent, Recording, RecordingInfo, TuneRun, UnitFacts } from "@rig/core";
import { DemoClient } from "@rig/core/demo";
import { NOW, week } from "../../core/test/fixtures/adviceLog";
import { x3dExpoOff } from "../../core/test/fixtures/advicePcs";
import { ownerPlay, ownerUnits, ownerVolts } from "../../core/test/fixtures/ownerWeek";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) => new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));
// jsdom has no PointerEvent, so a pointer would carry no position; a mouse event stands in.
if (!("PointerEvent" in window)) Object.assign(window, { PointerEvent: class extends MouseEvent { readonly pointerId = 1; } });

const { RigApp } = await import("../src/App");

interface Told { units?: UnitFacts[]; kind?: PC["kind"]; log?: boolean; events?: PCEvent[]; volts?: CardVolts[]; bootedAt?: number }
class Known extends DemoClient {
  constructor(public told: Told) { super(); }
  override watch(id: string, cb: (pc: PC) => void) {
    return super.watch(id, (pc) => cb({ ...pc, kind: this.told.kind ?? "tower", ...(this.told.units ? { units: this.told.units } : {}), readings: [...(pc.readings ?? []).filter((r) => r.part !== "fans" || r.type !== "control"), { id: "/lpc/0/control/0", part: "fans", name: "Fan #1", type: "control", value: 40 }] }));
  }
  private get day(): Recording { const by = Date.now() - NOW, { samples, sensors } = week(ownerPlay); return { id: "bg-d-2026-12-24", reason: "Background log", state: "done", startedAt: samples[0].t + by, finishedAt: Date.now(), sampleCount: samples.length, eventCount: 0, background: true, samples: samples.map((s) => ({ ...s, t: s.t + by })), sensors, events: [], limits: {} } as unknown as Recording; }
  override watchRecordings(_id: string, cb: (list: RecordingInfo[]) => void) { cb(this.told.log === false ? [] : [this.day]); return () => {}; }
  override async recording(_id: string, rid: string) { return rid === "bg-d-2026-12-24" ? this.day : null; }
  override async events() { return this.told.events ?? []; }
  override async bootedAt() { return this.told.bootedAt ?? null; }
  cardVolts() { return this.told.volts ?? null; }
}
const owner = (more: Told = {}) => new Known({ units: ownerUnits, volts: ownerVolts, ...more });

const pace = DemoClient.pace;
beforeEach(() => {
  DemoClient.pace = 0;
  localStorage.clear();
  localStorage.setItem("rig.pc", "demo-forge");
  window.scrollTo = () => {};
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); DemoClient.pace = pace; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const SLOW = { timeout: 15000 };
async function at(hash: string, client: DemoClient) {
  location.hash = hash;
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  return client;
}
/** Tune, once its list is here, with one line opened if asked. */
async function tuning(client: DemoClient, title?: string) {
  await at("tune", client);
  await waitFor(() => { expect(document.querySelector(".tu-all, .tu-shut")).toBeTruthy(); }, SLOW);
  if (title) { await waitFor(() => expect(name(title)).toBeTruthy(), SLOW); pick(title); }
  return document.querySelector<HTMLElement>("#main")!;
}
/** A setting's own line, by its title, and what opens it. */
const name = (title: string) => [...document.querySelectorAll<HTMLElement>(".tu-line .tu-name")].find((b) => b.querySelector("b")!.textContent === title);
const line = (title: string) => name(title)?.closest<HTMLElement>(".tu-line");
/** What a person moves in the open setting, under its line. */
const opened = () => within(document.querySelector<HTMLElement>(".tu-stage")!);
/** Tells Rig the memory timings in use, as CPU-Z shows them. */
async function typeTimings(timings = "15-17-17-35") {
  const item = screen.queryByRole("button", { name: /^Tighter timings/ });
  if (item && !screen.queryByRole("textbox", { name: /Memory timings in use/ })) fireEvent.click(item);
  fireEvent.change(await screen.findByRole("textbox", { name: /Memory timings in use/ }, SLOW), { target: { value: timings } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
}
const tune = (client: DemoClient) => tuning(client);
const titles = (part: string) => [...document.querySelectorAll(`.tu-line[data-part="${part}"] .tu-name b:first-child`)].map((b) => b.textContent);
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const pick = (title: string) => { if (name(title)!.getAttribute("aria-expanded") !== "true") fireEvent.click(name(title)!); };
/** What to type, by name, as it stands on the page. */
const wells = () => Object.fromEntries([...document.querySelectorAll(".tu-wells > div")].map((d) => [d.querySelector("dt")!.textContent, d.querySelector("b")!.textContent]));
const onPhone = () => Object.fromEntries([...document.querySelectorAll(".tu-paper label")].map((l) => [l.querySelector("span")!.firstChild!.textContent, l.querySelector("b")!.textContent]));
const says = () => document.querySelector(".tu-flag")!.textContent;

describe("what's worth a try", { timeout: 40000 }, () => {
  it("asks for the memory timings in use before it gives any to try, and again for other sticks", async () => {
    const page = await tuning(owner());
    await screen.findByRole("textbox", { name: /Memory timings in use/ }, SLOW);
    expect(page.textContent).not.toMatch(/\d+-\d+-\d+-\d+/);
    await typeTimings("16-20-20-40");
    // Not the profile's own, so there's nothing to step from. They stay in the box, in case they were typed wrong.
    await screen.findByText("Not the profile's 15-17-17-35, so no tested start", {}, SLOW);
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Memory timings in use/ }).value).toBe("16-20-20-40");
    expect(line("Tighter timings")).toBeUndefined();
    await typeTimings();
    await waitFor(() => expect(line("Tighter timings")).toBeTruthy(), SLOW);
    cleanup();
    await tuning(owner({ units: ownerUnits.map((u) => (u.kind === "stick" ? { ...u, facts: { ...u.facts, "ram.part": "OTHER" } } : u)) }));
    await screen.findByRole("textbox", { name: /Memory timings in use/ }, SLOW);
  });
  it("lists the owner's memory, short, with what each gains and risks, and draws the one that's opened", async () => {
    await tuning(owner());
    await typeTimings();
    await waitFor(() => expect(titles("ram")).toEqual(["Tighter timings", "One speed up"]), SLOW);
    expect(name("Tighter timings")!.textContent).toBe("Tighter timingsFirst data 32.7 → 31.3 nsCan corrupt files");
    expect(name("One speed up")!.textContent).toBe("One speed up+7% bandwidth, same waitCan corrupt files");
    expect(line("One speed up")!.textContent).toContain("3200");
    pick("Tighter timings");
    expect(wells()).toEqual({ "Memory speed": "3000", tCL: "15", tRCD: "16", tRP: "16", tRAS: "35", tRC: "51", tRFC: "525", Voltage: "1.35 V" });
  });
  it("lists the owner's graphics card", async () => {
    await tuning(owner());
    await waitFor(() => expect(titles("gpu")).toEqual(["Card fan curve", "Power limit", "Frame cap", "Undervolt", "Memory clock"]), SLOW);
  });
  it("has nothing for a part Rig has no advice for", async () => {
    await tuning(owner());
    await waitFor(() => expect(titles("gpu").length).toBe(5), SLOW);
    expect([...document.querySelectorAll(".tu-rows h2")].map((h) => h.textContent)).not.toContain("Case");
  });
  it("offers an AMD PC its EXPO profile, drawn", async () => {
    await tuning(new Known({ units: x3dExpoOff }), "Turn on EXPO");
    expect(wells()["Memory speed"]).toBe("EXPO 1, 6000 MT/s");
  });
  it("says one line when a laptop's maker sets it", async () => {
    const page = await tune(new Known({ units: ownerUnits, kind: "laptop" }));
    expect(page.textContent).toContain("The laptop's maker sets most of this.");
    expect(line("Tighter timings")).toBeUndefined();
  });
  it("shuts everything risky while memory crashes, with the reason in one line", async () => {
    const crash: PCEvent = { t: Date.now() - 864e5, log: "System", source: "BugCheck", id: 1001, level: "error", kind: "crash", message: "The computer has rebooted from a bugcheck. The bugcheck was: 0x0000001a (0x0, 0x0)." };
    await tuning(owner({ events: [crash] }));
    await waitFor(() => expect(document.querySelector(".tu-shut")?.textContent).toBe("No tuning until the memory is clean."), SLOW);
    // What puts it right is all there is to open.
    expect(titles("ram")).toEqual(["Fix memory errors first"]);
  });
  it("says what's missing when nothing has been recorded", async () => {
    await tuning(owner({ log: false, volts: undefined }), "Undervolt");
    expect(line("Undervolt")!.textContent).toMatch(/Play for \d+ minutes/);
    expect(line("Undervolt")!.querySelector(".tu-wait")!.textContent).toMatch(/0 of \d+ minutes seen/);
    expect(document.querySelector(".tu-wells")).toBeNull();
  });
});

describe("moving a setting", { timeout: 40000 }, () => {
  it("never leaves the card's own range, by keyboard or by hand", async () => {
    await tuning(owner(), "Power limit");
    const slider = () => opened().getByRole("slider", { name: "Power limit" }), now = () => Number(slider().getAttribute("aria-valuenow"));
    for (let i = 0; i < 60; i++) fireEvent.keyDown(slider(), { key: "ArrowRight" });
    expect(now()).toBe(240);
    for (let i = 0; i < 60; i++) fireEvent.keyDown(slider(), { key: "ArrowLeft" });
    expect(now()).toBe(100);
    expect(wells()["In watts"]).toBe("100 W");
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, right: 640, bottom: 230, width: 640, height: 230, x: 0, y: 0, toJSON() {} } as DOMRect);
    fireEvent.pointerDown(slider(), { clientX: 10, clientY: 200 });
    fireEvent.pointerMove(slider(), { clientX: 5000, clientY: 200 });
    fireEvent.pointerUp(slider(), { clientX: 5000, clientY: 200 });
    expect(now()).toBe(240);
    // Home is the place Rig would start.
    fireEvent.keyDown(slider(), { key: "Home" });
    expect(now()).toBe(175);
  });
  it("keeps a fan curve rising, over its floor and full by the limit", async () => {
    await tuning(owner(), "Card fan curve");
    const points = () => opened().getAllByRole("slider").map((e) => Number(e.getAttribute("aria-valuenow")));
    for (const p of points().map((_, i) => i)) for (let i = 0; i < 120; i++) fireEvent.keyDown(opened().getAllByRole("slider")[p], { key: "ArrowDown" });
    const down = points();
    expect(Math.min(...down)).toBeGreaterThanOrEqual(20);
    expect(down[down.length - 1]).toBe(100);
    expect([...down].sort((a, b) => a - b)).toEqual(down);
    expect(says()).toMatch(/Your own curve/);
    press("Reset");
    expect(says()).toBe("Start here");
  });
  it("goes no tighter with memory than the choices, and says what comes first", async () => {
    await tuning(owner());
    await typeTimings();
    await waitFor(() => expect(line("Tighter timings")).toBeTruthy(), SLOW);
    pick("Tighter timings");
    const steps = screen.getByRole("group", { name: /[Ss]teps tighter/ });
    fireEvent.click(within(steps).getByRole("button", { name: "2" }));
    expect(wells()).toMatchObject({ tCL: "14", tRCD: "16", tRP: "16", tRAS: "35", Voltage: "1.35 V" });
    expect(says()).not.toBe("Start here");
  });
  it("carries what's on the ruler into the setting on Tune", async () => {
    await tune(owner());
    const slider = await screen.findByRole("slider", { name: "Power limit" }, SLOW);
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    const watts = slider.getAttribute("aria-valuetext")!.split(",")[0];
    fireEvent.click(screen.getByRole("button", { name: /^Power limit/ }));
    await waitFor(() => expect(wells()["In watts"]).toBe(watts));
  });
});

describe("one change", { timeout: 40000 }, () => {
  /** Tune with the memory timings told, and their line open. */
  async function memory(client = owner()) {
    await tuning(client);
    if (!line("Tighter timings")) await typeTimings();
    await waitFor(() => expect(line("Tighter timings")).toBeTruthy(), SLOW);
    pick("Tighter timings");
    return client;
  }
  const stands = (title: string) => line(title)!.querySelector(".tu-out b")!.textContent;

  it("gives the phone the values on the screen, whatever they were moved to", async () => {
    await memory();
    for (const tighter of ["1", "2", "3"]) {
      fireEvent.click(within(screen.getByRole("group", { name: /[Ss]teps tighter/ })).getByRole("button", { name: tighter }));
      const { "Memory speed": speed, ...timings } = wells();
      if (!screen.queryByRole("button", { name: "For your phone" })) press(/Set it/);
      press("For your phone");
      const { "Memory speed": same = speed, ...typed } = onPhone();
      expect(typed).toEqual(timings);
      expect(same).toBe(speed);
      const card = within(screen.getByRole("dialog", { name: "Tighter timings" }));
      expect(card.getByRole("list", { name: "Where it is" }).textContent).toBe("OCAdvanced DRAM Configuration");
      fireEvent.click(card.getByRole("button", { name: "Close" }));
    }
  });
  it("asks for a backup only where files are at stake", async () => {
    await memory();
    expect([...document.querySelectorAll(".tu-steps li")].map((l) => l.textContent)).toEqual(["1Back up", "2Set it", "3Test", "4Keep"]);
    cleanup();
    await tuning(owner());
    await waitFor(() => expect(titles("motherboard").length).toBeGreaterThan(0), SLOW);
    pick(titles("motherboard")[0]!);
    await waitFor(() => expect([...document.querySelectorAll(".tu-steps li")].map((l) => l.textContent)).toEqual(["1Set it", "2Test", "3Keep"]), SLOW);
  });
  it("is where it was after a restart, on Home and on Tune, then is kept or goes back", async () => {
    await memory();
    press(/Set it/); press("I've set it");
    expect(stands("Tighter timings")).toBe("Step 3 of 4");
    cleanup();

    await at("overview", owner({ bootedAt: Date.now() + 60_000 }));
    const home = await waitFor(() => { const e = document.querySelector<HTMLElement>(".tu-home"); expect(e).toBeTruthy(); return e!; }, SLOW);
    expect(home.textContent).toBe("Tighter timingsStep 3 of 4Continue");
    fireEvent.click(within(home).getByRole("button", { name: "Continue" }));
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    await screen.findByRole("heading", { name: "Under way" }, SLOW);
    expect((await screen.findByText("It started. Test it now.", {}, SLOW)).className).toContain("tu-said");
    expect(wells()).toMatchObject({ tRCD: "16", tRC: "51" });
    press("It passed"); press("Keep it");

    await waitFor(() => expect(screen.queryByRole("heading", { name: "Under way" })).toBeNull());
    const kept = within(screen.getByRole("region", { name: /^Kept, and what it gained/ }));
    expect(kept.getByText(/tRCD 16, tRP 16, tRC 51/)).toBeTruthy();
    fireEvent.click(kept.getByRole("button", { name: /Go back/ }));
    await screen.findByRole("heading", { name: "Under way" });
    fireEvent.click(screen.queryByRole("button", { name: "It's back" }) ?? screen.getByRole("button", { name: /^Tighter timings/ }));
    if (screen.queryByRole("button", { name: "It's back" })) { expect(document.querySelector(".tu-run")!.textContent).toContain("Load XMP again"); press("It's back"); }
    await waitFor(() => expect(Object.keys(localStorage).filter((k) => k.startsWith("rig.tuning."))).toEqual([]));
  });
  const keptIn = () => Object.keys(localStorage).find((k) => k.startsWith("rig.tuning.")) ?? "", store = () => JSON.parse(localStorage.getItem(keptIn()) ?? "[]") as TuneRun[];
  const edit = (change: (r: TuneRun) => void) => { const all = store(); expect(all.length).toBeGreaterThan(0); all.forEach(change); localStorage.setItem(keptIn(), JSON.stringify(all)); };
  it("brings a value an older run left outside the card's range back inside it", async () => {
    await tuning(owner(), "Power limit"); press(/Set it/); press("I've set it");
    edit((r) => { r.step = "set"; r.at = { kind: "power", to: 900 }; });
    cleanup();
    await tuning(owner(), "Power limit");
    await waitFor(() => expect(wells()["In watts"]).toBe("240 W"), SLOW);
    await waitFor(() => expect(store()[0].typed.map((t) => t.to)).toEqual(["109%", "240 W"]));
  });
  it("shows nothing of a run once other memory is in", async () => {
    await memory();
    press(/Set it/); press("I've set it");
    cleanup();
    const other = ownerUnits.map((u) => (u.kind === "stick" ? { ...u, facts: { ...u.facts, "ram.part": "F4-3600C16D-32GTZN" } } : u));
    await tuning(owner({ units: other }));
    await typeTimings();
    await waitFor(() => expect(titles("ram").length).toBe(2));
    expect(stands("Tighter timings")).not.toMatch(/Step/);
    // The old sticks back in: it goes on where it was.
    cleanup();
    await memory();
    expect(stands("Tighter timings")).toBe("Step 3 of 4");
  });
  it("keeps what a person had dialed in when they open it again on Tune", async () => {
    await memory();
    press(/Back up/); press("Done");
    fireEvent.click(within(screen.getByRole("group", { name: /[Ss]teps tighter/ })).getByRole("button", { name: "2" }));
    await waitFor(() => expect(store()[0].typed.find((t) => t.what === "tCL")!.to).toBe("14"));
    cleanup();
    await tune(owner());
    await screen.findByRole("heading", { name: "Under way" }, SLOW);
    pick("Tighter timings");
    await waitFor(() => expect(wells().tCL).toBe("14"));
    expect(store()[0].typed.find((t) => t.what === "tCL")!.to).toBe("14");
  });
  it("goes back by the way that was right when it was set, whatever Rig advises by now", async () => {
    await memory();
    press(/Set it/); press("I've set it"); press("It failed");
    edit((r) => { r.advice.undo = ["The first way back."]; });
    cleanup();
    await memory();
    expect(document.querySelector(".tu-run")!.textContent).toContain("The first way back.");
  });
  it("takes back Kept when the BIOS lost the profile, and offers it again", async () => {
    await tuning(new Known({ units: x3dExpoOff }), "Turn on EXPO");
    press(/Set it/); press("I've set it"); press("It passed"); press("Keep it");
    await waitFor(() => expect(store()).toEqual([]));
    expect(line("Turn on EXPO")).toBeTruthy();
  });
  it("reads back what it can: the speed the memory runs at now", async () => {
    await memory();
    pick("One speed up"); press(/Set it/); press("I've set it");
    cleanup();
    const faster = ownerUnits.map((u) => (u.part === "ram" && u.kind !== "stick" ? { ...u, facts: { ...u.facts, "ram.speed": 3200 } } : u));
    await tuning(owner({ units: faster }), "One speed up");
    expect(await screen.findByText("Memory runs at 3200. It took.", {}, SLOW)).toBeTruthy();
  });
  it("never offers to set it for them", async () => {
    await memory();
    press(/Set it/);
    expect(document.querySelector(".tu-acts")!.textContent).toBe("For your phoneI've set it");
  });
});

describe("the whole PC", { timeout: 40000 }, () => {
  it("has a line each by part on Tune, over the tools that were there", async () => {
    await tune(owner());
    await screen.findByRole("slider", { name: "Undervolt" }, SLOW);
    const heads = [...document.querySelectorAll(".tu-rows h2")].map((h) => h.textContent);
    expect(heads).toEqual(["Graphics card", "Fans", "Memory", "Motherboard", "Power supply"]);
    for (const name of [/^Worth trying/, /^Checks and power/, /^Kept, and what it gained/]) expect(screen.getByRole("region", { name })).toBeTruthy();
    expect(screen.getAllByText("Already right")).toHaveLength(1);
  });
  it("doesn't nag: Home says nothing of it until a change is under way", async () => {
    await at("overview", owner());
    await screen.findByRole("heading", { level: 1 }, SLOW);
    await act(async () => { await new Promise((r) => setTimeout(r, 1500)); });
    expect(document.querySelector(".tu-home")).toBeNull();
    expect(document.body.textContent).not.toMatch(/to try|[Tt]ighter timings/);
  });
  it("says everything in short lines", async () => {
    await tuning(owner());
    await waitFor(() => expect(document.querySelectorAll(".tu-line").length).toBeGreaterThan(6), SLOW);
    const short = () => { for (const said of document.querySelectorAll(".tu-lines li, .tu-name, .tu-fig dt, .tu-from li")) for (const sentence of said.textContent!.split(/(?<=[.?:])\s+/)) expect(sentence.split(/\s+/).length, sentence).toBeLessThanOrEqual(16); };
    for (let i = 0; i < document.querySelectorAll(".tu-name").length; i++) {
      fireEvent.click(document.querySelectorAll(".tu-name")[i]);
      for (let k = 0; k < document.querySelectorAll(".tu-steps button").length; k++) {
        const step = document.querySelectorAll<HTMLElement>(".tu-steps button")[k];
        if (step.getAttribute("aria-expanded") !== "true") fireEvent.click(step);
        short();
      }
      short();
    }
  });
  it("is in the palette, by part", async () => {
    await at("overview", owner());
    await screen.findByRole("navigation", { name: "Main" }, SLOW);
    fireEvent.click(screen.getByRole("button", { name: /Search or ask/ }));
    const search = within(screen.getByRole("dialog", { name: "Search" }));
    fireEvent.change(search.getByRole("textbox", { name: "Search" }), { target: { value: "memory timings" } });
    fireEvent.click((await search.findAllByRole("button", { name: /^Tune memory/ }))[0]);
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    // The whole list, with memory's own in view.
    await screen.findByRole("heading", { level: 1, name: "Tune" }, SLOW);
    expect(location.hash).toBe("#tune");
    await waitFor(() => expect(document.activeElement?.textContent).toMatch(/^Memory/), SLOW);
  });
});
