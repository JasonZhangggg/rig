// Share a report: the Markdown a person pastes on a forum, and the filter that leaves their personal details out.

import { describe, expect, it } from "vitest";
import { emptyHidden, HIDE_KINDS, reportFileName, REPORT_SECTIONS, scrubText, shareReport, type HideKind, type PC, type PCEvent, type ScrubContext } from "../src";
import { DemoClient } from "../src/demo";

const all = new Set<HideKind>(HIDE_KINDS.map((k) => k.id));
const scrub = (text: string, ctx: Partial<ScrubContext> = {}, hide: ReadonlySet<HideKind> = all) => {
  const tally = emptyHidden();
  const out = scrubText(text, { pcNames: [], userNames: [], serials: [], ...ctx }, hide, tally);
  return { out, tally };
};

describe("the privacy filter", () => {
  it("leaves out the PC's name, and the names Windows gives a new PC", () => {
    const { out, tally } = scrub("Atlas turned off. ATLAS rebooted. Atlassian is an app. Reported by DESKTOP-4K2J8QP.", { pcNames: ["Atlas"] });
    expect(out).toBe("[PC name] turned off. [PC name] rebooted. Atlassian is an app. Reported by [PC name].");
    expect(tally.pcName).toBe(3);
  });

  it("leaves out the user name in a path, and the same name wherever else it shows", () => {
    const { out, tally } = scrub("Faulting module path: C:\\Users\\jason\\AppData\\Local\\Discord\\app.exe, run by jason", {});
    expect(out).toBe("Faulting module path: C:\\Users\\[user]\\AppData\\Local\\Discord\\app.exe, run by [user]");
    expect(tally.path).toBe(1);
    expect(tally.userName).toBe(1);
    expect(scrub("C:/Users/Jason Zhang/Desktop/game.log").out).toBe("C:/Users/[user]/Desktop/game.log");
  });

  it("keeps Windows' shared folders, which name no one", () => {
    const { out, tally } = scrub("C:\\Users\\Public\\Documents and C:\\Users\\Default\\NTUSER.DAT");
    expect(out).toBe("C:\\Users\\Public\\Documents and C:\\Users\\Default\\NTUSER.DAT");
    expect(tally.path).toBe(0);
  });

  it("leaves out an account written as PC\\user, and names the person gave", () => {
    const { out, tally } = scrub("Started by DESKTOP-4K2J8QP\\jzhang. Jason Zhang asked.", { userNames: ["Jason Zhang"] });
    expect(out).toBe("Started by [PC name]\\[user]. [user] asked.");
    expect(tally.userName).toBe(2);
  });

  it("leaves out serial numbers, labelled or known", () => {
    const { out, tally } = scrub("Serial number: S6B2NJ0R123456. S/N WX12A3456789. Disk 2K4719ABCDEF.", { serials: ["2K4719ABCDEF"] });
    expect(out).toBe("Serial number: [serial]. S/N [serial]. Disk [serial].");
    expect(tally.serial).toBe(3);
  });

  it("leaves out IPv4 and IPv6 addresses but keeps version numbers", () => {
    const { out, tally } = scrub("Router 192.168.1.1, PC 10.0.0.23, v6 fe80::1c2b:3a4d:5e6f:7a8b%12 and 2001:db8:85a3::8a2e:370:7334. Driver 32.0.15.6590, Windows 10.0.26100.2605, BIOS 1.2.3.");
    expect(out).toBe("Router [IP address], PC [IP address], v6 [IP address] and [IP address]. Driver 32.0.15.6590, Windows 10.0.26100.2605, BIOS 1.2.3.");
    expect(tally.ip).toBe(4);
  });

  it("leaves out MAC addresses", () => {
    const { out, tally } = scrub("Adapter 3C-7C-3F-1A-2B-9D and a4:83:e7:12:34:56.");
    expect(out).toBe("Adapter [MAC address] and [MAC address].");
    expect(tally.mac).toBe(2);
  });

  it("leaves out email addresses", () => {
    const { out, tally } = scrub("Signed in as jason@example.com.");
    expect(out).toBe("Signed in as [email].");
    expect(tally.email).toBe(1);
  });

  it("keeps a kind the person chose to share", () => {
    expect(scrub("Atlas at 192.168.1.20", { pcNames: ["Atlas"] }, new Set<HideKind>(["ip"])).out).toBe("Atlas at [IP address]");
  });
});

describe("the report", () => {
  const pc = {
    id: "p", name: "Atlas", kind: "tower", accent: "", nickname: "", os: "Windows 11 Pro 24H2", health: 90, lastSync: "", online: true, summary: "",
    seenAt: "2026-12-20T12:00:00Z",
    parts: {
      cpu: { name: "AMD Ryzen 7 7800X3D", type: "Processor and cooler", modelSource: "library", temp: 46, tempMax: 71, limit: 89, load: 6, specs: [["Cores", "8 cores, 16 threads"], ["Slows down at", "89°C"]], manual: [] },
      ssd: { name: "Samsung 990 PRO 2 TB", type: "Storage", modelSource: "library", specs: [["Size", "1.8 TB"], ["Serial number", "S6B2NJ0R123456"]], manual: [] },
      case: { name: "Your case", type: "Case", modelSource: "generic", specs: [["Model", "Not set yet"]], manual: [] },
    },
  } as unknown as PC;
  const now = Date.parse("2026-12-20T12:00:00Z");
  const events: PCEvent[] = [
    { t: now - 2 * 864e5, log: "System", source: "Microsoft-Windows-WER-SystemErrorReporting", id: 1001, level: "error", kind: "crash", message: "The computer has rebooted from a bugcheck. The bugcheck was: 0x00000116 (0xffff, 0x0). A dump was saved in: C:\\Windows\\MEMORY.DMP." },
    { t: now - 3 * 864e5, log: "Application", source: "Application Error", id: 1000, level: "error", kind: "crash", message: "Faulting application name: game.exe, faulting module name: C:\\Users\\jason\\mods\\hook.dll, exception code: 0xc0000005" },
    { t: now - 40 * 864e5, log: "System", source: "Microsoft-Windows-Kernel-Power", id: 41, level: "critical", kind: "shutdown", message: "old" },
  ];

  it("prints each section the person picked, with the blue screen's stop code, in tables that paste on Reddit", () => {
    const r = shareReport({ pc, events, changes: [], now }, REPORT_SECTIONS.map((s) => s.id));
    expect(r.markdown).toContain("## My PC: Windows 11 Pro 24H2");
    expect(r.markdown).toContain("| Processor | AMD Ryzen 7 7800X3D | Cores: 8 cores, 16 threads |");
    expect(r.markdown).toContain("| Processor | 46°C | 71°C | 89°C | 6% |");
    expect(r.markdown).toContain("Stop code 0x116 VIDEO_TDR_FAILURE");
    expect(r.markdown).toContain("2 in all: 1 × Windows crashed (blue screen), 1 × game.exe crashed.");
    // Older than 30 days: left out.
    expect(r.markdown).not.toContain("Kernel-Power 41");
    expect(r.markdown).not.toContain("Your case");
    expect(r.markdown).toMatch(/\|---\|---\|---\|/);
  });

  it("leaves the personal details out of every section, and says what it left out", () => {
    const r = shareReport({ pc, events, changes: [], now }, REPORT_SECTIONS.map((s) => s.id));
    expect(r.markdown).not.toMatch(/S6B2NJ0R123456|jason|Atlas/);
    expect(r.markdown).toContain("in C:\\Users\\[user]\\mods\\hook.dll");
    expect(r.hidden.serial).toBe(1);
    expect(r.hidden.path).toBe(1);
    expect(r.markdown).toMatch(/Left out: PC name, user names, serial numbers, IP addresses, MAC addresses, file paths with your user name, email addresses\._$/);
  });

  it("prints only what's picked", () => {
    const r = shareReport({ pc, events, changes: [], now }, ["windows"]);
    expect(r.markdown).toContain("### Windows");
    expect(r.markdown).not.toContain("### Parts");
    expect(r.markdown).not.toContain("### Crashes");
    expect(r.counts.windows).toBe(2);
  });

  it("names its file by the day", () => {
    expect(reportFileName(now)).toBe("pc-report-2026-12-20.md");
  });

  it("reads the demo PC end to end", async () => {
    const c = new DemoClient();
    const p = (await c.machines())[0];
    const live = await new Promise<PC>((res) => { const stop = c.watch(p.id, (x) => { res(x); queueMicrotask(() => stop()); }); });
    const drivers = await c.drivers!(p.id);
    const r = shareReport({ pc: live, events: await c.events(p.id), changes: await c.changes(p.id), drivers: drivers.kind === "done" ? drivers.read : null, now: Date.now() }, REPORT_SECTIONS.map((s) => s.id));
    expect(r.markdown).toContain("NVIDIA GeForce RTX 4070 SUPER");
    expect(r.markdown).toContain("### Drivers");
    expect(r.markdown).not.toContain(live.name);
    // The demo's Discord crash names its module by a path in the user's folder: the folder's name is left out.
    expect(r.markdown).toContain("in C:\\Users\\[user]\\AppData\\Local\\Discord");
    expect(r.markdown).not.toContain("Alex");
    expect(r.hidden.path).toBe(1);
  });

  // It named the second drive in the first one's specs and left a third out.
  it("lists every drive the PC has among its parts", async () => {
    const forge = (await new DemoClient({ optane: true }).machines()).find((m) => m.id === "demo-forge")!;
    const rows = shareReport({ pc: forge, events: [], changes: [], now: Date.now() }, ["parts"]).markdown.split("\n").filter((l) => l.startsWith("| Storage"));
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatch(/Seagate FireCuda 520 1 TB \| Size: 931 GB; Type: NVMe SSD/);
    expect(rows[1]).toBe("| Storage | Crucial MX500 | 466 GB SATA SSD, D: |");
    expect(rows[2]).toBe("| Storage | Intel Optane Memory M10 | 13 GB NVMe SSD |");
  });
});
