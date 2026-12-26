// Home's head and the 3D PC's part blocks: a greeting with the PC's verdict under it, and each main part's name, model
// and temperature now in a block over the model, a way into that part. Figures are set in Inter, never the mono face.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { homeWithout } from "./home";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { DemoClient } from "@rig/core/demo";
import type { PC } from "@rig/core";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const pc3d = async () => within(await screen.findByRole("region", { name: "Atlas in 3D" }));

/** The demo's PC as it would be without its crashes, the one problem that leads its verdict. */
class Calm extends DemoClient {
  constructor(private also: (pc: PC) => Partial<PC> = () => ({})) { super(); }
  override watch(id: string, cb: (pc: PC) => void) {
    return super.watch(id, (pc) => { const calm = { ...pc, issues: (pc.issues ?? []).filter((i) => i.id !== "crashes") }; cb({ ...calm, ...this.also(calm) }); });
  }
}

describe("Home's head", { timeout: 20_000 }, () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); homeWithout("todo"); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("greets, says how the PC is doing under it, and offers Ask, Customize and then What's wrong? at the right edge", async () => {
    render(<RigApp client={new Calm()} />);
    const h1 = await screen.findByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening)$/ });
    const head = h1.closest("header")!;
    expect(head.querySelector(".f-verdict")!.textContent).toBe("Atlas is running well. One thing needs a look.");
    expect(within(within(head).getByRole("group", { name: "Home" })).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual(["Ask", "Customize Home", "What's wrong?"]);
  });

  // The demo's crashes are a problem, so they lead: "running well" beside them would be wrong.
  it("leads with a problem by name, then says how many more need a look", async () => {
    render(<RigApp client={new DemoClient()} />);
    const h1 = await screen.findByRole("heading", { level: 1, name: /^Good / });
    expect(h1.closest("header")!.querySelector(".f-verdict")!.textContent).toBe("Atlas needs a look. Windows crashed twice in two weeks. One more thing needs a look.");
  });

  it("leaves what needs a look to Things to look at while that's on Home", async () => {
    localStorage.clear();
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText("Things to look at");
    expect(document.querySelector(".f-verdict")).toBeNull();
  });

  // On a Home someone arranged, Things to look at can be hidden.
  it("opens everything that needs a look from the line at the top, wherever Things to look at is", async () => {
    render(<RigApp client={new DemoClient()} />);
    const h1 = await screen.findByRole("heading", { level: 1, name: /^Good / });
    fireEvent.click(within(h1.closest("header")!).getByRole("button", { name: /^Windows crashed twice in two weeks\. One more thing needs a look$/ }));
    expect(await screen.findByRole("dialog", { name: "Things to look at" })).toBeTruthy();
  });

  it("says when the PC isn't at its best, and turns the score's block the look color only then", async () => {
    render(<RigApp client={new Calm(() => ({ health: 58 }))} />);
    const h1 = await screen.findByRole("heading", { level: 1, name: /^Good / });
    expect(await within(h1.closest("header")!).findByText(/^Atlas isn't at its best\./)).toBeTruthy();
    expect(screen.getByRole("img", { name: "Health 58 of 100" }).closest(".f-health")!.getAttribute("data-level")).toBe("look");
  });

  it("never says running well while a part is at its limit, and names that part first", async () => {
    const limit = { id: "gpu-hot", severity: "bad" as const, part: "gpu", title: "Graphics card is at its 88°C limit", body: "", action: "Ask what to do", go: "chat" as const };
    render(<RigApp client={new Calm((pc) => ({ health: 84, issues: [...pc.issues!, limit] }))} />);
    const h1 = await screen.findByRole("heading", { level: 1, name: /^Good / });
    const verdict = h1.closest("header")!.querySelector(".f-verdict")!;
    await waitFor(() => expect(verdict.textContent).toBe("Atlas needs a look. Graphics card is at its 88°C limit. One more thing needs a look."));
  });
});

describe("the 3D PC's part blocks", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("puts each main part's name, model and temperature inside its block over the model, with no row of temperatures under it", async () => {
    render(<RigApp client={new DemoClient()} />);
    const blocks = within((await pc3d()).getByRole("group", { name: "Parts and their temperatures now" })).getAllByRole("button");
    expect(blocks.map((b) => b.querySelector(".f-block-type")!.textContent)).toEqual(["Processor", "Graphics card", "Memory", "Motherboard"]);
    expect(blocks[0].textContent).toMatch(/^ProcessorRyzen 7 7800X3D$|^Processor\d+°Ryzen 7 7800X3D$/);
    expect(blocks[0].querySelector(".f-block-temp")!.textContent).toMatch(/^\d+°$/);
    expect(screen.queryByRole("group", { name: "Temperatures now" })).toBeNull();
    // The finding's card over the model and its stepper are gone: findings live in Things to look at.
    expect(screen.queryByRole("group", { name: "Picked from Things to look at" })).toBeNull();
  });

  it("opens a block's part in My PC", async () => {
    render(<RigApp client={new DemoClient()} />);
    fireEvent.click(within((await pc3d()).getByRole("group", { name: "Parts and their temperatures now" })).getAllByRole("button")[0]);
    expect(await screen.findByRole("heading", { level: 1, name: /Ryzen 7 7800X3D/ })).toBeTruthy();
    expect(location.hash).toBe("#pc/cpu");
  });

  it("keeps the views in one group on the model: heat, exploded and the full 3D view", async () => {
    render(<RigApp client={new DemoClient()} />);
    const tools = within((await pc3d()).getByRole("group", { name: "3D view" }));
    expect(tools.getAllByRole("button").map((b) => b.textContent)).toEqual(["Heat", "Exploded"]);
    expect(tools.getByRole("link", { name: "Open 3D view" })).toBeTruthy();
  });
});

describe("Home's figures", () => {
  // Home's look is home.css with home-hero.css over it, and each selector is set in one of them.
  const root = postcss.parse(["home.css", "home-hero.css"].map((f) => readFileSync(join(__dirname, "../src/styles/pages", f), "utf8")).join("\n"));
  const parts = postcss.parse(readFileSync(join(__dirname, "../src/styles/pages/partbypart.css"), "utf8"));
  const font = (sheet: postcss.Root, selector: string) => {
    let out = "";
    sheet.walkRules((r) => { if (r.selector === selector) r.walkDecls(/^font(-family)?$/, (d) => { out += d.value; }); });
    return out;
  };

  it("sets the readings and the open count in Inter, not the mono face", () => {
    for (const sel of [".f-block-temp", ".f-block-name", ".f-count"]) expect(font(root, sel)).toMatch(/var\(--(font|t-label)\)/);
    expect(font(parts, ".pbp-now b")).toMatch(/var\(--font\)/);
  });

  it("never sets a sentence or a label in it", () => {
    for (const sel of [".f-verdict", ".f-block-type"]) expect(font(root, sel)).not.toMatch(/--mono/);
    expect(font(parts, ".pbp-week > span:not(.pbp-track)")).not.toMatch(/--mono/);
    expect(font(parts, ".pbp-now b small")).toMatch(/var\(--font\)/);
  });
});

describe("Health's ring", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("opens what the score is made of on a press, touch or mouse, with the way to the readings at its foot", async () => {
    render(<RigApp client={new DemoClient()} />);
    const ring = await screen.findByRole("button", { name: /^Health \d+ of 100$/ });
    expect(ring.getAttribute("aria-haspopup")).toBe("dialog");
    fireEvent.click(ring);
    const card = within(await screen.findByRole("dialog", { name: /^Health \d+ of 100$/ }));
    expect(card.getByText(/^Below full marks: Crashes and errors, Startup and speed\./)).toBeTruthy();
    // Each area with its score, the lowest first, and what costs it points.
    const rows = card.getAllByRole("listitem").map((li) => li.textContent);
    expect(rows[0]).toMatch(/^Crashes and errorsWindows crashed twice in two weeks\d+$/);
    expect(rows[1]).toMatch(/^Startup and speed\d+ apps? starts? with Windows\d+$/);
    expect(rows.slice(2).every((r) => /100$/.test(r ?? ""))).toBe(true);
    expect(card.getByRole("link", { name: "See readings" }).getAttribute("href")).toBe("#logs");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /^Health / })).toBeNull());
  });

  // It said "Every other check passed" with Temperatures at 100, beside a graphics card that runs hot in Things to look at.
  it("names what still needs a look that the score doesn't count, until it's marked done", async () => {
    render(<RigApp client={new DemoClient()} />);
    const title = "Graphics card runs hotter than it used to";
    fireEvent.click(await screen.findByRole("button", { name: /^Health \d+ of 100$/ }));
    let card = within(await screen.findByRole("dialog", { name: /^Health \d+ of 100$/ }));
    expect(card.getByText(`Not in the score, but still needs a look: ${title}.`)).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /^Health / })).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: `Mark done: ${title}` }));
    fireEvent.click(screen.getByRole("button", { name: /^Health \d+ of 100$/ }));
    card = within(await screen.findByRole("dialog", { name: /^Health \d+ of 100$/ }));
    expect(card.queryByText(/Not in the score/)).toBeNull();
  });
});
