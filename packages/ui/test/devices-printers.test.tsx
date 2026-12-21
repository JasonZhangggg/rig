// The Devices tab's Sound and Printers sections and its device actions, from the demo PCs. Atlas plays through its desk
// speakers with a headset beside them, its HP OfficeJet is offline with three jobs stuck, its controller stopped with
// code 43 and its headset is paired over Bluetooth. Pebble's Brother laser is ready; Comet has only Windows' PDF printer.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

type Where = ReturnType<typeof within>;
const open = (pc = "demo-atlas") => { if (pc !== "demo-atlas") localStorage.setItem("rig.pc", pc); location.hash = "devices"; render(<RigApp client={new DemoClient()} />); };
const tileOf = (where: Where, name: string) => within(where.getByText(name).closest("li")!);
const chips = (el: HTMLElement) => Array.from(el.querySelectorAll(".chip")).map((c) => c.textContent);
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

describe("Sound", () => {
  it("shows the speakers and microphones side by side, with the default of each marked", async () => {
    open();
    const sound = within(await screen.findByRole("region", { name: "Sound" }));
    expect(sound.getByText("Apps play through Speakers (Realtek USB Audio) and listen to Microphone (Shure MV7+).")).toBeTruthy();
    const out = within(sound.getByRole("group", { name: "Output" }));
    expect(chips(out.getByText("Speakers (Realtek USB Audio)").closest("li")!)).toEqual(["Default"]);
    expect(chips(out.getByText("Headphones (WH-1000XM5)").closest("li")!)).toEqual(["Not the default"]);
    // The default has no Make default; the other one does.
    expect(tileOf(out, "Speakers (Realtek USB Audio)").queryByRole("button", { name: "Make default" })).toBeNull();
    expect(tileOf(out, "Headphones (WH-1000XM5)").getByRole("button", { name: "Make default" })).toBeTruthy();
    expect(within(sound.getByRole("group", { name: "Input" })).getByText("Headset (WH-1000XM5 Hands-Free)")).toBeTruthy();
  });

  it("plays a test sound on one speaker", async () => {
    open();
    const out = within(await screen.findByRole("group", { name: "Output" }));
    fireEvent.click(tileOf(out, "Headphones (WH-1000XM5)").getByRole("button", { name: "Play a test sound" }));
    expect((await out.findByRole("status")).textContent).toMatch(/^Played a chime\. Didn't hear it\? Check the volume/);
  });

  it("the microphone's meter moves when it hears you, and says it heard you", async () => {
    open();
    const inp = within(await screen.findByRole("group", { name: "Input" }));
    const tile = tileOf(inp, "Microphone (Shure MV7+)");
    fireEvent.click(tile.getByRole("button", { name: "Test it" }));
    const meter = await tile.findByRole("meter", { name: "How loud Microphone (Shure MV7+) hears you" });
    await waitFor(() => expect(Number(meter.getAttribute("aria-valuenow"))).toBeGreaterThan(30), { timeout: 4000 });
    fireEvent.click(tile.getByRole("button", { name: "Stop" }));
    expect((await tile.findByRole("status", {}, { timeout: 4000 })).textContent).toBe("Rig heard you, so it works.");
  });

  it("makes the headphones the default speaker on a green card with the default now and after, and Undo puts the speakers back", async () => {
    open();
    const out = within(await screen.findByRole("group", { name: "Output" }));
    fireEvent.click(tileOf(out, "Headphones (WH-1000XM5)").getByRole("button", { name: "Make default" }));
    const card = within(await region("Changes the default speaker"));
    await waitFor(() => expect(changes(card)).toHaveLength(1), { timeout: 4000 });
    expect(card.getByText("Speaker").closest("p")?.textContent).toBe("Speaker Headphones (WH-1000XM5)");
    expect(changes(card)).toEqual(["Default speaker:Speakers (Realtek USB Audio)→ changed to Headphones (WH-1000XM5)"]);
    await apply(card);
    // The card shows its result in place of the question.
    expect(await screen.findByText("Headphones (WH-1000XM5) is the default speaker now, for apps and calls.", {}, { timeout: 4000 })).toBeTruthy();
    await waitFor(() => expect(chips(within(screen.getByRole("group", { name: "Output" })).getByText("Headphones (WH-1000XM5)").closest("li")!)).toEqual(["Default"]));
    fireEvent.click(within(await region("Changes the default speaker")).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(chips(within(screen.getByRole("group", { name: "Output" })).getByText("Speakers (Realtek USB Audio)").closest("li")!)).toEqual(["Default"]));
  });
});

describe("Printers", () => {
  it("leads with the offline printer and its stuck jobs, then a tile for each printer with what to try", async () => {
    open();
    const prn = within(await screen.findByRole("region", { name: "HP OfficeJet Pro 9015e is offline. 3 jobs are stuck." }));
    expect(prn.getByText("Windows picks your default printer: the one you printed to last.")).toBeTruthy();
    const names = within(prn.getByRole("list", { name: "Printers" })).getAllByRole("listitem").filter((li) => li.classList.contains("prn-tile")).map((li) => li.querySelector(".prn-name")?.textContent);
    expect(names).toEqual(["HP OfficeJet Pro 9015e", "Canon PIXMA TS6420", "Microsoft Print to PDF"]);
    const hp = tileOf(prn, "HP OfficeJet Pro 9015e");
    expect(hp.getByText("Default")).toBeTruthy();
    expect(chips(hp.getByRole("group", { name: "HP OfficeJet Pro 9015e: how it is" }))).toEqual(["Offline", "3 jobs stuck", "Network"]);
    expect(hp.getByRole("list", { name: "What to try for HP OfficeJet Pro 9015e" }).textContent).toMatch(/same Wi-Fi or network/);
    expect(hp.getByRole("button", { name: "Clear stuck jobs" }).className).toContain("primary");
    // Windows' own PDF printer can't be removed or test-printed from here.
    const pdf = tileOf(prn, "Microsoft Print to PDF");
    expect(pdf.queryByRole("button", { name: "More for Microsoft Print to PDF" })).toBeNull();
    expect(pdf.queryByRole("button", { name: "Print a test page" })).toBeNull();
  });

  it("clears the stuck jobs on an amber card with no undo, and the verdict says only that it's offline", async () => {
    open();
    const prn = within(await screen.findByRole("region", { name: /^HP OfficeJet Pro 9015e is offline/ }));
    fireEvent.click(tileOf(prn, "HP OfficeJet Pro 9015e").getByRole("button", { name: "Clear stuck jobs" }));
    const card = within(await region("Clears stuck print jobs"));
    await waitFor(() => expect(changes(card)).toEqual(["Jobs waiting:3→ changed to 0"]), { timeout: 4000 });
    expect(card.getByText("No. The jobs are cancelled: print them again from their app.")).toBeTruthy();
    await apply(card);
    expect(await screen.findByText("Rig cancelled 3 jobs. Once the printer is ready, print them again from their app.", {}, { timeout: 4000 })).toBeTruthy();
    expect(within(await region("Clears stuck print jobs")).queryByRole("button", { name: "Undo" })).toBeNull();
    expect(await screen.findByRole("region", { name: "HP OfficeJet Pro 9015e is offline." }, { timeout: 4000 })).toBeTruthy();
  });

  it("makes the Canon the default on a green card, and Windows stops picking it", async () => {
    open();
    const prn = within(await screen.findByRole("region", { name: /^HP OfficeJet Pro 9015e is offline/ }));
    fireEvent.click(tileOf(prn, "Canon PIXMA TS6420").getByRole("button", { name: "Make default" }));
    const card = within(await region("Changes the default printer"));
    await waitFor(() => expect(changes(card)).toEqual(["Default printer:HP OfficeJet Pro 9015e→ changed to Canon PIXMA TS6420", "Windows picks the default:On→ changed to Off"]), { timeout: 4000 });
    await apply(card);
    await waitFor(() => expect(tileOf(within(screen.getByRole("list", { name: "Printers" })), "Canon PIXMA TS6420").queryByText("Default")).toBeTruthy());
    expect(screen.queryByText("Windows picks your default printer: the one you printed to last.")).toBeNull();
  });

  it("removing a printer is a red card that asks for the typed word", async () => {
    open();
    const prn = within(await screen.findByRole("region", { name: /^HP OfficeJet Pro 9015e is offline/ }));
    fireEvent.click(tileOf(prn, "Canon PIXMA TS6420").getByRole("button", { name: "More for Canon PIXMA TS6420" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove this printer…" }));
    const card = within(await region("Removes a printer"));
    expect(await card.findByText("This removes Canon PIXMA TS6420 from Windows, and Rig can't add it back.", {}, { timeout: 4000 })).toBeTruthy();
    const go = card.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(await card.findByLabelText(/Type remove/, {}, { timeout: 4000 }), { target: { value: "remove" } });
    await waitFor(() => expect(go.disabled).toBe(false));
    fireEvent.click(go);
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Printers" })).queryByText("Canon PIXMA TS6420")).toBeNull());
  });

  it("on the laptops: ready, and only Windows' own", async () => {
    open("demo-pebble");
    expect(await screen.findByRole("region", { name: "Brother HL-L2350DW is ready" })).toBeTruthy();
    cleanup();
    open("demo-comet");
    const prn = within(await screen.findByRole("region", { name: "No printers, only Windows' own ones that print to a file" }));
    expect(prn.getByText(/Printers & scanners, and choose Add device/)).toBeTruthy();
  });
});

describe("device actions", () => {
  it("a controller stopped with code 43 gets Restart as its finding's button: a red card on pnputil", async () => {
    open();
    const rows = within(await screen.findByRole("list", { name: "Needs a look" }));
    fireEvent.click(rows.getByRole("button", { name: "Restart it…" }));
    const card = within(await region("Restart 8BitDo Ultimate 2C"));
    expect(await card.findByLabelText(/Type /, {}, { timeout: 4000 })).toBeTruthy();
    // It's Rig's own command, not Claude's, and runs Windows' pnputil.
    expect(card.getByText(/Windows stops it and starts it again/)).toBeTruthy();
    expect(card.queryByText(/Claude says/)).toBeNull();
    expect(card.getByRole("button", { name: "Apply" })).toHaveProperty("disabled", true);
    // Only a restart: a dock adapter with no driver gets steps, not a button (on Pebble).
  });

  it("a device's row offers Restart and Reinstall in its menu, and a paired headset Forget on a red card", async () => {
    open();
    const pads = within(await screen.findByRole("list", { name: "Game controllers" }));
    fireEvent.click(pads.getByRole("button", { name: "More for 8BitDo Ultimate 2C" }));
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Restart this device…", "Reinstall…"]);
    fireEvent.keyDown(document, { key: "Escape" });
    // The USB drive and the PC's own Bluetooth radio get neither.
    const usb = within(screen.getByRole("list", { name: "USB" }));
    expect(usb.queryByRole("button", { name: "More for Samsung T7" })).toBeNull();
    const bt = within(screen.getByRole("list", { name: "Bluetooth" }));
    expect(bt.queryByRole("button", { name: "Forget…" }, )).toBeTruthy();
    expect(bt.getAllByRole("button", { name: "Forget…" })).toHaveLength(1);
    fireEvent.click(bt.getByRole("button", { name: "Forget…" }));
    const card = within(await region("Forgets a Bluetooth device"));
    expect(await card.findByText("This unpairs the device, and Rig can't pair it again.", {}, { timeout: 4000 })).toBeTruthy();
    await card.findByText("WH-1000XM5", { selector: "b" }, { timeout: 4000 });
  });
});
