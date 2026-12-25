// Tuning, as a person sees it: the list on a part's own tab, the setting drawn and moved inside its limits, the card for
// a phone, the run of one change across a restart, and the whole PC on Tune.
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
async function tuning(part: string, client: DemoClient) {
  await at(`pc/${part}`, client);
  fireEvent.click(await screen.findByRole("tab", { name: "Tuning" }, SLOW));
  await waitFor(() => { expect(document.querySelector(".tu")).toBeTruthy(); }, SLOW);
  return document.querySelector<HTMLElement>(".tu")!;
}
/** Tells Rig the memory timings in use, as CPU-Z shows them. */
async function typeTimings(timings = "15-17-17-35") {
  const item = screen.queryByRole("button", { name: /^Tighter timings/ });
  if (item && !screen.queryByRole("textbox", { name: /Memory timings in use/ })) fireEvent.click(item);
  fireEvent.change(await screen.findByRole("textbox", { name: /Memory timings in use/ }, SLOW), { target: { value: timings } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
}
async function tune(client: DemoClient) {
  await at("tune", client);
  await waitFor(() => { expect(document.querySelector(".tu-all, .tu-shut")).toBeTruthy(); }, SLOW);
  return document.querySelector<HTMLElement>("#main")!;
}
const list = () => [...document.querySelectorAll(".tu-item")].map((e) => [...e.children].map((c) => c.textContent).join(" | "));
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const pick = (title: string) => fireEvent.click(within(screen.getByRole("group", { name: "Worth a try" })).getByRole("button", { name: new RegExp(title) }));
/** What to type, by name, as it stands on the page. */
const wells = () => Object.fromEntries([...document.querySelectorAll(".tu-wells > div")].map((d) => [d.querySelector("dt")!.textContent, d.querySelector("b")!.textContent]));
const onPhone = () => Object.fromEntries([...document.querySelectorAll(".tu-paper label")].map((l) => [l.querySelector("span")!.firstChild!.textContent, l.querySelector("b")!.textContent]));
const says = () => document.querySelector(".tu-flag")!.textContent;

describe("a part's Tuning tab", { timeout: 40000 }, () => {
  it("asks for the memory timings in use before it gives any to try, and again for other sticks", async () => {
    const tab = await tuning("ram", owner());
    await screen.findByRole("textbox", { name: /Memory timings in use/ }, SLOW);
    expect(tab.textContent).not.toMatch(/\d+-\d+-\d+-\d+/);
    await typeTimings("16-20-20-40");
    // Not the profile's own, so there's nothing to step from. They stay in the box, in case they were typed wrong.
    await screen.findByText("Not the profile's 15-17-17-35, so no tested start", {}, SLOW);
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Memory timings in use/ }).value).toBe("16-20-20-40");
    expect(tab.textContent).not.toMatch(/15-16-16-35/);
    await typeTimings();
    await waitFor(() => expect(tab.textContent).toMatch(/15-16-16-35/), SLOW);
    cleanup();
    await tuning("ram", owner({ units: ownerUnits.map((u) => (u.kind === "stick" ? { ...u, facts: { ...u.facts, "ram.part": "OTHER" } } : u)) }));
    await screen.findByRole("textbox", { name: /Memory timings in use/ }, SLOW);
  });
  it("lists the owner's memory, short, and draws the first", async () => {
    await tuning("ram", owner());
    await typeTimings();
    await waitFor(() => expect(list()).toEqual([
      "Tighter timings | 15-17-17-35→ to 15-16-16-35 | First data 32.7 → 31.3 nsCan corrupt files",
      "One speed up | 3000→ to 3200 MT/s | +7% bandwidth, same waitCan corrupt files",
    ]));
    expect(wells()).toEqual({ "Memory speed": "3000", tCL: "15", tRCD: "16", tRP: "16", tRAS: "35", tRC: "51", tRFC: "525", Voltage: "1.35 V" });
    // Said once under the name, on this tab only.
    expect(document.querySelector(".part-page")!.textContent).toContain("2 to try");
    fireEvent.click(screen.getByRole("tab", { name: "Sensors" }));
    expect(document.querySelector(".part-page")!.textContent).not.toContain("to try");
  });
  it("lists the owner's graphics card", async () => {
    await tuning("gpu", owner());
    await waitFor(() => expect(list().map((l) => l.split(" | ")[0])).toEqual(["Card fan curve", "Power limit", "Frame cap", "Undervolt", "Memory clock"]));
  });
  it("comes after Sensors, and only on parts Rig has advice for", async () => {
    await at("pc/ram", owner());
    await screen.findByRole("tab", { name: "Tuning" }, SLOW);
    const tabs = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(tabs.indexOf("Tuning")).toBe(tabs.indexOf("Sensors") + 1);
    cleanup();
    await at("pc/case", owner());
    await waitFor(() => expect(document.querySelector(".part-page")).toBeTruthy(), SLOW);
    expect(screen.queryByRole("tab", { name: "Tuning" })).toBeNull();
  });
  it("offers an AMD PC its EXPO profile, drawn", async () => {
    await tuning("ram", new Known({ units: x3dExpoOff }));
    await waitFor(() => expect(document.querySelector(".tu-stage h2")?.textContent).toMatch(/EXPO/));
    expect(wells()["Memory speed"]).toBe("EXPO 1, 6000 MT/s");
  });
  it("says one line when a laptop's maker sets it", async () => {
    const page = await tune(new Known({ units: ownerUnits, kind: "laptop" }));
    expect(page.textContent).toContain("The laptop's maker sets most of this.");
    expect(document.querySelector('[aria-label^="Tighter timings"]')).toBeNull();
  });
  it("shuts everything risky while memory crashes, with the reason in one line", async () => {
    const crash: PCEvent = { t: Date.now() - 864e5, log: "System", source: "BugCheck", id: 1001, level: "error", kind: "crash", message: "The computer has rebooted from a bugcheck. The bugcheck was: 0x0000001a (0x0, 0x0)." };
    const tab = await tuning("ram", owner({ events: [crash] }));
    await waitFor(() => expect(tab.ownerDocument.querySelector(".tu-shut")?.textContent).toBe("No tuning until the memory is clean."));
    expect(document.querySelector(".tu-wells")).toBeNull();
    expect(screen.queryByText("Tighter timings")).toBeNull();
  });
  it("says what's missing when nothing has been recorded", async () => {
    await tuning("gpu", owner({ log: false, volts: undefined }));
    await waitFor(() => expect(list().some((l) => l.startsWith("Undervolt"))).toBe(true));
    pick("Undervolt");
    expect(document.querySelector(".tu-wait")!.textContent).toMatch(/Play for \d+ minutes.*0 of \d+ minutes seen/);
    expect(document.querySelector(".tu-wells")).toBeNull();
  });
});

describe("moving a setting", { timeout: 40000 }, () => {
  it("never leaves the card's own range, by keyboard or by hand", async () => {
    await tuning("gpu", owner());
    await waitFor(() => expect(list().length).toBe(5));
    pick("Power limit");
    const slider = () => screen.getByRole("slider", { name: "Power limit" }), now = () => Number(slider().getAttribute("aria-valuenow"));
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
    await tuning("gpu", owner());
    await waitFor(() => expect(list().length).toBe(5));
    const points = () => screen.getAllByRole("slider").map((e) => Number(e.getAttribute("aria-valuenow")));
    for (const p of screen.getAllByRole("slider").map((_, i) => i)) for (let i = 0; i < 120; i++) fireEvent.keyDown(screen.getAllByRole("slider")[p], { key: "ArrowDown" });
    const down = points();
    expect(Math.min(...down)).toBeGreaterThanOrEqual(20);
    expect(down[down.length - 1]).toBe(100);
    expect([...down].sort((a, b) => a - b)).toEqual(down);
    expect(says()).toMatch(/Your own curve/);
    press("Reset");
    expect(says()).toBe("Start here");
  });
  it("goes no tighter with memory than the choices, and says what comes first", async () => {
    await tuning("ram", owner());
    await typeTimings();
    await screen.findByRole("group", { name: "Worth a try" }, SLOW);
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
  async function memory(client = owner()) { await tuning("ram", client); await waitFor(() => expect(document.querySelector(".tu-ask, .tu-tool, .tu-run")).toBeTruthy(), SLOW); if (document.querySelector(".tu-ask")) await typeTimings(); await screen.findByRole("group", { name: "Worth a try" }, SLOW); return client; }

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
    await tuning("motherboard", owner());
    await waitFor(() => expect([...document.querySelectorAll(".tu-steps li")].map((l) => l.textContent)).toEqual(["1Set it", "2Test", "3Keep"]), SLOW);
  });
  it("is where it was after a restart, on Home and on Tune, then is kept or goes back", async () => {
    await memory();
    press(/Set it/); press("I've set it");
    expect(document.querySelector(".tu-item em")!.textContent).toBe("Step 3 of 4");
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
    await tuning("gpu", owner());
    await waitFor(() => expect(list().length).toBe(5));
    pick("Power limit"); press(/Set it/); press("I've set it");
    edit((r) => { r.step = "set"; r.at = { kind: "power", to: 900 }; });
    cleanup();
    await tuning("gpu", owner());
    await waitFor(() => expect(wells()["In watts"]).toBe("240 W"), SLOW);
    await waitFor(() => expect(store()[0].typed.map((t) => t.to)).toEqual(["109%", "240 W"]));
  });
  it("shows nothing of a run once other memory is in", async () => {
    await memory();
    press(/Set it/); press("I've set it");
    cleanup();
    const other = ownerUnits.map((u) => (u.kind === "stick" ? { ...u, facts: { ...u.facts, "ram.part": "F4-3600C16D-32GTZN" } } : u));
    await tuning("ram", owner({ units: other }));
    await typeTimings();
    await waitFor(() => expect(list().length).toBe(2));
    expect(document.querySelector(".tu-item em")).toBeNull();
    // The old sticks back in: it goes on where it was.
    cleanup();
    await memory();
    expect(document.querySelector(".tu-item em")!.textContent).toBe("Step 3 of 4");
  });
  it("keeps what a person had dialed in when they open it again on Tune", async () => {
    await memory();
    press(/Back up/); press("Done");
    fireEvent.click(within(screen.getByRole("group", { name: /[Ss]teps tighter/ })).getByRole("button", { name: "2" }));
    await waitFor(() => expect(store()[0].typed.find((t) => t.what === "tCL")!.to).toBe("14"));
    cleanup();
    await tune(owner());
    await screen.findByRole("heading", { name: "Under way" }, SLOW);
    fireEvent.click(screen.getByRole("button", { name: /^Tighter timings/ }));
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
    await tuning("ram", new Known({ units: x3dExpoOff }));
    await waitFor(() => expect(document.querySelector(".tu-stage h2")?.textContent).toMatch(/EXPO/));
    press(/Set it/); press("I've set it"); press("It passed"); press("Keep it");
    await waitFor(() => expect(store()).toEqual([]));
    expect(document.querySelector(".tu-stage h2")!.textContent).toMatch(/EXPO/);
  });
  it("reads back what it can: the speed the memory runs at now", async () => {
    await memory();
    pick("One speed up"); press(/Set it/); press("I've set it");
    cleanup();
    const faster = ownerUnits.map((u) => (u.part === "ram" && u.kind !== "stick" ? { ...u, facts: { ...u.facts, "ram.speed": 3200 } } : u));
    await tuning("ram", owner({ units: faster }));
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
    for (const part of ["ram", "gpu", "fans", "motherboard"]) {
      await tuning(part, owner());
      await waitFor(() => expect(document.querySelector(".tu-stage")).toBeTruthy(), SLOW);
      const items = document.querySelectorAll(".tu-item").length || 1;
      for (let i = 0; i < items; i++) {
        const item = document.querySelectorAll<HTMLElement>(".tu-item")[i];
        if (item) fireEvent.click(item);
        for (let k = 0; k < document.querySelectorAll(".tu-steps button").length; k++) {
          const step = document.querySelectorAll<HTMLElement>(".tu-steps button")[k];
          if (step.getAttribute("aria-expanded") !== "true") fireEvent.click(step);
          for (const line of document.querySelectorAll(".tu-lines li, .tu-stage h2, .tu-fig dt, .tu-from li")) for (const sentence of line.textContent!.split(/(?<=[.?:])\s+/)) expect(sentence.split(/\s+/).length, sentence).toBeLessThanOrEqual(16);
        }
      }
      cleanup();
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
    expect((await screen.findByRole("tab", { name: "Tuning" }, SLOW)).getAttribute("aria-selected")).toBe("true");
  });
});
