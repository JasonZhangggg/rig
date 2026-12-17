import { describe, expect, it } from "vitest";
import { isMsiFileAddress, msiManualFiles, msiManualList, rankMsiFiles } from "../src";

// MSI's list for the Z370-A PRO as www.msi.cn answered it on Dec 17 2026, cut to the fields around the files.
const z370 = JSON.stringify({
  status: { code: 200, response: "ok" },
  result: {
    category: "mb", title: "Z370-A PRO", note: false,
    downloads: {
      Manual: [
        { download_id: 32750, download_url: "https://download.msi.cn/archive/mnu_exe/M7B48v1.3_ASIA.zip", download_file: "M7B48v1.3_ASIA.zip", download_size: 3498561, type_title: "Manual", language_title: "Asia", download_version: "1.3", download_release: "2018-01-23" },
        { download_id: 32749, download_url: "https://download.msi.cn/archive/mnu_exe/E7B48v1.0.zip", download_file: "E7B48v1.0.zip", download_size: 3630582, type_title: "Manual", language_title: "English", download_version: "1.0", download_release: "2017-09-06" },
        { download_id: 32751, download_url: "https://download.msi.cn/archive/mnu_exe/M7B48v1.0_EURO.zip", download_file: "M7B48v1.0_EURO.zip", type_title: "Manual", language_title: "Europe", download_version: "1.0" },
        { download_id: 33121, download_url: "https://download.msi.cn/archive/mnu_exe/M7B48v1.0_SC.zip", download_file: "M7B48v1.0_SC.zip", type_title: "Manual", language_title: "Simplified Chinese", download_version: "1.0" },
      ],
      type_title: ["Manual"], os: [],
    },
  },
});

describe("MSI's own list of a board's manuals", () => {
  it("asks MSI's China site for the board by its product name", () => {
    expect(msiManualList("MSI Z370-A PRO (MS-7B48)")).toBe("https://www.msi.cn/api/v1/product/support/panel?product=Z370-A-PRO&type=manual");
    expect(msiManualList("MAG B650 TOMAHAWK WIFI")).toBe("https://www.msi.cn/api/v1/product/support/panel?product=MAG-B650-TOMAHAWK-WIFI&type=manual");
    expect(msiManualList("MS-7B48")).toBeNull();
  });

  it("picks the English manual of an older board, a zip, on MSI's own download host", () => {
    const ranked = rankMsiFiles(msiManualFiles(z370));
    expect(ranked.map((f) => f.url)).toEqual(["https://download-2.msi.com/archive/mnu_exe/E7B48v1.0.zip"]);
    expect(isMsiFileAddress(ranked[0].url)).toBe(true);
  });

  it("picks a newer board's PDF, the newest English one first, and passes over other languages and guides", () => {
    const list = JSON.stringify({ result: { downloads: { Manual: [
      { download_url: "https://download.msi.com/archive/mnu_exe/mb/MAGB850TOMAHAWKMAXWIFI_Chinese.pdf", language_title: "Simplified Chinese", download_version: "1.1" },
      { download_url: "https://download.msi.com/archive/mnu_exe/mb/MAGB850TOMAHAWKMAXWIFI.pdf", language_title: "English", download_version: "1.0" },
      { download_url: "https://download.msi.com/archive/mnu_exe/mb/MAGB850TOMAHAWKMAXWIFI_v1.2.pdf", language_title: "English", download_version: "1.2" },
      { download_url: "https://download.msi.com/archive/mnu_exe/mb/Intel_RAID_Quick_Guide.pdf", language_title: "English" },
    ] } } });
    expect(rankMsiFiles(msiManualFiles(list)).map((f) => f.path)).toEqual([
      "mb/MAGB850TOMAHAWKMAXWIFI_v1.2.pdf", "mb/MAGB850TOMAHAWKMAXWIFI.pdf", "mb/Intel_RAID_Quick_Guide.pdf",
    ]);
  });

  it("takes only files in MSI's manual folder on MSI's hosts, and nothing from text that isn't JSON", () => {
    const list = JSON.stringify({ a: [
      { download_url: "https://example.com/archive/mnu_exe/E7B48v1.0.zip", language_title: "English" },
      { download_url: "https://download.msi.cn/archive/vga_exe/E7B48v1.0.zip", language_title: "English" },
      { download_url: "https://download.msi.cn/archive/mnu_exe/../E7B48v1.0.zip", language_title: "English" },
      { download_url: "https://download.msi.cn:8443/archive/mnu_exe/E7B48v1.0.zip", language_title: "English" },
    ] });
    expect(msiManualFiles(list)).toEqual([]);
    expect(msiManualFiles("<html>https://download.msi.cn/archive/mnu_exe/E7B48v1.0.zip</html>")).toEqual([]);
    expect(isMsiFileAddress("https://download.msi.cn/archive/mnu_exe/E7B48v1.0.zip")).toBe(false);
  });
});
