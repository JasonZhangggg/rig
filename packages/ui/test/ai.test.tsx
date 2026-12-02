// Choosing how Rig's AI runs: the picker on first open, each way's live setup, Settings, Ask in Claude and the website.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDemoAi, DemoClient, type DemoAiOptions } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const fast: DemoAiOptions = { checkMs: 10, connectMs: 60, signInMs: 40 };
const GOOD_KEY = "sk-ant-api03-abcdefghijklmnWXYZ";

function open(opts: DemoAiOptions = {}) {
  const client = new DemoClient();
  client.shelf.delay = 0;
  return render(<RigApp client={client} host={{ ai: createDemoAi({ ...fast, ...opts }) }} />);
}
const picker = () => screen.findByRole("dialog", { name: "How should Rig's AI run?" });
const go = async (route: string) => { await act(async () => { location.hash = route; window.dispatchEvent(new HashChangeEvent("hashchange")); }); };
const disabled = (el: HTMLElement) => el.getAttribute("aria-disabled") === "true";

beforeEach(() => { location.hash = ""; localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("the AI picker", () => {
  it("asks on first open, and not again once a way is picked", async () => {
    const first = open();
    const dialog = within(await picker());
    const ways = dialog.getAllByRole("radio");
    expect(ways.map((w) => w.textContent)).toEqual([
      expect.stringMatching(/In your Claude app.*Where you askIn Claude.*What it costsYour Claude plan/),
      expect.stringMatching(/With Claude Code.*What it costsYour Claude plan/),
      expect.stringMatching(/With an API key.*What it costsPay as you go on your Anthropic account/),
    ]);
    fireEvent.click(dialog.getByRole("radio", { name: "In your Claude app" }));
    fireEvent.click(dialog.getByRole("button", { name: "Use my Claude app" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "How should Rig's AI run?" })).toBeNull());
    expect(await screen.findByText(/Rig's AI runs in your Claude app now/)).toBeTruthy();
    first.unmount();

    open();
    await screen.findByText(/Things to look at/i);
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(screen.queryByRole("dialog", { name: "How should Rig's AI run?" })).toBeNull();
  });

  it("moves between the ways with the arrow keys", async () => {
    open();
    const dialog = within(await picker());
    const [mcp, code] = dialog.getAllByRole("radio");
    mcp.focus();
    fireEvent.keyDown(mcp, { key: "ArrowRight" });
    expect(code.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(code);
    expect(dialog.getByRole("region", { name: "Set up: With Claude Code" })).toBeTruthy();
  });

  it("can be put off: Rig stays usable, and Ask keeps the question and says how to set it up", async () => {
    open();
    fireEvent.click(within(await picker()).getByRole("button", { name: "Choose later" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText(/Things to look at/i)).toBeTruthy();

    await go("chat");
    const fix = await screen.findByRole("region", { name: "Pick how Rig's AI runs, and Rig can answer" });
    const box = screen.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Why is it loud?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(box.value).toBe("Why is it loud?"));
    expect(screen.queryByText("Why is it loud?", { selector: ".bubble" })).toBeNull();
    expect(within(fix).getByText(/Your question waits in the box below/)).toBeTruthy();

    fireEvent.click(within(fix).getByRole("button", { name: "Choose how it runs" }));
    expect(await picker()).toBeTruthy();
  });

  it("checks an API key with Anthropic, says plainly when it doesn't work, and shows only its last four characters", async () => {
    open();
    const dialog = within(await picker());
    fireEvent.click(dialog.getByRole("radio", { name: "With an API key" }));
    const use = dialog.getByRole("button", { name: "Use my API key" });
    expect(disabled(use)).toBe(true);
    expect(dialog.getByText("Check your key first.")).toBeTruthy();
    expect(dialog.getByRole("link", { name: "Get a key from the Anthropic Console" }).getAttribute("href")).toBe("https://console.anthropic.com/settings/keys");
    expect(dialog.getByText(/the key stays in this browser and goes nowhere/)).toBeTruthy();

    const enter = async (key: string) => {
      const field = dialog.getByLabelText("Anthropic API key") as HTMLInputElement;
      expect(field.type).toBe("password");
      fireEvent.change(field, { target: { value: key } });
      fireEvent.click(dialog.getByRole("button", { name: "Check key" }));
    };

    await enter("sk-ant-this-is-a-bad-key-1111");
    expect(await dialog.findByText(/Anthropic didn't accept this key/)).toBeTruthy();
    expect(dialog.getByText("••••1111")).toBeTruthy();
    expect(disabled(use)).toBe(true);

    fireEvent.click(dialog.getByRole("button", { name: "Replace key" }));
    await enter("sk-ant-offline-key-for-now-2222");
    expect(await dialog.findByText(/Rig couldn't reach Anthropic to check it/)).toBeTruthy();
    expect(disabled(use)).toBe(true);

    fireEvent.click(dialog.getByRole("button", { name: "Replace key" }));
    fireEvent.change(dialog.getByLabelText("Anthropic API key"), { target: { value: GOOD_KEY } });
    fireEvent.click(dialog.getByRole("button", { name: "Show key" }));
    expect((dialog.getByLabelText("Anthropic API key") as HTMLInputElement).type).toBe("text");
    fireEvent.click(dialog.getByRole("button", { name: "Check key" }));
    expect(await dialog.findByText(/It works/)).toBeTruthy();
    expect(dialog.getByText("••••WXYZ")).toBeTruthy();
    expect(document.body.textContent).not.toContain(GOOD_KEY);
    expect([...document.querySelectorAll("input")].some((i) => i.value.includes("sk-ant"))).toBe(false);

    await waitFor(() => expect(disabled(use)).toBe(false));
    fireEvent.click(use);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await go("chat");
    expect(await screen.findByRole("button", { name: "Answering with your API key" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: /Rig can answer/ })).toBeNull();
  });

  it("walks through Claude Code: installed, then signed in through Claude Code's own sign-in", async () => {
    open();
    const dialog = within(await picker());
    fireEvent.click(dialog.getByRole("radio", { name: "With Claude Code" }));
    const setup = within(dialog.getByRole("region", { name: "Set up: With Claude Code" }));
    expect(await setup.findByText("Installed, version 2.1.0")).toBeTruthy();
    expect(setup.getByText(/Signing in happens in Claude Code itself. Rig never sees it./)).toBeTruthy();
    expect(setup.getByText(/Anthropic hasn't said clearly whether apps like Rig may run Claude Code for you/)).toBeTruthy();
    expect(disabled(dialog.getByRole("button", { name: "Use Claude Code" }))).toBe(true);

    fireEvent.click(setup.getByRole("button", { name: "Sign in to Claude Code" }));
    expect(await setup.findByText(/Finish signing in in the window that opened/)).toBeTruthy();
    expect(await setup.findByText("Signed in with your Claude subscription", {}, { timeout: 4000 })).toBeTruthy();
    const use = dialog.getByRole("button", { name: "Use Claude Code" });
    expect(disabled(use)).toBe(false);
    fireEvent.click(use);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("on the website, offers the API key only and says where the other two run", async () => {
    open({ where: "web" });
    const dialog = within(await picker());
    const [mcp, code, key] = dialog.getAllByRole("radio");
    await waitFor(() => expect(disabled(mcp)).toBe(true));
    expect(disabled(code)).toBe(true);
    expect(disabled(key)).toBe(false);
    expect(dialog.getAllByText("Runs from the Rig app on your Windows PC.")).toHaveLength(2);
    fireEvent.click(mcp);
    expect(mcp.getAttribute("aria-checked")).toBe("false");
    key.focus();
    fireEvent.keyDown(key, { key: "ArrowRight" });
    expect(document.activeElement).toBe(key);
    fireEvent.click(key);
    expect(dialog.getByText(/Your key stays in this browser/)).toBeTruthy();
  });
});

describe("Ask in Claude", () => {
  it("waits for Claude to connect, shows what it did, and reviews its proposed change here", async () => {
    localStorage.setItem("rig-ai-mode", "mcp");
    open();
    await screen.findByText(/Things to look at/i);
    await go("chat");
    expect(await screen.findByRole("heading", { name: "Ask in Claude" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Message" })).toBeNull();
    expect(screen.getAllByRole("button", { name: /^Copy question for Claude/ }).length).toBeGreaterThan(0);

    expect(await screen.findByText("Connected to Claude Desktop", {}, { timeout: 4000 })).toBeTruthy();
    const feed = within(screen.getByRole("region", { name: "What Claude did" }));
    expect(await feed.findByText("Looked at your temperatures, fans and startup apps", {}, { timeout: 4000 })).toBeTruthy();
    expect(await feed.findByText("Proposed a change: Show seconds on the taskbar clock", {}, { timeout: 4000 })).toBeTruthy();

    fireEvent.click(await feed.findByRole("button", { name: "Review" }));
    const apply = feed.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    await waitFor(() => expect(apply.disabled).toBe(false));
    fireEvent.click(apply);
    expect((await feed.findByRole("region", { name: "After, it printed" }, { timeout: 4000 })).textContent).toBe("ShowSecondsInSystemClock : 1");
    await go("changes");
    expect(await screen.findByText("Changes a registry value")).toBeTruthy();
  });

  it("turns a question asked elsewhere into one to copy into Claude", async () => {
    localStorage.setItem("rig-ai-mode", "mcp");
    open();
    await screen.findByText(/Things to look at/i);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    fireEvent.change(await screen.findByRole("textbox", { name: "Search" }), { target: { value: "why is my pc loud" } });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Search" }), { key: "Enter" });
    await go("chat");
    const held = within(await screen.findByRole("region", { name: "Ask Claude this" }));
    expect(held.getByText(/loud/i)).toBeTruthy();
    fireEvent.click(held.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("region", { name: "Ask Claude this" })).toBeNull();
  });
});

describe("Settings, AI", () => {
  it("shows the way in use with its status, and switches to another", async () => {
    localStorage.setItem("rig-ai-mode", "api-key");
    localStorage.setItem("rig-ai-key", GOOD_KEY);
    open();
    await screen.findByText(/Things to look at/i);
    await go("settings");
    const section = within(await screen.findByRole("region", { name: "AI" }));
    expect(section.getByText("Runs with your API key")).toBeTruthy();
    expect(await section.findByText("Your key ending in WXYZ works.")).toBeTruthy();
    expect(section.getByText("Answers in Ask")).toBeTruthy();
    expect(section.getByText("Reading the board drawing in a manual")).toBeTruthy();
    expect(section.getByRole("radio", { name: "With an API key" }).textContent).toContain("In use");
    expect(document.body.textContent).not.toContain(GOOD_KEY);

    fireEvent.click(section.getByRole("radio", { name: "In your Claude app" }));
    expect(section.getByText(/Waiting for Claude to connect/)).toBeTruthy();
    expect(section.getByRole("button", { name: "Add to Claude Desktop" })).toBeTruthy();
    fireEvent.click(section.getByRole("button", { name: "Use my Claude app" }));
    expect(await section.findByText("Runs in your Claude app")).toBeTruthy();
    expect(localStorage.getItem("rig-ai-mode")).toBe("mcp");
  });

  it("adds Rig to Claude Desktop and gives the lines to add it by hand", async () => {
    localStorage.setItem("rig-ai-mode", "mcp");
    open();
    await screen.findByText(/Things to look at/i);
    await go("settings");
    const section = within(await screen.findByRole("region", { name: "AI" }));
    fireEvent.click(section.getByRole("button", { name: "Add to Claude Desktop" }));
    expect(await section.findByText(/Added. Restart Claude Desktop/)).toBeTruthy();
    fireEvent.click(section.getByRole("button", { name: "Add to Claude Desktop" }));
    expect(await section.findByText(/Rig is already in Claude Desktop/)).toBeTruthy();
    expect(await section.findByText('claude mcp add rig -- "C:\\Program Files\\Rig\\Rig.exe" --mcp')).toBeTruthy();
    expect(section.getByLabelText("Claude Desktop settings").textContent).toContain('"mcpServers"');

    const write = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText: write }, configurable: true });
    fireEvent.click(section.getByRole("button", { name: "Copy Claude Code command" }));
    await waitFor(() => expect(write).toHaveBeenCalledWith('claude mcp add rig -- "C:\\Program Files\\Rig\\Rig.exe" --mcp'));
    expect(await section.findByRole("button", { name: "Copied" })).toBeTruthy();
  });
});

describe("other AI features", () => {
  it("says how to set up Rig's AI instead of failing a game lookup", async () => {
    location.hash = "#games";
    open();
    fireEvent.click(within(await picker()).getByRole("button", { name: "Choose later" }));
    fireEvent.click(await screen.findByRole("button", { name: "Can it run a game?" }));
    const dialog = within(screen.getByRole("dialog", { name: /./ }));
    fireEvent.change(dialog.getByRole("searchbox", { name: "Game" }), { target: { value: "Forza Horizon 5" } });
    const check = dialog.getByRole("button", { name: "Check" }) as HTMLButtonElement;
    await waitFor(() => expect(check.disabled).toBe(false));
    fireEvent.click(check);
    expect(await dialog.findByRole("heading", { name: "Rig's AI isn't ready to look up Forza Horizon 5" })).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Set up Rig's AI" }));
    expect(await picker()).toBeTruthy();
  });

  it("says how to set up Rig's AI instead of looking for a manual it can't find", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    open();
    fireEvent.click(within(await picker()).getByRole("button", { name: "Choose later" }));
    await go("pc");
    fireEvent.click(await screen.findByRole("button", { name: /^Laptop/ }));
    fireEvent.click(await screen.findByRole("tab", { name: "Manual" }));
    const laptop = within(await screen.findByRole("article", { name: /^Laptop:/ }));
    fireEvent.click(laptop.getByRole("button", { name: "Find manual" }));
    expect(await laptop.findByText("Rig needs its AI to find this manual, and it isn't set up yet.")).toBeTruthy();
    expect(laptop.getByRole("button", { name: "Add a PDF you have" })).toBeTruthy();
    expect(laptop.queryByRole("button", { name: /Search again/ })).toBeNull();
    fireEvent.click(laptop.getByRole("button", { name: "Set up Rig's AI" }));
    expect(await picker()).toBeTruthy();
  }, 15_000);

  it("offers a line to ask Claude instead, in MCP mode", async () => {
    localStorage.setItem("rig-ai-mode", "mcp");
    location.hash = "#games";
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Can it run a game?" }));
    const dialog = within(screen.getByRole("dialog", { name: /./ }));
    fireEvent.change(dialog.getByRole("searchbox", { name: "Game" }), { target: { value: "Forza Horizon 5" } });
    const check = dialog.getByRole("button", { name: "Check" }) as HTMLButtonElement;
    await waitFor(() => expect(check.disabled).toBe(false));
    fireEvent.click(check);
    expect(await dialog.findByText("Use Rig to check whether Atlas can run Forza Horizon 5.")).toBeTruthy();
  });
});
