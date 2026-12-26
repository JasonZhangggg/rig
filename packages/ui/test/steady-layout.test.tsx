// The page holds still and fits: it folds by its own width, not the window's; tabs stay where they were pressed; Back
// finds a page as it was left and closes a dialog before it leaves; rows don't move away from the pointer or the keyboard.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { PC, RunningRead } from "@rig/core";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

/** The browser's Navigation API, as Rig listens to it. jsdom has none. */
const navigation = new EventTarget();
Object.defineProperty(window, "navigation", { configurable: true, value: navigation });

const { RigApp } = await import("../src/App");
const { homeWith } = await import("./home");
const { computed } = await import("./cascade");

/** Ask beside the page at 1280, and a 1360 window with room to spare. */
const besideAsk = { width: 1280, page: 585 }, wide = { width: 1360 }, phone = { width: 390 };

async function open(hash: string, client: DemoClient = new DemoClient()) {
  location.hash = hash;
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  return client;
}
const go = (hash: string) => act(async () => { location.hash = hash; await new Promise((r) => setTimeout(r, 30)); });
/** The browser's Back: it says where it's going first, and stays when it's told to. */
async function back(to: string) {
  const e = Object.assign(new Event("navigate", { cancelable: true }), { navigationType: "traverse", destination: { url: new URL(to, location.href).href } });
  await act(async () => {
    navigation.dispatchEvent(e);
    // It goes some time after it's asked, later on a busy machine, so this waits until it's there.
    const there = e.defaultPrevented ? null : new Promise((r) => window.addEventListener("popstate", r, { once: true }));
    if (there) history.back();
    await there;
    await new Promise((r) => setTimeout(r, 30));
  });
  return e.defaultPrevented;
}

let pace = 1;
beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; pace = DemoClient.pace; DemoClient.pace = 0; });
vi.setConfig({ testTimeout: 40_000 });
afterEach(() => { cleanup(); vi.useRealTimers(); DemoClient.pace = pace; });

describe("A page beside Ask", () => {
  it("folds Keyboard and mouse's rows, so their buttons stay on the page, and keeps them on one line where there's room", async () => {
    await open("windows/input");
    const slider = (await screen.findByRole("slider", { name: "Pointer speed" })).closest(".km-row")!;
    expect(computed(slider, "grid-template-columns", wide)).toMatch(/260px/);
    expect(computed(slider, "grid-template-columns", besideAsk)).toBe("minmax(0, 1fr) auto");
    expect(computed(slider, "grid-template-columns", phone)).toBe("minmax(0, 1fr) auto");
  });

  it("stacks the 3D view over the parts, and ends the tabs before Customize", async () => {
    await open("pc");
    await screen.findByRole("list", { name: "Parts" });
    expect(computed(document.querySelector(".pc-view")!, "grid-template-columns", wide)).toBe("minmax(0, 1fr) 360px");
    expect(computed(document.querySelector(".pc-view")!, "grid-template-columns", besideAsk)).toBe("1fr");
    const tabs = screen.getByRole("navigation", { name: "My PC" });
    expect(computed(tabs, "margin-right", besideAsk)).toBe("100px");
    expect(computed(tabs, "flex-wrap", besideAsk)).toBe("wrap");
    // A phone has Customize on the name's line, so its tabs take the whole row and scroll.
    expect(computed(tabs, "margin-right", phone)).toBe("0");
    expect(computed(tabs, "flex-wrap", phone)).toBeUndefined();
  });

  it("gives an upgrade's name the row, with the kinds of part over the list", async () => {
    await open("upgrades");
    fireEvent.click(await within(await screen.findByRole("navigation", { name: "Kinds of part" })).findByRole("button", { name: /Storage/ }));
    const add = await screen.findByRole("button", { name: /^Add Crucial T500/ });
    expect(computed(document.querySelector(".shop-grid")!, "grid-template-columns", wide)).toMatch(/^220px/);
    expect(computed(document.querySelector(".shop-grid")!, "grid-template-columns", besideAsk)).toBe("1fr");
    expect(computed(add.closest(".shop-item")!.querySelector(".shop-name b")!, "white-space", besideAsk)).toBe("normal");
  });

  it("puts Safety's buttons under what they're about on a phone, and its tiles two across", async () => {
    await open("safety");
    const row = (await screen.findByText("UpdaterSvc starts by itself")).closest("li")!;
    expect(computed(row, "flex-direction", phone)).toBe("column");
    expect(computed(row, "flex-direction", wide)).toBeUndefined();
    const tiles = document.querySelector(".safety-tiles")!;
    expect(computed(tiles, "grid-template-columns", wide)).toBe("repeat(4, minmax(0, 1fr))");
    expect(computed(tiles, "grid-template-columns", phone)).toBe("repeat(2, minmax(0, 1fr))");
  });
});

describe("A part's tabs", () => {
  it("keep their place from tab to tab: the name over them stays as it is", async () => {
    await open("pc/cpu");
    const line = await waitFor(() => document.querySelector(".part-name")!);
    const room = (prop: string) => computed(line, prop, wide);
    const was = [room("grid-template-rows"), room("height"), room("display"), line.textContent];
    fireEvent.click(screen.getByRole("tab", { name: "Manual" }));
    expect(document.querySelector(".part-name")).toBe(line);
    expect(room("visibility")).not.toBe("hidden");
    expect([room("grid-template-rows"), room("height"), room("display"), line.textContent]).toEqual(was);
  });
});

describe("Back", () => {
  it("opens a part on the tab it was left on", async () => {
    await open("pc/ssd");
    fireEvent.click(await screen.findByRole("tab", { name: "Manual" }));
    await go("changes");
    await screen.findByRole("heading", { level: 1, name: "Changes" });
    await back("#pc/ssd");
    expect((await screen.findByRole("tab", { name: "Manual" })).getAttribute("aria-selected")).toBe("true");
  });

  it("doesn't carry one part's tab to another, and gives each its own back", async () => {
    await open("pc/cpu");
    fireEvent.click(await screen.findByRole("tab", { name: "Manual" }));
    await go("pc/gpu");
    await screen.findByRole("heading", { level: 1, name: /RTX 4070/ });
    expect(screen.getByRole("tab", { name: "Manual" }).getAttribute("aria-selected")).toBe("false");
    await back("#pc/cpu");
    await screen.findByRole("heading", { level: 1, name: /7800X3D/ });
    expect(screen.getByRole("tab", { name: "Manual" }).getAttribute("aria-selected")).toBe("true");
  });

  it("finds a search and an opened row as they were, and a new visit starts afresh", async () => {
    await open("windows");
    fireEvent.change(await screen.findByRole("searchbox"), { target: { value: "dark" } });
    await go("changes");
    fireEvent.click((await screen.findByText("Widgets off", { selector: ".lr-row b" })).closest("button")!);
    await go("logs");
    await back("#changes");
    expect(await screen.findByRole("dialog", { name: "Widgets off" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await back("#windows");
    expect((await screen.findByRole("searchbox") as HTMLInputElement).value).toBe("dark");
    await go("logs");
    await go("windows");
    expect((await screen.findByRole("searchbox") as HTMLInputElement).value).toBe("");
  });

  it("closes an open dialog first and stays on the page, then goes back", async () => {
    await open("changes");
    await screen.findByRole("heading", { level: 1, name: "Changes" });
    await go("tune");
    fireEvent.click((await screen.findByText("Startup apps", { selector: ".lr-row b" })).closest("button")!);
    await screen.findByRole("dialog", { name: /Startup apps|start with Windows/i });
    expect(await back("#changes")).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(location.hash).toBe("#tune");
    expect(await back("#changes")).toBe(false);
    expect(location.hash).toBe("#changes");
  });

  it("takes the dialog away with its page where the browser can't be held", async () => {
    await open("games");
    await screen.findByRole("list", { name: "Games" });
    await go("tune");
    fireEvent.click((await screen.findByText("Startup apps", { selector: ".lr-row b" })).closest("button")!);
    await screen.findByRole("dialog");
    await act(async () => { history.back(); await new Promise((r) => setTimeout(r, 30)); });
    expect(location.hash).toBe("#games");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("The apps' rows", () => {
  it("open where they were pressed, and are open again on the way back", async () => {
    const scroll = Element.prototype.scrollIntoView = vi.fn();
    await open("running");
    const main = async () => (await screen.findByText("Discord", { selector: ".rn-name b" }, { timeout: 4000 })).closest("button")!;
    fireEvent.click(await main());
    await waitFor(async () => expect((await main()).getAttribute("aria-expanded")).toBe("true"));
    expect(scroll).not.toHaveBeenCalled();
    await go("changes");
    await screen.findByRole("heading", { level: 1, name: "Changes" });
    await back("#running");
    expect((await main()).getAttribute("aria-expanded")).toBe("true");
    expect(scroll).not.toHaveBeenCalled();
  });

  /** The demo's apps, the busiest swapping places on every read. */
  class Swapping extends DemoClient {
    turn = 0;
    override async runningApps(id: string): Promise<RunningRead> {
      const r = await super.runningApps(id), up = this.turn++ % 2;
      return { ...r, apps: r.apps.map((a) => ({ ...a, hung: false, cpu: a.name === "Discord" ? (up ? 90 : 80) : a.name === "Spotify" ? (up ? 80 : 90) : 1 })) };
    }
  }
  const list = () => screen.getByRole("list", { name: "Apps" });
  const top = () => [...list().querySelectorAll(".rn-name b")].slice(0, 2).map((b) => b.textContent);
  const reads = async (c: Swapping, n: number) => { const from = c.turn; await waitFor(() => expect(c.turn).toBeGreaterThanOrEqual(from + n), { timeout: 9000 }); await act(async () => {}); };

  it("hold their order while the pointer or the keyboard is among them, and sort again after", { timeout: 40000 }, async () => {
    const client = new Swapping();
    await open("running", client);
    await screen.findByText("Discord", { selector: ".rn-name b" }, { timeout: 4000 });
    const seen = new Set<string>();
    fireEvent.pointerEnter(list());
    const held = top();
    for (let i = 0; i < 3; i++) { await reads(client, 1); seen.add(top().join()); }
    expect([...seen]).toEqual([held.join()]);
    fireEvent.pointerLeave(list());
    await waitFor(() => expect(top()).not.toEqual(held), { timeout: 9000 });
    // The keyboard in the list holds it too, but not a button a press left the focus on.
    fireEvent.keyDown(document.body, { key: "Tab" });
    const row = list().querySelector<HTMLElement>(".rn-main")!;
    act(() => row.focus());
    const keyed = top();
    for (let i = 0; i < 2; i++) { await reads(client, 1); expect(top()).toEqual(keyed); }
    act(() => row.blur());
    await waitFor(() => expect(top()).not.toEqual(keyed), { timeout: 9000 });
  });
});

describe("A button that opens a card", () => {
  it("turns into Close, closes on Escape from inside the card, and keeps the keyboard", async () => {
    await open("running");
    await screen.findByRole("list", { name: "Apps" }, { timeout: 4000 });
    fireEvent.click(screen.getByText("HandBrake", { selector: ".rn-name b" }).closest("button")!);
    const opener = await screen.findByRole("button", { name: "Lower priority…" });
    opener.focus();
    fireEvent.click(opener);
    expect(opener.textContent).toBe("Close");
    expect(document.activeElement).toBe(opener);
    const card = document.getElementById(opener.getAttribute("aria-controls")!)!;
    const no = await within(card).findByRole("button", { name: "Not now" });
    no.focus();
    fireEvent.keyDown(no, { key: "Escape" });
    expect(opener.textContent).toBe("Lower priority…");
    expect(document.activeElement).toBe(opener);
    // The row stays open: Escape steps back one at a time.
    expect(screen.getByRole("button", { name: "End this app…" })).toBeTruthy();
  });
});

describe("Mark done", () => {
  it("moves the keyboard to the next thing's Mark done, not the top of the page", async () => {
    homeWith("todo");
    await open("overview");
    const [first, second] = await screen.findAllByRole("button", { name: /^Mark done: / });
    first.focus();
    fireEvent.click(first);
    await waitFor(() => expect(document.activeElement).toBe(second));
  });
});

describe("What a page says", () => {
  it("doesn't call a part running hot now while its readings are paused", async () => {
    class Paused extends DemoClient {
      hot = (pc: PC): PC => ({ ...pc, pausedSince: new Date(Date.now() - 20 * 60_000).toISOString(), parts: { ...pc.parts, gpu: { ...pc.parts!.gpu, temp: 89 } } });
      override watch(id: string, cb: (pc: PC) => void) { return super.watch(id, (pc) => cb(this.hot(pc))); }
    }
    homeWith("pc");
    await open("overview", new Paused());
    const row = (await screen.findByText("Was running hot")).closest("li")!;
    expect(row.textContent).toContain("Graphics card");
    expect(within(row).getByText("Was running hot").className).toBe("");
    expect(screen.queryByText("Running hot")).toBeNull();
  });

  it("counts an offline printer in the Devices title", async () => {
    await open("devices");
    expect((await screen.findByRole("heading", { name: /need a look$/ })).textContent).toBe("4 things need a look");
    expect(await screen.findByText(/is offline with/)).toBeTruthy();
  });

  it("says one thing about how Atlas starts on its BIOS tab", async () => {
    await open("pc/motherboard");
    fireEvent.click(await screen.findByRole("tab", { name: "BIOS" }));
    const how = await screen.findByRole("button", { name: "See how to switch" }, { timeout: 4000 });
    expect(how.closest("li")!.querySelector(".dv-state")!.textContent).toBe("Legacy");
    fireEvent.click(how);
    expect((await screen.findByRole("list", { name: "Steps to Secure Boot and Windows 11" })).textContent).toContain("Legacy now");
  });
});
