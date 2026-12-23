// Making room for real: Windows' own cleanup and the Recycle Bin on Rig's cards, the drill-down and duplicates.
import { describe, expect, it } from "vitest";
import {
  canonicalNative, checkStep, cleanDupes, cleanSpace, cleanTiles, clearSteps, clearWords, cleanupFreed, nativeRows, parentPath, pathCrumbs,
  keptShort, recycleBlock, stepsTitle, type CleanupSizes, type HelperStep,
} from "../src";
import { DemoClient } from "../src/demo";

const sizes: CleanupSizes = {
  at: 0, storageSense: false,
  spots: [
    { kind: "windowsOld", gb: 18, drive: "C:" }, { kind: "userTemp", gb: 4.4, drive: "C:" }, { kind: "windowsTemp", gb: 1.6, drive: "C:" },
    { kind: "updateCache", gb: 4.1, drive: "C:" }, { kind: "deliveryOptimization", gb: 3.9, drive: "C:" }, { kind: "crashDumps", gb: 2.3, drive: "C:" },
    { kind: "recycleBin", gb: 2.2, drive: "C:" }, { kind: "recycleBin", gb: 0.8, drive: "D:" }, { kind: "thumbnails", gb: 0.7, drive: "C:" },
  ],
};

describe("the places Rig clears itself", () => {
  it("shows Windows' caches ticked, old versions of updates sized by Windows, and what can't come back last and unticked", () => {
    const tiles = cleanTiles(sizes);
    expect(tiles.map((t) => [t.title, t.gb, t.red, t.ticked])).toEqual([
      ["Temporary files", 6, false, true],
      ["Delivery Optimization files", 3.9, false, true],
      ["Crash reports", 2.3, false, true],
      ["Old versions of updates", null, false, true],
      ["Previous version of Windows", 18, true, false],
      ["Recycle Bin", 3, true, false],
    ]);
    // Update downloads Windows is still using and previews Explorer holds open stay steps.
    expect(tiles.some((t) => t.title === "Windows Update files" || t.title === "Picture previews")).toBe(false);
  });

  it("puts Windows' caches on one amber card, and the previous Windows and the Recycle Bin each on a red card of its own", () => {
    const tiles = cleanTiles(sizes);
    const all = new Set(tiles.map((t) => t.id));
    const { amber, red } = clearSteps(tiles, all);
    expect(amber).toEqual({ kind: "native", op: { name: "cleanup", places: ["temp", "deliveryOptimization", "crashDumps", "updateCleanup"] } });
    expect(checkStep(amber!)).toMatchObject({ status: "allowed", tier: 2, admin: true });
    expect(red.map((r) => [r.id, checkStep(r.step)])).toEqual([
      ["windowsOld", expect.objectContaining({ status: "allowed", tier: 3, admin: true })],
      ["recycleBin", expect.objectContaining({ status: "allowed", tier: 3, admin: false })],
    ]);
    expect(stepsTitle([amber!])).toBe("Cleared temporary files, Delivery Optimization files and 2 more");
    expect(stepsTitle([red[0].step])).toBe("Removed the previous version of Windows");
    expect(stepsTitle([red[1].step])).toBe("Emptied the Recycle Bin");
  });

  it("says what Rig can free, and C:'s free space now and once the ticked ones are cleared", () => {
    const tiles = cleanTiles(sizes);
    const ticked = new Set(tiles.filter((t) => t.ticked).map((t) => t.id));
    const w = clearWords(tiles, ticked, { letter: "C:", freeGb: 9 });
    expect(w.headline).toBe("Rig can free about 33 GB");
    expect(w.detail).toBe("C: has 9 GB free.");
    expect(w.tickedGb).toBe(12.2);
    expect(w.afterGb).toBe(21.2);
    // The Recycle Bin on D: frees nothing on C:.
    expect(clearWords(tiles, new Set(["recycleBin"]), { letter: "C:", freeGb: 9 }).afterGb).toBe(11.2);
  });

  it("refuses the previous Windows beside anything else, places that aren't Rig's, and an empty list", () => {
    expect(canonicalNative({ name: "cleanup", places: ["windowsOld", "temp"] })).toMatch(/card of its own/);
    expect(canonicalNative({ name: "cleanup", places: ["C:\\Windows\\Temp"] })).toMatch(/isn't one of the places/);
    expect(canonicalNative({ name: "cleanup", places: [] })).toMatch(/at least one/);
    // Rig's own order, once each, whatever order they came in.
    expect(canonicalNative({ name: "cleanup", places: ["updateCleanup", "temp", "temp"] })).toEqual({ name: "cleanup", places: ["temp", "updateCleanup"] });
  });

  it("shows each place before and after from the helper's lines, and what it freed", () => {
    const op = { name: "cleanup" as const, places: ["temp" as const, "updateCleanup" as const] };
    expect(nativeRows(op, "temp=6.0\nupdateCleanup=?")).toEqual([["Temporary files", "6 GB", "Cleared"], ["Old versions of updates", "Sized by Windows", "Cleared"]]);
    expect(nativeRows(op, "temp=6.0\nupdateCleanup=?", "temp=0.3\nupdateCleanup=?")).toEqual([["Temporary files", "6 GB", "0.3 GB"], ["Old versions of updates", "Sized by Windows", "Cleared"]]);
    expect(cleanupFreed("temp=6.0\ncrashDumps=2.3", "temp=0.3\ncrashDumps=0.0")).toBe(8);
    expect(cleanupFreed("updateCleanup=?", "updateCleanup=?")).toBeNull();
  });
});

describe("sending to the Recycle Bin", () => {
  it("takes the person's own files and folders, with undo, and never Windows', apps' or a whole drive or account", () => {
    expect(recycleBlock("D:\\Videos\\old.mp4")).toBeNull();
    expect(recycleBlock("C:\\Users\\Alex\\Downloads\\Win11.iso")).toBeNull();
    expect(recycleBlock("C:\\Windows\\Temp")).toMatch(/Windows' or your apps' own/);
    expect(recycleBlock("E:\\Program Files (x86)\\Steam")).toMatch(/Windows' or your apps' own/);
    expect(recycleBlock("C:\\ProgramData\\NVIDIA")).toMatch(/Windows' or your apps' own/);
    expect(recycleBlock("C:\\hiberfil.sys")).toMatch(/Windows' own file/);
    expect(recycleBlock("C:\\Users\\Alex")).toMatch(/whole account/);
    expect(recycleBlock("D:\\")).toMatch(/whole drive/);
    expect(recycleBlock("D:\\a\\..\\Windows")).toMatch(/full path/);
    expect(recycleBlock("D:\\Videos\\*.mp4")).toMatch(/full path/);
    expect(recycleBlock("D:\\Videos\\a.mp4:zone")).toMatch(/full path/);
    expect(recycleBlock("D:\\con\\a.mp4")).toMatch(/full path/);
    const send: HelperStep = { kind: "native", op: { name: "recycle", action: "send", paths: ["d:\\Videos\\old.mp4", "D:\\Videos\\Clips"] } };
    expect(checkStep(send)).toMatchObject({ status: "allowed", tier: 2, admin: false });
    expect(canonicalNative({ name: "recycle", action: "send", paths: ["D:\\Videos", "D:\\Videos\\old.mp4"] })).toMatch(/twice/);
    expect(stepsTitle([send])).toBe("Sent 2 items to the Recycle Bin");
  });

  it("keeps what Windows, a store or every app needs, says why, and leaves the person's own things tickable", () => {
    // C:\\ as the worker reads it on a PC with the April 2025 update and the Xbox app.
    const top = cleanSpace({ path: "C:\\", bytes: 9, entries: ["inetpub", "XboxGames", "WindowsApps", "WindowsImageBackup", ".GamingRoot", "Old photos"].map((name, i) => ({ name, kind: name.startsWith(".") ? "file" : "folder", bytes: 100 - i })) });
    expect(top.entries.filter((e) => !e.kept).map((e) => e.name)).toEqual(["Old photos"]);
    const why = (name: string) => top.entries.find((e) => e.name === name)!;
    expect(why("inetpub").kept).toMatch(/security fix.*Microsoft says not to delete it/);
    expect(keptShort(why("inetpub"))).toMatch(/Windows security fix/);
    expect(why("XboxGames").kept).toMatch(/Uninstall a game from its launcher/);
    expect(keptShort(why("XboxGames"))).toMatch(/launcher/);
    // In the folder too, not just at the top.
    expect(recycleBlock("C:\\XboxGames\\Halo Infinite")).toMatch(/launcher/);
    expect(recycleBlock("E:\\Play\\Steam\\steamapps\\common\\Portal 2")).toMatch(/launcher/);
    expect(recycleBlock("C:\\Users\\Alex\\AppData")).toMatch(/apps keep their settings/);
    expect(recycleBlock("C:\\Users\\Alex\\AppData\\Local\\Packages\\Claude_x")).toMatch(/apps keep their settings/);
    expect(recycleBlock("C:\\Users\\Alex\\OneDrive")).toMatch(/online too/);
    expect(recycleBlock("C:\\Users\\Alex\\Documents")).toMatch(/Open it to pick/);
    expect(recycleBlock("C:\\Users\\All Users\\NVIDIA")).not.toBeNull();
    for (const mine of ["C:\\Users\\Alex\\AppData\\Local\\OldApp", "C:\\Users\\Alex\\Documents\\taxes", "C:\\Users\\Alex\\OneDrive\\old.mp4", "D:\\inetpub backup", "D:\\Games\\notes.txt"]) expect(recycleBlock(mine), mine).toBeNull();
  });

  it("shows where the items are before and after, and the bin's size when it's emptied", () => {
    const op = { name: "recycle" as const, action: "send" as const, paths: ["D:\\a.mp4", "D:\\b.mp4"] };
    expect(nativeRows(op, "2 of 2 here, 4.20 GB")).toEqual([["2 items (4.2 GB)", "Their folders", "Recycle Bin"]]);
    expect(nativeRows(op, "2 of 2 here, 4.20 GB", "0 of 2 here")).toEqual([["2 items (4.2 GB)", "Their folders", "Recycle Bin"]]);
    expect(nativeRows(op, "2 of 2 here, 4.20 GB", "1 of 2 here, 2.10 GB")).toEqual([["2 items (4.2 GB)", "Their folders", "1 of 2 in their folders"]]);
    expect(nativeRows({ name: "recycle", action: "empty" }, "37 items, 3.00 GB", "Empty")).toEqual([["Recycle Bin", "37 items, 3 GB", "Empty"]]);
  });
});

describe("the worker's reads, as outside data", () => {
  it("keeps a folder's children biggest first, marks what Rig won't send, and drops what doesn't fit", () => {
    const read = cleanSpace({
      path: "C:\\", bytes: 999,
      entries: [
        { name: "Users", kind: "folder", bytes: 500, files: 9 }, { name: "Windows", kind: "folder", bytes: 300, files: 4 },
        { name: "pagefile.sys", kind: "file", bytes: 100 }, { name: "..\\x", kind: "file", bytes: 5 }, { name: "big.iso", kind: "file", bytes: "lots" },
        { name: "Link", kind: "link", bytes: 0 }, { name: "old.zip", kind: "file", bytes: 50, partial: true },
      ],
    });
    expect(read.entries.map((e) => [e.name, e.bytes, !!e.kept])).toEqual([["Users", 500, true], ["Windows", 300, true], ["pagefile.sys", 100, true], ["old.zip", 50, false], ["Link", 0, true]]);
    expect(read.entries[0].path).toBe("C:\\Users");
    expect(read.partial).toBe(true);
  });

  it("keeps the newest copy first in each set of duplicates, most space first, and never a kept path", () => {
    const read = cleanDupes({
      looked: ["your folders", "D:"],
      groups: [
        { bytes: 100, files: [{ path: "C:\\a\\x.zip", modified: 1 }, { path: "D:\\b\\x.zip", modified: 5 }] },
        { bytes: 60, files: [{ path: "C:\\a\\y.iso", modified: 1 }, { path: "C:\\b\\y.iso", modified: 2 }, { path: "C:\\c\\y.iso", modified: 3 }] },
        { bytes: 900, files: [{ path: "C:\\Windows\\x.dll", modified: 1 }, { path: "C:\\a\\x.dll", modified: 2 }] },
      ],
    });
    expect(read.groups.map((g) => g.files[0].path)).toEqual(["C:\\c\\y.iso", "D:\\b\\x.zip"]);
    expect(read.looked).toEqual(["your folders", "D:"]);
  });

  it("walks up and across a path for the breadcrumb", () => {
    expect(parentPath("C:\\Users\\Alex")).toBe("C:\\Users");
    expect(parentPath("C:\\Users")).toBe("C:\\");
    expect(parentPath("C:\\")).toBeNull();
    expect(pathCrumbs("C:\\Users\\Alex")).toEqual([["C:", "C:\\"], ["Users", "C:\\Users"], ["Alex", "C:\\Users\\Alex"]]);
  });
});

describe("on the demo PCs", () => {
  const atlas = async () => {
    const demo = new DemoClient();
    DemoClient.pace = 0;
    return { demo, id: "demo-atlas" };
  };
  const freeC = async (demo: DemoClient, id: string) => (await demo.machines()).find((p) => p.id === id)!.drives!.find((d) => d.system)!.freeGb!;

  it("clears Windows' caches on Atlas, and C: gains the space", async () => {
    const { demo, id } = await atlas();
    const before = await freeC(demo, id);
    const step: HelperStep = { kind: "native", op: { name: "cleanup", places: ["temp", "deliveryOptimization", "crashDumps", "updateCleanup"] } };
    const preview = await demo.previewStep(id, step);
    expect(preview).toMatchObject({ outcome: "ready", read: "temp=6.0\ndeliveryOptimization=3.9\ncrashDumps=2.3\nupdateCleanup=?" });
    if (preview.outcome !== "ready") return;
    const applied = await demo.applyStep(id, preview.nonce, { by: "you" });
    expect(applied).toMatchObject({ outcome: "applied", result: { after: "temp=0.4\ndeliveryOptimization=0.0\ncrashDumps=0.0\nupdateCleanup=?" } });
    expect(Math.round((await freeC(demo, id)) - before)).toBe(13);
    const tiles = cleanTiles((await demo.cleanupSizes!(id)).sizes);
    expect(tiles.map((t) => t.id)).toEqual(["temp", "updateCleanup", "windowsOld", "recycleBin"]);
  });

  it("sends a file to the Recycle Bin, where it still takes space, and Undo puts it back", async () => {
    const { demo, id } = await atlas();
    const iso = "C:\\Users\\Alex\\Downloads\\Win11_24H2_English_x64 (1).iso";
    const downloads = async () => (await demo.spaceFolder!(id, "C:\\Users\\Alex\\Downloads")).entries.map((e) => e.name);
    expect(await downloads()).toContain("Win11_24H2_English_x64 (1).iso");
    const step: HelperStep = { kind: "native", op: { name: "recycle", action: "send", paths: [iso] } };
    const preview = await demo.previewStep(id, step);
    expect(preview).toMatchObject({ outcome: "ready", read: "1 of 1 here, 5.80 GB" });
    if (preview.outcome !== "ready") return;
    const applied = await demo.applyStep(id, preview.nonce, { by: "you" });
    if (applied.outcome !== "applied") throw new Error(applied.outcome);
    expect(await downloads()).not.toContain("Win11_24H2_English_x64 (1).iso");
    const bin = cleanTiles((await demo.cleanupSizes!(id)).sizes).find((t) => t.id === "recycleBin")!;
    expect(bin.gb).toBe(8.8);
    expect(await demo.undoStep(id, applied.undo.id)).toMatchObject({ outcome: "undone" });
    expect(await downloads()).toContain("Win11_24H2_English_x64 (1).iso");
  });

  it("empties the Recycle Bin, and then can't put back what was in it", async () => {
    const { demo, id } = await atlas();
    const iso = "C:\\Users\\Alex\\Downloads\\ubuntu-24.04.1-desktop-amd64.iso";
    const sent = await demo.previewStep(id, { kind: "native", op: { name: "recycle", action: "send", paths: [iso] } });
    if (sent.outcome !== "ready") throw new Error("not ready");
    const applied = await demo.applyStep(id, sent.nonce, { by: "you" });
    if (applied.outcome !== "applied") throw new Error("not applied");
    const before = await freeC(demo, id);
    const empty = await demo.previewStep(id, { kind: "native", op: { name: "recycle", action: "empty" } });
    expect(empty).toMatchObject({ outcome: "ready", verdict: { tier: 3 } });
    if (empty.outcome !== "ready") return;
    expect(await demo.applyStep(id, empty.nonce, { by: "you" })).toMatchObject({ outcome: "applied", result: { after: "Empty" } });
    expect((await freeC(demo, id)) - before).toBeCloseTo(8.1, 0);
    expect(await demo.undoStep(id, applied.undo.id)).toMatchObject({ outcome: "failed", error: expect.stringMatching(/no longer in the Recycle Bin/) });
  });

  it("finds the same videos, installers and backups in two or three places", async () => {
    const { demo, id } = await atlas();
    const read = await demo.duplicates!(id);
    expect(read.groups.map((g) => `${g.files[0].path.split("\\").pop()} x${g.files.length}`)).toEqual([
      "Steam-backup-BG3.zip x2", "wedding-highlights.mp4 x3", "Win11_24H2_English_x64 (1).iso x2", "Pictures 2023.zip x3",
    ]);
    const pebble = await demo.duplicates!("demo-pebble");
    expect(pebble.groups[0].files.map((f) => f.path.split("\\").pop())).toEqual(["IMG_4410.MOV", "IMG_4410.MOV", "IMG_4410 (1).MOV"]);
  });
});
