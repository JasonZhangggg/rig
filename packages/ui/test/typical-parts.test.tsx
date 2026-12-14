// The 3D view draws a typical case, power supply and cooler where Rig can't see the real ones; the view says so.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { PC } from "@rig/core";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => cleanup());

/** A tower whose cooler reports nothing, as most air coolers don't, and whose owner hasn't said which it is. */
const unseen = (pc: PC): PC => ({ ...pc, cooler: undefined, picks: { ...pc.picks, cooler: undefined } });
class NoCooler extends DemoClient {
  override async machines() { return (await super.machines()).map(unseen); }
  override watch(id: string, cb: (pc: PC) => void) { return super.watch(id, (pc) => cb(unseen(pc))); }
}

async function openPC(pc: string, client: DemoClient) {
  location.hash = "pc";
  localStorage.setItem("rig.pc", pc);
  render(<RigApp client={client} />);
  return screen.findByRole("region", { name: "3D view" }, { timeout: 10000 });
}

describe("typical parts in the 3D view", { timeout: 20000 }, () => {
  it("says the case, case fans, power supply and cooler drawn are typical ones when Rig can't see them", async () => {
    const stage = await openPC("demo-atlas", new NoCooler());
    expect(within(stage).getByText("The case, case fans, power supply and cooler are typical ones. Rig can't see them.")).toBeTruthy();
    // The processor's page draws the same PC, so it says the same.
    fireEvent.click(await screen.findByRole("button", { name: /^Processor/ }, { timeout: 10000 }));
    const part = await screen.findByRole("region", { name: "3D view" }, { timeout: 10000 });
    expect(within(part).getByText(/cooler are typical ones\. Rig can't see them\.$/)).toBeTruthy();
  });

  // Atlas's owner told Rig which liquid cooler it has.
  it("leaves out a cooler the person picked", async () => {
    const stage = await openPC("demo-atlas", new DemoClient());
    const line = within(stage).getByText(/are typical ones\. Rig can't see them\.$/);
    expect(line.textContent).not.toMatch(/cooler/);
  });

  it("says nothing over a laptop, drawn from its own size", async () => {
    const stage = await openPC("demo-pebble", new DemoClient());
    expect(within(stage).queryByText(/typical ones/)).toBeNull();
  });
});
