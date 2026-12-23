import { describe, expect, it } from "vitest";
import {
  bestTarget, canonicalMove, checkStep, cleanFolders, folderBlock, launcherSteps, moveRead, nativeRows, roomHeadline, roomPlan, stepsTitle,
  LocalClient, MemoryStore, type DriveMap, type HelperLink, type HelperStep, type KnownFolderRead,
} from "../src";
import { DemoClient, SimulatedLink, fixtures } from "../src/demo";

const GB = 1024 ** 3;

const drive = (over: Partial<DriveMap> & { files?: [string, number][]; games?: [string, number, string?][] }): DriveMap => {
  const { files, games, ...rest } = over;
  return {
    model: "Samsung SSD 990 PRO 2TB", media: "nvme", sizeGb: 1862, volumes: ["C: Windows"], system: true, freeGb: 58, usedGb: 1804,
    fills: [
      ...(files ? [{ kind: "files" as const, label: "Your files", gb: files.reduce((n, [, g]) => n + g, 0), top: files.map(([name, gb]) => ({ name, gb })) }] : []),
      ...(games ? [{ kind: "games" as const, label: "Games", gb: games.reduce((n, [, g]) => n + g, 0), top: games.map(([name, gb, launcher]) => ({ name, gb, ...(launcher ? { launcher } : {}) })) }] : []),
      { kind: "free", label: "Free", gb: rest.freeGb ?? 58 },
    ],
    health: { sev: "ok", text: "Healthy" }, unknown: [],
    ...rest,
  };
};

const c = drive({ files: [["Videos", 412], ["Downloads", 318], ["Projects", 140], ["Pictures", 96], ["Documents", 41]], games: [["Baldur's Gate 3", 148, "steam"], ["Starfield", 125, "xbox"], ["Steam library extras", 9]] });
const d = drive({ model: "ST4000DM004", media: "hdd", sizeGb: 3726, volumes: ["D: Games"], system: false, freeGb: 1914, usedGb: 1812 });
const usb = drive({ model: "Samsung T7", media: "ssd", sizeGb: 931, volumes: ["E:"], system: false, freeGb: 900, usedGb: 31, external: true });

const read: KnownFolderRead = {
  folders: [
    { id: "downloads", path: "C:\\Users\\Alex\\Downloads", gb: 320.5, files: 4200 },
    { id: "videos", path: "C:\\Users\\Alex\\Videos", gb: 410, files: 900 },
    { id: "documents", path: "C:\\Users\\Alex\\OneDrive\\Documents", gb: 41, files: 300, oneDrive: true },
    { id: "music", path: "D:\\Users\\Alex\\Music", gb: 30, files: 2000 },
    { id: "desktop", path: "C:\\Users\\Alex\\Desktop", gb: 0.4, files: 12 },
  ],
};

describe("the folder move op", () => {
  it("keeps a known folder and a drive letter, and nothing the proposal adds", () => {
    expect(canonicalMove({ name: "moveKnownFolder", folder: "Downloads", to: "d:", script: "robocopy" })).toEqual({ name: "moveKnownFolder", folder: "downloads", to: "D" });
    expect(canonicalMove({ folder: "videos", to: "e" })).toEqual({ name: "moveKnownFolder", folder: "videos", to: "E" });
    expect(canonicalMove({ folder: "videos", to: "e:\\Media\\Videos" })).toEqual({ name: "moveKnownFolder", folder: "videos", to: "E:\\Media\\Videos" });
  });

  it("refuses the top of a drive, Windows' own folders, odd paths and folders it doesn't move, saying why", () => {
    expect(canonicalMove({ folder: "videos", to: "D:\\" })).toBe("Rig won't move a folder into the top of a drive. Give the drive's letter, and Rig makes a folder for it there.");
    expect(canonicalMove({ folder: "videos", to: "D:\\Program Files\\Videos" })).toBe("Rig won't move a folder into Windows' or programs' own folders.");
    expect(canonicalMove({ folder: "videos", to: "C:\\Windows" })).toBe("Rig won't move a folder into Windows' or programs' own folders.");
    expect(canonicalMove({ folder: "videos", to: "D:\\Media\\" })).toMatchObject({ to: "D:\\Media" });
    for (const to of ["D:\\a\\..\\b", "\\\\server\\share", "D:\\a*", "Videos", "D:\\a\\\\", "D:\\a.", ""]) expect(typeof canonicalMove({ folder: "videos", to })).toBe("string");
    expect(canonicalMove({ folder: "appdata", to: "D" })).toBe("Rig moves only Downloads, Documents, Pictures, Videos, Music and Desktop.");
  });

  it("is a tier 2 step with its own words, and its rows read where the folder was and where it went", () => {
    const step: HelperStep = { kind: "native", op: { name: "moveKnownFolder", folder: "downloads", to: "D" } };
    expect(checkStep(step)).toMatchObject({ status: "allowed", tier: 2, admin: false });
    expect(stepsTitle([step])).toBe("Moved Downloads to D:");
    const before = "C:\\Users\\Alex\\Downloads\nto D:\\Users\\Alex\\Downloads";
    expect(moveRead(before)).toEqual({ now: "C:\\Users\\Alex\\Downloads", to: "D:\\Users\\Alex\\Downloads" });
    expect(nativeRows(step.op, before)).toEqual([["Downloads folder", "C:\\Users\\Alex\\Downloads", "D:\\Users\\Alex\\Downloads"]]);
    expect(nativeRows(step.op, before, "D:\\Users\\Alex\\Downloads")).toEqual([["Downloads folder", "C:\\Users\\Alex\\Downloads", "D:\\Users\\Alex\\Downloads"]]);
  });

  it("reads the helper's folder list as outside data, leaving out what doesn't fit", () => {
    expect(cleanFolders({
      folders: [
        { id: "downloads", path: "C:\\Users\\Alex\\Downloads", bytes: 2.5 * GB, files: 10, partial: true },
        { id: "downloads", path: "C:\\x", bytes: 1, files: 1 },
        { id: "appdata", path: "C:\\x", bytes: 1, files: 1 },
        { id: "videos", path: "not a path", bytes: 1, files: 1 },
        { id: "music", path: "C:\\Users\\Alex\\Music", bytes: -1, files: 1 },
        "junk",
      ],
    })).toEqual({ folders: [{ id: "downloads", path: "C:\\Users\\Alex\\Downloads", gb: 2.5, files: 10, partial: true }] });
    expect(cleanFolders(null)).toEqual({ folders: [] });
  });
});

describe("making room on a full drive", () => {
  it("lists what can move off it biggest first, from the helper's folder read, games with their launcher, and other big folders", () => {
    const plan = roomPlan(c, [c, d, usb], read)!;
    expect(plan.letter).toBe("C");
    expect(plan.items.map((i) => [i.kind, i.name, i.gb])).toEqual([
      ["folder", "Videos", 410], ["folder", "Downloads", 320.5], ["game", "Baldur's Gate 3", 148], ["other", "Projects", 140],
      ["game", "Starfield", 125], ["folder", "Documents", 41],
    ]);
    expect(plan.items.find((i) => i.name === "Baldur's Gate 3")).toMatchObject({ launcher: "steam" });
    // Music is already on D:, Desktop is too small to list, and a launcher's leftovers aren't a game.
    expect(plan.items.some((i) => i.name === "Music" || i.name === "Desktop" || i.name.includes("extras"))).toBe(false);
    expect(roomHeadline(plan)).toBe("C: is 97% full: 58 GB free of 1.8 TB.");
  });

  it("moves only to drives inside the PC, roomiest first, and only what fits with room to spare", () => {
    const plan = roomPlan(c, [c, d, usb], read)!;
    expect(plan.targets.map((t) => t.letter)).toEqual(["D"]);
    expect(bestTarget(plan, 410)?.letter).toBe("D");
    expect(bestTarget(plan, 1910)).toBeNull();
  });

  it("without the folder read, takes the scan's folders of the same names on the Windows drive", () => {
    const plan = roomPlan(c, [c, d], null)!;
    expect(plan.items.filter((i) => i.kind === "folder").map((i) => i.name)).toEqual(["Videos", "Downloads", "Pictures", "Documents"]);
  });

  it("says nothing for a drive with room, or with nowhere to move things", () => {
    expect(roomPlan({ ...c, freeGb: 726 }, [c, d], read)).toBeNull();
    expect(roomPlan(c, [c, usb], read)).toBeNull();
    expect(roomPlan({ ...c, freeGb: 726 }, [c, d], read, { evenWithRoom: true })).not.toBeNull();
  });

  it("sends a folder kept in OneDrive to OneDrive's own settings", () => {
    const docs = roomPlan(c, [c, d], read)!.items.find((i) => i.name === "Documents")!;
    expect(docs.kind === "folder" && folderBlock(docs)).toMatchObject({ chip: "In OneDrive" });
    expect(docs.kind === "folder" && folderBlock(docs)!.why).toContain("open OneDrive from the taskbar");
  });

  it("gives each launcher's own way to move a game, never moving it behind the launcher's back", () => {
    const steam = launcherSteps("steam", "Baldur's Gate 3", "D:");
    expect(steam.steps.join(" ")).toContain("Settings, and Storage");
    expect(steam.tip).toContain("steam://open/storage");
    expect(launcherSteps("xbox", "Starfield", "D:").steps.join(" ")).toContain("choose Manage, then Files");
    expect(launcherSteps("epic", "Fortnite", "D:").steps[0]).toBe("Epic has no Move button. Quit Epic first.");
    expect(launcherSteps(undefined, "Game", "D:").name).toBe("its launcher");
  });
});

describe("the demo's folder move", () => {
  const atlas = "demo-atlas";
  const freeOn = async (client: DemoClient, letter: string) => (await client.machines()).find((p) => p.id === atlas)!.drives!.find((x) => x.volumes.some((v) => v.startsWith(letter)))!.freeGb!;

  it("starts with Atlas's C: nearly full in the website's demo, and as usual elsewhere", async () => {
    DemoClient.pace = 0;
    expect(await freeOn(new DemoClient({ atlasFull: true }), "C:")).toBe(58);
    expect(await freeOn(new DemoClient(), "C:")).toBe(726);
  });

  it("moves Downloads to D:, freeing its space on C:, and Undo moves it back", async () => {
    DemoClient.pace = 0;
    const client = new DemoClient({ atlasFull: true });
    const step: HelperStep = { kind: "native", op: { name: "moveKnownFolder", folder: "downloads", to: "D" } };
    const preview = await client.previewStep(atlas, step);
    expect(preview).toMatchObject({ outcome: "ready", read: "C:\\Users\\Alex\\Downloads\nto D:\\Users\\Alex\\Downloads" });
    if (preview.outcome !== "ready") return;
    const apply = await client.applyStep(atlas, preview.nonce, { title: "Moved Downloads to D:", by: "you" });
    expect(apply).toMatchObject({ outcome: "applied", result: { after: "D:\\Users\\Alex\\Downloads" } });
    expect(await freeOn(client, "C:")).toBe(58 + 318);
    expect((await client.knownFolders(atlas)).folders.find((f) => f.id === "downloads")!.path).toBe("D:\\Users\\Alex\\Downloads");
    expect((await client.changes(atlas))[0]).toMatchObject({ title: "Moved Downloads to D:", tier: 2, status: "applied" });
    // Used once, like the helper's nonce.
    expect(await client.applyStep(atlas, preview.nonce, { by: "you" })).toEqual({ outcome: "expired" });
    if (apply.outcome !== "applied") return;
    expect(await client.undoStep(atlas, apply.undo.id)).toMatchObject({ outcome: "undone" });
    expect(await freeOn(client, "C:")).toBe(58);
  });

  it("refuses a folder kept in OneDrive and one already on the drive, saying why", async () => {
    DemoClient.pace = 0;
    const client = new DemoClient({ atlasFull: true });
    const docs = await client.previewStep(atlas, { kind: "native", op: { name: "moveKnownFolder", folder: "documents", to: "D" } });
    expect(docs.outcome === "refused" && docs.verdict.refused).toContain("kept in OneDrive");
    const same = await client.previewStep(atlas, { kind: "native", op: { name: "moveKnownFolder", folder: "videos", to: "C" } });
    expect(same.outcome === "refused" && same.verdict.refused).toContain("Videos is already on C:");
  });

  it("shows how far the copy has come while it runs", async () => {
    DemoClient.pace = 0.02;
    const client = new DemoClient({ atlasFull: true });
    const preview = await client.previewStep(atlas, { kind: "native", op: { name: "moveKnownFolder", folder: "videos", to: "D" } });
    if (preview.outcome !== "ready") throw new Error("not ready");
    expect(await client.stepProgress(atlas)).toBeNull();
    const applying = client.applyStep(atlas, preview.nonce, { by: "you" });
    await new Promise((r) => setTimeout(r, 40));
    const p = await client.stepProgress(atlas);
    expect(p?.total).toBe(412 * GB);
    expect(p!.done).toBeGreaterThan(0);
    await applying;
    expect(await client.stepProgress(atlas)).toBeNull();
    DemoClient.pace = 0;
  });
});

describe("the folder move in the Rig app", () => {
  function app(over: Partial<HelperLink> = {}) {
    const sim = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts, { now: () => 0 });
    const link: HelperLink = { hello: () => sim.hello(), inventory: () => sim.inventory(), facts: () => sim.facts(), snapshot: () => sim.snapshot(), apply: (c) => sim.apply(c), ...over };
    return new LocalClient(link, new MemoryStore(), null, { tickMs: 1e9, syncEveryMs: 1e9 });
  }

  it("reads the person's folders through the helper's worker, cleaned as outside data", async () => {
    const asked: string[] = [];
    const client = app({
      step: (async (method: string) => {
        asked.push(method);
        return { folders: [{ id: "videos", path: "C:\\Users\\Alex\\Videos", bytes: 412 * GB, files: 900 }, { id: "nope", path: "C:\\x", bytes: 1, files: 1 }] };
      }) as HelperLink["step"],
    });
    await client.start();
    expect(await client.knownFolders(client.id)).toEqual({ folders: [{ id: "videos", path: "C:\\Users\\Alex\\Videos", gb: 412, files: 900 }] });
    expect(asked).toContain("step.folders");
  });

  it("says how far a copy has come from the app's own read beside the helper, and nothing where it can't", async () => {
    const client = app({ progress: async () => ({ done: 9 * GB, total: 4 * GB }) });
    await client.start();
    expect(await client.stepProgress!(client.id)).toEqual({ done: 4 * GB, total: 4 * GB });
    const none = app({ progress: async () => ({ done: 1, total: 0 }) });
    await none.start();
    expect(await none.stepProgress!(none.id)).toBeNull();
    expect(app().stepProgress).toBeUndefined();
    // Cancel is offered only where the app can pass it on, and only for this PC.
    expect(app().cancelStep).toBeUndefined();
    let asked = 0;
    const stops = app({ cancel: async () => { asked++; } });
    await stops.start();
    await stops.cancelStep!(stops.id);
    await stops.cancelStep!("another-pc");
    expect(asked).toBe(1);
    expect(app().knownFolders).toBeUndefined();
  });
});
