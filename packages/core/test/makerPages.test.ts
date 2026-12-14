import { describe, expect, it } from "vitest";
import { addressProblem, boardCode, isMsiManualAddress, msiManualAddresses, supportPage } from "../src";

describe("MSI's manuals by board code", () => {
  it("names the PDFs after the board code, oldest version first, on both download hosts", () => {
    const { model, code } = boardCode("Z370-A PRO (MS-7B48)");
    const list = msiManualAddresses({ maker: "Micro-Star International Co., Ltd.", kind: "motherboard", code });
    expect(model).toBe("Z370-A PRO");
    expect(list.slice(0, 4)).toEqual([
      "https://download.msi.com/archive/mnu_exe/mb/E7B48v1.0.pdf",
      "https://download-2.msi.com/archive/mnu_exe/mb/E7B48v1.0.pdf",
      "https://download.msi.com/archive/mnu_exe/mb/E7B48v1.1.pdf",
      "https://download-2.msi.com/archive/mnu_exe/mb/E7B48v1.1.pdf",
    ]);
    expect(list).toContain("https://download.msi.com/archive/mnu_exe/mb/E7B48v1.2.pdf");
    expect(list.at(-1)).toBe("https://download-2.msi.com/archive/mnu_exe/mb/E7B48v3.5.pdf");
    expect(list.length).toBe(36);
    expect(new Set(list).size).toBe(list.length);
    // Every one is on MSI's own site, so the server's checks take it like any other.
    for (const u of list) { expect(addressProblem("MSI", u)).toBeNull(); expect(isMsiManualAddress(u)).toBe(true); }
  });

  it("works from a board that gives only its code, in any case", () => {
    expect(msiManualAddresses({ maker: "MSI", kind: "motherboard", code: "ms-7c56" })[0]).toBe("https://download.msi.com/archive/mnu_exe/mb/E7C56v1.0.pdf");
  });

  it("guesses nothing for another maker, another kind of part or a model with no code", () => {
    expect(msiManualAddresses({ maker: "ASUS", kind: "motherboard", code: "MS-7B48" })).toEqual([]);
    expect(msiManualAddresses({ maker: "MSI", kind: "gpu", code: "MS-7B48" })).toEqual([]);
    expect(msiManualAddresses({ maker: "MSI", kind: "motherboard" })).toEqual([]);
    expect(msiManualAddresses({ maker: "MSI", kind: "motherboard", code: "../../x" })).toEqual([]);
  });

  it("knows an address from MSI's download hosts from any other", () => {
    expect(isMsiManualAddress("https://download.msi.com/archive/mnu_exe/mb/E7B48v1.2.pdf")).toBe(true);
    expect(isMsiManualAddress("http://download.msi.com/archive/mnu_exe/mb/E7B48v1.2.pdf")).toBe(false);
    expect(isMsiManualAddress("https://www.msi.com/archive/mnu_exe/mb/E7B48v1.2.pdf")).toBe(false);
    expect(isMsiManualAddress("https://download.msi.com.evil.net/archive/mnu_exe/mb/E7B48v1.2.pdf")).toBe(false);
    expect(isMsiManualAddress("https://download.msi.com/other/E7B48v1.2.pdf")).toBe(false);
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
