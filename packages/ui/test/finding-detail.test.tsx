// What Rig finds leads somewhere without an AI: Home's rows, its "more to look at" and an event in Problems open the sheet
// with ordered steps, each to what Rig already has; everyday words and pasted error codes in search do too.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PC } from "@rig/core";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const go = (hash: string) => act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); });
beforeEach(() => { location.hash = ""; localStorage.clear(); localStorage.setItem("rig.pc", "demo-atlas"); window.scrollTo = () => {}; });
afterEach(cleanup);

const rowOf = async (re: RegExp) => { await waitFor(() => expect([...document.querySelectorAll(".f-todo-row")].some((b) => re.test(b.textContent!))).toBe(true), { timeout: 5000 }); return [...document.querySelectorAll<HTMLElement>(".f-todo-row")].find((b) => re.test(b.textContent!))!; };

/** Presses a finding on Home: its row, or its line in the list behind "more to look at" when the tile has no room for it. */
const press = async (re: RegExp) => {
  await waitFor(() => expect(document.querySelector(".f-todo-row")).toBeTruthy(), { timeout: 5000 });
  const mine = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].find((b) => re.test(b.textContent!));
  if (!mine(".f-todo-row")) { fireEvent.click(document.querySelector(".f-todo .f-more button")!); await waitFor(() => expect(mine(".fd-all button")).toBeTruthy()); }
  fireEvent.click((mine(".f-todo-row") ?? mine(".fd-all button"))!);
};

/** The demo's PC with one more finding of its own. */
class With extends DemoClient {
  constructor(private more: NonNullable<PC["issues"]>) { super(); }
  watch(id: string, cb: (pc: PC) => void) { return super.watch(id, (pc) => cb({ ...pc, issues: [...this.more, ...(pc.issues ?? [])] })); }
}

describe("without admin rights", () => {
  const admin = { id: "needs-admin", severity: "info" as const, part: "cpu", title: "Rig can't read every temperature yet", body: "Restart Rig and choose Yes when Windows asks.", action: "How this works", go: "chat" as const };

  it("the sidebar's setup step says how to allow the readings, with no AI set up, and the processor's page says why it has none", async () => {
    render(<RigApp client={new With([admin])} />);
    fireEvent.click(await screen.findByRole("button", { name: "See how" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Rig can't read every temperature yet" }));
    expect(sheet.getAllByRole("listitem")[0].textContent).toMatch(/^Close Rig and open it again/);
    expect(location.hash).not.toBe("#chat");
    fireEvent.click(sheet.getByRole("button", { name: "Close" }));
    await go("pc/cpu");
    fireEvent.click(await screen.findByRole("button", { name: "See what to do" }));
    expect(await screen.findByRole("dialog", { name: "Rig can't read every temperature yet" })).toBeTruthy();
  }, 20_000);
});

describe("a finding on Home", () => {
  it("opens what to do, in order, with asking Rig second", async () => {
    render(<RigApp client={new DemoClient()} />);
    await press(/^Windows crashed/);
    const sheet = within(await screen.findByRole("dialog", { name: /^Windows crashed/ }));
    const steps = sheet.getAllByRole("listitem");
    expect(steps[0].textContent).toMatch(/^Go back to the driver before/);
    // One filled button, on the first thing to try.
    expect(document.querySelectorAll(".detail .btn.primary")).toHaveLength(1);
    expect(within(steps[0]).getByRole("button", { name: "See the graphics driver" }).className).toContain("primary");
    expect(sheet.getByRole("button", { name: "Ask Rig about it" })).toBeTruthy();
    fireEvent.click(within(steps[0]).getByRole("button", { name: "See the graphics driver" }));
    await waitFor(() => expect(location.hash).toMatch(/^#pc/));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /^Windows crashed/ })).toBeNull());
  }, 20_000);

  it("marks done from the sheet, and the list of all of them opens each", async () => {
    render(<RigApp client={new DemoClient()} />);
    await rowOf(/hotter/);
    const { openDetail } = await import("../src/components/DetailSheet");
    act(() => openDetail("finding", "all"));
    const list = within(await screen.findByRole("dialog", { name: "Things to look at" }));
    fireEvent.click(list.getByRole("button", { name: /^Windows crashed/ }));
    const sheet = within(await screen.findByRole("dialog", { name: /^Windows crashed/ }));
    expect(sheet.getByRole("button", { name: "All things to look at" })).toBeTruthy();
    fireEvent.click(sheet.getByRole("button", { name: "Mark done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect([...document.querySelectorAll(".f-todo-row")].some((b) => /^Windows crashed/.test(b.textContent!))).toBe(false);
  }, 20_000);

  it("makes the change it names on Rig's own card, inside the sheet", async () => {
    render(<RigApp client={new DemoClient({ stops: true })} />);
    fireEvent.click(await rowOf(/turned off without shutting down/));
    const sheet = within(await screen.findByRole("dialog", { name: /turned off without shutting down/ }));
    expect((await sheet.findAllByText("Set the graphics card's power limit back")).length).toBe(1);
    fireEvent.click(sheet.getByRole("button", { name: "Turn off fast startup…" }));
    expect(await sheet.findByText(/Turns off fast startup, so every shut down closes Windows fully\./, {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByRole("dialog", { name: /turned off without shutting down/ })).toBeTruthy();
  }, 20_000);

  it("never opens Ask by itself for a problem Rig has steps for", async () => {
    render(<RigApp client={new With([{ id: "whea-fatal", severity: "bad", title: "Hardware reported an error it couldn't correct", body: "x", action: "Ask why", go: "chat", ask: "Why?" }])} />);
    const row = await rowOf(/couldn't correct/);
    expect(row.textContent).toContain("See what to do");
    fireEvent.click(row);
    expect(within(await screen.findByRole("dialog")).getByText("Undo any overclock")).toBeTruthy();
    expect(location.hash).not.toContain("chat");
  }, 20_000);
});

describe("an event in Problems", () => {
  it("says what to try, beside asking", async () => {
    render(<RigApp client={new DemoClient()} />);
    await go("events");
    fireEvent.click((await screen.findAllByText("Discord.exe crashed", {}, { timeout: 5000 }))[0].closest("button")!);
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "See what to do" }));
    expect(await screen.findByText("Have its launcher check its files")).toBeTruthy();
    // One sheet at a time: the steps took the event's place.
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  }, 20_000);
});

describe("search", () => {
  const search = async (q: string) => {
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    const box = await screen.findByRole("textbox", { name: "Search" });
    fireEvent.change(box, { target: { value: q } });
    return () => [...document.querySelectorAll<HTMLElement>(".pal-item")];
  };
  it.each([["no sound", "There's no sound", "There's no sound"], ["my printer won't print", "The printer doesn't print", "A device doesn't work"], ["is my drive failing", "Is a drive failing?", "#pc"], ["games stutter", "Games stutter or run slowly", "A game stutters or won't start"], ["why does my pc overheat", "It gets too hot", "It gets hot"]])('finds "%s"', async (q, title, to) => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText("Things to look at", {}, { timeout: 5000 });
    const items = await search(q);
    await waitFor(() => expect(items()[0].textContent).toContain(title));
    fireEvent.click(items()[0]);
    // Its page, or the guided check that starts from it.
    if (to.startsWith("#")) await waitFor(() => expect(location.hash).toContain(to));
    else expect(await screen.findByRole("dialog", { name: to })).toBeTruthy();
  }, 20_000);
  it("opens what Rig already found about it, and reads a pasted code", async () => {
    render(<RigApp client={new DemoClient()} />);
    await rowOf(/hotter/);
    const items = await search("blue screen");
    await waitFor(() => expect(items()[0].textContent).toContain("Windows crashes"));
    fireEvent.click(items()[0]);
    expect(await screen.findByRole("dialog", { name: /^Windows crashed/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await search("Error 0x80070070");
    await waitFor(() => expect(document.querySelector(".pal-item")!.textContent).toContain("there isn't enough free space"));
    fireEvent.click(document.querySelector(".pal-item")!);
    const code = within(await screen.findByRole("dialog", { name: /^0x80070070/ }));
    expect(code.getByRole("button", { name: "Free up space" })).toBeTruthy();
  }, 20_000);
});
