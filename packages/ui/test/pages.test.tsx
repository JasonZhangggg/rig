// Changes, Upgrades, Games, History and My PC: what each leads with, what waits behind a button,
// and what each says when there's little or nothing to show yet.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { cleanEvents, serviceCommand, type Change, type Command, type Inventory, type PC, type Upgrade } from "@rig/core";
import { DemoClient, demoApply, demoCards } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { dayLabel } = await import("../src/pages/Changes");
const { bestPick } = await import("../src/pages/upgrades/pick");

async function show(route: string, client = new DemoClient()) {
  location.hash = route;
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  return client;
}

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => cleanup());

/** Opens a change's or a waiting fix's row, which is itself the button, and returns its sheet. */
const openRow = (title: string | RegExp) => {
  const b = screen.getByText(title, { selector: ".lr-row b" }).closest("button")!;
  fireEvent.click(b);
  return within(screen.getByRole("dialog"));
};

describe("Changes", () => {
  it("lists what waits for the person above the changes, and each row opens what's behind it", async () => {
    await show("changes");
    const waiting = await screen.findByRole("region", { name: "1 change waiting for you" });
    const fix = openRow(/runs at 60 Hz but can do 165 Hz/);
    await fix.findByText("60 Hz");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // One change needs no filter.
    expect(screen.queryByRole("group", { name: "Show only" })).toBeNull();

    const row = screen.getByText("Turned off NVIDIA Broadcast at startup").closest("li")!;
    expect(within(row).getByText(new RegExp(`^${dayLabel(new Date(Date.now() - 5 * 864e5).toISOString())}, .* By Rig, after you said yes\\.$`))).toBeTruthy();
    const change = openRow("Turned off NVIDIA Broadcast at startup");
    expect(change.getByText("Starts with Windows")).toBeTruthy();
    // Turning a startup app off is meant to lighten the PC, so Rig compares the week before with the time since.
    const measured = await change.findByRole("group", { name: "Before and after" });
    expect(within(measured).getByText(/^(Since this change, |Rig sees no clear difference since this change\.)/)).toBeTruthy();
    expect(within(measured).getByText("Memory in use when quiet")).toBeTruthy();
    expect(within(measured).getAllByText(/^\d+% → \d+%$/).length).toBeGreaterThan(0);
    // Rig also reads Windows' logs for trouble after the change, and keeps reading for a week.
    const logs = await change.findByRole("group", { name: "Windows' logs" });
    expect(within(logs).getByText("No trouble in Windows' logs so far; Rig keeps checking for a week.")).toBeTruthy();
    expect(change.getByRole("button", { name: "Undo: Turned off NVIDIA Broadcast at startup" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(within(waiting).getAllByRole("button", { name: /^Review:/ })[0]);
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  // What a waiting change changes came a moment later and pushed the list under it down 15 px.
  it("keeps the line under a waiting change while what it changes is still being read", async () => {
    const client = new DemoClient();
    client.preview = () => new Promise(() => {});
    await show("changes", client);
    const waiting = await screen.findByRole("region", { name: "1 change waiting for you" });
    expect(waiting.querySelector(".lr-cut")!.textContent).toBe("\u00a0");
  });

  it("says when a Windows update put a change back, and makes it again only from a new card", async () => {
    const pace = DemoClient.pace;
    DemoClient.pace = 0;
    onTestFinished(() => { DemoClient.pace = pace; });
    const client = new DemoClient();
    const card = demoCards.find((c) => c.key === "registry")!;
    const reply = demoApply(card);
    if (reply.outcome !== "applied") throw new Error("the demo card should apply");
    const pcs = (client as unknown as { pcs: Record<string, { changes: Change[] }> }).pcs;
    const at = new Date(Date.now() - 20 * 864e5).toISOString();
    pcs["demo-atlas"].changes.push({
      id: "kept", machineId: "demo-atlas", at, title: card.title, by: "you", status: "applied", why: "", result: "", diff: [], tier: 2,
      applied: [{ step: { kind: "command", cmd: card.cmd }, undo: reply.undo, rows: [] }],
      drift: { at: new Date(Date.now() - 864e5).toISOString(), build: "26100.2894", steps: [{ undoId: reply.undo.id, back: ["ShowSecondsInSystemClock"], changed: [] }] },
    } as Change);
    await show("changes", client);
    const row = (await screen.findByText(card.title)).closest("li")!;
    expect(within(row).getByText(/ By you\. After a Windows update, this is back to how it was before your change\. Open it to make it again\.$/)).toBeTruthy();
    const sheet = openRow(card.title);
    fireEvent.click(sheet.getByRole("button", { name: "Make it again…" }));
    // Nothing runs until Rig reads the settings now and the person applies.
    const read = vi.spyOn(client, "previewStep"), made = vi.spyOn(client, "applyStep");
    fireEvent.click(await sheet.findByRole("button", { name: "Review" }));
    const apply = await sheet.findByRole("button", { name: "Apply" }) as HTMLButtonElement;
    expect(read).toHaveBeenCalledTimes(1);
    expect(made).not.toHaveBeenCalled();
    await waitFor(() => expect(apply.disabled).toBe(false));
    fireEvent.click(apply);
    // The row says so, and the card stays to show what happened.
    expect(await within(row).findByText(/ By you\. You made it again after the update\.$/)).toBeTruthy();
    expect(within(sheet.getByRole("region", { name: "Change one setting" })).getByText("It worked. Rig checked it afterwards.")).toBeTruthy();
  });

  it("says when Windows logged trouble after a change, with what it found", async () => {
    const client = new DemoClient();
    const pcs = (client as unknown as { pcs: Record<string, { changes: Change[] }> }).pcs;
    const at = Date.now() - 2 * 864e5;
    const cmd = serviceCommand({ name: "Spooler", startType: "disabled" }) as Command;
    const reply = demoApply(demoCards.find((c) => c.key === "registry")!);
    if (reply.outcome !== "applied") throw new Error("the demo card should apply");
    pcs["demo-atlas"].changes.push({
      id: "spooler", machineId: "demo-atlas", at: new Date(at).toISOString(), title: "Set the Spooler service to never start", by: "you", status: "applied", why: "", result: "", diff: [], tier: 2,
      applied: [{ step: { kind: "command", cmd }, undo: reply.undo, rows: [] }],
    } as Change);
    client.events = async () => cleanEvents([
      { t: at + 36e5, log: "System", source: "Service Control Manager", id: 7031, level: "error", message: "", facts: { service: "Spooler" } },
      { t: at + 2 * 36e5, log: "System", source: "Service Control Manager", id: 7031, level: "error", message: "", facts: { service: "Spooler" } },
    ]);
    await show("changes", client);
    const row = (await screen.findByText("Set the Spooler service to never start")).closest("li")!;
    // The row itself says so: it was only behind Details.
    expect(await within(row).findByText(/Windows logged trouble after it\.$/)).toBeTruthy();
    const logs = await openRow("Set the Spooler service to never start").findByRole("group", { name: "Windows' logs" });
    expect(within(logs).getByText("Windows logged trouble after this change. Undo puts it back.")).toBeTruthy();
    expect(within(logs).getByText("The Spooler service failed twice since this change.")).toBeTruthy();
  });

  // A setting worth knowing about was marked as a problem on Changes, and as worth knowing on Home.
  it("marks a waiting change as a problem only when what's behind it needs a look", async () => {
    const red = (title: RegExp) => within(within(screen.getByRole("region", { name: /waiting for you$/ })).getByText(title).closest("li")!).queryByRole("img", { name: "Needs a look:" }) !== null;
    await show("changes");
    await screen.findByRole("region", { name: /waiting for you$/ });
    expect(red(/runs at 60 Hz/)).toBe(false);
    cleanup();

    const client = new DemoClient();
    const watch = client.watch.bind(client);
    client.watch = (id, cb) => watch(id, (pc) => cb({ ...pc, issues: (pc.issues ?? []).map((i) => (i.fix?.length ? { ...i, severity: "warn" as const } : i)) }));
    await show("changes", client);
    await screen.findByRole("region", { name: /waiting for you$/ });
    expect(red(/runs at 60 Hz/)).toBe(true);
  });

  it("starts with the changes when nothing waits", async () => {
    const client = new DemoClient();
    const watch = client.watch.bind(client);
    client.watch = (id, cb) => watch(id, (pc) => cb({ ...pc, issues: (pc.issues ?? []).filter((i) => !i.fix?.length) }));
    await show("changes", client);
    await screen.findByRole("heading", { name: "Recent changes" });
    expect(screen.queryByRole("region", { name: /waiting for you$/ })).toBeNull();
  });

  it("filters the list from the counts", async () => {
    // Six changes, the fewest that get a filter.
    const client = new DemoClient();
    const changes = client.changes.bind(client);
    client.changes = async (id) => {
      const list = await changes(id);
      const first = list[0];
      return [...list, ...Array.from({ length: 5 }, (_, i) => ({ ...first, id: `older${i}`, title: `Older change ${i + 1}`, at: new Date(new Date(first.at).getTime() - (i + 1) * 864e5).toISOString() }))];
    };
    await show("changes", client);
    fireEvent.click(await screen.findByRole("button", { name: "Undo: Turned off NVIDIA Broadcast at startup" }));
    expect(await screen.findByRole("button", { name: /^Redo: / })).toBeTruthy();
    const counts = screen.getByRole("group", { name: "Show only" });
    expect(within(counts).getByRole("button", { name: /Undone/ }).textContent).toBe("1Undone");
    fireEvent.click(within(counts).getByRole("button", { name: /Undone/ }));
    expect(screen.getByRole("heading", { name: "Undone" })).toBeTruthy();
    fireEvent.click(within(counts).getByRole("button", { name: /All/ }));
    expect(screen.getByRole("heading", { name: "Recent changes" })).toBeTruthy();
  });

  it("says what will show up when nothing has changed yet", async () => {
    const client = new DemoClient();
    client.changes = async () => [];
    const watch = client.watch.bind(client);
    client.watch = (id, cb) => watch(id, (pc) => cb({ ...pc, issues: (pc.issues ?? []).filter((i) => !i.fix?.length) }));
    await show("changes", client);
    const empty = await screen.findByRole("region", { name: "Every change, with an Undo" });
    expect(within(empty).getByText(/When you say yes to a fix, it shows up here/)).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Show only" })).toBeNull();
    // The example change is a picture: nothing in it can be pressed or read out as a real change.
    expect(within(empty).queryByRole("button", { name: "Undo" })).toBeNull();
    fireEvent.click(within(empty).getByRole("button", { name: "Ask Rig what to fix" }));
    await waitFor(() => expect(location.hash).toBe("#chat"));
  });

  it("points to the waiting fixes when nothing has changed yet but some wait for review", async () => {
    const client = new DemoClient();
    client.changes = async () => [];
    await show("changes", client);
    await screen.findByRole("region", { name: /waiting for you$/ });
    const empty = screen.getByRole("region", { name: "Every change, with an Undo" });
    expect(within(empty).getByText(/Once you say yes to a fix above/)).toBeTruthy();
    expect(within(empty).queryByRole("button")).toBeNull();
  });

  it("names days the way people say them", () => {
    const now = new Date(2026, 10, 17, 9);
    expect(dayLabel(new Date(2026, 10, 17, 1).toISOString(), now)).toBe("Today");
    expect(dayLabel(new Date(2026, 10, 16, 23).toISOString(), now)).toBe("Yesterday");
    expect(dayLabel(new Date(2026, 10, 12, 18).toISOString(), now)).toMatch(/November 12/);
  });
});

describe("Upgrades", () => {
  const rail = () => within(screen.getByRole("navigation", { name: "Kinds of part" }));
  const row = (name: RegExp) => screen.getAllByRole("button", { name })[0].closest("li")!;

  it("is a tab of My PC that leads with Rig's pick and opens the parts for it", async () => {
    await show("upgrades");
    expect(await screen.findByRole("heading", { level: 1, name: "Atlas" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Upgrades" }).getAttribute("aria-current")).toBe("page");
    expect(await screen.findByText("Another case fan")).toBeTruthy();
    expect(screen.getAllByText(/Graphics card runs hotter than it used to/).length).toBeGreaterThan(0);
    // A free change is one line under the pick, and the pick has the tab's one filled button.
    expect(screen.getByText(/runs at 60 Hz but can do 165 Hz/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Review" }).className).not.toContain("primary");
    // The list under the pick already shows its kind, so the pick says so in place of a button that would do nothing.
    expect(screen.getByRole("heading", { level: 2, name: "Case fans" })).toBeTruthy();
    expect(screen.getByText("Showing below")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "See parts that fit" })).toBeNull();
    // Another kind open: the pick's one filled button brings its parts back, with the keyboard on their heading.
    fireEvent.click(rail().getByRole("button", { name: /Memory/ }));
    const main = screen.getByRole("main");
    expect(main.querySelectorAll(".btn.primary")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "See parts that fit" }));
    const head = screen.getByRole("heading", { level: 2, name: "Case fans" });
    await waitFor(() => expect(document.activeElement).toBe(head));
    expect(screen.getByText("Showing below")).toBeTruthy();
  });

  // The pick was "Add 2 × 8 GB", and the list it pointed at held one other kit, marked "a different kit from yours".
  it("says so when the list doesn't have the memory it picked, with what to match, and helps find it", async () => {
    localStorage.setItem("rig.pc", "demo-forge");
    await show("upgrades", new DemoClient({ optane: true }));
    expect(await screen.findByRole("heading", { level: 2, name: /^Add 2 × 8 GB/ })).toBeTruthy();
    expect(screen.getByText(/2 of 4 slots are free\. Matching your current kit \(\S+\) keeps it stable\. Rig's list below doesn't have that kit\.$/)).toBeTruthy();
    expect(screen.queryByText("Showing below")).toBeNull();
    expect(screen.getByRole("button", { name: "Ask what to buy" }).className).toContain("primary");
  });

  it("checks memory against Atlas: same kit fits, the wrong type is hidden until asked for", async () => {
    await show("upgrades");
    fireEvent.click(await rail().findByRole("button", { name: /Memory/ }));
    expect(screen.getByText("Atlas has 2 × 16 GB DDR5 at 6000 MT/s. 2 of 4 slots free.")).toBeTruthy();
    expect(screen.getByRole("note").textContent).toMatch(/Demo prices/);
    const kit = row(/Corsair Vengeance 32 GB/);
    expect(within(kit).getByText("Fits")).toBeTruthy();
    expect(within(kit).getByText("64 GB in all, up from 32 GB")).toBeTruthy();
    expect(screen.queryByText(/Kingston Fury Beast/)).toBeNull();

    fireEvent.click(within(kit).getByRole("button", { expanded: false }));
    expect(within(kit).getByText("Same kit as yours, into the 2 free slots.")).toBeTruthy();
    expect(within(kit).getByText(/Four sticks of DDR5 often run slower/)).toBeTruthy();
    expect(within(kit).getByRole("img", { name: /Lowest price over 12 weeks \(demo\)/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Show 2 that won't fit" }));
    expect(within(row(/Kingston Fury Beast/)).getByText("Won't fit")).toBeTruthy();
    // Both show, not only those that fit in the first five.
    expect(within(row(/Crucial 32 GB/)).getByText("Won't fit")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Show all/ })).toBeNull();
  });

  it("lists no processor as one that could go in when Rig can't tell the socket", async () => {
    const client = new DemoClient();
    const atlas = (client as unknown as { pcs: Record<string, { inv: Inventory }> }).pcs["demo-atlas"];
    atlas.inv.cpu = { ...atlas.inv.cpu, name: "Some Processor" };
    atlas.inv.board = { ...atlas.inv.board, product: "0K3CM7" };
    await show("upgrades", client);
    fireEvent.click(await rail().findByRole("button", { name: /Processor/ }));
    expect(screen.getByText(/Rig couldn't tell which socket its board has, so it can't say which processors fit\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Ryzen 7 9700X/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show all 4 anyway" }));
    expect(within(row(/Ryzen 7 9700X/)).getByText(/Check first/).textContent).toBe("Check first: which socket");
    // The cooler list doesn't claim a check it couldn't make.
    fireEvent.click(rail().getByRole("button", { name: /CPU cooler/ }));
    expect(screen.queryByText(/Rig checks each one fits/)).toBeNull();
    expect(screen.getByText(/Rig couldn't tell its processor's socket/)).toBeTruthy();
  });

  it("builds a list with a total and the power it needs", async () => {
    await show("upgrades");
    fireEvent.click(await rail().findByRole("button", { name: /Memory/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add Corsair Vengeance 32 GB (2 × 16 GB) to your list" }));
    fireEvent.click(rail().getByRole("button", { name: /Graphics card/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add NVIDIA GeForce RTX 5080 to your list" }));
    const list = rail().getByRole("button", { name: /Your list/ });
    expect(list.textContent).toMatch(/2 parts, \$1,103/);
    fireEvent.click(list);
    expect(screen.getByRole("heading", { level: 2, name: "Your list" })).toBeTruthy();
    expect(screen.getByText("$1,103")).toBeTruthy();
    expect(screen.getByText(/About 555 W at full load\. Tell Rig your power supply's wattage/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove NVIDIA GeForce RTX 5080" }));
    expect(list.textContent).toMatch(/1 part, \$104/);
  });

  it("searches a kind of part, filters by maker and points to matches in other kinds", async () => {
    await show("upgrades");
    fireEvent.click(await rail().findByRole("button", { name: /Memory/ }));
    const list = () => within(screen.getByRole("list", { name: /Memory that could go in Atlas/ }));
    // An empty field says what it does before the example.
    expect((screen.getByRole("searchbox", { name: "Search memory" }) as HTMLInputElement).placeholder).toBe('Search memory, like "64 GB" or "Corsair"');
    fireEvent.change(screen.getByRole("searchbox", { name: "Search memory" }), { target: { value: "64gb" } });
    expect(list().getAllByRole("listitem")).toHaveLength(1);
    expect(list().getByText("Corsair Vengeance 64 GB (2 × 32 GB)")).toBeTruthy();

    fireEvent.change(screen.getByRole("searchbox", { name: "Search memory" }), { target: { value: "" } });
    // Makers sit behind Filter, which counts what's picked.
    expect(screen.queryByRole("group", { name: "Maker" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    const makers = within(screen.getByRole("group", { name: "Maker" }));
    fireEvent.click(makers.getByRole("button", { name: /G\.Skill/ }));
    expect(makers.getByRole("button", { name: /G\.Skill/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Filter (1)" })).toBeTruthy();
    expect(list().getAllByRole("listitem").every((li) => /G\.Skill/.test(li.textContent ?? ""))).toBe(true);

    // A search kept across kinds: "2 TB" matches drives, so the hint opens Storage with the search in place.
    fireEvent.change(screen.getByRole("searchbox", { name: "Search memory" }), { target: { value: "2 tb" } });
    expect(screen.getByText('No memory matches "2 tb".')).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Storage \(\d\)/ }));
    expect(screen.getByRole("heading", { level: 2, name: "Storage" })).toBeTruthy();
    expect((screen.getByRole("searchbox", { name: "Search storage" }) as HTMLInputElement).value).toBe("2 tb");
    // A kind named as many takes "match".
    fireEvent.click(rail().getByRole("button", { name: /Case fans/ }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search case fans" }), { target: { value: "zzzz" } });
    expect(screen.getByText('No case fans match "zzzz".')).toBeTruthy();
  });

  it("adds a part Rig doesn't list to the list, marked as not checked", async () => {
    await show("upgrades");
    fireEvent.click(await rail().findByRole("button", { name: /Storage/ }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search storage" }), { target: { value: "Optane 905P" } });
    fireEvent.click(screen.getByRole("button", { name: 'Add "Optane 905P" to your list anyway…' }));
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Optane 905P");
    fireEvent.change(screen.getByLabelText(/Price/), { target: { value: "$250" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to your list" }));
    const listBtn = rail().getByRole("button", { name: /Your list/ });
    expect(listBtn.textContent).toMatch(/1 part, \$250/);
    fireEvent.click(listBtn);
    const mine = within(screen.getByRole("list", { name: "Your list" }));
    expect(mine.getByText("Not checked")).toBeTruthy();
    expect(mine.getByText(/hasn't checked it/)).toBeTruthy();
    fireEvent.click(mine.getByRole("button", { name: "Remove Optane 905P" }));
    expect(listBtn.textContent).toMatch(/Nothing yet/);
  });

  it("shows the kind of part's glyph where a photo goes, with no note about it", async () => {
    await show("upgrades");
    fireEvent.click(await rail().findByRole("button", { name: /Memory/ }));
    const kit = row(/Corsair Vengeance 32 GB/);
    expect(kit.querySelector(".shop-photo svg")).toBeTruthy();
    expect(kit.querySelector("img")).toBeNull();
    fireEvent.click(within(kit).getByRole("button", { expanded: false }));
    // The note that photos come with a real shop feed wrapped over four lines beside a picture of nothing.
    expect(within(kit).queryByText(/No photo yet/)).toBeNull();
    expect(kit.querySelector(".shop-detail .shop-photo svg")).toBeTruthy();
  });

  it("shows a real listing's photo and price, names where it's from, and keeps the rest marked demo", async () => {
    const client = new DemoClient();
    const demoShop = client.shop.bind(client);
    client.shop = async (id: string) => {
      const shop = (await demoShop(id))!;
      const retail = { shop: "Best Buy", price: 107.99, inStock: true, url: "https://www.bestbuy.com/site/1.p", image: "https://pisces.bbystatic.com/image2/1.jpg", checkedAt: new Date().toISOString() };
      return { ...shop, retailFrom: "Best Buy", items: shop.items.map((i) => (i.id === "m-vengeance-32" ? { ...i, retail } : i)) };
    };
    await show("upgrades", client);
    fireEvent.click(await rail().findByRole("button", { name: /Memory/ }));
    const kit = row(/Corsair Vengeance 32 GB/);
    expect(within(kit).getByText("$107.99")).toBeTruthy();
    expect(kit.querySelector("img")!.getAttribute("src")).toBe("https://pisces.bbystatic.com/image2/1.jpg");
    expect(screen.getByText(/Photos and prices marked Best Buy come from/)).toBeTruthy();
    expect(screen.getByText(/Prices marked demo are made up/)).toBeTruthy();
    expect(within(row(/G\.Skill Flare X5/)).getByText("demo price")).toBeTruthy();
    fireEvent.click(within(kit).getByRole("button", { expanded: false }));
    expect(within(kit).getByRole("link", { name: "See it at Best Buy" }).getAttribute("href")).toBe("https://www.bestbuy.com/site/1.p");
    expect(within(kit).getByText("Photo: Best Buy")).toBeTruthy();
    expect(within(kit).queryByRole("img", { name: /Lowest price over 12 weeks/ })).toBeNull();
  });

  it("checks a graphics card against the power supply once it knows the wattage", async () => {
    await show("upgrades");
    fireEvent.click(await rail().findByRole("button", { name: /Graphics card/ }));
    const chip = () => within(row(/RTX 5080/)).getByText(/Fits|Check first|Won't fit/).textContent;
    // What to check is said on the row, not only inside it.
    expect(chip()).toBe("Check first: your power supply's wattage");
    // A number no power supply has says what to type.
    fireEvent.change(screen.getByLabelText(/What wattage is yours/), { target: { value: "5" } });
    expect(screen.getByText("Type the watts printed on the label, like 750.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/What wattage is yours/), { target: { value: "850" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText(/Your power supply:/).textContent).toMatch(/850 W/);
    expect(chip()).toBe("Fits");
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.change(screen.getByLabelText(/What wattage is yours/), { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(screen.getByRole("button", { name: /Show \d+ that won't fit/ }));
    expect(chip()).toBe("Won't fit");
  });

  it("on a laptop, offers only what can change", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    await show("upgrades");
    expect(await rail().findByRole("button", { name: /Storage/ })).toBeTruthy();
    expect(rail().queryByRole("button", { name: /Memory/ })).toBeNull();
    expect(screen.getByText("Built into Pebble's board, so not upgradable: memory, graphics and processor.")).toBeTruthy();
  });

  it("picks the idea that answers something Rig flagged on the PC", () => {
    const pc = { name: "Atlas", issues: [{ id: "gpu-warm", severity: "warn", title: "Graphics card runs warm at 80°C", body: "", action: "", part: "gpu", go: "chat" }] } as unknown as PC;
    const list: Upgrade[] = [
      { part: "Storage", fit: "fits", title: "Add another NVMe SSD", detail: "", gain: "More room for games and files", price: "" },
      { part: "Cooling", fit: "check", title: "Another case fan", detail: "", gain: "", price: "" },
    ];
    expect(bestPick(list, pc, [])).toMatchObject({ idea: { part: "Cooling" }, why: "Graphics card runs warm at 80°C.", pressing: true });
    expect(bestPick(list, { ...pc, issues: [] }, [])).toMatchObject({ idea: { part: "Storage" }, pressing: false });
    expect(bestPick([{ ...list[0], fit: "later" }], pc, [])).toBeNull();
    const alert = { ...pc.issues![0], id: "gpu-hotter", title: "Graphics card runs hotter than it used to" };
    expect(bestPick(list, { ...pc, issues: [], alerts: [alert] } as unknown as PC, [])).toMatchObject({ idea: { part: "Cooling" }, why: "Graphics card runs hotter than it used to.", pressing: true });
  });

  it("says how much a worn battery holds once on its Upgrade tab", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    const client = new DemoClient();
    // Pebble's 75 Wh battery down to 45 Wh: 60% of its original charge.
    (client as unknown as { pcs: Record<string, { inv: Inventory }> }).pcs["demo-pebble"].inv.battery!.fullWh = 45;
    await show("pc", client);
    fireEvent.click(await screen.findByRole("button", { name: /^Battery/ }));
    fireEvent.click(await screen.findByRole("tab", { name: "Upgrade" }));
    const idea = (await screen.findByRole("heading", { level: 3, name: "Replace the battery" })).closest("li")!;
    expect(within(idea).getByText("Rig's pick")).toBeTruthy();
    expect(idea.querySelector("p.muted")!.textContent).toBe("Battery holds 60% of its original charge. Back to full battery life.");
  });

  it("says Pebble's battery doesn't need replacing yet at 89%", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    await show("pc");
    fireEvent.click(await screen.findByRole("button", { name: /^Battery/ }));
    fireEvent.click(await screen.findByRole("tab", { name: "Upgrade" }));
    const idea = (await screen.findByRole("heading", { level: 3, name: "Battery replacement" })).closest("li")!;
    expect(idea.querySelector("p.muted")!.textContent).toBe("Most people replace it below 70%.");
    expect(within(idea).getByText("89% of original capacity.")).toBeTruthy();
    // Not needed yet, once: the chip, with no words beside it saying it again.
    expect(idea.textContent!.match(/not needed yet|no need/gi)).toEqual(["Not needed yet"]);
    expect(idea.textContent!.match(/89%/g)).toHaveLength(1);
  });

  it("says how a part's upgrade fits once, by its chip", async () => {
    localStorage.setItem("rig.pc", "demo-comet");
    await show("pc");
    fireEvent.click(await screen.findByRole("button", { name: /^Memory/ }));
    fireEvent.click(await screen.findByRole("tab", { name: "Upgrade" }));
    const idea = (await screen.findByRole("heading", { level: 3, name: "Memory is most likely built into the board" })).closest("li")!;
    expect(within(idea).getByText("Check first")).toBeTruthy();
    expect(within(idea).queryByText("Check your model first")).toBeNull();
  });

  it("says so before Rig has read the parts", async () => {
    const client = new DemoClient();
    client.shop = async () => null;
    await show("upgrades", client);
    expect(await screen.findByText("Rig hasn't read Atlas's parts yet. Parts that fit show up once it has.")).toBeTruthy();
  });

  it("opens a part's Upgrade tab, then the parts that fit it", async () => {
    await show("pc");
    fireEvent.click(await screen.findByRole("button", { name: /Storage/ }));
    fireEvent.click(screen.getByRole("tab", { name: "Upgrade" }));
    expect(within(screen.getByRole("tabpanel")).getByText(/2.6 TB free/)).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "See parts that fit" }));
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    expect(await screen.findByRole("heading", { level: 2, name: "Storage" })).toBeTruthy();
  });
});

describe("Games", () => {
  it("leads with the library, with recent sessions on request", async () => {
    await show("games");
    const list = await screen.findByRole("list", { name: "Games" });
    expect(within(list).getAllByRole("button").length).toBeGreaterThanOrEqual(2);

    expect(screen.queryByRole("list", { name: "Recent sessions" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show recent sessions" }));
    const recent = screen.getByRole("list", { name: "Recent sessions" });
    const first = within(recent).getAllByRole("button")[0];
    const name = first.querySelector(".gm-recent-name")!.textContent!;
    fireEvent.click(first);
    expect(await screen.findByRole("heading", { level: 1, name })).toBeTruthy();
  });
});

describe("My PC", () => {
  it("sums up the parts in a sentence and opens a part's details from the list", async () => {
    await show("pc");
    const list = await screen.findByRole("list", { name: "Parts" });
    expect(screen.getByRole("heading", { level: 1, name: "Atlas" })).toBeTruthy();
    // The same verdict as Home: what needs a look, not "Nothing is running hot".
    expect(document.querySelector(".pc-line")!.textContent).toMatch(/^2 things need a look\. Windows crashed/);
    expect(within(list).getAllByRole("button")).toHaveLength(8);
    fireEvent.click(within(list).getByRole("button", { name: /NVIDIA GeForce RTX 4070 SUPER/ }));
    expect(await screen.findByRole("heading", { name: "NVIDIA GeForce RTX 4070 SUPER" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Chip/ }).textContent).toMatch(/^Chip\d+°C\d+% busy/);
    expect(screen.getByRole("tab", { name: "Specs" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByRole("region", { name: "Upgrades" })).toBeNull();
    // Going back to every part leaves the keyboard on the part just closed, not lost at the top of the page.
    fireEvent.click(screen.getByRole("button", { name: "All parts" }));
    const back = await screen.findByRole("list", { name: "Parts" });
    await waitFor(() => expect(document.activeElement).toBe(within(back).getByRole("button", { name: /NVIDIA GeForce RTX 4070 SUPER/ })));
  });

  it("names a part once when Rig only has a stand-in name for it", async () => {
    await show("pc");
    const list = await screen.findByRole("list", { name: "Parts" });
    const psu = within(list).getByRole("button", { name: /Power supply/ });
    expect(psu.textContent).toBe("Power supply");
    expect(within(list).getByRole("button", { name: /^Case/ }).textContent).toBe("Case");
    expect(within(list).getByRole("button", { name: /Motherboard/ }).textContent).toContain("MSI MAG B650");
    fireEvent.click(psu);
    const head = await screen.findByRole("heading", { level: 1, name: "Power supply" });
    expect(head.parentElement!.textContent!.match(/Power supply/g)).toHaveLength(1);
  });

  it("says what will appear when Rig hasn't read a PC's parts yet", async () => {
    const { partsSummary } = await import("../src/pages/PCPage");
    expect(partsSummary([], "Desk PC", true)).toBe("Rig hasn't read Desk PC's parts yet. They show up here once the Rig app on Desk PC sends its first reading.");
    const hot = { type: "Graphics card", name: "RTX", warn: true, temp: 90, specs: [], manual: [], modelSource: "generic" as const };
    // What needs a look is counted and named as Home counts it, whatever is found on the parts.
    expect(partsSummary([hot], "Desk PC", true, "c", ["Drive C: is nearly full", "Graphics card runs hotter than it used to"])).toBe("2 things need a look. Drive C: is nearly full.");
    expect(partsSummary([{ ...hot, warn: false }], "Desk PC", true, "c", ["Drive C: is nearly full"])).toBe("Drive C: is nearly full.");
    // A part still hot with its finding marked done isn't called fine.
    expect(partsSummary([hot], "Desk PC", true)).toBe("Graphics card is running warm at 90°C.");
    expect(partsSummary([{ ...hot, limit: 88 }], "Desk PC", true)).toBe("Graphics card is at 90°C, 2° over its 88°C limit.");
    // A card whose maker publishes no limit gets the usual figure for cards like it, said as that.
    expect(partsSummary([{ ...hot, limit: 88, limitGuess: true }], "Desk PC", true)).toBe("Graphics card is at 90°C, 2° over the 88°C where cards like it usually slow down.");
  });
});
