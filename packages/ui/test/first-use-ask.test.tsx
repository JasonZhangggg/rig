// Ask, the first time through: each way of running it says its next step, cards say what they did in full, and the
// keyboard is never left on nothing after a button goes.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDemoAi, DemoClient } from "@rig/core/demo";
import type { ChatEvent, ChatMessage } from "@rig/core";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const go = (hash: string) => act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); });
const box = () => screen.findByRole("textbox", { name: "Message" });
async function openAsk(client = new DemoClient()) {
  render(<RigApp client={client} />);
  await screen.findByText(/Things to look at/i);
  await go("chat");
  const fresh = screen.queryByRole("button", { name: "New chat" });
  if (fresh) fireEvent.click(fresh);
  await box();
  return client;
}
async function ask(q: string) {
  fireEvent.change(await box(), { target: { value: q } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}
/** Presses it as the keyboard does: focused first. */
const press = (b: HTMLElement) => { b.focus(); fireEvent.click(b); };

/** Answers with these events, in place of the demo's own. */
class Scripted extends DemoClient {
  constructor(private said: ChatEvent[]) { super(); }
  override async chat(_id: string, _h: ChatMessage[], on: (e: ChatEvent) => void) { this.said.forEach(on); }
}

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; window.scrollBy = () => {}; Element.prototype.scrollIntoView = () => {}; DemoClient.pace = 0; });
afterEach(() => cleanup());

describe("a card once it's applied", () => {
  it("says the whole of what it changed to, however long, and keeps the keyboard on the card after Undo", { timeout: 20_000 }, async () => {
    await openAsk();
    await ask("Open a port for my Minecraft server");
    press(await screen.findByRole("button", { name: "Review" }, { timeout: 5000 }));
    const apply = screen.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    await waitFor(() => expect(apply.disabled).toBe(false));
    press(apply);
    const undo = await screen.findByRole("button", { name: "Undo" }, { timeout: 5000 });
    expect(within(screen.getByText("It worked. Rig checked it afterwards.").closest<HTMLElement>("[role=status]")!).getByText("On, inbound, TCP 25565, allow")).toBeTruthy();
    // Counting crashes for a week says nothing about a port.
    expect(screen.queryByText(/Did it help/)).toBeNull();
    press(undo);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).toBeNull(), { timeout: 5000 });
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement!.closest(".proposal")).toBeTruthy();
  });

  it("offers to count crashes when that's what the person asked about", { timeout: 20_000 }, async () => {
    await openAsk();
    await ask("My PC crashes at startup, show file extensions");
    press(await screen.findByRole("button", { name: "Review" }, { timeout: 5000 }));
    const apply = screen.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    await waitFor(() => expect(apply.disabled).toBe(false));
    press(apply);
    expect(await screen.findByText(/Did it help/, {}, { timeout: 5000 })).toBeTruthy();
  });
});

describe("the keyboard on Ask", () => {
  it("goes to the message box after Try again", { timeout: 15_000 }, async () => {
    await openAsk(new Scripted([{ type: "error", message: "Anthropic is limiting how often your key can ask right now." }, { type: "done" }]));
    await ask("Why is it loud?");
    press(await screen.findByRole("button", { name: "Try again" }));
    expect(document.activeElement).toBe(await box());
  });

  it("goes to the question when a link asks first, and back to the link after", { timeout: 15_000 }, async () => {
    await openAsk(new Scripted([{ type: "text", text: "See [NVIDIA's page](https://www.nvidia.com/en-us/drivers/)." }, { type: "done" }]));
    await ask("Where do I get a driver?");
    // Once the answer is done, so its words no longer change under the press.
    await screen.findByRole("button", { name: "Copy Rig's answer" });
    const link = screen.getByRole("button", { name: "NVIDIA's page" });
    press(link);
    expect(document.activeElement?.textContent).toBe("Open www.nvidia.com?");
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(link));
  });

  it("stays in the corner after Rig's question there is answered, and on the page once the corner is empty", { timeout: 20_000 }, async () => {
    await openAsk();
    await ask("Turn on Night light");
    await screen.findByRole("button", { name: "Allow" }, { timeout: 5000 });
    await go("logs");
    const corner = () => screen.findByRole("complementary", { name: "Rig is waiting for you" });
    press(within(await corner()).getByRole("button", { name: "Allow" }));
    await screen.findByRole("button", { name: "Allow once" }, { timeout: 5000 });
    expect(document.activeElement).toBe(await corner());
    press(within(await corner()).getByRole("button", { name: "Deny" }));
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Rig is waiting for you" })).toBeNull(), { timeout: 5000 });
    expect(document.activeElement?.id).toBe("main");
  });
});

describe("asking in the Claude app", () => {
  const open = () => { localStorage.setItem("rig-ai-mode", "mcp"); return render(<RigApp client={new DemoClient()} host={{ ai: createDemoAi({ checkMs: 5, connectMs: 5, connectWhen: new Promise(() => {}) }) }} />); };

  it("leads with adding Rig to Claude while it isn't connected", { timeout: 15_000 }, async () => {
    open();
    await screen.findByText(/Things to look at/i);
    await go("chat");
    expect((await screen.findByRole("button", { name: "Add to Claude Desktop" })).className).toContain("primary");
  });

  it("still opens past chats, only to read, and goes back to asking in Claude", { timeout: 15_000 }, async () => {
    open();
    await screen.findByText(/Things to look at/i);
    await go("chat");
    const past = within(await screen.findByRole("region", { name: "Past chats" }, { timeout: 5000 }));
    fireEvent.click(past.getByText("Why did my PC restart by itself?"));
    expect(await screen.findByText(/this chat is only to read/)).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Message" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ask in Claude" }));
    expect(await screen.findByRole("heading", { name: "Ask in Claude" })).toBeTruthy();
  });
});
