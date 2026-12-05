// Home's head and the 3D PC's part blocks: a greeting with the PC's verdict under it, and each main part's name, model
// and temperature now in a block over the model, a way into that part. Figures are set in Inter, never the mono face.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { DemoClient } from "@rig/core/demo";
import type { PC } from "@rig/core";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const pc3d = async () => within(await screen.findByRole("region", { name: "Atlas in 3D" }));

describe("Home's head", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("greets, says how the PC is doing under it, and offers Ask, Customize and then the quick check at the right edge", async () => {
    render(<RigApp client={new DemoClient()} />);
    const h1 = await screen.findByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening)$/ });
    const head = h1.closest("header")!;
    expect(head.querySelector(".f-verdict")!.textContent).toBe("Atlas is running well. One thing needs a look.");
    expect(within(head).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual(["Ask", "Customize Home", "Slow or loud? Check now"]);
  });

  it("says when the PC isn't at its best, and turns the score's block the look color only then", async () => {
    class Low extends DemoClient {
      override watch(id: string, cb: (pc: PC) => void) { return super.watch(id, (pc) => cb({ ...pc, health: 58 })); }
    }
    render(<RigApp client={new Low()} />);
    const h1 = await screen.findByRole("heading", { level: 1, name: /^Good / });
    expect(await within(h1.closest("header")!).findByText(/^Atlas isn't at its best\./)).toBeTruthy();
    expect(screen.getByRole("img", { name: "Health 58 of 100" }).closest(".f-health")!.getAttribute("data-level")).toBe("look");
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
  const root = postcss.parse(readFileSync(join(__dirname, "../src/styles/pages/home.css"), "utf8"));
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
