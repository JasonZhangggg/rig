import { describe, expect, it } from "vitest";
import { addressProblem, boardCode, hasDownloadSite, isDownloadAddress, manualAddresses, supportPage } from "../src";

const MSI_DL = "https://download.msi.com/archive/mnu_exe/mb/";
const MSI_DL2 = "https://download-2.msi.com/archive/mnu_exe/mb/";
const GB = "https://download.gigabyte.com/FileList/Manual/";
const AR = "https://download.asrock.com/Manual/";

/** Every address is on the maker's own site and one Rig's probe takes, with no repeats, within the maker's limit. */
function expectSound(maker: string, list: string[], max: number) {
  expect(list.length).toBeGreaterThan(0);
  expect(list.length).toBeLessThanOrEqual(max);
  expect(new Set(list).size).toBe(list.length);
  for (const u of list) { expect(addressProblem(maker, u), u).toBeNull(); expect(isDownloadAddress(maker, u), u).toBe(true); }
}

describe("MSI's manuals on its download hosts", () => {
  it("names the PDF after the marketing name, upper case with the spaces taken out", () => {
    const list = manualAddresses("Micro-Star International Co., Ltd.", "PRO B650M-P");
    expect(list.slice(0, 2)).toEqual([`${MSI_DL}PROB650M-P.pdf`, `${MSI_DL2}PROB650M-P.pdf`]);
    expect(list).toContain(`${MSI_DL}PROB650MP.pdf`);
    expectSound("MSI", list, 48);
    expect(manualAddresses("MSI", "MEG Z790 ACE")[0]).toBe(`${MSI_DL}MEGZ790ACE.pdf`);
    expect(manualAddresses("MSI", "MAG Z790 TOMAHAWK WIFI")).toContain(`${MSI_DL}MAGZ790TOMAHAWKWIFI.pdf`);
    expect(manualAddresses("MSI", "Z790M GAMING PLUS WIFI")).toContain(`${MSI_DL}Z790MGAMINGPLUSWIFI_English.pdf`);
    expect(manualAddresses("MSI", "MEG Z790 GODLIKE")).toContain(`${MSI_DL2}MEGZ790GODLIKE_EN.pdf`);
    expect(manualAddresses("MSI", "msi pro z790-a max wifi")).toContain(`${MSI_DL}PROZ790-AMAXWIFI.pdf`);
  });

  it("tries the marketing names first, then the board code's versions, oldest first", () => {
    const { model, code } = boardCode("B450 GAMING PLUS (MS-7B86)");
    const list = manualAddresses("MSI", model, code);
    expect(list.slice(0, 6)).toEqual([
      `${MSI_DL}B450GAMINGPLUS.pdf`, `${MSI_DL2}B450GAMINGPLUS.pdf`,
      `${MSI_DL}B450GAMINGPLUS_English.pdf`, `${MSI_DL2}B450GAMINGPLUS_English.pdf`,
      `${MSI_DL}B450GAMINGPLUS_EN.pdf`, `${MSI_DL2}B450GAMINGPLUS_EN.pdf`,
    ]);
    expect(list[6]).toBe(`${MSI_DL}E7B86v1.0.pdf`);
    expect(list).toContain(`${MSI_DL}E7B86v2.1.pdf`);
    expect(list.at(-1)).toBe(`${MSI_DL2}E7B86v3.5.pdf`);
    expectSound("MSI", list, 48);
    // A name with a dash has two forms, and with a code too it still stays within the limit.
    expectSound("MSI", manualAddresses("MSI", "Z370-A PRO (MS-7B48)", "MS-7B48"), 48);
    const z370 = manualAddresses("MSI", "Z370-A PRO (MS-7B48)", "MS-7B48");
    expect(z370[0]).toBe(`${MSI_DL}Z370-APRO.pdf`);
    expect(z370.at(-1)).toBe(`${MSI_DL2}E7B48v3.5.pdf`);
  });

  it("works from a board that gives only its code", () => {
    expect(manualAddresses("MSI", "MS-7C56", "ms-7c56")[0]).toBe(`${MSI_DL}E7C56v1.0.pdf`);
    expect(manualAddresses("MSI", "MS-7A94", "MS-7A94")).toContain(`${MSI_DL}E7A94v2.0.pdf`);
  });
});

describe("Gigabyte's manuals on its download host", () => {
  it("names the PDF mb_manual_ with the model in lower case, dashes for spaces, and the revision and version", () => {
    const list = manualAddresses("Gigabyte Technology Co., Ltd.", "B850I AORUS PRO");
    expect(list[0]).toBe(`${GB}mb_manual_b850i-aorus-pro_1001_e.pdf`);
    expect(list).toContain(`${GB}mb_manual_b850i-aorus-pro_1103_e.pdf`);
    expectSound("Gigabyte", list, 32);
    expect(manualAddresses("GIGABYTE", "B760M C")).toContain(`${GB}mb_manual_b760m-c_1302_e.pdf`);
    expect(manualAddresses("Gigabyte", "X870E AORUS XTREME X3D AI TOP")).toContain(`${GB}mb_manual_x870e-aorus-xtreme-x3d-ai-top_101_e.pdf`);
    expect(manualAddresses("Gigabyte", "X570 UD")).toContain(`${GB}mb_manual_x570-ud_e_v1.pdf`);
  });

  it("leaves the revision out of the name, and tries the board's own revision first", () => {
    const list = manualAddresses("AORUS", "B760M-C (rev. 1.3)");
    expect(list[0]).toBe(`${GB}mb_manual_b760m-c_1301_e.pdf`);
    expect(list[1]).toBe(`${GB}mb_manual_b760m-c_1302_e.pdf`);
    expect(list.every((u) => !u.includes("rev"))).toBe(true);
    expectSound("Gigabyte", list, 32);
  });
});

describe("ASRock's manuals on its download host", () => {
  it("names the PDF after the model as ASRock writes it, spaces kept or as dashes", () => {
    const list = manualAddresses("ASRock", "B550M Pro RS");
    expect(list[0]).toBe(`${AR}B550M%20Pro%20RS.pdf`);
    expect(list).toContain(`${AR}B550M-Pro-RS.pdf`);
    expectSound("ASRock", list, 6);
    expect(manualAddresses("ASRock", "B760M-X Gen5")[0]).toBe(`${AR}B760M-X%20Gen5.pdf`);
    expect(manualAddresses("ASRock", "A620AM-P WIFI")).toContain(`${AR}A620AM-P%20WiFi.pdf`);
    expect(manualAddresses("ASRock", "970 Extreme3 R2.0")[0]).toBe(`${AR}970%20Extreme3%20R2.0.pdf`);
    expect(manualAddresses("ASRock", "Fatal1ty AB350 Gaming-ITX/ac")[0]).toBe(`${AR}Fatal1ty%20AB350%20Gaming-ITXac.pdf`);
  });
});

describe("manual addresses Rig builds", () => {
  it("guesses nothing for a maker without a download host Rig knows, or for an empty model", () => {
    expect(manualAddresses("ASUSTeK COMPUTER INC.", "ROG STRIX B650-A GAMING WIFI")).toEqual([]);
    expect(manualAddresses("Corsair", "RM850x")).toEqual([]);
    expect(manualAddresses("constructor", "B550M Pro RS")).toEqual([]);
    expect(manualAddresses("MSI", "  ")).toEqual([]);
    expect(manualAddresses("MSI", "Z370-A PRO", "../../x").every((u) => !u.includes(".."))).toBe(true);
    expect(manualAddresses("ASRock", "../../etc/passwd").every((u) => isDownloadAddress("ASRock", u))).toBe(true);
    expect(hasDownloadSite("Micro-Star International Co., Ltd.") && hasDownloadSite("ASRock") && hasDownloadSite("Gigabyte")).toBe(true);
    expect(hasDownloadSite("ASUS")).toBe(false);
  });

  it("knows an address on a maker's download host from any other", () => {
    expect(isDownloadAddress("MSI", `${MSI_DL}E7B48v1.2.pdf`)).toBe(true);
    expect(isDownloadAddress("MSI", "http://download.msi.com/archive/mnu_exe/mb/E7B48v1.2.pdf")).toBe(false);
    expect(isDownloadAddress("MSI", "https://www.msi.com/archive/mnu_exe/mb/E7B48v1.2.pdf")).toBe(false);
    expect(isDownloadAddress("MSI", "https://download.msi.com.evil.net/archive/mnu_exe/mb/E7B48v1.2.pdf")).toBe(false);
    expect(isDownloadAddress("MSI", "https://download.msi.com/other/E7B48v1.2.pdf")).toBe(false);
    expect(isDownloadAddress("MSI", `${MSI_DL}sub/E7B48v1.2.pdf`)).toBe(false);
    // Each maker's own host only.
    expect(isDownloadAddress("ASRock", `${GB}mb_manual_x570-ud_e_v1.pdf`)).toBe(false);
    expect(isDownloadAddress("Gigabyte", `${GB}mb_manual_x570-ud_e_v1.pdf`)).toBe(true);
    expect(isDownloadAddress("Gigabyte", `${GB}mb_manual_x570-ud_e_v1.pdf?x=1`)).toBe(false);
  });
});

describe("each maker's support page", () => {
  it("opens an MSI board's own support page at its manuals", () => {
    expect(supportPage({ maker: "MSI", kind: "motherboard", model: "Z370-A PRO" }))
      .toEqual({ label: "Open MSI's support page", href: "https://www.msi.com/Motherboard/Z370-A-PRO/support#manual" });
    expect(supportPage({ maker: "MSI", kind: "motherboard", model: "MAG B650 TOMAHAWK WIFI" })?.href).toBe("https://www.msi.com/Motherboard/MAG-B650-TOMAHAWK-WIFI/support#manual");
  });

  it("sends anything else from MSI to its support search, since only its board pages follow a pattern", () => {
    expect(supportPage({ maker: "MSI", kind: "motherboard", model: "MS-7B48" })?.href).toBe("https://www.msi.com/support");
    expect(supportPage({ maker: "MSI", kind: "laptop", model: "Modern 14 B11MOU" })?.href).toBe("https://www.msi.com/support");
  });

  it("types the model into the maker's own support search", () => {
    expect(supportPage({ maker: "ASUSTeK COMPUTER INC.", kind: "motherboard", model: "ROG STRIX B650-A GAMING WIFI" }))
      .toEqual({ label: "Open ASUSTeK COMPUTER INC.'s support page", href: "https://www.asus.com/searchresult?searchType=support&searchKey=ROG%20STRIX%20B650-A%20GAMING%20WIFI" });
    expect(supportPage({ maker: "Gigabyte", kind: "motherboard", model: "B650 AORUS ELITE AX" })?.href).toBe("https://www.gigabyte.com/Search?kw=B650%20AORUS%20ELITE%20AX");
    expect(supportPage({ maker: "Lenovo", kind: "laptop", model: "ThinkPad T14 Gen 4" })?.href).toBe("https://pcsupport.lenovo.com/us/en/search?query=ThinkPad%20T14%20Gen%204");
    expect(supportPage({ maker: "Dell", kind: "laptop", model: "XPS 13 9340" })?.href).toBe("https://www.dell.com/support/search/en-us#q=XPS%2013%209340");
    expect(supportPage({ maker: "HP", kind: "laptop", model: "EliteBook 840 G10" })?.href).toBe("https://support.hp.com/us-en/search?q=EliteBook%20840%20G10");
  });

  it("only for makers Rig has a page for, always on the maker's own site", () => {
    expect(supportPage({ maker: "Fractal Design", kind: "case", model: "North" })).toBeNull();
    expect(supportPage({ maker: "", kind: "case", model: "North" })).toBeNull();
    expect(supportPage({ maker: "MSI", kind: "motherboard", model: " " })).toBeNull();
    for (const maker of ["MSI", "ASUS", "Gigabyte", "ASRock", "Dell", "HP", "Lenovo", "Framework"]) {
      const page = supportPage({ maker, kind: "motherboard", model: "Some Model" });
      expect(page, maker).not.toBeNull();
      expect(addressProblem(maker, page!.href), maker).toBeNull();
    }
  });
});
