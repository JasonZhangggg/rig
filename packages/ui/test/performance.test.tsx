// Performance: the list down the side and Back, one time for every part, and where links into it land.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PC } from "@rig/core";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; });
afterEach(() => cleanup());

const heard = () => act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
async function open(hash: string, client: DemoClient = new DemoClient()) { location.hash = hash; render(<RigApp client={client} />); await heard(); await screen.findByRole("navigation", { name: "Performance" }, { timeout: 8000 }); }
const go = async (hash: string) => { location.hash = hash; await heard(); };
/** Back, as the browser does it: some time after, with no hashchange where the address is the same. */
const back = () => act(async () => { const gone = new Promise((r) => window.addEventListener("popstate", r, { once: true })); history.back(); await gone; await new Promise((r) => setTimeout(r, 20)); });
const list = () => [...screen.getByRole("navigation", { name: "Performance" }).querySelectorAll("a")];
const names = () => list().map((a) => a.querySelector("b")!.textContent);
const here = () => list().filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.querySelector("b")!.textContent);
/** Presses one in the list, as a link does in a browser. */
const press = async (name: string) => { const a = list().find((x) => x.querySelector("b")!.textContent === name)!; fireEvent.click(a); await go(a.getAttribute("href")!); };
const time = () => screen.getAllByRole("radio", { checked: true }).find((r) => r.closest("[aria-label=When]"))?.textContent;
const pick = (name: string) => fireEvent.click(within(screen.getByRole("radiogroup", { name: "When" })).getByRole("radio", { name }));

/** The demo with something of its PC changed. */
const demoWith = (change: (pc: PC) => PC) => new (class extends DemoClient { override watch(id: string, cb: (pc: PC) => void) { return super.watch(id, (pc) => cb(change(pc))); } })();
/** The website: only the newest reading of a PC, and nothing of what runs on it. */
const website = () => Object.assign(new DemoClient(), { runningApps: undefined, traces: undefined });

describe("Performance's list", { timeout: 30_000 }, () => {
  it("has the apps, the whole PC and each part it reads, then games and recordings, each with an address Back returns to", async () => {
    await open("performance");
    expect(names().slice(0, 5)).toEqual(["Apps", "Whole PC", "Processor", "Graphics card", "Memory"]);
    expect(names().slice(-2)).toEqual(["Games", "Recordings"]);
    // A drive each, by its letter.
    expect(names()).toContain("Drive C:");
    expect(here()).toEqual(["Apps"]);
    // What each reads now is under its name.
    expect(list().find((a) => a.querySelector("b")!.textContent === "Processor")!.querySelector("small")!.textContent).toMatch(/^\d+%, \d+°C$/);

    const seen = ["Processor", "Drive C:", "Whole PC", "Games", "Recordings"], at: string[] = [];
    for (const name of seen) { await press(name); expect(here()).toEqual([name]); at.push(location.hash); }
    expect(at).toEqual(["#performance/cpu", expect.stringMatching(/^#performance\/drive-/), "#logs", "#games", "#recorded"]);
    for (const name of [...seen].reverse().slice(1)) { await back(); expect(here()).toEqual([name]); }
  });

  it("answers the older addresses", async () => {
    await open("running");
    for (const [hash, name] of [["running", "Apps"], ["logs", "Whole PC"], ["history", "Whole PC"], ["games", "Games"], ["recorded", "Recordings"], ["performance/ssd", "Drive C:"], ["performance/board", "Motherboard"]] as const) { await go(hash); expect(here(), hash).toEqual([name]); }
  });

  it("opens on the processor on the website, with no apps and no small lines", async () => {
    await open("performance", website());
    expect(names()[0]).toBe("Whole PC");
    expect(here()).toEqual(["Processor"]);
    expect(document.querySelector(".pf-thumb")).toBeNull();
    expect(screen.getByRole("region", { name: "Now" }).textContent).toMatch(/Usage\d+%/);
    // Only today's lowest and highest are known there.
    expect(screen.getByText("Lowest and highest are today's")).toBeTruthy();
    expect(document.querySelector(".pf")!.textContent).not.toMatch(/NaN|undefined/);
  });

  it("names a laptop's own parts, its battery among them", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    await open("logs");
    expect(names()).toContain("Whole laptop");
    expect(names()).toContain("Battery");
    expect(names()).not.toContain("Graphics card");
    await press("Battery"); pick("Now");
    expect(screen.getByRole("region", { name: "Now" }).textContent).toMatch(/Charge\d+%/);
  });

  it("leaves out a graphics card the PC doesn't have", async () => {
    await open("performance/cpu", demoWith((pc) => {
      const { gpu: _gone, ...parts } = pc.parts!;
      return { ...pc, parts, units: (pc.units ?? []).filter((u) => u.part !== "gpu"), readings: pc.readings?.filter((r) => r.part !== "gpu"), otherReadings: [] };
    }));
    expect(names()).not.toContain("Graphics card");
    // Its address still lands somewhere.
    await go("performance/gpu");
    expect(here()).toEqual(["Processor"]);
  });

  it("opens from one line on a narrow page, and closes once one is picked", async () => {
    await open("performance/cpu");
    const line = screen.getByRole("button", { name: /^Processor/, expanded: false });
    fireEvent.click(line);
    expect(line.getAttribute("aria-expanded")).toBe("true");
    await press("Memory");
    expect(screen.getByRole("button", { name: /^Memory/, expanded: false })).toBeTruthy();
  });
});

describe("Performance's time", { timeout: 30_000 }, () => {
  it("stays as picked from one part to the next, and is what it was on Back", async () => {
    await open("performance/cpu");
    expect(time()).toBe("Now");
    pick("Week");
    await press("Memory");
    expect(time()).toBe("Week");
    expect(await screen.findByRole("table", { name: "Day by day" }, { timeout: 8000 })).toBeTruthy();
    pick("Day");
    await press("Whole PC");
    expect(time()).toBe("Day");
    // The apps have only now, and don't change what's picked for the rest.
    await press("Apps");
    expect(time()).toBe("Now");
    expect((screen.getByRole("radio", { name: "Week" }) as HTMLButtonElement).disabled).toBe(true);
    await press("Processor");
    expect(time()).toBe("Day");
    // Games and recordings have ranges of their own.
    await press("Games");
    expect(screen.queryByRole("radiogroup", { name: "When" })).toBeNull();
    await back(); await back(); await back(); await back();
    expect([here(), time()]).toEqual([["Memory"], "Day"]);
  });

  it("opens the whole PC on the week from elsewhere, and #history on its sensors", async () => {
    await open("logs");
    expect(time()).toBe("Week");
    expect(screen.getByRole("switch", { name: "All sensors" }).getAttribute("aria-checked")).toBe("false");
    await go("overview"); await go("history");
    expect(time()).toBe("Week");
    expect(screen.getByRole("switch", { name: "All sensors" }).getAttribute("aria-checked")).toBe("true");
  });

  it("shows a drive's own day from one of its sensors, one step from where it was pressed", async () => {
    await open("performance");
    await press("Drive C:");
    const drive = location.hash;
    fireEvent.click(within(screen.getByRole("region", { name: "Sensors" })).getAllByRole("button", { name: /^Temperature/ })[0]);
    fireEvent.click(await screen.findByRole("button", { name: "See it over the day" }));
    await heard();
    expect([location.hash, here(), time()]).toEqual([drive, ["Drive C:"], "Day"]);
    expect(screen.queryByRole("dialog")).toBeNull();
    // The demo's log has no drive in it, and says so rather than showing another part's.
    expect(await screen.findByText("Nothing logged of Drive C: in this stretch.", {}, { timeout: 8000 })).toBeTruthy();
    await back();
    expect([location.hash, time()]).toEqual([drive, "Now"]);
  });

  it("shades the games on a part's charts, and opens a day from the week's table", async () => {
    await open("performance/gpu");
    pick("Week");
    const days = await screen.findByRole("table", { name: "Day by day" }, { timeout: 8000 });
    await waitFor(() => expect(document.querySelector(".ln-band.game")).toBeTruthy(), { timeout: 8000 });
    expect(screen.getByRole("region", { name: "Over this time" }).textContent).toMatch(/^Highest\d+°C.+limit \d+°CIn games\d+°Con averageAt rest\d+°Con averageUsage in games\d+%/);
    // Only its own readings: no picker for another part.
    expect(screen.queryByRole("button", { name: "Show Whole PC" })).toBeNull();
    fireEvent.click(within(days).getAllByRole("button")[1]);
    expect(time()).toBe("Day");
    expect(await screen.findByRole("heading", { name: "Yesterday" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Day after" }));
    expect(await screen.findByRole("heading", { name: "Today" })).toBeTruthy();
  });

  it("says a part's past couldn't be read, and tries again", async () => {
    const client = new DemoClient(), real = client.history.bind(client);
    let fail = true;
    client.history = async (...args) => { if (fail) throw new Error("offline"); return real(...args); };
    await open("performance/cpu", client);
    pick("Month");
    const alert = await screen.findByRole("alert", {}, { timeout: 8000 });
    fail = false;
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table", { name: "Day by day" }, { timeout: 8000 })).toBeTruthy();
  });
});
