import { describe, expect, it } from "vitest";
import { addressProblem, parseSavedIndex, pickSavedManual, savedCopy, savedIndexQueries, savedIndexWarmQueries, savedOriginal } from "../src";

// Names as the Archive's index listed them for MSI's and Gigabyte's manual folders, Dec 17 2026.
const msiIndex = [
  "https://download-2.msi.com/archive/mnu_exe/mb/B760MMORTAR_WIFI_MAXWIFI.pdf 20240311000000",
  "http://download.msi.com/archive/mnu_exe/mb/MAGX570STOMAHAWKMAXWIFI_TORPEDOMAX.pdf 20230101000000",
  "https://download-2.msi.com/archive/mnu_exe/mb/MAGB850TOMAHAWKMAXWIFI_English.pdf 20250601000000",
  "https://download-2.msi.com/archive/mnu_exe/mb/MAGB850TOMAHAWKMAXWIFI_Chinese.pdf 20250601000000",
  "https://download-2.msi.com/archive/mnu_exe/mb/E7B48v1.1.pdf 20190101000000",
  "https://download-2.msi.com/archive/mnu_exe/mb/E7B48v1.0.pdf 20200101000000",
  "https://download-2.msi.com/archive/mnu_exe/mb/PROB760M-AWIFI.pdf?x=1 20240101000000",
  "https://example.com/archive/mnu_exe/mb/PROZ690-A.pdf 20240101000000",
  "not a line",
].join("\n");

const gigabyteIndex = [
  "https://download.gigabyte.com/FileList/Manual/mb_manual_b650m-series_1103_e.pdf 20240101000000",
  "https://download.gigabyte.com/FileList/Manual/mb_manual_b650m-series_1003_e.pdf 20240601000000",
  "https://download.gigabyte.com/FileList/Manual/mb_manual_b650m-ds3h_1001_sc.pdf 20240101000000",
  "https://download.gigabyte.com/FileList/Manual/mb_manual_b850-aorus-elite-wf7_1102_e.pdf 20250101000000",
  "https://download.gigabyte.com/FileList/Manual/mb_manual_h610m-s2h_h_s2_v3_ddr4_1001_e.pdf 20230101000000",
  "https://download.gigabyte.com/FileList/Manual/mb_manual_z790-ud-series_1205_e.pdf 20240101000000",
].join("\n");

const pick = (maker: string, text: string, model: string, code?: string) => pickSavedManual(maker, model, code, parseSavedIndex(maker, text))?.original ?? null;

describe("the Internet Archive's index of a maker's manual folder", () => {
  it("reads MSI's whole folder on both hosts, and only the board's chipset's names in Gigabyte's", () => {
    const msi = savedIndexQueries("MSI", "MAG B550M MORTAR");
    expect(msi).toHaveLength(2);
    expect(decodeURIComponent(msi[0])).toContain("url=download-2.msi.com/archive/mnu_exe/mb/&matchType=prefix");
    const gb = savedIndexQueries("Gigabyte", "B650M DS3H (rev. 1.0)").map(decodeURIComponent);
    expect(gb[0]).toContain("url=download.gigabyte.com/FileList/Manual/mb_manual_b650&");
    expect(gb[1]).toContain("url=download1.gigabyte.com/Files/Manual/mb_manual_b650&");
    expect(gb.every((q) => q.startsWith("https://web.archive.org/cdx/search/cdx?"))).toBe(true);
    expect(savedIndexQueries("ASUS", "ROG STRIX B650-A GAMING WIFI")).toEqual([]);
  });

  it("keeps only files in the maker's folder, made https on the host Rig asks", () => {
    const files = parseSavedIndex("MSI", msiIndex);
    expect(files.map((f) => f.original)).toContain("https://download-2.msi.com/archive/mnu_exe/mb/MAGX570STOMAHAWKMAXWIFI_TORPEDOMAX.pdf");
    expect(files.some((f) => f.original.includes("example.com") || f.original.includes("?"))).toBe(false);
  });

  it("finds MSI manuals that cover more than one board, or carry a word after the name", () => {
    expect(pick("MSI", msiIndex, "MAG B760M MORTAR WIFI")).toMatch(/B760MMORTAR_WIFI_MAXWIFI\.pdf$/);
    expect(pick("MSI", msiIndex, "MAG X570S TOMAHAWK MAX WIFI")).toMatch(/TORPEDOMAX\.pdf$/);
    expect(pick("MSI", msiIndex, "MAG B850 TOMAHAWK MAX WIFI")).toMatch(/_English\.pdf$/);
  });

  it("finds an older MSI board's manual by its code, the newest version first", () => {
    expect(pick("MSI", msiIndex, "Z370-A PRO", "MS-7B48")).toMatch(/E7B48v1\.1\.pdf$/);
    expect(pick("MSI", msiIndex, "Z370-A PRO")).toBeNull();
  });

  it("finds Gigabyte manuals named by series, by the short name or with other boards, newest revision first", () => {
    expect(pick("Gigabyte", gigabyteIndex, "B650M DS3H")).toMatch(/mb_manual_b650m-series_1103_e\.pdf$/);
    expect(pick("Gigabyte", gigabyteIndex, "B850 AORUS ELITE WIFI7")).toMatch(/wf7_1102_e\.pdf$/);
    expect(pick("Gigabyte", gigabyteIndex, "H610M S2H")).toMatch(/h610m-s2h_h_s2_v3_ddr4_1001_e\.pdf$/);
    expect(pick("Gigabyte", gigabyteIndex, "Z790 UD AX")).toMatch(/z790-ud-series_1205_e\.pdf$/);
    expect(pick("Gigabyte", gigabyteIndex, "X870 AORUS ELITE WIFI7")).toBeNull();
  });

  it("trusts the Archive's copy of a maker's file like the maker's own, and nothing else on the Archive", () => {
    const [f] = parseSavedIndex("Gigabyte", gigabyteIndex);
    const copy = savedCopy(f);
    expect(copy).toBe("https://web.archive.org/web/20240101000000id_/https://download.gigabyte.com/FileList/Manual/mb_manual_b650m-series_1103_e.pdf");
    expect(savedOriginal(copy)).toBe(f.original);
    expect(addressProblem("Gigabyte", copy)).toBeNull();
    expect(addressProblem("MSI", copy)).toMatch(/saved copy of a file on download\.gigabyte\.com, which isn't MSI's own site/);
    expect(addressProblem("Gigabyte", "https://web.archive.org/web/20240101000000/https://download.gigabyte.com/a.pdf")).toMatch(/isn't the Internet Archive's copy/);
    expect(addressProblem("Gigabyte", "https://web.archive.org/web/20240101000000id_/https://evil.example/download.gigabyte.com/a.pdf")).toMatch(/isn't Gigabyte's own site/);
  });
});

describe("the index answers the hourly job keeps a copy of", () => {
  it("covers the answers a search for any MSI or Gigabyte board reads, once each", () => {
    const warm = savedIndexWarmQueries();
    const queries = warm.map((w) => w.query);
    expect(new Set(queries).size).toBe(queries.length);
    for (const [maker, model] of [["MSI", "MAG Z790 TOMAHAWK WIFI"], ["Gigabyte", "B650 GAMING X AX"], ["Gigabyte", "Z890 AORUS ELITE WIFI7"], ["Gigabyte", "X570S AORUS ELITE AX (rev. 1.1)"]]) {
      for (const q of savedIndexQueries(maker, model)) expect(warm).toContainEqual({ maker, query: q });
    }
  });
});
