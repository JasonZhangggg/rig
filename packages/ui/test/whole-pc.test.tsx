// My PC opens on the whole PC: however a part's page is left, the 3D view lets go of the part with it.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

/** The 3D view as far as picking goes: it keeps the part it shows alone until it's told to let go, and says so each time. */
const view = vi.hoisted(() => ({ alone: null as string | null }));
vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) => {
    const did: Record<string, (...a: never[]) => void> = {
      select: (id: string | null) => { view.alone = id; onSelect(id); },
      setPC: () => { view.alone = null; },
    } as never;
    return new Proxy({}, { get: (_t, key) => did[key as string] ?? (() => {}) });
  },
}));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");
const { getStage } = await import("../src/components/Stage");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(cleanup);

const hash = (to: string) => act(async () => { location.hash = to; await vi.waitFor(() => expect(location.hash).toBe(to), 5000); await new Promise((r) => setTimeout(r, 30)); });
async function open(at: string) {
  location.hash = at;
  render(<RigApp client={new DemoClient()} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  await act(async () => { getStage().want(); await getStage().ready; });
}
/** The parts list is up, and nothing is shown alone. */
async function whole() {
  await screen.findByRole("list", { name: "Parts" });
  await waitFor(() => expect(view.alone).toBeNull());
  expect(location.hash).toBe("#pc");
}

const ways: Record<string, () => unknown> = {
  "My PC in the sidebar": () => fireEvent.click(within(screen.getByRole("navigation", { name: "Main" })).getByRole("link", { name: /^My PC/ })),
  "the browser's Back": () => history.back(),
  "All parts": () => fireEvent.click(screen.getByRole("button", { name: /^All parts/ })),
  "Escape": () => fireEvent.keyDown(document, { key: "Escape" }),
};
describe("My PC shows the whole PC", { timeout: 40_000 }, () => {
  for (const [name, leave] of Object.entries(ways)) it(`after ${name}, from every part`, async () => {
    await open("#pc");
    const parts = [...(await screen.findByRole("list", { name: "Parts" })).querySelectorAll<HTMLElement>("[data-part]")].map((b) => b.dataset.part!);
    expect(parts.length).toBeGreaterThan(5);
    for (const part of parts) {
      fireEvent.click(document.querySelector(`.pc-side [data-part="${part}"]`)!);
      await waitFor(() => expect(location.hash).toBe(`#pc/${part}`));
      await waitFor(() => expect(view.alone).toBe(part));
      await act(async () => {
        leave();
        await vi.waitFor(() => expect(location.hash).toBe("#pc"), 5000);
        await new Promise((r) => setTimeout(r, 30));
      });
      await whole();
    }
  });
  it("after going from one part straight to another, and from a part to a page that isn't in the 3D view", async () => {
    await open("#pc/gpu");
    await waitFor(() => expect(view.alone).toBe("gpu"));
    await hash("#pc/cpu");
    await waitFor(() => expect(view.alone).toBe("cpu"));
    await hash("#pc");
    await whole();
  });
  it("and from another page's link, after a part was left for that page", async () => {
    await open("#pc/gpu");
    await waitFor(() => expect(view.alone).toBe("gpu"));
    await hash("#changes");
    await waitFor(() => expect(view.alone).toBeNull());
    await hash("#pc");
    await whole();
  });
});
