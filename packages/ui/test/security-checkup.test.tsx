// What the check-up found, each part in its own sheet on the Safety tab, from the demo PCs. Atlas: Defender on, an adware
// installer and a trojan it dealt with, one unsigned updater starting from a temp folder, a hosts file that only blocks
// two ad sites, one browser extension from outside the store, and Discord on the microphone. Pebble: nothing to look at.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { openSheet, tile } from "./safety-sheet";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

let pace = 1;
beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; pace = DemoClient.pace; DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = pace; });

async function openTab(client = new DemoClient(), pc = "demo-atlas") {
  localStorage.setItem("rig.pc", pc);
  location.hash = "safety";
  render(<RigApp client={client} />);
  await waitFor(() => expect(document.getElementById("safety-h")?.textContent).toMatch(/^(\d|One|Nothing).*(?<!so far)$/), { timeout: 4000 });
  return client;
}
const names = (list: HTMLElement) => [...list.children].map((li) => li.querySelector("b")?.textContent);
const close = () => fireEvent.keyDown(document.activeElement!, { key: "Escape" });

async function apply(where: ReturnType<typeof within>) {
  const go = await where.findByRole("button", { name: /^(Apply|Show what runs)$/ }, { timeout: 4000 });
  if (go.textContent === "Show what runs") fireEvent.click(go);
  const button = where.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
}

describe("what the check-up found", () => {
  it("puts the program that needs a look first, with why and where, and keeps the rest to their names", async () => {
    await openTab();
    const s = await openSheet("Starts by itself");
    const odd = s.getByRole("list", { name: "Worth a look" });
    expect(names(odd)).toEqual(["Worth a look: UpdaterSvc"]);
    expect(within(odd).getByText("Not signed, and runs from a temporary or downloads folder.")).toBeTruthy();
    expect(within(odd).getByText(/AppData\\Local\\Temp\\upd\\updsvc\.exe/)).toBeTruthy();
    expect(names(s.getByRole("list", { name: "Starts by itself" }))).toContain("Steam");
    expect(s.getByText("Service, Valve Corp.")).toBeTruthy();
    expect(names(s.getByRole("list", { name: "Microsoft's own" }))).toContain("OneDrive");
    // Where the others run from is there when asked for.
    expect(s.queryByText(/Steam\\steam\.exe/)).toBeNull();
    fireEvent.click(s.getByRole("button", { name: "Show where each one is" }));
    expect(s.getByText(/Steam\\steam\.exe/)).toBeTruthy();
  }, 20_000);

  // It was flagged with no button, and the line under it sent people to Startup apps, which doesn't list scheduled tasks.
  it("turns the flagged task off from its own row, with Undo, and takes it off the list of what to do", async () => {
    const client = await openTab();
    const s = await openSheet("Starts by itself");
    fireEvent.click(s.getByRole("button", { name: "Turn off UpdaterSvc" }));
    await apply(s);
    expect(await s.findByRole("button", { name: /^Undo/ }, { timeout: 4000 })).toBeTruthy();
    expect((await client.changes("demo-atlas"))[0]).toMatchObject({ title: "Turned off UpdaterSvc", tier: 2, by: "you" });
    await waitFor(() => expect(document.getElementById("safety-h")!.textContent).toBe("3 things to do"), { timeout: 4000 });
    // Its row stays while its card is open, for Undo.
    expect(names(s.getByRole("list", { name: "Worth a look" }))).toEqual(["Worth a look: UpdaterSvc"]);
    fireEvent.click(s.getByRole("button", { name: /^Undo/ }));
    await waitFor(() => expect(document.getElementById("safety-h")!.textContent).toBe("4 things to do"), { timeout: 4000 });
  }, 20_000);

  it("turns a flagged startup app off on Rig's review, and only asks about a service", async () => {
    const client = new DemoClient(), read = client.securityCheckup.bind(client);
    client.securityCheckup = async (id) => { const v = await read(id); return { ...v, autoruns: v.autoruns!.map((a) => (a.name === "Spotify" || a.name === "Corsair Service" ? { ...a, signer: undefined, flag: "No valid signature" } : a)) }; };
    await openTab(client);
    expect(screen.getByText("3 programs that start by themselves need a look")).toBeTruthy();
    const s = await openSheet("Starts by itself");
    expect(s.queryByRole("button", { name: "Turn off Corsair Service" })).toBeNull();
    expect(s.getByRole("button", { name: "Ask what Corsair Service is" })).toBeTruthy();
    fireEvent.click(s.getByRole("button", { name: "Turn off Spotify" }));
    expect(await screen.findByRole("dialog", { name: /Spotify/ }, { timeout: 4000 })).toBeTruthy();
  }, 20_000);

  it("shows what Defender found and did, the hosts file's lines with steps to put it back, extensions and the camera", async () => {
    await openTab();
    let s = await openSheet("Threats found");
    const threats = s.getByRole("list", { name: "What Defender found, newest first" });
    expect(names(threats)).toEqual(["PUA:Win32/Softcnapp", "Trojan:Win32/Wacatac.B!ml"]);
    expect(within(threats).getByText(/^Quarantined, .*\. Low risk\.$/)).toBeTruthy();
    expect(within(threats).getByText(/^Removed, on .*\. Severe risk\.$/)).toBeTruthy();
    close();

    s = await openSheet("Website redirects");
    expect(s.getByText(/That's normal if you or an ad blocker added them\.$/)).toBeTruthy();
    const hosts = within(s.getByRole("list", { name: "Lines in the hosts file" }));
    expect(hosts.getAllByText("Blocks this name")).toHaveLength(2);
    expect(hosts.getByText(/ads\.doubleclick-tracker\.net/)).toBeTruthy();
    // Rig never writes the hosts file: putting it back is the person's steps.
    expect(s.getByText("Rig never changes this file. To do it yourself:")).toBeTruthy();
    close();

    s = await openSheet("Browser extensions");
    const odd = within(s.getByRole("list", { name: "Worth a look" }));
    expect(odd.getByText("Coupon Finder Pro")).toBeTruthy();
    expect(odd.getByText("Not from the store, and reads every site. Chrome.")).toBeTruthy();
    expect(odd.getByText(/Can route your traffic/)).toBeTruthy();
    expect(odd.getByText(/^To remove it: in Chrome, open the ⋮ menu, Extensions, Manage extensions/)).toBeTruthy();
    expect(names(s.getByRole("list", { name: "Edge extensions" }))).toEqual(["uBlock Origin"]);
    close();

    s = await openSheet("Camera and microphone");
    expect(within(s.getByRole("list", { name: "Apps that used the camera" })).getByText("Windows Camera")).toBeTruthy();
    const mic = s.getByRole("list", { name: "Apps that used the microphone" });
    expect(names(mic)).toEqual(["Discord", "obs64"]);
    expect(within(mic).getByText("Today")).toBeTruthy();
  }, 20_000);

  it("runs a quick scan on Rig's card, with the last scan now and after, nothing to undo, and the tile reads it back", async () => {
    const client = await openTab();
    const s = await openSheet("Virus protection");
    expect(s.getByText("Checks files as you open them").nextSibling?.textContent).toBe("On");
    fireEvent.click(s.getByRole("button", { name: "Quick scan…" }));
    const card = within(await s.findByRole("region", { name: "Run a quick scan with Microsoft Defender" }, { timeout: 4000 }));
    await waitFor(() => expect(card.getByRole("list", { name: "What changes" }).textContent).toMatch(/Last quick scan:\d{4}-\d{2}-\d{2} \d{2}:\d{2}→ changed to Now/), { timeout: 4000 });
    expect(card.getByRole("list", { name: "What changes" }).textContent).toMatch(/Threats found:2→ changed to What the scan finds/);
    expect(card.getAllByText("Nothing to undo.").length).toBeGreaterThan(0);
    await apply(card);
    // The card is drawn again once it ran: what Defender found, and no Undo.
    expect(await s.findByText("Defender's quick scan found nothing", {}, { timeout: 4000 })).toBeTruthy();
    expect(s.queryByRole("button", { name: /^Undo/ })).toBeNull();
    await waitFor(async () => expect((await tile("Virus protection")).textContent).toContain("On, scanned today"), { timeout: 4000 });
    expect((await client.changes("demo-atlas"))[0].title).toBe("Ran a Defender quick scan");
  }, 20_000);

  it("has nothing of its own to do on Pebble, and says each part is fine", async () => {
    await openTab(undefined, "demo-pebble");
    for (const [label, value] of [["Starts by itself", "1 program"], ["Browser extensions", "1"], ["Threats found", "None"], ["Website redirects", "None"]]) {
      const t = await tile(label);
      expect(t.querySelector("span")!.textContent).toBe(value);
      expect(t.hasAttribute("data-look")).toBe(false);
    }
    expect((await openSheet("Threats found")).getByText("Defender hasn't found anything on this PC.")).toBeTruthy();
  }, 20_000);
});
