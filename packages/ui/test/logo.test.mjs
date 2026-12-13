// Rig's logo is one mark everywhere: the R-bubble in Rig's blue on a white tile, as on the app icon, and in dark the blue
// on a grey tile.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const styles = join(dirname(fileURLToPath(import.meta.url)), "../src/styles");
const decls = (file, sel) => {
  const out = {};
  postcss.parse(readFileSync(join(styles, file), "utf8")).walkRules((r) => { if (r.selectors.includes(sel)) for (const d of r.nodes) if (d.type === "decl") out[d.prop] = d.value; });
  return out;
};

describe("Rig's logo", () => {
  it("is the app icon's white tile and blue mark in light, and the dark theme's blue on a grey tile in dark", () => {
    const light = decls("tokens.css", ":root"), dark = decls("tokens.css", ':root[data-theme="dark"]');
    expect([light["--brand"], light["--brand-text"]]).toEqual(["#FFFFFF", "#0071E3"]);
    expect([dark["--brand"], dark["--brand-text"]]).toEqual(["#2C2C2E", dark["--accent"]]);
  });

  it("draws the same tile and mark in the sidebar and on the start screen", () => {
    expect(decls("shell.css", ".fp-logo").background).toBe("var(--brand)");
    // A white tile on a white page keeps its shape by its edge.
    expect(decls("shell.css", ".fp-logo")["box-shadow"]).toContain("var(--brand-edge)");
    expect(decls("shell.css", ".fp-logo::before").mask).toContain("var(--brand-mark)");
  });
});
