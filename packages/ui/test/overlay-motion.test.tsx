// How layers come and go: a dialog's dim reaches the window's edge, dialogs and toasts fade out rather than vanish, a
// new toast comes in as a new card, icon-only controls name themselves on Rig's own card, and a row of tabs or
// choices slides one underline to the word picked.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import postcss from "postcss";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const stylesDir = join(dirname(fileURLToPath(import.meta.url)), "../src/styles/");
const css = (file: string) => postcss.parse(readFileSync(join(stylesDir, file), "utf8"));
/** Each rule's declarations in one stylesheet, by selector, with the at-rule it sits in. */
function rules(file: string) {
  const out: { sel: string; at: string; decls: Record<string, string> }[] = [];
  css(file).walkRules((r) => {
    if (r.parent?.type === "atrule" && /keyframes$/.test((r.parent as postcss.AtRule).name)) return;
    const at = r.parent?.type === "atrule" ? (r.parent as postcss.AtRule).params : "";
    out.push({ sel: r.selector, at, decls: Object.fromEntries(r.nodes.filter((d) => d.type === "decl").map((d) => [(d as postcss.Declaration).prop, (d as postcss.Declaration).value])) });
  });
  return out;
}

async function show(route: string, client = new DemoClient()) {
  location.hash = route;
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  return client;
}

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); delete (Element.prototype as { getAnimations?: unknown }).getAnimations; });

describe("A dialog's scrim", () => {
  // The scrim stopped at the scrollbar's gutter, so a strip down the window's right edge stayed bright.
  it("dims the scrollbar's strip at the window's edge too, and lets it go when the dialog closes", async () => {
    await show("changes");
    fireEvent.click(await screen.findByRole("button", { name: /^Review: / }));
    await screen.findByRole("dialog");
    expect(document.documentElement.hasAttribute("data-locked")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.documentElement.hasAttribute("data-locked")).toBe(false);
    // The page's own background takes the scrim's dim, light and dark, from the same amount.
    const base = rules("base.css");
    expect(base.find((r) => r.sel === ":root[data-locked]")?.decls.background).toBe("var(--scrim-ground)");
    const tokens = readFileSync(join(stylesDir, "tokens.css"), "utf8");
    expect(tokens).toMatch(/--scrim: rgb\(0 0 0 \/ var\(--scrim-a\)\)/);
    expect(tokens).toMatch(/--scrim-ground: color-mix\(in srgb, var\(--ground\) calc\(100% - var\(--scrim-a\)\), #000\)/);
  });
});

