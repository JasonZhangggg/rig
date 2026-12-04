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

  it("greets a signed-in person by first name, and nobody in the demo", async () => {
    const jason: Account = { id: "u1", name: "Jason Miller", email: "jason@example.com" };
    render(<RigApp client={webClient({ account: async () => jason })} />);
    expect(await screen.findByText(/^Good (morning|afternoon|evening), Jason$/)).toBeTruthy();
    cleanup();
    render(<RigApp client={new DemoClient()} />);
    expect(await screen.findByText(/^Good (morning|afternoon|evening)$/)).toBeTruthy();
  });

  it("opens a new Home on how the PC is doing, what to look at, every part once and the week day by day", async () => {
    render(<RigApp client={new DemoClient()} />);
    const lead = await screen.findByRole("region", { name: /^How .+ is doing$/ });
    expect(lead.textContent).toMatch(/ is running well\. (Nothing needs a look|One thing needs a look|\d+ things need a look)[.:]/);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Home");
    const tiles = (await screen.findAllByRole("heading", { level: 2 })).map((h) => h.textContent);
    expect(tiles.slice(0, 2).join(" | ")).toMatch(/^Things to look at \| Atlas /);
    // The score reads in the lead and each temperature once, in the parts list, so their tiles wait in Add widget.
    expect(within(lead).getByRole("img", { name: /^Health score \d+ of 100$/ })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Temperatures" })).toBeNull();
    // Every part shows, the ones Rig can't read too, as they do on a phone.
    const parts = within(screen.getByRole("list", { name: "Parts" })).getAllByRole("button").map((b) => b.textContent);
    for (const part of ["Graphics card", "Processor", "Power supply", "Case"]) expect(parts.some((t) => t?.startsWith(part)), part).toBe(true);
    expect(screen.queryByText(/more parts?$/)).toBeNull();
    // The week is one chart: a row a day with what ran that evening, its name written out, and how hot it got.
    expect(within(await screen.findByRole("heading", { name: "This week, day by day" }).then((h) => h.closest("section")!)).getAllByText(/^(Baldur's Gate 3|Cyberpunk 2077|Counter-Strike 2)$/).length).toBeGreaterThan(2);
    const week = (await screen.findByRole("heading", { name: "This week, day by day" })).closest("section")!;
    const days = within(week).getAllByRole("listitem").map((li) => li.textContent);
    expect(days).toHaveLength(7);
    expect(days.at(-1)).toMatch(/^Today:/);
    expect(days.some((d) => /from \d+°C at rest to \d+°C at its hottest\. .+, [\d.]+ hours/.test(d ?? ""))).toBe(true);
    expect(within(week).getByText(/played this week/)).toBeTruthy();
    // Questions to ask sit under Things to look at, and one press asks.
    const asks = within(screen.getByRole("group", { name: "Ask Rig" }));
    expect(asks.getAllByRole("button")).toHaveLength(3);
    for (const name of ["Health", "Storage", "Temperatures", "Fans", "Evenings"]) expect(screen.queryByRole("heading", { name })).toBeNull();
    fireEvent.click(asks.getByRole("button", { name: "What should I upgrade first?" }));
    await waitFor(() => expect(screen.queryByText("Things to look at")).toBeNull());
    expect(screen.getAllByText("What should I upgrade first?").length).toBeGreaterThan(0);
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

  it("lets Tab move through the palette until something is typed", async () => {
    render(<RigApp client={new DemoClient()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Search or ask/ }));
    const input = within(await screen.findByRole("dialog", { name: "Search" })).getByRole("textbox", { name: "Search" });
    fireEvent.keyDown(input, { key: "Tab" });
    expect(location.hash).not.toBe("#chat");
    fireEvent.change(input, { target: { value: "fans" } });
    fireEvent.keyDown(input, { key: "Tab" });
    await waitFor(() => expect(location.hash).toBe("#chat"));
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
    await screen.findByRole("tab", { name: "Specs" });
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
