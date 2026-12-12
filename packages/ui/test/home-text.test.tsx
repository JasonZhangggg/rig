// Home's widgets keep their words, rings and footers whole: no sentence cut short, no ring cut off, no footer adrift.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

describe("Home's stylesheet", () => {
  const css = (file: string) => postcss.parse(readFileSync(join(__dirname, "../src/styles/pages", file), "utf8"));
  /** Every rule whose selector matches, as written, at any depth. */
  const rules = (file: string, selector: RegExp) => {
    let out = "";
    css(file).walkRules((r) => { if (selector.test(r.selector)) out += `${r.toString()}\n`; });
    return out;
  };

  // The Logs widget cut "Watch temperatures, load and Windows events while y..." and the find under it short.
  it("gives a log's reason and its find a second line rather than an ellipsis", () => {
    expect(rules("home.css", /data-kind="logs"\][^{]*f-rows-main/)).toMatch(/-webkit-line-clamp: 2[^}]*white-space: normal/);
  });

  // The ring on a Things to look at row reached past the column and the tile cut its corners off.
  it("draws the focus ring on a Things to look at row inside the row", () => {
    expect(rules("home.css", /^\.f-todo-row:focus-visible$/)).toMatch(/outline-offset: -2px/);
  });

  it("closes the Next upgrade pick with a hairline over its links", () => {
    expect(rules("home.css", /\.f-pick > \.f-pick-links/)).toMatch(/border-top: 1px solid var\(--line\)/);
  });

  // A card with a one line description had its Add button 8px higher than the cards beside it.
  it("lines up the library's Add buttons across a row, on the name's line", () => {
    expect(rules("dash.css", /^\.dgal-meta$/)).toMatch(/align-items: flex-start/);
  });

  // In a short tile Right now set its figures 120px in from the left and 70px under its title.
  it("starts Right now's figures under its title in a short tile, not off to the side", () => {
    let short = "";
    css("home.css").walkAtRules("container", (at) => { if (/^wbox \(max-height: 170px\)$/.test(at.params)) short += at.toString(); });
    expect(short).toMatch(/\.f-live-list \{[^}]*align-content: start/);
    expect(short).not.toMatch(/\.f-live \{[^}]*display: grid/);
  });
});
