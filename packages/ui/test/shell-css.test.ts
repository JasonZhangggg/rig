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
