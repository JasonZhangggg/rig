import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const styles = join(import.meta.dirname, "../src/styles");
const files = readdirSync(styles, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".css"));
const rules = files.flatMap((f) => [...readFileSync(join(styles, f), "utf8").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, sel, body]) => ({ f, sel: sel!.trim(), body: body! })));

/** Marks on a chart, a scale or a diagram, where a line at one side is the thing itself. */
const MARKS = /\.(dw-rh|trange|pt-should|pt-capmark|pt-key|op-wire|po-tag|nc-node|dd-day|pl-fc-row)/;

test("no card, row or note wears a coloured bar down its side", () => {
  const striped = rules.filter(({ sel, body }) => !MARKS.test(sel)
    && (/inset -?[2-9]px 0 0 var\(--/.test(body) || /border-(left|right|inline-start): ?[2-9]px (solid|dashed) var\(--/.test(body)));
  expect(striped.map((r) => `${r.f}: ${r.sel}`)).toEqual([]);
});
