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
