// The same fact reads the same on every page: the PC's drive, how many fans turn, hours played, a laptop's charge.
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { DriveMap, PC } from "@rig/core";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { drivesLine } = await import("../src/pages/drives/StorageMap");
const { KIND_ORDER } = await import("../src/pages/overview/layout");
const KEY = "rig.dashboard.v1:demo";

const go = async (hash: string) => act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); });
async function open(pc: string, hash: string, client = new DemoClient()) {
  localStorage.setItem("rig.pc", pc);
  location.hash = hash;
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
}

let pace = 1;
beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; pace = DemoClient.pace; DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = pace; });

describe("on a PC with an idle Optane module", () => {
  it("My PC's Storage row names the drive Windows is on, and the module by the name on its box", async () => {
    await open("demo-forge", "pc", new DemoClient({ optane: true }));
    const row = await waitFor(() => { const r = document.querySelector<HTMLElement>('.part-list [data-part="ssd"]'); if (!r) throw new Error("no row"); return r; });
    expect(row.textContent).toMatch(/Seagate FireCuda 520 1 TB and 2 more/);
    await go("pc/ssd");
    const [first] = within(await screen.findByRole("table", { name: "Drives" })).getAllByRole("button");
    expect(first.textContent).toBe("C: FireCuda 520");
    expect(document.body.textContent).not.toMatch(/MEMPEK/);
    // Its board has no slot faster than PCIe 3.0, so the drive isn't called slow in one.
    expect(first.closest("tr")!.textContent).toContain("512 GB of");
    expect(first.closest("tr")!.textContent).not.toMatch(/slower than it could/i);
    expect(screen.getByRole("heading", { level: 2, name: "Seagate FireCuda 520 1 TB" })).toBeTruthy();
    const link = screen.getByRole("heading", { name: "Interface" }).closest("section")!;
    expect(link.textContent).toMatch(/Link nowPCIe 3\.0 x4.*Slot at mostx4 3\.0/);
    expect(screen.queryByRole("list", { name: "Worth a look" })).toBeNull();
  });
});

describe("a part said to run warm", () => {
  it("isn't Atlas's cool drive, however full it is", async () => {
    await open("demo-atlas", "pc", new DemoClient({ atlasFull: true }));
    const row = await waitFor(() => { const r = document.querySelector<HTMLElement>('.part-list [data-part="ssd"]'); if (!r) throw new Error("no row"); return r; });
    expect(row.textContent).toMatch(/Needs a look/);
    expect(row.textContent).not.toMatch(/running warm/);
    // The line over the tabs counts what the list marks, and Windows' crashes, which are no one part's.
    const marked = document.querySelectorAll(".part-list .part-look").length;
    const sub = document.querySelector(".pc-line")!.textContent!;
    expect(marked).toBeGreaterThan(1);
    expect(sub).toMatch(new RegExp(`^${marked + 1} things need a look\\.`));
  });
});

describe("Fans", () => {
  it("counts every fan listed under it", async () => {
    // The card's fans turn, whatever time of day the demo runs at.
    class Spinning extends DemoClient {
      override watch(id: string, cb: (pc: PC) => void) {
        return super.watch(id, (pc) => {
          const board = (pc.readings ?? []).filter((r) => !(r.type === "fan" && r.part === "gpu")), fans = pc.parts!.fans;
          const card = [1, 2].map((n) => ({ id: `/gpu/fan/${n}`, part: "gpu", name: `GPU Fan ${n}`, type: "fan" as const, value: 1500 + n, min: 0, max: 1600 }));
          cb({ ...pc, readings: [...board, ...card], parts: { ...pc.parts, fans: { ...fans, specs: [...fans.specs.filter(([k]) => !/^Graphics/.test(k)), ["Graphics 1", "1,501 rpm"], ["Graphics 2", "1,502 rpm"]] } } });
        });
      }
    }
    await open("demo-atlas", "pc/fans", new Spinning());
    // The card's two have a line each, beside the board's own.
    const table = await screen.findByRole("table", { name: "Fans" }, { timeout: 10_000 }), drawn = within(table).getAllByRole("button").length;
    expect(table.textContent).toMatch(/Card.*fan/);
    cleanup();
    await open("demo-atlas", "pc", new Spinning());
    expect((await screen.findByRole("button", { name: /^Cooling/ }, { timeout: 10_000 })).textContent).toContain(`${drawn} fans`);
  }, 20_000);
});

describe("the Storage line", () => {
  const drive = (model: string, sev: "ok" | "info" | "warn"): DriveMap => ({ model, media: "ssd", sizeGb: 931, volumes: ["D:"], system: false, usedGb: 31, freeGb: 900, fills: [{ kind: "other", label: "Used", gb: 31 }, { kind: "free", label: "Free", gb: 900 }], health: { sev, text: "" }, unknown: [] });
  it("doesn't call a drive with no health reading sick, or healthy", () => {
    expect(drivesLine([drive("USB SSD", "info")])).toBe("900 GB free of 931 GB, no health reading");
    expect(drivesLine([drive("A", "ok"), drive("USB SSD", "info")])).toMatch(/, 1 drive healthy, 1 with no health reading$/);
    expect(drivesLine([drive("A", "warn"), drive("USB SSD", "info")])).toMatch(/, A needs a look$/);
    expect(drivesLine([drive("A", "ok"), drive("B", "ok")])).toMatch(/both drives healthy$/);
  });
});

describe("hours played this week", () => {
  it("are one figure on Home's three widgets and the Games page", async () => {
    const show = ["week", "evenings", "games"];
    localStorage.setItem(KEY, JSON.stringify({ v: 1, widgets: [...show, ...KIND_ORDER.filter((k) => !show.includes(k))].map((kind) => ({ id: kind, kind, hidden: !show.includes(kind), size: "l" })) }));
    await open("demo-atlas", "overview");
    const num = (t: string | null | undefined) => Number(/([\d.]+)\s*h/.exec(t ?? "")?.[1]);
    const days = await waitFor(() => { const e = document.querySelector(".dd-sum b"); if (!e) throw new Error("no sum"); return num(e.textContent); }, { timeout: 8000 });
    const pane = (name: string) => screen.getByRole("heading", { name }).closest("section")!;
    expect(days).toBeGreaterThan(5);
    expect(num(pane("When you played").textContent)).toBe(days);
    expect(num(pane("Games").textContent)).toBe(days);
    await go("games");
    const all = await screen.findByText(/ in all$/, {}, { timeout: 8000 });
    expect(num(all.textContent)).toBe(days);
  }, 30_000);
});
