// The Games page reads what was played from recorded history, opens a game
// for its sessions and notes, and says so plainly when nothing was played.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { withMeasured } from "./measured-games";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
// jsdom has no PointerEvent, so a pointer would carry no type; a mouse event with a pointer type stands in.
if (!("PointerEvent" in window)) {
  class PointerEvent extends MouseEvent {
    pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerType = init.pointerType ?? "mouse"; }
  }
  Object.assign(window, { PointerEvent });
}
const { noteText } = await import("../src/pages/games/words");
const { headroomWords, sortGames } = await import("../src/pages/games/Library");

async function openGames(client = new DemoClient()) {
  location.hash = "games";
  render(<RigApp client={client} />);
  return client;
}

describe("Games", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); });
  afterEach(() => cleanup());

  it("is on Performance's list, marked as the one open", async () => {
    await openGames();
    await screen.findByRole("list", { name: "Games" });
    const list = screen.getByRole("navigation", { name: "Performance" });
    expect([...list.querySelectorAll("[aria-current]")].map((a) => a.querySelector("b")!.textContent)).toEqual(["Games"]);
  });

  it("lists the week's games most played first and opens one", async () => {
    await openGames(withMeasured());
    const list = await screen.findByRole("list", { name: "Games" });
    const rows = within(list).getAllByRole("button");
    expect(rows.length).toBeGreaterThanOrEqual(2);
    const hours = rows.map((r) => Number(r.querySelector(".gm-hours .num")!.textContent!.replace(/[^\d.]/g, "")));
    expect([...hours].sort((a, b) => b - a)).toEqual(hours);
    expect(document.body.textContent).not.toMatch(/NaN|undefined/);

    fireEvent.click(screen.getByRole("button", { name: "Month" }));
    await screen.findByText("Games this month");
    const cyberpunk = within(await screen.findByRole("list", { name: "Games" })).getAllByRole("button").find((r) => r.textContent!.includes("Cyberpunk 2077"))!;
    expect(within(cyberpunk).getByText("settings to try")).toBeTruthy();
    fireEvent.click(cyberpunk);
    expect(await screen.findByRole("heading", { level: 1, name: "Cyberpunk 2077" })).toBeTruthy();
    expect(screen.getByText("What Rig noticed")).toBeTruthy();
    expect(screen.getByText(/hotter than your other games/)).toBeTruthy();
    expect(screen.getByRole("list", { name: "Sessions" })).toBeTruthy();
    expect(screen.getByText("Measured on this PC", { exact: false })).toBeTruthy();

    const page = location.hash;
    expect(page).toMatch(/^#games\/./);
    fireEvent.click(screen.getByRole("button", { name: "Ask about this game" }));
    await screen.findByRole("complementary", { name: "Ask" });
    expect(await screen.findByText(/How can I make Cyberpunk 2077 run better and cooler/)).toBeTruthy();
    expect(location.hash).toBe(page);
  });

  it("sorts the list by most played, hottest or most recent, and still opens a game", async () => {
    await openGames();
    const sort = await screen.findByRole("group", { name: "Sort games" });
    const peaks = () => within(screen.getByRole("list", { name: "Games" })).getAllByRole("button")
      .map((r) => Number(r.querySelector(".gm-temp .faint")!.textContent!.match(/Peak (\d+)/)![1]));
    expect(within(sort).getByRole("button", { name: "Most played" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(sort).getByRole("button", { name: "Hottest" }));
    expect(within(sort).getByRole("button", { name: "Hottest" }).getAttribute("aria-pressed")).toBe("true");
    expect([...peaks()].sort((a, b) => b - a)).toEqual(peaks());
    fireEvent.click(within(sort).getByRole("button", { name: "Recent" }));
    const first = within(screen.getByRole("list", { name: "Games" })).getAllByRole("button")[0];
    const name = first.querySelector(".gm-title b")!.textContent!;
    fireEvent.click(first);
    expect(await screen.findByRole("heading", { level: 1, name })).toBeTruthy();
  });

  it("orders recent games by when they were last played", () => {
    const g = (name: string, lastPlayed: number, peak: number | null, hours = 1) => ({ name, lastPlayed, peak, hours }) as Parameters<typeof sortGames>[0][number];
    const games = [g("A", 1, 70, 3), g("B", 3, null, 2), g("C", 2, 80, 1)];
    expect(sortGames(games, "played").map((x) => x.name)).toEqual(["A", "B", "C"]);
    expect(sortGames(games, "recent").map((x) => x.name)).toEqual(["B", "C", "A"]);
    expect(sortGames(games, "hot").map((x) => x.name)).toEqual(["C", "A", "B"]);
  });

  it("holds the chart's readout at the peak of the session picked", async () => {
    await openGames();
    const row = within(await screen.findByRole("list", { name: "Games" })).getAllByRole("button")[0];
    fireEvent.click(row);
    const sessions = await screen.findByRole("list", { name: "Sessions" });
    // The dashed line's key says what the limit means, in the words the part page uses.
    expect(within(screen.getByRole("region", { name: "Sessions chart" })).getByText("Limit")).toBeTruthy();
    const live = () => screen.getByRole("region", { name: "Sessions chart" }).querySelector("[aria-live]")!.textContent!;
    let charted = 0;
    for (const button of within(sessions).getAllByRole("button")) {
      fireEvent.click(button);
      expect(button.getAttribute("aria-pressed")).toBe("true");
      const peak = button.textContent!.match(/peak (\d+°C)/)![1];
      if (!screen.getByRole("region", { name: "Sessions chart" }).querySelector("svg.chart")) continue;
      expect(live()).toMatch(new RegExp(`Graphics card ${peak}`));
      charted++;
    }
    expect(charted).toBeGreaterThan(1);
  });

  it("shows each session as ten-minute squares and says the card gets hot sooner as dust builds up", async () => {
    await openGames();
    fireEvent.click(await screen.findByRole("button", { name: "Month" }));
    await screen.findByText("Games this month");
    fireEvent.click(within(await screen.findByRole("list", { name: "Games" })).getAllByRole("button").find((r) => r.textContent!.includes("Cyberpunk 2077"))!);
    const heat = await screen.findByRole("region", { name: "When it got hot" });
    // The head says how it went, under the game name; the card says what changed.
    expect(screen.getByRole("heading", { level: 1, name: "Cyberpunk 2077" }).parentElement!.textContent).toContain("Cyberpunk 2077 gets hot sooner");
    expect(within(heat).getByText("Getting worse")).toBeTruthy();
    expect(heat.textContent).toMatch(/now gets hot about \d+ minutes in\. (Two|Three|Four|Five) weeks earlier it (took about|stayed under)/);
    expect(heat.textContent).toMatch(/most likely cooling less well/);

    // One row per session, oldest first, each with its squares; the latest is the one on the chart.
    const rows = within(within(heat).getByRole("list", { name: "Sessions" })).getAllByRole("button");
    expect(rows.length).toBeGreaterThanOrEqual(4);
    expect(rows[rows.length - 1].getAttribute("aria-pressed")).toBe("true");
    const after = rows.map((r) => r.textContent!.match(/Hot after (?:(\d+) h)? ?(?:(\d+) min)?|Never hot/)!).map((m) => (m[0] === "Never hot" ? Infinity : Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)));
    expect(after[after.length - 1]).toBeLessThan(after[0]);
    for (const r of rows) expect(r.querySelectorAll(".hq").length).toBeGreaterThan(6);
    expect(rows[rows.length - 1].querySelector(".hq-hot")).toBeTruthy();
    expect(rows[rows.length - 1].querySelector(".hq")!.classList.contains("hq-hot")).toBe(false);

    // What to do comes from the readings, and asks Rig how.
    const todo = within(heat).getByRole("list", { name: "What to do" });
    expect(within(todo).getByText("Clean the dust filters")).toBeTruthy();
    const page = location.hash;
    expect(page).toMatch(/^#games\/./);
    fireEvent.click(within(todo).getByRole("button", { name: "How" }));
    await screen.findByRole("complementary", { name: "Ask" });
    expect(await screen.findByText(/Cyberpunk 2077 gets my graphics card hot sooner than it did/)).toBeTruthy();
    expect(location.hash).toBe(page);
  });

  it("reads a session's squares with the arrow keys, each with its ten minutes and its hottest", async () => {
    await openGames();
    fireEvent.click(within(await screen.findByRole("list", { name: "Games" })).getAllByRole("button").find((r) => r.textContent!.includes("Cyberpunk 2077"))!);
    const heat = await screen.findByRole("region", { name: "When it got hot" });
    const row = within(within(heat).getByRole("list", { name: "Sessions" })).getAllByRole("button").at(-1)!;
    const card = () => [...document.querySelectorAll(".tip")].map((c) => c.textContent!).find((c) => /\s–\s/.test(c) && /Hottest/.test(c));
    fireEvent.focus(row);
    fireEvent.keyDown(row, { key: "ArrowRight" });
    // The first square: the session's day, its first ten minutes as times, and how hot it got.
    expect(card()).toMatch(/^[A-Z][a-z]{2}, [A-Z][a-z]{2} \d+, \d+:\d\d\s–\s\d+:\d\d\s[AP]MHottest\d+°CFirst 10 min$/);
    fireEvent.keyDown(row, { key: "ArrowRight" });
    expect(card()).toMatch(/Hottest\d+°C10 min in$/);
    fireEvent.keyDown(row, { key: "End" });
    expect(card()).toMatch(/Hottest\d+°C(\d+ h )?(\d+ min )?in(, \d+°C (under|over) its limit|, at its limit)?$/);
    fireEvent.keyDown(row, { key: "Escape" });
    expect(card()).toBeUndefined();
  });

  it("shows a square's card on a finger's first tap, and the session on the second", async () => {
    await openGames();
    fireEvent.click(await screen.findByRole("button", { name: "Month" }));
    await screen.findByText("Games this month");
    fireEvent.click(within(await screen.findByRole("list", { name: "Games" })).getAllByRole("button").find((r) => r.textContent!.includes("Cyberpunk 2077"))!);
    const heat = await screen.findByRole("region", { name: "When it got hot" });
    const row = within(within(heat).getByRole("list", { name: "Sessions" })).getAllByRole("button")[0];
    const square = row.querySelectorAll(".hq")[2];
    const tap = () => { fireEvent.pointerDown(square, { pointerType: "touch" }); fireEvent.click(square); };
    tap();
    // The first tap reads the square, and leaves the chart on the session it was on.
    expect([...document.querySelectorAll(".tip")].map((c) => c.textContent).join()).toMatch(/Hottest\d+°C20 min in/);
    expect(row.getAttribute("aria-pressed")).toBe("false");
    tap();
    expect(row.getAttribute("aria-pressed")).toBe("true");
  });

  // Baldur's Gate 3 peaks just under hot, drawn in the darkest grey: "stayed cool" said otherwise.
  it("says the card stayed under hot, with no advice, for a game that ran warm but never hot", async () => {
    await openGames();
    fireEvent.click(await screen.findByRole("button", { name: "Month" }));
    await screen.findByText("Games this month");
    fireEvent.click(within(await screen.findByRole("list", { name: "Games" })).getAllByRole("button").find((r) => r.textContent!.includes("Baldur's Gate 3"))!);
    const heat = await screen.findByRole("region", { name: "When it got hot" });
    expect(screen.getByRole("heading", { level: 1, name: "Baldur's Gate 3" }).parentElement!.textContent).toContain("The graphics card stayed under 84°C");
    expect(within(heat).queryByText("Getting worse")).toBeNull();
    expect(within(heat).queryByRole("list", { name: "What to do" })).toBeNull();
    expect(within(heat).getByRole("list", { name: "Sessions" }).querySelector(".hq-hot")).toBeNull();
  });

  it("shows no tuning for games without measurements", async () => {
    const client = new DemoClient();
    client.games = async () => [];
    await openGames(client);
    await screen.findByRole("list", { name: "Games" });
    expect(screen.queryByText(/settings to try/i)).toBeNull();
  });

  it("marks a cool game with no limit chip, and its settings to try", async () => {
    const client = withMeasured();
    const start = Date.now() - 2 * 864e5;
    client.history = async () => Array.from({ length: 12 }, (_, i) => ({ t: start + i * 5 * 6e4, cpu: 55, gpu: 60, busy: true, game: "Cyberpunk 2077" }));
    await openGames(client);
    const first = within(await screen.findByRole("list", { name: "Games" })).getAllByRole("button")[0];
    expect(first.textContent).toMatch(/Cyberpunk 2077/);
    expect(within(first).queryByText(/^(Near|Over) the limit$/)).toBeNull();
    expect(within(first).getByText("settings to try")).toBeTruthy();
    fireEvent.click(first);
    expect(await screen.findByRole("heading", { level: 1, name: "Cyberpunk 2077" })).toBeTruthy();
    // Never warm, so it says cool.
    expect(screen.getByText("The graphics card stayed cool")).toBeTruthy();
  });

  it("flags the game that went over the limit in the list, with its figures when opened", async () => {
    const client = new DemoClient();
    const start = Date.now() - 2 * 864e5;
    const at = (i: number, gpu: number, game: string) => ({ t: start + i * 5 * 6e4, cpu: 55, gpu, busy: true, game });
    client.history = async () => [...Array.from({ length: 12 }, (_, i) => at(i, 60, "Quiet Game")), ...Array.from({ length: 12 }, (_, i) => at(100 + i, i === 6 ? 200 : 70, "Loud Game"))];
    await openGames(client);
    const loud = within(await screen.findByRole("list", { name: "Games" })).getAllByRole("button").find((r) => r.textContent!.includes("Loud Game"))!;
    expect(within(loud).getByText("Over the limit")).toBeTruthy();
    fireEvent.click(loud);
    expect(await screen.findByRole("heading", { level: 1, name: "Loud Game" })).toBeTruthy();
    // The page's sentence says how far over the limit it peaked; when sits among the key figures beside it.
    expect(document.querySelector(".gm-lede .lede")!.textContent).toMatch(/peaked at \d+°C, \d+° over the limit\.$/);
    expect(within(screen.getByLabelText("Key figures")).getByText("Hottest moment")).toBeTruthy();
    // The hottest moment is a time, with its day small under it, so the big figure fits on one line.
    const peak = within(screen.getByLabelText("Key figures")).getByText("Hottest moment").closest("div")!;
    expect(peak.querySelector(".n")!.textContent).toMatch(/^\d{1,2}:\d{2}/);
    expect(peak.querySelector(".fact-note")!.textContent).toMatch(/[A-Z][a-z]{2}, [A-Z][a-z]{2} \d+/);
  });

  it("reads the game's heat line from the keyboard: its hottest, its usual and its limit", async () => {
    await openGames();
    fireEvent.click(within(await screen.findByRole("list", { name: "Games" })).getAllByRole("button").find((r) => r.textContent!.includes("Cyberpunk 2077"))!);
    const line = await screen.findByRole("img", { name: /^Peaked at \d+°C/ });
    expect(line.getAttribute("tabindex")).toBe("0");
    // The session chart below holds its own card on the peak, so this one is the card that names the line's marks.
    const cards = () => [...document.querySelectorAll(".tip")].map((c) => c.textContent!).filter((c) => c.startsWith("Hottest"));
    expect(cards()).toEqual([]);
    fireEvent.focus(line);
    expect(cards()).toHaveLength(1);
    expect(cards()[0]).toMatch(/^Hottest\d+°CMost of the time\d+°CMade for up to90°C$/);
    fireEvent.blur(line);
    expect(cards()).toEqual([]);
  });

  it("shows each game's hours card on Tab, and what tuning changes on the frame rate bars", async () => {
    await openGames(withMeasured());
    const list = await screen.findByRole("list", { name: "Games" });
    const row = within(list).getAllByRole("button").find((r) => r.textContent!.includes("Cyberpunk 2077"))!;
    fireEvent.focus(row);
    expect(document.querySelector(".tip")!.textContent).toMatch(/^Cyberpunk 2077Of all play\d+%Longest session[\d.]+ h$/);
    fireEvent.blur(row);
    expect(document.querySelector(".tip")).toBeNull();
    fireEvent.click(row);
    const bars = await screen.findByRole("img", { name: /^Frame rate now \d+ fps, tuned \d+ fps$/ });
    expect(bars.getAttribute("tabindex")).toBe("0");
    fireEvent.focus(bars);
    expect([...document.querySelectorAll(".tip")].map((c) => c.textContent).some((c) => /^What tuning changesAverage\+\d+ fpsWorst moments\+\d+ fps$/.test(c!))).toBe(true);
  });

  it("says no games are recorded yet on a PC without history", async () => {
    const client = new DemoClient();
    client.history = async () => [];
    await openGames(client);
    expect(await screen.findByText("No games recorded yet")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show the month" })).toBeNull();
  });

  it("offers the month when nothing was played this week", async () => {
    const client = new DemoClient();
    const t = Date.now() - 36e5;
    client.history = async () => [{ t, cpu: 45, gpu: 38, busy: false, game: null }];
    await openGames(client);
    expect(await screen.findByText("No games this week")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show the month" })).toBeTruthy();
  });

  it("says the games couldn't be read, not that there are none, and tries again", async () => {
    const client = new DemoClient();
    const real = client.history.bind(client);
    let fail = true;
    client.history = async (...args) => { if (fail) throw new Error("offline"); return real(...args); };
    await openGames(client);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Rig couldn't read your games\. Offline\./);
    expect(screen.queryByText("No games recorded yet")).toBeNull();
    fail = false;
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("list", { name: "Games" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the latest session on the chart after switching a game to the month", async () => {
    await openGames();
    fireEvent.click(within(await screen.findByRole("list", { name: "Games" })).getAllByRole("button").find((r) => r.textContent!.includes("Cyberpunk 2077"))!);
    await screen.findByRole("heading", { level: 1, name: "Cyberpunk 2077" });
    fireEvent.click(screen.getByRole("button", { name: "Month" }));
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Sessions" })).getAllByRole("button").length).toBeGreaterThan(1));
    const rows = within(screen.getByRole("list", { name: "Sessions" })).getAllByRole("button");
    expect(rows[rows.length - 1].getAttribute("aria-pressed")).toBe("true");
    expect(rows[0].getAttribute("aria-pressed")).toBe("false");
  });

  it("says when a game's address isn't one Rig has seen, after looking through the month", async () => {
    location.hash = "games/no-such-game";
    // Rig opens on an address that's already there, so its change is over by then.
    await new Promise((r) => setTimeout(r, 20));
    render(<RigApp client={new DemoClient()} />);
    expect(await screen.findByText("Rig hasn't seen that game in the last 30 days.")).toBeTruthy();
    expect(screen.getByText("Games this month")).toBeTruthy();
    expect(location.hash).toBe("#games");
  });

  it("writes differences as differences in °F", () => {
    expect(noteText({ kind: "hotter", by: 13 }, "gpu", "f")).toBe("Runs 23°F hotter than your other games.");
    expect(noteText({ kind: "hotter", by: 13 }, "gpu")).toBe("Runs 13°C hotter than your other games.");
    expect(headroomWords(6, "f")).toBe("11° under the limit");
    expect(headroomWords(-3, "f")).toBe("5° over the limit");
  });

  it("shows the games in °F once picked", async () => {
    localStorage.setItem("rig.tempUnit", "f");
    await openGames();
    await screen.findByRole("list", { name: "Games" });
    await waitFor(() => expect(screen.getByRole("main").textContent).toMatch(/\d+°F/));
    expect(screen.getByRole("main").textContent).not.toMatch(/°C/);
  });
});
