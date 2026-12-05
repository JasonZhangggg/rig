// Choosing how Rig's AI runs: the picker on first open, each way's live setup, Settings, Ask in Claude and the website.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDemoAi, DEMO_CLAUDE_CODE_PATH, DemoClient, type DemoAiOptions } from "@rig/core/demo";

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
    // One list of three, under what each costs. Nothing to press but a way, and Choose later.
    const list = within(dialog.getByRole("radiogroup", { name: "Ways to run Rig's AI" }));
    expect(list.getAllByRole("radio").map((w) => w.textContent)).toEqual([
      "In your Claude appAsk in Claude Desktop or Claude Code, and approve changes here in Rig.",
      expect.stringMatching(/^With Claude CodeAsk here in Rig. Rig runs the Claude Code on this PC./),
      "With an API keyAsk here in Rig, with your own Anthropic API key.",
    ]);
    expect(dialog.getByText("Uses your Claude plan")).toBeTruthy();
    expect(dialog.getByText("Billed by Anthropic as you use it")).toBeTruthy();
    expect(dialog.queryByRole("button", { name: /^Use / })).toBeNull();
    expect(dialog.queryByRole("region", { name: /^Set up/ })).toBeNull();

    // Picking a way opens its setup under its own line.
    fireEvent.click(dialog.getByRole("radio", { name: "In your Claude app" }));
    const setup = within(dialog.getByRole("region", { name: "Set up: In your Claude app" }));
    expect(setup.getByRole("button", { name: "Add to Claude Desktop" })).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Use my Claude app" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "How should Rig's AI run?" })).toBeNull());
    expect(await screen.findByText(/Rig's AI runs in your Claude app now/)).toBeTruthy();
    first.unmount();

    open();
    await screen.findByText(/Things to look at/i);
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(screen.queryByRole("dialog", { name: "How should Rig's AI run?" })).toBeNull();
  });

  it("shows one way's setup at a time, and says where a way stands beside its name once it's closed", async () => {
    open();
    const dialog = within(await picker());
    fireEvent.click(dialog.getByRole("radio", { name: "With Claude Code" }));
    expect(await dialog.findByText("Not signed in yet")).toBeTruthy();
    fireEvent.click(dialog.getByRole("radio", { name: "With an API key" }));
    expect(dialog.getByRole("region", { name: "Set up: With an API key" })).toBeTruthy();
    await waitFor(() => expect(dialog.queryByRole("region", { name: "Set up: With Claude Code" })).toBeNull());
    expect(dialog.getByRole("radio", { name: "With Claude Code" }).textContent).toContain("Signed out");
  });

  it("moves between the ways with the arrow keys, and leaves them alone while typing in a way's setup", async () => {
    open();
    const dialog = within(await picker());
    const [mcp, code, key] = dialog.getAllByRole("radio");
    mcp.focus();
    fireEvent.keyDown(mcp, { key: "ArrowRight" });
    expect(code.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(code);
    expect(dialog.getByRole("region", { name: "Set up: With Claude Code" })).toBeTruthy();

    fireEvent.keyDown(code, { key: "ArrowDown" });
    expect(key.getAttribute("aria-checked")).toBe("true");
    const field = dialog.getByLabelText("Anthropic API key");
    field.focus();
    fireEvent.keyDown(field, { key: "ArrowLeft" });
    expect(key.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(field);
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
    // Until a key works, the one thing to do is check one. Use my API key only shows once it can be used.
    const use = () => dialog.queryByRole("button", { name: "Use my API key" });
    expect(use()).toBeNull();
    fireEvent.click(dialog.getByRole("button", { name: "Check key" }));
    expect(document.activeElement).toBe(dialog.getByLabelText("Anthropic API key"));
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
    expect(dialog.getByText("Not accepted")).toBeTruthy();
    expect(use()).toBeNull();

    fireEvent.click(dialog.getByRole("button", { name: "Replace key" }));
    await enter("sk-ant-offline-key-for-now-2222");
    expect(await dialog.findByText(/Rig couldn't reach Anthropic to check it/)).toBeTruthy();
    expect(dialog.getByRole("button", { name: "Check again" })).toBeTruthy();
    expect(use()).toBeNull();

    fireEvent.click(dialog.getByRole("button", { name: "Replace key" }));
    fireEvent.change(dialog.getByLabelText("Anthropic API key"), { target: { value: GOOD_KEY } });
    fireEvent.click(dialog.getByRole("button", { name: "Show key" }));
    expect((dialog.getByLabelText("Anthropic API key") as HTMLInputElement).type).toBe("text");
    fireEvent.click(dialog.getByRole("button", { name: "Check key" }));
    expect(await dialog.findByText("It works")).toBeTruthy();
    expect(dialog.getByText("••••WXYZ")).toBeTruthy();
    expect(document.body.textContent).not.toContain(GOOD_KEY);
    expect([...document.querySelectorAll("input")].some((i) => i.value.includes("sk-ant"))).toBe(false);

    fireEvent.click(await dialog.findByRole("button", { name: "Use my API key" }));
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
    expect(dialog.queryByRole("button", { name: "Use Claude Code" })).toBeNull();

    fireEvent.click(setup.getByRole("button", { name: "Sign in to Claude Code" }));
    expect(await setup.findByText(/Finish signing in in the window that opened/)).toBeTruthy();
    expect(await setup.findByText("Signed in with your Claude subscription", {}, { timeout: 4000 })).toBeTruthy();
    expect(setup.queryByRole("button", { name: "Sign in to Claude Code" })).toBeNull();
    expect(setup.getByText(/Anthropic hasn't said clearly whether apps like Rig may run Claude Code for you/)).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Use Claude Code" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // The same line stays in Settings for as long as Claude Code is the way in use.
    await go("settings");
    const section = within(await screen.findByRole("region", { name: "AI" }));
    expect(section.getByText("Runs with Claude Code")).toBeTruthy();
    expect(await section.findByText("Signed in with your Claude subscription")).toBeTruthy();
    expect(section.getByText(/Anthropic hasn't said clearly whether apps like Rig may run Claude Code for you/)).toBeTruthy();
  });

  it("installs Claude Code with Anthropic's own installer, and says WSL and the Claude app don't count", async () => {
    open({ claudeCode: "missing" });
    const dialog = within(await picker());
    fireEvent.click(dialog.getByRole("radio", { name: "With Claude Code" }));
    const setup = within(dialog.getByRole("region", { name: "Set up: With Claude Code" }));
    expect(await setup.findByText("Not installed yet")).toBeTruthy();
    expect(setup.getByText(/Check the command there, then press Enter to run it/)).toBeTruthy();
    expect(setup.getByText(/Claude Code in WSL or in the Claude app doesn't count, because Rig can't run those/)).toBeTruthy();
    // Installing is the next step, so it's the dark button; signing in waits until it's there.
    const install = setup.getByRole("button", { name: "Install Claude Code" });
    expect(install.className).toContain("primary");
    expect(setup.queryByRole("button", { name: "Sign in to Claude Code" })).toBeNull();

    fireEvent.click(install);
    expect(await setup.findByText(/Finish installing in the window that opened/)).toBeTruthy();
    expect(await setup.findByText("Installed, version 2.1.0", {}, { timeout: 4000 })).toBeTruthy();
    expect(setup.getByText(DEMO_CLAUDE_CODE_PATH)).toBeTruthy();
    expect(setup.queryByText(/doesn't count/)).toBeNull();
    expect(setup.getByRole("button", { name: "Sign in to Claude Code" }).className).toContain("primary");
  });

  it("runs the claude.exe the person points it at, but not one inside WSL or a file that isn't Claude Code", async () => {
    open({ claudeCode: "missing" });
    const dialog = within(await picker());
    fireEvent.click(dialog.getByRole("radio", { name: "With Claude Code" }));
    const setup = within(dialog.getByRole("region", { name: "Set up: With Claude Code" }));
    fireEvent.click(await setup.findByRole("button", { name: "Point Rig at claude.exe" }));
    const field = setup.getByLabelText("Path to claude.exe");
    expect(setup.getByText(/hold Shift, right-click claude.exe, and pick Copy as path/)).toBeTruthy();

    fireEvent.change(field, { target: { value: "\\\\wsl$\\Ubuntu\\home\\me\\.local\\bin\\claude" } });
    fireEvent.click(setup.getByRole("button", { name: "Use this file" }));
    expect((await setup.findByRole("alert")).textContent).toBe("That's Claude Code inside WSL, and Rig can't run it from there. Install Claude Code in Windows instead.");

    fireEvent.change(field, { target: { value: "C:\\Windows\\notepad.exe" } });
    fireEvent.click(setup.getByRole("button", { name: "Use this file" }));
    await waitFor(() => expect(setup.getByRole("alert").textContent).toBe("That isn't Claude Code. Pick the file called claude.exe."));

    fireEvent.change(field, { target: { value: '"D:\\Tools\\claude.exe"' } });
    fireEvent.click(setup.getByRole("button", { name: "Use this file" }));
    expect(await setup.findByText("Installed, version 2.1.0")).toBeTruthy();
    expect(setup.getByText("D:\\Tools\\claude.exe")).toBeTruthy();
    expect(setup.queryByLabelText("Path to claude.exe")).toBeNull();

    // Once chosen, Rig can go back to finding it on its own.
    fireEvent.click(setup.getByRole("button", { name: "Use a different file" }));
    fireEvent.click(setup.getByRole("button", { name: "Let Rig find Claude Code again" }));
    expect(await setup.findByText("Not installed yet")).toBeTruthy();
  });

  it("on the website, opens on the API key and says where the other two run", async () => {
    open({ where: "web" });
    const dialog = within(await picker());
    const key = dialog.getByRole("radio", { name: "With an API key" });
    const mcp = dialog.getByRole("radio", { name: "In your Claude app" });
    const code = dialog.getByRole("radio", { name: "With Claude Code" });
    // The one way that works here comes first and is already open; the others sit under where they do run.
    await waitFor(() => expect(key.getAttribute("aria-checked")).toBe("true"));
    expect(dialog.getAllByRole("radio")).toEqual([key, mcp, code]);
    expect(dialog.getAllByText("Only in the Rig app on your Windows PC")).toHaveLength(1);
    expect(disabled(mcp)).toBe(true);
    expect(disabled(code)).toBe(true);
    expect(disabled(key)).toBe(false);
    expect(dialog.getByText(/Your key stays in this browser/)).toBeTruthy();

    fireEvent.click(mcp);
    expect(mcp.getAttribute("aria-checked")).toBe("false");
    expect(dialog.queryByRole("region", { name: "Set up: In your Claude app" })).toBeNull();
    key.focus();
    fireEvent.keyDown(key, { key: "ArrowRight" });
    expect(document.activeElement).toBe(key);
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

  it("says how to add Rig while Claude hasn't connected, and puts that away once it has", async () => {
    localStorage.setItem("rig-ai-mode", "mcp");
    open({ connectMs: 400 });
    await screen.findByText(/Things to look at/i);
    await go("chat");
    expect(await screen.findByText("Waiting for Claude to connect…")).toBeTruthy();
    const add = within(screen.getByRole("region", { name: "Add Rig to your Claude app" }));
    expect(add.getByRole("button", { name: "Add to Claude Desktop" })).toBeTruthy();
    expect(await screen.findByText("Connected to Claude Desktop", {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Add Rig to your Claude app" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "AI settings" }));
    expect(await screen.findByRole("region", { name: "AI" })).toBeTruthy();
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
  it("asks to choose when no way is picked yet", async () => {
    open();
    fireEvent.click(within(await picker()).getByRole("button", { name: "Choose later" }));
    await go("settings");
    const section = within(await screen.findByRole("region", { name: "AI" }));
    expect(section.getByText("Not chosen yet")).toBeTruthy();
    fireEvent.click(section.getByRole("button", { name: "Choose" }));
    expect(await picker()).toBeTruthy();
  });

  it("shows the way in use with where it stands, and changes to another through the same list", async () => {
    localStorage.setItem("rig-ai-mode", "api-key");
    localStorage.setItem("rig-ai-key", GOOD_KEY);
    open();
    await screen.findByText(/Things to look at/i);
    await go("settings");
    const section = within(await screen.findByRole("region", { name: "AI" }));
    // Only the way in use, and its own setup. The other ways are behind Change.
    expect(section.getByText("Runs with your API key")).toBeTruthy();
    expect(section.getByText("Ask here in Rig, with your own Anthropic API key.")).toBeTruthy();
    expect(section.getByText("••••WXYZ")).toBeTruthy();
    expect(await section.findByText("It works")).toBeTruthy();
    expect(section.getByRole("button", { name: "Replace key" })).toBeTruthy();
    expect(section.queryByRole("radio")).toBeNull();
    expect(document.body.textContent).not.toContain(GOOD_KEY);

    fireEvent.click(section.getByRole("button", { name: "Change" }));
    const dialog = within(await picker());
    const current = dialog.getByRole("radio", { name: "With an API key" });
    expect(current.getAttribute("aria-checked")).toBe("true");
    expect(current.textContent).toContain("In use");
    expect(dialog.getByRole("button", { name: "Close" })).toBeTruthy();
    expect(dialog.queryByRole("button", { name: /^Use / })).toBeNull();

    fireEvent.click(dialog.getByRole("radio", { name: "In your Claude app" }));
    expect(dialog.getByText(/Waiting for Claude to connect/)).toBeTruthy();
    expect(dialog.getByRole("button", { name: "Add to Claude Desktop" })).toBeTruthy();
    expect(dialog.getByRole("button", { name: "Cancel" })).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Use my Claude app" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "How should Rig's AI run?" })).toBeNull());
    expect(await section.findByText("Runs in your Claude app")).toBeTruthy();
    expect(localStorage.getItem("rig-ai-mode")).toBe("mcp");
  });

  it("adds Rig to Claude Desktop, and gives the lines to add it by hand or to Claude Code", async () => {
    localStorage.setItem("rig-ai-mode", "mcp");
    open({ connectMs: 60_000 });
    await screen.findByText(/Things to look at/i);
    await go("settings");
    const section = within(await screen.findByRole("region", { name: "AI" }));
    expect(section.getByText("Waiting for Claude to connect…")).toBeTruthy();
    fireEvent.click(section.getByRole("button", { name: "Add to Claude Desktop" }));
    expect(await section.findByText(/Added. Restart Claude Desktop/)).toBeTruthy();
    fireEvent.click(section.getByRole("button", { name: "Add to Claude Desktop" }));
    expect(await section.findByText(/Rig is already in Claude Desktop/)).toBeTruthy();

    // The lines for the settings file stay out of the way until they're asked for.
    expect(section.queryByLabelText("Claude Desktop settings")).toBeNull();
    fireEvent.click(section.getByRole("button", { name: "Add it by hand" }));
    expect(section.getByText(/open Settings, then Developer, then Edit Config/)).toBeTruthy();
    expect(section.getByLabelText("Claude Desktop settings").textContent).toContain('"mcpServers"');

    const which = within(section.getByRole("group", { name: "Which Claude app" }));
    fireEvent.click(which.getByRole("button", { name: "Claude Code" }));
    expect(await section.findByText('claude mcp add rig -- "C:\\Program Files\\Rig\\Rig.exe" --mcp')).toBeTruthy();
    expect(section.queryByRole("button", { name: "Add to Claude Desktop" })).toBeNull();

    const write = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText: write }, configurable: true });
    fireEvent.click(section.getByRole("button", { name: "Copy Claude Code command" }));
    await waitFor(() => expect(write).toHaveBeenCalledWith('claude mcp add rig -- "C:\\Program Files\\Rig\\Rig.exe" --mcp'));
    expect(await section.findByRole("button", { name: "Copied" })).toBeTruthy();
  });

  it("folds the steps away once Claude is connected, behind Add another Claude app", async () => {
    localStorage.setItem("rig-ai-mode", "mcp");
    open();
    await screen.findByText(/Things to look at/i);
    await go("chat");
    expect(await screen.findByText("Connected to Claude Desktop", {}, { timeout: 4000 })).toBeTruthy();
    await go("settings");
    const section = within(await screen.findByRole("region", { name: "AI" }));
    expect(section.getByText("Connected to Claude Desktop")).toBeTruthy();
    expect(section.queryByRole("button", { name: "Add to Claude Desktop" })).toBeNull();
    fireEvent.click(section.getByRole("button", { name: "Add another Claude app" }));
    expect(section.getByRole("button", { name: "Add to Claude Desktop" })).toBeTruthy();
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
