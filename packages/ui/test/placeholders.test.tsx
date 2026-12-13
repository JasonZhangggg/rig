// A list's wait: grey rows in the real rows' places, so the page doesn't jump when they come. The words stay for a
// screen reader, the places come in only after a moment, and one soft light crosses them all, or none with less motion.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, render, screen } from "@testing-library/react";
import postcss from "postcss";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { computed } from "./cascade";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { Loading, useArrive } = await import("../src/components/Loading");

async function show(route: string, client: DemoClient) {
  location.hash = route;
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
}

const never = () => new Promise<never>(() => {});
/** The status a list's wait stands in, with its places. */
const wait = async (words: string) => (await screen.findByText(words)).closest<HTMLElement>("[role=status]")!;
const places = (status: HTMLElement) => status.querySelector<HTMLElement>("[aria-hidden=true]")!;

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => { cleanup(); document.documentElement.removeAttribute("data-motion"); vi.useRealTimers(); });

describe("a list's wait", () => {
  it("draws the rows asked for, hidden from a screen reader, which hears the words instead", () => {
    render(<Loading rows={3} shape="event">Reading the logs…</Loading>);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Reading the logs…");
    expect(screen.getByText("Reading the logs…").className).toBe("sr-only");
    const rows = places(status).querySelectorAll(".rows.timeline > .row.has-time");
    expect(rows).toHaveLength(3);
    // Each place has the real row's parts: a time, a title and a line under it.
    for (const r of rows) for (const part of [".row-time", ".row-title", ".row-meta"]) expect(r.querySelector(`${part} .ph-line`)).not.toBeNull();
  });

  it("shapes a game's place like a game's row and a manual's like a manual's", () => {
    const { rerender } = render(<Loading rows={4} shape="game">Loading your games…</Loading>);
    let rows = places(screen.getByRole("status")).querySelectorAll(".gm-list .gm-row");
    expect(rows).toHaveLength(4);
    expect(rows[0].querySelector(".ph-badge")).not.toBeNull();
    expect(rows[0].querySelector(".gm-hours .ph-bar")).not.toBeNull();
    expect(computed(rows[0], "min-height")).toBe("52px");
    rerender(<Loading rows={2} shape="manual">Loading manuals…</Loading>);
    rows = places(screen.getByRole("status")).querySelectorAll(".mt-list > .mn-row");
    expect(rows).toHaveLength(2);
    expect(rows[0].querySelector(".mn-row-acts .ph-btn")).not.toBeNull();
  });

  it("keeps a line's place one line of its text tall, so the rows don't change height when the words come", () => {
    render(<Loading rows={1} shape="event">Reading the logs…</Loading>);
    const line = places(screen.getByRole("status")).querySelector(".row-title .ph-line")!;
    expect(computed(line, "height")).toBe(".75em");
    expect(computed(line, "margin-block")).toBe("calc((1lh - .75em) / 2)");
  });

  it("comes in only after 150ms, like the words of any wait", () => {
    render(<Loading rows={2} shape="manual">Loading manuals…</Loading>);
    expect(computed(screen.getByRole("status"), "animation")).toBe("loading-in 200ms var(--ease-out) 150ms backwards");
  });

  it("sweeps one soft light across every place together, eased, reaching the far side at 60%, then resting", () => {
    render(<Loading rows={3} shape="event">Reading the logs…</Loading>);
    const all = [...places(screen.getByRole("status")).querySelectorAll(".ph")];
    expect(new Set(all.map((p) => computed(p, "animation")))).toEqual(new Set(["ph-sheen 1.6s var(--ease-out) infinite"]));
    // The band is fixed to the window, so each place shows the part of the same light that's over it.
    expect(computed(all[0], "background")).toMatch(/ fixed 100% 0 \/ 300% 100% no-repeat, var\(--surface-2\)$/);
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../src/styles/components.css"), "utf8");
    let frames = "";
    postcss.parse(css).walkAtRules("keyframes", (k) => { if (k.params === "ph-sheen") frames = k.toString().replace(/\s+/g, " "); });
    expect(frames).toContain("60%, 100% { background-position: 0 0; }");
  });

  it("holds still and plain grey with less motion asked for, from Windows or from Rig's own setting", () => {
    render(<Loading rows={1} shape="game">Loading your games…</Loading>);
    const badge = places(screen.getByRole("status")).querySelector(".ph-badge")!;
    expect(computed(badge, "animation", { width: 1440, reduce: true })).toBe("none");
    expect(computed(badge, "background", { width: 1440, reduce: true })).toBe("var(--surface-2)");
    document.documentElement.setAttribute("data-motion", "reduce");
    expect(computed(badge, "background")).toBe("var(--surface-2)");
    expect(computed(badge, "animation")).toBe("none");
  });

  it("fades the real rows in once a wait has shown, and not when they were there first or came before it showed", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const List = ({ loading }: { loading: boolean }) => <p data-testid="list" className={useArrive(loading)} />;
    const { rerender } = render(<List loading />);
    vi.setSystemTime(Date.now() + 400);
    rerender(<List loading={false} />);
    expect(screen.getByTestId("list").className).toBe("arrive");
    expect(computed(screen.getByTestId("list"), "animation")).toBe("loading-in 200ms var(--ease-out)");
    cleanup();
    const fast = render(<List loading />);
    vi.setSystemTime(Date.now() + 60);
    fast.rerender(<List loading={false} />);
    expect(screen.getByTestId("list").className).toBe("");
    cleanup();
    render(<List loading={false} />);
    expect(screen.getByTestId("list").className).toBe("");
  });
});

describe("the lists that wait this way", () => {
  it("Events holds the log's rows while Windows' log is read", async () => {
    const client = new DemoClient();
    client.events = never;
    await show("events", client);
    const status = await wait("Reading the logs…");
    expect(places(status).querySelectorAll(".row")).toHaveLength(5);
  });

  it("Games holds the games' rows while the games load", async () => {
    const client = new DemoClient();
    client.history = never;
    await show("games", client);
    const status = await wait("Loading your games…");
    expect(places(status).querySelectorAll(".gm-row")).toHaveLength(4);
  });

  it("Manuals holds the manuals' rows while they load", async () => {
    const client = new DemoClient();
    client.manuals = never;
    await show("manuals", client);
    const status = await wait("Loading manuals…");
    expect(places(status).querySelectorAll(".mn-row")).toHaveLength(3);
  });
});
