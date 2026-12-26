// How layers come and go: a dialog's dim reaches the window's edge, dialogs and toasts fade out rather than vanish, a
// new toast comes in as a new card, icon-only controls name themselves on Rig's own card, and a row of tabs or
// choices slides one underline to the word picked.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import postcss from "postcss";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

// jsdom has no PointerEvent, so a pointer would carry no type; a mouse event with a pointer type stands in.
if (!("PointerEvent" in window)) {
  class PointerEvent extends MouseEvent {
    pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerType = init.pointerType ?? "mouse"; }
  }
  Object.assign(window, { PointerEvent });
}
// The underline is measured as rows change size, so it runs only where the browser can say so; jsdom can't.
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });

const { RigApp } = await import("../src/App");

const stylesDir = join(dirname(fileURLToPath(import.meta.url)), "../src/styles/");
const css = (file: string) => postcss.parse(readFileSync(join(stylesDir, file), "utf8"));
/** Each rule's declarations in one stylesheet, by selector, with the at-rule it sits in. */
function rules(file: string) {
  const out: { sel: string; at: string; decls: Record<string, string> }[] = [];
  css(file).walkRules((r) => {
    if (r.parent?.type === "atrule" && /keyframes$/.test((r.parent as postcss.AtRule).name)) return;
    const at = r.parent?.type === "atrule" ? (r.parent as postcss.AtRule).params : "";
    out.push({ sel: r.selector, at, decls: Object.fromEntries(r.nodes.filter((d) => d.type === "decl").map((d) => [(d as postcss.Declaration).prop, (d as postcss.Declaration).value])) });
  });
  return out;
}
const keyframes = (file: string, name: string) => {
  let found = "";
  css(file).walkAtRules(/keyframes$/, (a) => { if (a.params === name) found = a.toString(); });
  return found;
};

async function show(route: string, client = new DemoClient()) {
  location.hash = route;
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  return client;
}
const wait = (ms: number) => act(() => new Promise<void>((r) => { setTimeout(r, ms); }));

/**
 * A browser that animates: whatever a `[data-closing]` rule would animate runs until the test lets it end. jsdom
 * doesn't run animations, and with none a closing layer goes at once, as it does with motion turned off.
 */
function animating() {
  const ends: (() => void)[] = [];
  Object.defineProperty(Element.prototype, "getAnimations", {
    configurable: true,
    value(this: Element) {
      if (!this.hasAttribute("data-closing")) return [];
      let end!: () => void;
      const finished = new Promise<void>((r) => { end = r; });
      ends.push(end);
      return [{ effect: { getComputedTiming: () => ({ endTime: 140 }) }, finished }];
    },
  });
  return { end: () => act(async () => { ends.splice(0).forEach((e) => e()); await Promise.resolve(); }) };
}

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); delete (Element.prototype as { getAnimations?: unknown }).getAnimations; });

describe("A dialog's scrim", () => {
  // The scrim stopped at the scrollbar's gutter, so a strip down the window's right edge stayed bright.
  it("dims the scrollbar's strip at the window's edge too, and lets it go when the dialog closes", async () => {
    await show("changes");
    fireEvent.click(await screen.findByRole("button", { name: /^Review: / }));
    await screen.findByRole("dialog");
    expect(document.documentElement.hasAttribute("data-locked")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.documentElement.hasAttribute("data-locked")).toBe(false);
    // The page's own background takes the scrim's dim, light and dark, from the same amount.
    const base = rules("base.css");
    expect(base.find((r) => r.sel === ":root[data-locked]")?.decls.background).toBe("var(--scrim-ground)");
    const tokens = readFileSync(join(stylesDir, "tokens.css"), "utf8");
    expect(tokens).toMatch(/--scrim: rgb\(0 0 0 \/ var\(--scrim-a\)\)/);
    expect(tokens).toMatch(/--scrim-ground: color-mix\(in srgb, var\(--ground\) calc\(100% - var\(--scrim-a\)\), #000\)/);
  });
});

describe("Leaving", () => {
  // A dialog, the toast and the update card came in with motion and went in one frame.
  it("fades a dialog out as it closes, with the page usable at once", async () => {
    const motion = animating();
    await show("changes");
    const review = await screen.findByRole("button", { name: /^Review: / });
    fireEvent.click(review);
    await screen.findByRole("dialog");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Cancel" })); await Promise.resolve(); });
    // The dialog itself is gone for the keyboard and screen readers: only its picture stays, fading.
    expect(screen.queryByRole("dialog")).toBeNull();
    const ghost = document.querySelector<HTMLElement>(".scrim[data-closing]");
    expect(ghost).toBeTruthy();
    expect(ghost!.getAttribute("aria-hidden")).toBe("true");
    expect(ghost!.inert).toBe(true);
    expect(ghost!.querySelector("[id]")).toBeNull();
    expect(document.activeElement).toBe(review);
    await motion.end();
    expect(document.querySelector(".scrim")).toBeNull();
  });

  it("closes Ctrl K at once, as it opens", async () => {
    animating();
    await show("overview");
    await act(async () => { fireEvent.keyDown(document, { key: "k", ctrlKey: true }); });
    expect(document.querySelector(".palette")).toBeTruthy();
    await act(async () => { fireEvent.keyDown(document.activeElement!, { key: "Escape" }); await Promise.resolve(); });
    expect(document.querySelector(".palette, .palette-scrim, [data-closing]")).toBeNull();
  });

  it("goes at once when nothing animates it, as with motion turned off", async () => {
    await show("changes");
    fireEvent.click(await screen.findByRole("button", { name: /^Review: / }));
    await screen.findByRole("dialog");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Cancel" })); await Promise.resolve(); });
    expect(document.querySelector(".scrim")).toBeNull();
  });

  // A second toast took over the first one's card, so its words changed in place with no sign anything new came.
  it("brings a new toast in as a new card while the last one fades out", async () => {
    const motion = animating();
    await show("changes");
    fireEvent.click(await screen.findByRole("button", { name: /^Review: / }));
    fireEvent.click(await screen.findByRole("button", { name: /^Apply/ }));
    const first = (await screen.findByText("Done: Set LG 27GP850 to 165 Hz.", {}, { timeout: 3000 })).closest(".toast")!;
    await motion.end();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    const second = (await screen.findByText(/^Undid “.+”\./, {}, { timeout: 3000 })).closest(".toast")!;
    expect(second).not.toBe(first);
    expect(second.hasAttribute("data-closing")).toBe(false);
    const leaving = document.querySelector(".toast[data-closing]");
    expect(leaving?.textContent).toContain("Done: Set LG 27GP850 to 165 Hz.");
    expect(leaving?.getAttribute("aria-hidden")).toBe("true");
    await motion.end();
    expect(document.querySelectorAll(".toast")).toHaveLength(1);
  });

  it("animates out only what it brings in, faster than it came, and only fades with less motion", () => {
    const c = rules("components.css");
    const anim = (sel: string, at = "") => c.find((r) => r.sel === sel && r.at === at)?.decls.animation ?? c.find((r) => r.sel === sel && r.at === at)?.decls["animation-name"];
    // In 200ms, out in 150ms.
    expect(anim(":is(.scrim, .mv-scrim)[data-closing]")).toMatch(/^fade-out 150ms/);
    expect(anim(":is(.scrim, .mv-scrim)[data-closing] > *")).toMatch(/^sheet-out 150ms/);
    expect(anim(".toast[data-closing]")).toMatch(/^drop-out 150ms/);
    expect(anim(".update-notice[data-closing]")).toMatch(/^drop-out 150ms/);
    expect(keyframes("components.css", "fade-out")).not.toMatch(/scale|translate/);
    const calm = c.filter((r) => r.at === "(prefers-reduced-motion: reduce)" && r.sel.includes("[data-closing]"));
    expect(calm.map((r) => r.decls.animation ?? r.decls["animation-name"])).toEqual(["none", "fade-out"]);
  });

  // With a dialog open the toast jumped from the bottom of the window to the top in one frame.
  it("fades the toast in at the top as a dialog opens, and doesn't hold it there while one only fades out", () => {
    const c = rules("components.css");
    expect(c.find((r) => r.sel === "body:has(.scrim:not([data-closing])) .toast")?.decls).toMatchObject({ bottom: "auto" });
    expect(c.find((r) => r.sel === "body:has(.scrim:not([data-closing])) .toast:not([data-closing])")?.decls["animation-name"]).toBe("toast-at-top");
    expect(c.find((r) => r.sel === ".toast:not([data-closing])")?.decls.animation).toMatch(/^toast-at 160ms/);
    expect(keyframes("components.css", "toast-at-top")).not.toMatch(/scale|translate/);
  });
});

describe("An icon's name", () => {
  // Collapsed to icons, the sidebar named its rows only with the browser's own tooltip, slow and unstyled.
  it("shows on Rig's own card beside a collapsed sidebar's row, soon after the pointer rests there", async () => {
    localStorage.setItem("rig.sideMini", "1");
    await show("overview");
    const nav = document.querySelector(".fp-side")!;
    expect(nav.querySelectorAll("[title]")).toHaveLength(0);
    const pc = screen.getByRole("link", { name: "My PC" });
    fireEvent.pointerEnter(pc, { pointerType: "mouse" });
    expect(document.querySelector(".tip.hint")).toBeNull();
    await wait(450);
    const card = document.querySelector(".tip.hint");
    expect(card?.textContent).toBe("My PC");
    expect(card?.getAttribute("aria-hidden")).toBe("true");
    // The next row along shows its name at once, with no fade.
    fireEvent.pointerLeave(pc, { pointerType: "mouse" });
    fireEvent.pointerEnter(screen.getByRole("link", { name: "Performance" }), { pointerType: "mouse" });
    expect(document.querySelector(".tip.hint")?.textContent).toBe("Performance");
    expect(document.querySelector(".tip.hint")?.hasAttribute("data-instant")).toBe(true);
    // A press hides it.
    fireEvent.pointerDown(screen.getByRole("link", { name: "Performance" }), { pointerType: "mouse" });
    expect(document.querySelector(".tip.hint")).toBeNull();
  });

  it("shows at once for the keyboard", async () => {
    localStorage.setItem("rig.sideMini", "1");
    await show("overview");
    act(() => { screen.getByRole("button", { name: "Search or ask" }).focus(); });
    expect(document.querySelector(".tip.hint")?.textContent).toBe("Search or ask");
  });

  it("names a three-dots button the same way, and steps aside while its menu is open", async () => {
    await show("manuals");
    const more = await screen.findByRole("button", { name: /^More for the / }, { timeout: 3000 });
    expect(more.hasAttribute("title")).toBe(false);
    fireEvent.pointerEnter(more, { pointerType: "mouse" });
    await wait(450);
    expect(document.querySelector(".tip.hint")?.textContent).toBe(more.getAttribute("aria-label"));
    act(() => { more.focus(); });
    fireEvent.keyDown(more, { key: "Enter" });
    fireEvent.click(more, { detail: 0 });
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(document.querySelector(".tip.hint")).toBeNull();
  });

  it("fades the hover card in as it first shows", () => {
    const c = rules("components.css");
    expect(c.filter((r) => r.sel === ".tip").map((r) => r.decls.animation).find(Boolean)).toMatch(/^tip-in 100ms/);
    expect(c.find((r) => r.sel === ".tip[data-instant]")?.decls.animation).toBe("none");
    expect(keyframes("components.css", "tip-in")).not.toMatch(/scale|translate/);
  });
});

describe("The picked word's underline", () => {
  /** Lays a row's words out side by side, 60px apart, as a browser would; jsdom lays nothing out. */
  function layOut() {
    const at = (el: HTMLElement) => (el.parentElement ? Array.from(el.parentElement.children).indexOf(el) : 0);
    vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (this: HTMLElement) { return at(this) * 60; });
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(() => 48);
  }
  const frame = () => act(() => new Promise<void>((r) => { requestAnimationFrame(() => r()); }));

  // The picked word's line blinked from word to word while its colour faded, so the two never moved together.
  it("slides one line under a row of choices to the word clicked, and moves it at once for the keys", async () => {
    layOut();
    await show("settings");
    const larger = await screen.findByRole("button", { name: "Larger" });
    const row = larger.closest<HTMLElement>(".seg")!;
    await frame();
    // Drawn under the picked word from the start, with no slide.
    const picked = row.querySelector<HTMLElement>('[aria-pressed="true"]')!;
    expect(row.style.getPropertyValue("--ink-x")).toBe(String(Array.from(row.children).indexOf(picked) * 60));
    expect(row.dataset.ink).toBe("on");
    fireEvent.pointerDown(larger, { pointerType: "mouse" });
    await act(async () => { fireEvent.click(larger); });
    expect(row.style.getPropertyValue("--ink-x")).toBe(String(Array.from(row.children).indexOf(larger) * 60));
    expect(row.dataset.ink).toBe("on");
    // From the keyboard it's simply there.
    const largest = screen.getByRole("button", { name: "Largest" });
    fireEvent.keyDown(largest, { key: "Enter" });
    await act(async () => { fireEvent.click(largest); });
    expect(row.style.getPropertyValue("--ink-x")).toBe(String(Array.from(row.children).indexOf(largest) * 60));
    expect(row.dataset.ink).toBe("");
  });

  it("draws the line only once it is measured, and hides each word's own line then", () => {
    const c = rules("components.css");
    expect(c.find((r) => r.sel === ":is(.tabs, .seg, .lg-views)[data-ink]::after")?.decls.transform).toMatch(/translate\(.*var\(--ink-x\).*\) scaleX\(.*var\(--ink-w\)/);
    expect(c.find((r) => r.sel === ':is(.tabs, .seg, .lg-views)[data-ink="on"]::after')?.decls.transition).toBe("transform 220ms var(--ease-drawer)");
    expect(c.find((r) => r.sel === ".seg[data-ink] button::after")?.decls.content).toBe("none");
    expect(c.find((r) => r.sel === '.tabs[data-ink] button[aria-selected="true"]')?.decls["border-bottom-color"]).toBe("transparent");
    expect(c.find((r) => r.sel === '.lg-views[data-ink] a[aria-current="page"]')?.decls["box-shadow"]).toBe("none");
    expect(c.find((r) => r.at === "(prefers-reduced-motion: reduce)" && r.sel === ":is(.tabs, .seg, .lg-views)[data-ink]::after")?.decls.transition).toBe("none");
  });
});

describe("Scrollbars", () => {
  // Windows' own grey scrollbars, arrows and all, sat beside Rig's ink greys, wide even inside a small dialog.
  it("are drawn in the ink's grey on a clear track, and thin inside dialogs, menus and lists", () => {
    const base = rules("base.css");
    expect(base.find((r) => r.decls["scrollbar-color"])?.decls["scrollbar-color"]).toBe("color-mix(in srgb, var(--text) 30%, transparent) transparent");
    expect(base.find((r) => r.decls["scrollbar-width"])?.sel).toBe(":is(.sheet, .pal-body, .sh-menu, .su-list)");
  });
});

describe("A switch", () => {
  // Pressing a switch gave nothing back until it let go and flipped.
  it("stretches its knob while held, and keeps it inside the track when on", () => {
    const pc = rules("pages/pc.css");
    expect(pc.find((r) => r.sel === '.switch:not(:disabled, [aria-disabled="true"]):active i::after')?.decls.width).toBe("22px");
    expect(pc.find((r) => r.sel === '.switch[aria-checked="true"]:not(:disabled, [aria-disabled="true"]):active i::after')?.decls.transform).toBe("translateX(12px)");
  });
});
