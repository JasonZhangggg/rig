// A PC whose memory was once drawn as its processor's limit: nothing on any of its pages says that limit is its memory.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { PC } from "@rig/core";
import { DemoClient } from "@rig/core/demo";
import { z370 } from "../../core/test/fixtures/z370";
import { rx6700xt } from "../../core/test/fixtures/units/gpu";
import { RigApp } from "../src/App";
import { WithUnits, openPart } from "./part-units";

class Z370 extends DemoClient {
  override watch(id: string, cb: (pc: PC) => void) { return super.watch(id, (pc) => cb({ ...pc, readings: [], otherReadings: [], ...z370, id: pc.id })); }
}
afterEach(cleanup);

/** What the page and every place on it say, each piece on its own: the smallest boxes with the text in them. */
function saying(text: string): HTMLElement[] {
  const has = (e: Element) => (e.textContent ?? "").includes(text) || [...e.attributes].some((a) => a.value.includes(text));
  return [...document.querySelectorAll<HTMLElement>("body *")].filter((e) => has(e) && ![...e.children].some(has));
}
/** Every place of the page, opened one by one, with `look` at each. */
function everywhere(look: () => void) {
  look();
  const tabs = document.querySelectorAll<HTMLElement>(".lv-places [role=tab]");
  for (const t of tabs) { fireEvent.click(t); look(); }
}

describe("a PC with 2400 sticks set to 2933 by hand", () => {
  for (const part of ["cpu", "ram", "motherboard", "gpu"]) it(`shows the processor's memory limit only as that on its ${part} page`, async () => {
    await openPart(RigApp, part, new Z370());
    everywhere(() => {
      for (const e of saying("2666")) expect(e.closest(".ps-row")?.querySelector("dt")?.textContent, e.outerHTML.slice(0, 200)).toBe("Memory it's made for");
      expect(saying("859B")).toEqual([]);
    });
  }, 30000);

  it("draws the memory at the processor's edge as it runs, and that it's overclocked", async () => {
    await openPart(RigApp, "cpu", new Z370());
    const map = await screen.findByRole("group", { name: /^Floor plan/ });
    expect(within(map).getByRole("button", { name: /^Memory/ }).textContent).toBe("MemoryDDR4-2933overclocked from 2400");
    const made = document.querySelector('[data-fact="cpu.memory"]')!;
    expect(made.textContent).toBe("Memory it's made forDDR4-2666 the maker's limit");
  }, 30000);

  it("says on the memory page: 2933 now, overclocked, rated 2400 CL16, by the part number", async () => {
    const page = await openPart(RigApp, "ram", new Z370());
    await waitFor(() => expect(page.querySelector(".lv-figs")!.textContent).toContain("DDR4-2933Overclocked, rated 2400 CL16"));
    expect(screen.getByText("Overclocked. Rated 2400 CL16, by the part number")).toBeTruthy();
    everywhere(() => undefined);
    fireEvent.click(within(page).getByRole("tab", { name: "The sticks" }));
    expect(page.textContent).toMatch(/Rated speed, by its part number2400 MT\/s/);
    expect(page.textContent).toContain("Crucial");
    expect(page.textContent).not.toMatch(/are the same/);
  }, 30000);
});

it("doesn't say a card is set to clocks that are only published for its model", async () => {
  await openPart(RigApp, "gpu", new WithUnits([rx6700xt]));
  const rows = [...document.querySelectorAll('table[aria-label="Clocks, MHz"] tbody tr, [aria-label="Clocks, MHz"] [role=row]')].map((r) => r.textContent);
  expect(rows.find((t) => t!.startsWith("Set to"))).not.toMatch(/2,?321|2,?581/);
  expect(rows.find((t) => t!.startsWith("Looked up"))).toMatch(/2,?581/);
}, 30000);
