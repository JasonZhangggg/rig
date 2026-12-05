// How a person moves through Rig: one next step that says what it does, a finding that lands in its own chat, and every
// finding saying what opening it does without needing a pointer.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
import { createDemoAi, DemoClient } from "@rig/core/demo";
import { classicDashboard } from "./classic-home";
import { serialize } from "../src/pages/overview/layout";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const list = () => within(screen.getByText("Things to look at").closest("section")!);
const head = () => within(document.querySelector(".f-head") as HTMLElement);
/** The 3D PC's card: the top finding, with Home's one filled button. */
const card = () => within(screen.getByRole("group", { name: "Picked from Things to look at" }));

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; DemoClient.pace = 0; });
afterEach(() => cleanup());

describe("Home's next step", () => {
  it("names what it does to the top finding, the same words as that finding's row", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText("Things to look at");
    const rows = list().getAllByRole("button").filter((b) => b.classList.contains("f-todo-row"));
    const first = rows[0].querySelector(".f-todo-act")!.textContent;
    expect(first).toBe("Ask about it");
    // The primary action is the card's, in the same words; the bar above doesn't repeat it, or say Review for a question.
    expect(card().getByRole("button", { name: "Ask about it" }).className).toContain("f-issue-go");
    expect(head().queryByRole("button", { name: "Ask about it" })).toBeNull();
    expect(head().queryByRole("button", { name: /^Review/ })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Ask about it" })).toHaveLength(1);
  });

  it("puts the action in the bar when Home has no 3D PC to carry it", async () => {
    const d = classicDashboard();
    localStorage.setItem("rig.dashboard.v1:demo", serialize({ ...d, widgets: d.widgets.map((w) => (w.kind === "model" ? { ...w, hidden: true } : w)), layouts: { lg: d.layouts.lg!.filter((c) => c.i !== "model") } }));
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText("Things to look at");
    expect(screen.queryByRole("group", { name: "Picked from Things to look at" })).toBeNull();
    expect(head().getByRole("button", { name: "Ask about it" }).className).toContain("primary");
  });

  it("keeps one filled button by the 3D PC: the card's stepper and the Slow or loud? check are plain", () => {
    const root = postcss.parse(readFileSync(join(__dirname, "../src/styles/pages/home.css"), "utf8"));
    const fill = (selector: string) => {
      let out = "";
      root.walkRules((r) => { if (r.selector === selector && r.parent?.type === "root") r.walkDecls(/^background(-color)?$/, (dl) => { out = dl.value; }); });
      return out;
    };
    for (const s of [".f-step button", ".f-check", ".f-check b", ".f-count b", ".f-pc-tools"]) expect(["", "transparent"], s).toContain(fill(s));
    expect(fill(".f-issue-go")).toBe("var(--primary)");
    // Plain, the stepper's chevrons still give a finger 44 px.
    let touch = "";
    root.walkAtRules("media", (m) => { if (m.params.includes("pointer: coarse")) m.walkRules(".f-step button", (r) => r.walkDecls("height", (dl) => { touch = dl.value; })); });
    expect(touch).toBe("44px");
  });

  it("shows every finding's action on its row without pointing at it", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText("Things to look at");
    const rows = list().getAllByRole("button").filter((b) => b.classList.contains("f-todo-row"));
    expect(rows.length).toBeGreaterThanOrEqual(3);
    for (const r of rows) expect(r.querySelector(".f-todo-act")?.textContent).toBeTruthy();
    expect(list().getByText("See startup apps")).toBeTruthy();
  });
});

describe("One verdict", () => {
  it("My PC says what Home says needs a look, never that nothing is running hot", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText("Things to look at");
    const top = list().getAllByRole("button").find((b) => b.classList.contains("f-todo-row") && /warn|bad/.test(b.className))!;
    const title = top.querySelector("b")!.textContent!;
    location.hash = "pc";
    const sub = await waitFor(() => { const p = document.querySelector(".pc-head .sub"); expect(p).toBeTruthy(); return p!; });
    expect(sub.textContent).not.toMatch(/Nothing is running hot/);
    expect(sub.textContent).toContain(title);
  });
});

describe("One fan number", () => {
  it("Logs' summary and Home's Fans card name the same fastest fan", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 26, 22, 0));
    try {
      render(<RigApp client={new DemoClient()} />);
      await screen.findByText("Things to look at");
      const card = await waitFor(() => { const c = document.querySelector(".bl-fans .pl-stat b, .bl-fans b"); expect(c).toBeTruthy(); return c!; });
      const home = Number(card.textContent!.replace(/[^\d]/g, ""));
      location.hash = "logs";
      fireEvent.click(await screen.findByRole("button", { name: "Now" }, { timeout: 5000 }));
      const row = await waitFor(() => {
        const r = [...document.querySelectorAll<HTMLElement>(".pbp-row, tr, li")].find((e) => /^Fans/.test(e.textContent ?? "") && /rpm/.test(e.textContent ?? ""));
        expect(r).toBeTruthy();
        return r!;
      }, { timeout: 5000 });
      const logs = Number(/([\d,]+)\s*rpm/.exec(row.textContent!)![1].replace(/,/g, ""));
      // Both are the graphics card's fans, the fastest in Atlas: within a reading's wobble, not a different fan.
      expect(Math.abs(home - logs)).toBeLessThan(150);
    } finally { vi.useRealTimers(); }
  });
});

describe("Changes", () => {
  it("names Undo for its change, reads Before and Now once applied, and shows an undone fix once, as Redo", async () => {
    location.hash = "changes";
    render(<RigApp client={new DemoClient()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Review: LG 27GP850 runs at 60 Hz but can do 165 Hz" }));
    fireEvent.click(await screen.findByRole("button", { name: "Apply" }));
    const undo = await screen.findByRole("button", { name: "Undo: Set LG 27GP850 to 165 Hz" }, { timeout: 3000 });
    const entry = undo.closest("li, .row") as HTMLElement;
    const head = [...entry.querySelectorAll("th")].map((t) => t.textContent);
    expect(head).toEqual(["Setting", "Before", "", "Now"]);
    // The waiting row is gone while it's applied.
    expect(screen.queryByRole("button", { name: /^Review: LG 27GP850/ })).toBeNull();

    fireEvent.click(undo);
    expect(await screen.findByRole("button", { name: "Redo: Set LG 27GP850 to 165 Hz" }, { timeout: 3000 })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Review: LG 27GP850/ })).toBeNull();
    expect(screen.queryByRole("region", { name: /^Waiting for review/ })).toBeNull();
  });
});

describe("Why was it loud last night", () => {
  it("Logs shows last night and asks Rig why from the fans chart", async () => {
    location.hash = "logs";
    render(<RigApp client={new DemoClient()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Last night" }, { timeout: 5000 }));
    expect(await screen.findByRole("heading", { name: "Last night" })).toBeTruthy();
    fireEvent.click(within(await screen.findByRole("group", { name: "Chart" }, { timeout: 5000 })).getByRole("button", { name: "Fans" }));
    fireEvent.click(await screen.findByRole("button", { name: "Ask why" }, { timeout: 5000 }));
    await waitFor(() => expect(location.hash).toBe("#chat"));
    expect(await screen.findByText("Why were my fans loud last night?")).toBeTruthy();
  });
});

describe("Focus follows", () => {
  it("lands on the AI picker's question when it opens", async () => {
    render(<RigApp client={new DemoClient()} host={{ ai: createDemoAi({ checkMs: 10, connectMs: 60, signInMs: 40 }) }} />);
    const dialog = await screen.findByRole("dialog", { name: "How should Rig's AI run?" });
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole("heading", { name: "How should Rig's AI run?" })));
  });

  it("moves to Review after Rig's suggestions are set in Startup apps", async () => {
    render(<RigApp client={new DemoClient()} />);
    fireEvent.click(await screen.findByRole("button", { name: /8 apps start with Windows/ }));
    const list = within(await screen.findByRole("dialog", { name: "Startup apps" }));
    fireEvent.click(list.getByRole("button", { name: "Turn off the 5 Rig suggests" }));
    await waitFor(() => expect(document.activeElement).toBe(list.getByRole("button", { name: "Review 5 changes" })));
  });

  it("goes to a part's name when it's picked, and stays in the box after Send", { timeout: 20000 }, async () => {
    location.hash = "pc";
    render(<RigApp client={new DemoClient()} />);
    const parts = await screen.findByRole("list", { name: "Parts" }, { timeout: 5000 });
    const gpu = within(parts).getByRole("button", { name: /NVIDIA GeForce RTX 4070 SUPER/ });
    gpu.focus();
    fireEvent.click(gpu);
    const head = await screen.findByRole("heading", { level: 1, name: "NVIDIA GeForce RTX 4070 SUPER" });
    await waitFor(() => expect(document.activeElement).toBe(head));

    location.hash = "chat";
    const box = await screen.findByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "Is 76° fine for my graphics card?" } });
    const send = screen.getByRole("button", { name: "Send" });
    send.focus();
    fireEvent.click(send);
    expect(document.activeElement).toBe(box);
  });
});

describe("Back", () => {
  it("goes from a part to the parts list, with the part in the address", { timeout: 20000 }, async () => {
    location.hash = "pc";
    render(<RigApp client={new DemoClient()} />);
    const parts = await screen.findByRole("list", { name: "Parts" }, { timeout: 5000 });
    fireEvent.click(within(parts).getByRole("button", { name: /NVIDIA GeForce RTX 4070 SUPER/ }));
    await screen.findByRole("heading", { level: 1, name: "NVIDIA GeForce RTX 4070 SUPER" });
    await waitFor(() => expect(location.hash).toBe("#pc/gpu"));
    history.back();
    await waitFor(() => expect(location.hash).toBe("#pc"));
    expect(await screen.findByRole("list", { name: "Parts" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Atlas" })).toBeTruthy();
  });
});

describe("Ctrl K", () => {
  it("shows only the filter tabs that have something, and none when nothing matches", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText("Things to look at");
    fireEvent.click(screen.getByRole("button", { name: /Search or ask/ }));
    const palette = within(screen.getByRole("dialog", { name: "Search" }));
    fireEvent.change(palette.getByRole("textbox", { name: "Search" }), { target: { value: "graphics" } });
    const tabs = palette.getAllByRole("tab");
    for (const t of tabs) expect(t.querySelector("span")!.textContent).not.toBe("0");
    fireEvent.change(palette.getByRole("textbox", { name: "Search" }), { target: { value: "qwxz" } });
    expect(palette.queryByRole("tablist")).toBeNull();
    expect(palette.getByText(/Ask Rig about "qwxz"/)).toBeTruthy();
  });
});

describe("A failure", () => {
  it("stays on screen until it's dismissed", async () => {
    const client = new DemoClient();
    location.hash = "changes";
    render(<RigApp client={client} />);
    const undo = await screen.findByRole("button", { name: /^Undo: / }, { timeout: 3000 });
    vi.spyOn(client, "undo").mockRejectedValue(new Error("The helper stopped."));
    vi.useFakeTimers();
    try {
      fireEvent.click(undo);
      await vi.advanceTimersByTimeAsync(100);
      const alert = screen.getByRole("alert");
      expect(alert.textContent).toMatch(/^Couldn't undo that, so nothing was changed\. The helper stopped\./);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(screen.getByRole("alert")).toBe(alert);
      fireEvent.click(within(alert).getByRole("button", { name: "Dismiss" }));
      expect(screen.queryByRole("alert")).toBeNull();
    } finally { vi.useRealTimers(); }
  });
});

describe("A fix from Home", () => {
  it("asks before in the present tense, then closes every sheet and ends on Done with Undo", async () => {
    render(<RigApp client={new DemoClient()} />);
    const row = await screen.findByRole("button", { name: /8 apps start with Windows/ });
    row.focus();
    fireEvent.click(row);
    const list = within(await screen.findByRole("dialog", { name: "Startup apps" }));
    fireEvent.click(list.getByRole("button", { name: "Turn off the 5 Rig suggests" }));
    fireEvent.click(list.getByRole("button", { name: "Review 5 changes" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Turn off 5 startup apps?" }));
    expect(screen.queryByRole("dialog", { name: /Turned/ })).toBeNull();
    fireEvent.click(sheet.getByRole("button", { name: "Apply" }));

    const status = await screen.findByText("Done: Turned off 5 startup apps.");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(within(status.closest(".toast") as HTMLElement).getByRole("button", { name: "Undo" })).toBeTruthy();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.closest(".f-todo")).toBeTruthy();
  });
});

describe("A finding's question", () => {
  it("starts its own chat, not the one that was open", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText("Things to look at");
    // An unrelated chat first.
    location.hash = "chat";
    const box = await screen.findByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "Why is my screen black after sleep?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("Why is my screen black after sleep?");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Rig is answering" })).toBeNull(), { timeout: 5000 });

    location.hash = "overview";
    await screen.findByText("Things to look at");
    fireEvent.click(card().getByRole("button", { name: "Ask about it" }));
    await waitFor(() => expect(location.hash).toBe("#chat"));
    const mine = await waitFor(() => {
      const q = [...document.querySelectorAll(".msg.you")].map((m) => m.textContent);
      expect(q.length).toBe(1);
      return q;
    });
    expect(mine[0]).not.toContain("screen black");
    expect(screen.queryByText("Why is my screen black after sleep?")).toBeNull();
  });
});

describe("Asking about an event in Logs", () => {
  it("starts its own chat, not the one that was open", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText("Things to look at");
    location.hash = "chat";
    const box = await screen.findByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "Why is my screen black after sleep?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("Why is my screen black after sleep?");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Rig is answering" })).toBeNull(), { timeout: 5000 });

    location.hash = "events";
    const ask = (await screen.findAllByRole("button", { name: /^Ask about this event: / }))[0];
    fireEvent.click(ask);
    await waitFor(() => expect(location.hash).toBe("#chat"));
    const mine = await waitFor(() => {
      const q = [...document.querySelectorAll(".msg.you")].map((m) => m.textContent);
      expect(q.length).toBe(1);
      return q;
    });
    expect(mine[0]).toMatch(/^Windows logged "/);
  });
});
