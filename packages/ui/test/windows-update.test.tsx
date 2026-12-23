// Windows Update on the Safety tab: what's waiting with a tag for its kind, Install now on Rig's card with what came of
// each update, Pause for a few weeks with Undo, Hide, and Uninstall for the update that came right before trouble,
// which reads first and needs the word typed.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

async function openSafety(pc = "demo-atlas", client = new DemoClient()) {
  localStorage.setItem("rig.pc", pc);
  location.hash = "safety";
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  return client;
}

const section = async () => within((await screen.findByRole("heading", { level: 2, name: "Windows Update" }, { timeout: 4000 })).closest("section")!);
const waitingRows = async () => within(await screen.findByRole("list", { name: "Waiting updates" }, { timeout: 4000 })).getAllByRole("listitem");
const recentRows = async () => within(await screen.findByRole("list", { name: "Recent updates, newest first" }, { timeout: 4000 })).getAllByRole("listitem");

/** Opens Show what runs, waits for Apply to wake up, and presses it. */
async function apply(where: ReturnType<typeof within>) {
  fireEvent.click(await where.findByRole("button", { name: "Show what runs" }, { timeout: 4000 }));
  const go = where.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
  await waitFor(() => expect(go.disabled).toBe(false));
  fireEvent.click(go);
}

let pace = 1;
beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; pace = DemoClient.pace; DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = pace; });

/** An hour as this clock writes it. */
const clock = (h: number) => new Date(2026, 0, 1, h).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }).replace(/\s/g, " ");

describe("Windows Update on the Safety tab", () => {
  it("says how many wait and need a restart, tags each by kind, and ticks the security update and the fix to begin with", async () => {
    await openSafety();
    const s = await section();
    expect(s.getByText("3 updates waiting, 1 needs a restart").className).toBe("chip quiet");
    // An update installed yesterday waits for a restart, and Windows does it outside the active hours.
    expect(s.getByText(/^Restart to finish$/)).toBeTruthy();
    expect(s.getByText((_, el) => el?.tagName === "SPAN" && el.textContent!.replace(/\s/g, " ").endsWith(`after ${clock(17)} and before ${clock(8)}, or restart when it suits you.`))).toBeTruthy();
    const rows = await waitingRows();
    expect(rows.map((r) => r.querySelector(".wu-title")?.textContent)).toEqual(["2026-12 Cumulative Update", "2026-12 Cumulative Update for .NET Framework 3.5 and 4.8.1", "Realtek Semiconductor Corp. - MEDIA - 6.0.9739.1"]);
    expect(rows.map((r) => r.querySelector(".wu-tag")?.textContent)).toEqual(["Security", "Fix", "Driver"]);
    expect(rows[0].querySelector(".wu-title")?.getAttribute("title")).toContain("(KB5050575)");
    expect(within(rows[0]).getByText("672 MB")).toBeTruthy();
    expect(within(rows[0]).getByText("Restart")).toBeTruthy();
    expect(rows.map((r) => (r.querySelector("input[type=checkbox]") as HTMLInputElement).checked)).toEqual([true, true, false]);
    const install = s.getByRole("button", { name: "Install 2 updates…" });
    expect(install.className).toContain("primary");
    // Ticking the driver too adds it.
    fireEvent.click(within(rows[2]).getByRole("checkbox", { name: "Install Realtek Semiconductor Corp. - MEDIA - 6.0.9739.1" }));
    expect(s.getByRole("button", { name: "Install 3 updates…" })).toBeTruthy();
  }, 20_000);

  it("installs the ticked updates on Rig's card, then says what came of each and which can be uninstalled", async () => {
    const client = await openSafety();
    const before = (await client.changes("demo-atlas")).length;
    const s = await section();
    fireEvent.click(s.getByRole("button", { name: "Install 2 updates…" }));
    expect(s.getByRole("button", { name: "Close" }).getAttribute("aria-expanded")).toBe("true");
    const region = await screen.findByRole("region", { name: "Installs 2 Windows updates" }, { timeout: 4000 });
    const card = within(region);
    // Each update's state now and after, as the helper read it.
    await waitFor(() => expect([...region.querySelectorAll(".cc-edit")].map((e) => e.textContent)).toEqual(["KB5050575:Waiting→ changed to Installed", "KB5050187:Downloaded→ changed to Installed"]));
    expect(card.getByText(/^Not in one step\. Afterwards, an update with a KB number can be uninstalled from Recent updates\./)).toBeTruthy();
    expect(card.getByText(/after Rig makes a restore point\. Rig never restarts your PC\./)).toBeTruthy();
    // Reading first changed nothing.
    expect(await client.changes("demo-atlas")).toHaveLength(before);
    await apply(card);
    // The card shows what happened in place of its buttons.
    const list = await s.findByRole("list", { name: "Each update" }, { timeout: 4000 });
    const after = within(list.closest("section.step-card") as HTMLElement);
    const done = within(list);
    expect(done.getAllByRole("listitem").map((l) => l.textContent)).toEqual([
      "KB5050575 installed, restart to finish · can be uninstalled from Recent updates",
      "KB5050187 installed · can be uninstalled from Recent updates",
    ]);
    expect(after.getByText(/^Restart to finish\. Rig won't restart your PC/)).toBeTruthy();
    expect(after.queryByRole("button", { name: "Undo" })).toBeNull();
    // The list reads again: the driver is left, and both join the recent updates.
    await waitFor(() => expect(s.getByText("1 update waiting").className).toBe("chip quiet"));
    expect((await recentRows()).slice(0, 2).map((r) => within(r).getByText(/^KB\d+$/).textContent)).toEqual(["KB5050575", "KB5050187"]);
    const made = await client.changes("demo-atlas");
    expect(made[0]).toMatchObject({ title: "Installed 2 Windows updates", by: "you", status: "applied", why: "You chose to install Windows updates from the Safety tab." });
  }, 20_000);

  it("pauses for the weeks picked, shows until when, and Undo puts it back", async () => {
    await openSafety();
    const s = await section();
    fireEvent.click(within(s.getByRole("group", { name: "Pause for" })).getByRole("button", { name: "2" }));
    expect(s.getByText("weeks")).toBeTruthy();
    fireEvent.click(s.getByRole("button", { name: "Pause…" }));
    const region = await screen.findByRole("region", { name: "Pauses Windows updates for 2 weeks" }, { timeout: 4000 });
    const card = within(region);
    await waitFor(() => expect(region.querySelector(".cc-edit")?.textContent).toMatch(/^Windows Update:Not paused→ changed to Paused to [A-Z][a-z]{2} \d{1,2}$/));
    expect(card.getByText("Yes. Undo puts the pause back as it was.")).toBeTruthy();
    await apply(card);
    expect(await s.findByText(/^Paused until [A-Z][a-z]{2} \d{1,2}\.$/, {}, { timeout: 4000 })).toBeTruthy();
    expect(s.getByText(/^Paused until [A-Z][a-z]{2} \d{1,2}: 3 updates waiting, 1 needs a restart$/).className).toBe("chip warn");
    fireEvent.click(await within(await screen.findByRole("region", { name: "Pauses Windows updates for 2 weeks" })).findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(s.queryByText(/^Paused until [A-Z][a-z]{2} \d{1,2}\.$/)).toBeNull());
    expect(s.getByText("3 updates waiting, 1 needs a restart")).toBeTruthy();
  }, 20_000);

  it("hides an update so Windows stops offering it, and keeps it under Hidden with Show again", async () => {
    await openSafety();
    const s = await section();
    const driver = (await waitingRows())[2];
    fireEvent.click(within(driver).getByRole("button", { name: "Hide Realtek Semiconductor Corp. - MEDIA - 6.0.9739.1" }));
    const region = await screen.findByRole("region", { name: "Hides a Windows update" }, { timeout: 4000 });
    await waitFor(() => expect(region.querySelector(".cc-edit")?.textContent).toBe("Realtek Semiconductor Corp. - MEDIA - 6.0.9739.1:Waiting→ changed to Hidden"));
    await apply(within(region));
    await waitFor(() => expect(s.getByText("2 updates waiting, 1 needs a restart")).toBeTruthy());
    fireEvent.click(s.getByRole("button", { name: "Hidden: 1" }));
    const hidden = within(s.getByRole("list", { name: "Hidden updates" }));
    expect(hidden.getByRole("button", { name: "Show again Realtek Semiconductor Corp. - MEDIA - 6.0.9739.1" })).toBeTruthy();
  }, 20_000);

  it("marks the update that came right before trouble, on the strip and its row, and uninstalls it only on the red card", async () => {
    const client = await openSafety();
    const s = await section();
    const strip = s.getByRole("figure");
    expect(strip.getAttribute("aria-label")).toMatch(/^The last 30 days: 6 updates and \d+ crashes or sudden stops$/);
    expect(strip.querySelectorAll(".wu-crash").length).toBeGreaterThan(0);
    expect(strip.querySelectorAll(".wu-tickmark[data-trouble]")).toHaveLength(1);
    expect(strip.querySelectorAll(".wu-band")).toHaveLength(1);
    const rows = await recentRows();
    const nov = rows.find((r) => r.textContent?.includes("KB5046617"))!;
    expect(within(nov).getByText("Before trouble").className).toBe("chip warn");
    expect(within(nov).getByText("1 sudden shutdown since this update, none in the week before.")).toBeTruthy();
    // Only the one row is marked, and Defender's definitions or the removal tool are never offered for uninstalling.
    expect(rows.filter((r) => within(r).queryByText("Before trouble"))).toHaveLength(1);
    const defender = rows.find((r) => r.textContent?.includes("KB2267602"))!;
    expect(within(defender).queryByRole("button", { name: /Uninstall/ })).toBeNull();
    const failed = rows.find((r) => r.textContent?.includes("KB5046740"))!;
    expect(within(failed).getByText("Failed").className).toBe("chip bad");

    fireEvent.click(within(nov).getByRole("button", { name: "Uninstall KB5046617" }));
    const why = within(await screen.findByRole("region", { name: "Why uninstall KB5046617" }));
    expect(why.getByText(/^The trouble above came after it, which doesn't prove it caused it\./)).toBeTruthy();
    const region = await screen.findByRole("region", { name: "Uninstalls update KB5046617" }, { timeout: 4000 });
    const card = within(region);
    expect(await card.findByText("This uninstalls a Windows update, and Rig can't put it back.", {}, { timeout: 4000 })).toBeTruthy();
    const before = (await client.changes("demo-atlas")).length;
    // The red card waits for the word.
    const go = await card.findByRole("button", { name: "Apply" }, { timeout: 4000 }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(card.getByRole("textbox"), { target: { value: "uninstall" } });
    await waitFor(() => expect(go.disabled).toBe(false));
    expect(await client.changes("demo-atlas")).toHaveLength(before);
    fireEvent.click(go);
    const said = await s.findByText("Windows removed KB5046617. Restart to finish: Rig won't restart your PC.", {}, { timeout: 4000 });
    const after = within(said.closest("section.step-card") as HTMLElement);
    expect(after.queryByRole("button", { name: "Undo" })).toBeNull();
    // Windows' history still lists the install, now marked, and it isn't offered again.
    await waitFor(() => expect(within(nov).getByText("Uninstalled, restart to finish")).toBeTruthy());
    expect((await client.changes("demo-atlas"))[0]).toMatchObject({ title: "Uninstalled update KB5046617", tier: 3 });
  }, 20_000);

  it("shows a paused laptop with Resume now, and leaves a feature update to Settings", async () => {
    await openSafety("demo-comet");
    const s = await section();
    expect(s.getByText(/^Paused until [A-Z][a-z]{2} \d{1,2}: 2 updates waiting, 2 need a restart$/)).toBeTruthy();
    expect(s.getByRole("button", { name: "Resume now…" })).toBeTruthy();
    // Pausing again isn't offered while it's paused.
    expect(s.queryByRole("button", { name: "Pause…" })).toBeNull();
    const feature = (await waitingRows()).find((r) => r.textContent?.includes("Windows 11, version 25H2"))!;
    expect(within(feature).getByText("Install from Settings")).toBeTruthy();
    expect(within(feature).queryByRole("checkbox")).toBeNull();
    expect(within(feature).getByText("Feature")).toBeTruthy();
    expect(within(feature).getByText("3.9 GB")).toBeTruthy();
  }, 20_000);

  it("shows the list without buttons where changes can't be made, like the website", async () => {
    const client = new DemoClient();
    (client as { previewStep?: unknown }).previewStep = undefined;
    await openSafety("demo-atlas", client);
    const s = await section();
    expect(await waitingRows()).toHaveLength(3);
    expect(s.queryByRole("checkbox")).toBeNull();
    expect(s.queryByRole("button", { name: /^Install/ })).toBeNull();
    expect(s.queryByRole("button", { name: /^Hide/ })).toBeNull();
    expect(s.queryByRole("button", { name: /^Uninstall/ })).toBeNull();
    expect(s.getByText("Installing, pausing and uninstalling work from the Rig app on Atlas.")).toBeTruthy();
  }, 20_000);

  it("doesn't count a graphics driver older than the one the person installed, and says they have a newer one", async () => {
    const client = new DemoClient();
    const real = client.machines.bind(client);
    client.machines = async () => (await real()).map((p) => {
      const u = p.security?.updates;
      if (p.id !== "demo-atlas" || !u?.list) return p;
      const older = { id: "11111111-2222-4333-8444-555555555555", title: "NVIDIA - Display - 32.0.15.6094", kind: "driver" as const, restart: true, driver: { class: "Display", provider: "NVIDIA", date: "2026-08-27", now: { provider: "NVIDIA", version: "32.0.15.6590", date: "2026-10-22" } } };
      return { ...p, security: { ...p.security!, updates: { ...u, list: { ...u.list, waiting: [...u.list.waiting, older] } } } };
    });
    client.watch = () => () => {};
    await openSafety("demo-atlas", client);
    const s = await section();
    expect(s.getByText("3 updates waiting, 1 needs a restart")).toBeTruthy();
    expect(await waitingRows()).toHaveLength(3);
    const past = within(s.getByRole("list", { name: "Offered, and already on this PC" }));
    expect(past.getByText("NVIDIA - Display - 32.0.15.6094")).toBeTruthy();
    expect(past.getByText("You have a newer one")).toBeTruthy();
    expect(past.queryByRole("checkbox")).toBeNull();
    // It can still be hidden, so Windows stops offering it.
    expect(past.getByRole("button", { name: "Hide NVIDIA - Display - 32.0.15.6094" })).toBeTruthy();
  }, 20_000);
});
