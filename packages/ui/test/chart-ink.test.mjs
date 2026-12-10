// What the Logs charts draw in: dashes only for a limit, and red only where something ran hot.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const pages = join(dirname(fileURLToPath(import.meta.url)), "../src/styles/pages/");
/** Each rule's selector with the value it gives a property, for the rules that set it. */
const rulesSetting = (file, prop) => {
  const out = [];
  postcss.parse(readFileSync(join(pages, file), "utf8")).walkDecls(prop, (d) => out.push([d.parent.selector, d.value]));
  return out;
};

describe("the sensor charts on Logs", () => {
  it("draw every sensor's line solid, so a dashed line always means a limit", () => {
    expect(rulesSetting("logs.css", "stroke-dasharray").filter(([sel]) => /\.ln-line/.test(sel))).toEqual([]);
  });

  it("draw the lead line at 2px and the others at 1.5px", () => {
    const widths = rulesSetting("logs.css", "stroke-width");
    const of = (line) => widths.filter(([sel]) => sel.split(/\s*,\s*/).includes(line)).map(([, w]) => w);
    expect(of(".ln-line")).toEqual(["2"]);
    for (const other of [".ln-line.c-brass", ".ln-line.c-grey", ".ln-line.c-faint"]) expect(of(other)).toEqual(["1.5"]);
  });

  it("keep red for running hot: Rig's closer looks are drawn in grey", () => {
    const red = (file) => [...rulesSetting(file, "fill"), ...rulesSetting(file, "stroke"), ...rulesSetting(file, "background"), ...rulesSetting(file, "border-left")]
      .filter(([sel, v]) => /look/.test(sel) && /\.ln-(band|mark|flag|key-look)/.test(sel) && /--look/.test(v));
    expect(red("logs.css")).toEqual([]);
  });
});

describe("a game's session squares", () => {
  it("fill a hot square with the one ran-hot red, with no ring round every square", () => {
    expect(rulesSetting("games.css", "box-shadow").filter(([sel]) => /\.hq-hot/.test(sel))).toEqual([]);
    const hot = rulesSetting("games.css", "--hq-hot");
    expect(hot.map(([, v]) => v)).toEqual(["var(--look)"]);
  });
});
