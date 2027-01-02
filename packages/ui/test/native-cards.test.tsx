// The cards for changes the helper's own code makes (graphics settings, a program's settings file), and what they show afterwards.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkStep, type ChatMessage, type NativeOp, type Proposal, type StepOutcome } from "@rig/core";
import { DemoClient, demoApply, demoCards, demoDownloadCard, demoInstallerCard, demoNativeCards, demoProposal, demoSafeModeCard, demoUndo, type AnyDemoCard } from "@rig/core/demo";
import { ChangeCards, type ChangeCardsProps } from "../src/components/change";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { AppProvider, useActions, useData } = await import("../src/state");

const card = (key: string): AnyDemoCard => [...demoCards, ...demoNativeCards, demoDownloadCard, demoInstallerCard, demoSafeModeCard].find((c) => c.key === key)!;

function show(p: Proposal, more: Partial<ChangeCardsProps> = {}) {
  const on = { onReviewFixes: vi.fn(), onDecline: vi.fn(), onCommandStep: vi.fn(), onSteps: vi.fn() };
  render(<ChangeCards proposal={p} previews={p.previews} pcName="Atlas" canApply {...on} {...more} />);
  return on;
}
const button = (name: string | RegExp) => screen.queryByRole("button", { name });
/** What the card says beside one of its labels: "Changes", "Undo", "Risk". */
const glance = (dt: string) => screen.getByText(dt, { selector: "dt" }).nextElementSibling!.textContent;
/** Each value as it reads on the card: "Game recording: On → Off". */
const changes = (name = "What it changes", at = within(document.body)) => within(at.getByRole("list", { name })).getAllByRole("listitem").map(seen);
/** The words on screen, without the ones only a screen reader gets. */
function seen(el: HTMLElement) {
  const copy = el.cloneNode(true) as HTMLElement;
  copy.querySelectorAll(".sr-only").forEach((x) => x.remove());
  return copy.textContent;
}
/** What opens under "Details": the full places, and what Rig read. */
const details = () => screen.getByText("Details", { selector: "summary" }).closest("details")!;
/** Apply wakes up a moment after what runs is in view, so this waits for it. */
const wakes = (b: HTMLButtonElement) => waitFor(() => expect(b.disabled).toBe(false));
/** Past the moment Apply waits, so a button still off then is off for another reason. */
const aMoment = () => act(async () => { await new Promise((r) => setTimeout(r, 600)); });
/** A proposal of one native op, before Rig has read the current settings. */
const unread = (op: NativeOp): Proposal => ({ id: "p", title: "A change", steps: [{ kind: "native", op }], tier: 2, rows: [], status: "waiting", previews: [] });

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollBy = () => {}; });
afterEach(() => cleanup());

describe("a settings file card", () => {
  it("shows the file, each value before and after from Rig's read, and its risk, with the full places open before Apply", async () => {
    const on = show(demoProposal(card("fileEdit")));
    expect(screen.getByRole("heading", { name: "Change 2 values in GameUserSettings.ini" })).toBeTruthy();
    expect(changes()).toEqual(["bUseVSync: True → False", "FrameRateLimit: 0.000000 → 141.000000"]);
    // Tier 1: Rig saves the file first, so the card says low, not the medium that riskier changes get.
    expect(glance("Risk")).toMatch(/^Low\.Rig changes only the text of the values listed and saves a copy of the file first/);
    expect(glance("Undo")).toBe("Yes. Rig keeps how it was, and Undo puts it back.");
    expect(glance("Claude says")).toMatch(/^Turns off vsync and caps Palworld/);
    expect(screen.queryByText("What it does")).toBeNull();
    expect(screen.queryByText("Change script")).toBeNull();
    // The first press only opens the whole path, each place in the file and the lines that change.
    expect(details().open).toBe(false);
    expect(button("Apply")).toBeNull();
    fireEvent.click(button("Review")!);
    expect(details().open).toBe(true);
    const full = within(details());
    expect(details().textContent).toContain("C:\\Users\\Sam\\AppData\\Local\\Pal\\Saved\\Config\\Windows\\GameUserSettings.ini");
    expect(changes("What changes", full)).toEqual([
      "/Script/Engine.GameUserSettings › bUseVSync:True→False",
      "/Script/Engine.GameUserSettings › FrameRateLimit:0.000000→141.000000",
    ]);
    expect(full.getByRole("region", { name: "The lines that change (on Atlas)" }).textContent).toContain("+ bUseVSync=False");
    const apply = button("Apply") as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    await wakes(apply);
    expect(on.onCommandStep).not.toHaveBeenCalled();
    fireEvent.click(apply);
    expect(on.onCommandStep.mock.calls).toEqual([[0, "apply"]]);
  });

  it("says in its own words why it won't edit a browser profile", () => {
    const on = show(unread({ name: "fileEdit", does: "Turns off Firefox asking which app opens PDF files.", path: "C:\\Users\\Sam\\AppData\\Roaming\\Mozilla\\Firefox\\Profiles\\k2x9.default-release\\handlers.json", format: "json", edits: [{ at: ["mimeTypes", "application/pdf", "ask"], value: false }] }));
    expect(screen.getByRole("heading", { name: "Rig won't make this change" })).toBeTruthy();
    expect(screen.getByText(/^Rig never edits sign-in, key or browser profile files\./)).toBeTruthy();
    expect(screen.queryByText(/saved passwords/)).toBeNull();
    expect(button(/Apply|Review/)).toBeNull();
    fireEvent.click(button("Show me the steps")!);
    expect(on.onSteps).toHaveBeenCalledWith(0);
  });

  it("says when it adds a key or reaches past your own folders, and asks more for it", () => {
    const on = show(unread({ name: "fileEdit", does: "Turns off the intro.", path: "C:\\Users\\Public\\Game\\settings.json", format: "json", edits: [{ at: ["intro"], value: false, add: true }] }));
    const risk = glance("Risk");
    expect(risk).toMatch(/^Medium\./);
    expect(risk).toContain("It adds a key the file may not have yet");
    expect(risk).toContain("The file isn't in your own folders");
    expect(changes()).toEqual(["intro: As it is now → false"]);
    // Nothing has been read, so Review reads first, and there is nothing to apply until it has.
    fireEvent.click(button("Review")!);
    expect(on.onCommandStep.mock.calls).toEqual([[0, "read"]]);
    expect(button("Apply")).toBeNull();
  });
});

describe("a download card", () => {
  it("shows the maker's site, where Rig keeps the file, the checksum and that Rig never runs it", () => {
    show(demoProposal(card("download")));
    expect(screen.getByRole("heading", { name: "Download amd_chipset_am5.zip from download.msi.com" })).toBeTruthy();
    const what = glance("Changes")!;
    expect(what).toContain("From download.msi.com");
    expect(what).toContain("https://download.msi.com/dvr_exe/mb/amd_chipset_am5.zip");
    expect(what).toContain("C:\\Rig\\Downloads\\download.msi.com\\amd_chipset_am5.zip");
    expect(what).toContain("Unpacked to amd_chipset_am5");
    expect(what).toContain("Maker's checksum Listed on the maker's page");
    expect(what).toContain("SHA-256 5d2c7a9e41b0");
    expect(what).toContain("AMD chipset driver for the MAG B650 TOMAHAWK WIFI (Claude's words)");
    expect(changes("What changes")).toEqual(["amd_chipset_am5.zip:Not downloaded yet→Downloaded, checked and kept"]);
    expect(glance("Risk")).toMatch(/^Medium\..*It never runs it/);
    expect(glance("Undo")).toBe("Yes. Undo deletes the file Rig kept and what it unpacked. A file that changed since stays.");
    expect(screen.getByText(/It keeps it only if its checksum is the one the maker's page lists and it's signed by a maker Rig knows; otherwise Rig deletes it\. Rig never runs a file it downloads\./)).toBeTruthy();
  });

  it("says so when the maker's page lists no checksum, and still asks for a signature", () => {
    const { sha256: _s, ...op } = demoDownloadCard.op as NativeOp & { sha256?: string };
    show(unread(op as NativeOp));
    expect(glance("Changes")).toContain("Maker's checksum None listed");
    expect(screen.getByText(/It keeps it only if it's signed by a maker Rig knows/)).toBeTruthy();
  });

  it("shows Rig's own place for the file, never one a proposal names, and refuses a site that isn't a maker's", () => {
    show(unread({ ...demoDownloadCard.op, to: "C:\\Windows\\System32\\evil.exe", file: "evil.exe" } as unknown as NativeOp));
    expect(document.body.textContent).not.toMatch(/evil|System32/);
    cleanup();
    show(unread({ ...demoDownloadCard.op, url: "https://download.msi.com.evil.example/amd_chipset_am5.zip" } as NativeOp));
    expect(screen.getByText(/Rig only downloads from the makers' own sites on its list/)).toBeTruthy();
    expect(button(/Apply|Review|^Download/)).toBeNull();
  });

  it("says the size, the checksum result and who signed it once it ran, and offers to delete it", () => {
    const on = show(demoProposal(card("download")), { outcomes: [{ apply: demoApply(card("download")) }] });
    expect(screen.getByText("Downloaded", { selector: ".chip" })).toBeTruthy();
    expect(screen.getByText("61.8 MB, signed by Advanced Micro Devices, Inc. and Microsoft Windows Hardware Compatibility Publisher")).toBeTruthy();
    const said = document.querySelector(".cc-tech-body")!.textContent!;
    expect(said).toContain("61.8 MB. Checksum matches the maker's page. 23 signed files inside, by Advanced Micro Devices, Inc.");
    expect(said).toContain("C:\\Rig\\Downloads\\download.msi.com\\amd_chipset_am5.zip");
    expect(said).toContain("Rig hasn't run it.");
    // A sentence shows the checksum's start; the full one is in the card's details.
    expect(said).toContain("SHA-256 5d2c7a9e41b0.");
    expect(said).not.toContain((demoDownloadCard.op as { sha256: string }).sha256);
    fireEvent.click(button("Delete the download")!);
    expect(on.onCommandStep).toHaveBeenCalledWith(0, "undo");
  });
});

describe("an installer card", () => {
  it("is red, names the file Rig downloaded and what Rig checked, and says Rig can't undo it", () => {
    show(demoProposal(card("runInstaller")));
    expect(screen.getByRole("heading", { name: "Run the installer AMD_Chipset_Software.exe" })).toBeTruthy();
    expect(screen.getByText("This runs an installer, and Rig can't undo what it does.")).toBeTruthy();
    const what = glance("Changes")!;
    expect(what).toContain("AMD chipset driver for the MAG B650 TOMAHAWK WIFI (Claude's words)");
    expect(what).toContain("C:\\Rig\\Downloads\\download.msi.com\\amd_chipset_am5\\AMD_Chipset_Software.exe");
    expect(changes("What changes")).toEqual(["AMD_Chipset_Software.exe:Downloaded, not run yet→Starts once you approve"]);
    expect(details().open).toBe(true);
    expect(glance("Undo")).toBe("No. Rig can't undo what an installer does. Uninstall it from Windows' Apps list, or go back to the restore point Rig makes first.");
    expect(screen.getByText(/Rig makes a restore point first, then starts the installer with nothing added of its own, behind Windows' permission prompt/)).toBeTruthy();
    expect(screen.getByRole("region", { name: "The file Rig checked (on Atlas)" }).textContent).toContain("Signed by Advanced Micro Devices, Inc., as when Rig downloaded it.");
  });

  it("is still offered after the chat read the maker's page, and asks for the typed word", async () => {
    const on = show({ ...demoProposal(card("runInstaller")), tainted: true }, { tainted: true });
    expect(screen.getByText(/suggested after reading outside text/)).toBeTruthy();
    const apply = button("Apply") as HTMLButtonElement;
    await aMoment();
    expect(apply.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/to turn on Apply/), { target: { value: "install" } });
    expect(apply.disabled).toBe(false);
    fireEvent.click(apply);
    expect(on.onCommandStep).toHaveBeenCalledWith(0, "apply");
  });

  it("refuses a file outside Rig's downloads folder, and one that isn't an installer", () => {
    show(unread({ ...demoInstallerCard.op, place: "C:\\Windows\\System32\\cmd.exe" } as NativeOp));
    expect(screen.getByRole("heading", { name: "Rig won't make this change" })).toBeTruthy();
    expect(button(/Apply|Review/)).toBeNull();
    cleanup();
    show(unread({ ...demoInstallerCard.op, place: "C:\\Rig\\Downloads\\download.msi.com\\amd_chipset_am5\\install.bat" } as NativeOp));
    expect(screen.getByText(/Rig only starts an installer: a file ending in \.exe or \.msi/)).toBeTruthy();
  });

  it("says how the installer ended once it ran, and offers no Undo", () => {
    show(demoProposal(card("runInstaller")), { outcomes: [{ apply: demoApply(card("runInstaller")) }] });
    // Rig can't check what an installer did, so the card says only that it ran.
    expect(screen.getAllByRole("status").map((x) => x.textContent)).toEqual(["It ran.", "Rig started AMD_Chipset_Software.exe. The installer finished without an error (exit code 0)."]);
    expect(screen.queryByText(/It worked/)).toBeNull();
    expect(screen.queryByRole("list", { name: "What changed" })).toBeNull();
    expect(button("Undo")).toBeNull();
  });
});

describe("a Safe Mode card", () => {
  it("says what happens at the next restart, that Rig doesn't restart, how to turn it off, and asks for the recovery key", async () => {
    const on = show(demoProposal(card("safeMode")));
    expect(screen.getByRole("heading", { name: "Turn on Safe Mode, until it's turned off" })).toBeTruthy();
    expect(screen.getByText("This makes your PC start in Safe Mode every time, until it's turned off.")).toBeTruthy();
    expect(changes()).toEqual(["Next restart: Windows as usual → Safe Mode"]);
    expect(screen.getByText(/In Safe Mode most apps don't start, Rig's helper among them.*Rig won't restart the PC; you do\./)).toBeTruthy();
    expect(screen.getByText(/open Rig after the restart and use its card, or open System Configuration \(msconfig\), go to Boot and untick Safe boot/)).toBeTruthy();
    expect(screen.getByText("Drive encryption (BitLocker) is on. Windows may ask for its recovery key at the next start.")).toBeTruthy();
    const apply = button("Apply") as HTMLButtonElement;
    await aMoment();
    fireEvent.change(screen.getByLabelText(/to turn on Apply/), { target: { value: "safe" } });
    expect(apply.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "I have my BitLocker recovery key." }));
    expect(apply.disabled).toBe(false);
    fireEvent.click(apply);
    expect(on.onCommandStep).toHaveBeenCalledWith(0, "apply");
  });

  it("is still offered after the chat read outside text, and asks for the typed word", async () => {
    const on = show({ ...demoProposal(card("safeMode")), tainted: true }, { tainted: true });
    expect(screen.getByText(/suggested after reading outside text/)).toBeTruthy();
    const apply = button("Apply") as HTMLButtonElement;
    await aMoment();
    fireEvent.click(screen.getByRole("checkbox", { name: "I have my BitLocker recovery key." }));
    expect(apply.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/to turn on Apply/), { target: { value: "safe" } });
    expect(apply.disabled).toBe(false);
    fireEvent.click(apply);
    expect(on.onCommandStep).toHaveBeenCalledWith(0, "apply");
  });

  it("says Windows starts in Safe Mode next once it ran, and that Rig didn't restart it", () => {
    show(demoProposal(card("safeMode")), { outcomes: [{ apply: demoApply(card("safeMode")) }] });
    expect(screen.getByText(/^Windows starts in Safe Mode at the next restart\. Rig didn't restart it\./)).toBeTruthy();
    expect(changes("What changed")).toEqual(["Next restart: Windows as usual → Safe Mode (minimal)"]);
    expect(button("Undo")).toBeTruthy();
  });
});

describe("a graphics setting card", () => {
  it("shows the setting's plain name, the program, and its value now and after", () => {
    show(demoProposal(card("gpu")));
    expect(screen.getByRole("heading", { name: "Change Low latency mode for cyberpunk2077.exe" })).toBeTruthy();
    expect(details().textContent).toContain("Setting Low latency mode");
    expect(details().textContent).toContain("Program cyberpunk2077.exe");
    expect(changes()).toEqual(["Low latency mode: Off: the game decides → On: at most one frame waits"]);
    expect(screen.getByRole("region", { name: "NVIDIA's settings now (on Atlas)" }).textContent).toContain("(the driver's default)");
  });

  it("says all programs when it's for the whole PC", () => {
    show(unread({ name: "gpu", vendor: "nvidia", setting: "vsync", value: "off", does: "Turns off vertical sync everywhere." }));
    expect(screen.getByRole("heading", { name: "Change Vertical sync for all programs" })).toBeTruthy();
    expect(details().textContent).toContain("Program All programs");
    expect(changes()).toEqual(["Vertical sync: As it is now → Off"]);
  });
});

describe("an app window card", () => {
  const screenCard = () => card("screen") as Extract<AnyDemoCard, { key: "screen" }>;

  it("shows the app, the path and the value now and after in the app's words, on a red card", () => {
    show(demoProposal(screenCard()), { canApply: false });
    expect(screen.getByRole("heading", { name: "Change a setting in NVIDIA Control Panel" })).toBeTruthy();
    expect(screen.getByText("Can't promise an undo")).toBeTruthy();
    expect(screen.getByRole("note").textContent).toContain("Rig can't promise to undo this.");
    // A red card keeps its details open from the start.
    expect(details().open).toBe(true);
    expect(details().textContent).toContain("App NVIDIA Control Panel");
    expect(details().textContent).toContain("Path Change resolution › Output dynamic range (names and values in the app's own words)");
    expect(changes()).toEqual(["Output dynamic range: Limited → Full"]);
    expect(glance("Risk")).toMatch(/^High\./);
    expect(glance("Undo")).toMatch(/^Not for sure\. Undo walks the same path/);
    expect(screen.getByText(/Rig will click through NVIDIA Control Panel's window to set it/).textContent).toContain("A Stop bar shows at the top of the screen while it does");
    expect(screen.getByText("Changes are made in the Rig app on Atlas. Open Rig there to apply this.")).toBeTruthy();
    expect(button("Apply")).toBeNull();
  });

  it("asks for the card's word before Apply, on the PC", async () => {
    show(demoProposal(screenCard()));
    const apply = button("Apply") as HTMLButtonElement;
    await aMoment();
    expect(apply.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Type permanent/), { target: { value: "permanent" } });
    expect(apply.disabled).toBe(false);
  });

  it("is refused when the proposal doesn't carry the look it names", () => {
    const { looks: _l, ...bare } = demoProposal(screenCard());
    show({ ...bare, previews: [] });
    expect(screen.getByRole("heading", { name: "Rig won't make this change" })).toBeTruthy();
    expect(screen.getByText(/Rig hasn't looked at this control/)).toBeTruthy();
  });

  const walksBack = "Rig can't promise this undo. It walks the same path in NVIDIA Control Panel and sets Output dynamic range back to Limited, which can miss if the app changed.";

  it("says what Rig set once it ran, and that undo walks the same path, as the card said before", () => {
    show(demoProposal(screenCard()), { outcomes: [{ apply: demoApply(screenCard()) }] });
    expect(screen.getByText("It worked. Rig checked it afterwards.")).toBeTruthy();
    expect(screen.getByText("Rig set Output dynamic range to Full in NVIDIA Control Panel and read it back.")).toBeTruthy();
    expect(changes("What changed")).toEqual(["Output dynamic range: Limited → Full"]);
    expect(screen.getByText(walksBack)).toBeTruthy();
    expect(screen.queryByText(/the way Rig read it before/)).toBeNull();
    expect(button("Undo")).toBeTruthy();
  });

  it("says Rig stopped when the person pressed Stop, and offers undo", () => {
    const ran = demoApply(screenCard());
    if (ran.outcome !== "applied") throw new Error("the demo card should apply");
    const stopped = { ...ran, result: { ...ran.result, stopped: true as const, after: "You pressed Stop, so Rig stopped. It had started setting Output dynamic range to Full and didn't read it back." } };
    const on = show(demoProposal(screenCard()), { outcomes: [{ apply: stopped }] });
    expect(screen.getByRole("status").textContent).toBe("Rig stopped part way.");
    expect(screen.getByText(/You pressed Stop, so Rig stopped\. It had started setting Output dynamic range/)).toBeTruthy();
    expect(screen.getByText(walksBack)).toBeTruthy();
    expect(screen.queryByText(/the way Rig read it before/)).toBeNull();
    expect(screen.queryByRole("list", { name: "What changed" })).toBeNull();
    fireEvent.click(button("Undo")!);
    expect(on.onCommandStep).toHaveBeenCalledWith(0, "undo");
  });
});

describe("a firmware setting card", () => {
  // The helper refuses a firmware change while drive encryption is on or not known; the card still says so if one reaches it.
  const sealed = () => {
    const c = card("firmware");
    return { ...c, read: c.read.replace("drive C: off", "drive C: on") };
  };

  it("shows the setting, the maker, now and after, that it applies at the next restart, and the BitLocker line", () => {
    show(demoProposal(sealed()));
    expect(screen.getByRole("heading", { name: "Change Virtualization (Intel VT-x or AMD-V) in firmware" })).toBeTruthy();
    expect(screen.getByText("This changes a firmware setting.")).toBeTruthy();
    expect(details().open).toBe(true);
    expect(details().textContent).toContain("Maker Dell");
    expect(changes()).toEqual(["Virtualization (Intel VT-x or AMD-V): Off → On"]);
    expect(screen.getByText(/It applies at the next restart\. Rig won't restart the PC for you\./)).toBeTruthy();
    expect(screen.getByText("Drive encryption (BitLocker) is on. Windows may ask for its recovery key at the next start.")).toBeTruthy();
    expect(glance("Undo")).toBe("Yes. Undo sets the old value back, and that also applies at the next restart.");
  });

  it("turns on Apply only once the word is typed and the recovery key box is ticked", async () => {
    const on = show(demoProposal(sealed()));
    const apply = button("Apply") as HTMLButtonElement;
    await aMoment();
    fireEvent.change(screen.getByLabelText(/to turn on Apply/), { target: { value: "firmware" } });
    expect(apply.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "I have my BitLocker recovery key." }));
    expect(apply.disabled).toBe(false);
    fireEvent.click(apply);
    expect(on.onCommandStep).toHaveBeenCalledWith(0, "apply");
  });

  it("asks for no box when drive encryption is off", () => {
    show(demoProposal(card("firmware")));
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByText(/recovery key at the next start/)).toBeNull();
  });

  it("says Rig won't turn the security chip back off, and offers no Undo once it's on", () => {
    const c = { ...card("firmware"), op: { name: "firmware" as const, setting: "tpm", value: "on", does: "Turns on the security chip for Windows 11." }, read: "Security chip (TPM): Off\nDrive encryption on drive C: off\nMaker: HP", after: "Security chip (TPM): On\nDrive encryption on drive C: off\nMaker: HP" };
    show(demoProposal(c));
    expect(glance("Undo")).toBe("No. Rig won't turn Security chip (TPM) off again. You can in firmware setup.");
    expect(screen.getByText("HP asks you to press a key at the next start to confirm.")).toBeTruthy();
    cleanup();
    show(demoProposal(c), { outcomes: [{ apply: demoApply(c) }] });
    expect(screen.getByText("Rig won't turn Security chip (TPM) off again. You can in firmware setup.")).toBeTruthy();
    expect(button("Undo")).toBeNull();
  });

  it("is refused in plain words for a setting on the never list", () => {
    show(unread({ name: "firmware", setting: "bootOrder", value: "usb", does: "Starts from USB first." } as NativeOp));
    expect(screen.getByRole("heading", { name: "Rig won't make this change" })).toBeTruthy();
    expect(screen.getByText(/Rig never changes the boot order or boot entries/)).toBeTruthy();
  });
});

describe("a kind of change this Rig doesn't know", () => {
  it("is refused in plain words, never left blank", () => {
    const on = show(unread({ name: "refreshRate", does: "Sets the screen to 144 Hz.", hz: 144 } as unknown as NativeOp));
    expect(screen.getByRole("heading", { name: "Rig won't make this change" })).toBeTruthy();
    expect(screen.getByText(/This copy of Rig doesn't know this kind of change, so it won't make it\. Update Rig, then ask again\./)).toBeTruthy();
    expect(glance("Claude says")).toBe("Sets the screen to 144 Hz.");
    expect(button(/Apply|Review/)).toBeNull();
    fireEvent.click(button("Show me the steps")!);
    expect(on.onSteps).toHaveBeenCalledWith(0);
  });

  it("is refused when Rig won't make it, with Rig's reason", () => {
    show(unread({ name: "gpu", vendor: "amd", setting: "vsync", value: "off", does: "Turns off vsync." } as unknown as NativeOp));
    expect(screen.getByText("Rig can only change NVIDIA's graphics settings for now.")).toBeTruthy();
    expect(button(/Apply|Review/)).toBeNull();
  });
});

describe("a proposal with commands and native steps", () => {
  it("shows every step in order, counts where it is, and opens only the one that's next", async () => {
    const parts = [demoProposal(card("registry")), demoProposal(card("gpu")), demoProposal(card("fileEdit"))];
    const p: Proposal = { ...parts[0], title: "Get ready for a game", steps: parts.flatMap((x) => x.steps), previews: parts.flatMap((x) => x.previews!) };
    const on = show(p);
    const box = within(screen.getByRole("region", { name: "Get ready for a game" }));
    const steps = [...box.getByRole("list", { name: "Steps" }).children] as HTMLElement[];
    expect(steps.map((li) => within(li).getByRole("heading").textContent)).toEqual(["Change one setting", "Change Low latency mode for cyberpunk2077.exe", "Change 2 values in GameUserSettings.ini"]);
    expect(box.getByText("Step 1 of 3")).toBeTruthy();
    expect(steps.map((li) => li.getAttribute("aria-current"))).toEqual(["step", null, null]);
    // The steps after it have nothing to press until this one is settled.
    expect(steps.map((li) => within(li).queryAllByRole("button").length > 0)).toEqual([true, false, false]);
    fireEvent.click(button("Review")!);
    expect(on.onCommandStep).not.toHaveBeenCalled();
    const apply = button("Apply step 1") as HTMLButtonElement;
    await wakes(apply);
    fireEvent.click(apply);
    expect(on.onCommandStep.mock.calls).toEqual([[0, "apply"]]);
  });
});

describe("after a native change", () => {
  const done = (key: string, undo = false): StepOutcome => ({ apply: demoApply(card(key)), undo: undo ? demoUndo(card(key)) : undefined });

  it("shows each value before and after, and Undo", () => {
    const on = show(demoProposal(card("gpu")), { outcomes: [done("gpu")] });
    expect(screen.getByText("It worked. Rig checked it afterwards.")).toBeTruthy();
    expect(changes("What changed")).toEqual(["Low latency mode: Off: the game decides → On: at most one frame waits"]);
    expect(screen.getByText("Undo puts it back the way Rig read it before.")).toBeTruthy();
    fireEvent.click(button("Undo")!);
    expect(on.onCommandStep).toHaveBeenCalledWith(0, "undo");
  });

  it("says what undo put back", () => {
    show(demoProposal(card("fileEdit")), { outcomes: [done("fileEdit", true)] });
    expect(screen.getByText("Undone")).toBeTruthy();
    expect(screen.getByText("Put back the way it was.")).toBeTruthy();
    expect(screen.getByRole("region", { name: "After undo, Rig read" }).textContent).toContain("bUseVSync: True");
    expect(button("Undo")).toBeNull();
  });

  it("shows a rollback and what Rig couldn't put back", () => {
    const apply = { outcome: "rolledBack" as const, result: { before: "", after: "", output: "", alsoChanged: [], touches: [] }, sentinels: [], error: "The file was in use.", left: ["GameUserSettings.ini"] };
    show(demoProposal(card("fileEdit")), { outcomes: [{ apply }] });
    expect(screen.getByText("Didn't work")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("This didn't work. Rig put back what it had saved.");
    expect(glance("Why")).toBe("The file was in use.");
    expect(glance("Not put back")).toBe("Rig couldn't put these back:GameUserSettings.ini");
    expect(button("Undo")).toBeNull();
  });
});

describe("on the website", () => {
  it("shows a native card, and says changes are made in the Rig app on that PC", () => {
    show(demoProposal(card("fileEdit")), { canApply: false });
    expect(changes()).toHaveLength(2);
    expect(screen.getByText("Changes are made in the Rig app on Atlas. Open Rig there to apply this.")).toBeTruthy();
    expect(button("Review")).toBeNull();
    expect(button("Apply")).toBeNull();
  });
});

describe("applying a native step through the app", () => {
  class OneCard extends DemoClient {
    override conversation(id: string): ChatMessage[] { return id === "demo-atlas" ? [{ id: "m", from: "rig", text: "One step.", proposal: demoProposal(card("gpu"), "g") }] : []; }
  }
  let actions!: ReturnType<typeof useActions>;
  let chat!: ChatMessage[];
  function Probe() { actions = useActions(); chat = useData("chat").chat; return null; }

  it("goes through the same calls as a command, and logs it in Changes", async () => {
    const client = new OneCard();
    const apply = vi.spyOn(client, "applyStep");
    const undo = vi.spyOn(client, "undoStep");
    render(<AppProvider client={client} fallback={(t) => <p>{t}</p>}><Probe /></AppProvider>);
    await waitFor(() => expect(chat?.length).toBe(1));
    await act(() => actions.commandStep("g", 0, "apply"));
    expect(apply).toHaveBeenCalledOnce();
    expect(chat[0].proposal!.outcomes![0]!.apply.outcome).toBe("applied");
    const change = (await client.changes("demo-atlas"))[0];
    expect(change.title).toBe("Changes Low latency mode for cyberpunk2077.exe");
    await act(() => actions.commandStep("g", 0, "undo"));
    expect(undo).toHaveBeenCalledWith("demo-atlas", "undo-gpu");
    expect(chat[0].proposal!.outcomes![0]!.undo?.outcome).toBe("undone");
  });

  it("offers the restart into BIOS setup under the steps, calling it BIOS throughout, counts down a minute, and cancels it", async () => {
    const client = new DemoClient();
    const preview = vi.spyOn(client, "previewStep");
    render(<RigApp client={client} />);
    await screen.findByText(/Things to look at/i);
    await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const box = await screen.findByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: card("restartToFirmware").ask } });
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.click(await screen.findByRole("button", { name: "Restart into BIOS…" }, { timeout: 4000 }));
    expect(preview).toHaveBeenCalledWith("demo-atlas", { kind: "native", op: { name: "restartToFirmware" } }, false);
    const restart = await screen.findByRole("button", { name: "Restart in 1 minute" }, { timeout: 4000 });
    expect(screen.getByText("This restarts your PC in one minute.")).toBeTruthy();
    // One name for it: the button says BIOS, and so does the card it opens.
    expect(screen.getByRole("heading", { name: "Restarts into BIOS setup" })).toBeTruthy();
    expect(screen.getByText(/^Restarts this PC in one minute and opens its BIOS setup\./)).toBeTruthy();
    expect(screen.queryByText(/firmware setup/i)).toBeNull();
    expect(changes("What changes")).toEqual(["Next restart:Starts Windows→Opens BIOS setup"]);
    fireEvent.click(restart);
    expect((await screen.findByRole("timer", {}, { timeout: 4000 })).textContent).toMatch(/^Restarting in (1:00|0:5\d)\. Save your work now\. BIOS setup opens next\.$/);
    fireEvent.click(screen.getByRole("button", { name: "Cancel restart" }));
    expect(await screen.findByText("Restart cancelled. Atlas starts Windows as usual next time.", {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.queryByText(/may still open (firmware|BIOS) setup/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel restart" })).toBeNull();
  });

  it("gives the maker's real page as a link under the steps, and a card to download the file, in the demo", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const box = await screen.findByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: demoDownloadCard.ask } });
    fireEvent.keyDown(box, { key: "Enter" });
    const link = await screen.findByRole("link", { name: /MAG B650 TOMAHAWK WIFI drivers on msi\.com/ }, { timeout: 4000 }) as HTMLAnchorElement;
    expect(link.href).toBe("https://www.msi.com/Motherboard/MAG-B650-TOMAHAWK-WIFI/support");
    expect(link.target).toBe("_blank");
    expect(link.textContent).toContain("(opens in your browser)");
    expect(await screen.findByRole("heading", { name: "Download amd_chipset_am5.zip from download.msi.com" }, { timeout: 4000 })).toBeTruthy();
  });

  it("reads, applies and undoes from the card in the demo", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const box = await screen.findByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: card("fileEdit").ask } });
    fireEvent.keyDown(box, { key: "Enter" });
    const review = await screen.findByRole("button", { name: "Review" }, { timeout: 4000 });
    expect(screen.getByText("Next you see exactly what changes. Nothing changes yet.")).toBeTruthy();
    fireEvent.click(review);
    const applyButton = screen.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    await waitFor(() => expect(applyButton.disabled).toBe(false));
    fireEvent.click(applyButton);
    expect(await screen.findByRole("list", { name: "What changed" }, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByText("It worked. Rig checked it afterwards.")).toBeTruthy();
    expect(changes("What changed")).toEqual(["bUseVSync: True → False", "FrameRateLimit: 0.000000 → 141.000000"]);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Put back the way it was.", {}, { timeout: 4000 })).toBeTruthy();
  });
});

describe("the notice when Windows is still set to start in Safe Mode", () => {
  class StillSafe extends DemoClient {
    constructor(private state: { next: boolean | null; now: boolean }) { super(); }
    async safeModeState() { return this.state; }
    override async previewStep(id: string, step: Parameters<DemoClient["previewStep"]>[1], tainted = false) {
      if (step.kind !== "native" || step.op.name !== "safeMode") return super.previewStep(id, step, tainted);
      const verdict = checkStep(step, { tainted });
      if (verdict.status === "refused") return { outcome: "refused" as const, verdict };
      return { outcome: "ready" as const, nonce: "safe-1", expiresAt: new Date(Date.now() + 6e5).toISOString(), verdict, read: "Next restart: Safe Mode (minimal)\nDrive encryption on drive C: off", touches: [] };
    }
  }

  it("shows one line with a button that opens the same red card to turn it off, read first and from the person", async () => {
    const client = new StillSafe({ next: true, now: false });
    const preview = vi.spyOn(client, "previewStep");
    render(<RigApp client={client} />);
    const notice = await screen.findByRole("region", { name: "Windows is set to start in Safe Mode at the next restart." }, { timeout: 4000 });
    fireEvent.click(within(notice).getByRole("button", { name: "Turn it off…" }));
    expect(await within(notice).findByRole("heading", { name: "Turns off Safe Mode at the next start" }, { timeout: 4000 })).toBeTruthy();
    expect(preview).toHaveBeenCalledWith("demo-atlas", { kind: "native", op: { name: "safeMode", on: false } }, false);
    expect(within(notice).getByText("This makes Windows start as usual again.")).toBeTruthy();
    await waitFor(() => expect(within(notice).getAllByRole("listitem").map((li) => li.textContent)).toContain("Next restart:Safe Mode (minimal)→ changed to Windows as usual"));
  });

  it("doesn't show while this start is itself Safe Mode, or when Windows starts as usual", async () => {
    for (const state of [{ next: true, now: true }, { next: false, now: false }, { next: null, now: false }]) {
      render(<RigApp client={new StillSafe(state)} />);
      await screen.findByText(/Things to look at/i);
      await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
      expect(screen.queryByRole("region", { name: /Safe Mode at the next restart/ }), JSON.stringify(state)).toBeNull();
      cleanup();
    }
  });
});
