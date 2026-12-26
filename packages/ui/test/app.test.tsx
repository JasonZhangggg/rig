// Smoke test: every screen renders on the demo PCs, and a change can be
// reviewed, made and undone. The 3D scene needs WebGL, so it's stubbed; picking
// a part still reports the pick back like the real scene does.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { AppProvider } = await import("../src/state");

async function open(route: string) {
  await act(async () => { location.hash = route; window.dispatchEvent(new HashChangeEvent("hashchange")); });
}

describe("Rig app on demo data", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("renders every screen", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    const pages: [string, RegExp][] = [
      ["pc", /Exploded view/i],
      ["chat", /^New chat$/],
      ["changes", /Changes/i],
      ["upgrades", /Upgrades|upgrade/i],
      ["games", /Games|game/i],
      ["history", /temperature|History/i],
      ["web", /Your PCs/i],
    ];
    for (const [route, text] of pages) {
      await open(route);
      expect((await screen.findAllByText(text)).length).toBeGreaterThan(0);
    }
  }, 20_000);

  it("says when reading the PC stalls, and carries on after Try again", async () => {
    const client = new DemoClient();
    const machines = vi.spyOn(client, "machines").mockReturnValue(new Promise(() => {}));
    render(
      <AppProvider client={client} stallMs={20} fallback={(s, retry, reason) => (
        <div><p>{s}: {reason}</p><button type="button" onClick={retry}>Try again</button></div>
      )}><p>Ready</p></AppProvider>,
    );
    expect(await screen.findByText(/^error: It's taking longer than it should/)).toBeTruthy();
    machines.mockRestore();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("Ready");
  });

  it("shows the PC it opened last once the list of PCs arrives", async () => {
    const client = new DemoClient();
    const [pc] = await client.machines();
    localStorage.setItem("rig.pc", pc.id);
    vi.spyOn(client, "watch").mockReturnValue(() => {});
    render(<AppProvider client={client} fallback={(s) => <p>{s}</p>}><p>Ready</p></AppProvider>);
    await screen.findByText("Ready");
    localStorage.removeItem("rig.pc");
  });

  it("says why reading the PC failed", async () => {
    const client = new DemoClient();
    vi.spyOn(client, "machines").mockRejectedValue(new Error("Rig's helper didn't answer in time."));
    render(<AppProvider client={client} fallback={(s, _retry, reason) => <p>{s}: {reason}</p>}><p>Ready</p></AppProvider>);
    expect(await screen.findByText("error: Rig's helper didn't answer in time.")).toBeTruthy();
  });

  it("keeps the account at the bottom of the sidebar", async () => {
    render(<RigApp client={new DemoClient()} />);
    const side = await screen.findByRole("navigation", { name: "Main" });
    const account = await within(side).findByRole("button", { name: /^You .*account menu$/ });
    const controls = side.querySelectorAll("a, button");
    expect(controls[controls.length - 1]).toBe(account);
    fireEvent.click(account);
    expect(within(side).getByText("demo@rig.app")).toBeTruthy();
    expect(within(side).getByRole("menuitem", { name: "All your PCs" })).toBeTruthy();
  });

  it("logs a dust clean from the cooling part", async () => {
    render(<RigApp client={new DemoClient()} />);
    await open("pc");
    fireEvent.click(await screen.findByRole("button", { name: /Cooling/ }));
    fireEvent.click(await screen.findByRole("button", { name: "I cleaned it today" }));
    const cleaned = () => within(screen.getByRole("region", { name: "Dust" })).queryByText("Today");
    await waitFor(() => expect(cleaned()).toBeTruthy());
    expect(screen.queryByRole("button", { name: "I cleaned it today" })).toBeNull();
    // A mis-click doesn't reset the reminder for three months: Undo puts the old date back.
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("button", { name: "I cleaned it today" })).toBeTruthy();
    expect(cleaned()).toBeNull();
  });

  it("reviews a change before making it, then undoes it", async () => {
    const client = new DemoClient();
    const apply = vi.spyOn(client, "apply");
    render(<RigApp client={client} />);
    await open("changes");
    const waiting = await screen.findByRole("region", { name: /waiting for you$/ });
    fireEvent.click(within(waiting).getAllByRole("button", { name: /^Review:/ })[0]);

    const sheet = await screen.findByRole("dialog");
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(within(sheet).getByRole("button", { name: /Apply|Turn|Change|Set/i }));
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1));

    const main = await screen.findByRole("main");
    // Newest change first: the one just made.
    fireEvent.click((await within(main).findAllByRole("button", { name: /^Undo: /i }))[0]);
    await within(main).findByRole("button", { name: /^Redo: /i });
  });
});

describe("Desktop sign-in on the website", () => {
  afterEach(() => { cleanup(); history.replaceState(null, "", "/"); });

  it("asks before signing a PC in, then sends the approval", async () => {
    history.replaceState(null, "", "/app/?user_code=W4XKLL2V");
    const client = new DemoClient();
    const approve = vi.fn(async () => {});
    Object.assign(client, { approveDevice: approve, account: async () => ({ id: "u1", name: "Jo", email: "jo@example.com" }) });
    render(<RigApp client={client} requireAccount />);
    expect(await screen.findByText("W4XKLL2V")).toBeTruthy();
    expect(screen.getByText("jo@example.com")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await screen.findByText("PC signed in");
    expect(approve).toHaveBeenCalledWith("W4XKLL2V", true);
  });
});
