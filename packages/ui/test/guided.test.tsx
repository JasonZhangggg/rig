// "What's wrong?": from Home or search to one thing to try at a time. Rig's reads show as they come, "Did that help?"
// follows the person to the page a step leads to and is there after a restart, Yes has Rig watch, and Ask comes last.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); localStorage.setItem("rig.pc", "demo-atlas"); window.scrollTo = () => {}; DemoClient.pace = 0; });
afterEach(cleanup);
const LONG = { timeout: 10_000 };

const sheet = () => within(screen.getByRole("dialog"));
const press = async (name: string | RegExp) => fireEvent.click(await sheet().findByRole("button", { name }, LONG));
const title = () => sheet().getAllByRole("heading", { level: 3 })[0].textContent;
const tryName = () => sheet().getByRole("heading", { level: 4 }).textContent;
const open = async (client = new DemoClient()) => {
  const r = render(<RigApp client={client} />);
  fireEvent.click(await screen.findByRole("button", { name: "What's wrong?" }, LONG));
  await screen.findByRole("dialog", { name: "What's wrong?" });
  return { client, ...r };
};
const checked = () => sheet().findByText("Did that help?", {}, LONG);

describe("What's wrong?", () => {
  it("lists the twelve, asks at most two questions, and shows what each read found before one thing to try", async () => {
    let answer!: () => void;
    const client = new DemoClient({ netTrouble: "dns" }), real = client.checkNetwork.bind(client);
    client.checkNetwork = async (id) => { await new Promise<void>((r) => { answer = r; }); return real(id); };
    await open(client);
    expect(within(sheet().getByRole("list", { name: "Problems" })).getAllByRole("button")).toHaveLength(12);
    await press("No internet, or it's slow");
    expect(sheet().getByText("Question 1 of 2")).toBeTruthy();
    // One sheet all the way: it never slides in again between a question and the next.
    const one = screen.getByRole("dialog");
    await press("Yes, only this one has trouble");
    expect(sheet().getByText("Question 2 of 2")).toBeTruthy();
    await press("Nothing loads");
    // Every line is in its place while Rig reads.
    const list = sheet().getByRole("list", { name: "What Rig checked" });
    expect(within(list).getAllByRole("img", { name: "Checking" })).toHaveLength(6);
    await act(async () => answer());
    await within(list).findByRole("img", { name: "Points to something" }, LONG);
    await checked();
    expect(screen.getByRole("dialog")).toBe(one);
    expect(document.activeElement?.textContent).toBe("Website names don't get looked up");
    expect(sheet().getByText("Most likely")).toBeTruthy();
    expect(title()).toBe("Website names don't get looked up");
    expect(tryName()).toBe("Clear saved lookups");
    // One filled button, and the card opens right there.
    expect(document.querySelectorAll(".detail .btn.primary")).toHaveLength(1);
    await press("See what it does…");
    expect(await sheet().findByText(/like ipconfig \/flushdns/, {}, LONG)).toBeTruthy();
    fireEvent.click(sheet().getByRole("button", { name: "What Rig checked" }));
    expect(within(sheet().getByRole("list", { name: "What Rig checked" })).getByText(/^Failed/)).toBeTruthy();
  }, 40_000);

  it("goes to the next on No, remembers what was skipped, and hands Ask all of it at the end", async () => {
    const { client } = await open();
    let asked = "";
    const chat = client.chat.bind(client);
    client.chat = (id, history, on, signal) => { asked = history[history.length - 1].text; return chat(id, history, on, signal); };
    await press("It's loud");
    await press("A high whine or buzz");
    await waitFor(() => expect(sheet().getByText(/of \d to try$/)).toBeTruthy(), LONG);
    const first = tryName()!, n = Number(/of (\d)/.exec(sheet().getByText(/of \d to try$/).textContent!)![1]);
    fireEvent.click(sheet().getByRole("button", { name: "Skip it" }));
    const second = tryName()!;
    expect(second).not.toBe(first);
    for (let i = 1; i < n; i++) fireEvent.click(sheet().getByRole("button", { name: "No" }));
    expect(title()).toBe("That's everything Rig can check by itself");
    expect(sheet().getByRole("heading", { name: "What you skipped" }).parentElement!.textContent).toContain(first);
    expect(asked).toBe("");
    fireEvent.click(sheet().getByRole("button", { name: "Ask Rig about it" }));
    await waitFor(() => expect(asked).toMatch(/^Atlas: it's loud\. What does it sound like\? A high whine or buzz\./), LONG);
    const low = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
    expect(asked).toContain(low(second));
    expect(asked).toContain(`I haven't tried these: ${low(first)}.`);
  }, 40_000);

  it("follows a step to its page with the question, and is there after Rig was closed", async () => {
    const { unmount } = await open(new DemoClient({ stops: true }));
    await press(/^It turns off by itself/);
    await press("A game or heavy work");
    await press("No, only this");
    await checked();
    expect(tryName()).toBe("Set the graphics card's power limit back");
    await press("See the graphics card");
    await waitFor(() => expect(location.hash).toBe("#pc/gpu"));
    const bar = await screen.findByRole("region", { name: /^It turns off by itself:/ }, LONG);
    expect(within(bar).getByText("Did that help?")).toBeTruthy();
    unmount();
    render(<RigApp client={new DemoClient({ stops: true })} />);
    const again = await screen.findByRole("region", { name: /^It turns off by itself:/ }, LONG);
    fireEvent.click(within(again).getByRole("button", { name: "No" }));
    expect(tryName()).toBe("Check the power lead and the power supply");
    expect(sheet().getByText("2 of 6 to try")).toBeTruthy();
    expect(screen.queryByRole("region", { name: /^It turns off by itself:/ })).toBeNull();
    // Closed partway, it's offered again at the top of the list.
    fireEvent.click(sheet().getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await act(async () => { location.hash = "overview"; });
    fireEvent.click(await screen.findByRole("button", { name: "What's wrong?" }, LONG));
    await press(/^Carry on: it turns off by itself/);
    expect(tryName()).toBe("Check the power lead and the power supply");
  }, 60_000);

  it("keeps where the person was in one problem when they start another", async () => {
    await open();
    await press("It's loud");
    await press("A high whine or buzz");
    await checked();
    const loud = tryName();
    fireEvent.click(sheet().getByRole("button", { name: "All problems" }));
    await press(/^It gets hot/);
    await press("I'm not sure");
    await checked();
    const hot = tryName();
    fireEvent.click(sheet().getByRole("button", { name: "All problems" }));
    // Both are there to carry on with, the newest first.
    expect(within(sheet().getByRole("list", { name: "Still going" })).getAllByRole("button").map((b) => b.textContent)).toEqual([expect.stringMatching(/^Carry on: it gets hot/), expect.stringMatching(/^Carry on: it's loud/)]);
    await press(/^Carry on: it's loud/);
    expect(tryName()).toBe(loud);
    // Done with one, the other is still there.
    fireEvent.click(sheet().getByRole("button", { name: "Yes" }));
    fireEvent.click(sheet().getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(await screen.findByRole("button", { name: "What's wrong?" }, LONG));
    expect(within(await sheet().findByRole("list", { name: "Still going" }, LONG)).getAllByRole("button")).toHaveLength(1);
    await press(/^Carry on: it gets hot/);
    expect(tryName()).toBe(hot);
  }, 60_000);

  it("ends on Yes, and watches for it coming back where Windows' log can say", async () => {
    const { client } = await open(new DemoClient({ stops: true }));
    await press(/^It turns off by itself/);
    await press("It varies");
    await press("I don't know");
    await checked();
    fireEvent.click(sheet().getByRole("button", { name: "Yes" }));
    expect(title()).toBe("Good, that's sorted");
    expect(await sheet().findByText(/Rig watches for two weeks and tells you on \w+ \d+ whether it came back\./, {}, LONG)).toBeTruthy();
    const [w] = (await client.watches!("demo-atlas")).filter((x) => x.id.startsWith("w-guide-"));
    expect([w.what, w.mode]).toEqual(["shutdown", "check"]);
    fireEvent.click(sheet().getByRole("button", { name: "Don't watch" }));
    await waitFor(async () => expect((await client.watches!("demo-atlas")).find((x) => x.id === w.id)!.state).toBe("stopped"));
    fireEvent.click(sheet().getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(JSON.parse(localStorage.getItem("rig.guide")!)).toEqual({});
  }, 40_000);

  it("goes on without a read that failed, and says so", async () => {
    const client = new DemoClient();
    client.sleepWake = async () => { throw new Error("The helper didn't answer."); };
    await open(client);
    await press("It won't sleep, or wakes up");
    await press("It stays awake");
    await checked();
    expect(sheet().getByText(/^Nothing Rig checked looks wrong/)).toBeTruthy();
    fireEvent.click(sheet().getByRole("button", { name: "What Rig checked" }));
    expect(sheet().getByText("Couldn't read it")).toBeTruthy();
  }, 40_000);

  it("starts from search's everyday words with what they answer, and still opens what Rig already found", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i, {}, LONG);
    const search = async (q: string) => {
      fireEvent.keyDown(document, { key: "k", ctrlKey: true });
      const box = await screen.findByRole("textbox", { name: "Search" });
      fireEvent.change(box, { target: { value: q } });
      fireEvent.keyDown(box, { key: "Enter" });
    };
    await search("a game won't start");
    expect(await screen.findByRole("dialog", { name: "A game stutters or won't start" }, LONG)).toBeTruthy();
    await waitFor(() => expect(title()).toBe("Which game?"), LONG);
    fireEvent.click(sheet().getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await search("blue screen");
    expect(await screen.findByRole("dialog", { name: /^Windows crashed/ }, LONG)).toBeTruthy();
  }, 40_000);
});
