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

const sectionOf = async (name: string) => within((await screen.findByRole("heading", { level: 2, name }, { timeout: 4000 })).closest("section")!);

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
    const head = await screen.findByRole("heading", { level: 2, name: /^Woke up \d+ times at night this week$/ }, { timeout: 4000 });
    expect(head.className).toContain("is-look");
    expect(screen.getByText(/^Mostly Intel Ethernet Controller I225-V \(\d times?\)\. Nobody was using it/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sleep and wake" }).getAttribute("aria-current")).toBe("page");
    const nights = within(screen.getByRole("list", { name: "Wakes in the last 7 nights" })).getAllByRole("listitem");
    expect(nights).toHaveLength(7);
    // Each night says in words what woke it and when, for a screen reader; on screen it's a dot on the track.
    expect(nights.some((n) => /Intel Ethernet Controller I225-V at \d{1,2}:\d{2} AM/.test(n.getAttribute("aria-label")!))).toBe(true);
    expect(nights.some((n) => /Timer: PlayHub Nightly Update at 3:30 AM/.test(n.getAttribute("aria-label")!))).toBe(true);
    expect(nights.flatMap((n) => [...n.querySelectorAll(".sw-dot")]).length).toBeGreaterThan(6);
    // The keyboard wakes it each morning after 8 AM, off the tracks, so the legend leaves it out.
    expect(within(screen.getByRole("list", { name: "What the marks mean" })).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Asleep", "Network card", "Timer"]);
  }, 20_000);

  it("stops the network card waking it on Rig's card, Yes to No, then lets it again with Undo", async () => {
    const client = await openSleep();
    const s = await sectionOf("Devices that can wake it");
    const list = within(s.getByRole("list", { name: "Devices that can wake it" }));
    // The one that woke it most at night comes first, marked, with the section's filled button.
    const first = list.getAllByRole("listitem")[0];
    expect(within(first).getByText("Intel(R) Ethernet Controller I225-V")).toBeTruthy();
    expect(within(first).getByText("Woke it most at night")).toBeTruthy();
    const stop = within(first).getByRole("button", { name: "Stop it waking the PC…" });
    expect(stop.className).toContain("primary");
    expect(within(list.getAllByRole("listitem")[2]).getByText(/A key press wakes the PC\. Stop it and you'd wake it with the power button\./)).toBeTruthy();
    fireEvent.click(stop);
    const card = within(await screen.findByRole("region", { name: "Stop Intel(R) Ethernet Controller I225-V waking the PC" }, { timeout: 4000 }));
    await waitFor(() => expect(card.getByText("Can wake the PC:")).toBeTruthy());
    expect(card.getAllByText("Yes").length).toBeGreaterThan(0);
    await apply(card);
    await waitFor(async () => expect((await client.changes("demo-atlas"))[0].title).toBe("Stopped Intel(R) Ethernet Controller I225-V waking the PC"));
    // The tab reads again, and the device no longer wakes the PC. Its row stays while its card is open, and once it ran
    // the card shows what happened, with its Undo.
    const done = within(await within(first).findByRole("region", { name: "Stop Intel(R) Ethernet Controller I225-V waking the PC" }));
    fireEvent.click(await done.findByRole("button", { name: /^Undo/ }, { timeout: 4000 }));
    await waitFor(async () => expect((await client.changes("demo-atlas"))[0].status).toBe("undone"), { timeout: 4000 });
    fireEvent.click(within(first).getByRole("button", { name: "Close" }));
    // Undone, so it's still on the list once the card is closed.
    await waitFor(() => expect(list.getByText("Intel(R) Ethernet Controller I225-V")).toBeTruthy());
  }, 20_000);

  it("has Windows ignore the launcher that keeps it awake, and says so under the list", async () => {
    const client = await openSleep();
    const s = await sectionOf("Stopping sleep now");
    const rows = within(s.getByRole("list", { name: "Stopping sleep now" })).getAllByRole("listitem");
    expect(rows.map((r) => r.querySelector(".row-title > span")?.textContent)).toEqual(["Realtek High Definition Audio", "PlayHubLauncher.exe"]);
    expect(within(rows[0]).getByText(/Something is playing sound\. Close the app that plays it/)).toBeTruthy();
    // A driver has no button: only an app's own requests can be ignored.
    expect(within(rows[0]).queryByRole("button")).toBeNull();
    expect(within(rows[1]).getByText("Finishing a task: Downloading game updates")).toBeTruthy();
    fireEvent.click(within(rows[1]).getByRole("button", { name: "Stop it keeping the PC awake…" }));
    const card = within(await screen.findByRole("region", { name: "Stop PlayHubLauncher.exe keeping the PC awake" }, { timeout: 4000 }));
    await waitFor(() => expect(card.getByText("Keeps the PC awake:")).toBeTruthy());
    expect(card.getByText(/may stop once the PC sleeps\. Undo lets it keep the PC awake again\./)).toBeTruthy();
    await apply(card);
    expect(await s.findByText("Windows ignores PlayHubLauncher.exe when it asks to keep the PC awake. Undo that from Changes.", {}, { timeout: 4000 })).toBeTruthy();
    // Its row stays with the card until that's closed, then the list is what Windows says now.
    fireEvent.click(within(rows[1]).getByRole("button", { name: "Close" }));
    expect(within(s.getByRole("list", { name: "Stopping sleep now" })).getAllByRole("listitem")).toHaveLength(1);
    expect((await client.changes("demo-atlas"))[0].tier).toBe(2);
  }, 20_000);

  it("lists the launcher's wake timer and turns wake timers off in the usual review, On to Off", async () => {
    await openSleep();
    const s = await sectionOf("Wake timers");
    expect(s.getByText("Wake timers on").className).toContain("warn");
    const row = within(s.getByRole("list", { name: "Wake timers" })).getAllByRole("listitem")[0];
    expect(within(row).getByText("PlayHub Nightly Update")).toBeTruthy();
    expect(within(row).getByText("Scheduled task")).toBeTruthy();
    expect(within(row).getByText(/^Next: 3:30 AM on \d{1,2}\/\d{1,2}\/\d{4}$/)).toBeTruthy();
    fireEvent.click(s.getByRole("button", { name: "Turn off wake timers…" }));
    const sheet = within(await screen.findByRole("dialog", {}, { timeout: 4000 }));
    expect(await sheet.findByText("Wake timers (plugged in / battery)", {}, { timeout: 4000 })).toBeTruthy();
    expect(sheet.getByRole("heading", { name: "Change wake timers?" })).toBeTruthy();
    expect(sheet.getByText("On / same")).toBeTruthy();
    expect(sheet.getByText("Off / same")).toBeTruthy();
  }, 20_000);

  it("says a PC that sleeps as it should does, with nothing to stop", async () => {
    await openSleep("demo-pebble");
    const head = await screen.findByRole("heading", { level: 2, name: "Sleeps when it should" }, { timeout: 4000 });
    expect(head.className).toContain("is-ok");
    expect(screen.getByText("Nothing. The laptop can go to sleep on time.")).toBeTruthy();
    expect(screen.getByText("No app or task has set a timer to wake the laptop.")).toBeTruthy();
  }, 20_000);
});
