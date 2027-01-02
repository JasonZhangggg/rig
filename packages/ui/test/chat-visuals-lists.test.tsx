// The lists Ask draws: what happened in order, what fills a drive, and a short table. Each shows its names and figures,
// and points at the one thing to look at.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EventsVisual, SpaceVisual, TableVisual, Visual } from "@rig/core";

vi.mock("../src/styles/index.css", () => ({}));
const { VisualCard } = await import("../src/pages/chat/visuals/VisualCard");

afterEach(() => cleanup());
const card = (visual: Visual) => { render(<VisualCard visual={visual} />); return screen.getByRole("figure"); };
const t = (iso: string) => new Date(iso).getTime();

describe("what happened", () => {
  const v: EventsVisual = {
    kind: "events", title: "Around the blue screen", note: "3 smaller entries are left out, like sleep, services and minor errors.",
    rows: [
      { t: t("2026-12-28T17:05"), title: "<img src=x> crashed", times: 3 }, { t: t("2026-12-28T18:30"), title: "Turned Game Mode on", says: "Changed with Rig" }, { t: t("2026-12-28T19:50"), title: "Windows crashed (blue screen)", lead: true },
    ],
  };

  it("lists each thing with its time, in order, and marks only the moment asked about", () => {
    const rows = within(card(v)).getAllByRole("listitem");
    expect(rows.map((r) => r.querySelector("time")!.textContent)).toEqual(["5:05 PM", "6:30 PM", "7:50 PM"]);
    within(rows[0]).getByText("3 times");
    within(rows[1]).getByText("Changed with Rig");
    expect(document.querySelectorAll(".viz-moment")).toHaveLength(1);
    expect(document.querySelector(".viz-moment")!.textContent).toBe("Windows crashed (blue screen)");
    screen.getByText(/3 smaller entries are left out/, { selector: ".viz-note" });
  });

  it("shows a name from Windows as text, whatever is in it", () => {
    const c = card(v);
    expect(c.querySelector("img")).toBeNull();
    within(c).getByText("<img src=x> crashed", { selector: "span" });
  });

  it("says the day too when they're from more than one", () => {
    const rows = within(card({ ...v, rows: [{ ...v.rows[0], t: t("2026-12-27T17:05") }, v.rows[2]] })).getAllByRole("listitem");
    expect(rows[0].querySelector("time")!.textContent).toBe("Dec 27 5:05 PM");
  });
});

describe("a drive's space", () => {
  const v: SpaceVisual = {
    kind: "space", title: "C: drive", sub: "Samsung 990 PRO 1 TB", total: 930, free: 300,
    parts: [{ name: "Your files", gb: 400, top: [{ name: "Videos", gb: 300 }, { name: "Downloads", gb: 60 }] }, { name: "Games", gb: 180, top: [{ name: "Starfield", gb: 125 }] }, { name: "Everything else", gb: 50 }],
  };
  const parts = (c: HTMLElement) => [...c.querySelectorAll(".viz-parts li")].map((l) => l.textContent);

  it("says what's free and lists the parts, with the largest one's biggest things named", () => {
    const c = card(v);
    expect(c.querySelector(".viz-free")!.textContent).toBe("300 GB free of 930 GB");
    expect(parts(c)).toEqual(["Your files400 GBVideos 300\u00a0GB, Downloads 60\u00a0GB", "Games180 GB", "Everything else50 GB"]);
    expect(c.querySelector(".viz-free .is-look")).toBeNull();
  });

  it("names another part's biggest things when it's pressed in the bar", () => {
    const c = card(v);
    fireEvent.click(within(c).getByRole("button", { name: "Games, 180 GB" }));
    expect(parts(c)).toEqual(["Your files400 GB", "Games180 GBStarfield 125\u00a0GB", "Everything else50 GB"]);
    expect(within(c).getByRole("button", { name: "Games, 180 GB" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("marks the free space on a nearly full drive, and draws one Rig hasn't looked through", () => {
    const c = card({ ...v, free: 30, parts: [{ name: "In use", gb: 900 }], note: "Rig hasn't looked through this drive yet." });
    expect(c.querySelector(".viz-free .is-look")!.textContent).toBe("30 GB");
    expect(parts(c)).toEqual(["In use900 GB"]);
    within(c).getByText("Rig hasn't looked through this drive yet.", { selector: ".viz-note" });
  });
});

describe("a table", () => {
  const v: TableVisual = {
    kind: "table", title: "Temperatures", head: ["Part", "Now", "Highest today", "Limit"], figures: [1, 2, 3], lead: 1,
    rows: [["Processor", "44°C", "61°C", "89°C"], ["Graphics card", "80°C", "84°C", "about 88°C"], ["Motherboard", "35°C", "", ""]],
  };

  it("has its headings, names and figures, with one row to look at first", () => {
    const table = within(card(v)).getByRole("table", { name: "Temperatures" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Part", "Now", "Highest today", "Limit"]);
    const rows = [...table.querySelectorAll("tbody tr")];
    expect([...rows[1].querySelectorAll("td")].map((c) => c.textContent)).toEqual(["80°C", "84°C", "about 88°C"]);
    expect(rows.map((r) => r.classList.contains("is-lead"))).toEqual([false, true, false]);
  });

  it("keeps what a narrow card has no room for under the name, a figure with its heading", () => {
    const names = [...card(v).querySelectorAll("tbody th small")].map((s) => s.textContent);
    expect(names).toEqual(["limit 89°C", "limit about 88°C"]);
    cleanup();
    const screens: TableVisual = { kind: "table", title: "Screens", head: ["Screen", "Resolution", "Runs at", "Can do"], figures: [2, 3], rows: [["LG", "2560 × 1440", "60 Hz", "165 Hz"]] };
    expect(card(screens).querySelector("tbody th small")!.textContent).toBe("2560 × 1440");
  });
});
