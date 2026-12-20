// Starting a downloaded installer and Safe Mode from Ask. An installer step is offered only for a file a download step in
// this chat keeps. Safe Mode is on or off. Both are red, and like any red step still offered once the chat read outside text.
import { describe, expect, it } from "vitest";
import { buildPC, type ChatEvent, type PcRead, type PcReadResult } from "@rig/core";
import { SimulatedLink, fixtures } from "@rig/core/demo";
import { SYSTEM, answer, checkProposal, toolDefinitions, type ChatContext, type Progress } from "../src/chat";
import { fakeClaude, type FakeRound } from "../src/testing";
import { ask, chatSetup, lastToolResults, of } from "./harness";

type ProposeInput = Parameters<typeof checkProposal>[0];

const ZIP = "https://download.msi.com/dvr_exe/mb/intel_rst_w10.zip";
const SETUP = "C:\\Rig\\Downloads\\download.msi.com\\intel_rst_w10\\SetupRST.exe";
const page = {
  type: "web_fetch_tool_result", tool_use_id: "srvtoolu_1",
  content: { type: "web_fetch_result", url: "https://www.msi.com/Motherboard/Z370-A-PRO/support", retrieved_at: "2026-12-01T08:00:00Z", content: { type: "document", title: "Support", source: { type: "text", media_type: "text/plain", data: `Intel RST 17.11 ${ZIP}` } } },
};
const install = (place = SETUP) => ({ runInstaller: { place, name: "Intel RST 17.11 for the Z370-A PRO" } });
const propose = (steps: unknown[], title = "Install Intel RST"): FakeRound => ({ tool: { name: "propose_change", input: { title, why: "You asked for it.", steps } } });

async function context(over: Partial<ChatContext> = {}): Promise<ChatContext> {
  const f = fixtures.atlas;
  const link = new SimulatedLink(f.inv, f.facts, { now: () => Date.now() });
  const [inventory, facts, snap] = await Promise.all([link.inventory(), link.facts(), link.snapshot()]);
  const { findings: _f, ...view } = buildPC(inventory, snap, facts);
  return { view, facts, inventory, live: true, commandSteps: true, recipeSteps: true, ...over } as ChatContext;
}
const check = async (steps: unknown[], downloads: string[] = [], tainted = true) =>
  checkProposal({ title: "Install", why: "x", steps } as unknown as ProposeInput, await context(), tainted, [], [], new Set(), new Set(downloads));

describe("what Ask is told", () => {
  it("offers {runInstaller} and {safeMode}, preferred to a command that does the same", () => {
    const items = JSON.stringify((toolDefinitions.find((t) => t.name === "propose_change")!.input_schema as { properties: { steps: unknown } }).properties.steps);
    expect(items).toContain("runInstaller");
    expect(items).toContain("safeMode");
    expect(SYSTEM).toContain("Prefer {runInstaller} for a file a {download} step saved: a plain command running it is a weaker red card");
    expect(SYSTEM).toContain("Prefer it to a bcdedit command for Safe Mode start");
    expect(SYSTEM).toContain("For Safe Mode start, use {safeMode} instead.");
    expect(SYSTEM).not.toContain("start a new chat");
  });

  it("is told the order for a setup with a maker's driver and a firmware step, and never to restart the PC", () => {
    expect(SYSTEM).toMatch(/back up first; propose the \{download\}.*\{safeMode\} on just before the firmware step; the firmware step itself as show_steps with firmwareSetup: true.*then \{runInstaller\}.*stay in the same chat even after it read the maker's page.*Never restart the PC yourself/);
  });
});

describe("an installer step", () => {
  it("is refused for a file no download in this chat keeps, with what to do", async () => {
    expect(await check([install()])).toMatch(/^Step 1: runInstaller: Rig only starts an installer a \{download\} step in this chat keeps/);
    expect(await check([install("C:\\Rig\\Downloads\\download.msi.com\\other\\SetupRST.exe")], [ZIP])).toMatch(/this chat keeps/);
  });

  it("is refused for a file that isn't an installer, or a place outside Rig's downloads folder", async () => {
    expect(await check([install("C:\\Rig\\Downloads\\download.msi.com\\intel_rst_w10\\install.bat")], [ZIP])).toMatch(/Step 1: runInstaller: Rig only starts an installer: a file ending in \.exe or \.msi/);
    expect(await check([install("C:\\Windows\\System32\\cmd.exe")], [ZIP])).toMatch(/Step 1: runInstaller: .*under C:\\Rig\\Downloads/);
  });

  it("is offered red for a file the chat's download keeps, even after the chat read the maker's page", async () => {
    expect(await check([install()], [ZIP])).toMatchObject({ tier: 3, steps: [{ kind: "native", op: { name: "runInstaller", place: SETUP, what: "Intel RST 17.11 for the Z370-A PRO" } }] });
  });

  it("starts a file from a download on an earlier card, which the app sends with the chat", async () => {
    const t = await chatSetup([{ blocks: [page], ...propose([install()]) }, { text: "Review the card to start the installer." }]);
    const events = await t.live(ask("Install the Intel RST driver Rig downloaded."), { downloads: [ZIP] });
    expect(of(events, "proposal")).toMatchObject([{ proposal: { tier: 3, tainted: true, steps: [{ kind: "native", op: { name: "runInstaller", place: SETUP } }] } }]);

    const none = await chatSetup([propose([install()]), { text: "Download it first." }]);
    expect(of(await none.live(ask("Install the Intel RST driver.")), "proposal")).toEqual([]);
    expect(lastToolResults(none.seen[1])).toContain("Rig only starts an installer a {download} step in this chat keeps");

    // An address the app didn't put on a card of its own, or one that isn't a maker's, counts for nothing.
    const told = await chatSetup([propose([install("C:\\Rig\\Downloads\\download.msi.com\\x\\SetupRST.exe")]), { text: "No." }]);
    expect(of(await told.live(ask("Install it.")), "proposal")).toEqual([]);
    const evil = await chatSetup([propose([install("C:\\Rig\\Downloads\\evil.example\\SetupRST.exe")]), { text: "No." }]);
    expect(of(await evil.live(ask("Install it."), { downloads: ["https://evil.example/SetupRST.exe"] }), "proposal")).toEqual([]);
  });

  it("still knows the chat's downloads when the answer goes on after the PC's reads", async () => {
    const rounds: FakeRound[] = [
      { tool: { name: "read_pc", input: { kind: "script", script: `Get-ChildItem -LiteralPath '${SETUP.slice(0, SETUP.lastIndexOf("\\"))}'` } } },
      propose([install()]),
      { text: "I put a card above." },
    ];
    const claude = fakeClaude(rounds);
    let kept: Progress | undefined;
    const ctx = await context({ pause: async (p) => { kept = JSON.parse(JSON.stringify(p)); return "resume-note"; } });
    const first: ChatEvent[] = [];
    const history = [{ from: "you" as const, text: "Install Intel RST." }];
    await answer(claude.client, ctx, { history, downloads: [ZIP] }, (e) => { first.push(e); });
    expect(kept?.downloads).toEqual([ZIP]);
    const reads = of(first, "reads")[0].reads as PcRead[];
    const results: PcReadResult[] = reads.map((r) => ({ id: r.id, ok: true, text: "SetupRST.exe" }));
    const second: ChatEvent[] = [];
    await answer(claude.client, ctx, { history, resume: { progress: kept!, results } }, (e) => { second.push(e); });
    expect(of(second, "proposal")).toMatchObject([{ proposal: { steps: [{ kind: "native", op: { name: "runInstaller" } }] } }]);
  });
});

describe("a Safe Mode step", () => {
  it("is offered red in a chat that read nothing from outside, and only on or off", async () => {
    expect(await check([{ safeMode: { on: true } }], [], false)).toMatchObject({ tier: 3, steps: [{ kind: "native", op: { name: "safeMode", on: true } }] });
    expect(await check([{ safeMode: { on: false } }], [], false)).toMatchObject({ tier: 3 });
    expect(await check([{ safeMode: { on: "network" } }], [], false)).toMatch(/^Step 1: safeMode: A Safe Mode step needs on: true/);
    expect(await check([{ safeMode: { on: true, element: "testsigning" } }], [], false)).toMatchObject({ steps: [{ op: { name: "safeMode", on: true } }] });
  });

  it("is still offered once the chat read outside text, like other red steps, with the reason on the card", async () => {
    const checked = await check([{ safeMode: { on: true } }], [], true);
    expect(checked).toMatchObject({ tier: 3, steps: [{ kind: "native", op: { name: "safeMode", on: true } }] });
  });
});
