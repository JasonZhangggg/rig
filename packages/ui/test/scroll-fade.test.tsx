// A box that scrolls on its own fades at an edge only while there's more beyond it: the top once it's scrolled down,
// growing in over the first 24px, and the bottom while more is below. The window's own scroll never fades.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import postcss from "postcss";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { scrollFade } from "../src/components/scrollFade";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

/** jsdom lays nothing out: give a box a height, a content height and a scroll position. */
function box(el: HTMLElement, size: { content: number; view: number }) {
  let top = 0;
  Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => size.content });
  Object.defineProperty(el, "clientHeight", { configurable: true, get: () => size.view });
  Object.defineProperty(el, "scrollTop", { configurable: true, get: () => top, set: (v: number) => { top = v; } });
  return (to: number) => { el.scrollTop = to; el.dispatchEvent(new Event("scroll")); };
}
const fade = (el: HTMLElement) => [el.dataset.fade ?? null, el.style.getPropertyValue("--fade-top"), el.style.getPropertyValue("--fade-bottom")];

afterEach(() => { cleanup(); document.body.innerHTML = ""; });

describe("Scroll fades", () => {
  it("fades the bottom at the top, both in the middle, and the top at the end", async () => {
    const el = document.createElement("div");
    el.style.overflowY = "auto";
    el.append(document.createElement("p"));
    document.body.append(el);
    const size = { content: 600, view: 200 };
    const scroll = box(el, size);
    const stop = scrollFade(el);
    expect(fade(el)).toEqual(["bottom", "0px", "24px"]);
    scroll(10);
    expect(fade(el)).toEqual(["both", "10px", "24px"]);
    scroll(200);
    expect(fade(el)).toEqual(["both", "24px", "24px"]);
    scroll(390);
    expect(fade(el)).toEqual(["both", "24px", "10px"]);
    scroll(400);
    expect(fade(el)).toEqual(["top", "24px", "0px"]);
    // The content shrinks until it fits: nothing fades.
    size.content = 200;
    el.firstElementChild!.remove();
    await act(() => Promise.resolve());
    expect(fade(el)).toEqual([null, "", ""]);
    stop();
  });

  it("leaves a box that doesn't scroll itself alone, however tall its content", () => {
    const el = document.createElement("div");
    document.body.append(el);
    box(el, { content: 900, view: 200 });
    scrollFade(el);
    expect(fade(el)).toEqual([null, "", ""]);
  });

  it("fades the search's results while more are below them", async () => {
    const proto = HTMLElement.prototype;
    const tall = (el: Element) => el.classList.contains("pal-body");
    Object.defineProperty(proto, "scrollHeight", { configurable: true, get() { return tall(this) ? 900 : 0; } });
    Object.defineProperty(proto, "clientHeight", { configurable: true, get() { return tall(this) ? 300 : 0; } });
    // The app's stylesheets don't load in tests; this is the one rule that makes the list its own scroller.
    const css = document.head.appendChild(document.createElement("style"));
    css.textContent = ".pal-body { overflow-y: auto; }";
    try {
      render(<RigApp client={new DemoClient()} />);
      await screen.findByText(/Things to look at/i);
      fireEvent.click(screen.getByRole("button", { name: /Search or ask/ }));
      const list = document.querySelector<HTMLElement>(".pal-body")!;
      expect(list.dataset.fade).toBe("bottom");
      expect(document.documentElement.hasAttribute("data-fade")).toBe(false);
    } finally {
      css.remove();
      Reflect.deleteProperty(proto, "scrollHeight");
      Reflect.deleteProperty(proto, "clientHeight");
    }
  });

  it("draws the fade from those two lengths, and in the Ask panel only at the top", () => {
    const styles = join(dirname(fileURLToPath(import.meta.url)), "../src/styles/");
    const decls = (file: string, sel: string) => {
      const out: Record<string, string> = {};
      postcss.parse(readFileSync(join(styles, file), "utf8")).walkRules((r) => { if (r.selector === sel) r.walkDecls((d) => { out[d.prop] = d.value; }); });
      return out;
    };
    const shared = decls("components.css", "[data-fade]")["mask-image"];
    expect(shared).toContain("black var(--fade-top)");
    expect(shared).toContain("calc(100% - var(--fade-bottom))");
    const panel = decls("askPanel.css", ".ask-panel .chat-main[data-fade]")["mask-image"];
    expect(panel).toContain("var(--fade-top)");
    expect(panel).not.toContain("--fade-bottom");
    // A menu open in the sidebar shows whole past its edge, so the sidebar doesn't fade then.
    expect(decls("shell.css", ".fp-nav:has(.sh-menu)")["mask-image"]).toBe("none");
  });
});
