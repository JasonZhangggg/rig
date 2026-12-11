// Moving around Rig: the sidebar holds still where it should and moves where it helps, read from the stylesheet as
// the browser applies it.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const shell = postcss.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../src/styles/shell.css"), "utf8"));

/** The declarations for `sel` outside any @media, later rules winning, as the page applies them. */
function rule(sel, where = (r) => r.parent?.type !== "atrule") {
  const out = {};
  shell.walkRules((r) => { if (where(r) && r.selectors.includes(sel)) for (const d of r.nodes) if (d.type === "decl") out[d.prop] = d.value; });
  return out;
}

describe("the sidebar", () => {
  // Opening Settings swaps the PC's name for Back to app, 4px shorter, so Search and every row under it jumped up.
  it("keeps Search and the rows under it in place when Settings opens", () => {
    expect(rule(".fp-set-top").height).toBe(rule(".fp-brand-btn").height);
  });
});
