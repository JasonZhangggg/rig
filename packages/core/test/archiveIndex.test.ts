import { describe, expect, it } from "vitest";
import { addressProblem, parseSavedIndex, pickSavedManual, savedCopy, savedIndexQueries, savedIndexWarmQueries, savedOriginal } from "../src";

// Names as the Archive's index listed them for MSI's and Gigabyte's manual folders, Dec 17 2026.
const msiIndex = [
  "https://download-2.msi.com/archive/mnu_exe/mb/B760MMORTAR_WIFI_MAXWIFI.pdf 20240311000000",
  "https://download-2.msi.com/archive/mnu_exe/mb/MAGB760MMORTARII_MAGB760MMORTARWIFIII_EN.pdf 20250311000000",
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
  // As round 9 on a Windows PC read them, Dec 18 2026.
  "https://download.gigabyte.com/FileList/Manual/mb_manual_b760-gx-series_1302_e.pdf 20240101000000",
  "https://download.gigabyte.com/FileList/Manual/mb_manual_b660-ds3h-series_e_1101.pdf 20220101000000",
  "https://download.gigabyte.com/FileList/Manual/mb_manual_b660m-gaming-x-ax-ddr4_1001_e.pdf 20220101000000",
  "https://download.gigabyte.com/FileList/Manual/mb_manual_x570s-aorus-elite-ax_e_1101_n.pdf 20220101000000",
].join("\n");

const pick = (maker: string, text: string, model: string, code?: string) => pickSavedManual(maker, model, code, parseSavedIndex(maker, text))?.original ?? null;

describe("the Internet Archive's index of a maker's manual folder", () => {
  it("reads only the names that start like the board's: MSI's with and without its line, Gigabyte's by chipset", () => {
    const msi = savedIndexQueries("MSI", "MAG Z790 TOMAHAWK WIFI").map(decodeURIComponent);
    expect(msi).toHaveLength(2);
    expect(msi[0]).toContain("url=download-2.msi.com/archive/mnu_exe/mb/MAGZ790&matchType=prefix");
    // Some files leave the line out: the MAG B760M MORTAR WIFI's is B760MMORTAR_WIFI_MAXWIFI.pdf.
    expect(msi[1]).toContain("url=download-2.msi.com/archive/mnu_exe/mb/Z790&");
    expect(decodeURIComponent(savedIndexQueries("MSI", "MSI MAG B760M MORTAR WIFI")[1])).toContain("/mb/B760M&");
    expect(decodeURIComponent(savedIndexQueries("MSI", "MSI PRO B550M-VC WIFI (MS-7C95)")[0])).toContain("/mb/PROB550M&");
    expect(savedIndexQueries("MSI", "B450 TOMAHAWK").map(decodeURIComponent)).toEqual([expect.stringContaining("/mb/B450&")]);
    // And the code's names, when Rig knows the code.
    expect(decodeURIComponent(savedIndexQueries("MSI", "Z370-A PRO", "MS-7B48")[1])).toContain("url=download-2.msi.com/archive/mnu_exe/mb/E7B48&");
    const gb = savedIndexQueries("Gigabyte", "B650M DS3H (rev. 1.0)").map(decodeURIComponent);
    expect(gb).toHaveLength(1);
    expect(gb[0]).toContain("url=download.gigabyte.com/FileList/Manual/mb_manual_b650&");
    expect(gb[0].startsWith("https://web.archive.org/cdx/search/cdx?")).toBe(true);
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

  it("finds a Gigabyte series manual by the short name, and not a full-size board's series for a smaller board", () => {
    expect(pick("Gigabyte", gigabyteIndex, "B760 GAMING X AX")).toMatch(/b760-gx-series_1302_e\.pdf$/);
    // The B660 DS3H series is full-size (ATX) boards; the B660M DS3H DDR4 is a smaller board with another layout.
    expect(pick("Gigabyte", gigabyteIndex, "B660M DS3H DDR4")).toBeNull();
    // A board's own manual still comes before its chipset's series.
    expect(pick("Gigabyte", gigabyteIndex, "B660M GAMING X AX DDR4")).toMatch(/b660m-gaming-x-ax-ddr4_1001_e\.pdf$/);
    expect(pick("Gigabyte", gigabyteIndex, "X570S AORUS ELITE AX (rev. 1.1)")).toMatch(/x570s-aorus-elite-ax_e_1101_n\.pdf$/);
  });

  it("finds the manuals whose covers name boards their file names don't", () => {
    // Files the PC saw in the index, Dec 18 2026; each manual's cover lists the board it's picked for here.
    const G = "https://download.gigabyte.com/FileList/Manual/mb_manual_";
    const index = [
      `${G}b660-ds3h-series_e_1201.pdf 20230101000000`,
      `${G}b660m-ds3h-ax-ddr4_e_1301.pdf 20230101000000`,
      `${G}b660m-ds3h-ax-ddr4_e_1101_n.pdf 20220101000000`,
      `${G}x670-aorus-elite-ax-v2_1304_e.pdf 20240101000000`,
      `${G}x670-aorus-elite-ax-v2_1304_sc.pdf 20240101000000`,
      `${G}z890-a-elite-wf7-series_1004_e.pdf 20250101000000`,
      `${G}z890-aorus-elite-x-ice_1003_e.pdf 20250101000000`,
    ].join("\n");
    // The AX DDR4 manual covers its twin without Wi-Fi; the full-size B660 DS3H series doesn't.
    expect(pick("Gigabyte", index, "B660M DS3H DDR4")).toMatch(/b660m-ds3h-ax-ddr4_e_1301\.pdf$/);
    // Shared with the X670 GAMING X AX V2, hence the v2 in its name.
    expect(pick("Gigabyte", index, "X670 AORUS ELITE AX")).toMatch(/x670-aorus-elite-ax-v2_1304_e\.pdf$/);
    // a-elite is Gigabyte's short form of aorus-elite.
    expect(pick("Gigabyte", index, "Z890 AORUS ELITE WIFI7")).toMatch(/z890-a-elite-wf7-series_1004_e\.pdf$/);
    expect(pick("Gigabyte", index, "Z890 AORUS ELITE WIFI7 ICE")).toMatch(/z890-a-elite-wf7-series_1004_e\.pdf$/);
    // A board's own file still comes first, and other boards aren't drawn in.
    expect(pick("Gigabyte", `${index}\n${G}x670-aorus-elite-ax_1101_e.pdf 20230101000000`, "X670 AORUS ELITE AX")).toMatch(/x670-aorus-elite-ax_1101_e\.pdf$/);
    expect(pick("Gigabyte", index, "B660M DS3H AX DDR4")).toMatch(/b660m-ds3h-ax-ddr4_e_1301\.pdf$/);
    expect(pick("Gigabyte", index, "B660 DS3H DDR4")).toMatch(/b660-ds3h-series_e_1201\.pdf$/);
    expect(pick("Gigabyte", index, "Z890 AORUS ELITE X ICE")).toMatch(/z890-aorus-elite-x-ice_1003_e\.pdf$/);
    expect(pick("Gigabyte", index, "X670 GAMING X AX")).toBeNull();
  });

  it("finds the boards round 11 on a Windows PC saw in the b650 and b450 parts of the index", () => {
    // As the PC read them, Dec 18 2026, with other languages' copies of the same files beside them.
    const index = [
      "https://download.gigabyte.com/FileList/Manual/mb_manual_b650-gaming-x-series_e_1401.pdf 20240101000000",
      "https://download.gigabyte.com/FileList/Manual/mb_manual_b650-gaming-x-series_1502_e.pdf 20250101000000",
      "https://download.gigabyte.com/FileList/Manual/mb_manual_b650m-gaming-x-ax_ds3h_1304_e.pdf 20240101000000",
      "https://download.gigabyte.com/FileList/Manual/mb_manual_b650m-gaming-x-ax_ds3h_1304_sc.pdf 20240101000000",
      "https://download.gigabyte.com/FileList/Manual/mb_manual_b450m-ds3h_e_1101.pdf 20200101000000",
      "https://download.gigabyte.com/FileList/Manual/mb_manual_b450m-ds3h_c_1101.pdf 20200101000000",
      "https://download.gigabyte.com/FileList/Manual/mb_manual_b450m-ds3h-wifi_e_1501.pdf 20210101000000",
    ].join("\n");
    expect(pick("Gigabyte", index, "B650 GAMING X AX")).toMatch(/b650-gaming-x-series_1502_e\.pdf$/);
    expect(pick("Gigabyte", index, "B650M DS3H")).toMatch(/b650m-gaming-x-ax_ds3h_1304_e\.pdf$/);
    expect(pick("Gigabyte", index, "B450M DS3H")).toMatch(/b450m-ds3h_e_1101\.pdf$/);
    expect(pick("Gigabyte", index, "B450M DS3H WIFI")).toMatch(/b450m-ds3h-wifi_e_1501\.pdf$/);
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
  it("covers the answers a search for any Gigabyte board reads, once each", () => {
    const warm = savedIndexWarmQueries();
    const queries = warm.map((w) => w.query);
    expect(new Set(queries).size).toBe(queries.length);
    expect(warm.every((w) => w.maker === "Gigabyte")).toBe(true);
    for (const [maker, model] of [["Gigabyte", "B650 GAMING X AX"], ["Gigabyte", "Z890 AORUS ELITE WIFI7"], ["Gigabyte", "X570S AORUS ELITE AX (rev. 1.1)"]]) {
      for (const q of savedIndexQueries(maker, model)) expect(warm).toContainEqual({ maker, query: q });
    }
  });
});
