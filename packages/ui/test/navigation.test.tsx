// Finding your way: the sidebar names pages the way the pages name themselves, and search finds any page by everyday words.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { getStage } = await import("../src/components/Stage");

describe("navigation", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("names every sidebar button with the words it shows, so voice control can say them", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    const side = await screen.findByRole("navigation", { name: "Main" });
    for (const b of within(side).getAllByRole("button")) {
      const shown = (b.textContent ?? "").replace(/\s+/g, " ").trim();
      const name = b.getAttribute("aria-label");
      if (shown && name) expect(name.toLowerCase()).toContain(shown.toLowerCase());
    }
  });

  it("groups the pages by what you came to do, and keeps Settings in the account menu", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    const nav = (name: string) => screen.getByRole("link", { name: new RegExp(`^${name}`) });
    for (const name of ["Home", "My PC", "Ask", "Logs", "Tune", "Windows settings", "Changes"]) expect(nav(name)).toBeTruthy();
    // Fix problems holds Ask, Tune, Windows settings and Changes, in that order.
    const fix = screen.getByText("Fix problems").closest(".fp-group")!;
    expect(within(fix as HTMLElement).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["#chat", "#tune", "#windows", "#changes"]);
    // Folded into other pages: upgrades and manuals on My PC, performance and games in Logs.
    for (const name of ["Performance", "Games", "Upgrades", "Manuals"]) expect(screen.queryByRole("link", { name: new RegExp(`^${name}`) })).toBeNull();
    expect(screen.getByText("Fix problems")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /^Overview/ })).toBeNull();
    // Settings shows up only once you open your account.
    expect(screen.queryByRole("link", { name: /^Settings/ })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: /^Settings/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^You .*account menu$/ }));
    const settings = screen.getByRole("menuitem", { name: /^Settings/ });
    expect(settings.getAttribute("href")).toBe("#settings");
    fireEvent.click(settings);
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    expect(await screen.findByRole("heading", { level: 1, name: "Appearance" })).toBeTruthy();
    expect(screen.queryByRole("menu")).toBeNull();
    // On Settings, the account is marked as where you are, in the sidebar and in its menu.
    const account = screen.getByRole("button", { name: /^You .*account menu$/ });
    expect(account.getAttribute("aria-current")).toBe("page");
    fireEvent.click(account);
    expect(screen.getByRole("menuitem", { name: /^Settings/ }).getAttribute("aria-current")).toBe("page");
  });

  it("opens Settings from the account menu on a phone, and Back then leaves Settings", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("max-width: 760px"), media: q, addEventListener() {}, removeEventListener() {} }));
    try {
      render(<RigApp client={new DemoClient()} />);
      await screen.findByText(/Things to look at/i);
      const before = history.length;
      fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
      const menu = within(await screen.findByRole("dialog", { name: "Main" }));
      fireEvent.click(menu.getByRole("button", { name: /^You .*account menu$/ }));
      fireEvent.click(menu.getByRole("menuitem", { name: /^Settings/ }));
      await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
      expect(location.hash).toBe("#settings");
      expect(await screen.findByRole("heading", { level: 1, name: "Appearance" })).toBeTruthy();
      expect(screen.queryByRole("dialog", { name: "Main" })).toBeNull();
      // The page took the open menu's place in history, so Back goes to the page before, not the menu.
      expect(history.length).toBe(before + 1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("finds a page from everyday words and opens it", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    fireEvent.click(screen.getByRole("button", { name: /Search or ask/ }));
    const palette = within(screen.getByRole("dialog", { name: "Search" }));
    fireEvent.change(palette.getByRole("textbox", { name: "Search" }), { target: { value: "temps" } });
    fireEvent.click(palette.getByRole("button", { name: /Every sensor, live or back/ }));
    expect(location.hash).toBe("#logs");
    expect(await screen.findByRole("heading", { level: 1, name: "Performance" })).toBeTruthy();
    expect(within(screen.getByRole("navigation", { name: "Performance" })).getByRole("link", { name: /^Whole PC/ }).getAttribute("aria-current")).toBe("page");
    // The sidebar marks Performance, the page it's on.
    expect(screen.getByRole("link", { name: "Performance" }).getAttribute("aria-current")).toBe("page");
  });

  it("finds Tune from words about speed and noise", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    fireEvent.click(screen.getByRole("button", { name: /Search or ask/ }));
    const palette = within(screen.getByRole("dialog", { name: "Search" }));
    const search = palette.getByRole("textbox", { name: "Search" });
    for (const words of ["faster", "speed up", "quieter", "noisy fans", "power plan", "background apps"]) {
      fireEvent.change(search, { target: { value: words } });
      expect(palette.getByRole("button", { name: /^Tune Make your PC faster or quieter/ }), words).toBeTruthy();
    }
    fireEvent.click(palette.getByRole("button", { name: /^Tune / }));
    expect(location.hash).toBe("#tune");
    expect(await screen.findByRole("heading", { level: 1, name: "Tune" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Tune/ }).getAttribute("aria-current")).toBe("page");
  });

  it("finds things when the words are typed in any order", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    fireEvent.click(screen.getByRole("button", { name: /Search or ask/ }));
    const palette = within(screen.getByRole("dialog", { name: "Search" }));
    const search = palette.getByRole("textbox", { name: "Search" });
    // Drivers live with the manuals; asking for them the other way round still finds that page.
    fireEvent.change(search, { target: { value: "bios drivers" } });
    expect(palette.getByRole("button", { name: /^Manuals and drivers On My PC/ })).toBeTruthy();
    // Rig's own log file, asked for in plain words, leads to where its folder opens.
    fireEvent.change(search, { target: { value: "open logs folder" } });
    fireEvent.click(palette.getByRole("button", { name: /^About In Settings/ }));
    expect(await screen.findByRole("heading", { level: 1, name: "About" })).toBeTruthy();
  });

  it("opens a part's own page when it's picked in Home's 3D view", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    act(() => getStage().scene.select("gpu"));
    expect(await screen.findByRole("heading", { level: 1, name: "NVIDIA GeForce RTX 4070 SUPER" })).toBeTruthy();
    expect(location.hash).toBe("#pc/gpu");
    // The card in 3D is on Ports. The part is shown alone, so there's nothing to pull apart.
    fireEvent.click(screen.getByRole("tab", { name: "Ports" }));
    const tools = within(screen.getByRole("toolbar", { name: "View" }));
    expect(tools.queryByRole("button", { name: "Exploded view" })).toBeNull();
    expect(tools.getByRole("button", { name: "Reset view" })).toBeTruthy();
  });

    it("opens Upgrades and Manuals as tabs of My PC, each at its own address", async () => {
    location.hash = "#upgrades";
    render(<RigApp client={new DemoClient()} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Atlas" })).toBeTruthy();
    expect(location.hash).toBe("#upgrades");
    const tabs = within(screen.getByRole("navigation", { name: "My PC" }));
    expect(tabs.getByRole("link", { name: "Upgrades" }).getAttribute("aria-current")).toBe("page");
    // Drivers live with the manuals, and the tab says so, so someone after a driver finds it.
    expect(tabs.getByRole("link", { name: "Manuals and drivers" }).getAttribute("href")).toBe("#manuals");
  });

  it("puts Devices after Safety on My PC, and finds it from everyday words", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    fireEvent.click(screen.getByRole("button", { name: /Search or ask/ }));
    const palette = within(screen.getByRole("dialog", { name: "Search" }));
    fireEvent.change(palette.getByRole("textbox", { name: "Search" }), { target: { value: "bluetooth headset battery" } });
    fireEvent.click(palette.getByRole("button", { name: /^Devices On My PC/ }));
    expect(location.hash).toBe("#devices");
    const tabs = within(await screen.findByRole("navigation", { name: "My PC" }));
    expect(tabs.getAllByRole("link").map((a) => a.textContent)).toEqual(["Parts", "Upgrades", "Manuals and drivers", "Safety", "Devices", "Sleep and wake", "Apps and setup", "Test"]);
    expect(tabs.getByRole("link", { name: "Devices" }).getAttribute("aria-current")).toBe("page");
    // The sidebar marks My PC, the page the tab belongs to.
    expect(screen.getByRole("link", { name: /^My PC/ }).getAttribute("aria-current")).toBe("page");
  });
});
