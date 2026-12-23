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
  /** Twelve changes over twelve days, newest first. */
  const many = () => {
    const client = new DemoClient();
    const changes = client.changes.bind(client);
    client.changes = async (id) => {
      const first = (await changes(id))[0];
      return Array.from({ length: 12 }, (_, i) => ({ ...first, id: `c${i}`, title: `Change ${i + 1}`, at: new Date(Date.now() - (i + 1) * 864e5).toISOString() }));
    };
    return client;
  };

  it("puts what waits for review first, naming what each changes, then the changes, with no line restating how a change goes", async () => {
    await show("changes");
    const waiting = await screen.findByRole("region", { name: /waiting for you$/ });
    const row = within(waiting).getByText(/runs at 60 Hz but can do 165 Hz/).closest("li")!;
    // Its grey line names the setting it changes, the first one in the before and after in its sheet.
    await waitFor(() => expect(row.querySelector(".lr-cut")!.textContent!.trim()).toBeTruthy());
    fireEvent.click(row.querySelector(".lr-row")!);
    expect(row.querySelector(".lr-cut")!.textContent).toBe(screen.getByRole("dialog").querySelector("tbody tr td")!.textContent);
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(within(row).getByRole("button", { name: /^Review:/ }).className).toMatch(/primary/);
    const log = await screen.findByRole("region", { name: "Recent changes" });
    expect(waiting.compareDocumentPosition(log) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // No line at the foot restating how a change goes, and no row saying nothing changes until you say yes.
    expect(screen.queryByText("You see every change first, say yes, and can undo it.")).toBeNull();
    expect(screen.queryByText("Nothing changes until you say yes.")).toBeNull();
    expect(screen.queryByRole("complementary", { name: "How changes work" })).toBeNull();
    // One change has nothing to filter.
    expect(screen.queryByRole("group", { name: "Show only" })).toBeNull();
  });

  it("shows the newest ten changes, then the rest on request, with the filter once there are six or more", async () => {
    await show("changes", many());
    const log = await screen.findByRole("region", { name: "Recent changes" });
    await within(log).findByText("Change 1");
    expect(within(log).getByRole("group", { name: "Show only" })).toBeTruthy();
    expect(within(log).queryByText("Change 10")).toBeTruthy();
    expect(within(log).queryByText("Change 11")).toBeNull();
    const all = within(log).getByRole("button", { name: "Show all 12" });
    fireEvent.click(all);
    expect(within(log).getByText("Change 12")).toBeTruthy();
    expect(all.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(within(log).getByRole("button", { name: "Show fewer" }));
    expect(within(log).queryByText("Change 11")).toBeNull();
  });

  it("leaves how a change goes to the empty page's own words when nothing has changed yet", async () => {
    const client = new DemoClient();
    client.changes = async () => [];
    await show("changes", client);
    await screen.findByRole("region", { name: "Every change, with an Undo" });
    expect(screen.queryByText("You see every change first, say yes, and can undo it.")).toBeNull();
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

  it("opens a PC from anywhere on its row, not only from Open", async () => {
    await show("web");
    const list = await screen.findByRole("list", { name: "Your PCs" });
    const row = within(list).getAllByRole("listitem")[1];
    const name = row.querySelector(".pcl-name b")!.textContent!;
    expect(within(row).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([`Open ${name}`]);
    fireEvent.click(within(row).getByText(name));
    await waitFor(() => expect(location.hash).toBe("#overview"));
  });
});
