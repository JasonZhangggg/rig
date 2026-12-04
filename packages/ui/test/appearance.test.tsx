// Appearance: light, dark or the system's theme, color presets and custom colors
// that keep text readable, the chrome, page, corners, density, text size and
// motion, applied at once on every screen and remembered on this device.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import {
  chromes, contrast, defaultPalette, DISTINCT, derive, FILL_INK, fillProblems, leastDifference, luminance, meetsContrast, pageTones, palettes, paletteOf, defaultAppearance,
  parseAppearance, themes,
} from "../src/appearance";
import { sceneThemeFor } from "../src/themes";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const tokensCss = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../src/styles/tokens.css"), "utf8");
const darkCss = tokensCss.slice(tokensCss.indexOf(':root[data-theme="dark"]'));
const shipped = (name: string, css = tokensCss) => css.match(new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`))?.[1];
const shippedDark = (name: string) => shipped(name, darkCss);
const applied = (name: string) => document.documentElement.style.getPropertyValue(name);

describe("contrast helper", () => {
  it("measures WCAG contrast", () => {
    expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#777777")).toBe(1);
    expect(contrast("#767676", "#FFFFFF")).toBeCloseTo(4.54, 2);
  });

  it("darkens text until it passes AA on light grounds and lightens marks on graphite", () => {
    const d = derive({ good: "#FFF3B0", look: "#FFB0B0", expected: "#CCCCCC" });
    for (const bg of ["#FFFFFF", "#F4F3F0", d.goodBg]) expect(contrast(d.goodText, bg)).toBeGreaterThanOrEqual(4.5);
    const dark = derive({ good: "#203040", look: "#401010", expected: "#333333" });
    expect(contrast(dark.goodOnDark, chromes[0].raised)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark.lookOnDark, chromes[0].raised)).toBeGreaterThanOrEqual(4.5);
  });

  it("lightens text until it passes AA on the dark theme's grounds", () => {
    const night = derive({ good: "#203040", look: "#401010", expected: "#333333" }, chromes[0], pageTones[0], "dark");
    const { surface, bg, band, ground } = pageTones[0].dark;
    for (const g of [surface, bg, band, ground, night.goodBg]) expect(contrast(night.goodText, g)).toBeGreaterThanOrEqual(4.5);
    for (const g of [surface, bg, band, ground, night.lookBg]) expect(contrast(night.lookText, g)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("presets", () => {
  it("keep the Rig palette exactly as the stylesheet ships it", () => {
    const p = paletteOf(defaultAppearance);
    expect(p.colors).toEqual({ good: shipped("--good"), look: shipped("--look"), expected: shipped("--expected") });
    expect(p.goodMark).toBe(shipped("--good-mark"));
    expect(p.goodText).toBe(shipped("--good-text"));
    expect(p.goodBg).toBe(shipped("--good-bg"));
    expect(p.lookText).toBe(shipped("--look-text"));
    expect(p.lookBg).toBe(shipped("--look-bg"));
    expect(shipped("--graphite")).toBe(chromes[0].graphite);
    expect(shipped("--graphite-2")).toBe(chromes[0].raised);
    expect(shipped("--ground")).toBe(pageTones[0].ground);
    expect(shipped("--surface")).toBe(pageTones[0].surface);
  });

  it("keep the dark theme's palette and grounds as the stylesheet ships them, so a dark window starts dark", () => {
    const p = paletteOf({ ...defaultAppearance, theme: "dark" });
    expect(p.colors).toEqual({ good: shippedDark("--good"), look: shippedDark("--look"), expected: shipped("--expected") });
    for (const [token, value] of [["--good-mark", p.goodMark], ["--good-text", p.goodText], ["--good-bg", p.goodBg], ["--look-text", p.lookText], ["--look-bg", p.lookBg]]) {
      expect(shippedDark(token), token).toBe(value);
    }
    const { ground, band, bg, surface } = pageTones[0].dark;
    expect([shippedDark("--ground"), shippedDark("--band"), shippedDark("--bg"), shippedDark("--surface")]).toEqual([ground, band, bg, surface]);
  });

  it("keeps the dark theme's own text, buttons and warnings readable on every page tone", () => {
    for (const page of pageTones) {
      const { surface, bg, band, ground } = page.dark;
      for (const token of ["--text", "--text-2", "--text-3", "--red-text"]) {
        for (const g of [surface, bg, band, ground]) expect(contrast(shippedDark(token)!, g), `${token} on ${page.id}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(shippedDark("--primary-text")!, shippedDark("--primary")!)).toBeGreaterThanOrEqual(7);
      // A danger button keeps white words on red.
      expect(contrast("#FFFFFF", shippedDark("--red")!)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("all pass AA, keep labels on fills readable and keep Settled and Needs a look apart with color blindness, on every chrome, page and theme", () => {
    for (const preset of palettes) {
      for (const chrome of chromes) {
        for (const colors of [preset.colors, preset.dark ?? preset.colors]) expect(fillProblems(colors, chrome), `${preset.id} on ${chrome.id}`).toEqual({ goodTooDark: false, lookTooDark: false, tooAlike: false });
        for (const page of pageTones) {
          for (const theme of ["light", "dark"] as const) {
            const p = paletteOf({ ...defaultAppearance, theme, palette: preset.id, chrome: chrome.id, page: page.id });
            expect(meetsContrast(p, chrome, page, theme), `${preset.id} on ${chrome.id}, ${page.id}, ${theme}`).toBe(true);
          }
        }
      }
      expect(leastDifference(preset.colors.good, preset.colors.look)).toBeGreaterThanOrEqual(DISTINCT);
    }
    expect(contrast(FILL_INK, defaultPalette.colors.good)).toBeGreaterThan(4.5);
  });
});

describe("the 3D PC", () => {
  it("is a rendered PC in both themes: a turntable to stand on, a warm light inside, and outlines that show on its case", () => {
    for (const theme of ["light", "dark"] as const) {
      for (const page of pageTones) {
        const t = sceneThemeFor({ ...defaultAppearance, theme, page: page.id });
        expect(t.bg, theme).toBe(theme === "dark" ? page.dark.surface : page.surface);
        expect(t.glow, theme).toBeGreaterThan(0);
        expect(t.interior, theme).toBeGreaterThan(0);
        expect(t.pedestal, theme).toBeTruthy();
        // The case stands off the dark parts inside it, and its outline off the case.
        expect(contrast(t.caseColor, t.board), `${theme} ${page.id}`).toBeGreaterThanOrEqual(1.5);
        expect(contrast(t.edge!, t.caseColor), `${theme} ${page.id}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("takes heat from the status colors and keeps its own light brass", () => {
    const t = sceneThemeFor(defaultAppearance);
    expect(t.heatWarm).toBe(defaultPalette.colors.look);
    expect(luminance(t.accent!)).toBeGreaterThan(0.4);
  });
});

async function openSettings() {
  await act(async () => { location.hash = "settings"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
  return screen.findByRole("group", { name: "Colors" });
}

describe("Appearance in Settings", () => {
  beforeEach(() => {
    location.hash = ""; localStorage.clear(); document.documentElement.removeAttribute("style");
    for (const k of ["motion", "text", "theme"]) delete document.documentElement.dataset[k];
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  const theme = () => within(screen.getByRole("group", { name: "Theme" }));

  it("starts in the Rig palette with the shipped tokens and nothing to reset", async () => {
    render(<RigApp client={new DemoClient()} />);
    await openSettings();
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(theme().getByRole("button", { name: "Light" }).getAttribute("aria-pressed")).toBe("true");
    expect(applied("--surface")).toBe("#FFFFFF");
    expect(applied("--good")).toBe("#3D9970");
    expect(applied("--look-text")).toBe(shipped("--look-text"));
    expect(applied("--graphite")).toBe("#1C1B19");
    expect(applied("--r")).toBe("10px");
    expect(screen.getByRole("button", { name: /^Rig/ }).getAttribute("aria-pressed")).toBe("true");
    expect((screen.getByRole("button", { name: "Reset appearance" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("applies a preset at once, everywhere, and remembers it after the app reopens", async () => {
    const { unmount } = render(<RigApp client={new DemoClient()} />);
    const colors = await openSettings();
    fireEvent.click(within(colors).getByRole("button", { name: /^Clear/ }));
    const sage = palettes.find((p) => p.id === "clear")!;
    expect(applied("--good")).toBe(sage.colors.good);
    expect(applied("--look")).toBe(sage.colors.look);
    expect(contrast(applied("--good-text"), "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
    expect(JSON.parse(localStorage.getItem("rig.appearance.v1")!).palette).toBe("clear");

    unmount();
    document.documentElement.removeAttribute("style");
    render(<RigApp client={new DemoClient()} />);
    expect(applied("--good")).toBe(sage.colors.good);
    expect((await openSettings()).querySelector('[aria-pressed="true"]')?.textContent).toMatch(/^Clear/);
  });

  it("takes custom colors, warns about a dark one and fixes it, and resets to Rig", async () => {
    render(<RigApp client={new DemoClient()} />);
    const colors = await openSettings();
    fireEvent.click(within(colors).getByRole("button", { name: /^Custom/ }));
    fireEvent.change(screen.getByLabelText(/usual reading/), { target: { value: "#3a2a8a" } });
    expect(applied("--good")).toBe("#3A2A8A");
    expect(screen.getByText(/Labels on Settled are hard to read/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use a lighter shade" }));
    expect(contrast(FILL_INK, applied("--good"))).toBeGreaterThanOrEqual(4.5);
    expect(screen.queryByText(/Labels on Settled are hard to read/)).toBeNull();

    const hex = screen.getByRole("textbox", { name: "Needs a look, hex code" });
    fireEvent.change(hex, { target: { value: "e36" } });
    fireEvent.keyDown(hex, { key: "Enter" });
    expect(applied("--look")).toBe("#EE3366");

    fireEvent.click(screen.getByRole("button", { name: "Reset to Rig" }));
    expect(applied("--good")).toBe(defaultPalette.colors.good);
    expect(applied("--look")).toBe(defaultPalette.colors.look);
  });

  it("keeps the dark color, page, corners and density under More appearance options", async () => {
    render(<RigApp client={new DemoClient()} />);
    await openSettings();
    expect(screen.queryByRole("group", { name: "Dark color" })).toBeNull();
    const more = screen.getByRole("button", { name: /^More appearance options/ });
    expect(more.textContent).toMatch(/Graphite menu, neutral page, soft corners, comfortable spacing/);
    fireEvent.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    for (const name of ["Dark color", "Page", "Corners", "Density"]) expect(screen.getByRole("group", { name })).toBeTruthy();
  });

  it("changes the dark color, page, corners, density, text size and motion, and resets them all", async () => {
    render(<RigApp client={new DemoClient()} />);
    await openSettings();
    fireEvent.click(screen.getByRole("button", { name: /^More appearance options/ }));
    fireEvent.click(within(screen.getByRole("group", { name: "Dark color" })).getByRole("button", { name: "Ink" }));
    fireEvent.click(within(screen.getByRole("group", { name: "Page" })).getByRole("button", { name: "Mist" }));
    fireEvent.click(within(screen.getByRole("group", { name: "Corners" })).getByRole("button", { name: "Square" }));
    fireEvent.click(within(screen.getByRole("group", { name: "Density" })).getByRole("button", { name: "Compact" }));
    fireEvent.click(within(screen.getByRole("group", { name: "Text size" })).getByRole("button", { name: "Largest" }));
    fireEvent.click(within(screen.getByRole("group", { name: "Motion" })).getByRole("button", { name: "Reduce" }));
    const root = document.documentElement;
    expect(applied("--graphite")).toBe(chromes.find((c) => c.id === "ink")!.graphite);
    expect(applied("--ground")).toBe(pageTones.find((p) => p.id === "mist")!.ground);
    expect([applied("--r"), applied("--r-sm"), applied("--gap"), applied("--fs")]).toEqual(["4px", "3px", "8px", "12px"]);
    expect(root.dataset.text).toBe("larger");
    expect(root.dataset.motion).toBe("reduce");

    fireEvent.click(screen.getByRole("button", { name: "Reset appearance" }));
    expect(applied("--graphite")).toBe("#1C1B19");
    expect(applied("--r")).toBe("10px");
    expect(root.dataset.text).toBeUndefined();
    expect(root.dataset.motion).toBeUndefined();
    expect(screen.getByText("Appearance is back to how Rig ships.")).toBeTruthy();
  });

  it("turns every screen dark at once, keeps text readable on it, and remembers it after the app reopens", async () => {
    const { unmount } = render(<RigApp client={new DemoClient()} />);
    await openSettings();
    fireEvent.click(theme().getByRole("button", { name: "Dark" }));
    const root = document.documentElement, cool = pageTones[0].dark;
    expect(root.dataset.theme).toBe("dark");
    expect([applied("--ground"), applied("--surface"), applied("--bg")]).toEqual([cool.ground, cool.surface, cool.bg]);
    for (const token of ["--good-text", "--look-text"]) expect(contrast(applied(token), applied("--surface")), token).toBeGreaterThanOrEqual(4.5);
    expect(JSON.parse(localStorage.getItem("rig.appearance.v1")!).theme).toBe("dark");

    // The page tone tints the dark theme too.
    fireEvent.click(screen.getByRole("button", { name: /^More appearance options/ }));
    fireEvent.click(within(screen.getByRole("group", { name: "Page" })).getByRole("button", { name: "Mist" }));
    expect(applied("--ground")).toBe(pageTones.find((p) => p.id === "mist")!.dark.ground);

    unmount();
    root.removeAttribute("style"); delete root.dataset.theme;
    render(<RigApp client={new DemoClient()} />);
    expect(root.dataset.theme).toBe("dark");
    await openSettings();
    expect(theme().getByRole("button", { name: "Dark" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Reset appearance" }));
    expect(root.dataset.theme).toBe("light");
    expect(applied("--surface")).toBe("#FFFFFF");
  });

  it("reads an appearance saved before there was a theme as light", () => {
    expect(parseAppearance(JSON.stringify({ palette: "sage", corners: "square" })).theme).toBe("light");
    expect(parseAppearance(JSON.stringify({ theme: "sepia" })).theme).toBe("light");
    expect(themes.map((t) => t.id)).toEqual(["light", "dark", "system"]);
  });

  it("follows the system's light or dark when asked to, and switches with it", async () => {
    const listeners = new Set<() => void>();
    const query = { matches: true, media: "(prefers-color-scheme: dark)", addEventListener: (_: string, f: () => void) => listeners.add(f), removeEventListener: (_: string, f: () => void) => listeners.delete(f) };
    const real = window.matchMedia;
    window.matchMedia = ((q: string) => (q.includes("prefers-color-scheme") ? query : { matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    try {
      render(<RigApp client={new DemoClient()} />);
      await openSettings();
      expect(document.documentElement.dataset.theme).toBe("light");
      fireEvent.click(theme().getByRole("button", { name: "Follow system" }));
      expect(document.documentElement.dataset.theme).toBe("dark");
      expect(applied("--surface")).toBe(pageTones[0].dark.surface);
      await act(async () => { query.matches = false; listeners.forEach((f) => f()); });
      expect(document.documentElement.dataset.theme).toBe("light");
      expect(applied("--surface")).toBe("#FFFFFF");
    } finally {
      query.matches = false;
      window.matchMedia = real;
    }
  });

  it("follows a change made in another window", async () => {
    render(<RigApp client={new DemoClient()} />);
    await openSettings();
    await act(async () => {
      localStorage.setItem("rig.appearance.v1", JSON.stringify({ palette: "quiet" }));
      window.dispatchEvent(new StorageEvent("storage", { key: "rig.appearance.v1" }));
    });
    expect(applied("--good")).toBe(palettes.find((p) => p.id === "quiet")!.colors.good);
  });

  it("falls back to the default look for a damaged saved value", async () => {
    localStorage.setItem("rig.appearance.v1", "{not json");
    render(<RigApp client={new DemoClient()} />);
    await openSettings();
    expect(applied("--good")).toBe(defaultPalette.colors.good);
  });

  it("opens a look saved in a palette that has gone (Brass, Sage, Cobalt) in the Rig palette, and keeps the rest of it", async () => {
    for (const gone of ["brass", "sage", "cobalt", "coral", "lilac", "butter", "nothing-like-it"]) {
      const read = parseAppearance(JSON.stringify({ palette: gone, theme: "dark", corners: "square", custom: { good: "#E6D3A3", look: "#D9804F", expected: "#A7A39B" } }));
      expect(read, gone).toMatchObject({ palette: "rig", theme: "dark", corners: "square" });
    }
    // Clear, Quiet and custom colors are still there, so they load as saved.
    expect(parseAppearance(JSON.stringify({ palette: "clear" })).palette).toBe("clear");
    expect(parseAppearance(JSON.stringify({ palette: "custom", custom: { good: "#E6D3A3", look: "#D9804F", expected: "#A7A39B" } }))).toMatchObject({ palette: "custom", custom: { good: "#E6D3A3" } });

    localStorage.setItem("rig.appearance.v1", JSON.stringify({ palette: "brass", custom: { good: "#E6D3A3", look: "#D9804F", expected: "#A7A39B" } }));
    render(<RigApp client={new DemoClient()} />);
    await openSettings();
    expect(applied("--good")).toBe(defaultPalette.colors.good);
    expect(screen.getByRole("button", { name: /^Rig/ }).getAttribute("aria-pressed")).toBe("true");
    // Nothing differs from how Rig ships, so there is nothing to reset.
    expect((screen.getByRole("button", { name: "Reset appearance" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
