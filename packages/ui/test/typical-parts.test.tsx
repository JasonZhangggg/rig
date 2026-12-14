// The 3D view draws a typical case, power supply and cooler where Rig can't see the real ones; the view says so.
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

  it("says what Rig went on when it draws a liquid cooler by default, and the person's choice under Customize wins", async () => {
    const client = new Pumped();
    // Atlas's owner hasn't said which cooler it is here.
    await client.rename("demo-atlas", { picks: { gpu: "msi-ventus2x-4070s-oc" } });
    const rename = vi.spyOn(client, "rename");
    const stage = await openPC("demo-atlas", client);
    expect(within(stage).getByText("The case, case fans and power supply are typical ones. Rig can't see them. The cooler is drawn as liquid cooled because something is plugged into the board's pump header (AIO Pump). Change it under Customize on My PC.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Customize" }));
    const cooler = within(screen.getByRole("dialog", { name: "Customize" })).getByRole("group", { name: "Cooler" });
    expect(within(cooler).getByRole("button", { name: "Rig's guess" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(cooler).getByRole("button", { name: "Air" }));
    expect(rename).toHaveBeenCalledWith("demo-atlas", { picks: { gpu: "msi-ventus2x-4070s-oc", cooler: "air" } });
    expect(await within(stage).findByText("The case, case fans and power supply are typical ones. Rig can't see them.")).toBeTruthy();
    expect(within(cooler).getByRole("button", { name: "Air" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("says nothing over a laptop, drawn from its own size", async () => {
    const stage = await openPC("demo-pebble", new DemoClient());
    expect(within(stage).queryByText(/typical ones/)).toBeNull();
  });
});
