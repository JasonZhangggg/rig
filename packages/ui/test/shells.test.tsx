// The shells every menu and dialog shares: a menu says it is one, grows out of its button only for the pointer, and
// every row of it is a full finger's tap on a phone.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import postcss from "postcss";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; });
afterEach(cleanup);

describe("Menus", () => {
  it("tells a screen reader the PC's name opens a menu", async () => {
    render(<RigApp client={new DemoClient()} />);
    await act(async () => {});
    expect(screen.getByRole("button", { name: /switch PC$/ }).getAttribute("aria-haspopup")).toBe("menu");
  });

  it("shows the PC switcher whole past the sidebar's edge, even with the sidebar collapsed to icons", () => {
    const shell = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../src/styles/shell.css"), "utf8");
    // The sidebar's list scrolls and hides what runs past its edges, so while a menu is open in it, it lets it show.
    let open = "";
    postcss.parse(shell).walkRules((r) => { if (r.selector === ".fp-nav:has(.sh-menu)") r.walkDecls("overflow", (d) => { open = d.value; }); });
    expect(open).toBe("visible");
  });

  it("grows a menu out of its button for a click, and shows it at once from the keyboard", async () => {
    render(<RigApp client={new DemoClient()} />);
    await act(async () => {});
    const account = screen.getByRole("button", { name: /account menu$/ });
    fireEvent.click(account, { detail: 1 });
    expect(screen.getByRole("menu").classList.contains("instant")).toBe(false);
    fireEvent.click(account, { detail: 1 });
    expect(screen.queryByRole("menu")).toBeNull();
    // Enter or Space on a button makes a click with no pointer behind it.
    fireEvent.click(account, { detail: 0 });
    expect(screen.getByRole("menu").classList.contains("instant")).toBe(true);
  });
});

describe("Under a finger", () => {
  const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../src/styles/components.css"), "utf8");
  const touchRules = (): Record<string, string>[] => {
    const found: Record<string, string>[] = [];
    postcss.parse(css).walkAtRules("media", (at) => {
      if (!at.params.includes("pointer: coarse")) return;
      at.walkRules((r) => { found.push({ selector: r.selector, ...Object.fromEntries(r.nodes.filter((d) => d.type === "decl").map((d) => [(d as postcss.Declaration).prop, (d as postcss.Declaration).value])) }); });
    });
    return found;
  };

  // Menu rows were 30px tall on a phone, under the 44px a fingertip needs.
  it("makes every menu row and Ctrl K row 44px tall", () => {
    const rows = touchRules().find((r) => r.selector.includes(".sh-menu > :is(button, a)"));
    expect(rows?.selector).toContain(".pal-item");
    expect(rows?.["min-height"]).toBe("44px");
  });

  // The toast sat at left: 50% and slid back by half its width, so on a phone it could only use half the screen and
  // "Done: Set LG 27GP850 to 165 Hz." broke over three lines.
  it("spreads the toast across a phone's screen", () => {
    const found: Record<string, string> = {};
    postcss.parse(css).walkAtRules("media", (at) => {
      if (at.params.trim() !== "(max-width: 760px)") return;
      at.each((r) => { if (r.type === "rule" && r.selector === ".toast") r.walkDecls((d) => { found[d.prop] = d.value; }); });
    });
    expect(found).toMatchObject({ left: "16px", right: "16px", transform: "none", "max-width": "none" });
  });

  // The 3D view filled most of a phone's screen with touch-action: none, so a swipe that started on it turned the
  // model and the page never scrolled to the parts below. The 3D controls set none on the canvas inline, hence !important.
  it("lets a swipe up or down over the 3D view scroll the page, and a sideways drag still turn it", () => {
    const stage = touchRules().find((r) => r.selector.split(",").map((s) => s.trim()).includes(".stage canvas"));
    expect(stage?.selector).toMatch(/(^|,\s*)\.stage(,|$)/);
    expect(stage?.["touch-action"]).toBe("pan-y");
    let important = false;
    postcss.parse(css).walkDecls("touch-action", (d) => { if ((d.parent as postcss.Rule).selector === stage?.selector) important = !!d.important; });
    expect(important).toBe(true);
  });

  it("makes a three-dots button 44px square", () => {
    const dots = touchRules().find((r) => r.selector.includes(".more-btn"));
    expect(dots?.width).toBe("44px");
    expect(dots?.height).toBe("44px");
  });
});
