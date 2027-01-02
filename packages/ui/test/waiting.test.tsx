// Rig's questions while the person is somewhere else: on another page, in another program, or with their hands full.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DemoClient, demoDownloadCard } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
type Host = NonNullable<Parameters<typeof RigApp>[0]["host"]>;

const go = async (hash: string) => act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); });
const LONG = { timeout: 10_000 };

async function start(host?: Host, client = new DemoClient()) {
  render(<RigApp client={client} host={host} />);
  await screen.findByText(/Things to look at/i, {}, LONG);
  await go("chat");
  return { client, box: await screen.findByRole("textbox", { name: "Message" }) };
}
function ask(box: HTMLElement, q: string) {
  fireEvent.change(box, { target: { value: q } });
  fireEvent.keyDown(box, { key: "Enter" });
}
const corner = () => screen.queryByRole("complementary", { name: "Rig is waiting for you" });

beforeEach(() => { location.hash = ""; localStorage.clear(); DemoClient.pace = 0.05; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); DemoClient.pace = 1; });

it("brings Rig's question to another page, counts it on Ask, and carries on from there", async () => {
  const { box } = await start();
  ask(box, "Turn on night light");
  await screen.findByRole("region", { name: "Let Rig look at Settings?" }, LONG);
  // On Ask it's in the conversation, not twice.
  expect(corner()).toBeNull();
  await go("overview");
  const card = within(await waitFor(() => { const c = corner(); if (!c) throw new Error("no card"); return c; }));
  expect(card.getByText("Rig wants to use Settings.")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Ask, 1 question waiting for you" })).toBeTruthy();
  // Escape is for the page here: only the card's own button says no.
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(corner()).not.toBeNull();
  fireEvent.click(card.getByRole("button", { name: "Allow" }));
  const step = await screen.findByRole("region", { name: "Change a switch in Settings" }, LONG);
  expect(step.textContent).toMatch(/It goes fromOff to On/);
  expect(within(corner()!).getByText("Rig is using Settings.")).toBeTruthy();
  fireEvent.click(within(step).getByRole("button", { name: "Allow once" }));
  await waitFor(() => expect(corner()).toBeNull(), LONG);
  // The count goes, and once the answer is done Ask says so until they look.
  expect(await screen.findByRole("link", { name: "Ask, Rig answered" }, LONG)).toBeTruthy();
  await go("chat");
  expect(screen.getByRole("link", { name: "Ask" })).toBeTruthy();
  expect(await screen.findByText(/Switched "Night light" in Settings, Off to On/)).toBeTruthy();
}, 40_000);

it("comes into a sheet that's open, where it can be answered, and back to the corner when the sheet closes", async () => {
  const { box } = await start();
  ask(box, "Turn on night light");
  await screen.findByRole("region", { name: "Let Rig look at Settings?" }, LONG);
  await go("safety");
  fireEvent.click(await screen.findByRole("button", { name: /^Virus protection/ }, LONG));
  const sheet = await screen.findByRole("dialog");
  // Behind the sheet it took no press; in it, it does.
  expect(sheet.contains(corner())).toBe(true);
  expect(corner()!.closest("[inert]")).toBeNull();
  fireEvent.click(within(sheet).getByRole("button", { name: "Allow" }));
  expect(await within(sheet).findByRole("region", { name: "Change a switch in Settings" }, LONG)).toBeTruthy();
  fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(corner()).not.toBeNull();
}, 40_000);

// The box is last on the page: about 16 Shift+Tabs away for someone using the keyboard.
it("F6 goes to the question from anywhere on the page, and back to where they were", async () => {
  const { box } = await start();
  ask(box, "Turn on night light");
  await screen.findByRole("region", { name: "Let Rig look at Settings?" }, LONG);
  await go("changes");
  await waitFor(() => expect(corner()).not.toBeNull());
  expect(corner()!.querySelector(".sr-only[role='status']")!.textContent).toBe("Let Rig look at Settings? Press F6 to go to it.");
  const link = screen.getByRole("link", { name: "Tune" });
  link.focus();
  fireEvent.keyDown(link, { key: "F6" });
  expect(document.activeElement).toBe(corner());
  fireEvent.keyDown(corner()!, { key: "F6" });
  expect(document.activeElement).toBe(link);
}, 40_000);

it("Stop from another page stops Rig and the answer", async () => {
  const { box } = await start();
  ask(box, "Turn on night light");
  await screen.findByRole("region", { name: "Let Rig look at Settings?" }, LONG);
  await go("changes");
  fireEvent.click(await screen.findByRole("button", { name: "Stop using Settings" }));
  await waitFor(() => expect(corner()).toBeNull());
  await go("chat");
  expect((await screen.findByText(/You stopped this/)).textContent).toBeTruthy();
}, 40_000);

it("tells Windows once for each question, and holds one key to stop Rig only while it uses an app", async () => {
  const tell = vi.fn();
  let press = () => {};
  const off = vi.fn();
  const stopKey = vi.fn(async (p: () => void) => { press = p; return { keys: "Ctrl + Shift + Backspace", off }; });
  const { client, box } = await start({ tell, stopKey } as Host);
  expect(stopKey).not.toHaveBeenCalled();
  ask(box, "Turn on night light");
  await screen.findByRole("region", { name: "Let Rig look at Settings?" }, LONG);
  expect(tell.mock.calls).toEqual([[{ title: "Rig needs your answer", body: "Let Rig look at Settings?", waits: true }]]);
  await screen.findByText(/Ctrl \+ Shift \+ Backspace stops it\./);
  expect(off).not.toHaveBeenCalled();
  await act(async () => press());
  await waitFor(() => expect(client.computer.state()).toMatchObject({ prompts: [], driving: null, wants: null }));
  await waitFor(() => expect(off).toHaveBeenCalledTimes(1));
  expect(screen.queryByText(/Backspace stops it/)).toBeNull();
}, 40_000);

it("says a long answer couldn't be finished, not that it's ready", async () => {
  const tell = vi.fn();
  let fail = () => {}, done = () => {};
  class Slow extends DemoClient {
    override chat() { return new Promise<void>((ok, no) => { done = ok; fail = () => no(new Error("The line dropped.")); }); }
  }
  const { box } = await start({ tell } as Host, new Slow());
  const from = Date.now(), clock = vi.spyOn(Date, "now");
  const after30s = async (end: () => void) => { clock.mockReturnValue(from + 30_000); await act(async () => end()); clock.mockReturnValue(from); };
  clock.mockReturnValue(from);
  ask(box, "Why is it slow?");
  await screen.findByRole("button", { name: "Stop answering" });
  await after30s(() => fail());
  expect(tell.mock.calls).toEqual([[{ title: "Rig couldn't finish its answer", body: "Open Ask to try again." }]]);
  ask(await screen.findByRole("textbox", { name: "Message" }), "And now?");
  await screen.findByRole("button", { name: "Stop answering" });
  await after30s(() => done());
  expect(tell.mock.calls[1][0].title).toBe("Rig answered your question");
}, 40_000);

it("lets someone who said no by mistake be asked again", async () => {
  const { client, box } = await start();
  ask(box, "Turn on night light");
  await screen.findByRole("region", { name: "Let Rig look at Settings?" }, LONG);
  fireEvent.keyDown(document.body, { key: "Escape" });
  fireEvent.click(await screen.findByRole("button", { name: "Ask me again" }, LONG));
  const again = await screen.findByRole("region", { name: "Let Rig look at Settings?" });
  fireEvent.click(within(again).getByRole("button", { name: "Allow" }));
  await screen.findByText("Rig can look at Settings in this chat now.");
  fireEvent.click(await screen.findByRole("button", { name: "Go on" }, LONG));
  await screen.findByText("You can look at Settings now. Go on.");
  expect(client.computer.state().denied).toEqual([]);
}, 40_000);

it("a download says how far it is, and Cancel keeps nothing", async () => {
  DemoClient.pace = 0.4;
  const { box } = await start();
  ask(box, demoDownloadCard.ask);
  fireEvent.click(await screen.findByRole("button", { name: "Review" }, LONG));
  const apply = await screen.findByRole("button", { name: "Download" });
  await waitFor(() => expect((apply as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(apply);
  await waitFor(() => expect(screen.getByRole("progressbar", { name: "Download" }).getAttribute("aria-valuenow")).toBeTruthy(), LONG);
  expect(screen.getByText(/MB of 61\.8 MB/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await screen.findByText("Nothing was kept. Ask Rig again when you want it.", {}, LONG);
  expect(screen.getByText("Cancelled")).toBeTruthy();
  expect(screen.queryByText(/went wrong|didn't work|put back/i)).toBeNull();
}, 40_000);

it("a file dropped where nothing takes it doesn't open in place of Rig", async () => {
  await start();
  const drop = (type: string, types: string[]) => { const e = new Event(type, { bubbles: true, cancelable: true }); Object.assign(e, { dataTransfer: { types, dropEffect: "copy" } }); document.body.dispatchEvent(e); return e.defaultPrevented; };
  expect([drop("dragover", ["Files"]), drop("drop", ["Files"])]).toEqual([true, true]);
  // Words dragged into a box are left alone.
  expect(drop("dragover", ["text/plain"])).toBe(false);
}, 40_000);
