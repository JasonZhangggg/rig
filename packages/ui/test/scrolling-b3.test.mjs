// Scrolling on Upgrades, Manuals and Settings, read from the stylesheet as the browser applies it: the window is the one
// thing that scrolls a page, nothing sticks over what's being read, and nothing runs off the screen's edge.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const stylesDir = join(dirname(fileURLToPath(import.meta.url)), "../src/styles/");
const cssFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? cssFiles(join(dir, e.name)) : e.name.endsWith(".css") ? [join(dir, e.name)] : []);
const sheets = cssFiles(stylesDir).map((f) => postcss.parse(readFileSync(f, "utf8")));

/** Every declaration for a selector, in or out of @media, with the media it sits in. */
function decls(selector) {
  const out = [];
  for (const root of sheets) root.walkRules((rule) => {
    if (!rule.selectors.includes(selector)) return;
    const media = rule.parent?.type === "atrule" ? rule.parent.params : "";
    rule.walkDecls((d) => out.push({ media, prop: d.prop, value: d.value }));
  });
  return out;
}

describe("scrolling", () => {
  // A part's Manual tab kept its ask box stuck to the bottom of the window, over the manual's own outline.
  it("lets a part's ask box scroll with the page instead of sticking over the manual", () => {
    expect(decls(".mn-ask-bar").filter((d) => d.prop === "position" && d.value === "sticky")).toEqual([]);
  });

  // On a phone the kinds of part were a strip cut off at the screen's edge, scrolled sideways inside the page.
  it("wraps Upgrades' kinds of part on a phone instead of scrolling them sideways", () => {
    const phone = decls(".shop-rail").filter((d) => /max-width/.test(d.media));
    expect(phone.some((d) => d.prop === "flex-wrap" && d.value === "wrap")).toBe(true);
    expect(phone.some((d) => d.prop === "overflow-x")).toBe(false);
  });

  // A long dialog (Startup apps with many apps) scrolled its Review button out of sight under the list.
  it("keeps a dialog's buttons in sight while its list scrolls", () => {
    const foot = decls(".sheet-foot");
    expect(foot.some((d) => d.prop === "position" && d.value === "sticky")).toBe(true);
    expect(foot.some((d) => d.prop === "bottom" && d.value === "0")).toBe(true);
    expect(foot.some((d) => d.prop === "background")).toBe(true);
  });

  // The crawl at 390 measured Upgrades' "Review change" (the free change) as a 20px tap under a finger.
  it("gives the free change's Review link a 44px tap under a finger", () => {
    const coarse = decls(":root .shop-free .linkish").filter((d) => /pointer: coarse/.test(d.media));
    expect(coarse).toContainEqual({ media: "(pointer: coarse)", prop: "min-height", value: "44px" });
  });

  // The crawl at 390 measured the Manual tab's ask box and its send button at 42px under a finger.
  it("gives a part's ask box and its send button 44px under a finger", () => {
    const coarse = (sel) => decls(sel).filter((d) => /pointer: coarse/.test(d.media));
    expect(coarse(".mn-ask textarea")).toContainEqual({ media: "(pointer: coarse)", prop: "height", value: "44px" });
    expect(coarse(".mn-ask-send")).toContainEqual({ media: "(pointer: coarse)", prop: "height", value: "44px" });
    expect(coarse(".mn-ask-send")).toContainEqual({ media: "(pointer: coarse)", prop: "width", value: "44px" });
  });

  // Settings' section heads stuck under the bar and drifted out of line with their boxes on a long page.
  it("has no sticky heads in Settings", () => {
    for (const sel of [".set-top", ".set-section", ".set-head"]) expect(decls(sel).filter((d) => d.prop === "position")).toEqual([]);
  });
});
