// Sources under an answer: one quiet line, each manual named once with its pages, and the readings, recordings, events
// and changes an answer cites, each opening its place in Rig.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fixSteps, manualLink, type Source } from "@rig/core";
import { DemoClient } from "@rig/core/demo";

const opened: string[] = [];
vi.mock("../src/manuals/viewerState", async (real) => ({ ...(await real<object>()), openManualLink: (url: string) => { opened.push(url); return true; } }));
vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));
const { Sources } = await import("../src/pages/chat/Sources");
const { RigApp } = await import("../src/App");

afterEach(() => { cleanup(); opened.length = 0; });

const page = (n: number): Source => ({ kind: "Manual", label: `H670M Pro RS manual, page ${n}`, url: manualLink("asrock-h670m", n) });

describe("Sources", () => {
  it("names a manual once and lists its pages in order, each opening that page", () => {
    const { container } = render(<Sources sources={[{ kind: "Your PC", label: "Atlas's readings" }, page(43), page(89), page(45), page(43)]} />);
    expect(container.textContent).toBe("SourcesAtlas's readings; H670M Pro RS manual, p. 43, 45, 89");
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["43", "45", "89"]);
    fireEvent.click(screen.getByRole("button", { name: "H670M Pro RS manual, page 89" }));
    expect(opened).toEqual([manualLink("asrock-h670m", 89)]);
  });

  it("keeps two manuals apart and web pages as links", () => {
    render(<Sources sources={[page(7), { kind: "Manual", label: "Case manual, p. 3", url: manualLink("case", 3) }, { kind: "Maker", label: "ASRock support", url: "https://www.asrock.com/support" }]} />);
    expect(screen.getByRole("button", { name: "H670M Pro RS manual, page 7" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Case manual, page 3" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "ASRock support" }).getAttribute("href")).toBe("https://www.asrock.com/support");
  });

  it("follows no address that isn't a web page or a place in Rig", () => {
    const { container } = render(<Sources sources={[{ kind: "Web", label: "Odd page", url: "javascript:alert(1)" }, { kind: "Web", label: "Not Rig's", url: "rig:somewhere/else" }]} />);
    expect(container.textContent).toBe("SourcesOdd page; Not Rig's");
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("Sources open their place in Rig", { timeout: 25000 }, () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; DemoClient.pace = 0; });

  async function ask(client: DemoClient, q: string) {
    render(<RigApp client={client} />);
    await screen.findByText(/Things to look at/i);
    await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const box = await screen.findByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: q } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeTruthy(), { timeout: 10000 });
    const all = document.querySelectorAll<HTMLElement>(".sources");
    return within(all[all.length - 1]);
  }
  const follow = async () => { await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); }); };

  it("a readings source opens Logs at its stretch", async () => {
    const sources = await ask(new DemoClient(), "Why were my fans loud last night?");
    fireEvent.click(sources.getByRole("button", { name: "Atlas's readings, 9:40 to 9:55 PM yesterday" }));
    expect(location.hash).toBe("#logs");
    await follow();
    const readings = await screen.findByRole("region", { name: "Readings" });
    expect(await within(readings).findByRole("heading", { name: /^Yesterday, 9:40\sPM to 9:55\sPM$/ })).toBeTruthy();
    expect(within(readings).getByText(/^Marked at 9:48\sPM$/)).toBeTruthy();
    // On the fans' own charts, with the marker drawn, and none of the span buttons pressed: it's a stretch of its own.
    expect(await within(readings).findByRole("button", { name: /^Whole / })).toBeTruthy();
    expect(within(readings).getByRole("button", { name: /^Show / }).textContent).toMatch(/Fans/);
    expect(within(within(readings).getByRole("group", { name: "How far back" })).getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true")).toEqual([]);
    expect(readings.querySelector(".ln-mark")).toBeTruthy();
  });

  it("an event source opens the event", async () => {
    const sources = await ask(new DemoClient(), "What did the recording find?");
    fireEvent.click(sources.getByRole("button", { name: /^The graphics driver stopped and recovered, / }));
    expect(location.hash).toBe("#events");
    await follow();
    const details = await screen.findAllByRole("button", { name: "Details: The graphics driver stopped and recovered" });
    // Of the two driver resets, the one the answer cited opens and lights up.
    const open = details.filter((b) => b.getAttribute("aria-expanded") === "true");
    expect(open).toHaveLength(1);
    const row = open[0].closest("li")!;
    expect(row.className).toContain("row-new");
    expect(within(row).getByText(/Logged by Display at .* as event 4101/)).toBeTruthy();
  });

  it("a recording source opens the recording", async () => {
    const sources = await ask(new DemoClient(), "What did the recording find?");
    fireEvent.click(sources.getByRole("button", { name: "Recording, 45 minutes" }));
    expect(location.hash).toBe("#recorded/demo-reset");
  });

  it("a change source opens the change", async () => {
    const client = new DemoClient();
    const [pc] = (await client.machines()).filter((p) => p.parts);
    await client.apply(pc.id, fixSteps([{ kind: "windows.gameMode", enabled: true }]), { by: "you", title: "Turn on Game Mode" });
    const sources = await ask(client, "What did Rig change?");
    fireEvent.click(sources.getByRole("button", { name: "Change: Turn on Game Mode" }));
    expect(location.hash).toBe("#changes");
    await follow();
    expect(await screen.findByRole("dialog", { name: "Turn on Game Mode" })).toBeTruthy();
    // Its row is lit, for when the sheet is closed.
    expect(screen.getByText("Turn on Game Mode", { selector: ".lr-row b" }).closest("li")!.className).toContain("row-new");
  });
});
