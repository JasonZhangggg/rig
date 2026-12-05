// Changes, Upgrades and Your PCs, as restyled: what each shows in words and controls, so the look can change without
// losing what a person reads or presses.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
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

describe("Changes", () => {
  it("puts How changes work away when asked, keeps it away on the next visit, and brings it back from under the lists", async () => {
    await show("changes");
    const how = await screen.findByRole("complementary", { name: "How changes work" });
    fireEvent.click(within(how).getByRole("button", { name: "Hide how changes work" }));
    expect(screen.queryByRole("complementary", { name: "How changes work" })).toBeNull();
    expect(screen.queryByText("It waits for your yes before it touches anything.")).toBeNull();
    // The keyboard lands on the way back, not nowhere.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "How changes work" }));
    // Another visit: still away.
    cleanup();
    await show("changes");
    const back = await screen.findByRole("button", { name: "How changes work" });
    expect(screen.queryByRole("complementary", { name: "How changes work" })).toBeNull();
    fireEvent.click(back);
    expect(screen.getByRole("complementary", { name: "How changes work" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "How changes work" })).toBeNull();
    cleanup();
    await show("changes");
    expect(await screen.findByRole("complementary", { name: "How changes work" })).toBeTruthy();
  });

  it("marks a fix waiting for review in words, and says beside the list how a change goes", async () => {
    await show("changes");
    const waiting = await screen.findByRole("region", { name: /^Waiting for review/ });
    const row = within(waiting).getByText(/runs at 60 Hz but can do 165 Hz/).closest("li")!;
    expect(within(row).getByText("Waiting for your review.")).toBeTruthy();

    const how = await screen.findByRole("complementary", { name: "How changes work" });
    const steps = within(how).getAllByRole("listitem").map((li) => li.textContent);
    expect(steps).toHaveLength(4);
    expect(steps[1]).toMatch(/waits for your yes/);
    expect(steps[3]).toMatch(/can't be undone, Rig says so before you say yes/);
  });

  it("leaves the steps to the empty page's own words when nothing has changed yet", async () => {
    const client = new DemoClient();
    client.changes = async () => [];
    await show("changes", client);
    await screen.findByRole("region", { name: "Every change, with an Undo" });
    expect(screen.queryByRole("complementary", { name: "How changes work" })).toBeNull();
  });
});

describe("Upgrades", () => {
  const prices = () => within(screen.getByRole("list", { name: /Memory that could go in Atlas/ })).getAllByRole("listitem")
    .map((li) => Number(li.textContent!.match(/\$([\d,]+)/)![1].replace(/,/g, "")));

  it("orders the parts from one Sort menu beside the search, the order in use ticked", async () => {
    await show("upgrades");
    fireEvent.click(await within(await screen.findByRole("navigation", { name: "Kinds of part" })).findByRole("button", { name: /Memory/ }));
    expect(screen.queryByRole("combobox")).toBeNull();
    const sortBy = (name: string) => {
      fireEvent.click(screen.getByRole("button", { name: /^Sort:/ }));
      const menu = within(screen.getByRole("menu", { name: "Sort" }));
      fireEvent.click(menu.getByRole("menuitemradio", { name }));
    };
    expect(screen.getByRole("button", { name: "Sort: Best fit" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Sort:/ }));
    expect(within(screen.getByRole("menu", { name: "Sort" })).getByRole("menuitemradio", { name: "Best fit" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /^Sort:/ }));

    sortBy("Highest price");
    expect(screen.getByRole("button", { name: "Sort: Highest price" })).toBeTruthy();
    expect(screen.queryByRole("menu", { name: "Sort" })).toBeNull();
    const high = prices();
    expect(high.length).toBeGreaterThan(1);
    expect([...high].sort((a, b) => b - a)).toEqual(high);

    sortBy("Lowest price");
    const low = prices();
    expect([...low].sort((a, b) => a - b)).toEqual(low);
  });
});

describe("Your PCs", () => {
  it("lists every PC as a row with its health, whether it's on, and a way in", async () => {
    await show("web");
    const list = await screen.findByRole("list", { name: "Your PCs" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(4);
    const den = rows.find((r) => within(r).queryByText("Den PC"))!;
    expect(within(den).getByText("64")).toBeTruthy();
    expect(within(den).getByText(/Last seen/)).toBeTruthy();
    fireEvent.click(within(rows[0]).getByRole("button", { name: /^Open / }));
    await waitFor(() => expect(location.hash).toBe("#overview"));
  });
});
