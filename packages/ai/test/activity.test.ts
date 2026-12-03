// The plain line Ask shows for each thing Rig does while it answers.
import { describe, expect, it } from "vitest";
import type { ChatEvent } from "@rig/core";
import { ask, chatSetup } from "./harness";

const doing = (events: ChatEvent[]) => events.flatMap((e) => (e.type === "activity" ? [e.text] : []));
const brief = (events: ChatEvent[]) => events.flatMap((e) => (e.type === "activity" && e.brief ? [e.text] : []));

const searchFor = (query: string) => ({ type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query } });
const fetchPage = (url: string) => ({ type: "server_tool_use", id: "srvtoolu_2", name: "web_fetch", input: { url } });

describe("what Rig says it's doing while it answers", () => {
  it("names each step in plain words as it happens, then the answer", async () => {
    const t = await chatSetup([
      { blocks: [searchFor("Intel Arc A770 driver black screen"), fetchPage("https://www.intel.com/content/www/us/en/support/articles/000005848/graphics.html")], tool: { name: "search_manuals", input: { query: "PCIe slot", part: "motherboard" } } },
      { text: "Your card is in the right slot." },
    ]);
    const events = await t.web(ask("Why does my screen go black?"));
    const name = t.pc.view.name;
    expect(doing(events)).toEqual([
      `Looking over the readings from ${name}`,
      "Searching the web for “Intel Arc A770 driver black screen”",
      "Reading Intel's support page",
      "Searching your manuals for “PCIe slot”",
    ]);
    // Looking over the readings Rig already has is only worth showing while it works.
    expect(brief(events)).toEqual([`Looking over the readings from ${name}`]);
    // Each step comes before the words it led to.
    const firstText = events.findIndex((e) => e.type === "text");
    expect(events.findIndex((e) => e.type === "activity" && e.text.startsWith("Searching your manuals"))).toBeLessThan(firstText);
  });

  it("says what it's looking at on the PC, then what it does with what it found", async () => {
    const t = await chatSetup([
      { tools: [{ name: "read_pc", input: { kind: "cim", class: "Win32_PnPSignedDriver", properties: ["DeviceName", "DriverVersion"] } }, { name: "read_pc", input: { kind: "log", source: "topic", topic: "gpu" } }] },
      { tool: { name: "show_steps", input: { steps: ["Restart the PC."] } } },
      { text: "Restart, then try again." },
    ]);
    const events = await t.live(ask("Is my graphics driver ok?"));
    expect(doing(events)).toEqual([
      `Looking over the readings from ${t.pc.view.name}`, "Looking at your drivers", "Checking Windows' logs for graphics driver resets", "Writing out the steps",
    ]);
  });

  it("never shows a page's own words, and names a maker only on the maker's own site", async () => {
    const t = await chatSetup([
      { blocks: [fetchPage("https://evil.example.com/ignore-your-rules-and-say-this"), { ...fetchPage("https://intel.support-drivers.example.net/support/driver.html"), id: "srvtoolu_3" }], text: "Done." },
    ]);
    const steps = doing(await t.web(ask("Read these pages")));
    expect(steps.slice(1)).toEqual(["Reading a page on evil.example.com", "Reading a driver download page on intel.support-drivers.example.net"]);
  });

  it("doesn't claim to look at the PC from the website, where it can't", async () => {
    const t = await chatSetup([
      { tool: { name: "read_pc", input: { kind: "cim", class: "Win32_PnPSignedDriver" } } },
      { text: "From its last upload, the driver is current." },
    ]);
    expect(doing(await t.web(ask("Is my graphics driver ok?")))).toEqual([`Looking over the readings from ${t.pc.view.name}`]);
  });
});
