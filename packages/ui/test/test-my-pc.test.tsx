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
const driveRow = async (letter: string) => within(await screen.findByRole("list", { name: "Drives to test" })).getAllByRole("listitem").find((li) => li.querySelector("b")?.textContent?.endsWith(`(${letter}:)`)) as HTMLElement;
/** Presses a line and gives its sheet. */
const sheetOf = async (row: HTMLElement) => {
  fireEvent.click(row.querySelector(".dv-find")!);
  return within(await screen.findByRole("dialog"));
};
const partRow = async (part: string) => within(await screen.findByRole("list", { name: "The last load test" })).getAllByRole("listitem").find((li) => li.querySelector("b")?.textContent === part) as HTMLElement;

describe("the Test tab", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; DemoClient.pace = 0; });
  afterEach(() => { cleanup(); DemoClient.pace = 1; });

  it("is a tab of My PC, and says what needs a look first", async () => {
    await openTab();
    expect(await screen.findByRole("heading", { level: 2, name: "2 things need a look" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Test" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Drive speed", "Under load"]);
  });

  it("shows each drive's speed against what a drive like it should do, and why the slow one is slow", async () => {
    await openTab();
    const row = await driveRow("C");
    expect(row.textContent).toContain("Running at about half the speed it should. It runs on 2 of its 4 lanes");
    expect(within(row).getByRole("img", { name: "Needs a look:" })).toBeTruthy();
    const hdd = await driveRow("D");
    expect(hdd.textContent).toContain("As fast as it should be. Reads at 178 MB/s.");
    expect(within(hdd).queryByRole("img")).toBeNull();
    const ssd = await sheetOf(row);
    expect(ssd.getByText(/^NVMe SSD, PCIe 4\.0 x2 of x4, tested [23] days ago$/)).toBeTruthy();
    expect(ssd.getByRole("img", { name: /^Read: 3,380 MB\/s\. A drive like it: about 7,000 MB\/s; this slot carries about 3,500\.$/ })).toBeTruthy();
    expect(ssd.getByText("PCIe 4.0 x4 NVMe: about 7,000 MB/s")).toBeTruthy();
    expect(ssd.getByText("This slot (PCIe 4.0 x2): about 3,500")).toBeTruthy();
    const why = within(ssd.getByRole("list", { name: "Why 990 PRO 2 TB is slow" }));
    expect(why.getByText("It runs on 2 of its 4 lanes, which carry about 3,500 MB/s at most.")).toBeTruthy();
    expect(why.getByText(/Move it to an M\.2 slot that gives it all 4 lanes/)).toBeTruthy();
  });

  it("a slow drive's sheet leads to the board's slots, and to what can be cleared", async () => {
    await openTab(new DemoClient({ atlasFull: true }));
    const ssd = await sheetOf(await driveRow("C"));
    expect(ssd.getByRole("button", { name: "See what to clear" })).toBeTruthy();
    fireEvent.click(ssd.getByRole("button", { name: "See your board's slots" }));
    await waitFor(() => expect(location.hash).toBe("#pc/motherboard"));
  });

  it("says so when the PC turned off during the load test, how warm it was, and opens what to do", async () => {
    const client = new DemoClient();
    const at = Date.now() - 3600_000;
    client.watchTests = (_id, cb) => {
      cb({ results: [{ kind: "load", id: "t-off", at, target: "gpu", minutes: 5, ranFor: 125, stopped: "off", off: { at: at + 130_000, hottest: 71 }, samples: [], parts: [], events: [] }] });
      return () => {};
    };
    await openTab(client);
    expect(await screen.findByRole("heading", { level: 2, name: "One thing needs a look" })).toBeTruthy();
    const off = within(within(screen.getByRole("list", { name: "The last load test" })).getAllByRole("listitem")[0]);
    expect(off.getByText(/^The PC turned off/)).toBeTruthy();
    expect(off.getByText(/^Nothing went over 71°C until then\. That points at power more than heat: a power supply/)).toBeTruthy();
    fireEvent.click(off.getByRole("button", { name: "See what to do" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  // It has no part's row, which is where every other test's readings open from, so its chart had nowhere to show.
  it("opens the readings up to when the PC turned off", async () => {
    const client = new DemoClient();
    const at = Date.now() - 3600_000;
    const samples = Array.from({ length: 25 }, (_, i) => ({ s: i * 5, cpuTemp: 60 + i / 2, cpuClock: 4600, gpuTemp: 55 + i / 2, gpuClock: 1900 }));
    client.watchTests = (_id, cb) => {
      cb({ results: [{ kind: "load", id: "t-off", at, target: "both", minutes: 5, ranFor: 125, stopped: "off", off: { at: at + 130_000, hottest: 72 }, samples, parts: [], events: [] }] });
      return () => {};
    };
    await openTab(client);
    const row = within(await screen.findByRole("list", { name: "The last load test" })).getAllByRole("listitem")[0];
    fireEvent.click(within(row).getByRole("button", { name: /^Needs a look:.*The PC turned off/ }));
    const sheet = within(await screen.findByRole("dialog", { name: /^The PC turned off/ }));
    expect(sheet.getByRole("heading", { name: "Over the test" })).toBeTruthy();
    expect(sheet.getByRole("img", { name: /^The PC turned off/ })).toBeTruthy();
    expect(sheet.getByText(/^Nothing went over 72°C until then\./)).toBeTruthy();
    fireEvent.click(sheet.getByRole("button", { name: "See what to do" }));
    await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
    expect(screen.queryByRole("heading", { name: "Over the test" })).toBeNull();
  });

  it("shows how each part held up under load, with its figures, what to do and the readings over the test", async () => {
    await openTab();
    const row = await partRow("Processor"), gpuRow = await partRow("Graphics card");
    expect(row.textContent).toContain("Slowed down at 89°C after 40 s.");
    expect(gpuRow.textContent).toContain("Ran at full speed: 2,640 MHz.");
    const cpu = await sheetOf(row);
    expect(cpu.getByRole("button", { name: "Test again" })).toBeTruthy();
    expect(cpu.getByText("Its clock fell from 5.05 GHz to 4.40 GHz to keep it under its limit, so it's slower than it should be.")).toBeTruthy();
    expect(cpu.getByText("limit 89°C")).toBeTruthy();
    expect(cpu.getByText("from 5.05 GHz")).toBeTruthy();
    expect(within(cpu.getByRole("list", { name: "What to do" })).getAllByRole("listitem")[0].textContent).toBe("Clean the dust from the cooler and the case's filters.");
    expect(cpu.getByRole("img", { name: "Processor: Slowed down at 89°C after 40 s. Graphics card: Ran at full speed: 2,640 MHz." })).toBeTruthy();
    expect(cpu.getByText("Processor slowed, 40 s")).toBeTruthy();
    fireEvent.click(cpu.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await sheetOf(gpuRow)).queryByRole("list", { name: "What to do" })).toBeNull();
  });

  it("draws a clock that held as a flat line, and names the two limits once, apart from the readings", async () => {
    await openTab();
    await sheetOf(await partRow("Processor"));
    const chart = await screen.findByRole("img", { name: /^Processor: Slowed down at 89°C/ });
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
    const hdd = await driveRow("D");
    expect(screen.queryByText("Earlier tests")).toBeNull();
    fireEvent.click(within(hdd).getByRole("button", { name: /^Test again: D:/ }));
    // The old result has gone to the earlier ones, so what the line says now is the new one's.
    const earlier = (await screen.findByText("Earlier tests")).closest("li")!;
    const sheet = await sheetOf(await driveRow("D"));
    expect(sheet.getByText(/tested 1 minute ago$/)).toBeTruthy();
    expect(sheet.getByText("As fast as it should be.")).toBeTruthy();
    fireEvent.click(sheet.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await sheetOf(earlier);
    const older = within(screen.getByRole("list", { name: "Earlier tests" }));
    expect(older.getByText(/^Speed test of D: \(/)).toBeTruthy();
  });

  it("a load test is picked, started and can be stopped part way, keeping what it measured", async () => {
    await openTab();
    DemoClient.pace = 0.05;
    const setup = (await screen.findByRole("button", { name: "Start load test" })).closest(".pt-setup") as HTMLElement;
    fireEvent.click(within(setup).getByRole("button", { name: "Processor" }));
    fireEvent.click(within(setup).getByRole("button", { name: "10 min" }));
    expect(within(setup).getByText("Works your processor flat out for 10 minutes. Fans get loud and it gets warm. Save your work first: a weak power supply can turn it off.")).toBeTruthy();
    fireEvent.click(within(setup).getByRole("button", { name: "Start load test" }));
    const stop = await screen.findByRole("button", { name: "Stop test" });
    expect(screen.getByText("Running")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Load test progress" })).toBeTruthy();
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    fireEvent.click(stop);
    expect(await screen.findByText(/You stopped it after/)).toBeTruthy();
    expect(await partRow("Processor")).toBeTruthy();
    expect(await partRow("Graphics card")).toBeUndefined();
  }, 15_000);

  it("says so before a load test when this PC has been turning off by itself, and to test one part at a time", async () => {
    location.hash = "test";
    render(<RigApp client={new DemoClient({ stops: true })} />);
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const setup = within((await screen.findByRole("button", { name: "Start load test" })).closest(".pt-setup") as HTMLElement);
    expect(setup.getByText(/turned off without shutting down \d times, and this may make it do it again, so save your work first\. Test one part at a time: the one it turns off on is where to look\.$/)).toBeTruthy();
    fireEvent.click(setup.getByRole("button", { name: "Graphics card" }));
    expect(setup.getByText(/so save your work first\.$/)).toBeTruthy();
  });

  it("is opened from Tune and from each drive's sheet on Storage", { timeout: 20_000 }, async () => {
    location.hash = "tune";
    render(<RigApp client={new DemoClient()} />);
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    fireEvent.click(await screen.findByRole("button", { name: /^As fast as it should be\?/ }));
    expect(await screen.findByRole("heading", { level: 2, name: "2 things need a look" })).toBeTruthy();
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
    expect(card.getByText(/^Measures how fast the drive reads and writes\. /)).toBeTruthy();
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
