// Ctrl K finds things by the words people type: "dark mode", "gpu", "blue screen", "free up space", a game's first
// word, a one-letter slip. Each case is the query and the top line, the one Enter opens.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { computed } from "./cascade";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

/** Opens search once the demo's chats are saved, the black screen one in Cyberpunk among them. */
async function openSearch(laptop = false) {
  if (laptop) localStorage.setItem("rig.pc", "demo-pebble");
  const c = new DemoClient();
  render(<RigApp client={c} />);
  await screen.findByText(/Things to look at/i);
  if (!laptop) await waitFor(async () => expect((await c.chatStore!.words("demo-atlas")).some((w) => w.title.startsWith("My screen went black"))).toBe(true), { timeout: 5000 });
  fireEvent.click(screen.getByRole("button", { name: /Search or ask/ }));
  return within(screen.getByRole("dialog", { name: "Search" }));
}
type Search = Awaited<ReturnType<typeof openSearch>>;
const box = (p: Search) => p.getByRole("textbox", { name: "Search" });
const type = (p: Search, text: string) => fireEvent.change(box(p), { target: { value: text } });
/** The first line and its group: what a person sees on top, and what Enter opens. */
const top = (p: Search) => {
  const item = p.getAllByRole("button").find((b) => b.classList.contains("pal-item"))!;
  return `${item.closest(".pal-group")!.querySelector(".pal-label")!.textContent}: ${item.querySelector("b")!.textContent}`;
};
/** Waits until every source has come in, so a slow one can't change the order after the check. */
const settled = (p: Search) => waitFor(() => { type(p, "cyberpunk"); expect(p.getByText(/^My screen went black/, { selector: ".pal-text b" })).toBeTruthy(); }, { timeout: 5000 });

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; });
afterEach(() => cleanup());

describe("Ctrl K finds what people type", () => {
  it("doesn't open a network adapter for \"driver\" or \"speed\", and tells Wi-Fi from a cable", async () => {
    const p = await openSearch();
    await settled(p);
    const opens = (q: string) => { type(p, q); return document.querySelector('.pal-item[aria-current="true"] b')!.textContent; };
    expect(opens("driver")).toBe("A driver broke something");
    expect(opens("speed")).not.toMatch(/Realtek|RZ616/);
    type(p, "ethernet");
    expect(p.queryByText("AMD RZ616 Wi-Fi 6E 160MHz")).toBeNull();
    expect(p.getByText("Realtek Gaming 2.5GbE Family Controller")).toBeTruthy();
  });

  it("puts the right thing on top on a tower", async () => {
    const p = await openSearch();
    await settled(p);
    await waitFor(() => { type(p, "baldur"); expect(top(p)).toBe("Games: Baldur's Gate 3"); }, { timeout: 5000 });
    const cases: [string, string][] = [
      ["dark mode", "Settings: Appearance"],
      ["light mode", "Settings: Appearance"],
      ["theme", "Settings: Appearance"],
      ["gpu", "Parts: NVIDIA GeForce RTX 4070 SUPER"],
      ["cpu", "Parts: AMD Ryzen 7 7800X3D"],
      ["ram", "Parts: 2 × 16 GB Corsair"],
      ["ssd", "Parts: Samsung 990 PRO 2 TB"],
      ["psu", "Parts: Power supply"],
      ["motherboard", "Parts: MSI MAG B650 TOMAHAWK WIFI"],
      ["baldur", "Games: Baldur's Gate 3"],
      ["cyberpunk", "Games: Cyberpunk 2077"],
      ["froze", "Problems: An app is frozen"],
      ["freeze", "Problems: An app is frozen"],
      ["blue screen", "Problems: Windows crashes"],
      ["bsod", "Problems: Windows crashes"],
      ["crash", "Problems: A game crashes"],
      ["free up space", "Pages: Free up space"],
      ["drive health", "Parts: Samsung 990 PRO 2 TB"],
      ["smart", "Parts: Samsung 990 PRO 2 TB"],
      ["failing drive", "Problems: Is a drive failing?"],
      ["temprature", "Problems: It gets too hot"],
      ["startp", "Pages: Startup apps"],
      ["setings", "Pages: Settings"],
      ["benchmark", "Pages: Test my PC"],
      ["stress test", "Pages: Test my PC"],
      ["speed test", "Pages: Test my PC"],
      ["throttling", "Pages: Test my PC"],
      ["bios", "Pages: BIOS"],
      ["update bios", "Pages: BIOS"],
      ["restore point", "Pages: Restore points"],
      ["hard drive", "Parts: Samsung 990 PRO 2 TB"],
      ["how much ram do i have", "Parts: 2 × 16 GB Corsair"],
      ["wifi", "Problems: The internet doesn't work"],
      ["fast startup", "Windows settings: Fast startup"],
      ["file extensions", "Windows settings: File extensions"],
      ["remove an app", "Windows settings: Apps that come with Windows"],
      ["144hz", "Problems: The screen flickers or goes black"],
      ["Stop code: CRITICAL_PROCESS_DIED", "Problems: 0xEF: a part of Windows it can't run without stopped, so it crashed"],
      ["lower priority", "Pages: Apps running now"],
      ["end task", "Pages: Apps running now"],
    ];
    const got = cases.map(([q]) => { type(p, q); return [q, top(p)]; });
    expect(got).toEqual(cases);
    // A slip finds what the word spelled right finds.
    for (const [slip, right] of [["temprature", "temperature"], ["startp", "startup apps"], ["setings", "settings"]]) {
      type(p, right);
      const want = top(p);
      type(p, slip);
      expect(top(p)).toBe(want);
    }
  }, 20000);

  it("lists an event that keeps happening once, and opens a Windows setting at its own sheet", async () => {
    class Stops extends DemoClient { constructor() { super({ stops: true }); } }
    render(<RigApp client={new Stops()} />);
    await screen.findByText(/Things to look at/i);
    fireEvent.click(screen.getByRole("button", { name: /Search or ask/ }));
    const p = within(screen.getByRole("dialog", { name: "Search" }));
    type(p, "event 41");
    await waitFor(() => expect(p.getAllByText("Turned off without shutting down", { selector: ".pal-text b" })).toHaveLength(1), { timeout: 5000 });
    expect(top(p)).toBe("Problems: It turns off by itself");
    type(p, "file extensions");
    fireEvent.keyDown(box(p), { key: "Enter" });
    expect(await screen.findByRole("dialog", { name: "File extensions" }, { timeout: 10_000 })).toBeTruthy();
  }, 20_000);

  it("finds the battery page on a laptop", async () => {
    const p = await openSearch(true);
    const cases: [string, string][] = [
      ["battery health", "Parts: 75 Wh battery"],
      ["charge limit", "Parts: 75 Wh battery"],
      ["battery", "Parts: 75 Wh battery"],
    ];
    expect(cases.map(([q]) => { type(p, q); return [q, top(p)]; })).toEqual(cases);
  });

  it("opens the game, not an old chat, for a game's name and Enter", async () => {
    const p = await openSearch();
    await settled(p);
    type(p, "cyberpunk");
    fireEvent.keyDown(box(p), { key: "Enter" });
    await waitFor(() => expect(location.hash).toBe("#games/cyberpunk-2077"));
  });

  it("opens Appearance for theme and Enter", async () => {
    const p = await openSearch();
    type(p, "theme");
    fireEvent.keyDown(box(p), { key: "Enter" });
    const nav = within(await screen.findByRole("navigation", { name: "Settings sections" }));
    await waitFor(() => expect(nav.getByRole("button", { name: "Appearance" }).getAttribute("aria-current")).toBe("location"));
  });

  it("opens what's safe to clear for free up space, whether or not the drive is full", { timeout: 15_000 }, async () => {
    const p = await openSearch();
    type(p, "free up space");
    fireEvent.keyDown(box(p), { key: "Enter" });
    expect(await screen.findByRole("dialog", { name: "Clear leftovers" }, { timeout: 10_000 })).toBeTruthy();
    expect(location.hash).toBe("#pc/ssd");
  });

  it("shows the keyboard hints only where there's a keyboard and a mouse", async () => {
    const p = await openSearch();
    const foot = p.getByText(/^to ask Rig/).closest(".pal-foot")!;
    expect(computed(foot, "display")).toBe("flex");
    expect(computed(foot, "display", { width: 400, coarse: true })).toBe("none");
  });
});
