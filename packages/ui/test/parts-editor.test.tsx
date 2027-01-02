// Your parts: the person fixes what Rig read about their PC and adds what it can't see, from Customize on My PC and once
// on Rig's first open. Their names show everywhere the part does, and Reset takes them back.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalClient, MemoryStore, type ManualPage, type PC } from "@rig/core";
import { DemoClient, SimulatedLink, createDemoAi, fixtures } from "@rig/core/demo";

const built = vi.hoisted(() => ({ pcs: [] as PC[] }));
vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : key === "setPC" ? (pc: PC) => { built.pcs.push(pc); } : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));
// pdf.js needs a real browser: reading gives a page of text.
vi.mock("../src/manuals/pdf", () => ({
  loadPdfjs: async () => { throw new Error("No pdf.js in tests"); },
  closePdf: async () => {},
  readPdf: async () => ({ pages: [{ n: 1, text: "Sample guide. Fit the cooler." }] as ManualPage[], pageCount: 1 }),
  renderPage: async () => ({ pageCount: 1, height: 900 }),
  isCancelled: () => false,
}));

const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; built.pcs.length = 0; });
afterEach(cleanup);

function demo() {
  const client = new DemoClient();
  client.shelf.delay = 0;
  return client;
}

/** My PC's parts list: each row's kind and name. */
const listed = () => [...document.querySelectorAll(".part-list button[data-part]")].map((b) => b.textContent ?? "");

/** Opens Your parts from Customize on My PC. */
async function openEditor(client = demo()) {
  location.hash = "pc";
  render(<RigApp client={client} />);
  fireEvent.click(await screen.findByRole("button", { name: "Customize" }, { timeout: 10000 }));
  fireEvent.click(screen.getByRole("button", { name: "Fix names or add parts…" }));
  return within(await screen.findByRole("dialog", { name: "Your parts" }));
}

/** Types a new name in a part's field and leaves it, as the person does. */
const rename = (sheet: ReturnType<typeof within>, label: string, name: string) => {
  const field = sheet.getByLabelText(label) as HTMLInputElement;
  fireEvent.change(field, { target: { value: name } });
  fireEvent.blur(field);
};

describe("Your parts on My PC", () => {
  it("opens from Customize, shows a new name in the parts list, and Reset puts Rig's back", async () => {
    let sheet = await openEditor();
    expect((sheet.getByLabelText("Graphics card") as HTMLInputElement).value).toBe("NVIDIA GeForce RTX 4070 SUPER");
    rename(sheet, "Graphics card", "MSI RTX 4070 SUPER Ventus 2X");
    fireEvent.click(sheet.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(listed().some((t) => t.includes("Graphics card") && t.includes("MSI RTX 4070 SUPER Ventus 2X"))).toBe(true));

    fireEvent.click(screen.getByRole("button", { name: "Customize" }));
    fireEvent.click(screen.getByRole("button", { name: "Fix names or add parts…" }));
    sheet = within(await screen.findByRole("dialog", { name: "Your parts" }));
    fireEvent.click(sheet.getByRole("button", { name: "Reset Graphics card to Rig's guess" }));
    await waitFor(() => expect((sheet.getByLabelText("Graphics card") as HTMLInputElement).value).toBe("NVIDIA GeForce RTX 4070 SUPER"));
    expect(sheet.queryByRole("button", { name: "Reset Graphics card to Rig's guess" })).toBeNull();
    fireEvent.click(sheet.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(listed().some((t) => t.includes("NVIDIA GeForce RTX 4070 SUPER"))).toBe(true));
  });

  it("adds a part Rig missed, which then shows in the parts list, and removes it again", async () => {
    const sheet = await openEditor();
    fireEvent.change(sheet.getByLabelText("Kind of part"), { target: { value: "fans" } });
    fireEvent.change(sheet.getByLabelText("Its name"), { target: { value: "Arctic P12 PWM" } });
    fireEvent.click(sheet.getByRole("button", { name: "Add" }));
    await waitFor(() => expect((sheet.getByLabelText("Case fans") as HTMLInputElement).value).toBe("Arctic P12 PWM"));
    expect(listed().some((t) => t.includes("Case fans") && t.includes("Arctic P12 PWM"))).toBe(true);
    fireEvent.click(sheet.getByRole("button", { name: "Remove Arctic P12 PWM" }));
    await waitFor(() => expect(sheet.queryByLabelText("Case fans")).toBeNull());
    expect(listed().some((t) => t.includes("Arctic P12 PWM"))).toBe(false);
  });

  it("draws a cooler Rig has a model of once the person names it, and goes back to Rig's guess on Reset", async () => {
    const sheet = await openEditor();
    rename(sheet, "CPU cooler", "Noctua NH-D15 chromax.black");
    await waitFor(() => expect(built.pcs.at(-1)?.picks?.cooler).toBe("noctua-nh-d15"));
    expect(sheet.getByRole("button", { name: "Air" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(sheet.getByRole("button", { name: "Reset CPU cooler to Rig's guess" }));
    await waitFor(() => expect(built.pcs.at(-1)?.picks?.cooler).toBeUndefined());
    expect(sheet.getByRole("button", { name: "Rig's guess" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("draws the kind of cooler the person picks as soon as they pick it", async () => {
    const sheet = await openEditor();
    const builds = built.pcs.length;
    fireEvent.click(sheet.getByRole("button", { name: "Liquid" }));
    await waitFor(() => expect(built.pcs.length).toBeGreaterThan(builds));
    expect(built.pcs.at(-1)?.picks?.cooler).toBe("liquid");
  });

  it("adds a part's manual from a link on its maker's site, and says why a link elsewhere can't be used", async () => {
    const sheet = await openEditor();
    rename(sheet, "CPU cooler", "Noctua NH-D15");
    fireEvent.click(await sheet.findByRole("button", { name: "Manual for Noctua NH-D15" }));
    const link = sheet.getByLabelText("Link to the manual's PDF");
    expect(link.getAttribute("placeholder")).toBe("Paste a link to the PDF on Noctua's site");
    fireEvent.change(link, { target: { value: "https://manualslib.example.com/nh-d15.pdf" } });
    fireEvent.click(sheet.getByRole("button", { name: "Add link" }));
    expect(await sheet.findByText(/manualslib\.example\.com isn't Noctua's own site/)).toBeTruthy();

    fireEvent.change(link, { target: { value: "https://noctua.at/pub/media/wysiwyg/manuals/nh-d15.pdf" } });
    fireEvent.click(sheet.getByRole("button", { name: "Add link" }));
    expect(await sheet.findByText("NH-D15 sample guide")).toBeTruthy();
    expect(sheet.getByRole("button", { name: "Open" })).toBeTruthy();
    // It's the cooler's manual everywhere: the Manuals tab lists it under the cooler.
    fireEvent.click(sheet.getByRole("button", { name: "Done" }));
    await act(async () => { location.hash = "manuals"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    expect(await screen.findByRole("article", { name: /Noctua NH-D15/ })).toBeTruthy();
  });
});

describe("Parts Windows can't see, named once", () => {
  const go = async (hash: string) => { await act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); }); };

  it("a model added on the power supply's page names it on My PC and in Your parts", async () => {
    location.hash = "pc";
    render(<RigApp client={demo()} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Power supply/ }, { timeout: 10000 }));
    fireEvent.click(await screen.findByRole("button", { name: "Add its model…" }));
    fireEvent.change(await screen.findByLabelText("Maker"), { target: { value: "Corsair" } });
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "RM850x" } });
    fireEvent.click(screen.getByRole("button", { name: /^(Find manual|Save the model)$/ }));
    fireEvent.click(screen.getByRole("tab", { name: "Specs" }));
    expect((await screen.findByRole("region", { name: "Model" })).textContent).toContain("Corsair RM850x");
    // Its name gives its watts, so nobody types them.
    await waitFor(() => expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Watts on its label" }).value).toBe("850"));

    fireEvent.click(screen.getByRole("button", { name: "All parts" }));
    await waitFor(() => expect(listed().some((t) => t.includes("Power supply") && t.includes("Corsair RM850x"))).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: "Customize" }));
    fireEvent.click(screen.getByRole("button", { name: "Fix names or add parts…" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Your parts" }));
    expect((sheet.getByLabelText("Power supply") as HTMLInputElement).value).toBe("Corsair RM850x");
  });

  it("Change on the power supply's page opens Your parts, where the name is", async () => {
    location.hash = "pc";
    render(<RigApp client={demo()} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Power supply/ }, { timeout: 10000 }));
    fireEvent.click(await screen.findByRole("button", { name: "Add its model…" }));
    fireEvent.change(await screen.findByLabelText("Maker"), { target: { value: "Fractal" } });
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "Ion Gold 750" } });
    fireEvent.click(screen.getByRole("button", { name: /^(Find manual|Save the model)$/ }));
    fireEvent.click(screen.getByRole("tab", { name: "Specs" }));
    fireEvent.click(await screen.findByRole("button", { name: "Change…" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Your parts" }));
    expect((sheet.getByLabelText("Power supply") as HTMLInputElement).value).toBe("Fractal Ion Gold 750");
  });

  it("Upgrades goes by the cooler and power supply named in Your parts, and marks the ones the PC has", async () => {
    const sheet = await openEditor();
    // Atlas's cooler was picked as an Arctic Liquid Freezer III 360 A-RGB: typing the same name keeps it.
    expect((sheet.getByLabelText("CPU cooler") as HTMLInputElement).placeholder).toBe("Arctic Liquid Freezer III 360 A-RGB");
    rename(sheet, "CPU cooler", "Arctic Liquid Freezer III 360 A-RGB");
    rename(sheet, "Power supply", "Corsair RM850x");
    await waitFor(() => expect((sheet.getByLabelText("Power supply") as HTMLInputElement).value).toBe("Corsair RM850x"));
    fireEvent.click(sheet.getByRole("button", { name: "Done" }));
    await go("upgrades");
    const rail = within(await screen.findByRole("navigation", { name: "Kinds of part" }, { timeout: 10000 }));

    const cooler = rail.getByRole("button", { name: /^CPU cooler/ });
    expect(cooler.textContent).toContain("Arctic Liquid Freezer III 360");
    expect(cooler.textContent).not.toContain("Windows can't see it");
    fireEvent.click(cooler);
    expect(screen.getByText(/^Atlas has the Arctic Liquid Freezer III 360 A-RGB, as named in Your parts\./)).toBeTruthy();
    const lf3 = screen.getByRole("button", { name: /Arctic Liquid Freezer III 360/, expanded: false }).closest("li")!;
    expect(within(lf3).getByText("You have this")).toBeTruthy();
    expect((within(lf3).getByRole("button", { name: "You have the Arctic Liquid Freezer III 360" }) as HTMLButtonElement).disabled).toBe(true);
    // The others come first: the one the PC has adds nothing.
    const names = [...document.querySelectorAll(".shop-list .shop-name b")].map((b) => b.textContent);
    expect(names.at(-1)).toBe("Arctic Liquid Freezer III 360");

    const psu = rail.getByRole("button", { name: /^Power supply/ });
    expect(psu.textContent).toContain("Corsair RM850x, 850 W");
    fireEvent.click(psu);
    expect(screen.getByText(/Your power supply:/).textContent).toMatch(/Corsair RM850x, 850 W/);
    const rm = screen.getByRole("button", { name: /^Corsair RM850x/, expanded: false }).closest("li")!;
    expect(within(rm).getByText("You have this")).toBeTruthy();
    // A graphics card is checked against those 850 W, with nothing typed.
    fireEvent.click(rail.getByRole("button", { name: /^Graphics card/ }));
    const card = screen.getByRole("button", { name: /RTX 5080/, expanded: false }).closest("li")!;
    fireEvent.click(within(card).getByRole("button", { expanded: false }));
    expect(within(card).getByText(/Your 850 W supply covers/)).toBeTruthy();
  }, 20000);

  it("a different cooler typed in Your parts takes the place of the one picked before, on Upgrades too", async () => {
    const sheet = await openEditor();
    rename(sheet, "CPU cooler", "Noctua NH-D15 G2");
    await waitFor(() => expect(sheet.getByRole("button", { name: "Reset CPU cooler to Rig's guess" })).toBeTruthy());
    fireEvent.click(sheet.getByRole("button", { name: "Done" }));
    await go("upgrades");
    const rail = within(await screen.findByRole("navigation", { name: "Kinds of part" }, { timeout: 10000 }));
    fireEvent.click(rail.getByRole("button", { name: /^CPU cooler/ }));
    expect(rail.getByRole("button", { name: /^CPU cooler/ }).textContent).toContain("Noctua NH-D15 G2");
    const mine = screen.getByRole("button", { name: /Noctua NH-D15 G2/, expanded: false }).closest("li")!;
    expect(within(mine).getByText("You have this")).toBeTruthy();
    const lf3 = screen.getByRole("button", { name: /Arctic Liquid Freezer III 360/, expanded: false }).closest("li")!;
    expect(within(lf3).queryByText("You have this")).toBeNull();
    expect(within(lf3).getByRole("button", { name: "Add Arctic Liquid Freezer III 360 to your list" })).toBeTruthy();
  }, 20000);
});

describe("Your parts on Rig's first open", () => {
  it("opens by itself once the AI and graphics card questions are answered, and only once", async () => {
    const store = new MemoryStore();
    const first = new LocalClient(new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts), store, null, {});
    render(<RigApp client={first} host={{ ai: createDemoAi() }} />);
    fireEvent.click(await screen.findByRole("button", { name: "Choose later" }));
    // The graphics card question comes first; the parts wait behind it.
    await screen.findByText(/Which .* is it\?/);
    expect(screen.queryByRole("dialog", { name: "Are these your parts?" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "I'm not sure" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Are these your parts?" }));
    expect((sheet.getByLabelText("Motherboard") as HTMLInputElement).value).toMatch(/B650 TOMAHAWK/);
    rename(sheet, "Case", "Fractal Design North");
    fireEvent.click(sheet.getByRole("button", { name: "Looks right" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Are these your parts?" })).toBeNull());
    cleanup();

    // Opened again, with the AI still unanswered: the name stuck, and the parts aren't asked again.
    localStorage.removeItem("rig.ai.later");
    const again = new LocalClient(new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts), store, null, {});
    location.hash = "pc";
    render(<RigApp client={again} host={{ ai: createDemoAi() }} />);
    fireEvent.click(await screen.findByRole("button", { name: "Choose later" }));
    await waitFor(() => expect(listed().some((t) => t.includes("Fractal Design North"))).toBe(true));
    expect(screen.queryByRole("dialog", { name: "Are these your parts?" })).toBeNull();
  });
});
