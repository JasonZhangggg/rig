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

  // Rig's blue says "you can click this". A health ring, a chart's today and the fastest fan were drawn in it too, so
  // marks looked like buttons and buttons stood out less.
  it("keeps Rig's blue for what can be clicked", () => {
    const clickable = /btn|button|\.f-act|f-issue-go|tabs|aria-(selected|current|checked|pressed)|:checked|:hover|:focus|tog\b|radio|f-pin|spark|switch/;
    const marks = [];
    for (const file of cssFiles(stylesDir)) {
      if (file.endsWith("tokens.css")) continue;
      postcss.parse(readFileSync(file, "utf8")).walkDecls((d) => {
        if (!/var\(--accent\)/.test(d.value) || d.parent.type !== "rule") return;
        for (const sel of d.parent.selectors) if (!clickable.test(sel)) marks.push(`${sel} (${file.slice(stylesDir.length)})`);
      });
    }
    expect(marks).toEqual([]);
  });

  // In greyscale, the red dot of a finding that needs a look matched the grey dots of the ones only worth knowing.
  it("marks a finding that needs a look by shape as well as color", () => {
    const props = new Set();
    for (const file of cssFiles(stylesDir)) {
      postcss.parse(readFileSync(file, "utf8")).walkRules((rule) => {
        if (rule.selectors.includes(".f-todo-row:is(.warn, .bad) .f-todo-ico::before")) for (const d of rule.nodes) if (d.type === "decl") props.add(d.prop);
      });
    }
    expect([...props].filter((p) => !/color|background|fill/.test(p)).length).toBeGreaterThan(0);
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
    expect(all.get("body:has(.scrim) .toast")?.bottom).toBe("auto");
  });
});

