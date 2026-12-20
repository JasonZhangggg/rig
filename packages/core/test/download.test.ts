// The download step: Rig fetches a maker's own file, keeps it under a name and in a folder it picks, and never runs it.
// These hold the address rules and the place it goes to what the helper's own check (Download.cs) gives.
import { describe, expect, it } from "vitest";
import { canonicalNative, checkStep, DOWNLOADS, downloadPlace, makerLinks, makerUrl, makerUrlsIn, nativeRows, stepHash, stepsTitle, type Step } from "../src";

const url = "https://download.msi.com/dvr_exe/mb/intel_rst_w10.zip";
const step = (op: Record<string, unknown>) => ({ kind: "native", op: { name: "download", what: "Intel RST driver for the Z370-A PRO", ...op } }) as unknown as Step;
const refused = (op: Record<string, unknown>) => {
  const v = checkStep(step(op));
  return v.status === "refused" ? v.refused : null;
};

describe("a download step", () => {
  it("is amber, runs without admin rights and says it is never run", () => {
    const v = checkStep(step({ url }));
    expect(v).toMatchObject({ status: "allowed", tier: 2, admin: false });
    expect(v.status === "allowed" && v.reasons.join(" ")).toMatch(/never runs it/);
  });

  it("stays allowed after the chat has read a web page, since finding the file means reading one", () => {
    expect(checkStep(step({ url }), { tainted: true })).toMatchObject({ status: "allowed", tier: 2 });
  });

  it("goes where Rig says, whatever the proposal says", () => {
    const op = canonicalNative({ name: "download", url, what: "x", to: "C:\\Windows\\x.exe", file: "evil.exe", folder: "C:\\", tier: 0 });
    expect(op).toEqual({ name: "download", url, what: "x" });
    expect(downloadPlace({ url })).toEqual({ host: "download.msi.com", file: "C:\\Rig\\Downloads\\download.msi.com\\intel_rst_w10.zip", folder: "C:\\Rig\\Downloads\\download.msi.com\\intel_rst_w10" });
    expect(downloadPlace({ url: "https://downloadmirror.intel.com/773229/SetupRST.exe" })).toEqual({ host: "downloadmirror.intel.com", file: "C:\\Rig\\Downloads\\downloadmirror.intel.com\\SetupRST.exe" });
  });

  it("keeps the file's name inside its folder, whatever the address spells", () => {
    for (const [path, name] of [
      ["/a/My%20Driver.zip", "My_20Driver.zip"],
      ["/a/..%5c..%5cWindows%5cx.exe", null],
      ["/a/x.exe:Zone.Identifier", null],
      ["/a/.hidden.zip", "hidden.zip"],
      ["/a/x.zip.", null],
      ["/a/nul.zip", null],
      ["/a/COM1.driver.exe", null],
      ["/a/.zip", null],
      ["/a/", null],
      ["/a/setup.EXE", "setup.EXE"],
    ] as const) {
      const place = downloadPlace({ url: `https://download.msi.com${path}` });
      expect(place?.file ?? null, path).toBe(name && `${DOWNLOADS.folder}\\download.msi.com\\${name}`);
    }
  });

  it("is refused for anything but https on a maker's own host", () => {
    for (const bad of [
      "http://download.msi.com/a.zip",
      "ftp://download.msi.com/a.zip",
      "https://example.com/a.zip",
      "https://msi.com.evil.io/a.zip",
      "https://download.msi.com.evil.io/a.zip",
      "https://evil.io/download.msi.com/a.zip",
      "https://download.msi.com@evil.io/a.zip",
      "https://user:pw@download.msi.com/a.zip",
      "https://download.msi.com:443/a.zip",
      "https://download.msi.com:8443/a.zip",
      "https://download.msi.com\\@evil.io/a.zip",
      "https://download.msi.com./a.zip",
      "https://download.m\u0455i.com/a.zip",
      "https://xn--download-msi.com/a.zip",
      "https://download.msi.com/a/../b.zip",
      "https://download.msi.com/a/%2e%2e/b.zip",
      "https://download.msi.com/a b.zip",
      "https://download.msi.com/a\u202ezip.exe",
      "https://download.msi.com/a.zip\n",
      " https://download.msi.com/a.zip",
      "//download.msi.com/a.zip",
      `https://download.msi.com/${"a".repeat(2000)}.zip`,
    ]) expect(refused({ url: bad }), bad).toBeTruthy();
    expect(refused({ url: "https://example.com/a.zip" })).toMatch(/makers' own sites/);
    expect(refused({ url: 5 })).toBeTruthy();
  });

  it("lowers the host and drops the part after #, and changes nothing else", () => {
    expect(makerUrl("HTTPS://Download.MSI.com/Dvr/A.zip?x=1#frag")?.url).toBe("https://download.msi.com/Dvr/A.zip?x=1");
  });

  it("takes only a whole SHA-256 as the maker's checksum", () => {
    const sum = "0123456789abcdef".repeat(4);
    expect(canonicalNative({ name: "download", url, what: "x", sha256: sum.toUpperCase() })).toMatchObject({ sha256: sum });
    for (const bad of ["abc", `${sum}0`, sum.replace("0", "g"), 5]) expect(refused({ url, sha256: bad }), String(bad)).toMatch(/SHA-256/);
    const v = checkStep(step({ url, sha256: sum }));
    expect(v.status === "allowed" && v.reasons.join(" ")).not.toMatch(/no checksum/);
  });

  it("needs plain words for the file, with nothing hidden in them", () => {
    for (const what of ["", "   ", "a\nb", "x\u202ey", "a".repeat(121)]) expect(refused({ url, what }), JSON.stringify(what)).toBeTruthy();
  });

  it("holds the kept file's name to the never list", () => {
    const v = checkStep(step({ url: "https://download.msi.com/a/RigHelper.exe" }));
    expect(v).toMatchObject({ status: "refused", why: "never" });
  });

  it("has one fingerprint for the same download however it was written, and another for any change", async () => {
    const a = await stepHash({ kind: "native", op: canonicalNative({ name: "download", url, what: "x" }) as never });
    expect(await stepHash({ kind: "native", op: canonicalNative({ what: "x", name: "download", url: "HTTPS://DOWNLOAD.MSI.COM/dvr_exe/mb/intel_rst_w10.zip#x" }) as never })).toBe(a);
    expect(await stepHash({ kind: "native", op: canonicalNative({ name: "download", url: `${url}?v=2`, what: "x" }) as never })).not.toBe(a);
    expect(await stepHash({ kind: "native", op: canonicalNative({ name: "download", url, what: "x", sha256: "0".repeat(64) }) as never })).not.toBe(a);
  });

  it("has the fingerprint the helper works out for the same download", async () => {
    // Download.cs's self-test pins its fingerprint of this op to the same value, so the app and the helper agree on what was approved.
    const op = canonicalNative({ name: "download", url, what: "Intel RST driver for the Z370-A PRO", sha256: "3F".repeat(32) });
    expect(await stepHash({ kind: "native", op } as Step)).toBe("fc9fc5321ec3701cedc3a4db64b9bdd5137b999261c85f7ae6fff0967cd017dd");
  });

  it("names the file and the maker's site in the changes log", () => {
    expect(stepsTitle([step({ url })])).toBe("Downloaded intel_rst_w10.zip from download.msi.com");
    expect(nativeRows(canonicalNative({ name: "download", url, what: "x" }) as never)).toEqual([["C:\\Rig\\Downloads\\download.msi.com\\intel_rst_w10.zip", "Not downloaded yet", "Downloaded, checked and kept"]]);
  });
});

describe("the addresses Rig reads on a page", () => {
  it("are only the https ones on makers' own hosts, as Rig keeps them", () => {
    const page = `Download: [Intel RST](https://download.msi.com/dvr_exe/mb/intel_rst_w10.zip). See also https://www.msi.com/Motherboard/Z370-A-PRO/support,
      http://download.msi.com/plain.zip <a href="https://evil.io/x.zip">x</a> https://download.msi.com.evil.io/y.zip HTTPS://WWW.INTEL.COM/content/a.html#top`;
    expect(makerUrlsIn(page).sort()).toEqual(["https://download.msi.com/dvr_exe/mb/intel_rst_w10.zip", "https://www.intel.com/content/a.html", "https://www.msi.com/Motherboard/Z370-A-PRO/support"]);
  });

  it("read an address in a page's HTML as the page gives it, with &amp; as &", () => {
    expect(makerUrlsIn(`<a href="https://download.msi.com/dvr_exe/mb/intel_rst_w10.zip?v=17&amp;lang=en">Download</a>`)).toEqual(["https://download.msi.com/dvr_exe/mb/intel_rst_w10.zip?v=17&lang=en"]);
  });
});

describe("links under an answer's steps", () => {
  it("keep only makers' own https pages, four at most", () => {
    const links = makerLinks([
      { label: "MSI support page", url: "https://www.msi.com/Motherboard/Z370-A-PRO/support#driver" },
      { label: "Not a maker", url: "https://evil.io/" },
      { label: "Script", url: "javascript:alert(1)" },
      { label: "", url: "https://www.msi.com/" },
      { label: "a", url: "https://www.intel.com/a" }, { label: "b", url: "https://www.intel.com/b" }, { label: "c", url: "https://www.intel.com/c" }, { label: "d", url: "https://www.intel.com/d" },
    ]);
    expect(links).toHaveLength(4);
    expect(links[0]).toEqual({ label: "MSI support page", url: "https://www.msi.com/Motherboard/Z370-A-PRO/support" });
    expect(makerLinks("nope")).toEqual([]);
  });
});
