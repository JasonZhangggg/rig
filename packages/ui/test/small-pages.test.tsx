// The network's, sound's, fans' and Windows' own pages: what each leads with, and that nothing on them moves by itself.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { FactValue, Reading, UnitFacts } from "@rig/core";
import { demoUnits } from "../../core/src/demo/units";
import { WithUnits } from "./part-units";
import { moving } from "./moving";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

/** A fresh app each time: the last connection check is kept for as long as the window is open. */
async function open(hash: string, client: DemoClient = new DemoClient(), pc = "demo-atlas") {
  vi.resetModules();
  const { RigApp } = await import("../src/App");
  localStorage.setItem("rig.pc", pc);
  location.hash = hash;
  render(<RigApp client={client} />);
  await waitFor(() => expect(document.querySelector(".ps-card, .drv")).toBeTruthy(), { timeout: 15000 });
}
const line = () => document.querySelector(".part-status")?.textContent;
const units = (part: UnitFacts["part"], pc: Parameters<typeof demoUnits>[0] = "atlas") => demoUnits(pc).filter((u) => u.part === part);
/** That part's units with these facts changed. Undefined takes one away. */
const withFacts = (part: UnitFacts["part"], facts: Record<string, FactValue | undefined>) => {
  const first = units(part)[0], said = Object.entries(facts).map(([k, v]) => [k, v ?? { why: "unsupported", say: "Windows doesn't say" }]);
  return new WithUnits([{ ...first, facts: { ...first.facts, ...Object.fromEntries(said) } }]);
};

beforeEach(() => { localStorage.clear(); DemoClient.pace = 0; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const figures = () => Object.fromEntries([...document.querySelectorAll<HTMLElement>(".lv-figs dl > div")].map((d) => [d.querySelector("dt")!.textContent!, d.querySelector("dd")!]));
const names = () => Object.keys(figures());

describe("A network adapter", { timeout: 30000 }, () => {
  const check = () => fireEvent.click(screen.getByRole("button", { name: /^Check (the ping|again)$/ }));

  it("leads with its link, and has a ping only once it's asked for", async () => {
    await open("devices/network");
    expect(names()).toEqual(["Link", "Downloaded", "Uploaded"]);
    expect(figures().Link.textContent).toBe("2.5 Gb/sof 2.5 Gb/s at most");
    expect(screen.queryByRole("table", { name: "The way out" })).toBeNull();
    check();
    await waitFor(() => expect(names()).toEqual(["Link", "Ping", "Lost", "Downloaded", "Uploaded"]));
    expect(figures().Ping.textContent).toMatch(/^[\d<]+ msto the internet$/);
    expect(figures().Lost.textContent).toMatch(/^Noneof \d+ pings$/);
    const way = within(screen.getByRole("table", { name: "The way out" }));
    expect(way.getAllByRole("rowheader").map((r) => r.textContent)).toEqual(["Router", "Website names (DNS)", "Internet"]);
    expect(way.getByRole("row", { name: /^Router/ }).textContent).toMatch(/^Router[<\d]+ msNone lost$/);
  });

  it("leads a Wi-Fi one with its link and signal, amber when it's weak", async () => {
    await open("devices/network", new DemoClient(), "demo-pebble");
    expect(names().slice(0, 3)).toEqual(["Wi-Fi link", "Signal", "Band"]);
    expect(figures().Signal.textContent).toBe("34%-78 dBm");
    expect(figures().Signal.className).toBe("is-look");
  });

  it("says in a few words why a check gave nothing, and offers it again", async () => {
    const client = new DemoClient();
    client.checkNetwork = async () => ({ kind: "unsupported", reason: "elsewhere" });
    await open("devices/network", client);
    check();
    expect(await screen.findByText("Runs in the Rig app on Atlas")).toBeTruthy();
    expect(figures().Ping).toBeUndefined();
    client.checkNetwork = async () => { throw new Error("The check took too long. Try again."); };
    check();
    expect(await screen.findByText("The check took too long. Try again.")).toBeTruthy();
  });

  it("asks nothing of an adapter that isn't connected", async () => {
    await open("devices/network", withFacts("network", { "network.state": false, "network.speed": undefined }));
    expect(line()).toContain("Not connected");
    expect(figures().Link).toBeUndefined();
    expect(screen.queryByRole("button", { name: /^Check/ })).toBeNull();
    // How fast it could be is still among its facts.
    expect(document.querySelector('[data-fact="network.speedMax"]')!.textContent).toContain("2.5 Gb/s");
  });

  it("says a gigabit adapter held at 100 Mb/s needs a look at its cable", async () => {
    await open("devices/network", withFacts("network", { "network.speed": "100 Mb/s" }));
    expect(line()).toMatch(/^100 Mb\/s, it can do 2\.5 Gb\/s\. Try another cable or port/);
    expect(figures().Link.className).toBe("is-look");
  });
});

describe("A sound device", { timeout: 30000 }, () => {
  it("leads with what it plays at, and then lists every device", async () => {
    await open("devices/sound");
    expect(names()).toEqual(["Plays at", "Depth", "Speakers", "Windows uses it for"]);
    expect(figures()["Plays at"].textContent).toMatch(/^48 kHzof \d+ kHz at most$/);
    const all = units("audio"), table = within(screen.getByRole("table", { name: "Sound devices" }));
    expect(table.getAllByRole("rowheader").map((r) => r.textContent)).toEqual(all.map((u) => u.name));
    // Pressing another turns the page to it, and its address with it.
    fireEvent.click(table.getByRole("button", { name: all[1].name }));
    expect(await screen.findByRole("heading", { level: 1, name: all[1].name })).toBeTruthy();
    expect(location.hash).toMatch(/^#devices\/sound\/.+/);
  });
  it("says of a microphone what it records at", async () => {
    const mic = demoUnits("atlas").concat(demoUnits("pebble"), demoUnits("comet"), demoUnits("forge")).find((u) => u.part === "audio" && u.kind === "input")!;
    await open("devices/sound", new WithUnits([mic]));
    expect(names()[0]).toBe("Records at");
    expect(screen.queryByRole("table", { name: "Sound devices" })).toBeNull();
  });
});

describe("The fans", { timeout: 30000 }, () => {
  const fans = () => within(screen.getByRole("table", { name: "Fans" }));
  it("are a line each: the speed now, what it speeds up with, and the lowest and highest seen", async () => {
    await open("pc/fans");
    await waitFor(() => expect(fans().getAllByRole("columnheader").map((c) => c.textContent)).toEqual(["Fan", "Now", "Speeds up with", "Lowest seen", "Highest seen"]));
    for (const row of fans().getAllByRole("row").slice(1)) {
      const [now, , low, high] = within(row).getAllByRole("cell").map((c) => parseFloat(c.textContent!.replace(",", "")));
      expect(low).toBeLessThanOrEqual(now);
      expect(high).toBeGreaterThanOrEqual(now);
    }
    fireEvent.click(fans().getByRole("button", { name: "Fan 2" }));
    expect(screen.getByRole("heading", { level: 2, name: "Fan 2, as the processor warms" })).toBeTruthy();
  });
  it("flags one that stands still while the others turn", async () => {
    const rpm = (id: string, value: number): Reading => ({ id, part: "fans", name: `Fan #${id}`, type: "fan", value, min: 0, max: 1200 });
    await open("pc/fans", new WithUnits(units("fans"), [rpm("1", 900), rpm("2", 0)]));
    const row = fans().getByRole("button", { name: "Fan 2" }).closest("tr")!;
    expect(row.textContent).toMatch(/^Fan 2Stopped, the others turnStopped/);
    expect(row.querySelector("td")!.className).toContain("look");
    // The page opens on it.
    expect(row.className).toBe("is-on");
  });
});

describe("Every one of these pages", { timeout: 30000 }, () => {
  it.each(["pc/ssd", "devices/screen", "pc/fans", "pc/psu", "devices/network", "devices/sound", "windows/about"])("%s stands still", async (hash) => {
    const m = moving();
    try { await open(hash); expect(document.querySelector(".lv-figs, .ps-table")).toBeTruthy(); expect(m.held()).toBe(0); } finally { cleanup(); m.done(); }
  });
  it("a laptop's battery stands still, and a screen's test moves only while it's open", async () => {
    const m = moving();
    try {
      await open("pc/battery", new DemoClient(), "demo-comet");
      expect(m.held()).toBe(0);
      cleanup();
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
      await open("devices/screen");
      fireEvent.click(screen.getByRole("button", { name: "Test this screen" }));
      await waitFor(() => expect(m.now().length).toBeGreaterThan(0));
      fireEvent.click(screen.getByRole("button", { name: "Close the test" }));
      expect(m.held()).toBe(0);
    } finally { cleanup(); m.done(); }
  });
});

describe("About this Windows", { timeout: 30000 }, () => {
  it("leads with its version, how long it has run and what guards it", async () => {
    await open("windows/about");
    expect(names()).toEqual(["Version", "Running for", "Secure Boot", "TPM", "Memory integrity"]);
    expect(figures().Version.textContent).toMatch(/^\d\dH\dBuild [\d.]+$/);
    expect(figures()["Secure Boot"].textContent).toBe("On");
    expect(figures().TPM.textContent).toBe("2.0");
    expect(Object.entries(figures()).filter(([, d]) => d.className).map(([n, d]) => `${n} ${d.textContent}`)).toEqual(["Memory integrity Off"]);
  });
  it("marks what's off where games ask for it, and leaves out what isn't reported", async () => {
    await open("windows/about", withFacts("windows", { "windows.secureBoot": "Off", "windows.vbs": undefined, "windows.hvci": undefined, "windows.whea": "None" }));
    expect(figures()["Secure Boot"].className).toBe("is-look");
    expect(line()).toContain("Secure Boot is off");
    expect(figures()["Memory integrity"]).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Ask what to do" }));
    expect(await screen.findByText(/^Secure Boot is off\. Should I change that on this PC, and how\?/)).toBeTruthy();
  });
  it("puts hardware errors first", async () => {
    await open("windows/about", withFacts("windows", { "windows.secureBoot": "Off", "windows.whea": "3 in 30 days" }));
    expect(line()).toContain("3 hardware errors in 30 days");
  });
});
