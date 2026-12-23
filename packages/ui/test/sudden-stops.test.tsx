// Five sudden shutdowns, as on a real PC: Home says so and opens the page that says what to check, in order; marking it
// done clears it, and the next shutdown brings it back.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanEvents, oneEach, type PC, type PCEvent, type RawEvent, type SleepWakeView, diagnose, type Finding } from "@rig/core";
import { DemoClient, fixtures } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const DAY = 864e5;
const stop = (t: number, sleeping = 0): RawEvent[] => [
  { t, log: "System", source: "Microsoft-Windows-Kernel-Power", id: 41, level: "critical", message: "The system has rebooted without cleanly shutting down first.", facts: { sleeping: String(sleeping) } },
  { t: t + 14_000, log: "System", source: "EventLog", id: 6008, level: "error", message: "The previous system shutdown was unexpected." },
];

/** The demo's PC with these stops in its logs, and the finding Rig makes of them. */
class Stopped extends DemoClient {
  stops: number[] = [2, 3, 4, 6, 7].map((d) => Date.now() - d * DAY);
  private seen = new Set<(pc: PC) => void>();
  private last: PC | null = null;
  private listOf(): PCEvent[] { return oneEach(cleanEvents(this.stops.flatMap((t, i) => stop(t, i < 2 ? 4 : 0)))); }
  async events() { return this.listOf(); }
  private with(pc: PC): PC {
    const found: Finding[] = [];
    diagnose({ inv: fixtures.atlas.inv, snap: null, facts: null, events: this.listOf(), now: Date.now() }, (f) => found.push(f));
    return { ...pc, issues: [...(pc.issues ?? []).filter((i) => i.severity === "info"), ...found.filter((f) => f.id.startsWith("shutdowns"))] };
  }
  watch(id: string, cb: (pc: PC) => void) {
    const wrapped = (pc: PC) => { this.last = pc; cb(this.with(pc)); };
    this.seen.add(wrapped);
    const end = super.watch(id, wrapped);
    return () => { this.seen.delete(wrapped); end(); };
  }
  again(t: number) { this.stops = [t, ...this.stops]; this.seen.forEach((f) => f(this.last!)); }
}

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(cleanup);

const TITLE = "The PC turned off without shutting down 5 times";
const row = () => [...document.querySelectorAll<HTMLElement>(".f-todo-row")].find((b) => /turned off without shutting down/.test(b.textContent!));

describe("Sudden shutdowns", () => {
  it("are on Home, open what to check on the Events page, and come back after Mark done when it happens again", async () => {
    const client = new Stopped();
    render(<RigApp client={client} />);
    await waitFor(() => expect(row()?.textContent).toContain(TITLE), { timeout: 5000 });
    expect(row()!.textContent).toContain("See what to check");
    fireEvent.click(row()!);
    const card = within((await screen.findByRole("heading", { level: 2, name: /Sudden shutdowns/ }, { timeout: 5000 })).closest("section")!);
    expect(card.getByText(`${TITLE} in 30 days`)).toBeTruthy();
    expect(card.getByText("2 of the 5 came while it was going to sleep or asleep.")).toBeTruthy();
    const steps = card.getAllByRole("listitem");
    expect(steps[0].textContent).toMatch(/^Check the power lead and the power supply/);
    expect(within(steps[0]).getByRole("button", { name: "See which cables go where" })).toBeTruthy();
    // The log under it counts the same five, one row each.
    expect(document.querySelector(".lg-tile.look .lg-tile-n")!.textContent).toBe("5");

    fireEvent.click(card.getByRole("button", { name: "Mark done" }));
    expect(card.getByText("Marked done. Rig says so on Home if it happens again.")).toBeTruthy();
    await act(async () => { location.hash = "overview"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    await screen.findByText("Things to look at");
    expect(row()).toBeUndefined();
    act(() => client.again(Date.now() - 20 * 60_000));
    await waitFor(() => expect(row()?.textContent).toContain("turned off without shutting down 6 times"));
  }, 30_000);
});

describe("The nights", () => {
  it("show when the PC slept, also when Windows doesn't know what woke it", async () => {
    const night = new Date(); night.setDate(night.getDate() - 2); night.setHours(23, 0, 0, 0);
    const client = new DemoClient();
    const read = client.sleepWake!.bind(client);
    client.sleepWake = async (id: string): Promise<SleepWakeView> => ({ ...await read(id), wakes: [{ t: night.getTime() + 8 * 36e5, name: "Windows didn't say what", kind: "unknown", night: false, slept: night.getTime() }] });
    localStorage.setItem("rig.pc", "demo-atlas");
    location.hash = "sleep";
    render(<RigApp client={client} />);
    const list = within(await screen.findByRole("list", { name: "Wakes in the last 7 nights" }, { timeout: 5000 }));
    expect(list.getAllByRole("listitem").filter((n) => /asleep 8 h/.test(n.getAttribute("aria-label")!))).toHaveLength(1);
    expect(document.querySelectorAll(".sw-track .sw-slept")).toHaveLength(1);
  }, 20_000);
});
