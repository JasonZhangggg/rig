// Problems: what Rig found and what to do about each, over every crash and error, with nothing said twice.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PC } from "@rig/core";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = "events"; localStorage.clear(); localStorage.setItem("rig.pc", "demo-atlas"); window.scrollTo = () => {}; });
afterEach(cleanup);

async function open(change: (pc: PC) => PC = (pc) => pc) {
  const client = new DemoClient(), machines = client.machines.bind(client), watch = client.watch.bind(client);
  client.machines = async () => (await machines()).map(change);
  client.watch = (id, fn) => watch(id, (pc) => fn(change(pc)));
  render(<RigApp client={client} />);
  await screen.findByRole("region", { name: "Log" }, { timeout: 10_000 });
  await waitFor(() => expect(screen.queryByText("Reading the logs…")).toBeNull());
}
const found = () => screen.getByRole("list", { name: "What Rig found" });
const log = () => screen.getByRole("region", { name: "Log" });
const HOT = "Graphics card runs hotter than it used to";

describe("Problems", { timeout: 20_000 }, () => {
  it("leads with what needs a look, as many as the sidebar counts, and the driver blue screens point at", async () => {
    await open();
    screen.getByRole("heading", { level: 1, name: "Problems" });
    expect(document.querySelector(".pr-found h2")!.textContent).toMatch(/^Needs a look/);
    const looks = found().querySelectorAll(".dv-dot").length;
    const crash = within(found()).getByText(/^Windows crashed/).closest<HTMLElement>("li")!;
    expect(crash.textContent).toMatch(/point at .*driver/);
    within(crash).getByRole("button", { name: /See what to do$/ });
    fireEvent.contextMenu(crash);
    within(screen.getByRole("menu")).getByRole("menuitem", { name: "See the driver" });
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(looks).toBeGreaterThan(1);
    expect(screen.getByRole("link", { name: /^Problems/ }).textContent).toContain(String(looks));
  });

  it("says a finding once: in the log only after it's marked done", async () => {
    await open();
    within(found()).getByText(HOT);
    expect(within(log()).queryByText(HOT)).toBeNull();
    await act(async () => { fireEvent.contextMenu(within(found()).getByText(HOT)); });
    await act(async () => { fireEvent.click(screen.getByRole("menuitem", { name: "Mark done" })); });
    await waitFor(() => expect(within(found()).queryByText(HOT)).toBeNull());
    within(log()).getByText(HOT);
  });

  it("has no list of findings on a PC with none", async () => {
    await open((pc) => ({ ...pc, issues: [], alerts: [] }));
    await waitFor(() => expect(screen.queryByText(HOT)).toBeNull());
    expect(within(document.querySelector<HTMLElement>("#main")!).queryByText("Your files aren't backed up")).toBeNull();
  });
});
