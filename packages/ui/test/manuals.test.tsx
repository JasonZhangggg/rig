// Manuals: each part's Manual tab on My PC, finding and reading a manual,
// search from Ctrl K, the viewer, and manual sources in the chat. pdf.js needs a real
// browser, so reading and drawing are stubbed with the demo's own page text.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ManualPage } from "@rig/core";
import { createDemoAi, DemoClient, renderSampleManual, sampleLaptopGuide, samplePartGuide } from "@rig/core/demo";

const read = vi.hoisted(() => ({ pages: [] as ManualPage[], widths: [] as number[] }));

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));
vi.mock("../src/manuals/pdf", () => ({
  loadPdfjs: async () => { throw new Error("No pdf.js in tests"); },
  closePdf: async () => {},
  readPdf: async (_b: ArrayBuffer, onProgress?: (d: number, t: number) => void) => {
    read.pages.forEach((p) => onProgress?.(p.n, read.pages.length));
    return { pages: read.pages, pageCount: read.pages.length };
  },
  renderPage: async (_b: ArrayBuffer, _p: number, _c: HTMLCanvasElement, width: number) => { read.widths.push(width); return { pageCount: 12, height: 900 }; },
  isCancelled: () => false,
}));

const { RigApp } = await import("../src/App");
const { closeManual } = await import("../src/manuals/viewerState");

function demo() {
  const client = new DemoClient();
  client.shelf.delay = 0;
  return client;
}

async function open(route: string) {
  await act(async () => { location.hash = route; window.dispatchEvent(new HashChangeEvent("hashchange")); });
}

async function show(route: string, client = demo()) {
  render(<RigApp client={client} />);
  await screen.findByText(/Things to look at/i);
  await open(route);
  return client;
}

/** Opens a part on My PC at its Manual tab. */
async function partTab(type: string, client = demo()) {
  await show("pc", client);
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${type}`) }));
  fireEvent.click(await screen.findByRole("tab", { name: "Manual" }));
}

/** Opens a driver's row, which is itself the button, and returns its sheet. */
const driver = async (name: string) => {
  fireEvent.click((await screen.findByText(name, { selector: ".lr-row b" }, { timeout: 5000 })).closest("button")!);
  return within(screen.getByRole("dialog", { name }));
};
const card = async (name: RegExp) => within(await screen.findByRole("article", { name }));
/** Opens every folded group of a manual's sections. */
const openGroups = (c: ReturnType<typeof within>) => c.queryAllByRole("button", { expanded: false }).filter((b: HTMLElement) => b.classList.contains("mn-og-head")).forEach((b: HTMLElement) => fireEvent.click(b));
const viewer = async () => within(await screen.findByRole("dialog", { name: /Manual|MAG B650|Zenbook/ }));

beforeEach(() => { location.hash = ""; localStorage.clear(); read.pages = []; read.widths = []; });
afterEach(() => { act(() => closeManual()); cleanup(); });

describe("Manuals", () => {
  it("is a tab of My PC with every part's manual, search and drivers", async () => {
    await show("overview");
    expect(screen.queryByRole("link", { name: /^Manuals/ })).toBeNull();
    await open("manuals");
    expect(await screen.findByRole("heading", { level: 1, name: "Atlas" })).toBeTruthy();
    expect(location.hash).toBe("#manuals");
    const board = await card(/^Motherboard:/);
    expect(board.getByText("Motherboard, 12 pages, from a sample made by Rig")).toBeTruthy();
    expect(board.getByRole("button", { name: "Open manual" })).toBeTruthy();
    expect(board.queryByRole("list")).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "Drivers and BIOS" })).toBeTruthy();
    // An empty field says what it does before the example.
    expect((screen.getByRole("searchbox", { name: "Search the manuals" }) as HTMLInputElement).placeholder).toBe('Search manuals, like "front panel"');
    fireEvent.change(screen.getByRole("searchbox", { name: "Search the manuals" }), { target: { value: "F_PANEL" } });
    const hit = await screen.findByRole("button", { name: /Page 9/ });
    fireEvent.click(hit);
    expect((await viewer()).getByLabelText("Page number")).toBeTruthy();
  });

  it("asks whether a driver is current even when the maker's download page is there too", async () => {
    await show("manuals");
    // The row says whose date it has; its sheet has the maker's page with what to do there, and says it opens in the browser.
    const gpu = await driver("NVIDIA GeForce RTX 4070 SUPER");
    expect(gpu.getByText("Graphics card driver NVIDIA 565.90. Released Oct 22, 2026")).toBeTruthy();
    expect(gpu.getByRole("link", { name: "NVIDIA's driver page (opens in your browser)" }).getAttribute("href")).toBe("https://www.nvidia.com/en-us/drivers/");
    expect(within(gpu.getByRole("list", { name: "How to update the driver" })).getAllByRole("listitem")).toHaveLength(5);
    fireEvent.click(gpu.getByRole("button", { name: "Ask if there's a newer one" }));
    // The answer comes beside the page, so the sheet makes way for it.
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "NVIDIA GeForce RTX 4070 SUPER" })).toBeNull());
    expect(await screen.findByText(/Is there a newer driver for my NVIDIA GeForce RTX 4070 SUPER\? I have NVIDIA 565\.90\./)).toBeTruthy();
    // In a chat of its own, not added to the end of whatever chat was open (the demo's one about a black screen).
    expect(screen.queryByText(/black screen/i)).toBeNull();
  });

  // Only the graphics and the BIOS were listed: sound, network and Wi-Fi are what people come for.
  it("lists the sound, network and Bluetooth drivers too, each with its version, dates and what to ask", async () => {
    await show("manuals");
    const drivers = within(screen.getByRole("heading", { level: 2, name: "Drivers and BIOS" }).closest("section")!);
    const nic = within((await drivers.findByText("Realtek Gaming 2.5GbE Family Controller", {}, { timeout: 5000 })).closest("li")!);
    expect(nic.getByText(/^Network driver 10\.72\.603\.2025\. Released Jun 3, 2025, installed /)).toBeTruthy();
    expect(drivers.getByText("Realtek USB Audio").closest("li")!.textContent).toMatch(/Sound driver 6\.3\.9600\.2355/);
    expect(drivers.getByText("Intel Wireless Bluetooth")).toBeTruthy();
    const sheet = await driver("Realtek Gaming 2.5GbE Family Controller");
    expect(sheet.getByRole("link", { name: /^MSI support/ }).getAttribute("href")).toBe("https://www.msi.com/support");
    fireEvent.click(sheet.getByRole("button", { name: "Ask if there's a newer one" }));
    expect(await screen.findByText(/Is there a newer driver for my Realtek Gaming 2.5GbE Family Controller, on MSI MAG B650 TOMAHAWK WIFI\? I have 10\.72\.603\.2025\./)).toBeTruthy();
  });

  it("on a desktop, lists the graphics card driver and the BIOS, with no laptop maker's page", async () => {
    await show("manuals");
    const drivers = within(screen.getByRole("heading", { level: 2, name: "Drivers and BIOS" }).closest("section")!);
    expect(drivers.getAllByRole("listitem").map((li) => li.querySelector("b")?.textContent).slice(0, 2)).toEqual(["NVIDIA GeForce RTX 4070 SUPER", "MSI MAG B650 TOMAHAWK WIFI"]);
    expect(drivers.queryByRole("link", { name: /support$/ })).toBeNull();
    expect(drivers.queryByText(/safer pick/)).toBeNull();
    expect(screen.getByText("For your monitor, case, cooler or anything else")).toBeTruthy();
  });

  it("on a laptop, leads with the maker's support page, then the graphics driver and the BIOS", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    await show("manuals");
    expect(await screen.findByRole("heading", { level: 1, name: "Pebble" })).toBeTruthy();
    const drivers = within(screen.getByRole("heading", { level: 2, name: "Drivers and BIOS" }).closest("section")!);
    const rows = drivers.getAllByRole("listitem");
    expect(rows.map((li) => li.querySelector("b")?.textContent)).toEqual(["ASUS Zenbook 14 OLED UX3405MA", "Intel Arc Graphics", "ASUS UX3405MA"]);

    expect(drivers.getByText("ASUS's own graphics driver is tested on this laptop, so it can be the safer pick than the newest one from the chip maker.")).toBeTruthy();
    expect(within(rows[0]).getByText("Drivers, BIOS and manual")).toBeTruthy();
    expect(within(rows[2]).getByText(/^BIOS /)).toBeTruthy();
    const laptop = await driver("ASUS Zenbook 14 OLED UX3405MA");
    expect(laptop.getByRole("link", { name: /^ASUS support/ }).getAttribute("href")).toBe("https://www.asus.com/support/download-center/");
    fireEvent.keyDown(document, { key: "Escape" });

    const graphics = await driver("Intel Arc Graphics");
    expect(graphics.getByText(/^Graphics driver Intel 32\.0\.101\.6078\b/)).toBeTruthy();
    expect(graphics.getByRole("link", { name: /^Intel's driver page/ }).getAttribute("href")).toBe("https://www.intel.com/content/www/us/en/support/detect.html");
    fireEvent.click(graphics.getByRole("button", { name: "Ask if there's a newer one" }));
    expect(await screen.findByText(/Is there a newer driver for my Intel Arc Graphics\? I have Intel 32\.0\.101\.6078\./)).toBeTruthy();
  });

  it("on a laptop, suggests a manual for a dock, monitor, mouse or charger, not a case or cooler", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    await show("manuals");
    const list = within(await screen.findByRole("region", { name: "Manuals" }));
    expect(list.getByText("For your dock, monitor, mouse or charger")).toBeTruthy();
    expect(list.queryByText(/case, cooler/)).toBeNull();
    fireEvent.click(list.getByRole("button", { name: /Add a manual/ }));
    const kinds = [...(list.getByLabelText("Kind") as HTMLSelectElement).options].map((o) => o.textContent);
    expect(kinds).toEqual(["Monitor", "Drive", "Other"]);
    expect((list.getByLabelText("Model") as HTMLInputElement).placeholder).toBe("Like U2723QE");
  });

  it("lists each part's manual as a row, with no Ready badge and one box for opening a manual", async () => {
    await show("manuals");
    const list = within(await screen.findByRole("region", { name: "Manuals" }));
    const board = await card(/^Motherboard:/);
    expect(board.getByRole("heading", { level: 3 }).textContent).toBe("MSI MAG B650 TOMAHAWK WIFI");
    expect(board.getByText("Motherboard, 12 pages, from a sample made by Rig")).toBeTruthy();
    expect(board.queryByText("Ready")).toBeNull();
    expect(board.getByRole("button", { name: "Open manual" })).toBeTruthy();
    // Atlas's owner picked the card on its page, so its row is that card and Rig doesn't ask for the model again.
    const gpu = await card(/^Graphics card:/);
    expect(gpu.getByRole("heading", { level: 3 }).textContent).toBe("MSI RTX 4070 SUPER Ventus 2X OC");
    expect(gpu.getByText("Graphics card. Rig hasn't looked for this one yet.")).toBeTruthy();
    expect(gpu.getByRole("button", { name: "Find manual" }).className).not.toContain("primary");
    expect(list.getAllByRole("listitem").at(-1)!.textContent).toMatch(/^Add a manual/);
  });

  it("opens Atlas's board manual from its name or the icon beside it, with Replace and Remove under the dots", async () => {
    await partTab("Motherboard");
    const board = await card(/^Motherboard:/);
    expect(board.getByText("12 pages, from a sample made by Rig")).toBeTruthy();
    expect(board.queryByRole("button", { name: "Open manual" })).toBeNull();
    expect(board.queryByRole("button", { name: "Replace" })).toBeNull();
    expect(board.queryByRole("button", { name: "Remove" })).toBeNull();
    expect(board.getByRole("button", { name: /^Open the / })).toBeTruthy();
    fireEvent.click(within(board.getByRole("heading", { level: 3 })).getByRole("button"));
    expect((await viewer()).getByLabelText("Page number")).toBeTruthy();
    act(() => closeManual());
    fireEvent.click(board.getByRole("button", { name: /^More for the/ }));
    const menu = within(board.getByRole("menu"));
    expect(menu.getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["Replace with another PDF…", "Remove this manual…"]);
    fireEvent.click(menu.getByRole("menuitem", { name: "Remove this manual…" }));
    expect(board.queryByRole("menu")).toBeNull();
    expect(board.getByText(/Its pages leave search and the chat/)).toBeTruthy();
  });

  it("groups the board manual's sections, with the group the part needs open and the rest folded", async () => {
    await partTab("Motherboard");
    const board = await card(/^Motherboard:/);
    const names = (list: HTMLElement) => within(list).getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    const groups = () => board.getAllByRole("button", { expanded: true }).concat(board.getAllByRole("button", { expanded: false })).filter((b) => b.classList.contains("mn-og-head"));
    expect(groups().map((b) => b.querySelector("span")?.textContent).sort()).toEqual(["About the board", "Fitting parts", "Plugging things in"]);
    expect(board.getAllByRole("list").map((l) => l.getAttribute("aria-label")?.split(",")[0])).toEqual(["Plugging things in"]);
    expect(names(board.getByRole("list"))).toEqual(["Front panel header, page 9", "Fan headers, page 10", "Power connectors, page 11", "USB headers, page 12", "RGB headers, page 12"]);
    fireEvent.click(board.getByRole("button", { name: /^Fitting parts/ }));
    expect(board.getAllByRole("list").map((l) => l.getAttribute("aria-label")?.split(",")[0])).toEqual(["Plugging things in", "Fitting parts"]);
    openGroups(board);
    expect(board.getAllByRole("list").flatMap(names)).toHaveLength(11);
    fireEvent.click(board.getByRole("button", { name: /^Plugging things in/ }));
    expect(board.getByRole("button", { name: /^Plugging things in/ }).getAttribute("aria-expanded")).toBe("false");
  });

  it("asks about the part from the box at the bottom of the Manual tab when Enter is pressed", async () => {
    await partTab("Motherboard");
    await card(/^Motherboard:/);
    const box = screen.getByRole("textbox", { name: "Ask a question about this part" });
    expect((screen.getByRole("button", { name: "Ask" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: "Where does the front USB-C go?" } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    expect(location.hash).not.toBe("#chat");
    fireEvent.keyDown(box, { key: "Enter" });
    await screen.findByRole("complementary", { name: "Ask" });
    expect(location.hash).not.toBe("#chat");
    expect(await screen.findByText(/^About my .+: Where does the front USB-C go\?$/)).toBeTruthy();
  });

  it("asks for the graphics card's exact model, and offers a PDF when the maker has none", async () => {
    // The owner said they aren't sure which card it is, so Rig has only the chip's name.
    const client = demo();
    (client as unknown as { pcs: Record<string, { id: { picks?: object } }> }).pcs["demo-atlas"].id.picks = { gpu: "unsure:RTX 4070 SUPER" };
    await partTab("Graphics card", client);
    const gpu = await card(/^Graphics card:/);
    fireEvent.click(gpu.getByRole("button", { name: "Find manual" }));
    expect(gpu.getByText(/Each card maker writes its own manual/)).toBeTruthy();
    fireEvent.change(gpu.getByLabelText("Model"), { target: { value: "GAMING X TRIO 4080" } });
    fireEvent.click(gpu.getByRole("button", { name: "Find manual" }));
    expect(await gpu.findByText(/Rig couldn't find this manual on .+'s site\./)).toBeTruthy();
    expect(gpu.getByRole("button", { name: "Add a PDF you have…" })).toBeTruthy();
    expect(gpu.getByRole("button", { name: "Search again with a different model name…" })).toBeTruthy();
  });

  it("offers setting up Rig's AI as the one filled button when the AI is needed to find a manual", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    location.hash = "pc";
    render(<RigApp client={demo()} host={{ ai: createDemoAi({ checkMs: 10, connectMs: 60, signInMs: 40 }) }} />);
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    fireEvent.click(await screen.findByRole("button", { name: /^Laptop/ }));
    fireEvent.click(await screen.findByRole("tab", { name: "Manual" }));
    const laptop = await card(/^Laptop:/);
    fireEvent.click(laptop.getByRole("button", { name: "Find manual" }));
    const setUp = await laptop.findByRole("button", { name: "Set up Rig's AI" });
    expect(setUp.classList.contains("primary")).toBe(true);
    const pdf = laptop.getByRole("button", { name: "Add a PDF you have…" });
    expect(pdf.classList.contains("primary")).toBe(false);
  });

  it("finds and reads Pebble's service guide from the laptop's Manual tab", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    read.pages = renderSampleManual(sampleLaptopGuide("ASUS", "Zenbook 14 OLED UX3405MA")).pages;
    await partTab("Laptop");
    const laptop = await card(/^Laptop:/);
    expect(laptop.getByText("Rig hasn't looked for this one yet.")).toBeTruthy();
    fireEvent.click(laptop.getByRole("button", { name: "Find manual" }));
    expect(await laptop.findByText(/^6 pages, from /, {}, { timeout: 3000 })).toBeTruthy();
    openGroups(laptop);
    expect(laptop.getByRole("button", { name: /^Inside view, page \d/ })).toBeTruthy();
  });

  it("asks which case it is before looking, since Windows can't see the case", async () => {
    await partTab("Case");
    expect(await screen.findByText(/Windows can't see which case this is/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Maker"), { target: { value: "Fractal Design" } });
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "North" } });
    fireEvent.click(screen.getByRole("button", { name: "Find manual" }));
    const found = await card(/^Case:/);
    expect(await found.findByText(/Rig couldn't find this manual on Fractal Design's site\./)).toBeTruthy();
    expect(found.getByText(/download it from Fractal Design's support page for this model and add it here/)).toBeTruthy();
    // Rig has no support page for this maker, so it offers none.
    expect(found.queryByRole("link", { name: /support page/ })).toBeNull();
  });

  it("opens the maker's support page for the model in the browser when Rig can't find the manual", async () => {
    await partTab("Case");
    fireEvent.change(await screen.findByLabelText("Maker"), { target: { value: "Gigabyte" } });
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "C301 GLASS" } });
    fireEvent.click(screen.getByRole("button", { name: "Find manual" }));
    const found = await card(/^Case:/);
    const link = await found.findByRole("link", { name: "Open Gigabyte's support page (opens in your browser)" });
    expect(link.getAttribute("href")).toBe("https://www.gigabyte.com/Search?kw=C301%20GLASS");
    // A link that leaves Rig opens in the person's own browser, like the maker's download links.
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noreferrer");
    // Once it's downloaded, the PDF goes in right beside it.
    expect(found.getByRole("button", { name: "Add a PDF you have…" })).toBeTruthy();
  });

  it("finds a manual on the maker's site in Rig's own window, and keeps the PDF the person opens there", async () => {
    const opened: { href: string; domains: string[]; title: string; onPdf: (url: string) => void }[] = [];
    let closed = 0;
    const makerSite = { open: async (href: string, domains: string[], title: string, onPdf: (url: string) => void) => { opened.push({ href, domains, title, onPdf }); return () => { closed++; }; } };
    read.pages = renderSampleManual(samplePartGuide("Gigabyte", "C301 GLASS")).pages;
    render(<RigApp client={demo()} host={{ makerSite }} />);
    await screen.findByText(/Things to look at/i);
    await open("pc");
    fireEvent.click(await screen.findByRole("button", { name: /^Case/ }));
    fireEvent.click(await screen.findByRole("tab", { name: "Manual" }));
    fireEvent.change(await screen.findByLabelText("Maker"), { target: { value: "Gigabyte" } });
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "C301 GLASS" } });
    fireEvent.click(screen.getByRole("button", { name: "Find manual" }));
    const found = await card(/^Case:/);
    expect(await found.findByText(/Find it on Gigabyte's page for this model, and Rig keeps the PDF you open there\./)).toBeTruthy();
    // In the desktop app the maker's page opens inside Rig, not in the browser.
    expect(found.queryByRole("link", { name: /support page/ })).toBeNull();
    fireEvent.click(found.getByRole("button", { name: "Find it on Gigabyte's site" }));
    expect(await found.findByText(/Gigabyte's site is open in a window beside Rig\. Open the manual's PDF there, and Rig adds it here\./)).toBeTruthy();
    expect(opened).toHaveLength(1);
    expect(opened[0].href).toBe("https://www.gigabyte.com/Search?kw=C301%20GLASS");
    expect(opened[0].domains).toContain("gigabyte.com");
    // The person opens the manual on Gigabyte's page: Rig fetches it like a pasted link, and the window closes.
    await act(async () => { opened[0].onPdf("https://download.gigabyte.com/FileList/Manual/case_manual_c301_e.pdf"); });
    expect(await found.findByText(/pages?, from download\.gigabyte\.com$/, {}, { timeout: 3000 })).toBeTruthy();
    await waitFor(() => expect(closed).toBe(1));
  });

  it("says why when a PDF picked on the maker's site isn't the maker's, and keeps the window open", async () => {
    const opened: ((url: string) => void)[] = [];
    let closed = 0;
    const makerSite = { open: async (_h: string, _d: string[], _t: string, onPdf: (url: string) => void) => { opened.push(onPdf); return () => { closed++; }; } };
    render(<RigApp client={demo()} host={{ makerSite }} />);
    await screen.findByText(/Things to look at/i);
    await open("pc");
    fireEvent.click(await screen.findByRole("button", { name: /^Case/ }));
    fireEvent.click(await screen.findByRole("tab", { name: "Manual" }));
    fireEvent.change(await screen.findByLabelText("Maker"), { target: { value: "Gigabyte" } });
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "C301 GLASS" } });
    fireEvent.click(screen.getByRole("button", { name: "Find manual" }));
    const found = await card(/^Case:/);
    fireEvent.click(await found.findByRole("button", { name: "Find it on Gigabyte's site" }));
    await found.findByText(/Gigabyte's site is open in a window beside Rig/);
    await act(async () => { opened[0]("https://example.com/case.pdf"); });
    expect(await found.findByText(/Gigabyte's site is open in a window beside Rig/)).toBeTruthy();
    expect(found.getByRole("button", { name: "Find it on Gigabyte's site" })).toBeTruthy();
    expect(closed).toBe(0);
    expect(await found.findByText(/example\.com isn't Gigabyte's own site/)).toBeTruthy();
  });

  it("adds a manual for something that isn't a part, like the monitor, on the Manuals tab", async () => {
    await show("manuals");
    const other = within(await screen.findByRole("region", { name: "Manuals" }));
    fireEvent.click(other.getByRole("button", { name: /Add a manual/ }));
    expect((other.getByLabelText("Kind") as HTMLSelectElement).value).toBe("monitor");
    fireEvent.click(other.getByRole("button", { name: "Cancel" }));
    expect(other.queryByLabelText("Kind")).toBeNull();
  });

  it("finds manual pages from Ctrl K and opens the viewer at the page found", async () => {
    await show("overview");
    fireEvent.click(screen.getByRole("button", { name: /Search or ask/ }));
    const palette = within(screen.getByRole("dialog", { name: "Search" }));
    fireEvent.change(palette.getByRole("textbox", { name: "Search" }), { target: { value: "F_PANEL" } });
    const hit = await palette.findByRole("button", { name: /^Page 9 of the/ });
    fireEvent.click(hit);
    const v = await viewer();
    expect((v.getByLabelText("Page number") as HTMLInputElement).value).toBe("9");
    expect(await v.findByRole("img", { name: /Page 9 of the/ })).toBeTruthy();
    expect(v.getByRole("button", { name: /Front panel header/ }).getAttribute("aria-current")).toBe("page");

    fireEvent.click(v.getByRole("button", { name: "Next page" }));
    expect((v.getByLabelText("Page number") as HTMLInputElement).value).toBe("10");
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  // At Fit the page drew 2px narrower than its pane but ignored the pane's 18px padding, so it ran past the right edge
  // and the pane scrolled sideways.
  it("draws the page at Fit inside its pane, padding and all", async () => {
    const style = document.head.appendChild(document.createElement("style"));
    style.textContent = ".mv-page { padding: 18px; }";
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get(this: HTMLElement) { return this.classList.contains("mv-page") ? 800 : 0; } });
    try {
      await partTab("Motherboard");
      const board = await card(/^Motherboard:/);
      fireEvent.click(within(board.getByRole("heading", { level: 3 })).getByRole("button"));
      await viewer();
      await waitFor(() => expect(read.widths.length).toBeGreaterThan(0));
      expect(read.widths.at(-1)!).toBeLessThanOrEqual(800 - 36);
      expect(read.widths.at(-1)!).toBeGreaterThan(800 - 40);
    } finally {
      delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
      style.remove();
    }
  });

  it("lists the diagram pages in Ctrl K by name", async () => {
    await show("overview");
    fireEvent.click(screen.getByRole("button", { name: /Search or ask/ }));
    const palette = within(screen.getByRole("dialog", { name: "Search" }));
    fireEvent.change(palette.getByRole("textbox", { name: "Search" }), { target: { value: "memory slot" } });
    expect(await palette.findByRole("button", { name: /^Memory slot order.*Page 7 of the/ })).toBeTruthy();
  });

  it("shows the board's manual on the motherboard's Manual tab", async () => {
    await show("pc");
    fireEvent.click(await screen.findByRole("button", { name: /Motherboard/ }));
    fireEvent.click(await screen.findByRole("tab", { name: "Manual" }));
    const part = await card(/^Motherboard:/);
    expect(part.getByText("12 pages, from a sample made by Rig")).toBeTruthy();
    fireEvent.click(part.getByRole("button", { name: /^Fitting parts/ }));
    fireEvent.click(part.getByRole("button", { name: "Memory slot order, page 7" }));
    const v = await viewer();
    expect((v.getByLabelText("Page number") as HTMLInputElement).value).toBe("7");
  });

  it("points the memory part at the board manual's slot page", async () => {
    await show("pc");
    fireEvent.click(await screen.findByRole("button", { name: /^Memory/ }));
    fireEvent.click(await screen.findByRole("tab", { name: "Manual" }));
    expect(await screen.findByText(/^In the /)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Memory slot order, page 7" })).toBeTruthy();
  });

  it("opens a manual source from a chat answer at its page", async () => {
    await show("chat");
    const box = await screen.findByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "Where do the front panel wires go?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    const source = await screen.findByRole("button", { name: /, page 9$/ }, { timeout: 6000 });
    fireEvent.click(source);
    const v = await viewer();
    expect((v.getByLabelText("Page number") as HTMLInputElement).value).toBe("9");
  }, 15_000); // waits up to 6s for the streamed answer, longer than the default 5s test limit
});

describe("Manuals search", () => {
  // The results were a live region, so a screen reader read every snippet out each time the list changed.
  it("says how many pages match in one line, not the whole list", async () => {
    await show("manuals");
    fireEvent.change(await screen.findByRole("searchbox", { name: "Search the manuals" }), { target: { value: "front panel" } });
    const results = await screen.findByRole("region", { name: "Pages that match" });
    await within(results).findAllByRole("button", { name: /Page \d+/ });
    expect(results.closest("[aria-live]")).toBeNull();
    expect(within(results).getByRole("status").textContent).toMatch(/^\d+ pages? match(es)?$/);
  });
});
