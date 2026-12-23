// The fans page: every fan with its speed and its header where the board names it, and how the fans answer heat.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { PC } from "@rig/core";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

// Every fan stopped, as a quiet PC can report with its fans idle at low heat.
const stopped = (pc: PC): PC => ({
  ...pc,
  readings: pc.readings?.map((r) => (r.type === "fan" ? { ...r, value: 0 } : r)),
  parts: { ...pc.parts, fans: { ...pc.parts!.fans!, fan: undefined, specs: [["Fans", "No fan speeds reported"]] } },
});
class Stopped extends DemoClient {
  override async machines() { return (await super.machines()).map(stopped); }
  override watch(id: string, cb: (pc: PC) => void) { return super.watch(id, (pc) => cb(stopped(pc))); }
}

async function openFans(pc = "demo-atlas", client: DemoClient = new DemoClient()) {
  location.hash = "pc";
  localStorage.setItem("rig.pc", pc);
  render(<RigApp client={client} />);
  fireEvent.click(await screen.findByRole("button", { name: /^Cooling/ }, { timeout: 10000 }));
  return screen.findByRole("region", { name: "Fans now" }, { timeout: 10000 });
}

describe("The fans page", { timeout: 15000 }, () => {
  it("lists every fan with its speed, the board's first and the card's after", async () => {
    const now = await openFans();
    const lines = within(within(now).getByRole("list", { name: "Fans" })).getAllByRole("listitem").map((li) => li.textContent);
    expect(lines.slice(0, 4)).toEqual([1, 2, 3, 4].map((n) => expect.stringMatching(new RegExp(`^Fan ${n}[\\d,]+ rpm$`))));
    expect(lines.slice(4).every((l) => /^Graphics \d([\d,]+ rpm|Stopped)(, set to \d+%)?$/.test(l!))).toBe(true);
    expect(within(now).getByText(/^The board doesn't say which header each fan is on\./)).toBeTruthy();
  });

  // Each fan was listed twice: once in the list, and again in the table of specs under it.
  it("lists each fan once, with the card's fans spinning in a game", async () => {
    // The demo tower plays Baldur's Gate 3 on Thursday evenings; the tests' clock is a Thursday.
    const evening = new Date(); evening.setHours(21, 0, 0, 0);
    vi.setSystemTime(evening);
    const now = await openFans();
    expect(within(now).getAllByText(/^[\d,]+ rpm(, set to \d+%)?$/).length).toBe(6);
    expect(document.querySelector("main")!.textContent!.match(/Graphics 1/g)).toHaveLength(1);
  });

  it("says how the fans answered the processor's heat over the day", async () => {
    const now = await openFans();
    const says = await within(now).findByText(/^The fastest fan on the board (ran near [\d,]+ rpm with the processor at \d+°C(, up to [\d,]+ rpm at \d+°C)?, and [\d,]+ rpm at \d+°C|held near [\d,]+ rpm whatever)/, undefined, { timeout: 10000 });
    expect(within(now).getByRole("img", { name: says.textContent! })).toBeTruthy();
    // The card's fans pass 1,880 rpm in a game; the board's never come near, so a figure that high came from the card.
    const rpms = says.textContent!.match(/[\d,]+(?= rpm)/g)!.map((n) => Number(n.replace(/,/g, "")));
    expect(Math.max(...rpms)).toBeLessThan(1800);
    // A speed named twice, "up to 1,215 rpm at 53°C, and 1,215 rpm at 58°C", says nothing the first didn't.
    expect(new Set(rpms).size).toBe(rpms.length);
  });

  // A laptop's board is a typical one, so its headers are a guess and no fan is put on one.
  it("puts no laptop fan on a header", async () => {
    const now = await openFans("demo-pebble");
    expect(within(now).getAllByRole("listitem").length).toBeGreaterThan(0);
    expect(within(now).queryByText(/, on /)).toBeNull();
    expect(within(now).queryByText(/which header/)).toBeNull();
  });

  // A board fan fast while set low isn't following its control: a pump, or a header that gives it full power.
  it("shows each fan's duty beside its speed, and says a fan fast while set low may be a pump", async () => {
    const fixed = (pc: PC): PC => ({
      ...pc,
      readings: [
        ...(pc.readings ?? []).map((r) => (r.type === "fan" && r.name === "Fan #1" ? { ...r, value: 2284 } : r)),
        { id: "fan1-control", part: "fans", name: "Fan #1", type: "control", value: 13 },
      ],
    });
    class Fixed extends DemoClient {
      override async machines() { return (await super.machines()).map(fixed); }
      override watch(id: string, cb: (pc: PC) => void) { return super.watch(id, (pc) => cb(fixed(pc))); }
    }
    const now = await openFans("demo-atlas", new Fixed());
    const first = within(within(now).getByRole("list", { name: "Fans" })).getAllByRole("listitem")[0];
    expect(first.textContent).toBe("Fan 12,284 rpm, set to 13%");
    expect(within(now).getByText(/Fan 1 runs fast while set low, so it may be a pump or a fan on a header that runs at one speed\./)).toBeTruthy();
  });

  it("says nothing about missing fan speeds when every fan is listed as stopped", async () => {
    const now = await openFans("demo-atlas", new Stopped());
    expect(within(now).getAllByText("Stopped").length).toBeGreaterThan(3);
    expect(screen.queryByText("No fan speeds reported")).toBeNull();
    // Fan 2 read Stopped, then 249 rpm later, with nothing to say that's normal.
    expect(within(now).getByText(/Some fans are stopped right now\. Many fans stop while the PC is cool and start again as it warms\./)).toBeTruthy();
  });
});
