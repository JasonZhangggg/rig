// The 3D view draws a typical case, power supply and cooler where Rig can't see the real ones. A note over the view used
// to list them and why the cooler was drawn as it was; it read as clutter, so the view is the drawing alone.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { guessCooler, type PC } from "@rig/core";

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

/** A tower with something turning on its board's pump header. */
const pumped = (pc: PC): PC => pc.kind === "laptop" ? pc : ({ ...pc, cooler: guessCooler({ sensors: [{ hw: "board", hwName: "MAG B650 TOMAHAWK WIFI", type: "fan", name: "AIO Pump", value: 2700 }] }) });
class Pumped extends DemoClient {
  override async machines() { return (await super.machines()).map(pumped); }
  override watch(id: string, cb: (pc: PC) => void) { return super.watch(id, (pc) => cb(pumped(pc))); }
}

async function openPC(pc: string, client: DemoClient) {
  location.hash = "pc";
  localStorage.setItem("rig.pc", pc);
  render(<RigApp client={client} />);
  return screen.findByRole("region", { name: "3D view" }, { timeout: 10000 });
}

const NOTE = /typical ones|Rig can't see|is drawn as (liquid|air) cooled/;

describe("typical parts in the 3D view", { timeout: 20000 }, () => {
  it("puts no note over the view on My PC or a part's page", async () => {
    const stage = await openPC("demo-atlas", new NoCooler());
    expect(within(stage).queryByText(NOTE)).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: /^Processor/ }, { timeout: 10000 }));
    const part = await screen.findByRole("region", { name: "3D view" }, { timeout: 10000 });
    expect(within(part).queryByText(NOTE)).toBeNull();
  });

  it("puts no note over the 3D view on the overview", async () => {
    location.hash = "overview";
    localStorage.setItem("rig.pc", "demo-atlas");
    render(<RigApp client={new NoCooler()} />);
    await screen.findByRole("link", { name: "Open 3D view" }, { timeout: 10000 });
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it("leaves a guessed liquid cooler to Customize, where the person's choice wins", async () => {
    const client = new Pumped();
    // Atlas's owner hasn't said which cooler it is here.
    await client.rename("demo-atlas", { picks: { gpu: "msi-ventus2x-4070s-oc" } });
    const rename = vi.spyOn(client, "rename");
    const stage = await openPC("demo-atlas", client);
    expect(within(stage).queryByText(NOTE)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Customize" }));
    const cooler = within(screen.getByRole("dialog", { name: "Customize" })).getByRole("group", { name: "Cooler" });
    expect(within(cooler).getByRole("button", { name: "Rig's guess" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(cooler).getByRole("button", { name: "Air" }));
    expect(rename).toHaveBeenCalledWith("demo-atlas", { picks: { gpu: "msi-ventus2x-4070s-oc", cooler: "air" } });
    expect(within(cooler).getByRole("button", { name: "Air" }).getAttribute("aria-pressed")).toBe("true");
  });
});
