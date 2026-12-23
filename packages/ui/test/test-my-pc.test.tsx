// "Test my PC", My PC's Test tab, from the demo. Atlas's system drive (a 990 PRO) sits in a slot that gives it 2 of its 4
// lanes, so it reads at half the speed it should; its processor throttles at its 89°C limit after 40 seconds of load,
// while its graphics card holds its clock. Ask can propose a test as a card, which runs only once Start is pressed.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

async function openTab(client: DemoClient = new DemoClient()) {
  location.hash = "test";
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  return client;
}
/** A drive's box on the tab, by the start of the line under its name ("C: · NVMe SSD"). */
const driveCard = async (cap: string) => {
  const list = await screen.findByRole("list", { name: "Drives to test" });
  return within(list).getAllByRole("listitem").find((li) => li.querySelector(".pt-cap")?.textContent?.startsWith(cap)) as HTMLElement;
};

describe("the Test tab", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; DemoClient.pace = 0; });
  afterEach(() => { cleanup(); DemoClient.pace = 1; });

  it("is a tab of My PC, and says what needs a look first", async () => {
    await openTab();
    expect(await screen.findByRole("heading", { level: 2, name: "2 things to look at" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Test" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Drive speed", "Under load"]);
  });

  it("shows each drive's speed against what a drive like it should do, and why the slow one is slow", async () => {
    await openTab();
    const ssd = within(await driveCard("C:"));
    expect(ssd.getByText("C: · NVMe SSD · PCIe 4.0 x2 of x4")).toBeTruthy();
    expect(ssd.getByText("Running at about half the speed it should")).toBeTruthy();
    expect(ssd.getByRole("img", { name: /^Read: 3,380 MB\/s\. A drive like it: about 7,000 MB\/s; this slot carries about 3,500\.$/ })).toBeTruthy();
    expect(ssd.getByText("PCIe 4.0 x4 NVMe: about 7,000 MB/s")).toBeTruthy();
    expect(ssd.getByText("This slot (PCIe 4.0 x2): about 3,500")).toBeTruthy();
    const why = within(ssd.getByRole("list", { name: "Why 990 PRO 2 TB is slow" }));
    expect(why.getByText("It runs on 2 of its 4 lanes, which carry about 3,500 MB/s at most.")).toBeTruthy();
    expect(why.getByText(/Move it to an M\.2 slot that gives it all 4 lanes/)).toBeTruthy();
    const hdd = within(await driveCard("D:"));
    expect(hdd.getByText("As fast as it should be")).toBeTruthy();
    expect(hdd.queryByRole("list", { name: /is slow$/ })).toBeNull();
  });

  it("says so when the PC turned off during the load test, how warm it was, and opens what to do", async () => {
    const client = new DemoClient();
    const at = Date.now() - 3600_000;
    client.watchTests = (_id, cb) => {
      cb({ results: [{ kind: "load", id: "t-off", at, target: "gpu", minutes: 5, ranFor: 125, stopped: "off", off: { at: at + 130_000, hottest: 71 }, samples: [], parts: [], events: [] }] });
      return () => {};
    };
    await openTab(client);
    expect(await screen.findByRole("heading", { level: 2, name: "1 thing to look at" })).toBeTruthy();
    const off = within(screen.getByRole("region", { name: /^The PC turned off/ }));
    expect(off.getByText(/^Nothing went over 71°C until then\. That points at power more than heat: a power supply/)).toBeTruthy();
    fireEvent.click(off.getByRole("button", { name: "See what to do" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("shows how each part held up under load, with its figures, what to do and the readings over the test", async () => {
    await openTab();
    const cpu = within(await screen.findByRole("region", { name: "Processor: Throttled at 89°C after 40 s" }));
    expect(cpu.getByText("Its clock fell from 5.05 GHz to 4.40 GHz to keep it under its limit, so it's slower than it should be.")).toBeTruthy();
    expect(cpu.getByText("limit 89°C")).toBeTruthy();
    expect(cpu.getByText("from 5.05 GHz")).toBeTruthy();
    expect(within(cpu.getByRole("list", { name: "What to do" })).getAllByRole("listitem")[0].textContent).toBe("Clean the dust from the cooler and the case's filters.");
    const gpu = within(screen.getByRole("region", { name: "Graphics card: Held its clock: 2,640 MHz" }));
    expect(gpu.queryByRole("list", { name: "What to do" })).toBeNull();
    expect(screen.getByRole("img", { name: "Processor: Throttled at 89°C after 40 s. Graphics card: Held its clock: 2,640 MHz." })).toBeTruthy();
    expect(screen.getByText("Processor slowed, 40 s")).toBeTruthy();
  });

  it("draws a clock that held as a flat line, and names the two limits once, apart from the readings", async () => {
    await openTab();
    const chart = await screen.findByRole("img", { name: /^Processor: Throttled at 89°C/ });
    // The graphics card held 2,640 MHz within 15 MHz: its clock line stays in a thin band, not across the whole lane.
    const gpuClock = chart.querySelectorAll("path.tc-line.is-gpu")[1].getAttribute("d")!;
    const ys = [...gpuClock.matchAll(/[ML][\d.]+,([\d.]+)/g)].map((m) => Number(m[1]));
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(15);
    // The processor's clock fell 650 MHz, which still fills its lane.
    const cpuYs = [...chart.querySelectorAll("path.tc-line.is-cpu")[1].getAttribute("d")!.matchAll(/[ML][\d.]+,([\d.]+)/g)].map((m) => Number(m[1]));
    expect(Math.max(...cpuYs) - Math.min(...cpuYs)).toBeGreaterThan(40);
    // Both limits are named once, beside the title, not on the lines where they'd cover the readings named there.
    expect([...chart.querySelectorAll(".tc-title")].map((t) => t.textContent)).toEqual(["Temperaturedashed: limits, processor 89°C, graphics card 90°C", "Clock", "Power"]);
    expect(chart.querySelectorAll(".tc-limit text")).toHaveLength(0);
  });

  it("a drive test runs on a press, and its result takes the old one's place", async () => {
    await openTab();
    const hdd = await driveCard("D:");
    expect(within(hdd).getByText(/^Tested [23] days ago$/)).toBeTruthy();
    fireEvent.click(within(hdd).getByRole("button", { name: /^Test again: D:/ }));
    await waitFor(() => expect(within(hdd).getByText("Tested 1 minute ago")).toBeTruthy());
    expect(within(hdd).getByText("As fast as it should be")).toBeTruthy();
    const older = within(screen.getByRole("list", { name: "Earlier tests" }));
    expect(older.getByText(/^Speed test of D: \(/)).toBeTruthy();
  });

  it("a load test is picked, started and can be stopped part way, keeping what it measured", async () => {
    await openTab();
    DemoClient.pace = 0.05;
    const setup = (await screen.findByRole("button", { name: "Start load test" })).closest(".pt-setup") as HTMLElement;
    fireEvent.click(within(setup).getByRole("button", { name: "Processor" }));
    fireEvent.click(within(setup).getByRole("button", { name: "10 min" }));
    expect(within(setup).getByText("Works the processor flat out and watches temperature, clock and fans.")).toBeTruthy();
    expect(within(setup).getByText("Works your processor flat out for 10 minutes. Fans get loud and it gets warm. Save your work first: a weak power supply can turn it off.")).toBeTruthy();
    fireEvent.click(within(setup).getByRole("button", { name: "Start load test" }));
    const stop = await screen.findByRole("button", { name: "Stop test" });
    expect(screen.getByText("Running")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Load test progress" })).toBeTruthy();
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    fireEvent.click(stop);
    expect(await screen.findByText(/You stopped it after/)).toBeTruthy();
    expect(screen.getByRole("region", { name: /^Processor: / })).toBeTruthy();
    expect(screen.queryByRole("region", { name: /^Graphics card: / })).toBeNull();
  }, 15_000);

  it("is opened from Tune and from each drive's sheet on Storage", { timeout: 20_000 }, async () => {
    location.hash = "tune";
    render(<RigApp client={new DemoClient()} />);
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    fireEvent.click(await screen.findByRole("button", { name: "Test my PC" }));
    expect(await screen.findByRole("heading", { level: 2, name: "2 things to look at" })).toBeTruthy();
    expect(location.hash).toBe("#test");
    cleanup();
    location.hash = "pc/ssd";
    render(<RigApp client={new DemoClient()} />);
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    fireEvent.click((await screen.findByText(/990 PRO 2 TB/, { selector: ".st-name" })).closest("button")!);
    const link = await screen.findByRole("link", { name: /^Test the speed of .*990 PRO/ });
    expect(link.getAttribute("href")).toBe("#test");
  });

  it("on the website, says tests run in the Rig app on the PC", async () => {
    const web = new DemoClient();
    (web as unknown as Record<string, unknown>).watchTests = undefined;
    (web as unknown as Record<string, unknown>).startTest = undefined;
    await openTab(web);
    expect(await screen.findByRole("heading", { level: 2, name: "Test Atlas from the Rig app on it" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start load test" })).toBeNull();
  });
});

describe("a test from Ask", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; DemoClient.pace = 0; });
  afterEach(() => { cleanup(); DemoClient.pace = 1; });

  it("is a card that says what it costs, and runs only once Start is pressed", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const box = await screen.findByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "Is my SSD as fast as it should be?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    const card = within(await screen.findByRole("region", { name: "Speed test of C: (990 PRO 2 TB)" }));
    expect(card.getByText("Measures how fast the drive reads and writes.")).toBeTruthy();
    expect(card.getByText("Low")).toBeTruthy();
    expect(card.getByText(/Changes nothing: Rig writes a 1 GB file, reads it back and deletes it\./)).toBeTruthy();
    expect(card.queryByText(/MB\/s/)).toBeNull();
    fireEvent.click(card.getByRole("button", { name: "Start" }));
    const done = within(await screen.findByRole("region", { name: "Speed test of C: (990 PRO 2 TB)" }));
    await waitFor(() => expect(done.getByText("Running at about half the speed it should")).toBeTruthy());
    expect(done.getByRole("button", { name: "Open Test my PC" })).toBeTruthy();
  });

  it("Not now leaves it unrun", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const box = await screen.findByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "Is my processor throttling?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    const card = within(await screen.findByRole("region", { name: "Load test: processor and graphics card, 3 minutes" }));
    expect(card.getByText(/Fans get loud and it gets warm/)).toBeTruthy();
    fireEvent.click(card.getByRole("button", { name: "Not now" }));
    expect(card.getByText("Not run. You can start it any time from My PC, Test.")).toBeTruthy();
    expect(card.queryByRole("button", { name: "Start" })).toBeNull();
  });
});
