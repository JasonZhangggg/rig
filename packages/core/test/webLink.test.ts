import { describe, expect, it } from "vitest";
import { linkWords, shortTitle, trimUrl, wasRead, webUrl } from "../src";

const at = (u: string) => webUrl(u)!;

describe("web addresses in an answer", () => {
  it.each([
    "http://nvidia.com", "https://user@nvidia.com/", "https://nvidia.com:8443/x", "https://192.168.1.1/", "https://localhost/", "https://xn--nvida-q4a.com/",
    "https://nvidiа.com/", "javascript:alert(1)", "https://nvidia.com/a b", "file:///C:/x", "ms-settings:display", "",
  ])("never links %s", (u) => expect(webUrl(u)).toBeNull());

  it("knows a page the answer read, whatever part of it is linked", () => {
    const read = ["https://www.nvidia.com/en-us/drivers/", undefined, "rig:change/1"];
    expect(wasRead("https://www.nvidia.com/en-us/drivers#game-ready", read)).toBe(true);
    expect(wasRead("https://www.nvidia.com/en-us/drivers/other", read)).toBe(false);
    expect(wasRead("https://nvidia.com.evil.example/en-us/drivers/", read)).toBe(false);
  });

  it("shows the real address when the words name another site", () => {
    expect(linkWords("NVIDIA's page", at("https://www.nvidia.com/drivers"))).toBe("NVIDIA's page");
    expect(linkWords("nvidia.com", at("https://www.nvidia.com/drivers"))).toBe("nvidia.com");
    expect(linkWords("https://nvidia.com/drivers", at("https://evil.example/drivers"))).toBe("evil.example/drivers");
    expect(linkWords("Get setup.exe", at("https://download.msi.com/setup.exe"))).toBe("Get setup.exe");
  });

  it("leaves the sentence's own marks out of an address", () => {
    expect(trimUrl("https://a.com/x).")).toBe("https://a.com/x");
    expect(trimUrl("https://a.com/x_(y)")).toBe("https://a.com/x_(y)");
  });

  it("shortens a page's title to what it's about", () => {
    expect(shortTitle("MAG B650 TOMAHAWK WIFI | Motherboard | MSI Global - The Leading Brand in High-end Gaming")).toBe("MAG B650 TOMAHAWK WIFI");
    expect(shortTitle("MSI Support")).toBe("MSI Support");
  });
});
