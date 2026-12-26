// Alerts in Things to look at, and the switches that turn each kind off on this device.
import { seedClassicHome } from "./classic-home";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { homeWithout } from "./home";
import { withAlerts, type Alert, type PC } from "@rig/core";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { NotificationSettings } = await import("../src/components/NotificationSettings");
const { setAlertKind } = await import("../src/state");

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

const full: Alert = { id: "drive-full:C:", kind: "drive-full", part: "ssd", severity: "warn", title: "Drive C: is nearly full", detail: "40 GB free of 1.9 TB.", since: hoursAgo(1), covers: ["vol-C:"] };
const hot: Alert = { id: "too-hot:gpu", kind: "too-hot", part: "gpu", severity: "bad", title: "Graphics card is staying at its 88°C limit", detail: "It's at 89°C.", since: hoursAgo(2), figure: { value: 89, unit: "°C", at: "now", than: { label: "limit", value: 88 } }, ask: "My graphics card has been at 89°C for a while. What should I do?" };

/** The demo, with these alerts and issues on every reading of the PC on screen. */
function demoWith(alerts: Alert[], issues?: (pc: PC) => PC["issues"]) {
  const client = new DemoClient();
  const watch = client.watch.bind(client);
  client.watch = (id, cb) => watch(id, (pc) => cb({ ...pc, alerts, issues: issues ? issues(pc) : pc.issues }));
  return client;
}

/** The demo with only these alerts, its summary counted the way the PC counts it. */
function demoCounting(alerts: Alert[]) {
  const client = new DemoClient();
  const watch = client.watch.bind(client);
  client.watch = (id, cb) => watch(id, (pc) => cb(withAlerts({ ...pc, alerts: undefined, issues: (pc.issues ?? []).filter((i) => i.severity === "ok") }, alerts)));
  return client;
}

const todo = async () => within((await screen.findByText("Things to look at")).closest("section")!);
const rows = async () => within((await todo()).getByRole("list")).getAllByRole("button").filter((b) => !b.getAttribute("aria-label")?.startsWith("Mark done")).map((b) => b.querySelector("b")!.textContent);

describe("alerts in Things to look at", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); seedClassicHome(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; });
  afterEach(() => cleanup());

  it("shows the demo desktop's graphics card running hotter than it used to", async () => {
    render(<RigApp client={new DemoClient()} />);
    const list = await todo();
    expect(await list.findByText("Graphics card runs hotter than it used to")).toBeTruthy();
    // The row says its title, the reading it's about and what to do.
    expect(list.getByText(/^\d+° in .+, usually \d+°$/)).toBeTruthy();
  });

  it("puts the most severe first and leaves out the issues an alert already covers", async () => {
    render(<RigApp client={demoWith([full, hot], (pc) => [
      { id: "vol-C:", severity: "warn", title: "Drive C: is almost full", body: "", action: "", go: "chat" },
      ...(pc.issues ?? []).filter((i) => i.severity !== "ok" && i.id !== "crashes"),
    ])} />);
    await (await todo()).findByText(hot.title);
    const titles = await rows();
    expect(titles.slice(0, 2)).toEqual([hot.title, full.title]);
    expect(titles).not.toContain("Drive C: is almost full");
  });

  it("takes the place of 'Nothing needs a look'", async () => {
    render(<RigApp client={demoWith([full], () => [{ id: "all-good", severity: "ok", title: "Nothing needs a look", body: "", action: "", go: "chat" }])} />);
    await (await todo()).findByText(full.title);
    expect(await rows()).toEqual([full.title]);
  });

  it("opens what's safe to clear, not the chat, when a drive is nearly full", { timeout: 15_000 }, async () => {
    render(<RigApp client={demoWith([full])} />);
    const row = await (await todo()).findByText(full.title);
    fireEvent.click(row);
    expect(await screen.findByRole("dialog", { name: "Clear leftovers" }, { timeout: 10_000 })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, hidden: true }).textContent).toBe("Storage");
    expect(screen.queryByText(/What can I safely remove/)).toBeNull();
  });

  it("says what to do about an alert when it's opened, and asks Rig from there", async () => {
    render(<RigApp client={demoWith([hot])} />);
    fireEvent.click(await (await todo()).findByText(hot.title));
    fireEvent.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: "Ask about it" }));
    expect(await screen.findByText(hot.ask!)).toBeTruthy();
  });

  it("shows an alert's temperatures in °F once picked, and asks in °F", async () => {
    localStorage.setItem("rig.tempUnit", "f");
    render(<RigApp client={demoWith([hot])} />);
    const list = await todo();
    expect(await list.findByText("Graphics card is staying at its 190°F limit")).toBeTruthy();
    expect(list.getByText("192° now, limit 190°")).toBeTruthy();
    expect(list.queryByText(/°C/)).toBeNull();
    fireEvent.click(list.getByText("Graphics card is staying at its 190°F limit"));
    fireEvent.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: "Ask about it" }));
    expect(await screen.findByText("My graphics card has been at 192°F for a while. What should I do?")).toBeTruthy();
  });

  it("counts only the kinds left on in Home's status line", async () => {
    homeWithout("todo");
    render(<RigApp client={demoCounting([full, hot])} />);
    const line = await waitFor(() => { const v = document.querySelector(".f-verdict"); expect(v).not.toBeNull(); return v!; });
    // A part at its limit leads, by name, so the line never says "running well" beside it.
    expect(line.textContent).toBe("Atlas needs a look. Graphics card is staying at its 88°C limit. One more thing needs a look.");
    await act(async () => { setAlertKind("too-hot", false); });
    await waitFor(() => expect(line.textContent).toMatch(/One thing needs a look\.$/));
    await act(async () => { setAlertKind("drive-full", false); });
    await waitFor(() => expect(line.textContent).toMatch(/Nothing needs a look\.$/));
  });

  it("hides a kind that was turned off on this device", async () => {
    render(<><RigApp client={demoWith([full, hot])} /><NotificationSettings /></>);
    await (await todo()).findByText(hot.title);
    const sw = screen.getByRole("switch", { name: /A part stays at its safe limit/ });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    await act(async () => { fireEvent.click(sw); });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect((await todo()).queryByText(hot.title)).toBeNull();
    expect((await todo()).getByText(full.title)).toBeTruthy();
    expect(JSON.parse(localStorage.getItem("rig.alerts.off")!)).toEqual(["too-hot"]);
  });
});

describe("NotificationSettings", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => cleanup());

  it("lists every kind, on until turned off, and remembers the choice", () => {
    const { unmount } = render(<NotificationSettings />);
    const switches = screen.getAllByRole("switch");
    expect(switches).toHaveLength(8);
    expect(switches.every((s) => s.getAttribute("aria-checked") === "true")).toBe(true);
    fireEvent.click(screen.getByRole("switch", { name: /A drive is nearly full/ }));
    unmount();
    render(<NotificationSettings />);
    expect(screen.getByRole("switch", { name: /A drive is nearly full/ }).getAttribute("aria-checked")).toBe("false");
  });

  it("turns everything back on when the saved choice is damaged", () => {
    localStorage.setItem("rig.alerts.off", "{not json");
    render(<NotificationSettings />);
    expect(screen.getAllByRole("switch").every((s) => s.getAttribute("aria-checked") === "true")).toBe(true);
  });
});
