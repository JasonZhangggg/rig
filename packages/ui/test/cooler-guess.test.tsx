// Rig's guess at the processor cooler, from what it reads, reaches the 3D view and the Cooling page alike, and the
// person's own choice wins in both. When nothing says, the Cooling page asks.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { drawnCooler, guessCooler, type PC, type Sensor } from "@rig/core";

// The 3D view can't draw here; what it's asked to draw is kept, to read the cooler it would build.
const built: PC[] = [];
vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : key === "setPC" ? (pc: PC) => built.push(pc) : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; built.length = 0; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** The cooler the 3D view was last asked to draw. */
const drawn = () => drawnCooler(built[built.length - 1]);

// A tower like the owner's: the board names its inputs by number, and input 1 holds a steady 2,284 rpm while set to 13%.
const lpc = "/lpc/nct6795d/0";
const sensors: Sensor[] = [
  { id: `${lpc}/fan/0`, hw: "board", hwName: "Nuvoton NCT6795D", type: "fan", name: "Fan #1", value: 2284, min: 0, max: 2308 },
  { id: `${lpc}/control/0`, hw: "board", hwName: "Nuvoton NCT6795D", type: "control", name: "Fan #1", value: 13 },
];
const steady = (pc: PC): PC => pc.kind === "laptop" ? pc : ({
  ...pc,
  cooler: guessCooler({ sensors }),
  readings: [
    ...(pc.readings ?? []).map((r) => (r.type === "fan" && r.name === "Fan #1" ? { ...r, value: 2284 } : r)),
    { id: `${lpc}/control/0`, part: "fans", name: "Fan #1", type: "control", value: 13 },
  ],
});
class Steady extends DemoClient {
  override async machines() { return (await super.machines()).map(steady); }
  override watch(id: string, cb: (pc: PC) => void) { return super.watch(id, (pc) => cb(steady(pc))); }
}
/** A tower whose cooler nothing reports. */
const unseen = (pc: PC): PC => ({ ...pc, cooler: undefined });
class Unseen extends DemoClient {
  override async machines() { return (await super.machines()).map(unseen); }
  override watch(id: string, cb: (pc: PC) => void) { return super.watch(id, (pc) => cb(unseen(pc))); }
}

/** Atlas, with the cooler its owner picked in the demo taken away, so Rig's guess stands. */
async function openPC(client: DemoClient) {
  await client.rename("demo-atlas", { picks: { gpu: "msi-ventus2x-4070s-oc" } });
  location.hash = "pc";
  localStorage.setItem("rig.pc", "demo-atlas");
  render(<RigApp client={client} />);
  const stage = await screen.findByRole("region", { name: "3D view" }, { timeout: 10000 });
  await vi.waitFor(() => expect(built.length).toBeGreaterThan(0));
  return stage;
}
const openCooling = async () => {
  fireEvent.click(await screen.findByRole("button", { name: /^Cooling/ }, { timeout: 10000 }));
  return screen.findByRole("region", { name: "Fans now" }, { timeout: 10000 });
};

describe("the cooler Rig guesses", { timeout: 20000 }, () => {
  it("draws a liquid cooler from a fan that runs like a pump, says so on the Cooling page only, and the person's Air wins in both", async () => {
    const client = new Steady();
    const stage = await openPC(client);
    await vi.waitFor(() => expect(drawn()).toMatchObject({ kind: "aio", source: "estimated" }));
    // The Cooling page says why; the 3D view carries no note.
    expect(within(stage).queryByText(/is drawn as liquid cooled/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Customize" }));
    const cooler = within(screen.getByRole("dialog", { name: "Customize" })).getByRole("group", { name: "Cooler" });
    fireEvent.click(within(cooler).getByRole("button", { name: "Air" }));
    await vi.waitFor(() => expect(drawn()).toMatchObject({ kind: "dual-tower", source: "picked" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));

    // With Air chosen, the Cooling page no longer calls the fan the drawn pump, only what its speed shows.
    let now = await openCooling();
    expect(within(now).queryByText(/looks like a liquid cooler's pump/)).toBeNull();
    expect(within(now).getByText(/Fan 1 runs fast while set low, so it may be a pump or a fan on a header that runs at one speed\./)).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Processor cooler" })).toBeNull();

    // Back to Rig's guess: the Cooling page names the fan it went on, as the 3D view draws it.
    await client.rename("demo-atlas", { picks: { gpu: "msi-ventus2x-4070s-oc" } });
    now = await screen.findByRole("region", { name: "Fans now" });
    expect(await within(now).findByText(/Rig's guess: Fan 1 looks like a liquid cooler's pump, so the 3D view draws a liquid cooler\. If it's wrong, pick Air under Customize/)).toBeTruthy();
    expect(within(now).queryByText(/may be a pump or a fan/)).toBeNull();
    expect(drawn()).toMatchObject({ kind: "aio", source: "estimated" });
  });

  it("asks on the Cooling page when nothing says, and draws the answer", async () => {
    const client = new Unseen();
    const rename = vi.spyOn(client, "rename");
    await openPC(client);
    expect(drawn()).toMatchObject({ source: "generic" });
    await openCooling();
    const ask = screen.getByRole("group", { name: "Processor cooler" });
    expect(screen.getByText(/^Not sure what cools your processor\? Rig can't tell from here\./)).toBeTruthy();
    fireEvent.click(within(ask).getByRole("button", { name: "Liquid cooler" }));
    expect(rename).toHaveBeenLastCalledWith("demo-atlas", { picks: { gpu: "msi-ventus2x-4070s-oc", cooler: "liquid" } });
    await vi.waitFor(() => expect(screen.queryByRole("group", { name: "Processor cooler" })).toBeNull());
    await vi.waitFor(() => expect(drawn()).toMatchObject({ kind: "aio", source: "picked" }));
  });
});
