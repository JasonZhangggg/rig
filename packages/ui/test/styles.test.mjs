// The stylesheet carries no rules for markup the app never renders.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import selectorParser from "postcss-selector-parser";
import { describe, expect, it } from "vitest";
import { classesIn } from "../scripts/prune-theme.mjs";

const srcDir = join(dirname(fileURLToPath(import.meta.url)), "../src");
const stylesDir = join(srcDir, "styles/");
const cssFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? cssFiles(join(dir, e.name)) : e.name.endsWith(".css") ? [join(dir, e.name)] : []);

describe("stylesheet", () => {
  // The desktop app runs offline, so the typeface Rig names first has to ship inside it.
  it("ships the typeface it asks for", () => {
    const tokens = readFileSync(join(stylesDir, "tokens.css"), "utf8");
    const first = tokens.match(/--font:\s*"([^"]+)"/)[1];
    const imports = [...readFileSync(join(stylesDir, "index.css"), "utf8").matchAll(/@import "(@fontsource[^"]+)"/g)].map((m) => m[1]);
    const families = imports.map((i) => {
      const pkg = i.split("/").slice(0, 2).join("/");
      const css = readFileSync(join(srcDir, "../node_modules", i.endsWith(".css") ? i : `${pkg}/index.css`), "utf8");
      return css.match(/font-family:\s*'([^']+)'/)[1];
    });
    expect(families).toContain(first);
  });

  // Text comes in three sizes (tokens.css). What stands out does it by weight and color.
  it("has no text size of its own", () => {
    const sizes = [], tokens = join(stylesDir, "tokens.css");
    for (const file of cssFiles(stylesDir)) {
      postcss.parse(readFileSync(file, "utf8")).walkDecls(/^(?:font|font-size|--t-.+)$/, (d) => {
        if (!/^(?:inherit$|(?:italic |normal |semi-condensed |[\d]+ |var\(--w-n\) )*var\(--(?:fs|fs-lead|fs-mid|fs-big|t-[a-z-]+)\)(?:\/|$| !important| var\())/.test(d.value)) sizes.push(`${file.slice(stylesDir.length)}: ${d.parent.selector} { ${d.prop}: ${d.value} }`);
      });
    }
    expect(sizes).toEqual([]);
    expect(readFileSync(tokens, "utf8").match(/--fs(?:-\w+)?: \d+px/g)).toEqual(["--fs: 13px", "--fs-lead: 15px", "--fs-mid: 18px", "--fs-big: 28px"]);
  });

  it("styles only classes that appear in the app's source", () => {
    const used = classesIn([srcDir]);
    const unused = new Set();
    for (const file of cssFiles(stylesDir)) {
      postcss.parse(readFileSync(file, "utf8")).walkRules((rule) => {
        if (rule.parent?.type === "atrule" && /keyframes$/i.test(rule.parent.name)) return;
        selectorParser((sel) => sel.walkClasses((c) => { if (!used.has(c.value)) unused.add(`${c.value} (${file.slice(stylesDir.length)})`); })).processSync(rule.selector);
      });
    }
    expect([...unused]).toEqual([]);
  });

  // Hovering a pressed button, like Exploded view while it's on, once painted the plain button's pale hover under its
  // white words, so they all but vanished.
  it("keeps a pressed button's look under the pointer, with words that read", () => {
    const hovers = [];
    let pressed = null;
    for (const file of cssFiles(stylesDir)) {
      postcss.parse(readFileSync(file, "utf8")).walkRules((rule) => {
        if (rule.selector === '.stage-tools .btn[aria-pressed="true"]') pressed = Object.fromEntries(rule.nodes.filter((d) => d.type === "decl").map((d) => [d.prop, d.value]));
        if (rule.parent?.type !== "atrule" || !/hover/.test(rule.parent.params)) return;
        for (const sel of rule.selectors) if (/^\.btn(\.ghost)?:/.test(sel) && sel.includes(":hover")) hovers.push(sel);
      });
    }
    expect(hovers.length).toBeGreaterThan(0);
    for (const sel of hovers) expect(sel, sel).toMatch(/:not\([^)]*\[aria-pressed="true"\]/);
    expect(pressed).toMatchObject({ background: "var(--sel)", color: "var(--text)" });
  });

  // At 390px My PC's tabs ran 2px past their row, so Safety showed cut off and the row slid sideways under a finger.
  it("fits My PC's tabs across a phone, and never lets a wide row widen the page", () => {
    const phone = {};
    for (const file of cssFiles(stylesDir)) {
      postcss.parse(readFileSync(file, "utf8")).walkRules((rule) => {
        if (rule.parent?.type !== "atrule" || !/max-width:\s*760px/.test(rule.parent.params)) return;
        for (const sel of rule.selectors) { phone[sel] ??= {}; rule.walkDecls((d) => { phone[sel][d.prop] = d.value; }); }
      });
    }
    // Parts, Upgrades, Manuals and drivers and Safety measure 239px at 13px, and each tab has its padding on both sides.
    // The row has 346px, less 8px of room for focus rings and 15px for a scroll bar where Windows draws one.
    const gap = parseFloat(phone[".lg-views"]?.gap ?? "22");
    const pad = parseFloat((phone[".lg-views a"]?.padding ?? "0 10px").split(/\s+/)[1]);
    expect(239 + 8 * pad + 3 * gap).toBeLessThanOrEqual(346 - 8 - 15);
    expect(phone[".fp-frame"]?.["grid-template-columns"] ?? phone[".shell-fpanel.mini .fp-frame"]["grid-template-columns"]).toMatch(/^minmax\(0,\s*1fr\)$/);
  });

  // A row that scrolls sideways but is a pixel taller than itself (a tab's underline pulled down over the line)
  // gets a vertical scroll bar too, and Windows draws its arrows beside the tabs.
  it("lets tab rows scroll only sideways, with nothing hanging below them", () => {
    const rules = new Map();
    for (const file of cssFiles(stylesDir)) {
      postcss.parse(readFileSync(file, "utf8")).walkRules((rule) => {
        const decls = rules.get(rule.selector) ?? {};
        rule.walkDecls((d) => { decls[d.prop] = d.value; });
        rules.set(rule.selector, decls);
      });
    }
    for (const [row, item] of [[".tabs", ".tabs button"], [".lg-views", ".lg-views a"]]) {
      const r = rules.get(row);
      expect(r, row).toBeTruthy();
      const y = r["overflow-y"] ?? r.overflow?.split(/\s+/)[1] ?? r.overflow;
      expect(y, `${row} overflow-y`).toMatch(/hidden|clip/);
      expect(rules.get(item)?.["margin-bottom"] ?? "0", `${item} margin-bottom`).not.toMatch(/^-/);
    }
  });

  // On a phone the toast's Undo was 28 px tall and a startup switch 24 px, and the toast covered a sheet's buttons.
  it("gives a phone 44 px targets for Undo and switches, and keeps the toast off an open dialog's buttons", () => {
    const phone = new Map(), all = new Map();
    for (const file of cssFiles(stylesDir)) {
      postcss.parse(readFileSync(file, "utf8")).walkRules((rule) => {
        const decls = Object.fromEntries(rule.nodes.filter((d) => d.type === "decl").map((d) => [d.prop, d.value]));
        const atPhone = rule.parent?.type === "atrule" && /max-width:\s*760px/.test(rule.parent.params);
        for (const sel of rule.selectors) (atPhone ? phone : all).set(sel, { ...(atPhone ? phone : all).get(sel), ...decls });
      });
    }
    const px = (v) => parseFloat(v ?? "0");
    expect(px(phone.get(".toast .btn")?.height)).toBeGreaterThanOrEqual(44);
    expect(px(phone.get(".switch.set-toggle")?.["min-height"])).toBeGreaterThanOrEqual(44);
    expect(all.get("body:has(.scrim:not([data-closing])) .toast")?.bottom).toBe("auto");
  });
});

