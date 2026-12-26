// A PC whose readings have stopped coming in says so where it otherwise says they're live: Home's verdict, the live
// widgets, My PC and a part's page. Nothing calls an old number "right now".
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { PC } from "@rig/core";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { homeWith } = await import("./home");

const since = new Date(Date.now() - 20 * 60_000);
const said = `Readings paused since ${since.toLocaleString(undefined, { ...(since.toDateString() === new Date().toDateString() ? {} : { weekday: "short" }), hour: "numeric", minute: "2-digit" })}`;
const stop = (pc: PC): PC => ({ ...pc, pausedSince: since.toISOString(), alerts: [], issues: (pc.issues ?? []).filter((i) => i.severity !== "bad") });
class Paused extends DemoClient {
  override watch(id: string, cb: (pc: PC) => void) { return super.watch(id, (pc) => cb(stop(pc))); }
}
const words = () => document.body.textContent!.replace(/\s+/g, " ");

describe("Readings that stopped", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("Home leads with since when, and its live list doesn't say Live or Right now", async () => {
    homeWith("pc");
    render(<RigApp client={new Paused()} />);
    await screen.findByRole("heading", { level: 1, name: /^Good / });
    await waitFor(() => expect(document.querySelector(".f-verdict")!.textContent).toMatch(new RegExp(`^${said}\\. `)));
    expect(await screen.findByRole("heading", { name: `${said}, so these are Atlas's last ones` })).toBeTruthy();
    expect(document.querySelector(".pbp-live")).toBeNull();
    expect(words()).not.toContain("Right now");
  });

  it("Home says it beside a problem that doesn't need the readings", async () => {
    class Failing extends DemoClient {
      override watch(id: string, cb: (pc: PC) => void) {
        return super.watch(id, (pc) => cb({ ...stop(pc), issues: [{ id: "disk-status-x", severity: "bad", title: "Windows says a drive is failing", body: "", action: "See upgrades", go: "upgrades" }] }));
      }
    }
    render(<RigApp client={new Failing()} />);
    await waitFor(() => expect(document.querySelector(".f-verdict")!.textContent).toBe(`Atlas needs a look. Windows says a drive is failing. ${said}.`));
  });

  it("My PC and a part's page say it too", async () => {
    location.hash = "#pc";
    render(<RigApp client={new Paused()} />);
    await waitFor(() => expect(document.querySelector(".pc-line")!.textContent).toContain(`${said}. `));
    expect(words()).not.toContain("right now");
    cleanup(); location.hash = "#pc/cpu";
    render(<RigApp client={new Paused()} />);
    await waitFor(() => expect(document.querySelector(".part-head")!.textContent).toContain(said));
    expect(screen.getByRole("region", { name: "At the last reading" }).textContent).toMatch(/^Clock now[\d.]+GHz.*Temperature\d+°C/);
    fireEvent.click(screen.getByRole("tab", { name: "Sensors" }));
    expect((await screen.findByRole("img", { name: /^At the last reading \d+°C\. Usually / })).textContent).toMatch(/^Last reading/);
  });

  it("Performance doesn't call them live", async () => {
    location.hash = "#logs";
    render(<RigApp client={new Paused()} />);
    fireEvent.click(await screen.findByRole("radio", { name: "Now" }));
    await waitFor(() => expect(words()).toContain(said), { timeout: 5000 });
    expect(words()).not.toMatch(/Live, (a reading every|waiting for)/);
  });
});
