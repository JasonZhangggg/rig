import { describe, expect, it } from "vitest";
import type { ManualTarget } from "@rig/core";
import { excerpt, findManualAddress, manualQuestion } from "../src/manuals";
import { fakeClaude } from "../src/testing";

const board: ManualTarget = { part: "board", kind: "motherboard", maker: "ASUS", model: "ROG STRIX B650-A GAMING WIFI", source: "detected" };
const URL_ = "https://dlcdnets.asus.com/pub/ASUS/mb/E21369_ROG_STRIX_B650-A_GAMING_WIFI_UM.pdf";
const report = (input: Record<string, unknown>) => ({ tool: { name: "report_manual", input } });

describe("finding a manual's address", () => {
  it("gives the address and title Claude found on the maker's site", async () => {
    const claude = fakeClaude([report({ found: true, url: ` ${URL_} `, title: "ROG STRIX B650-A GAMING WIFI user manual" })]);
    expect(await findManualAddress(claude.client, board)).toEqual({ url: URL_, title: "ROG STRIX B650-A GAMING WIFI user manual" });
    expect(JSON.stringify(claude.seen[0].messages)).toContain("asus.com (subdomains count)");
  });

  it("tells Claude why an address off the maker's site can't be used, and takes the next one", async () => {
    const claude = fakeClaude([report({ found: true, url: "https://manualslib.example.com/asus.pdf" }), report({ found: true, url: URL_ })]);
    expect(await findManualAddress(claude.client, board)).toEqual({ url: URL_, title: "ASUS ROG STRIX B650-A GAMING WIFI user manual" });
    expect(JSON.stringify(claude.seen[1].messages)).toContain("manualslib.example.com isn't ASUS's own site");
  });

  it("passes each address through the caller's check, and says nothing was found when Claude gives up", async () => {
    const claude = fakeClaude([report({ found: true, url: URL_ }), report({ found: false })]);
    const asked: string[] = [];
    const found = await findManualAddress(claude.client, board, { check: async (c) => { asked.push(c.url); return "That address isn't a PDF file."; } });
    expect(found).toBeNull();
    expect(asked).toEqual([URL_]);
    expect(JSON.stringify(claude.seen[1].messages)).toContain("Rig can't use that address: That address isn't a PDF file.");
  });

  it("asks for an MSI board by its name on the box, with MSI's code beside it to search for", () => {
    const q = manualQuestion({ part: "motherboard", kind: "motherboard", maker: "MSI", model: "Z370-A PRO", code: "MS-7B48", source: "detected" });
    expect(q).toContain("Model: Z370-A PRO\n");
    expect(q).toContain("code for this model: MS-7B48");
    expect(q).toContain("msi.com (subdomains count)");
    // A board that gave Windows only its code: Rig says so, so Claude finds which board it is first.
    expect(manualQuestion({ part: "motherboard", kind: "motherboard", maker: "MSI", model: "MS-7B48", code: "MS-7B48", source: "detected" })).toContain("not its name on the box");
  });

  it("tells Claude where a board maker keeps its manuals, so a search finds names Rig can't work out", () => {
    const gb = manualQuestion({ part: "motherboard", kind: "motherboard", maker: "Gigabyte", model: "Z790 UD AX", source: "detected" });
    expect(gb).toContain("download.gigabyte.com/FileList/Manual/");
    expect(gb).toContain("series");
    expect(manualQuestion({ part: "motherboard", kind: "motherboard", maker: "MSI", model: "Z370-A PRO", source: "detected" })).toContain("download.msi.com/archive/mnu_exe/mb/");
    // Only for boards, and only for makers with such a folder.
    expect(manualQuestion({ part: "gpu", kind: "gpu", maker: "Gigabyte", model: "RTX 4070 WINDFORCE", source: "detected" })).not.toContain("FileList");
    expect(manualQuestion({ part: "motherboard", kind: "motherboard", maker: "Dell", model: "0K3CM7", source: "detected" })).not.toContain("keeps board manuals");
  });
});

describe("the page excerpt the chat quotes", () => {
  const filler = (n: number) => "Lorem ipsum dolor sit amet. ".repeat(Math.ceil(n / 28)).slice(0, n);
  const page = `This manual explains the board and how to install it. ${filler(300)} Connect the CPU fan to the CPU_FAN header. ${filler(2000)} Front panel header (F_PANEL): pin 1 is power LED+, pin 2 is HDD LED+. ${filler(1500)}`;

  it("shows the part of the page that answers the question, not the first common word", () => {
    const shown = excerpt(page, "How do I connect the front panel header?");
    expect(shown).toContain("pin 1 is power LED+");
  });

  it("still starts at the top when the question's words are only there", () => {
    expect(excerpt(page, "install the board")).toMatch(/^This manual explains/);
  });
});
