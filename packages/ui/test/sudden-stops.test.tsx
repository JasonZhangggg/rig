// Five sudden shutdowns, as on a real PC: Home says so and opens what to check, in order, with no AI; the person can say
// which ones they can explain; marking it done clears it, and the next shutdown brings it back.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanEvents, explainStop, oneEach, withExplained, type StopReason, type StopsExplained, type PC, type PCEvent, type RawEvent, type SleepWakeView, diagnose, type Finding } from "@rig/core";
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
  private said: StopsExplained = {};
  private listOf(): PCEvent[] { return withExplained(oneEach(cleanEvents(this.stops.flatMap((t, i) => stop(t, i < 2 ? 4 : 0)))), this.said); }
  async explainStop(_id: string, at: number, why: StopReason | null) { this.said = explainStop(this.said, at, why, Date.now()); this.seen.forEach((f) => f(this.last!)); }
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
  it("are on Home, say what to check in order, and come back after Mark done when it happens again", async () => {
    const client = new Stopped();
    render(<RigApp client={client} />);
    await waitFor(() => expect(row()?.textContent).toContain(TITLE), { timeout: 5000 });
    expect(row()!.textContent).toContain("See what to do");
    fireEvent.click(row()!);
    const card = within(await screen.findByRole("dialog", { name: TITLE }, { timeout: 5000 }));
    expect(await card.findByText("2 of the 5 came while it was going to sleep or asleep.")).toBeTruthy();
    expect(card.getByText("None for 2 days. Two weeks without one would say it's fixed.")).toBeTruthy();
    const steps = [...card.getByRole("region", { name: /What to check/ }).querySelectorAll("li")];
    expect(steps[0].textContent).toMatch(/^Check the power lead and the power supply/);
    expect(within(steps[0]).getByRole("button", { name: "See which cables go where" })).toBeTruthy();
    // The first few only, the rest a press away.
    expect(steps.length).toBeLessThan(6);
    fireEvent.click(card.getByRole("button", { name: /more to try/ }));
    expect(card.getByText("Test the memory")).toBeTruthy();

    fireEvent.click(card.getByRole("button", { name: "Mark done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(row()).toBeUndefined();
    act(() => client.again(Date.now() - 20 * 60_000));
    await waitFor(() => expect(row()?.textContent).toContain("turned off without shutting down 6 times"));
  }, 30_000);

  it("leave out the ones the person can explain, on Home and in the log", async () => {
    render(<RigApp client={new Stopped()} />);
    await waitFor(() => expect(row()?.textContent).toContain(TITLE), { timeout: 5000 });
    fireEvent.click(row()!);
    const card = within(await screen.findByRole("dialog"));
    fireEvent.click(await card.findByRole("button", { name: "Do you know what any of them were?" }));
    const picks = card.getAllByRole("combobox");
    expect(picks).toHaveLength(5);
    fireEvent.change(picks[0], { target: { value: "power" } });
    await waitFor(() => expect(row()?.textContent).toContain("4 times"));
    await card.findByRole("heading", { name: "The PC turned off without shutting down 4 times" });
    fireEvent.click(card.getByRole("button", { name: "Close" }));
    await act(async () => { location.hash = "events"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    // The count says four; the row stays, with what it was.
    expect(await screen.findByText("Unexpected shutdown. The power went out.", {}, { timeout: 5000 })).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Show only" })).getByRole("button", { name: /^Unexpected shutdowns/ }).textContent).toBe("Unexpected shutdowns4");
    fireEvent.click(within(screen.getByRole("list", { name: "What Rig found" })).getAllByRole("button", { name: "See what to do" })[0]);
    expect(await screen.findByRole("dialog", { name: "The PC turned off without shutting down 4 times" })).toBeTruthy();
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
