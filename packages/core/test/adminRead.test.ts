// Look with admin rights: which reads need them, and the Rig app's path for one: the person's Look on a card, the
// helper's nonce for exactly that read, Windows' prompt, one run.
import { describe, expect, it, vi } from "vitest";
import {
  ADMIN_READ_WORDS, adminReadHash, adminReadLine, adminReadSays, checkRead, LocalClient, MemoryStore, readNeedsAdmin,
  type ChatEvent, type HelperLink, type PcReadResult, type RigAi, type StepRpc,
} from "../src/index";
import { APPROVE_DECLINED } from "../src/local";
import { SimulatedLink, fixtures } from "../src/demo";
import { DEMO_FEATURES_READ } from "../src/demo/features";

const FEATURES = "Get-WindowsOptionalFeature -Online -FeatureName NetFx3";

describe("which reads need admin rights", () => {
  it("names the commands whose rows say admin, and none for a plain read or a change", () => {
    expect(readNeedsAdmin(FEATURES).map((c) => c.name)).toEqual(["Get-WindowsOptionalFeature"]);
    expect(readNeedsAdmin("dism /online /get-features /format:table").map((c) => c.name)).toEqual(["dism"]);
    expect(readNeedsAdmin("Get-Service -Name wuauserv")).toEqual([]);
    expect(readNeedsAdmin("Enable-WindowsOptionalFeature -Online -FeatureName TelnetClient")).toEqual([]);
    expect(readNeedsAdmin(DEMO_FEATURES_READ)).not.toEqual([]);
  });

  it("takes admin: true only on a read that needs it", () => {
    expect(checkRead({ kind: "cmdlet", command: FEATURES, admin: true })).toEqual({ kind: "cmdlet", command: FEATURES, admin: true });
    expect(checkRead({ kind: "cmdlet", command: "Get-Service -Name wuauserv", admin: true })).toBe(ADMIN_READ_WORDS.notNeeded);
    expect(checkRead({ kind: "cmdlet", command: "Get-Service -Name wuauserv" })).toEqual({ kind: "cmdlet", command: "Get-Service -Name wuauserv" });
  });

  it("says on the card what the read looks at, in the rows' words", () => {
    expect(adminReadLine(adminReadSays(FEATURES))).toBe("Lists Windows features.");
  });

  it("fingerprints a read the way the helper does (its self-test holds the same value)", async () => {
    expect(await adminReadHash(FEATURES)).toBe("8f49fbbb3d37a490aafdd9e6a7b03023e1a994a09a8d754290c6ed21aa35c628");
  });
});

describe("a read with admin rights in Rig's own chat", () => {
  /** A helper that holds the read, and an AI that asks for it once and keeps what came back. */
  function setUp(o: { approve?: (nonce: string, hash: string) => Promise<void>; run?: StepRpc["read.admin.run"]["reply"] } = {}) {
    const calls: string[] = [];
    const step = async <K extends keyof StepRpc>(method: K, params: StepRpc[K]["params"]): Promise<StepRpc[K]["reply"]> => {
      if (method.startsWith("read.")) calls.push(method);
      if (method === "read.admin.preview") {
        const { script } = params as { script: string };
        return { nonce: "a".repeat(32), hash: await adminReadHash(script), expiresAt: "2026-11-17T20:10:00.000Z" } as StepRpc[K]["reply"];
      }
      if (method === "read.admin.run") return (o.run ?? { printed: "FeatureName : NetFx3\nState : Enabled" }) as StepRpc[K]["reply"];
      throw new Error(`unexpected ${method}`);
    };
    const sim = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts, { now: () => 0 });
    const link: HelperLink = { hello: () => sim.hello(), inventory: () => sim.inventory(), facts: () => sim.facts(), snapshot: () => sim.snapshot(), apply: (c) => sim.apply(c), step };
    const got: PcReadResult[] = [];
    const ai = {
      async ask(_req, onEvent, _signal, read) {
        got.push(...(await read!([{ id: "r1", kind: "cmdlet", command: FEATURES, admin: true }])));
        onEvent({ type: "done" });
      },
    } as RigAi;
    const approve = vi.fn(o.approve ?? (async () => { calls.push("prompt"); }));
    const client = new LocalClient(link, new MemoryStore(), null, { tickMs: 1e9, syncEveryMs: 1e9, now: () => new Date("2026-11-17T20:00:00").getTime(), approveStep: approve, ai });
    return { client, calls, got, approve };
  }

  /** Asks, and answers the card with `yes` once it shows. */
  async function ask(c: ReturnType<typeof setUp>, yes: boolean) {
    await c.client.start();
    const events: ChatEvent[] = [];
    await c.client.chat(c.client.id, [{ id: "q", from: "you", text: "Is .NET 3.5 on?" }], (e) => {
      events.push(e);
      if (e.type === "adminRead" && e.ask.state === "waiting") queueMicrotask(() => c.client.answerAdminRead(e.ask.id, yes));
    });
    return events.flatMap((e) => (e.type === "adminRead" ? [e.ask.state] : []));
  }

  it("waits for Look, then Windows' prompt approves exactly that read, and the helper runs it once", async () => {
    const c = setUp();
    expect(await ask(c, true)).toEqual(["waiting", "looking", "done"]);
    expect(c.calls).toEqual(["read.admin.preview", "prompt", "read.admin.run"]);
    expect(c.approve).toHaveBeenCalledWith("a".repeat(32), await adminReadHash(FEATURES));
    expect(c.got).toEqual([{ id: "r1", ok: true, text: "FeatureName : NetFx3\nState : Enabled" }]);
  });

  it("runs nothing after Not now, and the answer goes on without it", async () => {
    const c = setUp();
    expect(await ask(c, false)).toEqual(["waiting", "declined"]);
    expect(c.calls).toEqual([]);
    expect(c.got).toEqual([{ id: "r1", ok: false, error: ADMIN_READ_WORDS.declined }]);
  });

  it("runs nothing when Windows' prompt is answered No", async () => {
    const c = setUp({ approve: async () => { throw new Error(APPROVE_DECLINED); } });
    expect(await ask(c, true)).toEqual(["waiting", "looking", "declined"]);
    expect(c.calls).toEqual(["read.admin.preview"]);
    expect(c.got[0]).toEqual({ id: "r1", ok: false, error: ADMIN_READ_WORDS.promptNo });
  });

  it("can't be asked for from an AI app over MCP, where nobody can press Look", async () => {
    const c = setUp();
    await c.client.start();
    const here = await c.client.aiData.here!();
    expect(await here!.read!([{ id: "r1", kind: "cmdlet", command: FEATURES, admin: true }])).toEqual([{ id: "r1", ok: false, error: ADMIN_READ_WORDS.ownChatOnly }]);
    expect(c.calls).toEqual([]);
  });
});
