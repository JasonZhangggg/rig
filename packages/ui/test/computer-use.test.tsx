// Computer use as the person sees it: the mode picker in the message box, the cards in the answer, Stop, and
// Settings > Permissions with its Always allows.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_SETTINGS_WINDOW, DemoClient, DemoScreen } from "@rig/core/demo";
import { ComputerGate, MemoryStore, PERMISSIONS_KEY, type Classified, type Grant, type PermissionAsk, type Prompt } from "@rig/core";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { PermissionCard } = await import("../src/pages/chat/PermissionCard");
const { settingsSection } = await import("./settings-section");

const MSI = { image: "c:\\program files\\msi\\msi center\\msi center.exe", signer: "Micro-Star International", listed: true, trusted: true };
const grant: Grant = { scope: { kind: "app", image: MSI.image, signer: MSI.signer, classes: ["navigate", "set"] }, given: new Date(Date.now() - 5 * 86_400_000).toISOString(), lastUsed: new Date().toISOString() };

/** The demo with its permissions store seeded. */
class Seeded extends DemoClient {
  override readonly computer: ComputerGate;
  constructor(saved: unknown) {
    super();
    const store = new MemoryStore();
    void store.set(PERMISSIONS_KEY, saved);
    this.computer = new ComputerGate({ helper: new DemoScreen(), store });
  }
}

const go = async (hash: string) => act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); });

async function openChat(client: DemoClient = new DemoClient()) {
  render(<RigApp client={client} />);
  await screen.findByText(/Things to look at/i);
  await go("chat");
  return screen.findByRole("textbox", { name: "Message" });
}

async function ask(box: HTMLElement, q: string) {
  fireEvent.change(box, { target: { value: q } });
  fireEvent.keyDown(box, { key: "Enter" });
}

beforeEach(() => { location.hash = ""; localStorage.clear(); });
afterEach(() => cleanup());

describe("the mode picker", () => {
  it("sits in the message box and switches between Ask every time, Auto and Plan only from the keyboard", async () => {
    const client = new DemoClient();
    await openChat(client);
    const pick = screen.getByRole("button", { name: "Mode: Ask every time" });
    fireEvent.click(pick);
    const menu = screen.getByRole("menu", { name: "Mode" });
    const items = within(menu).getAllByRole("menuitemradio");
    expect(items.map((i) => i.textContent)).toEqual([
      expect.stringMatching(/^Ask every time/), expect.stringMatching(/^Auto/), expect.stringMatching(/^Plan only/),
    ]);
    expect(items[0].getAttribute("aria-checked")).toBe("true");
    fireEvent.click(items[1]);
    await screen.findByRole("button", { name: "Mode: Auto" });
    expect(client.computer.state().mode).toBe("auto");
    expect(screen.queryByRole("menu")).toBeNull();
    // Escape closes the menu without changing anything.
    fireEvent.click(screen.getByRole("button", { name: "Mode: Auto" }));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(client.computer.state().mode).toBe("auto");
  });
});

describe("the permission card in an answer", () => {
  it("says what Rig is about to do in its own words, with the app's words labelled, and Allow once runs it", async () => {
    const box = await openChat();
    await ask(box, "Turn on night light");
    const look = await screen.findByRole("region", { name: "Let Rig look at Settings?" });
    fireEvent.click(within(look).getByRole("button", { name: "Allow" }));
    const card = await screen.findByRole("region", { name: "Change a switch in Settings" });
    expect(within(card).getByText("Settings calls it").nextSibling?.textContent).toBe("Night light");
    expect(card.textContent).toMatch(/Ask every time is on/);
    expect(within(card).queryByRole("button", { name: /Always allow/ })).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "Allow once" }));
    await screen.findByText(/Night light is switched in Settings/);
    expect(screen.queryByRole("region", { name: "Change a switch in Settings" })).toBeNull();
  });

  it("Esc means Deny", async () => {
    const box = await openChat();
    await ask(box, "Turn on night light");
    fireEvent.click(within(await screen.findByRole("region", { name: "Let Rig look at Settings?" })).getByRole("button", { name: "Allow" }));
    await screen.findByRole("region", { name: "Change a switch in Settings" });
    fireEvent.keyDown(document.body, { key: "Escape" });
    await screen.findByText("You said no to this step, so Rig left it.");
  });

  it("shows this chat's cards and AI apps' cards, saying who asks, and not another chat's", async () => {
    const client = new DemoClient();
    const box = await openChat(client);
    await ask(box, "Turn on night light");
    await screen.findByRole("region", { name: "Let Rig look at Settings?" });
    void client.computer.host({ by: "chat", chat: "another chat" }).shot(DEMO_SETTINGS_WINDOW);
    void client.computer.host({ by: "mcp", chat: "mcp:desk", app: "Claude Desktop" }).shot(DEMO_SETTINGS_WINDOW);
    await waitFor(() => expect(client.computer.state().prompts).toHaveLength(3));
    const cards = await within(document.querySelector<HTMLElement>(".thread")!).findAllByRole("region", { name: "Let Rig look at Settings?" });
    expect(cards.map((c) => c.querySelector(".perm-who")?.textContent ?? null)).toEqual([null, "Claude Desktop asks"]);
    // The other chat's answer waits on its card too, so that one comes up in the corner instead.
    const corner = screen.getByRole("complementary", { name: "Rig is waiting for you" });
    expect(within(corner).getAllByRole("region", { name: "Let Rig look at Settings?" })).toHaveLength(1);
  });

  it("Stop shows while Rig drives an app and ends it", async () => {
    const client = new DemoClient();
    const box = await openChat(client);
    await ask(box, "Turn on night light");
    await screen.findByRole("region", { name: "Let Rig look at Settings?" });
    const stop = screen.getByRole("button", { name: "Stop using Settings" });
    fireEvent.click(stop);
    await waitFor(() => expect(screen.queryByRole("region", { name: "Let Rig look at Settings?" })).toBeNull());
    await waitFor(() => expect(screen.queryByRole("button", { name: "Stop using Settings" })).toBeNull());
  });
});

describe("the card on its own", () => {
  const classified: Classified = { nonce: "n", expiresAt: "", app: MSI, target: { type: "MenuItem", kind: "menu item", name: "Fan profile", automationId: "", password: false, inDocument: false, resolved: true }, via: "element", class: "navigate", clean: true, asks: ["offList"] };
  const prompt = (ask: Partial<PermissionAsk>, from: Partial<Prompt> = {}): Prompt => ({ id: "p1", chatId: "c", by: "chat", kind: "act", ask: { classified, app: "MSI Center", doing: "Open a menu item in MSI Center", why: "Rig only acts on its own for a short list of safe steps, and this isn't one.", canAlways: true, ...ask }, ...from } as Prompt);

  it("offers Always allow in the app only when the step may have one", () => {
    const answer = vi.fn();
    const { rerender } = render(<PermissionCard prompt={prompt({})} onAnswer={answer} />);
    fireEvent.click(screen.getByRole("button", { name: "Always allow in MSI Center" }));
    expect(answer).toHaveBeenLastCalledWith("always");
    rerender(<PermissionCard prompt={prompt({ canAlways: false })} onAnswer={answer} />);
    expect(screen.queryByRole("button", { name: /Always allow/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Deny" }));
    expect(answer).toHaveBeenLastCalledWith("deny");
  });

  it("says when Claude Code or another AI app asks, and when Rig can't confirm who made the app", () => {
    const { rerender } = render(<PermissionCard prompt={prompt({})} onAnswer={() => {}} />);
    expect(screen.queryByText(/ asks$/)).toBeNull();
    expect(screen.queryByText(/who made this app/)).toBeNull();
    rerender(<PermissionCard prompt={prompt({}, { by: "claude-code" })} onAnswer={() => {}} />);
    screen.getByText("Claude Code asks");
    rerender(<PermissionCard prompt={prompt({}, { by: "mcp", from: "Claude Desktop" })} onAnswer={() => {}} />);
    screen.getByText("Claude Desktop asks");
    rerender(<PermissionCard prompt={prompt({}, { by: "mcp" })} onAnswer={() => {}} />);
    screen.getByText("An AI app asks");
    rerender(<PermissionCard prompt={prompt({ classified: { ...classified, app: { ...MSI, signer: null, trusted: false } } })} onAnswer={() => {}} />);
    screen.getByText("Rig can't confirm who made this app.");
  });

  it("shows what Rig would type apart from its own words", () => {
    render(<PermissionCard prompt={prompt({ doing: "Type in a text box in MSI Center", text: "Quiet", canAlways: false })} onAnswer={() => {}} />);
    expect(screen.getByText("Rig would type").nextSibling?.textContent).toBe("Quiet");
  });
});

describe("Settings > Permissions", () => {
  it("lists the Always allows with when they were given and used, and Revoke takes one away", async () => {
    const client = new Seeded({ mode: "auto", grants: [grant] });
    render(<RigApp client={client} />);
    await screen.findByText(/Things to look at/i);
    await go("settings");
    const section = await settingsSection("Permissions");
    expect(within(section).getByRole("radio", { name: /Auto/ })).toHaveProperty("checked", true);
    const list = within(section).getByRole("list", { name: "Always allows" });
    const row = within(list).getByRole("listitem");
    expect(row.textContent).toMatch(/msi center\.exe/);
    expect(row.textContent).toMatch(/Micro-Star International/);
    expect(row.textContent).toMatch(/move around and change settings/);
    expect(row.textContent).toMatch(/Given .* last used today/);
    fireEvent.click(within(row).getByRole("button", { name: "Revoke" }));
    await within(section).findByText(/No Always allows/);
    expect(client.computer.state().grants).toEqual([]);
  });

  it("picks the default mode and names the apps Rig never touches", async () => {
    const client = new DemoClient();
    render(<RigApp client={client} />);
    await screen.findByText(/Things to look at/i);
    await go("settings");
    const section = await settingsSection("Permissions");
    fireEvent.click(within(section).getByRole("radio", { name: /Plan only/ }));
    await waitFor(() => expect(client.computer.state().mode).toBe("plan"));
    fireEvent.click(within(section).getByRole("button", { name: /^Apps Rig never touches/ }));
    const never = screen.getByRole("dialog", { name: "Apps Rig never touches" });
    expect(never.textContent).toMatch(/Password managers/);
    expect(never.textContent).toMatch(/keepass\.exe/);
  });
});
