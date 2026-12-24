// A laptop's battery on its part page: the battery drawn as wide as what it held new, what the nights and weeks took from
// it, and changes that stretch it, each through the usual review. Desktops show none of it.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient, fixtures } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = "pc"; localStorage.clear(); window.scrollTo = () => {}; DemoClient.pace = 0; });
afterEach(() => cleanup());

const cell = () => document.querySelector<HTMLElement>(".cell")!;
/** How much of the drawn battery is blue, of what it held new. */
const filled = () => Number(/scaleX\(([\d.]+)\)/.exec(cell().querySelector<HTMLElement>(".cell-fill")!.style.transform)![1]);
const savers = () => screen.getByRole("list", { name: "Ways to make the battery last longer" });

describe("The battery on a laptop", { timeout: 25000 }, () => {
  it("shows the charge, the time left, today's story and ways to stretch it", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    render(<RigApp client={new DemoClient()} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Battery/ }, { timeout: 10000 }));
    expect(await screen.findByRole("tab", { name: "Specs", selected: true })).toBeTruthy();
    // The charge, the time left and what it draws, on the battery itself.
    expect(cell().querySelector(".cell-in p")!.textContent).toMatch(/^58%(\d+ h )?\d+ min left, using [\d.]+ W$/);
    const today = screen.getByRole("region", { name: "Today on battery" }).textContent;
    expect(today).toMatch(/Used in 2 h [12]0 min100% to 58%/);
    expect(today).toMatch(/Busy then(Teams, Chrome|Chrome, Teams)/);
    expect(within(savers()).getAllByRole("listitem").map((li) => li.querySelector(".row-title")!.textContent)).toEqual([
      "Turn off processor boost on battery", "Turn the screen off after 5 minutes on battery", "Sleep after 15 minutes on battery", "Stop charging at 80%",
    ]);
  });

  it("reviews a saver before anything changes, and it leaves the list once made", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    render(<RigApp client={new DemoClient()} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Battery/ }, { timeout: 10000 }));
    fireEvent.click(await screen.findByRole("button", { name: "Review: Turn the screen off after 5 minutes on battery" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("Turn off the screen after (plugged in / battery)")).toBeTruthy();
    expect(within(sheet).getByText("10 minutes / 15 minutes")).toBeTruthy();
    expect(within(sheet).getByText("10 minutes / 5 minutes")).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Review: Turn the screen off after 5 minutes on battery" })).toBeNull(), { timeout: 5000 });
    expect(within(savers()).getAllByRole("listitem")).toHaveLength(3);
  });

  it("opens a worn battery's finding on the battery's own replacement", async () => {
    // A battery worn under 70%, built for this test from the demo laptop.
    const kept = fixtures.pebble.inv.battery;
    fixtures.pebble.inv.battery = { designWh: 75, fullWh: 45, cycles: 820 };
    try {
      location.hash = "";
      localStorage.setItem("rig.pc", "demo-pebble");
      render(<RigApp client={new DemoClient()} />);
      fireEvent.click(await screen.findByRole("button", { name: /^Battery holds 60% of its original charge/ }, { timeout: 10000 }));
      expect(await screen.findByRole("tab", { name: "Upgrade", selected: true })).toBeTruthy();
      expect(location.hash).toBe("#pc/battery");
      expect(await screen.findByText("Replace the battery")).toBeTruthy();
    } finally {
      fixtures.pebble.inv.battery = kept;
    }
  });

  it("shows nothing of it on a desktop", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByRole("button", { name: /^Processor/ }, { timeout: 10000 });
    expect(screen.queryByRole("button", { name: /^Battery/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Processor/ }));
    await screen.findByRole("tab", { name: "Specs" });
    expect(document.querySelector(".cell")).toBeNull();
    expect(screen.queryByText("While asleep")).toBeNull();
  });
});

describe("Stopping charging short of full", { timeout: 25000 }, () => {
  const openBattery = async (pc: string) => {
    localStorage.setItem("rig.pc", pc);
    render(<RigApp client={new DemoClient()} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Battery/ }, { timeout: 10000 }));
    await screen.findByRole("tab", { name: "Specs", selected: true });
  };

  it("says so on the laptop whose maker's app holds it at 80%, and offers nothing more", async () => {
    await openBattery("demo-comet");
    expect(cell().textContent).toContain("Plugged in, stops at 80%");
    // The dashed line stands at 80% of what it holds now, not of what it held new.
    const held = 68.9 / 73;
    expect(parseFloat(cell().querySelector<HTMLElement>(".cell-stop")!.style.left)).toBeCloseTo(80 * held, 0);
    expect(screen.queryByText(/^Stop charging/)).toBeNull();
  });

  it("on the laptop that sits at 100% on the charger, names its maker's app and asks about it, since Rig can't set it there", async () => {
    await openBattery("demo-pebble");
    expect(cell().querySelector(".cell-stop")).toBeNull();
    const row = within(savers()).getAllByRole("listitem").at(-1)!;
    expect(within(row).getByText("Stop charging at 80%")).toBeTruthy();
    expect(within(row).getByText("Plugged in at 100% most of the time. Set it in MyASUS.")).toBeTruthy();
    expect(within(row).queryByRole("button", { name: /^Review/ })).toBeNull();
    fireEvent.click(within(row).getByRole("button", { name: "Ask about it: Stop charging at 80%" }));
    expect(await screen.findByText(/^My ASUS laptop is plugged in at 100% most of the time\. How do I make it stop charging at 80% in MyASUS/)).toBeTruthy();
  });

  it("on an HP, reviews the firmware change on its own card, sets it once approved, and lists it in Changes", async () => {
    // The demo laptop made an HP for this test: Rig sets the limit through HP's own firmware tools.
    const kept = fixtures.pebble.inv.machine.manufacturer;
    fixtures.pebble.inv.machine.manufacturer = "HP";
    try {
      await openBattery("demo-pebble");
      fireEvent.click(screen.getByRole("button", { name: "Review: Stop charging at 80%" }));
      expect(await screen.findByRole("heading", { name: "Changes Battery charge limit in firmware" })).toBeTruthy();
      expect(screen.getByText("This changes a firmware setting.")).toBeTruthy();
      expect(screen.getByText("Stops charging short of full while it's plugged in, so the battery wears more slowly.")).toBeTruthy();
      // Nothing is set until the person types the word and applies.
      expect(cell().querySelector(".cell-stop")).toBeNull();
      fireEvent.change(screen.getByLabelText(/to turn on Apply/), { target: { value: "firmware" } });
      fireEvent.click(screen.getByRole("button", { name: "Apply" }));
      expect(await screen.findByText("Charge limit set. It applies at the next restart, and you can undo it from Changes.", {}, { timeout: 4000 })).toBeTruthy();
      await waitFor(() => expect(cell().querySelector(".cell-stop")).toBeTruthy());
      expect(screen.queryByText("Stop charging at 80%")).toBeNull();
      fireEvent.click(screen.getByRole("link", { name: /^Changes/ }));
      await screen.findByRole("heading", { level: 1, name: "Changes" });
      expect(await screen.findByText("Stop charging at 80%", {}, { timeout: 4000 })).toBeTruthy();
    } finally {
      fixtures.pebble.inv.machine.manufacturer = kept;
    }
  });
});

describe("How much battery each sleep used", { timeout: 25000 }, () => {
  const openBattery = async (pc: string) => {
    localStorage.setItem("rig.pc", pc);
    render(<RigApp client={new DemoClient()} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Battery/ }, { timeout: 10000 }));
    await screen.findByRole("tab", { name: "Specs", selected: true });
  };

  it("draws the gaming laptop's bad night against a usual one, with what woke it and a next step", async () => {
    await openBattery("demo-comet");
    const night = screen.getByRole("region", { name: "Last night" });
    expect(within(night).getByRole("img").getAttribute("aria-label")).toBe("9 h 20 min asleep, 80% to 41%. Usual is 71%.");
    expect(night.textContent).toContain("−39%");
    // Why is one press away, with what to do about it.
    const woke = within(night).getByRole("button", { name: "Wi-Fi woke it 14 times" }), why = document.getElementById(woke.getAttribute("aria-controls")!)!;
    expect(why.hidden).toBe(true);
    fireEvent.click(woke);
    expect(why.hidden).toBe(false);
    expect(why.textContent).toMatch(/It woke 14 times for its Wi-Fi adapter, MediaTek Wi-Fi 7 MT7925\..*Windows lets a Wi-Fi adapter wake the laptop to stay connected\./);
    // The week's other sleep, without a flag.
    const others = within(screen.getByRole("region", { name: "Other sleeps" }));
    expect(others.getByText("2 h 30 min, used 2%")).toBeTruthy();
    // The change that fits comes first among the savers, through the usual review.
    expect(within(savers()).getAllByRole("listitem")[0].querySelector(".row-title")!.textContent).toBe("Hibernate after 3 hours asleep on battery");
    fireEvent.click(within(night).getByRole("button", { name: "Ask about it" }));
    expect(await screen.findByText(/^My laptop woke 14 times overnight for its Wi-Fi adapter \(MediaTek Wi-Fi 7 MT7925\) and used 39% of its battery asleep\./)).toBeTruthy();
  });

  it("opens the fix from the line under its name", async () => {
    await openBattery("demo-comet");
    fireEvent.click(screen.getByRole("button", { name: "Fix it" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("says so on Home in Things to look at, once", async () => {
    location.hash = "";
    localStorage.setItem("rig.pc", "demo-comet");
    render(<RigApp client={new DemoClient()} />);
    const todo = within((await screen.findByText("Things to look at", undefined, { timeout: 10000 })).closest("section")!);
    expect(await todo.findByText("Used 39% of the battery asleep last night")).toBeTruthy();
    expect(screen.queryByText("Used 39% asleep last night")).toBeNull();
  });

  it("shows the other laptop's ordinary week calmly, with nothing flagged", async () => {
    await openBattery("demo-pebble");
    const sleeps = [...screen.getByRole("region", { name: "While asleep" }).querySelectorAll("dd")].map((d) => d.textContent!);
    expect(sleeps).toHaveLength(5);
    for (const t of sleeps) expect(t).toMatch(/^\d+ h( \d+ min)?, used [4-7]%/);
    expect(document.querySelector(".night")).toBeNull();
    expect(screen.queryByText("Hibernate after 3 hours asleep on battery")).toBeNull();
  });
});

describe("The battery's page", { timeout: 25000 }, () => {
  const openBattery = async (pc: string, client = new DemoClient()) => {
    localStorage.setItem("rig.pc", pc);
    render(<RigApp client={client} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Battery/ }, { timeout: 10000 }));
    return screen.findByRole("tabpanel");
  };

  it("puts the battery first, under the name, with no 3D picture to scroll past on a phone", async () => {
    const panel = await openBattery("demo-pebble");
    expect(screen.queryByRole("region", { name: "3D view" })).toBeNull();
    expect(document.querySelector(".part-page canvas")).toBeNull();
    expect(panel.querySelector(".lp")!.firstElementChild!.contains(cell())).toBe(true);
    expect(document.querySelector(".part-status")!.textContent).toBe("Holds 89% of new");
  });

  it("draws what's in it, and what's gone for good, against what it held new", async () => {
    await openBattery("demo-pebble");
    // 58% of the 66.8 Wh it holds, of the 75.0 Wh it held.
    expect(filled()).toBeCloseTo(0.58 * (66.8 / 75.0), 2);
    expect(parseFloat(cell().querySelector<HTMLElement>(".cell-gone")!.style.left)).toBeCloseTo((66.8 / 75.0) * 100, 0);
    expect(cell().querySelector(".cell-ends")!.textContent).toMatch(/^38\.\d Whin it now66\.8 Whholds now.*75\.0 Whnew$/);
  });

  it("reads each week of its report with the arrow keys", async () => {
    await openBattery("demo-comet");
    const week = screen.getByRole("slider", { name: "Week" }), says = () => week.getAttribute("aria-valuetext");
    expect(says()).toMatch(/^Now, held 68\.9 Wh/);
    fireEvent.keyDown(week, { key: "ArrowLeft" });
    expect(says()).toMatch(/^[A-Z][a-z]+ \d+, held [\d.]+ Wh/);
    fireEvent.keyDown(week, { key: "Home" });
    expect(week.getAttribute("aria-valuenow")).toBe("0");
    fireEvent.blur(week);
    expect(says()).toMatch(/^Now/);
  });

  it("leaves out what's new and what's gone when Windows doesn't say what it held new", async () => {
    const client = new DemoClient(), watch = client.watch.bind(client);
    client.watch = (id, cb) => watch(id, (pc) => cb({ ...pc, units: pc.units?.map((u) => (u.part === "battery" ? { ...u, facts: { "battery.full": "66.8 Wh" }, missing: {} } : u)), parts: { ...pc.parts, battery: { ...pc.parts!.battery, specs: [] } } }));
    await openBattery("demo-pebble", client);
    await waitFor(() => expect(cell().querySelector(".cell-gone")).toBeNull());
    expect(cell().querySelector(".cell-ends")!.textContent).toMatch(/^[\d.]+ Whin it now66\.8 Whholds full$/);
    expect(filled()).toBeCloseTo(0.58, 2);
  });
});
