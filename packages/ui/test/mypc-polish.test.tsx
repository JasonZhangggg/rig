// A pass over My PC and its part pages: what someone sees there stays calm, in place, and says each thing once.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss, { type Rule } from "postcss";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { N } from "../src/components/Lede";

const styles = join(__dirname, "../src/styles");
/** What a stylesheet's last plain rule for a selector sets a property to, as the page would apply it. */
function ruled(file: string, selector: string, prop: string) {
  let v: string | undefined;
  postcss.parse(readFileSync(join(styles, file), "utf8")).walkDecls(prop, (d) => {
    const rule = d.parent as Rule;
    if (rule.type === "rule" && rule.parent?.type === "root" && rule.selectors.includes(selector)) v = d.value;
  });
  return v;
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("A live number in a sentence", () => {
  it("stays still while it wavers, and flashes once when it moves enough to notice", () => {
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const { container, rerender } = render(<p><N tick={56} step={3}>56°C</N></p>);
    const flashes = () => container.querySelectorAll(".live-tick");
    // Opening the page doesn't flash it: the sentence comes in as a whole.
    expect(flashes()).toHaveLength(0);
    // A degree either way, reading after reading, is just the sensor wavering.
    for (const t of [57, 56, 55, 57]) { now += 1000; rerender(<p><N tick={t} step={3}>{`${t}°C`}</N></p>); }
    expect(flashes()).toHaveLength(0);
    // Three degrees from where it was is a change worth seeing.
    now += 1000;
    rerender(<p><N tick={60} step={3}>60°C</N></p>);
    expect(flashes()).toHaveLength(1);
    const first = flashes()[0];
    expect(first.textContent).toBe("60°C");
    // Another big move right after doesn't flash again: at most once in a few seconds.
    now += 1000;
    rerender(<p><N tick={64} step={3}>64°C</N></p>);
    expect(flashes()[0]).toBe(first);
    expect(first.textContent).toBe("64°C");
    // Later, another big move does.
    now += 6000;
    rerender(<p><N tick={70} step={3}>70°C</N></p>);
    expect(flashes()[0]).not.toBe(first);
  });

  it("flashes when its color changes, as when the part starts to need a look", () => {
    const { container, rerender } = render(<p><N tick={86} step={3}>86°C</N></p>);
    rerender(<p><N tick={87} step={3} tone="look">87°C</N></p>);
    expect(container.querySelectorAll(".live-tick")).toHaveLength(1);
    expect(container.querySelector("b.n")!.className).toContain("n-look");
  });
});

describe("A part's head", () => {
  it("starts its words at the top, so All parts and the name don't jump between parts with and without a picture", () => {
    // Bottom-aligned, the words of a part with a picture sat 9 to 13 px lower than those of a part without one.
    expect(ruled("pages/pc.css", ".part-head", "align-items")).toBe("start");
  });
});
