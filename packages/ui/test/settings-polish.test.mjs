// Settings, sign-in and the account screens, read from the stylesheet as the browser applies it: layout and motion that
// jsdom can't draw.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const styles = join(dirname(fileURLToPath(import.meta.url)), "../src/styles");
const sheet = (file) => postcss.parse(readFileSync(join(styles, file), "utf8"));

/** The declarations for `sel` in `file`, later rules winning, for rules where `where` holds (outside @media by default). */
function rule(file, sel, where = (r) => r.parent?.type !== "atrule") {
  const out = {};
  sheet(file).walkRules((r) => { if (where(r) && r.selectors.includes(sel)) for (const d of r.nodes) if (d.type === "decl") out[d.prop] = d.value; });
  return out;
}
/** Inside an @media whose query matches `q`. */
const inMedia = (q) => (r) => r.parent?.type === "atrule" && r.parent.name === "media" && q.test(r.parent.params);

describe("Startup apps", () => {
  // On a phone the list scrolled inside a box of its own between the heading and the buttons: five rows showed, then
  // "Up to you 2" sat over the footnote with no rows under it, and nothing said there was more to scroll to.
  it("scrolls as one dialog, so no row hides in a box of its own", () => {
    const outside = rule("components.css", ".sheet.su-sheet");
    expect(outside.overflow).toBeUndefined();
    expect(outside.display).toBeUndefined();
    expect(rule("components.css", ".su-list").overflow).toBeUndefined();
    expect(rule("components.css", ".su-list", inMedia(/./)).overflow).toBeUndefined();
  });
});

describe("sign-in", () => {
  // The box sat in the middle of its column, so every row that came or went moved everything above it: "Create one"
  // lifted the title 50px under the pointer, and an error pushed it 35px the other way. Approving a PC did the same.
  it("starts the form at a fixed height, so a row that comes or goes never moves the title", () => {
    expect(rule("pages/signin.css", ".signin-form")["align-items"]).toBe("start");
    expect(rule("pages/signin.css", ".signin-box")["margin-top"]).toMatch(/clamp\(/);
    // On a phone it already starts right under the board's band.
    expect(rule("pages/signin.css", ".signin-box", inMedia(/max-width: 860px/))["margin-top"]).toBe("0");
  });
});

const ms = (v) => { const t = /(\d*\.?\d+)(ms|s)\b/.exec(v ?? ""); return t ? (t[2] === "s" ? +t[1] * 1000 : +t[1]) : NaN; };

describe("More options, and Best left on in Startup apps", () => {
  // 370px of settings landed in one frame and shoved the rest of the page down, while only the chevron moved.
  it("grow open and push what's below down, and fold shut a little faster", () => {
    const fold = rule("components.css", ".fold");
    expect(fold.transition).toMatch(/grid-template-rows/);
    const open = ms(fold.transition);
    expect(open).toBeGreaterThan(0);
    expect(open).toBeLessThanOrEqual(300);
    let from;
    sheet("components.css").walkAtRules("starting-style", (a) => a.walkRules((r) => { if (r.selector === ".fold") from = r.nodes.find((d) => d.prop === "grid-template-rows")?.value; }));
    expect(from).toBe("0fr");
    const closing = rule("components.css", ".fold[data-closing]");
    expect(closing["grid-template-rows"]).toBe("0fr");
    expect(ms(closing["transition-duration"])).toBeLessThan(open);
  });
});

/** Rules inside `@media (prefers-reduced-motion: no-preference)` in `file`, selector to declarations. */
function moving(file) {
  const out = new Map();
  sheet(file).walkAtRules("media", (a) => {
    if (!/prefers-reduced-motion:\s*no-preference/.test(a.params)) return;
    a.walkRules((r) => { out.set(r.selector, Object.fromEntries(r.nodes.filter((d) => d.type === "decl").map((d) => [d.prop, d.value]))); });
  });
  return out;
}
/** The properties a keyframes animates. */
function keyframes(file, name) {
  const props = new Set();
  sheet(file).walkAtRules(/keyframes$/, (a) => { if (a.params === name) a.walkDecls((d) => props.add(d.prop)); });
  return [...props].sort();
}

describe("Is it my PC or my internet?", () => {
  // The dialog grew from 193px to 313px when the answer landed, up and down at once since it sits in the middle, and
  // the answer's words and figures swapped in one frame.
  it("holds the room an answer takes while it checks, on a desktop", () => {
    const busy = rule("components.css", '.net-check[aria-busy="true"]', inMedia(/min-width/));
    expect(parseInt(busy["min-height"])).toBeGreaterThanOrEqual(300);
    expect(rule("components.css", '.net-check[aria-busy="true"] > .sheet-foot', inMedia(/min-width/))["margin-top"]).toBe("auto");
  });

  it("fades the answer in, figures one after another, and not under reduced motion", () => {
    const [sel, d] = [...moving("components.css")].find(([s]) => s.includes(".nc-swap")) ?? [];
    expect(sel).toMatch(/:root:not\(\[data-motion="reduce"\]\)/);
    expect(sel).toMatch(/\.nc-chain > li/);
    expect(d.animation).toMatch(/^nc-in /);
    expect(ms(d.animation)).toBeLessThanOrEqual(300);
    expect(keyframes("components.css", "nc-in")).toEqual(["opacity", "transform"]);
    expect(rule("components.css", ".nc-chain > li:nth-child(4)")["--nc-at"]).toBe("90ms");
  });
});

describe("the whole-window messages (loading, can't reach the server, no PCs yet)", () => {
  // The lead line was 13px grey, the size of the explanation under it, and the explanation the faintest text in Rig.
  it("lead in the ink over a readable explanation, and fit the phone's window", () => {
    expect(rule("shell.css", ".splash .splash-title").color).toBe("var(--text)");
    expect(rule("shell.css", ".splash .splash-title:has(+ .splash-detail)").font).toBe("var(--t-section)");
    const detail = rule("shell.css", ".splash .splash-detail");
    expect(detail.color).toBe("var(--text-2)");
    expect(detail["font-size"]).toBe("var(--fs)");
    expect(rule("shell.css", ".splash")["min-height"]).toBe("calc(100dvh / var(--z))");
  });

  it("bring a message's words in under a logo that holds still, and not under reduced motion", () => {
    const d = moving("shell.css").get(':root:not([data-motion="reduce"]) .splash:not(.splash-wait) > :not(.fp-logo)');
    expect(d?.animation).toMatch(/^splash-up 200ms/);
    expect(keyframes("shell.css", "splash-up")).toEqual(["opacity", "transform"]);
  });
});

describe("Your PCs", () => {
  // A row opens its PC, but a press on it showed nothing until the page changed.
  it("answers a press on a row at once, after the pointer's hover so it wins", () => {
    expect(rule("pages/web.css", ".pcl-row:active").background).toBe("var(--sel)");
    const order = [];
    sheet("pages/web.css").walkRules((r) => { if (r.selector === ".pcl-row:active" || r.selector === ".pcl-row:hover") order.push(r.selector); });
    expect(order.at(-1)).toBe(".pcl-row:active");
  });

  it("marks the PC switcher as the place you are while it's open", () => {
    expect(rule("shell.css", '.fp-brand-btn[aria-current="page"]').background).toBe("var(--sel)");
  });
});

describe("Your PCs' health rings", () => {
  it("fill once as the list opens, a row after another, and not under reduced motion", () => {
    const d = moving("pages/web.css").get(':root:not([data-motion="reduce"]) .pcl-health .vl');
    expect(d?.animation).toMatch(/^pcl-ring-in 400ms var\(--ease-out\) calc\(var\(--i, 0\) \* 40ms\)/);
    expect(rule("pages/web.css", '.pcl-health[data-level="off"] .vl').stroke).toBe("var(--data-quiet)");
    expect(rule("pages/web.css", '.pcl-health[data-level="look"] .vl').stroke).toBe("var(--look)");
  });
});

describe("sign-in's answers", () => {
  // An error and a PC's approved sign-in popped in with no transition.
  it("ease an error into place and settle an approval in, and not under reduced motion", () => {
    const m = moving("pages/signin.css");
    expect(m.get(':root:not([data-motion="reduce"]) .signin-box .callout')?.animation).toMatch(/^signin-in 180ms/);
    expect(m.get(':root:not([data-motion="reduce"]) .signin-box.signin-done')?.animation).toMatch(/^signin-land 220ms/);
    expect(keyframes("pages/signin.css", "signin-in")).toEqual(["opacity", "transform"]);
    expect(keyframes("pages/signin.css", "signin-land")).toEqual(["opacity", "transform"]);
  });
});

describe("the account menu", () => {
  // "Settings  Ctrl ," was grey words pushed against the menu's edge, while Search's Ctrl K beside it is a key chip.
  it("shows Settings' shortcut in the same key chip as Search's", () => {
    const keys = rule("components.css", ".sh-keys");
    const search = rule("shell.css", ".fp-search kbd");
    for (const p of ["height", "border-radius", "background", "font"]) expect(keys[p], p).toBe(search[p]);
    expect(keys.border).toMatch(/1px solid var\(--line\)/);
  });
});
