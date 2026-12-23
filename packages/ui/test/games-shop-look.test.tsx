// How Games and Upgrades look on the page they're drawn on: the stylesheet applied to the real markup at a window
// width (test/cascade.ts), since jsdom draws nothing itself.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Inventory } from "@rig/core";
import { DemoClient } from "@rig/core/demo";
import { withMeasured } from "./measured-games";
import { AtTheLimit } from "./atTheLimit";
import { computed } from "./cascade";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

async function show(route: string, client = new DemoClient()) {
  location.hash = route;
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  return client;
}

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => cleanup());

describe("Games", () => {
  // The empty card's heading sat 6px under its top edge: the page's card padding won over the card's own.
  it("gives the empty card room above its heading, on a desktop and a phone, with its ghost button lined up", async () => {
    const client = new DemoClient();
    client.history = async () => [{ t: Date.now() - 36e5, cpu: 45, gpu: 38, busy: false, game: null }];
    await show("games", client);
    const card = (await screen.findByText("No games this week")).closest(".card")!;
    expect(computed(card, "padding-top", { width: 1440 })).toBe("28px");
    expect(computed(card, "padding-left", { width: 1440 })).toBe("20px");
    expect(computed(card, "padding-top", { width: 390 })).toBe("22px");
    expect(computed(screen.getByRole("button", { name: "Show the month" }), "margin-left")).toBe("calc(-1 * var(--hang))");
  });
});

describe("Games' list", () => {
  // Picking Hottest reshuffled the games in one frame, and the hours bars snapped to their lengths.
  it("slides each game to its new place for an order picked with the pointer, and grows the hours bars", async () => {
    const animate = vi.fn();
    const top = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetTop")!;
    Object.defineProperty(HTMLElement.prototype, "offsetTop", { configurable: true, get(this: HTMLElement) { return [...(this.parentElement?.children ?? [])].indexOf(this) * 56; } });
    Object.assign(HTMLElement.prototype, { animate });
    try {
      await show("games");
      const list = await screen.findByRole("list", { name: "Games" });
      const bar = list.querySelector(".gm-hours .bar i")!;
      expect(computed(bar, "width")).toBe("var(--w)");
      expect(computed(bar, "transition")).toBe("width 320ms var(--ease-out)");
      fireEvent.click(screen.getByRole("button", { name: "Hottest" }), { detail: 1 });
      const moved = animate.mock.calls.map(([frames]) => frames[0].transform);
      expect(moved.length).toBeGreaterThan(0);
      expect(moved.every((t: string) => /^translateY\(-?\d+px\)$/.test(t))).toBe(true);
      // From the keyboard the rows are just in their new places.
      animate.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Most played" }), { detail: 0 });
      expect(animate).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(HTMLElement.prototype, "offsetTop", top);
      delete (HTMLElement.prototype as { animate?: unknown }).animate;
    }
  });
});

describe("Games' rows", () => {
  // A game's row, a recent session and a session's squares lit at once under the mouse while every other list eased.
  it("ease their fill under a mouse, and not under a finger", async () => {
    await show("games/cyberpunk-2077");
    const session = (await screen.findByRole("list", { name: "Sessions" }, { timeout: 3000 })).querySelector(".gm-heat-row")!;
    expect(computed(session, "transition")).toBe("background-color 120ms ease");
    expect(computed(session, "transition", { width: 390, coarse: true })).toBeUndefined();
    cleanup();
    await show("games");
    const game = within(await screen.findByRole("list", { name: "Games" })).getAllByRole("button")[0];
    expect(computed(game, "transition")).toBe("background-color 120ms ease");
    fireEvent.click(screen.getByRole("button", { name: "Show recent sessions" }));
    const recent = within(screen.getByRole("list", { name: "Recent sessions" })).getAllByRole("button")[0];
    expect(computed(recent, "transition")).toBe("background-color 120ms ease");
  });
});

describe("Opening and closing in place", () => {
  // Recent sessions and Upgrades' filters appeared and vanished in one frame, moving everything under them.
  it("grows recent sessions and the filters in, and shrinks them away again", async () => {
    await show("games");
    const more = await screen.findByRole("button", { name: "Show recent sessions" });
    fireEvent.click(more);
    const recent = screen.getByRole("list", { name: "Recent sessions" });
    const reveal = recent.closest(".reveal") as HTMLElement;
    expect(computed(reveal, "grid-template-rows")).toBe("1fr");
    expect(computed(reveal, "align-self")).toBe("stretch");
    fireEvent.click(screen.getByRole("button", { name: "Hide recent sessions" }));
    expect(computed(reveal, "grid-template-rows")).toBe("0fr");
    await waitFor(() => expect(screen.queryByRole("list", { name: "Recent sessions" })).toBeNull());
    cleanup();

    await show("upgrades");
    fireEvent.click(await screen.findByRole("button", { name: "Filter" }));
    const makers = screen.getByRole("group", { name: "Maker" });
    expect(makers.closest(".reveal")!.hasAttribute("data-open")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    expect(makers.closest(".reveal")!.hasAttribute("data-open")).toBe(false);
    await waitFor(() => expect(screen.queryByRole("group", { name: "Maker" })).toBeNull());
  });
});

describe("a game's sessions", () => {
  // Picking another session redrew the chart in place, with nothing to show it had changed.
  it("dips the chart as another session goes on it from the pointer, not from the keys", async () => {
    const animate = vi.fn();
    Object.assign(HTMLElement.prototype, { animate });
    try {
      await show("games/baldur-s-gate-3");
      const rows = within(await screen.findByRole("list", { name: "Sessions" }, { timeout: 3000 })).getAllByRole("button");
      expect(rows.length).toBeGreaterThan(1);
      fireEvent.click(rows[0], { detail: 1 });
      expect(rows[0].getAttribute("aria-pressed")).toBe("true");
      const dips = animate.mock.calls.filter((_, i) => animate.mock.contexts[i] === screen.getByRole("region", { name: "Sessions chart" }));
      expect(dips.map(([frames]) => frames.map((f: Keyframe) => f.opacity))).toEqual([[0.6, 1]]);
      animate.mockClear();
      fireEvent.click(rows[1], { detail: 0 });
      expect(rows[1].getAttribute("aria-pressed")).toBe("true");
      expect(animate).not.toHaveBeenCalled();
    } finally {
      delete (HTMLElement.prototype as { animate?: unknown }).animate;
    }
  });
});

describe("a game's heat", () => {
  // Hot squares and hot readings were the amber Rig keeps for "look at this"; heat has its own orange.
  it("draws what ran hot in heat's orange, and keeps amber for over the limit", async () => {
    await show("games/cyberpunk-2077", new AtTheLimit());
    const sessions = await screen.findByRole("list", { name: "Sessions" }, { timeout: 3000 });
    const heat = sessions.closest(".gm-heat")!;
    expect(computed(heat, "--hq-hot")).toBe("var(--hot)");
    expect(computed(sessions.querySelector(".hq-hot")!, "background")).toBe("var(--hq-hot)");
    expect(computed(sessions.querySelector(".gm-heat-peak")!, "color")).toBe("var(--hot-text)");
    // At or over its limit is still a thing to look at: this card's hottest is right at its 90°C limit.
    const over = screen.getByText(/^90°/, { selector: ".lede b.n" });
    expect(computed(over, "color")).toBe("var(--look-text)");
  });
});

describe("a game's head", () => {
  // Beside Week and Month, a plain "Ask about this game" read as a third choice of range.
  it("sets Ask about this game apart from the range, with a speech mark and room before it", async () => {
    await show("games/cyberpunk-2077");
    const ask = await screen.findByRole("button", { name: "Ask about this game" }, { timeout: 3000 });
    expect(ask.querySelector("svg")).toBeTruthy();
    expect(computed(ask.parentElement!, "gap")).toBe("10px 16px");
    expect(computed(document.querySelector(".gm-status")!, "text-wrap")).toBe("pretty");
  });
});

describe("a game's settings to try", () => {
  // In dark both frame rate bars were the same grey, and "Worst moments" broke onto two lines.
  it("draws now and tuned in two colours, the tuned one in the highlight, with each name on one line", async () => {
    await show("games/cyberpunk-2077", withMeasured());
    const card = (await screen.findByRole("heading", { name: "Settings to try" }, { timeout: 3000 })).closest(".card")!;
    const [now, tuned] = [...card.querySelectorAll(".bar i")];
    expect(computed(tuned, "background")).toBe("var(--hi)");
    expect(computed(now, "background")).not.toBe(computed(tuned, "background"));
    const worst = within(card as HTMLElement).getByText("Worst moments");
    expect(computed(worst, "white-space")).toBe("nowrap");
  });
});

describe("a part's Upgrade tab", () => {
  // "See parts that fit" stretched across the whole tab, its words floating in the middle of the page.
  it("puts See parts that fit on one line with Ask what to buy, both at the left edge", async () => {
    await show("pc");
    fireEvent.click(await screen.findByRole("button", { name: /^Memory/ }));
    fireEvent.click(await screen.findByRole("tab", { name: "Upgrade" }));
    const link = await screen.findByRole("link", { name: "See parts that fit" });
    const ask = within(screen.getByRole("tabpanel")).getByRole("button", { name: "Ask what to buy" });
    expect(link.parentElement).toBe(ask.parentElement);
    const row = link.parentElement!;
    expect(computed(row, "display")).toBe("flex");
    expect(computed(row, "flex-direction") ?? "row").toBe("row");
    expect(computed(ask, "margin-left")).toBe("calc(-1 * var(--hang))");
  });
});

describe("Upgrades", () => {
  const rail = () => within(screen.getByRole("navigation", { name: "Kinds of part" }));

  // A part on the list read "Check first: your power supply's wattage, Needs about 445 W in all. Tell Rig your power
  // supply's wattage to check it.": the same check twice, joined by a comma, where the parts' rows say what it adds.
  it("gives a part on your list the same grey line as its row in the parts", async () => {
    await show("upgrades");
    fireEvent.click(await rail().findByRole("button", { name: /Graphics card/ }));
    const add = screen.getByRole("button", { name: "Add NVIDIA GeForce RTX 5070 to your list" });
    const line = add.closest("li")!.querySelector(".shop-meta")!.textContent;
    fireEvent.click(add);
    fireEvent.click(rail().getByRole("button", { name: /Your list/ }));
    const mine = within(screen.getByRole("list", { name: "Your list" })).getByText("NVIDIA GeForce RTX 5070").closest("li")!;
    expect(mine.querySelector(".shop-meta")!.textContent).toBe(line);
    expect(mine.textContent).not.toMatch(/Needs about/);
  });

  // The page's title line says what needs a look, and the pick card used to say it again.
  it("doesn't repeat the page's title line in Rig's pick, and says what the idea does", async () => {
    // The graphics card is the one thing to look at, so the page's line is about it.
    const client = new DemoClient(), watch = client.watch.bind(client);
    client.watch = (id, cb) => watch(id, (pc) => cb({ ...pc, issues: pc.issues?.filter((i) => i.id !== "crashes") }));
    await show("upgrades", client);
    const pick = (await screen.findByRole("region", { name: "Another case fan" })) as HTMLElement;
    const said = document.querySelector(".pc-head .sub")!.textContent;
    expect(said).toBe("Graphics card runs hotter than it used to.");
    expect(within(pick).queryByText(said!)).toBeNull();
    expect(within(pick).getByText("More intake usually cools the graphics card by a few degrees.")).toBeTruthy();
  });

  // Best fit put the RTX 5070 first, with the same 12 GB of video memory as Atlas's card, because it was cheapest.
  it("puts parts that add something ahead of ones that leave the PC as it is, in Best fit", async () => {
    await show("upgrades");
    fireEvent.click(await rail().findByRole("button", { name: /Graphics card/ }));
    const rows = within(screen.getByRole("list", { name: /Graphics card that could go in Atlas/ })).getAllByRole("listitem");
    const lines = rows.map((r) => r.querySelector(".shop-meta .muted")!.textContent);
    expect(lines[0]).toBe("16 GB of video memory, yours has 12 GB");
    expect(lines.at(-1)).toBe("12 GB of video memory, yours has 12 GB");
    // Cheapest first among the ones that add as much.
    const prices = rows.slice(0, -1).map((r) => Number(r.querySelector(".shop-price b")!.textContent!.replace(/\D/g, "")));
    expect([...prices].sort((a, b) => a - b)).toEqual(prices);
  });

  // The first drive listed needed a free M.2 slot on a PC with none, because it was the cheapest.
  it("lists a drive this PC has a place for first when no M.2 slot is free, in Best fit", async () => {
    const client = new DemoClient();
    const atlas = (client as unknown as { pcs: Record<string, { inv: Inventory }> }).pcs["demo-atlas"].inv;
    atlas.disks = [
      { model: "Seagate ZP960GM30001", sizeGb: 960, media: "nvme", number: 0 },
      { model: "INTEL MEMPEK1J032GA", sizeGb: 27, media: "nvme", number: 2 },
      { model: "Samsung SSD 990 PRO 1TB", sizeGb: 1000, media: "nvme", number: 3 },
      { model: "CT500MX500SSD1", sizeGb: 500, media: "ssd", number: 1 },
    ];
    await show("upgrades", client);
    fireEvent.click(await rail().findByRole("button", { name: /Storage/ }));
    const rows = within(screen.getByRole("list", { name: /Storage that could go in/ })).getAllByRole("listitem");
    expect(rows[0].textContent).toMatch(/^Samsung 870 EVO 2 TBCheck first: a free 2\.5-inch bay/);
    expect(rows[1].textContent).toContain("replaces a drive");
  });

  // The kinds of part were eight Tab stops on the way to the parts, with no arrow keys.
  it("makes the kinds of part one Tab stop that the arrow keys move along", async () => {
    await show("upgrades");
    const kinds = await rail().findAllByRole("button");
    const stops = () => kinds.filter((b) => b.tabIndex === 0);
    expect(stops()).toHaveLength(1);
    expect(stops()[0].getAttribute("aria-current")).toBe("true");
    stops()[0].focus();
    const was = kinds.indexOf(stops()[0]);
    fireEvent.keyDown(stops()[0], { key: "ArrowDown" });
    expect(document.activeElement).toBe(kinds[was + 1]);
    expect(kinds[was + 1].getAttribute("aria-current")).toBe("true");
    expect(stops()).toEqual([kinds[was + 1]]);
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(screen.getByRole("heading", { level: 2, name: "Your list" })).toBeTruthy();
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(document.activeElement).toBe(kinds[0]);
    expect(screen.getByRole("heading", { level: 2, name: "Memory" })).toBeTruthy();
  });

  // On a phone the rail's grey lines are hidden, and with them how many parts were on the list.
  it("counts the parts on your list beside its name on a phone", async () => {
    await show("upgrades");
    fireEvent.click(await rail().findByRole("button", { name: /Memory/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add Corsair Vengeance 32 GB (2 × 16 GB) to your list" }));
    const list = rail().getByRole("button", { name: /Your list/ });
    const n = within(list).getByText("(1)");
    expect(computed(n, "display", { width: 390 })).toBe("inline");
    expect(computed(n, "display", { width: 1440 })).toBe("none");
    expect(computed(list.querySelector(".shop-rail-have")!, "display", { width: 390 })).toBe("none");
  });

  // A part's details opened with a fade but vanished at once on closing, and the rows under it jumped up.
  it("shrinks a part's details away as they close, out of reach of the keyboard on the way", async () => {
    await show("upgrades");
    fireEvent.click(await rail().findByRole("button", { name: /Memory/ }));
    const toggle = screen.getByRole("button", { name: "Add Corsair Vengeance 32 GB (2 × 16 GB) to your list" }).closest("li")!.querySelector<HTMLElement>(".shop-row-main")!;
    fireEvent.click(toggle);
    const details = document.getElementById(toggle.getAttribute("aria-controls")!)!;
    const reveal = details.closest(".reveal") as HTMLElement;
    expect(computed(reveal, "grid-template-rows")).toBe("1fr");
    fireEvent.click(toggle);
    // Still there as it closes, shrinking, and inert.
    expect(document.getElementById(details.id)).toBe(details);
    expect(computed(reveal, "grid-template-rows")).toBe("0fr");
    expect(computed(reveal, "transition")).toBe("grid-template-rows 160ms var(--ease-out)");
    expect(computed(details.parentElement!, "opacity")).toBe("0");
    expect(reveal.inert).toBe(true);
    await waitFor(() => expect(document.getElementById(details.id)).toBeNull());
  });

  // Picking another kind swapped every part under the pointer in one frame.
  it("fades in the parts of a kind picked with the pointer, but not one picked with the keys or the first shown", async () => {
    await show("upgrades");
    await rail().findByRole("button", { name: /Memory/ });
    const section = () => document.querySelector(".shop-main > section")!;
    expect(computed(section(), "animation")).toBeUndefined();
    fireEvent.click(rail().getByRole("button", { name: /Memory/ }), { detail: 1 });
    expect(computed(section(), "animation")).toBe("shop-swap 160ms var(--ease-out)");
    expect(computed(section(), "animation", { width: 1440, reduce: true })).toBeUndefined();
    const memory = rail().getByRole("button", { name: /Memory/ });
    memory.focus();
    fireEvent.keyDown(memory, { key: "ArrowDown" });
    expect(screen.getByRole("heading", { level: 2, name: "Storage" })).toBeTruthy();
    expect(computed(section(), "animation")).toBeUndefined();
  });

  // Adding a part changed the button's words and nothing else moved to say it had gone on the list.
  it("springs the Add button back as a part goes on the list, and fades in the list's new count", async () => {
    await show("upgrades");
    fireEvent.click(await rail().findByRole("button", { name: /Memory/ }));
    const add = screen.getByRole("button", { name: "Add Corsair Vengeance 32 GB (2 × 16 GB) to your list" });
    const note = () => rail().getByRole("button", { name: /Your list/ }).querySelector(".shop-rail-have")!;
    expect(computed(note(), "animation")).toBeUndefined();
    fireEvent.click(add, { detail: 1 });
    expect(add.getAttribute("aria-pressed")).toBe("true");
    expect(computed(add, "animation")).toBe("shop-pop 220ms var(--ease-out)");
    expect(computed(add, "animation", { width: 1440, reduce: true })).toBeUndefined();
    expect(note().textContent).toBe("1 part, $104");
    expect(computed(note(), "animation")).toBe("shop-swap 160ms var(--ease-out)");
    fireEvent.animationEnd(add);
    // From the keyboard, no spring.
    fireEvent.click(add, { detail: 0 });
    fireEvent.click(add, { detail: 0 });
    expect(computed(add, "animation")).toBeUndefined();
  });

  // Your list said "About 555 W at full load, more than your 400 W supply gives." in the same grey as every other line,
  // with nothing to show how far over it was or what Rig would want.
  it("draws your list's power against the supply, and says in amber when the supply is short", async () => {
    const list = async (psuW?: number) => {
      cleanup();
      localStorage.setItem("rig.shop.demo-atlas", JSON.stringify({ ...JSON.parse(localStorage.getItem("rig.shop.demo-atlas") ?? "{}"), psuW }));
      await show("upgrades");
      fireEvent.click(await rail().findByRole("button", { name: /Your list/ }));
      const sum = document.querySelector(".shop-sum")!;
      return { bar: sum.querySelector<HTMLElement>(".shop-power"), line: sum.querySelector("p")! };
    };
    await show("upgrades");
    fireEvent.click(await rail().findByRole("button", { name: /Graphics card/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add NVIDIA GeForce RTX 5070 to your list" }));
    let { bar, line } = await list(850);
    expect(line.textContent).toMatch(/well within your 850 W supply\. Rig would want \d+ W\.$/);
    expect(bar!.classList.contains("over")).toBe(false);
    expect(bar!.style.getPropertyValue("--supply")).toBe("100%");
    expect(parseFloat(bar!.style.getPropertyValue("--draw"))).toBeLessThan(100);
    expect(computed(line, "color")).toBe("var(--text-2)");
    ({ bar, line } = await list(400));
    expect(line.textContent).toMatch(/more than your 400 W supply gives\. Rig would want \d+ W\.$/);
    expect(bar!.classList.contains("over")).toBe(true);
    expect(parseFloat(bar!.style.getPropertyValue("--draw"))).toBeGreaterThan(parseFloat(bar!.style.getPropertyValue("--supply")));
    expect(computed(bar!.querySelector(".shop-power-draw")!, "background")).toBe("var(--look)");
    expect(computed(line, "color")).toBe("var(--look-text)");
    // Without a wattage there's nothing to draw against.
    ({ bar, line } = await list(undefined));
    expect(bar).toBeNull();
    expect(line.textContent).toMatch(/Tell Rig your power supply's wattage/);
  });

  // While the parts loaded the tab was one grey line, and then a page a thousand pixels tall dropped in under it.
  it("holds the pick, the kinds and the first parts' places while the parts load, with the light passing only with motion on", async () => {
    const client = new DemoClient();
    client.shop = () => new Promise(() => {});
    await show("upgrades", client);
    const wait = (await screen.findByText(/Looking at what fits/)).closest("[role=status]")!;
    expect(wait.textContent).toMatch(/^Looking at what fits Atlas/);
    const pick = wait.querySelector(".shop-wait-pick")!;
    expect(computed(pick, "height")).toBe("102px");
    expect(computed(pick, "background")).toMatch(/var\(--surface-2\)$/);
    expect(wait.querySelectorAll(".shop-wait-rail li")).toHaveLength(7);
    expect(computed(wait.querySelector(".shop-grid")!, "grid-template-columns")).toBe("220px minmax(0, 1fr)");
    const rows = wait.querySelectorAll(".shop-wait-rows li");
    expect(rows).toHaveLength(4);
    expect(computed(rows[0], "height")).toBe("52px");
    // The same grey places and passing light as every list's wait, only after a moment, and still with less motion.
    expect(computed(wait, "animation")).toBe("loading-in 200ms var(--ease-out) 150ms backwards");
    expect(computed(pick, "animation")).toBe("ph-sheen 1.6s var(--ease-out) infinite");
    expect(computed(pick, "animation", { width: 1440, reduce: true })).toBe("none");
    expect(computed(wait.querySelector(".shop-wait-rail")!, "display", { width: 390 })).toBe("none");
  });

  // A part's price line was a 160px squiggle: the low and this week's price showed only under the pointer.
  it("rings the lowest week on a part's price line and puts this week's price at its end", async () => {
    await show("upgrades");
    fireEvent.click(await rail().findByRole("button", { name: /Memory/ }));
    const toggle = screen.getByRole("button", { name: "Add Corsair Vengeance 32 GB (2 × 16 GB) to your list" }).closest("li")!.querySelector<HTMLElement>(".shop-row-main")!;
    fireEvent.click(toggle);
    const chart = within(document.getElementById(toggle.getAttribute("aria-controls")!)!).getByRole("img", { name: /^Lowest price over 12 weeks/ });
    const [, lo, now] = chart.getAttribute("aria-label")!.match(/low (\$\d+), high \$\d+, (\$\d+) now/)!;
    const plot = chart.parentElement!;
    expect(plot.querySelector(".shop-hist-now")!.textContent).toBe(now);
    expect(lo).not.toBe(now);
    const ring = chart.querySelector(".shop-hist-low")!;
    expect(computed(ring, "stroke")).toBe("var(--hi)");
    // The ring sits at the line's lowest point: nothing on the line is drawn below it.
    const ys = chart.querySelector("path")!.getAttribute("d")!.match(/[ML][\d.]+ ([\d.]+)/g)!.map((p) => +p.split(" ")[1]);
    expect(+ring.getAttribute("cy")!).toBeCloseTo(Math.max(...ys), 0);
    expect(computed(chart, "width")).toBe("min(100%, 240px)");
  });

  // On a phone the grey line was cut off at "yours h…", hiding what the part adds.
  it("wraps a part's grey line on a phone rather than cutting it off", async () => {
    await show("upgrades");
    fireEvent.click(await rail().findByRole("button", { name: /Graphics card/ }));
    const add = screen.getByRole("button", { name: "Add NVIDIA GeForce RTX 5070 to your list" });
    const what = add.closest("li")!.querySelector(".shop-meta .muted")!;
    expect(computed(what, "white-space", { width: 390 })).toBe("normal");
    expect(computed(what, "overflow", { width: 390 })).toBe("visible");
    expect(computed(what, "white-space", { width: 1440 })).toBe("nowrap");
  });
});
