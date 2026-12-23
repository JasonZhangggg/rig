// The shell's stylesheet read the way a browser at a width would: which height a sidebar row ends up with on a phone
// and on a desktop. No page is drawn; jsdom doesn't apply media queries, so the cascade is walked here.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../src/styles/shell.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Every rule in source order with the media condition it sits in ("" for none). */
function rules(text: string): { media: string; selector: string; body: string }[] {
  const out: { media: string; selector: string; body: string }[] = [];
  const walk = (src: string, media: string) => {
    let i = 0;
    while (i < src.length) {
      const open = src.indexOf("{", i);
      if (open < 0) break;
      const head = src.slice(i, open).trim();
      let depth = 1, j = open + 1;
      while (j < src.length && depth) { if (src[j] === "{") depth++; else if (src[j] === "}") depth--; j++; }
      const body = src.slice(open + 1, j - 1);
      if (head.startsWith("@media")) walk(body, head.slice(6).trim());
      else out.push({ media, selector: head, body });
      i = j;
    }
  };
  walk(text, "");
  return out;
}

/** Whether a media condition holds at a viewport width; only the width tests the shell uses. */
const holds = (media: string, width: number) => {
  if (!media) return true;
  const max = media.match(/max-width:\s*(\d+)px/), min = media.match(/min-width:\s*(\d+)px/);
  if (!max && !min) return false;
  return (!max || width <= Number(max[1])) && (!min || width >= Number(min[1]));
};

/** The height a plain `.fp-item` gets at a width: the last single-class rule that sets it and applies there. */
function rowHeight(width: number) {
  let h: string | null = null;
  for (const r of rules(css)) {
    if (!holds(r.media, width) || !r.selector.split(",").map((s) => s.trim()).includes(".fp-item")) continue;
    const m = r.body.match(/(?:^|;)\s*height:\s*([^;]+)/);
    if (m) h = m[1].trim();
  }
  return h;
}

describe("the sidebar rows", () => {
  it("are 44px tall in the phone's menu, a size a thumb can hit", () => {
    expect(rowHeight(390)).toBe("44px");
    expect(rowHeight(320)).toBe("44px");
  });

  it("stay compact beside a pointer", () => {
    expect(rowHeight(1440)).toBe("32px");
  });
});

const askCss = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../src/styles/askPanel.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** What a property of one selector comes to at a width: the last rule naming it exactly that applies there. */
function value(sheet: string, selector: string, prop: string, width: number) {
  let v: string | null = null;
  for (const r of rules(sheet)) {
    if (!holds(r.media, width) || !r.selector.split(",").map((s) => s.trim()).includes(selector)) continue;
    const m = r.body.match(new RegExp(`(?:^|;)\\s*${prop}:\\s*([^;]+)`, "g"));
    if (m) v = m[m.length - 1].replace(/^[;\s]*[\w-]+:\s*/, "").trim();
  }
  return v;
}

describe("Ask beside the page", () => {
  it("takes a third column at 1280 and 1920 wide, so the page narrows and stays whole beside it", () => {
    for (const w of [1280, 1920]) {
      expect(value(css, ".fp-frame:has(> .ask-panel)", "grid-template-columns", w)).toBe("240px minmax(0, 1fr) var(--ask-w)");
      expect(value(css, ".shell-fpanel.mini .fp-frame:has(> .ask-panel)", "grid-template-columns", w)).toBe("56px minmax(0, 1fr) var(--ask-w)");
      expect(value(askCss, ".ask-panel", "position", w)).toBe("sticky");
      expect(value(askCss, ".ask-panel", "height", w)).toBe("calc(100dvh / var(--z))");
    }
  });

  it("leaves the page at least 600px at 1280 wide", () => {
    const [min, vw, max] = /--ask-w:\s*clamp\((\d+)px,\s*calc\((\d+)vw \/ var\(--z\)\),\s*(\d+)px\)/.exec(askCss)!.slice(1).map(Number);
    const at = (w: number) => Math.min(max, Math.max(min, (w * vw) / 100));
    expect(1280 - 240 - at(1280)).toBeGreaterThanOrEqual(600);
    expect(1920 - 240 - at(1920)).toBeGreaterThanOrEqual(1200);
  });

  it("scrolls its conversation in a box of its own", () => {
    expect(value(askCss, ".ask-panel .chat-main", "overflow-y", 1280)).toBe("auto");
    expect(value(askCss, ".ask-panel .chat-main", "min-height", 1280)).toBe("0");
  });

  it("lies over the page's edge where a column would leave the page too narrow", () => {
    expect(value(css, ".fp-frame:has(> .ask-panel)", "grid-template-columns", 1000)).toBeNull();
    expect(value(askCss, ".ask-panel", "position", 1000)).toBe("fixed");
  });

  it("covers a phone's screen", () => {
    expect(value(askCss, ".ask-panel", "position", 390)).toBe("fixed");
    expect(value(askCss, ".ask-panel", "left", 390)).toBe("0");
    expect(value(askCss, ".ask-panel", "right", 390)).toBe("0");
    expect(value(askCss, ".ask-panel", "width", 390)).toBe("auto");
    // Under a dialog's scrim (50), which a change card in the chat opens over it.
    expect(Number(value(askCss, ".ask-panel", "z-index", 390))).toBeLessThan(50);
  });
});
