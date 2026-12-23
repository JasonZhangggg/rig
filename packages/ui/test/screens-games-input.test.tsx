// Ready for games on the Games page, Screens on the Devices tab with its keep-or-go-back, and Keyboard and mouse on the
// Windows settings page: what a person sees on the demo's Atlas, each change on Rig's card, read back and undone.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

let pace = 1;
beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; window.scrollBy = () => {}; pace = DemoClient.pace; DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = pace; vi.useRealTimers(); });

async function open(hash: string, client = new DemoClient(), pc = "demo-atlas") {
  localStorage.setItem("rig.pc", pc);
  location.hash = hash;
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  return client;
}

/** Opens Show what runs, waits for the card's own Apply to wake up, and presses it. */
async function apply(where: ReturnType<typeof within>) {
  fireEvent.click(await where.findByRole("button", { name: "Show what runs" }, { timeout: 4000 }));
  const go = await where.findByRole("button", { name: /^(Apply|Turn on|Turn off)$/ }) as HTMLButtonElement;
  await waitFor(() => expect(go.disabled).toBe(false));
  fireEvent.click(go);
}

const rowNamed = (list: HTMLElement, name: string) => within([...list.querySelectorAll("li")].find((li) => li.querySelector(".gr-name b")?.textContent === name)!);

describe("Ready for games", () => {
  it("shows one verdict with a pip per check, each check's value now → what Rig suggests, and its Change", async () => {
    await open("games");
    const section = await screen.findByRole("region", { name: "Ready for games: 3 of 8" }, { timeout: 4000 });
    const pips = within(section).getByRole("list", { name: "3 of 8 ready" });
    expect([...pips.children].map((li) => li.className)).toEqual(["is-look", "is-ready", "is-ready", "is-look", "is-look", "is-look", "is-ready", "is-look"]);
    // Rig can't tell whether the screen has G-SYNC or FreeSync, so its row is offered but not counted as missing.
    expect(rowNamed(section.querySelector(".gr-list") as HTMLElement, "Variable refresh rate").getByText(/^If your screen has it:/)).toBeTruthy();
    const list = section.querySelector(".gr-list") as HTMLElement;
    const vals = (name: string) => rowNamed(list, name).getByText((_t, el) => !!el?.classList.contains("gr-vals")).textContent;
    expect(vals("Secure Boot")).toMatch(/^Worth a change: Off→ Rig suggests On/);
    expect(vals("Game Mode")).toBe("Ready: On");
    expect(vals("Refresh rate")).toBe("Worth a change: 60 Hz→ Rig suggests 165 HzOn LG 27GP850.");
    expect(vals("Game Bar captures")).toMatch(/^Worth a change: Recording all the time→ Rig suggests Only when you ask/);
    expect(rowNamed(list, "Game Mode").queryByRole("button")).toBeNull();
    expect(rowNamed(list, "Hardware-accelerated GPU scheduling").getByText(/Takes effect after a restart/)).toBeTruthy();
  }, 20_000);

  it("turns on Variable refresh rate on Rig's card under its row, then the row is ready and offers Undo", async () => {
    const client = await open("games");
    const section = await screen.findByRole("region", { name: "Ready for games: 3 of 8" }, { timeout: 4000 });
    const list = section.querySelector(".gr-list") as HTMLElement;
    fireEvent.click(rowNamed(list, "Variable refresh rate").getByRole("button", { name: "Change…" }));
    const card = within(await screen.findByRole("region", { name: /Variable refresh rate/ }, { timeout: 4000 }));
    expect(await card.findByText("Not set (Windows decides)", {}, { timeout: 4000 })).toBeTruthy();
    await apply(card);
    const after = await screen.findByRole("region", { name: "Ready for games: 4 of 9" }, { timeout: 4000 });
    const row = rowNamed(after.querySelector(".gr-list") as HTMLElement, "Variable refresh rate");
    expect(row.getByText("On")).toBeTruthy();
    fireEvent.click(row.getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("region", { name: "Ready for games: 3 of 8" }, { timeout: 4000 })).toBeTruthy();
    const changes = await client.changes("demo-atlas");
    expect(changes[0]).toMatchObject({ status: "undone", title: "Variable refresh rate: On" });
  }, 20_000);

  it("holds every row's place until the slower firmware read is in, so the games under it don't move", async () => {
    const client = new DemoClient();
    let give = () => {};
    const slow = client.firmware.bind(client);
    client.firmware = (id) => new Promise((r) => { give = () => r(slow(id)); });
    const ready = client.gameReady.bind(client);
    let read = false;
    client.gameReady = async (id) => { const v = await ready(id); read = true; return v; };
    await open("games", client);
    await waitFor(() => expect(read).toBe(true), { timeout: 4000 });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    const names = () => [...document.querySelectorAll(".gr-list .gr-name b")].map((b) => b.textContent);
    const held = names();
    expect(screen.getByText("Checking the settings games care about…")).toBeTruthy();
    expect(held.slice(0, 2)).toEqual(["Secure Boot", "Security chip (TPM)"]);
    await act(async () => { give(); });
    await screen.findByRole("region", { name: "Ready for games: 3 of 8" }, { timeout: 4000 });
    expect(names()).toEqual(held);
  }, 20_000);

  it("isn't on the website, which can't read these", async () => {
    const client = new DemoClient();
    (client as unknown as { gameReady?: unknown }).gameReady = undefined;
    await open("games", client);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByText(/Ready for games/)).toBeNull();
  });
});

/** A screen's sheet, opened from its line on the Devices tab. */
async function openScreen(name: string) {
  const card = within(await screen.findByRole("region", { name: "Screens" }, { timeout: 4000 }));
  fireEvent.click(card.getByText(name));
  return within(await screen.findByRole("dialog", { name }, { timeout: 4000 }));
}

describe("Screens on the Devices tab", () => {
  it("draws the screens where Windows has them and lists the picked one's settings", async () => {
    await open("devices");
    const section = await openScreen("LG 27GP850");
    expect(section.getByText("2560 × 1440 at 60 Hz, your main screen")).toBeTruthy();
    const map = section.getByRole("group", { name: "Where your screens sit" });
    expect(within(map).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["LG 27GP850, 2560 × 1440, main screen", "Dell P2422H, 1920 × 1080"]);
    const panel = within(section.getByRole("group", { name: "LG 27GP850 settings" }));
    expect(panel.getByText(/^Runs at 60 Hz, but can do 165 Hz\. Your cable has to carry it/)).toBeTruthy();
    const row = (dt: string) => panel.getByText(dt, { selector: "dt" }).parentElement!.textContent;
    expect(row("Resolution")).toMatch(/^Resolution2560 × 1440 · its best/);
    expect(row("Refresh rate")).toMatch(/^Refresh rate60 Hz of 165/);
    expect(row("Scale")).toMatch(/^Scale100% · recommended/);
    expect(row("Where it sits")).toMatch(/^Where it sitsLeft of Dell P2422H/);
    // The Dell has no HDR and isn't the main screen.
    fireEvent.click(within(map).getByRole("button", { name: "Dell P2422H, 1920 × 1080" }));
    const dell = within(within(await screen.findByRole("dialog", { name: "Dell P2422H" })).getByRole("group", { name: "Dell P2422H settings" }));
    expect(dell.getByText("This screen can't show HDR")).toBeTruthy();
    expect(dell.getByRole("button", { name: "Make main…" })).toBeTruthy();
  }, 20_000);

  it("changes the refresh rate on Rig's card, then asks to keep it, and Keep keeps it", async () => {
    const client = await open("devices");
    const section = await openScreen("LG 27GP850");
    const panel = within(await section.findByRole("group", { name: "LG 27GP850 settings" }, { timeout: 4000 }));
    fireEvent.change(panel.getByRole("combobox", { name: "Refresh rate for LG 27GP850" }), { target: { value: "165" } });
    const card = within(await screen.findByRole("region", { name: /Sets LG 27GP850 to 2560 × 1440 at 165 Hz/ }, { timeout: 4000 }));
    expect(await card.findByText("2560 × 1440 at 60 Hz", {}, { timeout: 4000 })).toBeTruthy();
    await apply(card);
    // The card is drawn again once it ran, so the rest is read from the Screens section.
    const keep = within(await section.findByRole("alertdialog", { name: "Keep these settings?" }, { timeout: 4000 }));
    expect(keep.getByRole("timer").textContent).toMatch(/^Going back in 1[45] s, unless you keep them\.$/);
    // While it asks, Go back is the way back, so the card's usual Undo waits.
    expect(section.queryByRole("button", { name: "Undo" })).toBeNull();
    fireEvent.click(keep.getByRole("button", { name: "Keep" }));
    expect(await section.findByText("Kept. Undo still puts it back.")).toBeTruthy();
    expect(section.getByRole("button", { name: "Undo" })).toBeTruthy();
    expect((await client.screens!("demo-atlas")).screens[0].hz).toBe(165);
  }, 20_000);

  it("goes back by itself when nobody answers", async () => {
    const client = await open("devices");
    const section = await openScreen("LG 27GP850");
    const panel = within(await section.findByRole("group", { name: "LG 27GP850 settings" }, { timeout: 4000 }));
    fireEvent.click(panel.getByRole("button", { name: "Turn on…" }));
    const card = within(await screen.findByRole("region", { name: /Turns HDR on on LG 27GP850/ }, { timeout: 4000 }));
    await apply(card);
    await section.findByRole("alertdialog", { name: "Keep these settings?" }, { timeout: 4000 });
    expect((await client.screens!("demo-atlas")).screens[0].hdr).toBe("on");
    // Fifteen seconds pass with no answer.
    const now = Date.now();
    const spy = vi.spyOn(Date, "now").mockReturnValue(now + 16_000);
    await waitFor(() => expect(section.queryByRole("alertdialog")).toBeNull(), { timeout: 3000 });
    spy.mockRestore();
    await waitFor(async () => expect((await client.screens!("demo-atlas")).screens[0].hdr).toBe("off"), { timeout: 4000 });
  }, 20_000);
});

describe("Keyboard and mouse on the Windows settings page", () => {
  it("lists the keyboards Windows switches between and the keys that switch, and warns about the slip", async () => {
    await open("windows");
    const km = within(await screen.findByRole("region", { name: /^Keyboard and mouse/ }, { timeout: 4000 }));
    await km.findByText("English (United States) · US", {}, { timeout: 4000 });
    expect(km.getByText("English (United Kingdom)")).toBeTruthy();
    expect(km.getByRole("button", { name: "Remove English (United Kingdom)" })).toBeTruthy();
    expect(km.getByText(/A slip of Left Alt \+ Shift switches to another keyboard/)).toBeTruthy();
    expect(km.getByRole("button", { name: "Stop Left Alt + Shift switching…" }).className).toBe("btn primary sm");
    expect(km.getByRole("slider", { name: "Pointer speed" })).toBeTruthy();
    expect(km.getByRole("slider", { name: "Text size" })).toBeTruthy();
    // The precision switch here applies at once, so the recipe that waits for a sign out isn't listed twice.
    expect(screen.queryByText("Mouse acceleration", { selector: ".row-title span" })).toBeNull();
  }, 20_000);

  it("stops Left Alt + Shift switching on Rig's card, applied at once, and the line says so", async () => {
    await open("windows");
    const km = within(await screen.findByRole("region", { name: /^Keyboard and mouse/ }, { timeout: 4000 }));
    fireEvent.click(await km.findByRole("button", { name: "Stop Left Alt + Shift switching…" }, { timeout: 4000 }));
    const dialog = within(await screen.findByRole("dialog", { name: "Stop Left Alt + Shift switching the keyboard" }));
    expect(await dialog.findByText("Left Alt + Shift", {}, { timeout: 4000 })).toBeTruthy();
    await apply(dialog);
    fireEvent.click(await dialog.findByRole("button", { name: /Close/ }, { timeout: 4000 }));
    expect(await km.findByText(/only\. No other keys switch\./, {}, { timeout: 4000 })).toBeTruthy();
    expect(km.getByRole("button", { name: "Use Left Alt + Shift…" })).toBeTruthy();
    expect(km.queryByText(/A slip of/)).toBeNull();
  }, 20_000);

  it("moves pointer speed on a slider, shows now → picked, and Review opens the card", async () => {
    await open("windows");
    const km = within(await screen.findByRole("region", { name: /^Keyboard and mouse/ }, { timeout: 4000 }));
    const slider = await km.findByRole("slider", { name: "Pointer speed" }, { timeout: 4000 });
    fireEvent.change(slider, { target: { value: "14" } });
    const row = within(slider.closest(".km-row") as HTMLElement);
    expect(row.getByText("10 of 20 (Windows' own)")).toBeTruthy();
    expect(row.getByText("14 of 20")).toBeTruthy();
    fireEvent.click(row.getByRole("button", { name: "Review" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Pointer speed 14 of 20" }));
    expect(await dialog.findByText("It applies the moment you approve: no signing out.", {}, { timeout: 4000 })).toBeTruthy();
  }, 20_000);

  it("keeps one main action when two sliders wait for Review: the last one moved", async () => {
    await open("windows");
    const km = within(await screen.findByRole("region", { name: /^Keyboard and mouse/ }, { timeout: 4000 }));
    const text = await km.findByRole("slider", { name: "Text size" }, { timeout: 4000 });
    const pointer = km.getByRole("slider", { name: "Pointer size" });
    const review = (s: HTMLElement) => within(s.closest(".km-row") as HTMLElement).getByRole("button", { name: "Review" });
    const primaries = () => document.querySelectorAll(".km .btn.primary");
    fireEvent.change(text, { target: { value: "150" } });
    expect(review(text).className).toBe("btn primary sm");
    // The switch keys' button steps back while a slider waits.
    expect(km.getByRole("button", { name: "Stop Left Alt + Shift switching…" }).className).toBe("btn sm");
    fireEvent.change(pointer, { target: { value: "5" } });
    expect(review(pointer).className).toBe("btn primary sm");
    expect(review(text).className).toBe("btn sm");
    expect(primaries()).toHaveLength(1);
    // Reset the pointer size: the text size's Review is the main action again.
    fireEvent.click(within(pointer.closest(".km-row") as HTMLElement).getByRole("button", { name: "Reset" }));
    await waitFor(() => expect(review(text).className).toBe("btn primary sm"));
    expect(primaries()).toHaveLength(1);
  }, 20_000);
});
