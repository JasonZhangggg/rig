// "Is it my PC or my internet?": opened from Ctrl K or the Ask page, it runs the demo's check and answers in plain words.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kvChats, memoryKV } from "@rig/core";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

async function openFromSearch(client = new DemoClient(), word = "PC") {
  render(<RigApp client={client} />);
  await screen.findByText(/Things to look at/i);
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  await screen.findByRole("textbox", { name: "Search" });
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^Is it my ${word} or my internet\\? Checks \\w+'s connection, your router and the internet`) }));
  return screen.getByRole("dialog");
}

beforeEach(() => { location.hash = ""; localStorage.clear(); DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = 1; });

describe("Is it my PC or my internet?", () => {
  it("checks Atlas over its cable and says its side is fine", async () => {
    const dialog = await openFromSearch();
    expect(within(dialog).getByRole("heading").textContent).toBe("Checking your connection…");
    expect(await within(dialog).findByRole("heading", { name: "Your PC's connection is fine; any slowness is past your router" })).toBeTruthy();
    expect(within(dialog).getByText(/^Over the cable, your router answers in/)).toBeTruthy();
    const measured = within(within(dialog).getByLabelText("What Rig measured"));
    expect(measured.getByText("2.5 Gbps")).toBeTruthy();
    expect(measured.getByText("Router")).toBeTruthy();
    expect(within(dialog).queryByRole("list", { name: "What Rig found" })).toBeNull();
    expect(within(dialog).getByText("Rig only measured. Nothing on Atlas or your router changed.")).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "Check again" }));
    expect(within(dialog).getByRole("heading").textContent).toBe("Checking your connection…");
    expect(await within(dialog).findByRole("heading", { name: /^Your PC's connection is fine/ })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  // Opened from Ctrl K, the dialog had nothing to hand focus back to (the search box was gone), so closing it with
  // Escape left focus on the page body and the next Tab started from the top of the window.
  it("keeps focus on the page when it closes, though Ctrl K that opened it is gone", async () => {
    const dialog = await openFromSearch();
    await within(dialog).findByRole("heading", { name: /^Your PC's connection is fine/ });
    fireEvent.keyDown(dialog, { key: "Escape" });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.closest("main")).toBeTruthy();
  });

  it("finds Pebble's weak Wi-Fi, says what to do, and asks Rig about it", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    const dialog = await openFromSearch(new DemoClient(), "laptop");
    // Pebble is a laptop, so the check asks about the laptop, not a PC.
    expect(within(dialog).getByText("Pebble: Is it my laptop or my internet?")).toBeTruthy();
    expect(await within(dialog).findByRole("heading", { name: "The Wi-Fi signal is weak (34%), which is the likely cause" })).toBeTruthy();
    const found = within(within(dialog).getByRole("list", { name: "What Rig found" }));
    expect(found.getAllByRole("listitem").map((li) => li.querySelector(".row-title")?.textContent)).toEqual(["Wi-Fi signal is weak: 34%", "Connected on 2.4 GHz", "Network driver is from 2023"]);
    expect(found.getByText("Move closer to the router, or clear what's between them")).toBeTruthy();
    fireEvent.click(found.getByRole("button", { name: "Details: Connected on 2.4 GHz" }));
    expect(found.getByText(/reaches further but is slower/)).toBeTruthy();

    fireEvent.click(found.getByRole("button", { name: "Ask Rig: My Wi-Fi signal is only 34%. How can I make it stronger?" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await screen.findByText("My Wi-Fi signal is only 34%. How can I make it stronger?", { selector: ".bubble" })).toBeTruthy();
  });

  it("starts from the Ask page's questions too, without asking the chat", async () => {
    // The everyday questions show until there are chats to go back to.
    const c = new DemoClient();
    c.chatStore = kvChats(memoryKV());
    c.conversation = () => [];
    // What Rig found comes first, two at most, so this PC has one thing found and room for the everyday ones.
    const watch = c.watch.bind(c);
    c.watch = (id, cb) => watch(id, (pc) => cb({ ...pc, issues: pc.issues?.filter((i) => i.id !== "crashes") }));
    render(<RigApp client={c} />);
    await screen.findByText(/Things to look at/i);
    await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const starters = within(await screen.findByRole("list", { name: "Questions to start with" }));
    fireEvent.click(starters.getByRole("button", { name: /^Is it my PC or my internet\?/ }));
    const dialog = screen.getByRole("dialog");
    expect(await within(dialog).findByRole("heading", { name: /^Your PC's connection is fine/ })).toBeTruthy();
    expect(document.querySelector(".bubble")).toBeNull();
  });

  it("on the website, says the check runs from the Rig app on that PC", async () => {
    const client = new DemoClient();
    client.checkNetwork = async () => ({ kind: "unsupported", reason: "elsewhere" });
    const dialog = await openFromSearch(client);
    expect(await within(dialog).findByRole("heading", { name: "Run this check from the Rig app on Atlas" })).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Check again" })).toBeNull();
  });

  it("says when the check couldn't run, and offers to try again", async () => {
    const client = new DemoClient();
    client.checkNetwork = async () => { throw new Error("The check took too long. Try again."); };
    const dialog = await openFromSearch(client);
    expect(await within(dialog).findByRole("heading", { name: "Rig couldn't check the connection" })).toBeTruthy();
    expect(within(dialog).getByText("The check took too long. Try again.")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Check again" })).toBeTruthy();
  });

  it("draws the chain from the adapter to the internet, each link with its value", async () => {
    const dialog = await openFromSearch();
    await within(dialog).findByRole("heading", { name: /^Your PC's connection is fine/ });
    const chain = within(dialog).getByRole("list", { name: "What Rig measured" });
    const links = within(chain).getAllByRole("listitem");
    expect(links.map((li) => li.querySelector(".nc-label")?.textContent)).toEqual(["Adapter", "Cable", "Router", "DNS", "Internet", "Link speed"]);
    expect(links.map((li) => li.getAttribute("data-tone"))).toEqual(["ok", "ok", "ok", "ok", "ok", "ok"]);
    expect(links[0].getAttribute("aria-label")).toBe("Adapter: Ethernet, Realtek Gaming 2.5GbE, fine");
    expect(links[3].querySelector(".nc-sub")?.textContent).toBe("Your router");
    // Nothing fails, so no fixes lead; Rig's network fixes wait under a link.
    expect(within(dialog).queryByRole("list", { name: "Fixes to try" })).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Network fixes" }));
    expect(within(within(dialog).getByRole("list", { name: "More fixes" })).getAllByRole("listitem").map((li) => li.querySelector("b")?.textContent))
      .toEqual(["Clear saved lookups", "Get a new address", "Use Cloudflare DNS (1.1.1.1)", "Restart the Ethernet adapter", "Reset network settings"]);
  });

  it("turns Pebble's weak Wi-Fi red and offers the steps for a stronger signal", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    const dialog = await openFromSearch(new DemoClient(), "laptop");
    await within(dialog).findByRole("heading", { name: /Wi-Fi signal is weak/ });
    const wifi = within(within(dialog).getByRole("list", { name: "What Rig measured" })).getAllByRole("listitem")[1];
    expect(wifi.getAttribute("aria-label")).toBe("Wi-Fi: 34%, 2.4 GHz, Wi-Fi 5, a problem");
    const fixes = within(within(dialog).getByRole("list", { name: "Fixes to try" }));
    fireEvent.click(fixes.getByRole("button", { name: "Show steps: Get a stronger Wi-Fi signal" }));
    expect(fixes.getByRole("list", { name: "Steps: Get a stronger Wi-Fi signal" }).textContent).toMatch(/5 GHz network/);
  });

  it("when lookups fail, offers a public DNS with the servers now beside the new ones, switches it, and puts it back", async () => {
    const dialog = await openFromSearch(new DemoClient({ netTrouble: "dns" }));
    expect(await within(dialog).findByRole("heading", { name: "Looking up websites isn't working" })).toBeTruthy();
    const dns = within(within(dialog).getByRole("list", { name: "What Rig measured" })).getAllByRole("listitem")[3];
    expect(dns.getAttribute("data-tone")).toBe("bad");
    expect(dns.querySelector(".nc-value")?.textContent).toBe("Failed");
    const fixes = within(within(dialog).getByRole("list", { name: "Fixes to try" }));
    expect(fixes.getAllByRole("listitem").map((li) => li.querySelector("b")?.textContent)).toEqual(["Clear saved lookups", "Use Cloudflare DNS (1.1.1.1)"]);
    fireEvent.click(fixes.getByRole("button", { name: "See what it does: Use Cloudflare DNS (1.1.1.1)" }));
    expect(await within(dialog).findByText("192.168.1.1 (your router)")).toBeTruthy();
    expect(within(dialog).getByText("1.1.1.1, 1.0.0.1 (Cloudflare)")).toBeTruthy();
    fireEvent.click(await within(dialog).findByRole("button", { name: "Show what runs" }));
    const go = within(dialog).getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    await waitFor(() => expect(go.disabled).toBe(false));
    fireEvent.click(go);
    expect(await within(dialog).findByRole("button", { name: /^Undo/ })).toBeTruthy();

    // Checked again, lookups work through Cloudflare.
    fireEvent.click(within(dialog).getByRole("button", { name: "Check again" }));
    expect(await within(dialog).findByRole("heading", { name: /^Your PC's connection is fine/ })).toBeTruthy();
    const after = within(within(dialog).getByRole("list", { name: "What Rig measured" })).getAllByRole("listitem")[3];
    expect(after.getAttribute("data-tone")).toBe("ok");
    expect(after.querySelector(".nc-sub")?.textContent).toBe("Cloudflare");
  });

  it("offers only the steps away from the PC: Rig's own fixes run in the Rig app on it", async () => {
    const client = new DemoClient({ netTrouble: "dns" });
    (client as { previewStep?: unknown }).previewStep = undefined;
    const dialog = await openFromSearch(client);
    await within(dialog).findByRole("heading", { name: "Looking up websites isn't working" });
    expect(within(dialog).queryByRole("list", { name: "Fixes to try" })).toBeNull();
    expect(within(dialog).getByText("Rig's own fixes run from the Rig app on Atlas.")).toBeTruthy();
  });
});
