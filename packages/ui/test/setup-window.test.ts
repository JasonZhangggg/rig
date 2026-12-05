// Rig Setup's window (apps/setup/ui/index.html): what a person using the keyboard gets as it moves between screens.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const file = join(dirname(fileURLToPath(import.meta.url)), "../../../apps/setup/ui/index.html");

function open() {
  const dom = new JSDOM(readFileSync(file, "utf8"), { runScripts: "dangerously", pretendToBeVisual: true, url: "http://localhost/" });
  const w = dom.window as unknown as Window & { rig: { preview: (name: string) => void } };
  return { w, doc: w.document };
}

describe("Rig Setup", () => {
  // Pressing Install swapped the screen out from under the focused button, so focus fell to the page and the next Tab
  // started over at the title bar.
  it("moves focus to the new screen's heading when the screen changes", () => {
    const { w, doc } = open();
    w.rig.preview("welcome");
    const install = doc.querySelector<HTMLButtonElement>("main .btn.primary")!;
    install.focus();
    expect(doc.activeElement).toBe(install);
    w.rig.preview("working");
    expect(doc.activeElement).not.toBe(doc.body);
    expect(doc.activeElement?.tagName).toBe("H1");
    expect(doc.activeElement?.textContent).toBe("Installing Rig");
    w.rig.preview("done");
    expect(doc.activeElement?.tagName).toBe("H1");
  });

  it("leaves focus alone while it is in the title bar", () => {
    const { w, doc } = open();
    w.rig.preview("welcome");
    const min = doc.getElementById("min")!;
    min.focus();
    w.rig.preview("working");
    expect(doc.activeElement).toBe(min);
  });

  // Cancel and Close drew a capsule under the pointer, the same shape as Install beside them.
  it("keeps the capsule for its one main button", () => {
    const css = readFileSync(file, "utf8").match(/<style>([\s\S]*?)<\/style>/)![1];
    const r = new Map<string, string>();
    postcss.parse(css).walkRules((rule) => { if (rule.parent?.type === "root") rule.walkDecls("border-radius", (d) => { r.set(rule.selector, d.value); }); });
    expect(r.get(".btn")).toBe("var(--r-sm)");
    expect(r.get(".btn.primary")).toBe("var(--r-pill)");
  });
});
