import { describe, expect, it } from "vitest";
import {
  MANUAL_PROBE_BUDGET, addressCost, addressProblem, asusManualList, boardCode, downloadRedirect, hasDownloadSite, isDownloadAddress, mainDownloadAddress,
  manualAddresses, manualCandidatesFor, probeShare, supportPage,
} from "../src";

const MSI_DL = "https://download-2.msi.com/archive/mnu_exe/mb/";
const MSI_OLD = "https://download.msi.com/archive/mnu_exe/mb/";
const GB = "https://download.gigabyte.com/FileList/Manual/";
const GB1 = "https://download1.gigabyte.com/Files/Manual/";
const AR = "https://download.asrock.com/Manual/";

/** What asking for every address in a list costs when none is there. */
const costOf = (maker: string, list: string[]) => list.reduce((n, u) => n + addressCost(maker, u), 0);

/** Every address is on the maker's own site and one Rig's probe takes, with no repeats, within a search's budget. */
function expectSound(maker: string, list: string[]) {
  expect(list.length).toBeGreaterThan(0);
  expect(costOf(maker, list)).toBeLessThanOrEqual(probeShare(MANUAL_PROBE_BUDGET));
  expect(new Set(list).size).toBe(list.length);
  for (const u of list) { expect(addressProblem(maker, u), u).toBeNull(); expect(isDownloadAddress(maker, u), u).toBe(true); }
}

/** Where a name comes in a board's list, from 0, or -1. */
const place = (list: string[], file: string) => list.findIndex((u) => u.endsWith(`/${file}`));

describe("MSI's manuals on its download host", () => {
  it("names the PDF after the marketing name, upper case with the spaces taken out, on download-2.msi.com", () => {
    const list = manualAddresses("Micro-Star International Co., Ltd.", "PRO B650M-P");
    expect(list.slice(0, 2)).toEqual([`${MSI_DL}PROB650M-P.pdf`, `${MSI_DL}PROB650MP.pdf`]);
    expect(list.every((u) => u.startsWith(MSI_DL))).toBe(true);
    expectSound("MSI", list);
    expect(manualAddresses("MSI", "MEG Z790 ACE")[0]).toBe(`${MSI_DL}MEGZ790ACE.pdf`);
    expect(manualAddresses("MSI", "Z790M GAMING PLUS WIFI")).toContain(`${MSI_DL}Z790MGAMINGPLUSWIFI_English.pdf`);
    expect(manualAddresses("MSI", "MEG Z790 GODLIKE")).toContain(`${MSI_DL}MEGZ790GODLIKE_EN.pdf`);
    expect(manualAddresses("MSI", "msi pro z790-a max wifi")).toContain(`${MSI_DL}PROZ790-AMAXWIFI.pdf`);    // Some files leave the series out: MSI keeps "MAG B760M MORTAR WIFI" beside its MAX WIFI twin under B760MMORTAR....
    expect(manualAddresses("MSI", "MAG B550M MORTAR").slice(0, 4)).toEqual([`${MSI_DL}MAGB550MMORTAR.pdf`, `${MSI_DL}B550MMORTAR.pdf`, `${MSI_DL}MAGB550MMORTAR_English.pdf`, `${MSI_DL}B550MMORTAR_English.pdf`]);
  });

  it("asks for every manual MSI was seen to keep within the first few names", () => {
    // Boards as Windows names them, and the file MSI's download host had for each.
    const seen: [string, string][] = [
      ["Z390-A PRO (MS-7B98)", "Z390-APRO.pdf"],
      ["X470 GAMING PLUS (MS-7B79)", "X470GAMINGPLUS.pdf"],
      ["B450 TOMAHAWK MAX (MS-7C02)", "B450TOMAHAWKMAX.pdf"],
      ["B450 GAMING PLUS (MS-7B86)", "B450GAMINGPLUS.pdf"],
      ["MPG B550 GAMING PLUS (MS-7C56)", "MPGB550GAMINGPLUS.pdf"],
      ["MAG B550 TOMAHAWK (MS-7C91)", "MAGB550TOMAHAWK.pdf"],
      ["PRO B650M-P (MS-7E27)", "PROB650M-P.pdf"],
      ["MAG B650 TOMAHAWK WIFI (MS-7D75)", "MAGB650TOMAHAWKWIFI.pdf"],
      ["MAG B650M MORTAR WIFI (MS-7D76)", "MAGB650MMORTARWIFI.pdf"],
      ["PRO Z790-A WIFI (MS-7E07)", "PROZ790-AWIFI.pdf"],
      ["MAG X870 TOMAHAWK WIFI (MS-7E51)", "MAGX870TOMAHAWKWIFI_English.pdf"],
    ];
    for (const [windows, file] of seen) {
      const { model, code } = boardCode(windows);
      const list = manualAddresses("MSI", model, code);
      expect(place(list, file), windows).toBeGreaterThanOrEqual(0);
      expect(place(list, file), windows).toBeLessThan(6);
    }
  });

  it("tries the name with its dashes, without them, then with _English and _EN, then the board code's versions", () => {
    const { model, code } = boardCode("Z370-A PRO (MS-7B48)");
    const list = manualAddresses("MSI", model, code);
    expect(list.slice(0, 6)).toEqual([
      `${MSI_DL}Z370-APRO.pdf`, `${MSI_DL}Z370APRO.pdf`,
      `${MSI_DL}Z370-APRO_English.pdf`, `${MSI_DL}Z370APRO_English.pdf`,
      `${MSI_DL}Z370-APRO_EN.pdf`, `${MSI_DL}Z370APRO_EN.pdf`,
    ]);
    expect(list[6]).toBe(`${MSI_DL}E7B48v1.0.pdf`);
    expect(list).toContain(`${MSI_DL}E7B48v2.1.pdf`);
    expect(list.at(-1)).toBe(`${MSI_DL}E7B48v3.5.pdf`);
    expectSound("MSI", list);
    // A name without a dash has one form.
    expect(manualAddresses("MSI", "B450 GAMING PLUS", "MS-7B86").slice(0, 3))
      .toEqual([`${MSI_DL}B450GAMINGPLUS.pdf`, `${MSI_DL}B450GAMINGPLUS_English.pdf`, `${MSI_DL}B450GAMINGPLUS_EN.pdf`]);
  });

  it("works from a board that gives only its code", () => {
    expect(manualAddresses("MSI", "MS-7C56", "ms-7c56")[0]).toBe(`${MSI_DL}E7C56v1.0.pdf`);
    expect(manualAddresses("MSI", "MS-7A94", "MS-7A94")).toContain(`${MSI_DL}E7A94v2.0.pdf`);
  });

  it("moves an address on download.msi.com, which only redirects, to the same file on download-2.msi.com", () => {
    expect(mainDownloadAddress("MSI", `${MSI_OLD}Z390-APRO.pdf`)).toBe(`${MSI_DL}Z390-APRO.pdf`);
    expect(mainDownloadAddress("MSI", `${MSI_DL}Z390-APRO.pdf`)).toBe(`${MSI_DL}Z390-APRO.pdf`);
    expect(mainDownloadAddress("MSI", "https://download.msi.com/other/Z390-APRO.pdf")).toBe("https://download.msi.com/other/Z390-APRO.pdf");
    expect(mainDownloadAddress("MSI", `${MSI_OLD}Z390-APRO.pdf?x=1`)).toBe(`${MSI_OLD}Z390-APRO.pdf?x=1`);
  });
});

describe("Gigabyte's manuals on its download host", () => {
  it("names the PDF mb_manual_ with the model in lower case, dashes for spaces, and the revision and version, on download.gigabyte.com", () => {
    const list = manualAddresses("Gigabyte Technology Co., Ltd.", "B850I AORUS PRO");
    // The revisions and versions seen in Gigabyte's names first, the newer boards' 1.1 to 1.3 at the front.
    expect(list.slice(0, 6)).toEqual(["1101", "1103", "1203", "1204", "1302", "1304"].map((rv) => `${GB}mb_manual_b850i-aorus-pro_${rv}_e.pdf`));
    expect(list).toContain(`${GB}mb_manual_b850i-aorus-pro_1103_e.pdf`);
    expectSound("Gigabyte", list);
    expect(list.every((u) => u.startsWith(GB))).toBe(true);
    expect(manualAddresses("GIGABYTE", "B760M C")).toContain(`${GB}mb_manual_b760m-c_1302_e.pdf`);
    expect(manualAddresses("Gigabyte", "X570 UD")).toContain(`${GB}mb_manual_x570-ud_e_v1.pdf`);
    expect(manualAddresses("Gigabyte", "H310M S2H")).toContain(`${GB}mb_manual_h310m-s2h_e.pdf`);
    // Seen on Gigabyte's hosts.
    expect(manualAddresses("Gigabyte", "B650 AORUS ELITE AX")).toContain(`${GB}mb_manual_b650-aorus-elite-ax_1204_e.pdf`);
    expect(manualAddresses("Gigabyte", "X870E AORUS MASTER")).toContain(`${GB}mb_manual_x870e-aorus-master_1003_e.pdf`);
    // Revisions up to 1.5; the older names after the seen ones in both orders and the likeliest series.
    const b650 = manualAddresses("Gigabyte", "B650 AORUS ELITE AX");
    expect(b650).toContain(`${GB}mb_manual_b650-aorus-elite-ax_1504_e.pdf`);
    expect(place(b650, "mb_manual_b650-aorus-elite-ax_e.pdf")).toBe(39);
    // A two-word model has room for the unseen revisions and versions too.
    expect(manualAddresses("Gigabyte", "B650M DS3H")).toContain(`${GB}mb_manual_b650m-ds3h_1004_e.pdf`);
  });

  it("finds, within the server's budget, the names a Windows PC's checks saw on Gigabyte's host and in the Archive's index", () => {
    const within = (model: string, name: string) => {
      const list = manualAddresses("Gigabyte", model, undefined, MANUAL_PROBE_BUDGET - 10);
      expectSound("Gigabyte", list);
      return place(list, name);
    };
    // Each newer board's file within the first few names.
    expect(within("X870 AORUS ELITE WIFI7", "mb_manual_x870-aorus-elite-wifi7_1203_e.pdf")).toBe(2);
    expect(within("B650 AORUS ELITE AX", "mb_manual_b650-aorus-elite-ax_1204_e.pdf")).toBe(3);
    // The other order, _e_ before the revision.
    expect(within("B550 AORUS ELITE AX V2", "mb_manual_b550-aorus-elite-ax-v2_e_1101.pdf")).toBeGreaterThan(0);
    expect(within("B450M DS3H", "mb_manual_b450m-ds3h_e_1101.pdf")).toBeGreaterThan(0);
    // The shortened model, and a series under the shortened model.
    expect(within("B850 AORUS ELITE WIFI7", "mb_manual_b850-aorus-elite-wf7_1101_e.pdf")).toBeGreaterThan(0);
    expect(within("B760 GAMING X AX", "mb_manual_b760-gx-series_1302_e.pdf")).toBeGreaterThan(0);
    expect(within("Z690 AORUS ELITE AX", "mb_manual_z690-aorus-elite-ax_1401_e.pdf")).toBeGreaterThan(0);
  });

  it("leaves the revision out of the name, and tries the board's own revision first", () => {
    const list = manualAddresses("AORUS", "B760M-C (rev. 1.3)");
    expect(list[0]).toBe(`${GB}mb_manual_b760m-c_1304_e.pdf`);
    expect(list[1]).toBe(`${GB}mb_manual_b760m-c_1303_e.pdf`);
    expect(list.every((u) => !u.includes("rev"))).toBe(true);
    expectSound("Gigabyte", list);
  });

  it("tries the series a board's manual may be filed under, after the board's own likeliest names", () => {
    const ds3h = manualAddresses("Gigabyte", "B760M DS3H AX");
    expectSound("Gigabyte", ds3h);
    expect(ds3h).toContain(`${GB}mb_manual_b760m-ds3h-series_1304_e.pdf`);
    expect(ds3h).toContain(`${GB}mb_manual_b760m-ds3h-series_1504_e.pdf`);
    expect(ds3h).toContain(`${GB}mb_manual_b760m-ds3h-ax-series_1304_e.pdf`);
    // One word is too few for a series.
    expect(ds3h.some((u) => u.includes("_b760m-series"))).toBe(false);
    // The board's own seen names, in both orders, come before any series.
    expect(ds3h.slice(0, 19).every((u) => u.includes("mb_manual_b760m-ds3h-ax_"))).toBe(true);
    expect(ds3h).toContain(`${GB}mb_manual_b760m-ds3h-ax_1306_e.pdf`);
    expect(place(ds3h, "mb_manual_b760m-ds3h-series_1101_e.pdf")).toBe(19);
    // A two-word model is its own series.
    expect(manualAddresses("Gigabyte", "B760M DS3H")).toContain(`${GB}mb_manual_b760m-ds3h-series_1304_e.pdf`);

    const elite = manualAddresses("Gigabyte", "B550 AORUS ELITE V2 (rev. 1.1)");
    expectSound("Gigabyte", elite);
    expect(elite[0]).toBe(`${GB}mb_manual_b550-aorus-elite-v2_1104_e.pdf`);
    expect(elite).toContain(`${GB}mb_manual_b550-aorus-elite-series_1504_e.pdf`);
    expect(elite).toContain(`${GB}mb_manual_b550-aorus-series_1103_e.pdf`);
    expect(place(elite, "mb_manual_b550-aorus-elite-series_1103_e.pdf")).toBeLessThan(place(elite, "mb_manual_b550-aorus-series_1103_e.pdf"));
    expect(manualAddresses("Gigabyte", "B550 AORUS ELITE V2")).toContain(`${GB}mb_manual_b550-aorus-elite-series_1504_e.pdf`);
  });

  it("follows download.gigabyte.com's redirect to the same name on download1 only, and takes addresses on either host", () => {
    const name = "mb_manual_h310m-s2h_e.pdf";
    expect(downloadRedirect("Gigabyte", `${GB}${name}`)).toBe(`${GB1}${name}`);
    expect(downloadRedirect("Gigabyte", `${GB}mb_manual_x570-ud_e_v1.pdf`)).toBe(`${GB1}mb_manual_x570-ud_e_v1.pdf`);
    // The newer names, with a revision and version, have been on the main host: their redirect isn't followed.
    expect(downloadRedirect("Gigabyte", `${GB}mb_manual_b650m-ds3h_1304_e.pdf`)).toBeNull();
    expect(downloadRedirect("Gigabyte", `${GB}mb_manual_b760m-ds3h-series_1304_e.pdf`)).toBeNull();
    expect(downloadRedirect("Gigabyte", `${GB1}${name}`)).toBeNull();
    expect(downloadRedirect("Gigabyte", `${GB}${name}?x=1`)).toBeNull();
    expect(downloadRedirect("Gigabyte", "https://www.gigabyte.com/FileList/Manual/mb_manual_x570-ud_e_v1.pdf")).toBeNull();
    expect(isDownloadAddress("Gigabyte", `${GB}${name}`) && isDownloadAddress("Gigabyte", `${GB1}${name}`)).toBe(true);
    expect(mainDownloadAddress("Gigabyte", `${GB1}${name}`)).toBe(`${GB1}${name}`);
    expect(mainDownloadAddress("Gigabyte", `${GB}${name}`)).toBe(`${GB}${name}`);
    // MSI's only redirect is from download.msi.com to download-2.
    expect(downloadRedirect("MSI", `${MSI_OLD}Z390-APRO.pdf`)).toBe(`${MSI_DL}Z390-APRO.pdf`);
    expect(downloadRedirect("MSI", `${MSI_DL}Z390-APRO.pdf`)).toBeNull();
    expect(downloadRedirect("ASRock", `${AR}B550M%20Pro%20RS.pdf`)).toBeNull();
  });
});

describe("the addresses Rig would ask for a board", () => {
  it("lists the download host's names, Gigabyte's with where each may redirect, and ASUS's list", () => {
    expect(manualCandidatesFor("MSI", "Z370-A PRO", "MS-7B48")).toEqual({ urls: manualAddresses("MSI", "Z370-A PRO", "MS-7B48") });
    const gb = manualCandidatesFor("Gigabyte", "B650 AORUS ELITE AX");
    expect(gb.urls).toEqual(manualAddresses("Gigabyte", "B650 AORUS ELITE AX"));
    expect(gb.fallbacks).toHaveLength(gb.urls.length);
    expect(gb.fallbacks?.[0]).toBeNull();
    const older = gb.urls.indexOf(`${GB}mb_manual_b650-aorus-elite-ax_e.pdf`);
    expect(gb.fallbacks?.[older]).toBe(`${GB1}mb_manual_b650-aorus-elite-ax_e.pdf`);
    expect(gb.fallbacks?.filter((f) => f !== null).map((f) => f!.slice(GB1.length)))
      .toEqual(["mb_manual_b650-aorus-elite-ax_e.pdf", "mb_manual_b650-aorus-elite-ax_e_v1.pdf"]);
    expect(manualCandidatesFor("ASUSTeK COMPUTER INC.", "PRIME Z790-P WIFI")).toEqual({
      urls: ["https://www.asus.com/support/api/product.asmx/GetPDManual?website=global&model=PRIME%20Z790-P%20WIFI&pdhashedid=&systemCode=asus"],
    });
    expect(asusManualList("ASUS PRIME Z790-P WIFI")).toBe(asusManualList("PRIME  Z790-P WIFI"));
    expect(manualCandidatesFor("Corsair", "RM850x")).toEqual({ urls: [] });
  });
});

describe("a search's budget", () => {
  it("fits every board's names in the requests a search may send, the likeliest first, and takes more with a bigger budget", () => {
    const boards: [string, string, string?][] = [
      ["MSI", "Z370-A PRO", "MS-7B48"], ["MSI", "MAG B760M MORTAR WIFI"], ["Gigabyte", "B650 GAMING X AX"], ["Gigabyte", "B760M DS3H AX"],
      ["Gigabyte", "B550 AORUS ELITE V2 (rev. 1.1)"], ["ASRock", "A620M-HDV/M.2+"],
    ];
    expect(MANUAL_PROBE_BUDGET).toBeLessThan(50);
    for (const [maker, model, code] of boards) {
      const list = manualAddresses(maker, model, code);
      expectSound(maker, list);
      expect(manualCandidatesFor(maker, model, code).urls).toEqual(list);
      // A bigger budget asks for the same names first, then more.
      const more = manualAddresses(maker, model, code, 500);
      expect(more.slice(0, list.length), model).toEqual(list);
      // A smaller one stops sooner.
      expect(costOf(maker, manualAddresses(maker, model, code, 10))).toBeLessThanOrEqual(10);
    }
    // Gigabyte's lists fill the budget, counting a second request for each older name that's sent on to download1.
    const gb = manualAddresses("Gigabyte", "X570 UD");
    expect(costOf("Gigabyte", gb)).toBe(probeShare(MANUAL_PROBE_BUDGET));
    expect(gb.length).toBeLessThan(costOf("Gigabyte", gb));
    expect(manualAddresses("Gigabyte", "X570 UD", undefined, 500).length).toBeGreaterThan(gb.length);
  });

  it("asks for MSI's board-code names last, after every marketing name", () => {
    const list = manualAddresses("MSI", "Z370-A PRO", "MS-7B48");
    const first = list.findIndex((u) => /\/E7B48v/.test(u));
    expect(first).toBe(6);
    expect(list.slice(first).every((u) => /\/E7B48v\d\.\d\.pdf$/.test(u))).toBe(true);
  });
});

describe("ASRock's manuals on its download host", () => {
  it("names the PDF after the model as ASRock writes it, spaces kept or as dashes", () => {
    const list = manualAddresses("ASRock", "B550M Pro RS");
    expect(list[0]).toBe(`${AR}B550M%20Pro%20RS.pdf`);
    expect(list).toContain(`${AR}B550M-Pro-RS.pdf`);
    expectSound("ASRock", list);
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
    expect(isDownloadAddress("MSI", "http://download-2.msi.com/archive/mnu_exe/mb/E7B48v1.2.pdf")).toBe(false);
    expect(isDownloadAddress("MSI", `${MSI_OLD}E7B48v1.2.pdf`)).toBe(false);
    expect(isDownloadAddress("MSI", "https://www.msi.com/archive/mnu_exe/mb/E7B48v1.2.pdf")).toBe(false);
    expect(isDownloadAddress("MSI", "https://download-2.msi.com.evil.net/archive/mnu_exe/mb/E7B48v1.2.pdf")).toBe(false);
    expect(isDownloadAddress("MSI", "https://download-2.msi.com/other/E7B48v1.2.pdf")).toBe(false);
    expect(isDownloadAddress("MSI", `${MSI_DL}sub/E7B48v1.2.pdf`)).toBe(false);
    // Each maker's own host only.
    expect(isDownloadAddress("ASRock", `${GB}mb_manual_x570-ud_e_v1.pdf`)).toBe(false);
    expect(isDownloadAddress("Gigabyte", "https://download.gigabyte.com/Files/Manual/mb_manual_x570-ud_e_v1.pdf")).toBe(false);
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
