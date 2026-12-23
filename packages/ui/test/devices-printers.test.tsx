// What the Devices tab's side sheets do for speakers, microphones, printers and devices, from the demo PCs. Atlas plays through its desk
// speakers with a headset beside them, its HP OfficeJet is offline with three jobs stuck, its controller stopped with
// code 43 and its headset is paired over Bluetooth. Pebble's Brother laser is ready; Comet has only Windows' PDF printer.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

type Where = ReturnType<typeof within>;
const open = (pc = "demo-atlas") => { if (pc !== "demo-atlas") localStorage.setItem("rig.pc", pc); location.hash = "devices"; render(<RigApp client={new DemoClient()} />); };
/** Opens a device from its card, as a person would, and gives its sheet. */
async function openOne(card: string, name: string): Promise<Where> {
  const kind = within(await screen.findByRole("region", { name: card }, { timeout: 4000 }));
  fireEvent.click(kind.getByText(name));
  return within(await screen.findByRole("dialog", { name }, { timeout: 4000 }));
}
/** The state at the end of a device's line on the page. */
const stateOf = (card: string, name: string) => within(document.querySelector<HTMLElement>(`section[aria-labelledby="dv-${card}"]`)!).getByText(name).parentElement!.querySelector(".dv-state")?.textContent;
/** What a sheet offers to do, by name. */
const offers = (sheet: Where) => sheet.queryAllByRole("listitem").filter((li: HTMLElement) => li.classList.contains("row")).map((li: HTMLElement) => li.querySelector(".row-title")!.textContent);
const region = (name: string | RegExp) => screen.findByRole("region", { name }, { timeout: 4000 });
const changes = (card: Where) => card.getAllByRole("listitem").filter((li: HTMLElement) => li.classList.contains("cc-edit")).map((li: HTMLElement) => li.textContent);

/** Waits for Apply to wake up on a green or amber card, and presses it. */
async function apply(card: Where) {
  const review = card.queryByRole("button", { name: "Show what runs" }) ?? card.queryByRole("button", { name: /^Review/ });
  if (review) fireEvent.click(review);
  const go = await card.findByRole("button", { name: "Apply" }, { timeout: 4000 }) as HTMLButtonElement;
  await waitFor(() => expect(go.disabled).toBe(false));
  fireEvent.click(go);
}

let pace = 1;
beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; pace = DemoClient.pace; DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = pace; });

const SPEAKERS = "Speakers and headphones";

describe("Sound", () => {
  it("says what a speaker is used for, and offers Make default only on the one that isn't", async () => {
    open();
    const desk = await openOne(SPEAKERS, "Speakers (Realtek USB Audio)");
    expect(desk.getByText("Apps and calls play through it")).toBeTruthy();
    expect(offers(desk)).toEqual(["Restart it", "Reinstall it"]);
    fireEvent.click(desk.getByRole("button", { name: "Close" }));
    const head = await openOne(SPEAKERS, "Headphones (WH-1000XM5)");
    expect(head.getByText("Connected, not in use")).toBeTruthy();
    expect(offers(head)).toEqual(["Make it the default", "Restart it", "Reinstall it"]);
  });

  it("asks whether the test sound was heard, and on No gives what to try, another speaker included", async () => {
    open();
    const sheet = await openOne(SPEAKERS, "Headphones (WH-1000XM5)");
    fireEvent.click(sheet.getByRole("button", { name: "Play a test sound" }));
    const asks = within(await sheet.findByRole("group", { name: "Did you hear it?" }));
    // Rig never says it works by itself: only the person knows.
    expect(sheet.queryByText(/it works/)).toBeNull();
    fireEvent.click(asks.getByRole("button", { name: "No" }));
    const steps = sheet.getByRole("list", { name: "What to try" }).textContent;
    expect(steps).toMatch(/switched on, and turned up/);
    expect(steps).toMatch(/Open volume mixer/);
    expect(sheet.getByText("Still nothing? Restart it, then reinstall it.")).toBeTruthy();
    // The question went with the press, and the keyboard is on the test again.
    expect(document.activeElement).toBe(sheet.getByRole("button", { name: "Play it again" }));
    fireEvent.click(within(sheet.getByRole("list", { name: "Other speakers" })).getByText("Speakers (Realtek USB Audio)"));
    expect(await screen.findByRole("dialog", { name: "Speakers (Realtek USB Audio)" })).toBeTruthy();
  });

  it("says it works once the person heard it", async () => {
    open();
    const sheet = await openOne(SPEAKERS, "Speakers (Realtek USB Audio)");
    fireEvent.click(sheet.getByRole("button", { name: "Play a test sound" }));
    fireEvent.click(within(await sheet.findByRole("group", { name: "Did you hear it?" })).getByRole("button", { name: "Yes" }));
    expect(sheet.getByRole("status").textContent).toBe("Good, it works.");
    expect(sheet.queryByRole("list", { name: "What to try" })).toBeNull();
  });

  it("offers its driver's older version when there's one on this PC", async () => {
    const client = new DemoClient();
    const real = client.drivers!.bind(client);
    client.drivers = async (id) => { const r = await real(id); return r.kind === "done" ? { ...r, read: { ...r.read, devices: r.read.devices.map((d) => (d.class === "Media" ? { ...d, others: [{ ...d.current, inf: "oem9.inf", version: "6.3.9000.1", inUse: false }] } : d)) } } : r; };
    location.hash = "devices";
    render(<RigApp client={client} />);
    const sheet = await openOne(SPEAKERS, "Speakers (Realtek USB Audio)");
    fireEvent.click(sheet.getByText("Its driver"));
    const driver = within(await screen.findByRole("dialog", { name: "Realtek USB Audio" }));
    expect(driver.getByRole("button", { name: "Roll back to 6.3.9000.1…" })).toBeTruthy();
  });

  it("the microphone's meter moves when it hears you, and says it heard you", async () => {
    open();
    const sheet = await openOne("Microphones", "Microphone (Shure MV7+)");
    fireEvent.click(sheet.getByRole("button", { name: "Test it" }));
    const meter = await sheet.findByRole("meter", { name: "How loud Microphone (Shure MV7+) hears you" });
    await waitFor(() => expect(Number(meter.getAttribute("aria-valuenow"))).toBeGreaterThan(30), { timeout: 4000 });
    fireEvent.click(sheet.getByRole("button", { name: "Stop" }));
    expect((await sheet.findByRole("status", {}, { timeout: 4000 })).textContent).toBe("Rig heard you, so it works.");
  });

  it("makes the headphones the default speaker on a green card in its sheet, which stays to offer Undo", async () => {
    open();
    const sheet = await openOne(SPEAKERS, "Headphones (WH-1000XM5)");
    fireEvent.click(sheet.getByRole("button", { name: "Make default…" }));
    const card = within(await region("Changes the default speaker"));
    await waitFor(() => expect(changes(card)).toHaveLength(1), { timeout: 4000 });
    expect(card.getByText("Speaker").closest("p")?.textContent).toBe("Speaker Headphones (WH-1000XM5)");
    expect(changes(card)).toEqual(["Default speaker:Speakers (Realtek USB Audio)→ changed to Headphones (WH-1000XM5)"]);
    await apply(card);
    // The card shows its result in place of the question.
    expect(await screen.findByText("Headphones (WH-1000XM5) is the default speaker now, for apps and calls.", {}, { timeout: 4000 })).toBeTruthy();
    await waitFor(() => expect(stateOf("speakers", "Headphones (WH-1000XM5)")).toBe("In use"));
    fireEvent.click(within(await region("Changes the default speaker")).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(stateOf("speakers", "Speakers (Realtek USB Audio)")).toBe("In use"));
  });
});

describe("Printers", () => {
  it("an offline printer's sheet says what to try, with Clear stuck jobs as its main button", async () => {
    open();
    const sheet = await openOne("Printers", "HP OfficeJet Pro 9015e");
    expect(sheet.getByText("Offline, 3 jobs stuck, network, your default")).toBeTruthy();
    expect(sheet.getByRole("list", { name: "What to try for HP OfficeJet Pro 9015e" }).textContent).toMatch(/same Wi-Fi or network/);
    expect(sheet.getByRole("button", { name: "Clear stuck jobs…" }).className).toContain("primary");
    expect(offers(sheet)).toEqual(["Clear stuck jobs", "Print a test page", "Remove this printer"]);
    expect(sheet.getByText("Windows picks your default printer: the one you printed to last.")).toBeTruthy();
    fireEvent.click(sheet.getByRole("button", { name: "Close" }));
    // Windows' own PDF printer can't be removed or test-printed from here.
    expect(offers(await openOne("Printers", "Microsoft Print to PDF"))).toEqual(["Make it the default"]);
  });

  it("clears the stuck jobs straight from the row's button, on an amber card with no undo, and the row says only that it's offline", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Clear stuck jobs…" }, { timeout: 4000 }));
    expect(await screen.findByRole("dialog", { name: "HP OfficeJet Pro 9015e" })).toBeTruthy();
    const card = within(await region("Clears stuck print jobs"));
    await waitFor(() => expect(changes(card)).toEqual(["Jobs waiting:3→ changed to 0"]), { timeout: 4000 });
    expect(card.getByText("No. The jobs are cancelled: print them again from their app.")).toBeTruthy();
    await apply(card);
    expect(await screen.findByText("Rig cancelled 3 jobs. Once the printer is ready, print them again from their app.", {}, { timeout: 4000 })).toBeTruthy();
    expect(within(await region("Clears stuck print jobs")).queryByRole("button", { name: "Undo" })).toBeNull();
    expect(await screen.findByText("HP OfficeJet Pro 9015e is offline", {}, { timeout: 4000 })).toBeTruthy();
  });

  it("makes the Canon the default on a green card, and Windows stops picking it", async () => {
    open();
    const sheet = await openOne("Printers", "Canon PIXMA TS6420");
    fireEvent.click(sheet.getByRole("button", { name: "Make default…" }));
    const card = within(await region("Changes the default printer"));
    await waitFor(() => expect(changes(card)).toEqual(["Default printer:HP OfficeJet Pro 9015e→ changed to Canon PIXMA TS6420", "Windows picks the default:On→ changed to Off"]), { timeout: 4000 });
    await apply(card);
    await waitFor(() => expect(stateOf("printers", "Canon PIXMA TS6420")).toBe("Default"));
    expect(screen.queryByText("Windows picks your default printer: the one you printed to last.")).toBeNull();
  });

  it("removing a printer is a red card that asks for the typed word, and its sheet stays to say it's done", async () => {
    open();
    const sheet = await openOne("Printers", "Canon PIXMA TS6420");
    fireEvent.click(sheet.getByRole("button", { name: "Remove…" }));
    const card = within(await region("Removes a printer"));
    expect(await card.findByText("This removes Canon PIXMA TS6420 from Windows, and Rig can't add it back.", {}, { timeout: 4000 })).toBeTruthy();
    const go = card.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(await card.findByLabelText(/Type remove/, {}, { timeout: 4000 }), { target: { value: "remove" } });
    await waitFor(() => expect(go.disabled).toBe(false));
    fireEvent.click(go);
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Printers" })).queryByText("Canon PIXMA TS6420")).toBeNull());
    expect(screen.getByRole("dialog", { name: "Canon PIXMA TS6420" })).toBeTruthy();
  });

  it("on the laptops: ready, and only Windows' own", async () => {
    open("demo-pebble");
    await screen.findByRole("region", { name: "Printers" }, { timeout: 4000 });
    expect(stateOf("printers", "Brother HL-L2350DW")).toBe("Default");
    cleanup();
    open("demo-comet");
    const prn = within(await screen.findByRole("region", { name: "Printers" }, { timeout: 4000 }));
    expect(prn.getByText(/Printers & scanners, and choose Add device/)).toBeTruthy();
  });

  it("says when Windows' print service is stopped", async () => {
    const client = new DemoClient();
    const real = client.devices.bind(client);
    client.devices = async (id) => { const r = await real(id); return r.kind === "done" ? { ...r, read: { ...r.read, printers: { ...r.read.printers!, spooler: "stopped" } } } : r; };
    location.hash = "devices";
    render(<RigApp client={client} />);
    expect(await screen.findByText("Windows' print service is stopped, so nothing prints", {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.queryByText(/is offline with/)).toBeNull();
  });
});

describe("device actions", () => {
  it("a controller stopped with code 43 gets Restart as its row's button: a red card on pnputil, in its sheet", async () => {
    open();
    const rows = within(await screen.findByRole("list", { name: "Needs a look" }));
    fireEvent.click(rows.getByRole("button", { name: "Restart it…" }));
    expect(await screen.findByRole("dialog", { name: "8BitDo Ultimate 2C" })).toBeTruthy();
    const card = within(await region("Restart 8BitDo Ultimate 2C"));
    expect(await card.findByLabelText(/Type /, {}, { timeout: 4000 })).toBeTruthy();
    // It's Rig's own command, not Claude's, and runs Windows' pnputil.
    expect(card.getByText(/Windows stops it and starts it again/)).toBeTruthy();
    expect(card.queryByText(/Claude says/)).toBeNull();
    expect(card.getByRole("button", { name: "Apply" })).toHaveProperty("disabled", true);
  });

  it("the sheet stays open while the restart runs, and says how it went", async () => {
    const client = new DemoClient();
    let done = () => {};
    const real = client.applyStep!.bind(client);
    client.applyStep = async (...a) => { await new Promise<void>((ok) => { done = ok; }); return real(...a); };
    location.hash = "devices";
    render(<RigApp client={client} />);
    fireEvent.click(await screen.findByRole("button", { name: "Restart it…" }, { timeout: 4000 }));
    const card = within(await region("Restart 8BitDo Ultimate 2C"));
    fireEvent.change(await card.findByLabelText(/Type /, {}, { timeout: 4000 }), { target: { value: "permanent" } });
    const go = card.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    await waitFor(() => expect(go.disabled).toBe(false));
    fireEvent.click(go);
    const close = screen.getByRole("dialog").querySelector<HTMLButtonElement>(".detail-head button")!;
    await waitFor(() => expect(close.disabled).toBe(true));
    fireEvent.mouseDown(document.querySelector(".detail-scrim")!);
    expect(screen.getByRole("dialog", { name: "8BitDo Ultimate 2C" })).toBeTruthy();
    await act(async () => { done(); });
    // It's fixed, so its row is gone from the list, and the sheet still says what was done.
    await waitFor(() => expect(screen.queryByText("8BitDo Ultimate 2C stopped after it reported a problem")).toBeNull(), { timeout: 4000 });
    expect(screen.getByRole("dialog", { name: "8BitDo Ultimate 2C" })).toBeTruthy();
    await waitFor(() => expect(close.disabled).toBe(false));
  }, 20_000);

  it("offers Restart and Reinstall on a device, Forget on a paired headset, and none on a drive or the PC's own radio", async () => {
    open();
    expect(offers(await openOne("Mouse, keyboard, controller", "Keychron K8 Pro"))).toEqual(["Restart it", "Reinstall it"]);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(offers(await openOne("USB and Bluetooth", "Samsung T7"))).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(offers(await openOne("USB and Bluetooth", "Intel Wireless Bluetooth"))).not.toContain("Forget it");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    const sheet = await openOne("USB and Bluetooth", "WH-1000XM5");
    fireEvent.click(sheet.getByRole("button", { name: "Forget…" }));
    const card = within(await region("Forgets a Bluetooth device"));
    expect(await card.findByText("This unpairs the device, and Rig can't pair it again.", {}, { timeout: 4000 })).toBeTruthy();
    await card.findByText("WH-1000XM5", { selector: "b" }, { timeout: 4000 });
  });
});
