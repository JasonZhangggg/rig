import { describe, expect, it } from "vitest";
import { canonicalNative, cardTier, checkStep, nativeRows, stepsTitle, type HelperStep, type PC } from "../src";
import { checkScript } from "../src/check";
import { canonicalDiskSetup, diskLine, diskSetupOp, diskStateWords, doneWords, freeLetters, plannedWords } from "../src/diskSetup";
import { driveMaps } from "../src/drives";
import { DEMO_NEW_DRIVE, DemoClient } from "../src/demo";
import type { Disk, Inventory } from "../src/telemetry";

DemoClient.pace = 0;

const op = (extra: Record<string, unknown> = {}) => ({ name: "diskSetup", disk: 1, serial: "S7GCNX0W123456", style: "gpt", fs: "ntfs", label: "Data", ...extra });
const step = (extra: Record<string, unknown> = {}) => ({ kind: "native", op: op(extra) }) as unknown as HelperStep;

// The helper's own lines, word for word: helper/RigHelper/DiskSetup.cs checks it writes these same strings.
const BEFORE = "Disk 1 (Samsung SSD 990 EVO 1TB): not set up; 1000204886016 bytes; serial S7GCNX0W123456";
const AFTER = 'Disk 1 (Samsung SSD 990 EVO 1TB): E: "Data", NTFS, 931.3 GB free of 931.4 GB; 1000204886016 bytes; serial S7GCNX0W123456';

describe("setting up a new drive: the op", () => {
  it("keeps only its own fields, written one way", () => {
    expect(canonicalNative({ ...op(), serial: " S7GCNX0W123456 ", label: " Data ", letter: "e:", script: "format c: /q", partition: 2 }))
      .toEqual({ name: "diskSetup", disk: 1, serial: "S7GCNX0W123456", style: "gpt", fs: "ntfs", label: "Data", letter: "E" });
    // No letter: Windows gives the next free one. No style: always GPT.
    expect(canonicalNative({ name: "diskSetup", disk: 2, serial: "X1", fs: "exfat", label: "" })).toEqual({ name: "diskSetup", disk: 2, serial: "X1", style: "gpt", fs: "exfat", label: "" });
  });

  it("refuses what isn't a new drive's setup, in plain words", () => {
    const no = (extra: Record<string, unknown>) => canonicalDiskSetup(op(extra));
    expect(no({ letter: "C" })).toMatch(/from D to Z/);
    expect(no({ letter: "AB" })).toMatch(/from D to Z/);
    expect(no({ fs: "fat32" })).toBe("fs must be ntfs or exfat.");
    expect(no({ style: "mbr" })).toBe("style must be gpt: Rig sets up a drive as GPT only.");
    expect(no({ serial: "" })).toMatch(/^Windows doesn't report this drive's serial number/);
    expect(no({ serial: undefined })).toMatch(/serial number/);
    expect(no({ disk: "1" })).toMatch(/disk number/);
    expect(no({ disk: 1.5 })).toMatch(/disk number/);
    expect(no({ disk: -1 })).toMatch(/disk number/);
    expect(no({ label: "C:Data" })).toMatch(/not " \* \/ : < > \? \\ or \|/);
    expect(no({ fs: "exfat", label: "Twelve chars" })).toBe("The name can be at most 11 characters with exFAT.");
    expect(no({ label: "A".repeat(33) })).toBe("The name can be at most 32 characters with NTFS.");
  });

  it("is always Rig's strongest check, needs Windows' prompt, and asks for the typed word after outside text", () => {
    expect(checkStep(step())).toMatchObject({ status: "allowed", tier: 3, admin: true });
    expect(cardTier([step()])).toBe(3);
    const v = checkStep(step());
    expect(v.status === "allowed" && v.reasons).toEqual([
      "Windows writes a new partition table and file system on the drive.",
      "Rig checked the drive is empty, and checks again right before it runs. It never sets up a drive with anything on it.",
    ]);
    expect(checkStep(step(), { tainted: true })).toMatchObject({ status: "allowed", tier: 3, reasons: expect.arrayContaining([expect.stringContaining("asks you to type the word")]) });
    expect(checkStep(step({ letter: "C" }))).toMatchObject({ status: "refused" });
  });

  it("leaves the disk commands on red cards the helper checks, and diskpart and format refused", () => {
    for (const script of ["Initialize-Disk -Number 1 -PartitionStyle GPT", "New-Partition -DiskNumber 1 -UseMaximumSize", "Format-Volume -DriveLetter E -FileSystem NTFS", "Clear-Disk -Number 1 -RemoveData"]) {
      expect(checkScript(script, "run"), script).toMatchObject({ status: "allowed", tier: 3 });
    }
    for (const script of ["diskpart /s x.txt", "format E: /q"]) expect(checkScript(script, "run"), script).toMatchObject({ status: "refused" });
  });

  it("reads the helper's lines into the card's words, before and after", () => {
    expect(diskLine(BEFORE)).toEqual({ disk: 1, model: "Samsung SSD 990 EVO 1TB", state: "raw", bytes: 1000204886016, serial: "S7GCNX0W123456" });
    expect(diskLine(AFTER)?.volume).toEqual({ letter: "E", label: "Data", fs: "NTFS", freeGb: 931.3, sizeGb: 931.4 });
    expect(diskStateWords(diskLine(BEFORE))).toBe("Not set up");
    expect(diskStateWords(diskLine(AFTER))).toBe("E: Data, NTFS");
    expect(diskStateWords(diskLine("Disk 3 (X): set up as GPT, no partitions; 5 bytes; serial Y"))).toBe("Empty, no partitions");
    expect(diskStateWords(diskLine("Disk 3 (X): has partitions; 5 bytes; serial Y"))).toBe("Has partitions");
    expect(diskLine("nonsense")).toBeNull();
    const o = canonicalDiskSetup(op({ letter: "E" })) as Exclude<ReturnType<typeof canonicalDiskSetup>, string>;
    expect(nativeRows(o)).toEqual([["Disk 1", "Not set up", "E: Data, NTFS"]]);
    expect(nativeRows(o, BEFORE, AFTER)).toEqual([["Disk 1", "Not set up", "E: Data, NTFS"]]);
    expect(plannedWords({ fs: "exfat", label: "Travel" })).toBe("Next free letter, Travel, exFAT");
    expect(doneWords(o, AFTER)).toBe("Disk 1 is now E: Data, NTFS, with 931 GB free. It shows in File Explorer.");
    expect(stepsTitle([step({ letter: "E" })])).toBe("Set up Disk 1 as E: (Data)");
    expect(stepsTitle([step()])).toBe("Set up Disk 1 as a new drive (Data)");
  });
});

describe("setting up a new drive: the storage map", () => {
  const inv = (disks: Disk[], volumes: Inventory["volumes"]) => ({ disks, volumes }) as Pick<Inventory, "disks" | "volumes">;
  const sys: Disk = { model: "Samsung SSD 990 PRO 2TB", sizeGb: 2000, media: "nvme", number: 0 };

  it("marks a drive Windows sees but that isn't set up, with its number and serial", () => {
    const maps = driveMaps(inv([sys, DEMO_NEW_DRIVE], [{ letter: "C:", label: "Windows", sizeGb: 1862, freeGb: 700, disk: 0 }]), null);
    const fresh = maps.find((d) => d.blank)!;
    expect(fresh.blank).toEqual({ disk: 2, serial: "S7U4NJ0X402183R", bytes: 1_000_204_886_016, style: "raw" });
    expect(fresh.volumes).toEqual([]);
    expect(maps[0].blank).toBeUndefined();
    // A drive that has a volume isn't new, whatever an older reading said.
    expect(driveMaps(inv([sys, DEMO_NEW_DRIVE], [{ letter: "E:", sizeGb: 931, freeGb: 931, disk: 2 }]), null).some((d) => d.blank)).toBe(false);
  });

  it("offers the letters not in use, and makes the op from the person's choices", () => {
    const maps = driveMaps(inv([sys, DEMO_NEW_DRIVE], [{ letter: "C:", sizeGb: 1862, freeGb: 700, disk: 0 }, { letter: "D:", sizeGb: 100, freeGb: 50 }]), null);
    expect(freeLetters(maps).slice(0, 3)).toEqual(["E", "F", "G"]);
    const fresh = maps.find((d) => d.blank)!;
    expect(diskSetupOp(fresh, { fs: "ntfs", label: "Games", letter: "E" })).toEqual({ name: "diskSetup", disk: 2, serial: "S7U4NJ0X402183R", style: "gpt", fs: "ntfs", label: "Games", letter: "E" });
    expect(diskSetupOp(maps[0], { fs: "ntfs", label: "Games" })).toBe("This drive is already set up.");
  });
});

describe("setting up a new drive: the demo answers like the helper", () => {
  // watch answers straight away with the PC as it is now.
  const view = (demo: DemoClient) => new Promise<PC>((res) => { let got = false; const off = demo.watch("demo-atlas", (pc) => { if (!got) { got = true; res(pc); } }); setTimeout(off, 0); });
  const newStep = (extra: Record<string, unknown> = {}) => ({ kind: "native", op: { name: "diskSetup", disk: 2, serial: "S7U4NJ0X402183R", style: "gpt", fs: "ntfs", label: "Games", letter: "E", ...extra } }) as unknown as HelperStep;

  it("reads the new drive, sets it up, and the map then shows it with its letter and free space", async () => {
    const demo = new DemoClient({ newDrive: true });
    expect((await view(demo)).drives?.find((d) => d.blank)?.model).toMatch(/990 EVO Plus/);
    const preview = await demo.previewStep("demo-atlas", newStep());
    expect(preview).toMatchObject({ outcome: "ready", read: "Disk 2 (Samsung SSD 990 EVO Plus 1TB): not set up; 1000204886016 bytes; serial S7U4NJ0X402183R", verdict: { tier: 3, admin: true } });
    if (preview.outcome !== "ready") return;
    const applied = await demo.applyStep("demo-atlas", preview.nonce, { by: "you", title: "Set up the new drive" });
    expect(applied.outcome).toBe("applied");
    if (applied.outcome !== "applied") return;
    expect(diskStateWords(diskLine(applied.result.after))).toBe("E: Games, NTFS");
    const drive = (await view(demo)).drives!.find((d) => d.volumes.some((v) => v.startsWith("E:")))!;
    expect(drive.blank).toBeUndefined();
    expect(drive.volumes).toEqual(["E: Games"]);
    expect(drive.freeGb).toBeGreaterThan(900);
    // In the changes log, with the drive's state before and after.
    expect((await demo.changes("demo-atlas"))[0]).toMatchObject({ title: "Set up the new drive", tier: 3, diff: [["Disk 2", "Not set up", "E: Games, NTFS"]] });
    // It's not new any more, so a second setup is refused.
    expect(await demo.previewStep("demo-atlas", newStep())).toMatchObject({ outcome: "refused", verdict: { refused: expect.stringMatching(/already has partitions/) } });
    // A nonce works once.
    expect((await demo.applyStep("demo-atlas", preview.nonce, { by: "you" })).outcome).toBe("expired");
  });

  it("refuses another drive's serial, a letter in use, and the drive Windows starts from", async () => {
    const demo = new DemoClient({ newDrive: true });
    expect(await demo.previewStep("demo-atlas", newStep({ serial: "S7U4NJ0X999999X" }))).toMatchObject({ outcome: "refused", verdict: { refused: expect.stringMatching(/serial number is different/) } });
    expect(await demo.previewStep("demo-atlas", newStep({ letter: "D" }))).toMatchObject({ outcome: "refused", verdict: { refused: "D: is already used by another drive. Pick another letter." } });
    expect(await demo.previewStep("demo-atlas", newStep({ disk: 0 }))).toMatchObject({ outcome: "refused", verdict: { refused: expect.stringMatching(/starts from/) } });
  });

  it("has no new drive unless asked", async () => {
    expect((await view(new DemoClient())).drives?.some((d) => d.blank)).toBe(false);
  });
});
