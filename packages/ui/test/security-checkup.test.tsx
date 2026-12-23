// Check for problems, on the Safety tab, from the demo PCs. Atlas: Defender on, an adware installer and a trojan it dealt
// with, one unsigned updater starting from a temp folder, a hosts file that only blocks two ad sites, one browser
// extension from outside the store, and Discord on the microphone. Pebble: nothing to look at.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

let pace = 1;
beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; pace = DemoClient.pace; DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = pace; });

async function openCheckup(pc?: string, client = new DemoClient()) {
  if (pc) localStorage.setItem("rig.pc", pc);
  location.hash = "safety";
  render(<RigApp client={client} />);
  const h = await screen.findByRole("heading", { level: 2, name: "Check for problems" }, { timeout: 4000 });
  const sec = h.closest("section") as HTMLElement;
  await within(sec).findByRole("list", { name: "What Rig checked" }, { timeout: 4000 });
  return { client, sec: within(sec) };
}

const tile = (sec: ReturnType<typeof within>, label: string) => sec.getByRole("button", { name: new RegExp(label) });

describe("check for problems", () => {
  it("gives one verdict and six tiles, and opens what starts by itself first, since one there needs a look", async () => {
    const { sec } = await openCheckup();
    expect(sec.getByText("No threats, 2 things to look at")).toBeTruthy();
    expect(sec.getByText("1 thing starts by itself that isn't signed or runs from an odd place. 1 browser extension from outside the store can read every site.")).toBeTruthy();
    const tiles = within(sec.getByRole("list", { name: "What Rig checked" })).getAllByRole("button");
    expect(tiles.map((t) => t.querySelector(".ck-tile-label")?.textContent)).toEqual(["Virus protection", "Found before", "Starts by itself", "Hosts file", "Browser extensions", "Camera and microphone"]);
    expect(tiles[0].textContent).toMatch(/On · scanned \d days ago/);
    expect(tiles[1].textContent).toContain("2 threats, all dealt with");
    expect(tiles[2].textContent).toContain("8 apps · 1 to look at");
    expect(tiles[3].textContent).toContain("2 extra lines");
    expect(tiles[4].textContent).toContain("4 · 1 to look at");
    expect(tiles[5].textContent).toContain("Discord.exe, today");
    // The one that needs a look is open: the unsigned updater first, flagged, with where it runs from.
    expect(tiles[2].getAttribute("aria-pressed")).toBe("true");
    const list = within(sec.getByRole("list", { name: "Starts by itself, what to look at first" }));
    const first = list.getAllByRole("listitem")[0];
    expect(within(first).getByText("UpdaterSvc")).toBeTruthy();
    expect(within(first).getByText("Not signed, and runs from a temporary or downloads folder")).toBeTruthy();
    expect(within(first).getByText(/AppData\\Local\\Temp\\upd\\updsvc\.exe/)).toBeTruthy();
    expect(list.getByText("Service · Signed by Valve Corp.")).toBeTruthy();
    // Microsoft's own are hidden until asked for.
    expect(list.queryByText("OneDrive")).toBeNull();
    fireEvent.click(sec.getByRole("button", { name: "Show Microsoft's (3)" }));
    expect(within(sec.getByRole("list", { name: "Starts by itself, what to look at first" })).getByText("OneDrive")).toBeTruthy();
  }, 20_000);

  it("shows what Defender found and did, the hosts file's lines with steps to put it back, extensions and the camera", async () => {
    const { sec } = await openCheckup();
    fireEvent.click(tile(sec, "Found before"));
    const threats = within(sec.getByRole("list", { name: "What Defender found, newest first" }));
    expect(threats.getAllByRole("listitem").map((li) => li.querySelector("b")?.textContent)).toEqual(["PUA:Win32/Softcnapp", "Trojan:Win32/Wacatac.B!ml"]);
    expect(threats.getByText(/^Quarantined · .* · Low risk$/)).toBeTruthy();
    expect(threats.getByText(/^Removed · on .* · Severe risk$/)).toBeTruthy();

    fireEvent.click(tile(sec, "Hosts file"));
    const hosts = within(sec.getByRole("list", { name: "Lines in the hosts file" }));
    expect(hosts.getAllByText("Blocks this name")).toHaveLength(2);
    expect(hosts.getByText(/ads\.doubleclick-tracker\.net/)).toBeTruthy();
    // Rig never writes the hosts file: putting it back is the person's steps.
    expect(sec.getByText("Put it back to Windows' own")).toBeTruthy();
    expect(sec.getByText("Rig never changes the hosts file. To put it back yourself:")).toBeTruthy();

    fireEvent.click(tile(sec, "Browser extensions"));
    const chrome = within(sec.getByRole("list", { name: "Chrome extensions" }));
    const coupon = chrome.getAllByRole("listitem")[0];
    expect(within(coupon).getByText("Coupon Finder Pro")).toBeTruthy();
    expect(within(coupon).getByText("Not from the store, and reads every site")).toBeTruthy();
    expect(within(coupon).getByText("Can route your traffic")).toBeTruthy();
    expect(within(sec.getByRole("list", { name: "Edge extensions" })).getByText("uBlock Origin")).toBeTruthy();

    fireEvent.click(tile(sec, "Camera and microphone"));
    expect(within(sec.getByRole("list", { name: "Apps that used the camera" })).getByText("Windows Camera")).toBeTruthy();
    const mic = within(sec.getByRole("list", { name: "Apps that used the microphone" }));
    expect(mic.getAllByRole("listitem").map((li) => li.querySelector("b")?.textContent)).toEqual(["Discord.exe", "obs64.exe"]);
    expect(mic.getByText("Today")).toBeTruthy();
  }, 20_000);

  it("runs a quick scan on Rig's card, with the last scan now and after, nothing to undo, and the tile reads it back", async () => {
    const { client, sec } = await openCheckup();
    fireEvent.click(tile(sec, "Virus protection"));
    expect(sec.getByText("Real-time protection").nextSibling?.textContent).toBe("On");
    fireEvent.click(sec.getByRole("button", { name: "Quick scan…" }));
    const card = within(await sec.findByRole("region", { name: "Run a quick scan with Microsoft Defender" }, { timeout: 4000 }));
    const what = await waitFor(() => { const t = card.getByRole("list", { name: "What changes" }).textContent; expect(t).toMatch(/Last quick scan:\d{4}-\d{2}-\d{2} \d{2}:\d{2}→ changed to Now/); return t; }, { timeout: 4000 });
    expect(what).toMatch(/Threats found:2→ changed to What the scan finds/);
    expect(card.getAllByText("Nothing to undo.").length).toBeGreaterThan(0);
    const show = card.queryByRole("button", { name: "Show what runs" });
    if (show) fireEvent.click(show);
    const go = card.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    await waitFor(() => expect(go.disabled).toBe(false));
    fireEvent.click(go);
    // The card is drawn again once it ran: what Defender found, and no Undo.
    expect(await sec.findByText("Defender's quick scan found nothing", {}, { timeout: 4000 })).toBeTruthy();
    expect(sec.queryByRole("button", { name: /^Undo/ })).toBeNull();
    await waitFor(() => expect(tile(sec, "Virus protection").textContent).toContain("On · scanned today"), { timeout: 4000 });
    const changes = await client.changes("demo-atlas");
    expect(changes[0].title).toBe("Ran a Defender quick scan");
  }, 20_000);

  it("says nothing was found on Pebble, with every tile fine and none opened", async () => {
    const { sec } = await openCheckup("demo-pebble");
    expect(sec.getByText("Nothing found")).toBeTruthy();
    expect(sec.getByText(/^Defender is on, last scan (yesterday|\d days ago)\.$/)).toBeTruthy();
    const tiles = within(sec.getByRole("list", { name: "What Rig checked" })).getAllByRole("button");
    expect(tiles.every((t) => t.getAttribute("data-tone") === "ok")).toBe(true);
    expect(tiles.every((t) => t.getAttribute("aria-pressed") === "false")).toBe(true);
    expect(tiles[3].textContent).toContain("Windows' own");
    expect(tiles[1].textContent).toContain("Nothing");
  }, 20_000);
});
