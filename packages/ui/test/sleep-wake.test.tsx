// The Sleep and wake tab of My PC: the nights a PC woke on its own, what stops it sleeping now, wake timers and the
// devices allowed to wake it, each fix on Rig's own card with the value now and an Undo. Atlas is woken most nights by its
// network card and a game launcher's timer; Pebble sleeps as it should.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

async function openSleep(pc = "demo-atlas", client = new DemoClient()) {
  localStorage.setItem("rig.pc", pc);
  location.hash = "sleep";
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  return client;
}

/** The things that wake it or keep it awake, under the title. */
const causes = async () => within(await screen.findByRole("list", { name: "What wakes it or keeps it awake" }, { timeout: 4000 }));
const rowOf = (list: { getAllByRole: (role: string) => HTMLElement[] }, name: RegExp) => list.getAllByRole("listitem").find((li) => name.test(li.querySelector("b")?.textContent ?? ""))!;
/** Opens a line of what can wake it and gives its sheet. */
const sheetFor = async (name: RegExp) => {
  fireEvent.click(within(await screen.findByRole("list", { name: "Can wake it" }, { timeout: 4000 })).getByRole("button", { name }));
  return within(await screen.findByRole("dialog", {}, { timeout: 4000 }));
};

/** Opens Show what runs, waits for Apply to wake up, and presses it. */
async function apply(where: ReturnType<typeof within>) {
  fireEvent.click(await where.findByRole("button", { name: "Show what runs" }, { timeout: 4000 }));
  const go = where.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
  await waitFor(() => expect(go.disabled).toBe(false));
  fireEvent.click(go);
}

let pace = 1;
beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; pace = DemoClient.pace; DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = pace; });

describe("Sleep and wake", () => {
  it("leads with the nights it woke on its own, on seven small tracks, and names what woke it most", async () => {
    await openSleep();
    expect(await screen.findByRole("heading", { level: 2, name: /^Woke up \d+ times at night this week$/ }, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByText(/^Mostly Realtek Gaming 2.5GbE \(\d times?\)\. Nobody was using it/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sleep and wake" }).getAttribute("aria-current")).toBe("page");
    const nights = within(screen.getByRole("list", { name: "Wakes in the last 7 nights" })).getAllByRole("listitem");
    expect(nights).toHaveLength(7);
    // Each night says in words what woke it and when, for a screen reader; on screen it's a dot on the track.
    expect(nights.some((n) => /Realtek Gaming 2.5GbE at \d{1,2}:\d{2} AM/.test(n.getAttribute("aria-label")!))).toBe(true);
    expect(nights.some((n) => /Timer: PlayHub Nightly Update at 3:30 AM/.test(n.getAttribute("aria-label")!))).toBe(true);
    expect(nights.flatMap((n) => [...n.querySelectorAll(".sw-dot")]).length).toBeGreaterThan(6);
    // The keyboard wakes it each morning after 8 AM, off the tracks, so the legend leaves it out.
    expect(within(screen.getByRole("list", { name: "What the marks mean" })).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Asleep", "Network card", "Timer"]);
  }, 20_000);

  it("stops the network card waking it on Rig's card, Yes to No, then lets it again with Undo", async () => {
    const client = await openSleep();
    // The one that woke it most at night comes first, with the page's filled button.
    const list = await causes(), first = list.getAllByRole("listitem")[0];
    expect(first.querySelector("b")!.textContent).toMatch(/^Realtek Gaming 2.5GbE Family Controller woke it \d times$/);
    const stop = within(first).getByRole("button", { name: /^Stop it waking the PC: / });
    expect(stop.className).toContain("primary");
    expect(document.querySelectorAll("#main .btn.primary")).toHaveLength(1);
    fireEvent.click(stop);
    const card = within(await screen.findByRole("region", { name: "Stop Realtek Gaming 2.5GbE Family Controller waking the PC" }, { timeout: 4000 }));
    await waitFor(() => expect(card.getByText("Can wake the PC:")).toBeTruthy());
    expect(card.getAllByText("Yes").length).toBeGreaterThan(0);
    await apply(card);
    await waitFor(async () => expect((await client.changes("demo-atlas"))[0].title).toBe("Stopped Realtek Gaming 2.5GbE Family Controller waking the PC"));
    // The tab reads again, and the device no longer wakes the PC. Its row stays while its card is open, and once it ran
    // the card shows what happened, with its Undo.
    const done = within(await within(first).findByRole("region", { name: "Stop Realtek Gaming 2.5GbE Family Controller waking the PC" }));
    fireEvent.click(await done.findByRole("button", { name: /^Undo/ }, { timeout: 4000 }));
    await waitFor(async () => expect((await client.changes("demo-atlas"))[0].status).toBe("undone"), { timeout: 4000 });
    fireEvent.click(within(first).getByRole("button", { name: /^Close/ }));
    // Undone, so it's still on the list once the card is closed.
    await waitFor(() => expect(rowOf(list, /^Realtek Gaming 2.5GbE Family Controller/)).toBeTruthy());
  }, 20_000);

  it("names a mouse and keyboard as what they are, with Windows' name, what stopping one costs and its card in the sheet", async () => {
    await openSleep();
    const sheet = await sheetFor(/^A keyboard/);
    expect(sheet.getByText(/A key press wakes the PC\. Stop it and you'd wake it with the power button\. Windows calls it HID Keyboard Device/)).toBeTruthy();
    fireEvent.click(sheet.getByRole("button", { name: "Stop it waking the PC…" }));
    expect(await sheet.findByRole("region", { name: /^Stop HID Keyboard Device.* waking the PC$/ }, { timeout: 4000 })).toBeTruthy();
  }, 20_000);

  it("has Windows ignore the launcher that keeps it awake, and says so under the list", async () => {
    const client = await openSleep();
    const list = await causes(), audio = rowOf(list, /^Realtek High/), launcher = rowOf(list, /^PlayHubLauncher/);
    expect(audio.querySelector("b")!.textContent).toBe("Realtek High Definition Audio keeps it awake");
    expect(within(audio).getByText(/Something is playing sound\. Close the app that plays it/)).toBeTruthy();
    // Windows' own words for it say the same thing, so they're left out.
    expect(within(audio).queryByText(/audio stream/)).toBeNull();
    // A driver has no button: only an app's own requests can be ignored.
    expect(within(audio).queryByRole("button")).toBeNull();
    expect(within(launcher).getByText(/^Downloading game updates\. Close it or let it finish/)).toBeTruthy();
    fireEvent.click(within(launcher).getByRole("button", { name: /^Stop it keeping the PC awake: / }));
    const card = within(await screen.findByRole("region", { name: "Stop PlayHubLauncher.exe keeping the PC awake" }, { timeout: 4000 }));
    await waitFor(() => expect(card.getByText("Keeps the PC awake:")).toBeTruthy());
    expect(card.getByText(/may stop once the PC sleeps\. Undo lets it keep the PC awake again\./)).toBeTruthy();
    await apply(card);
    expect(await screen.findByText("Windows ignores PlayHubLauncher.exe when it asks to keep the PC awake. Undo that from Changes.", {}, { timeout: 4000 })).toBeTruthy();
    // Its row stays with the card until that's closed, then the list is what Windows says now.
    fireEvent.click(within(launcher).getByRole("button", { name: /^Close/ }));
    expect(rowOf(list, /^PlayHubLauncher/)).toBeUndefined();
    expect((await client.changes("demo-atlas"))[0].tier).toBe(2);
  }, 20_000);

  it("lists the launcher's wake timer and turns wake timers off in the usual review, On to Off", async () => {
    await openSleep();
    const row = rowOf(await causes(), /^PlayHub Nightly Update wakes it/);
    expect(row.querySelector("b")!.textContent).toMatch(/^PlayHub Nightly Update wakes it (tonight|today|tomorrow) at 3:30 AM$/);
    expect(within(row).getByText(/^A scheduled task set a timer\./)).toBeTruthy();
    fireEvent.click(within(row).getByRole("button", { name: "Turn off wake timers…" }));
    const sheet = within(await screen.findByRole("dialog", {}, { timeout: 4000 }));
    expect(await sheet.findByText("Wake timers", {}, { timeout: 4000 })).toBeTruthy();
    expect(sheet.getByRole("heading", { name: "Change wake timers?" })).toBeTruthy();
    expect(sheet.getByText("On")).toBeTruthy();
    expect(sheet.getByText("Off")).toBeTruthy();
  }, 20_000);

  // At 6 AM the nights called the one just ending "Tonight", beside a timer that "wakes it tonight at 3:30 AM", the next one.
  it("calls the night that's ending last night by the time tonight means the next one", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const nights = async (h: number) => {
        vi.setSystemTime(new Date(2026, 11, 23, h, 0));
        await openSleep();
        const first = within(await screen.findByRole("list", { name: "Wakes in the last 7 nights" }, { timeout: 4000 })).getAllByRole("listitem")[0];
        const name = first.querySelector(".sw-day")!.textContent;
        cleanup();
        return name;
      };
      expect(await nights(6)).toBe("Last night");
      expect(await nights(2)).toBe("Tonight");
      expect(await nights(22)).toBe("Tonight");
    } finally { vi.useRealTimers(); }
  }, 20_000);

  it("says a PC that sleeps as it should does, with nothing to stop", async () => {
    await openSleep("demo-pebble");
    expect(await screen.findByRole("heading", { level: 2, name: "Sleeps when it should" }, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByText(/^Nothing is keeping it awake/)).toBeTruthy();
    expect(screen.queryByRole("list", { name: "What wakes it or keeps it awake" })).toBeNull();
    const timers = await sheetFor(/^Wake timers/);
    expect(timers.getByText("None is set now.")).toBeTruthy();
  }, 20_000);
});
