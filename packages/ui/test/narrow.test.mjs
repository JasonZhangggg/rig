// Small windows and narrow Home tiles, read from the stylesheet as the browser applies it: nothing is wider than the box
// it sits in, and the PC page's 3D view moves its sentence out of the way once it numbers its parts.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const stylesDir = join(dirname(fileURLToPath(import.meta.url)), "../src/styles/");
const cssFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? cssFiles(join(dir, e.name)) : e.name.endsWith(".css") ? [join(dir, e.name)] : []);
const sheets = cssFiles(stylesDir).map((f) => ({ file: f.slice(stylesDir.length), root: postcss.parse(readFileSync(f, "utf8")) }));

describe("narrow boxes", () => {
  // A grid of cards at least 220px wide ran past a 3-column tile and cut its cards off at the edge.
  it("lets every wrapping grid's cards shrink to the box they sit in", () => {
    const fixed = [];
    for (const { file, root } of sheets) root.walkDecls("grid-template-columns", (d) => {
      if (/repeat\(\s*auto-(fit|fill)\s*,\s*minmax\(\s*[\d.]+(px|rem|em)/.test(d.value)) fixed.push(`${file}: ${d.parent.selector}`);
    });
    expect(fixed).toEqual([]);
  });

  // In a narrow window the 3D view's numbered list of parts and the issue card over it sat on top of each other.
  it("moves the PC page's issue sentence over the parts list once the 3D view numbers its parts", () => {
    const rules = [];
    for (const { root } of sheets) root.walkRules((r) => {
      if (r.selector.includes('.callouts[data-mode="numbers"]')) r.walkDecls("display", (d) => rules.push(`${r.selector} { display: ${d.value} }`));
    });
    expect(rules).toContain('.pc-view:has(.callouts[data-mode="numbers"]) .stage-card .f-issue { display: none }');
    expect(rules).toContain('.pc-view:has(.callouts[data-mode="numbers"]) .parts-lead { display: flex }');
  });

  // A question that wrapped to three lines in a narrow Ask Rig tile was held to 56px and ran into the next one.
  it("never holds an Ask Rig question shorter than its words", () => {
    const capped = [];
    for (const { root } of sheets) root.walkRules((r) => {
      if (r.selectors.some((s) => /\.f-asks-list button$/.test(s))) r.walkDecls(/^(max-height|height)$/, (d) => capped.push(`${r.selector} { ${d.prop}: ${d.value} }`));
    });
    expect(capped).toEqual([]);
  });

  // In a tile two columns wide, titles ran off the edge as "Temperatures tl" and "Things to look a".
  it("lets a card's title and its counts wrap rather than run off the tile", () => {
    const held = [];
    for (const { root } of sheets) root.walkRules((r) => {
      if (r.selectors.some((s) => /(\.pl-head h2|\.f-todo-head h2|\.f-asks h2|^\.f-count)$/.test(s))) r.walkDecls("white-space", (d) => { if (d.value === "nowrap") held.push(r.selector); });
    });
    expect(held).toEqual([]);
  });
});
