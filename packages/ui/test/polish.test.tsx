// Rough edges that were fixed: the greeting, what shows
// when the server can't be reached, and Escape closing what's open.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Account, RigClient } from "@rig/core";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { greeting, firstName } = await import("../src/pages/shared");
const { limitWords } = await import("../src/pages/PCPage");

async function open(route: string) {
  await act(async () => { location.hash = route; window.dispatchEvent(new HashChangeEvent("hashchange")); });
}

/** The demo, but talking like the website, with parts of it failing on request. */
function webClient(over: Partial<Pick<RigClient, "account" | "machines">>): RigClient {
  const demo = new DemoClient();
  return Object.assign(Object.create(demo), { kind: "web", ...over }) as RigClient;
}

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => cleanup());

describe("Greeting", () => {
  it("fits the time of day, with late nights as evening", () => {
    expect([2, 5, 11, 12, 17, 18, 23].map((h) => greeting(h))).toEqual(
      ["Good evening", "Good morning", "Good morning", "Good afternoon", "Good afternoon", "Good evening", "Good evening"]);
  });

  it("uses a first name, and nothing when the name isn't one", () => {
    expect(firstName("Jason Miller")).toBe("Jason");
    expect(firstName("  jason ")).toBe("Jason");
    expect(firstName("McKenzie")).toBe("McKenzie");
    expect(firstName("jason@example.com")).toBeNull();
    expect(firstName("")).toBeNull();
    expect(firstName(undefined)).toBeNull();
  });

  it("greets a signed-in person by first name, and nobody by name in the demo", async () => {
    const jason: Account = { id: "u1", name: "Jason Miller", email: "jason@example.com" };
    render(<RigApp client={webClient({ account: async () => jason })} />);
    expect(await screen.findByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening), Jason$/ })).toBeTruthy();
    cleanup();
    render(<RigApp client={new DemoClient()} />);
    expect(await screen.findByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening)$/ })).toBeTruthy();
  });

  it("opens a new Home on how the PC is doing, what to look at, each temperature once on the 3D PC, storage, and the week", async () => {
    render(<RigApp client={new DemoClient()} />);
    const h1 = await screen.findByRole("heading", { level: 1, name: /^Good / });
    expect(h1.closest("header")!.textContent).toMatch(/Atlas (is running well|needs a look\. Windows crashed [^.]+)\. (Nothing needs a look|One (more )?thing needs a look|\d+ (more )?things need a look)\./);
    // The week's card is named for the hours it counts once its history arrives, so wait for that before reading the row.
    await screen.findByRole("heading", { level: 2, name: "When you played" });
    const tiles = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    // Health and what needs a look first, beside the PC in 3D; then what's now, then history, each chart saying so.
    expect(tiles).toEqual(["Health", "Storage", "Things to look at", "Temperatures this week", "Fans", "When you played"]);
    // Health is one compact card: the score in its ring, with the title and the way to the readings beside it, and no sentence.
    const health = screen.getByRole("img", { name: /^Health \d+ of 100$/ }).closest("section")!;
    expect(within(health as HTMLElement).getByRole("link", { name: "See readings" }).getAttribute("href")).toBe("#logs");
    expect(health.querySelector("p")).toBeNull();
    // Each live temperature shows once, as now, in the 3D PC's part blocks: the part by part list waits in Add widget.
    expect(within(screen.getByRole("group", { name: "Parts and their temperatures now" })).getAllByText(/^\d+°$/)).toHaveLength(3);
    expect(screen.queryByRole("list", { name: "Parts" })).toBeNull();
    // Storage has its summary: how full, and each drive by name.
    const storage = within(screen.getByRole("heading", { name: "Storage" }).closest("section")!);
    expect(storage.getByText(/^\d+%$/).parentElement!.textContent).toMatch(/^\d+%Used$/);
    expect(storage.getByText(/^C: Samsung 990 PRO 2 TB$/)).toBeTruthy();
    // The week's play names what ran, written out.
    const week = within((await screen.findByRole("heading", { name: "When you played" })).closest("section")!);
    expect((await week.findAllByText(/^(Baldur's Gate 3|Cyberpunk 2077|Counter-Strike 2)/)).length).toBeGreaterThan(2);
    // A row a day, then a key that names each game.
    const [daysList, key] = week.getAllByRole("list");
    expect(within(daysList).getAllByRole("listitem")).toHaveLength(7);
    expect(key).toBe(week.getByRole("list", { name: "Games" }));
    // Questions to ask sit under Things to look at, and one press asks.
    const asks = within(screen.getByRole("group", { name: "Ask Rig" }));
    expect(asks.getAllByRole("button")).toHaveLength(3);
    fireEvent.click(asks.getByRole("button", { name: "What should I upgrade first?" }));
    const side = within(await screen.findByRole("complementary", { name: "Ask" }));
    expect(side.getAllByText("What should I upgrade first?").length).toBeGreaterThan(0);
  });
});

describe("When the server can't be reached", () => {
  it("says so calmly on the website instead of showing sign-in, and tries again", async () => {
    let up = false;
    const account = vi.fn(async () => { if (!up) throw new Error("Rig's server isn't answering right now."); return { id: "u1", name: "Jason", email: "j@example.com" }; });
    render(<RigApp client={webClient({ account })} requireAccount />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/can't reach its server/);
    expect(screen.queryByRole("heading", { name: "Sign in" })).toBeNull();
    up = true;
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await screen.findByText(/Things to look at/i);
  });

  it("doesn't claim there are no PCs when the list couldn't be read", async () => {
    render(<RigApp client={webClient({ machines: async () => { throw new Error("offline"); } })} />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/can't reach your PCs/);
    expect(screen.queryByText(/No PCs yet/)).toBeNull();
  });
});

describe("Escape and focus", () => {
  it("closes the search palette from anywhere and puts focus back", async () => {
    render(<RigApp client={new DemoClient()} />);
    const search = await screen.findByRole("button", { name: /Search or ask/ });
    search.focus();
    fireEvent.click(search);
    await screen.findByRole("dialog", { name: "Search" });
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull());
    expect(document.activeElement).toBe(search);
  });

  it("lets Tab move through the palette whatever is typed, and asks Rig with Ctrl Enter", async () => {
    render(<RigApp client={new DemoClient()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Search or ask/ }));
    const palette = within(await screen.findByRole("dialog", { name: "Search" }));
    const input = palette.getByRole("textbox", { name: "Search" });
    fireEvent.change(input, { target: { value: "fans" } });
    fireEvent.keyDown(input, { key: "Tab" });
    expect(screen.getByRole("dialog", { name: "Search" })).toBeTruthy();
    expect(location.hash).not.toBe("#chat");
    expect(palette.getByText("to ask Rig").textContent).toMatch(/Ctrl\s*Enter\s*to ask Rig/);
    // The arrow keys say where the highlight went, since focus stays in the box.
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(palette.getByText(/, 2 of \d+$/)).toBeTruthy();
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
    await screen.findByRole("complementary", { name: "Ask" });
  });

  it("opens the game picked in the palette, not the list of games", async () => {
    render(<RigApp client={new DemoClient()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Search or ask/ }));
    const palette = within(await screen.findByRole("dialog", { name: "Search" }));
    fireEvent.change(palette.getByRole("textbox", { name: "Search" }), { target: { value: "cyber" } });
    const game = await palette.findByRole("button", { name: /^Cyberpunk 2077/ });
    expect(game.textContent).toMatch(/\d+ h this month/);
    expect(game.textContent).not.toMatch(/FPS/);
    fireEvent.click(game);
    expect(location.hash).toBe("#games/cyberpunk-2077");
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    expect(await screen.findByRole("heading", { level: 1, name: "Cyberpunk 2077" })).toBeTruthy();
  });

  it("closes Customize, then the part's details, with Escape", async () => {
    render(<RigApp client={new DemoClient()} />);
    await open("pc");
    const customize = await screen.findByRole("button", { name: "Customize" });
    fireEvent.click(customize);
    await screen.findByRole("dialog", { name: "Customize" });
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Customize" })).toBeNull();
    expect(document.activeElement).toBe(customize);

    fireEvent.click(await screen.findByRole("button", { name: /Storage/ }));
    await screen.findByRole("tab", { name: "Drives" });
    fireEvent.keyDown(document.body, { key: "Escape" });
    await screen.findByRole("heading", { name: "Parts" });
  });
});

describe("Part limits", () => {
  it("says over the limit when a part is past it, not zero under", () => {
    expect(limitWords(80, 88)).toBe("8° under its 88°C limit");
    expect(limitWords(91, 88)).toBe("3° over its 88°C limit");
    expect(limitWords(88, 88)).toBe("right at its 88°C limit");
    expect(limitWords(80, undefined)).toBe("running warm");
  });

  it("converts the gap as a difference in °F, not as a temperature", () => {
    expect(limitWords(80, 88, "f")).toBe("14° under its 190°F limit");
    expect(limitWords(91, 88, "f")).toBe("5° over its 190°F limit");
  });
});
