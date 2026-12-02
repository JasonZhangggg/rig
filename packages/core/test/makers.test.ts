import { describe, expect, it } from "vitest";
import { addressProblem, makerHost } from "../src";

describe("which sites a manual may come from", () => {
  it("takes a known maker's own domain and its subdomains, and nothing that only looks like it", () => {
    expect(makerHost("ASUS", "asus.com")).toBe(true);
    expect(makerHost("ASUS", "dlcdnets.asus.com")).toBe(true);
    expect(makerHost("ROG", "rog.asus.com")).toBe(true);
    expect(makerHost("ASUSTeK COMPUTER INC.", "dlcdnets.asus.com")).toBe(true);
    expect(makerHost("ASUS", "asus.com.evil.net")).toBe(false);
    expect(makerHost("ASUS", "notasus.com")).toBe(false);
    expect(makerHost("ASUS", "asus.co")).toBe(false);
    expect(makerHost("ASUS", "msi.com")).toBe(false);
    expect(makerHost("Gigabyte", "download.gigabyte.com")).toBe(true);
    expect(makerHost("AORUS", "download.gigabyte.com")).toBe(true);
    expect(makerHost("Gigabyte Technology Co., Ltd.", "gigabyte.com")).toBe(true);
    expect(makerHost("Micro-Star International Co., Ltd.", "download.msi.com")).toBe(true);
    expect(makerHost("Western Digital", "documents.westerndigital.com")).toBe(true);
    expect(makerHost("WD", "wdc.com")).toBe(true);
    expect(makerHost("be quiet!", "www.bequiet.com")).toBe(true);
    expect(makerHost("G.SKILL", "gskill.com")).toBe(true);
    expect(makerHost("Lian Li", "lian-li.com")).toBe(true);
    expect(makerHost("Lian Li", "lianli.com")).toBe(false);
    expect(makerHost("Framework", "frame.work")).toBe(true);
    expect(makerHost("Noctua", "noctua.at")).toBe(true);
    expect(makerHost("Noctua", "noctua.com")).toBe(false);
  });

  it("for a maker Rig doesn't know, wants the maker's name in the site's own name", () => {
    expect(makerHost("Montech", "montech.com")).toBe(true);
    expect(makerHost("Montech", "download.montechpc.com")).toBe(true);
    expect(makerHost("Montech", "www.montech.com.tw")).toBe(true);
    expect(makerHost("Montech", "montech.com.evil.net")).toBe(false);
    expect(makerHost("Montech", "evil.net")).toBe(false);
    expect(makerHost("Montech", "com.tw")).toBe(false);
    expect(makerHost("XY", "xy.com")).toBe(false);
    expect(makerHost("Montech", "10.0.0.1")).toBe(false);
  });

  it("wants https, no user name or port, and the host to be the maker's", () => {
    expect(addressProblem("ASUS", "https://dlcdnets.asus.com/pub/m.pdf")).toBeNull();
    expect(addressProblem("ASUS", "http://dlcdnets.asus.com/pub/m.pdf")).toMatch(/https/);
    expect(addressProblem("ASUS", "https://dlcdnets.asus.com:8443/m.pdf")).toMatch(/port/);
    expect(addressProblem("ASUS", "https://asus.com@evil.net/m.pdf")).toMatch(/user name/);
    expect(addressProblem("ASUS", "https://evil.net/asus.com/m.pdf")).toMatch(/evil.net isn't ASUS's own site \(asus.com\)/);
    expect(addressProblem("ASUS", "file:///etc/passwd")).toMatch(/https/);
    expect(addressProblem("ASUS", "not a url")).toMatch(/web address/);
  });
});
