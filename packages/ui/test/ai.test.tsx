// Choosing how Rig's AI runs: the picker on first open, each way's live setup, Settings, Ask in Claude and the website.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { AiStatus } from "@rig/core";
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
    // What the AI is for, before how it runs.
    expect(dialog.getByText("Rig's AI answers questions about your PC and suggests fixes. It runs on your own Claude account, never on Rig's. Everything else works without it.")).toBeTruthy();
    // Three plain rows, the suggested one first and already picked, each saying where you ask and what it needs.
    const list = within(dialog.getByRole("radiogroup", { name: "Ways to run Rig's AI" }));
    expect(list.getAllByRole("radio").map((w) => w.textContent)).toEqual([
      "In your Claude appSuggested. Ask in the Claude app you already use. Needs a Claude plan.",
      expect.stringMatching(/^With Claude CodeAsk here in Rig\. Needs Claude Code on this PC and a Claude plan\./),
      "With an API keyAsk here in Rig. Anthropic bills you for what you use.",
    ]);
    expect(list.getAllByRole("radio").map((w) => w.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
    expect(dialog.getByRole("link", { name: "Get one at claude.ai" }).getAttribute("href")).toBe("https://claude.ai");
    expect(dialog.queryByRole("button", { name: /^Use / })).toBeNull();
    expect(dialog.queryByRole("region", { name: /^Set up/ })).toBeNull();
    // No "Step 1 of 2" over a list that has steps of its own: the numbered steps are the only count.
    expect(dialog.queryByText(/Step \d of/)).toBeNull();
    // The question is the heading, with no small word over it saying the same.
    expect(dialog.getByRole("heading", { name: "How should Rig's AI run?" }).previousElementSibling).toBeNull();
    expect(dialog.queryByText("Choose")).toBeNull();
    expect(dialog.getByRole("button", { name: "Continue" }).className).toContain("primary");

    // Continue takes the suggested way to its own setup, the second step, which says what it is.
    fireEvent.click(dialog.getByRole("button", { name: "Continue" }));
    expect(dialog.getByText("Set up")).toBeTruthy();
    expect(dialog.getByRole("heading", { name: "In your Claude app" })).toBeTruthy();
    expect(dialog.queryByRole("radiogroup")).toBeNull();
    expect(dialog.queryByRole("button", { name: "Continue" })).toBeNull();
    expect(dialog.getByText("Ask in Claude Desktop or Claude Code, and approve changes here in Rig.")).toBeTruthy();
    const setup = within(dialog.getByRole("region", { name: "Set up: In your Claude app" }));
    // Until Claude connects, adding Rig to it is the next step, so it's the dark button.
    expect(setup.getByRole("button", { name: "Add to Claude Desktop" }).className).toContain("primary");
    fireEvent.click(dialog.getByRole("button", { name: "Finish later" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "How should Rig's AI run?" })).toBeNull());
    expect(await screen.findByText(/Rig is waiting for your Claude app/)).toBeTruthy();
    first.unmount();

    open();
    await screen.findByText(/Things to look at/i);
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(screen.queryByRole("dialog", { name: "How should Rig's AI run?" })).toBeNull();
  });

  it("doesn't say the Claude app way runs before Claude has connected", async () => {
    open({ connectMs: 1e9 });
    const dialog = within(await picker());
    fireEvent.click(dialog.getByRole("button", { name: "Continue" }));
    const setup = within(dialog.getByRole("region", { name: "Set up: In your Claude app" }));
    expect(setup.getByRole("button", { name: "Add to Claude Desktop" }).className).toContain("primary");
    // Keeping it is quiet, and says so: no "Use my Claude app" while nothing is connected.
    expect(dialog.queryByRole("button", { name: "Use my Claude app" })).toBeNull();
    const keep = dialog.getByRole("button", { name: "Finish later" });
    expect(keep.className).not.toContain("primary");
    expect(dialog.queryByRole("button", { name: "Choose later" })).toBeNull();
    fireEvent.click(keep);
    expect(await screen.findByText("Saved. Rig is waiting for your Claude app. Add Rig to it in Settings, under AI.")).toBeTruthy();
    expect(screen.queryByText(/Rig's AI runs in your Claude app now/)).toBeNull();

    await go("settings/ai");
    expect(await screen.findByText("Waiting for your Claude app")).toBeTruthy();
    expect(screen.queryByText("Runs in your Claude app")).toBeNull();
  });

  it("stays shut on later starts once put off, and says where to set it up", async () => {
    const first = open();
    fireEvent.click(within(await picker()).getByRole("button", { name: "Choose later" }));
    expect(await screen.findByText("No problem. Set up Rig's AI any time in Settings, under AI.")).toBeTruthy();
    first.unmount();

    open();
    await screen.findByText(/Things to look at/i);
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(screen.queryByRole("dialog", { name: "How should Rig's AI run?" })).toBeNull();
    // Settings still sets it up.
    await go("settings/ai");
    fireEvent.click(await screen.findByRole("button", { name: "Set up Rig's AI" }));
    expect(await picker()).toBeTruthy();
  });

  it("opens the picked way's setup on Continue, and Back keeps the pick and says where the way stands", async () => {
    open();
    const dialog = within(await picker());
    fireEvent.click(dialog.getByRole("radio", { name: "With Claude Code" }));
    expect(dialog.queryByRole("region", { name: /^Set up/ })).toBeNull();
    fireEvent.click(dialog.getByRole("button", { name: "Continue" }));
    expect(await dialog.findByText("Not signed in yet")).toBeTruthy();
    // Setting up reads as numbered steps, with the sign-in line to copy when Rig can't open it.
    const steps = dialog.getAllByRole("listitem").map((li) => li.textContent ?? "");
    expect(steps[0]).toMatch(/^Installed, version/);
    expect(steps[1]).toMatch(/^2Not signed in yet/);
    expect(dialog.getByText("claude auth login")).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Back" }));
    const code = dialog.getByRole("radio", { name: "With Claude Code" });
    expect(code.getAttribute("aria-checked")).toBe("true");
    expect(code.textContent).toContain("Needs sign-in");
    expect(dialog.queryByRole("region", { name: /^Set up/ })).toBeNull();
  });

  it("moves between the ways with the arrow keys, and Continue opens the one picked", async () => {
    open();
    const dialog = within(await picker());
    const [mcp, code, key] = dialog.getAllByRole("radio");
    mcp.focus();
    fireEvent.keyDown(mcp, { key: "ArrowRight" });
    expect(code.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(code);

    fireEvent.keyDown(code, { key: "ArrowDown" });
    expect(key.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(dialog.getByRole("button", { name: "Continue" }));
    expect(dialog.getByRole("region", { name: "Set up: With an API key" })).toBeTruthy();
    expect(document.activeElement).toBe(dialog.getByRole("heading", { name: "With an API key" }));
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
    expect(within(fix).getByText(/Your question waits below/)).toBeTruthy();

    fireEvent.click(within(fix).getByRole("button", { name: "Choose how it runs" }));
    expect(await picker()).toBeTruthy();
  });

  it("sends the question when Rig couldn't check Claude Code, instead of holding it", async () => {
    const ai = createDemoAi(fast);
    await ai.host.setMode("claude-code");
    ai.ai.status = async () => ({ mode: "claude-code", state: "error", message: "Rig couldn't check Claude Code on this PC. It didn't answer within 20 seconds." });
    const client = new DemoClient();
    client.shelf.delay = 0;
    render(<RigApp client={client} host={{ ai }} />);
    await go("chat");
    const box = await screen.findByRole("textbox", { name: "Message" });
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    fireEvent.change(box, { target: { value: "Why is it loud?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(await screen.findByText("Why is it loud?", { selector: ".bubble" })).toBeTruthy();
    expect(screen.queryByText(/Your question waits below/)).toBeNull();
  });

  it("keeps the sign-in steps and the waiting question when one check can't tell, and sends it once signed in", async () => {
    const ai = createDemoAi(fast);
    await ai.host.setMode("claude-code");
    let now: AiStatus = { mode: "claude-code", state: "signed-out", version: "2.1.358" };
    ai.ai.status = async () => now;
    const client = new DemoClient();
    client.shelf.delay = 0;
    render(<RigApp client={client} host={{ ai }} />);
    await go("chat");
    expect(await screen.findByText("Not signed in yet")).toBeTruthy();
    const box = screen.getByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "Why is it loud?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(await screen.findByText(/Your question waits below/)).toBeTruthy();

    const check = async () => { await act(async () => { window.dispatchEvent(new Event("focus")); await new Promise((r) => setTimeout(r, 30)); }); };
    now = { mode: "claude-code", state: "error", message: "It didn't answer within 20 seconds." };
    await check();
    expect(screen.getByText("Not signed in yet")).toBeTruthy();
    expect(screen.queryByText("Why is it loud?", { selector: ".bubble" })).toBeNull();

    now = { mode: "claude-code", state: "ready", version: "2.1.358" };
    await check();
    expect(await screen.findByText("Why is it loud?", { selector: ".bubble" })).toBeTruthy();
  });

  it("sends a put-off question by itself once a way is set, and clears it from the box", async () => {
    open();
    fireEvent.click(within(await picker()).getByRole("button", { name: "Choose later" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await go("chat");
    const box = await screen.findByRole("textbox", { name: "Message" }) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Why is it loud?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(box.value).toBe("Why is it loud?"));

    fireEvent.click(within(screen.getByRole("region", { name: "Pick how Rig's AI runs, and Rig can answer" })).getByRole("button", { name: "Choose how it runs" }));
    const dialog = within(await picker());
    fireEvent.click(dialog.getByRole("radio", { name: "With an API key" }));
    fireEvent.click(dialog.getByRole("button", { name: "Continue" }));
    fireEvent.change(dialog.getByLabelText("Anthropic API key"), { target: { value: GOOD_KEY } });
    fireEvent.click(dialog.getByRole("button", { name: "Check key" }));
    fireEvent.click(await dialog.findByRole("button", { name: "Use my API key" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(await screen.findByText("Why is it loud?", { selector: ".bubble" })).toBeTruthy();
    await waitFor(() => expect((screen.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe(""));
    expect(screen.queryByText(/Your question waits/)).toBeNull();
  });

  it("in the web demo, Ask about it shows the question and the demo's answer before a way is picked", async () => {
    const client = new DemoClient();
    client.shelf.delay = 0;
    const pace = DemoClient.pace;
    DemoClient.pace = 0;
    onTestFinished(() => { DemoClient.pace = pace; });
    render(<RigApp client={client} host={{ ai: { ...createDemoAi(fast), answersItself: true } }} />);
    // The picker still opens first; the demo answers without a pick.
    fireEvent.click(within(await picker()).getByRole("button", { name: "Choose later" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // The row opens what to do about it, with asking Rig in its foot.
    fireEvent.click(await screen.findByRole("button", { name: /^Graphics card runs hotter than it used to/ }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: /^Graphics card runs hotter than it used to/ })).getByRole("button", { name: "Ask Rig about it" }));
    const question = await screen.findByText(/graphics card/i, { selector: ".bubble" });
    expect(question).toBeTruthy();
    await waitFor(() => expect(document.querySelector(".msg.claude")?.textContent).toMatch(/dust/i), { timeout: 8000 });
    expect(screen.queryByRole("region", { name: /Rig can answer/ })).toBeNull();
  }, 15000);

  it("checks an API key with Anthropic, says plainly when it doesn't work, and shows only its last four characters", async () => {
    open();
    const dialog = within(await picker());
    fireEvent.click(dialog.getByRole("radio", { name: "With an API key" }));
    fireEvent.click(dialog.getByRole("button", { name: "Continue" }));
    // Until a key works, the one thing to do is check one. Use my API key only shows once it can be used.
    const use = () => dialog.queryByRole("button", { name: "Use my API key" });
    expect(use()).toBeNull();
    expect(dialog.getAllByRole("listitem").map((li) => li.querySelector("b")?.firstChild?.textContent)).toEqual(["Make a key", "Paste it here"]);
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

    fireEvent.click(dialog.getByRole("button", { name: "Replace key…" }));
    await enter("sk-ant-offline-key-for-now-2222");
    expect(await dialog.findByText(/Rig couldn't reach Anthropic to check it/)).toBeTruthy();
    expect(dialog.getByRole("button", { name: "Check again" })).toBeTruthy();
    expect(use()).toBeNull();

    fireEvent.click(dialog.getByRole("button", { name: "Replace key…" }));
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
    fireEvent.click(await screen.findByRole("button", { name: "New chat" }));
    expect(await screen.findByRole("button", { name: "Answering with your API key" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: /Rig can answer/ })).toBeNull();
  });

  it("walks through Claude Code: installed, then signed in through Claude Code's own sign-in", async () => {
    open();
    const dialog = within(await picker());
    fireEvent.click(dialog.getByRole("radio", { name: "With Claude Code" }));
    fireEvent.click(dialog.getByRole("button", { name: "Continue" }));
    const setup = within(dialog.getByRole("region", { name: "Set up: With Claude Code" }));
    expect(await setup.findByText("Installed, version 2.1.0")).toBeTruthy();
    expect(setup.getByText(/Signing in happens in Claude Code itself. Rig never sees it./)).toBeTruthy();
    expect(setup.getByText(/Anthropic's terms don't say whether apps like Rig may run Claude Code for you/)).toBeTruthy();
    expect(dialog.queryByRole("button", { name: "Use Claude Code" })).toBeNull();

    fireEvent.click(setup.getByRole("button", { name: "Sign in to Claude Code" }));
    expect(await setup.findByText(/Finish signing in in the window that opened/)).toBeTruthy();
    expect(await setup.findByText("Signed in with your Claude subscription", {}, { timeout: 4000 })).toBeTruthy();
    expect(setup.queryByRole("button", { name: "Sign in to Claude Code" })).toBeNull();
    expect(setup.getByText(/Anthropic's terms don't say whether apps like Rig may run Claude Code for you/)).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Use Claude Code" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // The same line stays in Settings for as long as Claude Code is the way in use.
    await go("settings");
    const section = within(await screen.findByRole("region", { name: "AI" }));
    expect(section.getByText("Runs with Claude Code")).toBeTruthy();
    expect(await section.findByText("Signed in with your Claude subscription")).toBeTruthy();
    expect(section.getByText(/Anthropic's terms don't say whether apps like Rig may run Claude Code for you/)).toBeTruthy();
  });

  it("installs Claude Code with Anthropic's own installer, and says WSL and the Claude app don't count", async () => {
    open({ claudeCode: "missing" });
    const dialog = within(await picker());
    fireEvent.click(dialog.getByRole("radio", { name: "With Claude Code" }));
    fireEvent.click(dialog.getByRole("button", { name: "Continue" }));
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
    fireEvent.click(dialog.getByRole("button", { name: "Continue" }));
    const setup = within(dialog.getByRole("region", { name: "Set up: With Claude Code" }));
    fireEvent.click(await setup.findByRole("button", { name: "Point Rig at claude.exe…" }));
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
    fireEvent.click(setup.getByRole("button", { name: "Use a different file…" }));
    fireEvent.click(setup.getByRole("button", { name: "Let Rig find Claude Code again" }));
    expect(await setup.findByText("Not installed yet")).toBeTruthy();
  });

  it("on the website, opens on the API key and says where the other two run", async () => {
    open({ where: "web" });
    const dialog = within(await picker());
    const key = dialog.getByRole("radio", { name: "With an API key" });
    const mcp = dialog.getByRole("radio", { name: "In your Claude app" });
    const code = dialog.getByRole("radio", { name: "With Claude Code" });
    // The one way that works here comes first and is already picked; the others sit under where they do run.
    await waitFor(() => expect(key.getAttribute("aria-checked")).toBe("true"));
    expect(dialog.getAllByRole("radio")).toEqual([key, mcp, code]);
    expect(dialog.getAllByText("Only in the Rig app on your Windows PC")).toHaveLength(2);
    expect(disabled(mcp)).toBe(true);
    expect(disabled(code)).toBe(true);
    expect(disabled(key)).toBe(false);

    fireEvent.click(mcp);
    expect(mcp.getAttribute("aria-checked")).toBe("false");
    key.focus();
    fireEvent.keyDown(key, { key: "ArrowRight" });
    expect(document.activeElement).toBe(key);
    fireEvent.click(dialog.getByRole("button", { name: "Continue" }));
    expect(dialog.getByRole("region", { name: "Set up: With an API key" })).toBeTruthy();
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
    // Each Copy is named by the question it copies, so a screen reader can tell the four apart.
    const tries = within(screen.getByRole("region", { name: "Try asking Claude" }));
    expect(tries.getAllByRole("button", { name: /^Copy/ }).map((b) => b.getAttribute("aria-label"))).toEqual([
      "Copy question: Use Rig to check why Atlas is loud.",
      "Copy question: Use Rig to see whether Atlas can run Cyberpunk 2077.",
      "Copy question: Use Rig to find my motherboard's manual and show me where the fan headers are.",
      "Copy question: Use Rig to make Atlas start up faster.",
    ]);

    expect(await screen.findByText("Connected to Claude Desktop", {}, { timeout: 4000 })).toBeTruthy();
    const feed = within(screen.getByRole("region", { name: "What Claude did" }));
    expect(await feed.findByText("Looked at your temperatures, fans and startup apps", {}, { timeout: 4000 })).toBeTruthy();
    expect(await feed.findByText("Proposed a change: Show seconds on the taskbar clock", {}, { timeout: 4000 })).toBeTruthy();

    fireEvent.click(await feed.findByRole("button", { name: "Show what runs" }));
    const apply = feed.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    await waitFor(() => expect(apply.disabled).toBe(false));
    fireEvent.click(apply);
    expect((await feed.findByRole("region", { name: "After, it printed" }, { timeout: 4000 })).textContent).toBe("ShowSecondsInSystemClock : 1");
    await go("changes");
    expect(await screen.findByText("Changes a registry value")).toBeTruthy();
  });

  it("says how to add Rig while Claude hasn't connected, and puts that away once it has", async () => {
    localStorage.setItem("rig-ai-mode", "mcp");
    let connect!: () => void;
    open({ connectWhen: new Promise<void>((r) => { connect = r; }) });
    await screen.findByText(/Things to look at/i);
    await go("chat");
    expect(await screen.findByText("Waiting for Claude to connect…")).toBeTruthy();
    const add = within(screen.getByRole("region", { name: "Add Rig to your Claude app" }));
    expect(add.getByRole("button", { name: "Add to Claude Desktop" })).toBeTruthy();
    connect();
    expect(await screen.findByText("Connected to Claude Desktop")).toBeTruthy();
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
    // Enter runs Rig's own check for a loud PC, which needs no AI; the line under it asks.
    fireEvent.click(await screen.findByRole("button", { name: /^Ask Rig about "why is my pc loud"/ }));
    await go("chat");
    const held = within(await screen.findByRole("region", { name: "Ask Claude this" }));
    expect(held.getByText(/loud/i)).toBeTruthy();
    fireEvent.click(held.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("region", { name: "Ask Claude this" })).toBeNull();
  }, 15_000);
});

describe("Settings, AI", () => {
  it("says what isn't set up and what it's for when no way is picked yet", async () => {
    open();
    fireEvent.click(within(await picker()).getByRole("button", { name: "Choose later" }));
    await go("settings");
    const section = within(await screen.findByRole("region", { name: "AI" }));
    expect(section.getByText("Rig's AI isn't set up yet")).toBeTruthy();
    expect(section.getByText(/^It answers questions about your PC and suggests fixes\./)).toBeTruthy();
    fireEvent.click(section.getByRole("button", { name: "Set up Rig's AI" }));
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
    expect(await section.findByText("••••WXYZ")).toBeTruthy();
    expect(await section.findByText("It works")).toBeTruthy();
    expect(section.getByRole("button", { name: "Replace key…" })).toBeTruthy();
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
    fireEvent.click(dialog.getByRole("button", { name: "Continue" }));
    expect(dialog.getByText(/Waiting for Claude to connect/)).toBeTruthy();
    expect(dialog.getByRole("button", { name: "Add to Claude Desktop" })).toBeTruthy();
    expect(dialog.getByRole("button", { name: "Cancel" })).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Finish later" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "How should Rig's AI run?" })).toBeNull());
    // Waiting until Claude connects, then running in it.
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
    fireEvent.click(section.getByRole("button", { name: "Add it by hand…" }));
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
    fireEvent.click(section.getByRole("button", { name: "Add another Claude app…" }));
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
    expect(laptop.getByRole("button", { name: "Add a PDF you have…" })).toBeTruthy();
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
