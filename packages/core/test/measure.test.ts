import { describe, expect, it } from "vitest";
import { measurable, measureChange, MEASURE_MIN_WINDOWS, policyCommand, recipeCommand, recipeOf, taskCommand, type BootTime, type Change, type Command, type HistoryPoint } from "../src";

const H = 3_600_000, D = 24 * H;
const at = Date.parse("2026-11-20T12:00:00Z");

function change(cmd: Command | null, extra: Partial<Change> = {}): Change {
  const applied = cmd ? [{ step: { kind: "command", cmd }, undo: {}, rows: [] }] : [];
  return { id: "c1", machineId: "pc", at: new Date(at).toISOString(), title: "t", by: "you", status: "applied", why: "", diff: [], result: "", tier: 2, applied, ...extra } as unknown as Change;
}

const recipe = (id: string, value: string) => recipeCommand({ kind: "recipe", id, params: { [Object.keys(recipeOf(id)!.params)[0]]: value } }) as Command;

/** Quiet windows every 10 minutes, `hours` long, from `from`. */
function windows(from: number, hours: number, mem: number, cpuLoad: number, busy = false): HistoryPoint[] {
  return Array.from({ length: hours * 6 }, (_, i) => ({ t: from + i * 600_000, cpu: 50, gpu: 40, busy, mem, cpuLoad }));
}

const boot = (t: number, mainMs: number): BootTime => ({ t, ms: mainMs + 20_000, mainMs });

describe("which changes Rig measures", () => {
  it("measures background recipes, services and scheduled tasks, not looks", () => {
    expect(measurable(change(recipe("edgeStartupBoost", "off")))).toBe(true);
    expect(measurable(change(recipe("sysMain", "off")))).toBe(true);
    expect(measurable(change(taskCommand({ path: "\\Microsoft\\Windows\\Autochk\\Proxy", enabled: false }) as Command))).toBe(true);
    expect(measurable(change(recipe("darkMode", "dark")))).toBe(false);
    // Game Bar recording as an earlier Rig turned it off, with the policy for the whole PC.
    expect(measurable(change(policyCommand({ scope: "machine", key: "Microsoft\\Windows\\GameDVR", name: "AllowGameDVR", type: "dword", value: 0 }) as Command))).toBe(true);
    expect(measurable(change(recipe("fileExtensions", "show")))).toBe(false);
  });

  it("measures turning a startup app off", () => {
    const c = change(null, { applied: [{ step: { kind: "fix", call: { kind: "startup.app", name: "Spotify", enabled: false } }, undo: {}, rows: [] }] } as unknown as Partial<Change>);
    expect(measurable(c)).toBe(true);
  });
});

describe("measuring a change", () => {
  const c = change(recipe("sysMain", "off"));
  const before = windows(at - 3 * D, 10, 55, 9);

  it("waits until the PC has restarted and been used for a few hours", () => {
    const boots = [boot(at - 2 * D, 30_000), boot(at - D, 30_000)];
    expect(measureChange(c, before, boots, at + 2 * H)).toEqual({ status: "waiting", text: "Rig compares once you've restarted and used the PC for a few hours." });
    const after = boots.concat(boot(at + H, 22_000));
    const m = measureChange(c, [...before, ...windows(at + H, 1, 50, 6)], after, at + 3 * H);
    expect(m.status).toBe("waiting");
  });

  it("says when there's nothing from before the change to compare with", () => {
    const m = measureChange(c, windows(at - D, 1, 55, 9), [], at + 3 * D);
    expect(m).toEqual({ status: "noBefore", text: "Rig wasn't on long enough in the week before this change to compare." });
  });

  it("names what got lighter, and leaves out what stayed about the same", () => {
    const boots = [boot(at - 3 * D, 40_000), boot(at - D, 42_000), boot(at + H, 30_000), boot(at + D, 31_000)];
    const after = windows(at + 2 * H, 10, 49, 8.5);
    const m = measureChange(c, [...before, ...after], boots, at + 2 * D);
    expect(m.status).toBe("done");
    if (m.status !== "done") return;
    expect(m.verdict).toBe("lighter");
    expect(m.lines.map((l) => [l.key, l.change])).toEqual([["memory", "less"], ["cpu", "same"], ["boot", "less"]]);
    expect(m.text).toBe("Since this change, the PC uses about 6% less of its memory when it's quiet and Windows takes about 11 seconds less to reach the desktop.");
  });

  it("says to start, not to reach the desktop, when it compared whole starts", () => {
    const whole = (t: number, ms: number): BootTime => ({ t, ms });
    const boots = [whole(at - 3 * D, 60_000), whole(at - D, 62_000), whole(at + H, 50_000), whole(at + D, 51_000)];
    const m = measureChange(c, [...before, ...windows(at + 2 * H, 10, 49, 8.5)], boots, at + 2 * D);
    expect(m.text).toBe("Since this change, the PC uses about 6% less of its memory when it's quiet and Windows takes about 11 seconds less to start.");
  });

  it("says laptop on a laptop", () => {
    const boots = [boot(at - 3 * D, 40_000), boot(at - D, 42_000), boot(at + H, 30_000), boot(at + D, 31_000)];
    const m = measureChange(c, [...before, ...windows(at + 2 * H, 10, 49, 8.5)], boots, at + 2 * D, "laptop");
    expect(m.text).toBe("Since this change, the laptop uses about 6% less of its memory when it's quiet and Windows takes about 11 seconds less to reach the desktop.");
    expect(measureChange(c, before, boots.slice(0, 2), at + 2 * H, "laptop").text).toBe("Rig compares once you've restarted and used the laptop for a few hours.");
  });

  it("says plainly when nothing changed", () => {
    const m = measureChange(c, [...before, ...windows(at + D + H, 10, 54, 9)], undefined, at + 3 * D);
    expect(m).toMatchObject({ status: "done", verdict: "same", text: "Rig sees no clear difference since this change." });
  });

  it("without timed starts, starts the time after a day after the change", () => {
    const early = windows(at + 2 * H, 10, 40, 9);
    expect(measureChange(c, [...before, ...early], undefined, at + 14 * H).status).toBe("waiting");
  });

  it("offers Undo when the PC got heavier", () => {
    const m = measureChange(c, [...before, ...windows(at + D, 10, 55, 15)], undefined, at + 3 * D);
    expect(m).toMatchObject({ status: "done", verdict: "heavier", text: "Since this change, the processor works about 6% more in the background. Undo puts it back." });
  });

  it("leaves out games and heavy loads on both sides", () => {
    const busy = windows(at + D, 10, 90, 80, true);
    const m = measureChange(c, [...before, ...windows(at - 2 * D, 10, 90, 80, true), ...busy, ...windows(at + 2 * D, 3, 55, 9)], undefined, at + 3 * D);
    expect(m).toMatchObject({ status: "done", verdict: "same" });
    expect(MEASURE_MIN_WINDOWS).toBe(18);
  });
});
