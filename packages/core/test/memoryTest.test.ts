// Windows' memory test and the disk conversion to GPT: Rig's checks of the two ops, the result read from Windows' log,
// and the boot read the BIOS tab shows.
import { describe, expect, it } from "vitest";
import {
  askTitle, bootState, checkStep, classifyEvent, lastMemoryTest, memoryCrashes, memoryTest, memoryTestChip, memoryTestFact, nativeRows, parseBootDisk, stepsTitle,
  type PCEvent, type RawEvent,
} from "../src";
import { DEMO_SYSTEM_DISK, DemoClient, demoBootCards, demoPreview, demoStep } from "../src/demo";

DemoClient.pace = 0;

const NOW = Date.UTC(2026, 11, 20, 12, 0);
const DAY = 864e5;
const ev = (ago: number, source: string, id: number, message = "", level: RawEvent["level"] = "error"): PCEvent =>
  ({ t: NOW - ago, log: "System", source, id, level, message, kind: classifyEvent({ source, id, message }) });
const result = (ago: number, id: number, message = "") => ev(ago, "Microsoft-Windows-MemoryDiagnostics-Results", id, message, id === 1202 || id === 1102 ? "error" : "info");
const blueScreen = (ago: number, code: string) => [
  ev(ago, "Microsoft-Windows-WER-SystemErrorReporting", 1001, `The computer has rebooted from a bugcheck. The bugcheck was: ${code} (0x0, 0x0).`),
  ev(ago + 20_000, "BugCheck", 1001, `The computer has rebooted from a bugcheck. The bugcheck was: ${code} (0x0, 0x0).`),
];
const native = (op: object) => checkStep({ kind: "native", op } as never);

describe("the memory test op", () => {
  it("is a red card that needs Windows' prompt, for the next restart or a restart now, and takes nothing else", () => {
    for (const when of ["nextRestart", "restartNow"]) {
      const v = native({ name: "memoryTest", when, bcd: "/set {bootmgr} path x" });
      expect(v).toMatchObject({ status: "allowed", tier: 3, admin: true });
    }
    expect(native({ name: "memoryTest", when: "tomorrow" })).toMatchObject({ status: "refused", refused: "when must be nextRestart or restartNow." });
    expect(native({ name: "memoryTest" })).toMatchObject({ status: "refused" });
  });

  it("names itself in the changes log and as a question", () => {
    expect(stepsTitle([{ kind: "native", op: { name: "memoryTest", when: "nextRestart" } }])).toBe("Set Windows' memory test for the next restart");
    expect(askTitle("Restarted to test memory")).toBe("Restart to test memory");
  });

  it("shows the next restart before and after, as the helper reads it", () => {
    expect(nativeRows({ name: "memoryTest", when: "nextRestart" }, "Next restart: Starts Windows", "Next restart: Tests memory, then starts Windows"))
      .toEqual([["Next restart", "Windows", "Memory test first"]]);
    expect(nativeRows({ name: "memoryTest", when: "restartNow" })).toEqual([["Next restart", "Windows", "Memory test first"]]);
    expect(nativeRows({ name: "memoryTest", when: "nextRestart" }, "Next restart: Starts something else once")).toEqual([["Next restart", "Something else once", "Memory test first"]]);
  });
});

describe("the disk conversion op", () => {
  it("is a red card that needs Windows' prompt, naming one disk by number and serial", () => {
    expect(native({ name: "convertToGpt", disk: 0, serial: "S6B0NL0W123456" })).toMatchObject({ status: "allowed", tier: 3, admin: true });
    expect(native({ name: "convertToGpt", disk: 64, serial: "x" })).toMatchObject({ status: "refused" });
    expect(native({ name: "convertToGpt", disk: "0", serial: "x" })).toMatchObject({ status: "refused" });
    expect(native({ name: "convertToGpt", disk: 0, serial: "bad\nserial" })).toMatchObject({ status: "refused" });
  });

  it("shows the disk's layout before and after, as the helper reads it", () => {
    expect(nativeRows({ name: "convertToGpt", disk: 0, serial: "x" }, "Disk 0 (Samsung SSD): MBR\nBoot mode: legacy BIOS", "Disk 0 (Samsung SSD): GPT\nBoot mode: legacy BIOS"))
      .toEqual([["Disk 0 layout", "MBR", "GPT"]]);
    expect(askTitle(stepsTitle([{ kind: "native", op: { name: "convertToGpt", disk: 0, serial: "x" } }]))).toBe("Convert the system disk to GPT");
  });
});

describe("the memory test's result in Windows' log", () => {
  it("reads the verdict by the event's id, whatever language its words are in", () => {
    expect(memoryTest(result(0, 1201, "La mémoire ne présente aucune erreur."))).toBe("passed");
    expect(memoryTest(result(0, 1101))).toBe("passed");
    expect(memoryTest(result(0, 1202, "Des erreurs matérielles"))).toBe("failed");
    expect(memoryTest(result(0, 1102))).toBe("failed");
    // Another id falls back to the words.
    expect(memoryTest(result(0, 1203, "The Windows Memory Diagnostic tested the computer's memory and detected no errors"))).toBe("passed");
    expect(memoryTest(ev(0, "Display", 1201, "no errors"))).toBeNull();
  });

  it("takes the newest result, and says it as the memory page's chip", () => {
    const last = lastMemoryTest([result(20 * DAY, 1202), result(DAY, 1201)]);
    expect(last).toEqual({ verdict: "passed", t: NOW - DAY });
    expect(memoryTestChip(last!)).toMatchObject({ tone: "ok", text: "No memory errors found, Dec 19" });
    expect(memoryTestChip({ verdict: "failed", t: NOW })).toMatchObject({ tone: "bad", text: "Windows found memory errors" });
    expect(lastMemoryTest([])).toBeNull();
  });

  it("counts blue screens in the last month whose code points at memory, once each", () => {
    const events = [...blueScreen(2 * DAY, "0x0000001a"), ...blueScreen(5 * DAY, "0x00000050"), ...blueScreen(3 * DAY, "0x00000116"), ...blueScreen(40 * DAY, "0x0000001a")];
    expect(memoryCrashes(events, NOW)).toEqual([
      { t: NOW - 2 * DAY, code: "0x1A MEMORY_MANAGEMENT" },
      { t: NOW - 5 * DAY, code: "0x50 PAGE_FAULT_IN_NONPAGED_AREA" },
    ]);
  });

  it("gives Ask the result and the memory crashes in Rig's own words", () => {
    expect(memoryTestFact([result(DAY, 1202, "anything"), ...blueScreen(2 * DAY, "0x0000001a")], NOW)).toEqual({ last: { t: NOW - DAY, result: "errors found" }, memoryCrashes30Days: 1 });
    expect(memoryTestFact(blueScreen(2 * DAY, "0x0000001a"), NOW)).toEqual({ last: "none in Windows' log", memoryCrashes30Days: 1 });
    expect(memoryTestFact([], NOW)).toBeUndefined();
  });
});

describe("how Windows starts", () => {
  const read = (boot: object) => parseBootDisk(JSON.stringify({ driveEncryption: "off", secureBoot: "not supported", boot }));
  const disk = (style: string) => ({ number: 0, style, serial: "S6B0", name: "Samsung SSD" });

  it("reads the firmware read's boot part, and nothing from a helper before it", () => {
    expect(read({ mode: "legacy", systemDisk: disk("mbr"), gptCheck: { ok: true, code: 0, says: "Windows' check passed: this disk can be converted." }, memoryTest: "set" }))
      .toEqual({ bootMode: "legacy", disk: { number: 0, style: "mbr", serial: "S6B0", name: "Samsung SSD" }, gptCheck: { ok: true, code: 0, says: "Windows' check passed: this disk can be converted." }, encryption: "off", memoryTest: "set", secureBoot: "not supported" });
    expect(parseBootDisk(JSON.stringify({ tpm: "on" }))).toBeNull();
    expect(parseBootDisk("not json")).toBeNull();
    expect(read({ mode: "legacy", systemDisk: { number: 99, style: "mbr", serial: "x" } })?.disk).toBeUndefined();
  });

  it("puts the PC on the track to Secure Boot and Windows 11", () => {
    expect(bootState(read({ mode: "uefi", systemDisk: disk("gpt") }))).toBe("ready");
    expect(bootState(read({ mode: "legacy", systemDisk: disk("mbr"), gptCheck: { ok: true, code: 0, says: "" } }))).toBe("convert");
    expect(bootState(read({ mode: "legacy", systemDisk: disk("mbr") }))).toBe("convert");
    expect(bootState(read({ mode: "legacy", systemDisk: disk("mbr"), gptCheck: { ok: false, code: 7, says: "" } }))).toBe("blocked");
    expect(bootState(read({ mode: "legacy", systemDisk: disk("gpt") }))).toBe("switch");
    expect(bootState(read({ mode: "not known" }))).toBe("unknown");
    expect(bootState(null)).toBe("unknown");
  });
});

describe("the demo", () => {
  it("has Atlas start the older way from an MBR disk until its card converts it", async () => {
    const demo = new DemoClient();
    expect(await demo.bootDisk("demo-atlas")).toMatchObject({ bootMode: "legacy", disk: { style: "mbr" }, gptCheck: { ok: true } });
    expect(bootState(await demo.bootDisk("demo-comet"))).toBe("ready");
    const card = demoBootCards.find((c) => c.key === "convertToGpt")!;
    expect(demoStep(card)).toEqual({ kind: "native", op: { name: "convertToGpt", disk: DEMO_SYSTEM_DISK.number, serial: DEMO_SYSTEM_DISK.serial } });
    const p = await demo.previewStep("demo-atlas", demoStep(card));
    expect(p).toMatchObject({ outcome: "ready", verdict: { tier: 3 } });
    if (p.outcome !== "ready") return;
    expect(await demo.applyStep("demo-atlas", p.nonce, { title: "Converted the system disk to GPT", by: "you" })).toMatchObject({ outcome: "applied" });
    expect(bootState(await demo.bootDisk("demo-atlas"))).toBe("switch");
  });

  it("logs a memory test with no errors after the demo restarts to test memory, and none before", async () => {
    const demo = new DemoClient();
    expect(lastMemoryTest(await demo.events("demo-atlas"))).toBeNull();
    const card = demoBootCards.find((c) => c.key === "memoryTestNow")!;
    expect(demoPreview(card)).toMatchObject({ outcome: "ready", verdict: { tier: 3 } });
    const p = await demo.previewStep("demo-atlas", demoStep(card));
    if (p.outcome !== "ready") throw new Error("not ready");
    await demo.applyStep("demo-atlas", p.nonce, { title: "Restarted to test memory", by: "you" });
    expect(lastMemoryTest(await demo.events("demo-atlas"))).toMatchObject({ verdict: "passed" });
    // The restart has, in the demo, already happened, so nothing waits for the next one.
    expect((await demo.bootDisk("demo-atlas"))?.memoryTest).toBe("not set");
  });
});
