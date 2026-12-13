// Appearance: light, dark or the system's theme, one family of colors that keeps
// text readable, a set for color blindness, the chrome, page, corners, density,
// text size and motion, applied at once on every screen and remembered on this device.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import postcss, { type Rule } from "postcss";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HistoryPoint } from "@rig/core";
import { DemoClient } from "@rig/core/demo";
import {
  chromes, colorSets, contrast, defaultAppearance, DISTINCT, hueNames, huesOf, leastDifference, luminance, pageTones, parseAppearance, statusOf, themes, tokensOf,
} from "../src/appearance";
import { IN_USE } from "../src/boardScene";
import { sceneThemeFor } from "../src/themes";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { LineChart } = await import("../src/chart");

const styles = join(dirname(fileURLToPath(import.meta.url)), "../src/styles/");
const tokensCss = readFileSync(join(styles, "tokens.css"), "utf8");
const darkCss = tokensCss.slice(tokensCss.indexOf(':root[data-theme="dark"]'));
const shipped = (name: string, css = tokensCss) => css.match(new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`))?.[1];
const shippedDark = (name: string) => shipped(name, darkCss);
const applied = (name: string) => document.documentElement.style.getPropertyValue(name);

/** The custom properties one rule of tokens.css sets. */
function declared(selector: string) {
  const out: Record<string, string> = {};
  postcss.parse(tokensCss).walkRules((r) => { if (r.selector === selector && r.parent?.type === "root") r.walkDecls((d) => { out[d.prop] = d.value; }); });
  return out;
}
const lightTokens = declared(":root");
const themeTokens = { light: lightTokens, dark: { ...lightTokens, ...declared(':root[data-theme="dark"]') } };
/** A token as it reaches the screen before the app starts: its var() chain followed to a hex value, or the var() it
 *  ends on when that chain leaves the tokens. */
function resolved(name: string, theme: "light" | "dark") {
  const t = themeTokens[theme];
  let v = t[name];
  for (let m = v?.match(/^var\((--[\w-]+)\)$/); m && t[m[1]]; m = v.match(/^var\((--[\w-]+)\)$/)) v = t[m[1]];
  return v;
}
/** What a stylesheet's last plain rule for a selector sets a property to, as the page would apply it. */
function ruled(file: string, selector: string, prop: string) {
  let v: string | undefined;
  postcss.parse(readFileSync(join(styles, file), "utf8")).walkDecls(prop, (d) => {
    const rule = d.parent as Rule;
    if (rule.type === "rule" && rule.parent?.type === "root" && rule.selectors.includes(selector)) v = d.value;
  });
  return v;
}

/** A grey: no channel more than a few steps from the others. */
const isGrey = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return Math.max(r, g, b) - Math.min(r, g, b) <= 8; };

describe("contrast helper", () => {
  it("measures WCAG contrast", () => {
    expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#777777")).toBe(1);
    expect(contrast("#767676", "#FFFFFF")).toBeCloseTo(4.54, 2);
  });

});

describe("Rig's colors", () => {
  const looks = colorSets.flatMap((set) => (["light", "dark"] as const).flatMap((theme) => pageTones.map((page) => ({ ...defaultAppearance, colors: set.id, theme, page: page.id }))));
  const groundsOf = (a: (typeof looks)[number]) => { const p = pageTones.find((x) => x.id === a.page)!; const g = a.theme === "dark" ? p.dark : p; return [g.surface, g.bg, g.band, g.ground]; };

  it("ships in the stylesheet exactly as the app sets them, light and dark, so the window starts in the right colors", () => {
    for (const theme of ["light", "dark"] as const) {
      const t = tokensOf({ ...defaultAppearance, theme });
      const css = (name: string) => (theme === "dark" ? shippedDark(name) : shipped(name));
      for (const h of hueNames) {
        expect(css(`--h-${h}`), `${h} ${theme}`).toBe(t[`--h-${h}`]);
        expect(css(`--h-${h}-text`), `${h} text ${theme}`).toBe(t[`--h-${h}-text`]);
      }
      for (const token of ["--good", "--good-text", "--look", "--look-text", "--red", "--red-text", "--ground", "--band", "--bg", "--surface"]) expect(css(token), `${token} ${theme}`).toBe(t[token]);
    }
    expect(shipped("--graphite")).toBe(chromes[0].graphite);
    expect(shipped("--graphite-2")).toBe(chromes[0].raised);
  });

  it("keeps words in every color readable, and every mark visible, on every page tone in both themes and both sets", () => {
    for (const a of looks) {
      const hues = huesOf(a), [surface, bg] = groundsOf(a), where = `${a.colors}, ${a.theme}, ${a.page}`;
      for (const h of hueNames) {
        for (const g of groundsOf(a)) expect(contrast(hues[h].text, g), `${h} text on ${g}, ${where}`).toBeGreaterThanOrEqual(4.5);
        for (const g of [surface, bg]) expect(contrast(hues[h].solid, g), `${h} mark on ${g}, ${where}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("gives running well, needs a look and a problem a color each", () => {
    for (const set of colorSets) {
      const s = statusOf({ ...defaultAppearance, colors: set.id });
      expect(new Set([s.good.solid, s.look.solid, s.problem.solid]).size, set.id).toBe(3);
    }
  });

  it("keeps the three statuses apart with color blindness in the set made for it", () => {
    for (const theme of ["light", "dark"] as const) {
      const s = statusOf({ ...defaultAppearance, colors: "apart", theme });
      expect(leastDifference(s.good.solid, s.look.solid), theme).toBeGreaterThanOrEqual(DISTINCT);
      expect(leastDifference(s.good.solid, s.problem.solid), theme).toBeGreaterThanOrEqual(DISTINCT);
      expect(leastDifference(s.look.solid, s.problem.solid), theme).toBeGreaterThanOrEqual(DISTINCT);
    }
  });

  it("keeps the dark theme's own text and buttons readable on every page tone", () => {
    for (const page of pageTones) {
      const { surface, bg, band, ground } = page.dark;
      for (const token of ["--text", "--text-2", "--text-3"]) {
        for (const g of [surface, bg, band, ground]) expect(contrast(shippedDark(token)!, g), `${token} on ${page.id}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(shippedDark("--primary-text")!, shippedDark("--primary")!)).toBeGreaterThanOrEqual(7);
    }
  });
});

describe("the 3D PC", () => {
  it("is a rendered PC in both themes: on the page with no turntable and no glow, a light inside, and outlines that show on its case", () => {
    for (const theme of ["light", "dark"] as const) {
      for (const page of pageTones) {
        const t = sceneThemeFor({ ...defaultAppearance, theme, page: page.id });
        expect(t.bg, theme).toBe(theme === "dark" ? page.dark.surface : page.surface);
        expect(t.glow ?? 0, theme).toBe(0);
        expect(t.interior, theme).toBeGreaterThan(0);
        expect(t.pedestal, theme).toBeFalsy();
        // Shaded like real metal and plastic, not drawn in flat ink with black outlines, which read as a cartoon.
        expect(t.finish, theme).toBe("real");
        // The case stands off the dark parts inside it, and its outline off the case.
        expect(contrast(t.caseColor, t.board), `${theme} ${page.id}`).toBeGreaterThanOrEqual(1.5);
        expect(contrast(t.edge!, t.caseColor), `${theme} ${page.id}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  // Heat ran to the problem red, so a part near its limit read as a fault. It now runs from fine to worth a look.
  it("takes heat from the status colors and keeps its own light brass", () => {
    const t = sceneThemeFor(defaultAppearance), s = statusOf(defaultAppearance);
    expect(t.heatCool).toBe(s.good.solid);
    expect([t.heatWarm, t.heatHot]).not.toContain(s.problem.solid);
    expect(luminance(t.accent!)).toBeGreaterThan(0.4);
  });
});

// Each colour meant two or three things: one red was "needs a look", "ran hot" and a limit, a second red a problem, and
// the two read as one; a game took the processor's blue, and the game that ran hot took memory's teal, so it read as
// fine. Now status has its own colours, readings are greys, and Rig's blue is the one highlight in each chart.
describe("one colour, one meaning", () => {
  const both = ["light", "dark"] as const;

  it("draws worth a look and a problem in two colours anyone can tell apart, in light and dark", () => {
    for (const theme of both) {
      const s = statusOf({ ...defaultAppearance, theme });
      expect(leastDifference(s.look.solid, s.problem.solid), theme).toBeGreaterThanOrEqual(15);
      expect(resolved("--look", theme), theme).toBe(s.look.solid);
      expect(resolved("--red", theme), theme).toBe(s.problem.solid);
    }
  });

  // Ran hot shared the worth-a-look amber, which read as brown next to the charts' greys. Heat is its own orange now,
  // on every Home chart and the 3D PC, except in the set for color blindness, which keeps orange out.
  it("draws running hot, a limit and the 3D view's hottest heat in heat's own orange, so red only means a problem", () => {
    for (const theme of both) {
      const hot = resolved("--hot", theme);
      expect(hot, theme).not.toBe(resolved("--look", theme));
      expect(hot, theme).not.toBe(resolved("--red", theme));
      expect(contrast(resolved("--hot-text", theme), resolved("--surface", theme)), theme).toBeGreaterThanOrEqual(4.5);
      expect(ruled("pages/partbypart.css", ".pbp-zone", "background"), theme).toBe("var(--hot)");
      expect(ruled("components.css", ".warm-mark", "color"), theme).toBe("var(--hot)");
      const s = statusOf({ ...defaultAppearance, theme }), heat = sceneThemeFor({ ...defaultAppearance, theme });
      expect(s.hot.solid, theme).toBe(hot);
      expect([heat.heatCool, heat.heatHot], theme).toEqual([s.good.solid, s.hot.solid]);
      const apart = statusOf({ ...defaultAppearance, theme, colors: "apart" });
      expect(apart.hot, theme).toEqual(apart.look);
    }
  });

  // The processor and the graphics card were indigo and violet, so Last hour and a game's chart were louder than every
  // other chart. Then both were greys, and nothing in those charts said where to look. The graphics card, the lead
  // line, is the chart's one blue now, and the processor the quiet grey beside it.
  it("draws the graphics card in the chart's blue and the processor in a quiet grey, every other part in ink", () => {
    for (const theme of both) {
      const cpu = resolved("--p-cpu", theme), gpu = resolved("--p-gpu", theme);
      expect(gpu, theme).toBe(resolved("--accent", theme));
      expect(cpu, theme).toBe(resolved("--data-quiet", theme));
      expect(isGrey(cpu), theme).toBe(true);
      expect(leastDifference(cpu, gpu), theme).toBeGreaterThanOrEqual(15);
      for (const part of ["ram", "ssd", "fans", "psu", "board", "case"]) expect(resolved(`--p-${part}`, theme), `${part} ${theme}`).toBe(resolved("--data", theme));
    }
  });

  // Home's widgets can be set to a dark tile on a light page. A part set from the page's ink took its dark ink there,
  // near black on graphite.
  it("draws parts in a dark tile's own light greys and light blue", () => {
    // A var() set on the page is worked out there, so the tile has to set its own for them to take its greys.
    const own = declared(".tone-dark"), tile = { ...lightTokens, ...own };
    expect(own["--hi"]).toBe("var(--accent-on-dark)");
    expect(own["--now"]).toBe("var(--hi)");
    expect(own["--p-gpu"]).toBe("var(--hi)");
    expect(own["--p-cpu"]).toBe("var(--data-quiet)");
    for (const part of ["ram", "ssd", "fans", "psu", "board", "case"]) expect(own[`--p-${part}`], part).toBe("var(--data)");
    for (const t of ["--data", "--text"]) expect(contrast(tile[t], lightTokens["--graphite"]), t).toBeGreaterThanOrEqual(4.5);
  });

  it("names both parts on a chart they share, and keys each line in its own grey, the one part alone as the lead", () => {
    for (const [sel, prop] of [[".chart-line.cpu", "stroke"], [".chart-dot.cpu", "fill"], [".legend .lg-cpu", "background"]]) {
      expect(ruled("components.css", sel, prop), sel).toBe("var(--p-cpu)");
      expect(ruled("components.css", sel.replace("cpu", "gpu"), prop), sel).toBe("var(--p-gpu)");
    }
    const t0 = new Date(2026, 10, 18, 20, 0).getTime();
    const points: HistoryPoint[] = Array.from({ length: 5 }, (_, i) => ({ t: t0 + i * 6e4, cpu: 50 + i, gpu: 60 + i, busy: false }));
    render(<LineChart points={points} series={[{ key: "cpu", cls: "cpu" }, { key: "gpu", cls: "gpu" }]} label="Temperatures" />);
    fireEvent.keyDown(screen.getByRole("img", { name: "Temperatures" }), { key: "ArrowRight" });
    const keys = () => [...document.querySelectorAll<HTMLElement>(".tip .tip-key")].map((k) => k.style.background);
    expect(keys()).toEqual(["var(--p-cpu)", "var(--p-gpu)"]);
    cleanup();
    // A chart of the processor alone draws it as the lead line, and its key in the card matches the line.
    render(<LineChart points={points} series={[{ key: "cpu", cls: "gpu" }]} label="Processor" />);
    fireEvent.keyDown(screen.getByRole("img", { name: "Processor" }), { key: "ArrowRight" });
    expect(keys()).toEqual(["var(--p-gpu)"]);
    cleanup();
  });

  it("names a game's two lines in the key over its chart", async () => {
    location.hash = "games/cyberpunk-2077";
    render(<RigApp client={new DemoClient()} />);
    const chart = await screen.findByRole("region", { name: "Sessions chart" });
    const key = chart.querySelector(".legend")!;
    expect([...key.querySelectorAll("span")].map((s) => [s.querySelector("i")?.className, s.textContent])).toEqual([
      ["lg-cpu", "Processor"], ["lg-gpu", "Graphics card"], ["lg-limit", "Slows down"],
    ]);
    cleanup();
    location.hash = "";
  });

  it("names Last hour's two lines at their ends when its key is off", async () => {
    localStorage.setItem("rig.dashboard.v1:demo", JSON.stringify({
      v: 1, widgets: [{ id: "trend", kind: "trend", size: "l", hidden: false, opts: { legend: false } }],
    }));
    render(<RigApp client={new DemoClient()} />);
    await waitFor(() => expect(document.querySelectorAll(".f-trend-end")).toHaveLength(2));
    expect([...document.querySelectorAll(".f-trend-end")].map((e) => e.textContent).sort()).toEqual(["Graphics card", "Processor"]);
    expect(document.querySelector(".f-trend-key")).toBeNull();
    cleanup();
    localStorage.clear();
  });

  // The week's games were all greys, so Evenings had nothing to look at first. The most played is Rig's blue now, with
  // white words, and the rest stay greys under it.
  it("draws a week's most played game in blue with white words, and the rest in greys a step apart", () => {
    expect(ruled("pages/home.css", ".pl-games i.top", "color")).toBe("var(--game-a-ink)");
    for (const theme of both) {
      const surface = resolved("--surface", theme), games = ["b", "c", "more"].map((g) => resolved(`--game-${g}`, theme));
      expect(resolved("--game-a", theme), theme).toBe(resolved("--accent", "light"));
      expect(resolved("--game-a-ink", theme), theme).toBe("#FFFFFF");
      for (const g of games) expect(isGrey(g), `${g} ${theme}`).toBe(true);
      const depth = games.map((g) => contrast(g, surface));
      expect(depth[0], theme).toBeGreaterThan(depth[1]);
      expect(depth[1], theme).toBeGreaterThan(depth[2]);
      for (const g of ["a", "b", "c", "more"]) {
        expect(contrast(resolved(`--game-${g}`, theme), resolved(`--game-${g}-ink`, theme)), `${g} words ${theme}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  // Blue no longer means only "press this": it is also each chart's one highlight (test/chart-blue.test.tsx). Every
  // other mark on Home is a grey or a status colour, and no other hue creeps in.
  it("draws every mark on Home in a grey, a status colour or Rig's blue", () => {
    const sheets = ["pages/home.css", "pages/home-hero.css", "pages/partbypart.css"];
    const colourProp = /^(color|fill|stroke|background(-color)?|box-shadow|border(-[a-z]+)?-color|outline-color|--(s|st|hue)\b.*)$/;
    for (const theme of both) {
      const status = ["--good", "--good-text", "--look", "--look-text", "--hot", "--hot-text", "--red", "--red-text", "--fill-look"].map((t) => resolved(t, theme));
      const blue = [resolved("--accent", theme), resolved("--accent", "light"), resolved("--accent-on-dark", theme)];
      for (const file of sheets) {
        postcss.parse(readFileSync(join(styles, file), "utf8")).walkDecls((d) => {
          if (!colourProp.test(d.prop)) return;
          const selector = (d.parent as Rule).selector ?? "";
          for (const [, name] of d.value.matchAll(/var\((--[\w-]+)\)/g)) {
            const v = resolved(name, theme);
            if (!v || !/^#[0-9A-F]{6}$/i.test(v)) continue;
            const where = `${file} ${selector} { ${d.prop}: ${d.value} } ${theme}`;
            expect(isGrey(v) || status.includes(v) || blue.includes(v), where).toBe(true);
          }
        });
      }
    }
  });

  // The 3D PC's heat runs from green to heat's orange, but its key once ran on to red and said "red is near where it slows down".
  it("keys Home's Heat view from green to orange, as the PC is drawn, with no red", async () => {
    expect(ruled("pages/home-hero.css", ".f-heat-key i", "background")).toBe("linear-gradient(90deg, var(--good), var(--hot))");
    render(<RigApp client={new DemoClient()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Heat" }));
    expect(await screen.findByText("Green is cool for that part, orange is near where it slows down")).toBeTruthy();
    cleanup();
  });

  it("draws the quiet and faint series in two greys, each a step lighter than the lead ink", () => {
    for (const theme of both) {
      const surface = resolved("--surface", theme);
      const [lead, quiet, faint] = ["--data", "--data-quiet", "--data-faint"].map((t) => contrast(resolved(t, theme), surface));
      expect(lead, theme).toBeGreaterThan(quiet);
      expect(quiet, theme).toBeGreaterThan(faint);
    }
  });

  // The first pass left old names behind as aliases, so a page could still ask for "the processor's text colour" or a
  // middle ink, and the next change would bring them back. Every page now reads the final names.
  // A port or slot in use was a dark green, the colour of "fine", though in use is only a fact.
  it("fills a port in use in ink with white words, and frames it in grey on the 3D board", () => {
    expect(ruled("pages/board.css", ".part-page", "--in-use")).toBe("var(--fill-ink)");
    expect(ruled("pages/board.css", ".part-page", "--in-use-ink")).toBe("var(--on-fill)");
    expect(ruled("pages/board.css", ".bu-cell.is-used", "background")).toBe("var(--in-use)");
    for (const theme of both) {
      const fill = resolved("--fill-ink", theme);
      expect(isGrey(fill), theme).toBe(true);
      expect(resolved("--on-fill", theme), theme).toBe("#FFFFFF");
      expect(contrast(fill, "#FFFFFF"), theme).toBeGreaterThanOrEqual(4.5);
    }
    expect(IN_USE).toBe(shipped("--pin-used"));
    expect(isGrey(IN_USE)).toBe(true);
  });

  it("leaves no old colour names for a page to ask for", () => {
    const old = /--(ink-mid|data-2|p-[a-z]+-text)\b/;
    const files = readdirSync(styles, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".css"));
    for (const f of files) expect(readFileSync(join(styles, f), "utf8"), f).not.toMatch(old);
    expect(tokensCss).not.toMatch(/:has\(\.(chart-line|lg)-cpu\)/);
    expect(readFileSync(join(styles, "components.css"), "utf8")).not.toMatch(/:has\(\.(chart-line|lg)-cpu\)/);
  });

  it("marks now in blue on a part's heat line, its temperature range and part by part", () => {
    expect(ruled("lede.css", ".hl-dot i", "background")).toBe("var(--now)");
    expect(ruled("pages/temp-range.css", ".trange-mark", "background")).toBe("var(--now)");
    expect(ruled("pages/partbypart.css", ".pbp-dot", "background")).toBe("var(--now)");
    for (const theme of both) expect(resolved("--now", theme), theme).toBe(resolved("--accent", theme));
  });

  it("puts what you asked in Ask in a quiet grey box in the ink, not a black one", () => {
    expect(ruled("pages/chat.css", ".msg.you .bubble", "background")).toBe("var(--well)");
    expect(ruled("pages/chat.css", ".msg.you .bubble", "color")).toBe("var(--text)");
  });

  it("draws the lead line on Logs, the week's temperature and a drive's biggest share in the chart's blue", () => {
    expect(ruled("pages/logs.css", ".c-ink", "--c")).toBe("var(--hi)");
    expect(ruled("pages/story.css", ".ws-line", "stroke")).toBe("var(--hi)");
    // The week's games are when, not what to look at: a grey mark, and the heat past the limit is orange.
    expect(ruled("pages/story.css", ".ws-play-foot", "fill")).toBe("var(--data-quiet)");
    expect(ruled("pages/story.css", ".ws-line-hot", "stroke")).toBe("var(--hot)");
    expect(ruled("pages/drives.css", ".sm-step.s0", "background")).toBe("var(--hi)");
    for (const theme of both) expect(resolved("--hi", theme), theme).toBe(resolved("--accent", theme));
  });

  it("keeps the accent off info chips, and washes a manual's search hit in it as a selection", () => {
    expect(ruled("components.css", ".chip.info", "color")).toBe("var(--text-2)");
    expect(ruled("components.css", ".pal-badge.info", "color")).toBe("var(--text-2)");
    expect(ruled("pages/manuals.css", ".mn-snippet mark", "background")).toMatch(/var\(--accent\)/);
  });
});

/** Settings shows one section at a time: Appearance, from the Settings sidebar, with More options open. */
async function openSettings() {
  await act(async () => { location.hash = "settings"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
  const nav = await screen.findByRole("navigation", { name: "Settings sections" });
  fireEvent.click(within(nav).getByRole("button", { name: "Appearance" }));
  const theme = await screen.findByRole("group", { name: "Theme" });
  openMore();
  return theme;
}
/** Opens More options under Appearance, if it isn't open already. */
function openMore() {
  const more = screen.getByRole("button", { name: /^More options/ });
  if (more.getAttribute("aria-expanded") !== "true") fireEvent.click(more);
}

describe("Appearance in Settings", () => {
  beforeEach(() => {
    location.hash = ""; localStorage.clear(); document.documentElement.removeAttribute("style");
    for (const k of ["motion", "text", "theme"]) delete document.documentElement.dataset[k];
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  const theme = () => within(screen.getByRole("group", { name: "Theme" }));

  it("starts in Rig's colors with the shipped tokens, no palette to pick and nothing to reset", async () => {
    render(<RigApp client={new DemoClient()} />);
    await openSettings();
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(theme().getByRole("button", { name: "Light" }).getAttribute("aria-pressed")).toBe("true");
    expect(applied("--surface")).toBe("#FFFFFF");
    expect(applied("--good")).toBe(shipped("--good"));
    expect(applied("--look-text")).toBe(shipped("--look-text"));
    expect(applied("--graphite")).toBe("#0D0D0D");
    expect(applied("--r")).toBe("10px");
    // No palettes, no custom colors, and no key of colors with nothing to pick on it.
    expect(screen.queryByRole("group", { name: "Colors" })).toBeNull();
    expect(screen.queryByText(/Custom/)).toBeNull();
    expect(screen.getByRole("switch", { name: "Easier to tell apart" }).getAttribute("aria-checked")).toBe("false");
    expect((screen.getByRole("button", { name: "Reset appearance" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("switches to the colors that are easier to tell apart at once, everywhere, and remembers it after the app reopens", async () => {
    const { unmount } = render(<RigApp client={new DemoClient()} />);
    await openSettings();
    const before = applied("--good");
    fireEvent.click(screen.getByRole("switch", { name: "Easier to tell apart" }));
    const apart = statusOf({ ...defaultAppearance, colors: "apart" });
    expect(applied("--good")).toBe(apart.good.solid);
    expect(applied("--good")).not.toBe(before);
    expect(applied("--look")).toBe(apart.look.solid);
    expect(applied("--red")).toBe(apart.problem.solid);
    expect(contrast(applied("--good-text"), "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
    expect(JSON.parse(localStorage.getItem("rig.appearance.v1")!).colors).toBe("apart");

    unmount();
    document.documentElement.removeAttribute("style");
    render(<RigApp client={new DemoClient()} />);
    expect(applied("--good")).toBe(apart.good.solid);
    await openSettings();
    expect(screen.getByRole("switch", { name: "Easier to tell apart" }).getAttribute("aria-checked")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Reset appearance" }));
    expect(applied("--good")).toBe(before);
  });

  it("keeps the page, corners and density under More appearance options, with no color to pick for Rig's ink", async () => {
    render(<RigApp client={new DemoClient()} />);
    await openSettings();
    const more = screen.getByRole("button", { name: /^More options/ });
    fireEvent.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("group", { name: "Page" })).toBeNull();
    expect(more.textContent).toMatch(/Grey page, soft corners, comfortable spacing/);
    fireEvent.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    for (const name of ["Page", "Corners", "Density"]) expect(screen.getByRole("group", { name })).toBeTruthy();
    // No accent picker, and no half-drawn sample of badges and a health tile above the options.
    expect(screen.queryByRole("group", { name: "Dark color" })).toBeNull();
    const options = document.getElementById("look-more")!;
    expect(within(options).queryByText("Settled")).toBeNull();
    expect(within(options).queryByText("Health")).toBeNull();
  });

  it("folds More options shut, gone from the keyboard and screen readers at once, and off the page once folded", async () => {
    render(<RigApp client={new DemoClient()} />);
    await openSettings();
    const more = screen.getByRole("button", { name: /^More options/ });
    expect(more.getAttribute("aria-controls")).toBe("look-more");
    fireEvent.click(more);
    // Still drawn while it folds, but nothing in it can be reached.
    const folding = document.getElementById("look-more")!;
    expect(folding.hasAttribute("inert")).toBe(true);
    expect(screen.queryByRole("group", { name: "Corners" })).toBeNull();
    expect(more.hasAttribute("aria-controls")).toBe(false);
    await waitFor(() => expect(document.getElementById("look-more")).toBeNull());
    // Opened again, it's all there at once to the keyboard.
    fireEvent.click(more);
    expect(document.getElementById("look-more")!.hasAttribute("inert")).toBe(false);
    expect(screen.getByRole("group", { name: "Corners" })).toBeTruthy();
  });

  it("changes the page, corners, density, text size and motion, and resets them all", async () => {
    render(<RigApp client={new DemoClient()} />);
    await openSettings();
    openMore();
    fireEvent.click(within(screen.getByRole("group", { name: "Page" })).getByRole("button", { name: "Mist" }));
    fireEvent.click(within(screen.getByRole("group", { name: "Corners" })).getByRole("button", { name: "Square" }));
    fireEvent.click(within(screen.getByRole("group", { name: "Density" })).getByRole("button", { name: "Compact" }));
    fireEvent.click(within(screen.getByRole("group", { name: "Text size" })).getByRole("button", { name: "Largest" }));
    fireEvent.click(within(screen.getByRole("group", { name: "Motion" })).getByRole("button", { name: "Reduce" }));
    const root = document.documentElement;
    expect(applied("--ground")).toBe(pageTones.find((p) => p.id === "mist")!.ground);
    expect([applied("--r"), applied("--r-sm"), applied("--gap"), applied("--fs")]).toEqual(["4px", "3px", "8px", "12px"]);
    expect(root.dataset.text).toBe("larger");
    expect(root.dataset.motion).toBe("reduce");

    fireEvent.click(screen.getByRole("button", { name: "Reset appearance" }));
    expect(applied("--graphite")).toBe("#0D0D0D");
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
    openMore();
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
      localStorage.setItem("rig.appearance.v1", JSON.stringify({ colors: "apart" }));
      window.dispatchEvent(new StorageEvent("storage", { key: "rig.appearance.v1" }));
    });
    expect(applied("--good")).toBe(statusOf({ ...defaultAppearance, colors: "apart" }).good.solid);
  });

  it("falls back to the default look for a damaged saved value", async () => {
    localStorage.setItem("rig.appearance.v1", "{not json");
    render(<RigApp client={new DemoClient()} />);
    await openSettings();
    expect(applied("--good")).toBe(shipped("--good"));
  });

  it("opens a look saved when Rig had palettes: the palette and custom colors are ignored and the rest of it applies", async () => {
    for (const was of ["rig", "clear", "quiet", "custom", "brass", "sage", "nothing-like-it"]) {
      const read = parseAppearance(JSON.stringify({ palette: was, theme: "dark", corners: "square", page: "mist", custom: { good: "#E6D3A3", look: "#D9804F", expected: "#A7A39B" } }));
      expect(read, was).toEqual({ ...defaultAppearance, theme: "dark", corners: "square", page: "mist" });
      expect(read).not.toHaveProperty("palette");
      expect(read).not.toHaveProperty("custom");
    }

    localStorage.setItem("rig.appearance.v1", JSON.stringify({ palette: "custom", custom: { good: "#3A2A8A", look: "#EE3366", expected: "#A7A39B" }, corners: "square", theme: "dark" }));
    render(<RigApp client={new DemoClient()} />);
    await openSettings();
    // Rig's own colors, in the saved theme and corners.
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(applied("--good")).toBe(shippedDark("--good"));
    expect(applied("--look")).toBe(shippedDark("--look"));
    expect(applied("--r")).toBe("4px");
    expect(screen.getByRole("switch", { name: "Easier to tell apart" }).getAttribute("aria-checked")).toBe("false");

    // With only a palette saved, nothing differs from how Rig ships, so there is nothing to reset.
    cleanup();
    localStorage.setItem("rig.appearance.v1", JSON.stringify({ palette: "brass", custom: { good: "#E6D3A3", look: "#D9804F", expected: "#A7A39B" } }));
    render(<RigApp client={new DemoClient()} />);
    await openSettings();
    expect((screen.getByRole("button", { name: "Reset appearance" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
