// "Near its limit", amber and "as usual" mean the same thing on every page: near is within 6° of the limit, never of a guess.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { partByPart, type HistoryPoint, type Part, type PC, type Recorded } from "@rig/core";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { homeWith } = await import("./home");
const { heatWords, cpuHotFrom } = await import("../src/heatWords");
const { PartSummary, partLines } = await import("../src/pages/logs/PartSummary");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => cleanup());

/** The demo, with every live view of a PC changed on its way to the screen. */
class Changed extends DemoClient {
  constructor(private change: (pc: PC) => PC) { super(); }
  override watch(id: string, cb: (pc: PC) => void) { return super.watch(id, (pc) => cb(this.change(pc))); }
}
const cardAt = (temp: number, more: Partial<Part> = {}) => (pc: PC): PC => ({
  ...pc,
  parts: { ...pc.parts, gpu: { ...pc.parts!.gpu, temp, ...more } },
  readings: pc.readings?.map((r) => (r.part === "gpu" && r.type === "temperature" ? { ...r, value: /core/i.test(r.name) ? temp : temp + 10 } : r)),
});

describe("the graphics card's close-up", { timeout: 20000 }, () => {
  async function now(change: (pc: PC) => PC) {
    location.hash = "pc";
    render(<RigApp client={new Changed(change)} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Graphics card/ }, { timeout: 10000 }));
    fireEvent.click(await screen.findByRole("tab", { name: "Ports" }, { timeout: 10000 }));
    const core = await screen.findByLabelText(/^Core: /, {}, { timeout: 10000 });
    return { group: within(core.closest("li, section")! as HTMLElement), core };
  }

  it("is calm at a temperature every game brings it to, and amber from where the findings warn", async () => {
    // 80° under a 90° limit was amber, "running warm", while Logs and the Heat tab called it normal.
    const calm = await now(cardAt(80));
    expect(calm.core.getAttribute("aria-label")).toBe("Core: 80°C, warm, within its limit");
    expect(calm.core.classList.contains("is-warm")).toBe(false);
    expect(calm.group.getByText("Normal")).toBeTruthy();
    cleanup();
    const near = await now(cardAt(84));
    expect(near.core.getAttribute("aria-label")).toBe("Core: 84°C, near its limit");
    expect(near.core.classList.contains("is-warm")).toBe(true);
    expect(near.group.getByText("Core near its limit")).toBeTruthy();
  });

  it("says the readings paused, and nothing about how near it is now, once they stop", async () => {
    // "Now, Core near its limit" stayed up in amber from readings that had stopped twenty minutes before.
    const { core, group } = await now((pc) => ({ ...cardAt(88)(pc), pausedSince: new Date(Date.now() - 20 * 60_000).toISOString() }));
    expect(core.classList.contains("is-warm")).toBe(false);
    expect(group.getByText("Last reading")).toBeTruthy();
    expect(group.getByText(/^Readings paused since /)).toBeTruthy();
    expect(group.queryByText(/near its limit/)).toBeNull();
    expect(group.getByText(/^It was drawing /)).toBeTruthy();
  });

  it("stays amber a little under the line while Things to look at still says so", async () => {
    const issue = { id: "gpu-warm", severity: "warn" as const, title: "Graphics card is near its limit at 84°C", body: "", action: "Ask about it", go: "chat" as const, part: "gpu" };
    const { core } = await now((pc) => ({ ...cardAt(82)(pc), issues: [issue] }));
    expect(core.getAttribute("aria-label")).toBe("Core: 82°C, near its limit");
  });

  it("never turns amber against a limit Rig only guessed", async () => {
    const { core, group } = await now(cardAt(89, { limit: 88, limitGuess: true }));
    expect(core.getAttribute("aria-label")).toBe("Core: 89°C, warm");
    expect(group.getByText("Normal")).toBeTruthy();
  });

  it("does at a temperature no card like it should reach", async () => {
    const { core } = await now(cardAt(101, { limit: 88, limitGuess: true }));
    expect(core.getAttribute("aria-label")).toBe("Core: 101°C, hotter than it should be");
  });
});

describe("a card whose limit Rig only guessed", { timeout: 20000 }, () => {
  const guess = (pc: PC): PC => ({ ...pc, parts: { ...pc.parts, gpu: { ...pc.parts!.gpu, limitGuess: true } } });
  const open = (route: string) => { location.hash = route; return render(<RigApp client={new Changed(guess)} />); };

  it("has no game that ran hot or near a limit, on Games or in the week", async () => {
    open("games");
    fireEvent.click(await screen.findByRole("button", { name: /Cyberpunk 2077.*Peak/ }, { timeout: 10000 }));
    await screen.findByRole("heading", { level: 1, name: "Cyberpunk 2077" });
    expect(document.querySelector(".gm-status")!.textContent).toBe("The graphics card got to 89°C");
    expect(screen.getByText("Usual limit")).toBeTruthy();
    const page = document.querySelector("main")!.textContent!;
    expect(page).not.toMatch(/Never hot|Hot after|gets? hot|near the limit|safe limit|Infinity|NaN|null/i);
    cleanup();
    open("logs");
    fireEvent.click(await screen.findByRole("radio", { name: "Week" }));
    await screen.findByText("Usual limit for cards like it", {}, { timeout: 10000 });
    expect(document.querySelector("main")!.textContent).not.toMatch(/ran hot|Close to its limit/);
  });

  it("isn't marked near its limit on its own page", async () => {
    location.hash = "pc";
    render(<RigApp client={new Changed((pc) => cardAt(89)(guess(pc)))} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Graphics card/ }, { timeout: 10000 }));
    fireEvent.click(await screen.findByRole("tab", { name: "Sensors" }, { timeout: 10000 }));
    const box = await screen.findByRole("region", { name: "Temperature" });
    expect(box.classList.contains("is-hot")).toBe(false);
    expect(box.querySelector(".is-hot")).toBeNull();
  });
});

describe("a close-up's words", () => {
  it("say near its limit within 6° of it, for a drive as for a card", () => {
    expect([62, 73, 74, 80].map((temp) => heatWords({ temp, limit: 80 }))).toEqual([
      { text: "Well within its limit", look: false }, { text: "Warm, within its limit", look: false }, { text: "Near its limit", look: true }, { text: "At its limit", look: true },
    ]);
  });

  it("leave a laptop's processor alone at its limit under load, and not at rest", () => {
    const pc = (load: number) => ({ kind: "laptop", issues: [], parts: { cpu: { name: "Intel(R) Core(TM) i9-14900HX", limit: 100, load } } }) as unknown as PC;
    expect(cpuHotFrom(pc(90))).toBe(Infinity);
    expect(cpuHotFrom(pc(5))).toBe(94);
  });
});

describe("Logs' row for a part", () => {
  const NOW = Date.now(), T0 = NOW - 60 * 60_000;
  /** Two evenings of a game at 73 to 78°, and now a quiet hour that ends at `now`. */
  function row(now: number, fan: number) {
    const played: HistoryPoint[] = Array.from({ length: 24 }, (_, i) => ({ t: NOW - 40 * 36e5 + i * 6e5, cpu: 73 + (i % 6), gpu: null, fan: 2411 + (i % 2) * 46, busy: true, game: "Hades II" }));
    const pc = { id: "x", name: "X", kind: "tower", parts: { cpu: { name: "AMD Ryzen 7 5800X", type: "Processor", modelSource: "generic", specs: [], manual: [], temp: now, limit: 95 }, fans: { name: "Fans", type: "Cooling", modelSource: "generic", specs: [], manual: [] } },
      readings: [{ id: "f", part: "fans", name: "Fan 1", type: "fan", value: fan }] } as unknown as PC;
    const r = {
      sensors: [{ id: "c", hw: "cpu", hwName: "", type: "temperature", name: "CPU Package", part: "cpu" }, { id: "f", hw: "board", hwName: "", type: "fan", name: "Fan 1", part: "fans" }],
      parts: [{ id: "cpu", name: "Processor", sensors: [0], lead: 0 }, { id: "fans", name: "Fans", sensors: [1], lead: 1 }],
      points: [{ t: T0, v: [now, fan] }, { t: NOW - 1000, v: [now, fan] }], full: true,
    } as unknown as Recorded;
    render(<PartSummary lines={partLines(r, T0, NOW, partByPart(pc, played, NOW), { cpu: 95 })} span={36e5} live onPick={() => {}} />);
    return screen.getAllByRole("button");
  }

  it("says calm, not as usual, for a reading well under its usual, and says when that usual is from", () => {
    const [cpu] = row(51, 1990);
    expect(within(cpu).getByText("Calm")).toBeTruthy();
    expect(within(cpu).queryByText("As usual")).toBeNull();
    fireEvent.focus(cpu);
    expect(document.querySelector(".tip")!.textContent).toContain("Its usual while you play");
    expect(document.querySelector(".tip")!.textContent).not.toContain("Usual this week");
  });

  it("keeps saying as usual while the fans drift a few rpm past their usual", () => {
    const [, fans] = row(75, 2481);
    expect(within(fans).getByText("As usual")).toBeTruthy();
    cleanup();
    expect(within(row(75, 2900)[1]).getByText("Faster than usual")).toBeTruthy();
  });
});

describe("Home, part by part", { timeout: 20000 }, () => {
  it("says the fans are above usual", async () => {
    homeWith("pc");
    render(<RigApp client={new Changed((pc) => ({ ...pc, readings: pc.readings?.map((r) => (r.type === "fan" && r.value ? { ...r, value: 5200 } : r)) }))} />);
    const heading = await screen.findByRole("heading", { name: /^Right now .*above usual/ }, { timeout: 10000 });
    expect(heading.textContent).toMatch(/fans are above usual$/);
  });
});
