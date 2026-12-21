// Watch for it and tell me; check the fix worked: what Rig counts, when it tells the person, and the result line.
import { describe, expect, it, vi } from "vitest";
import { CustomLog, WatchKeeper, checkWatch, cleanEvents, logTimes, stepWatches, watchLine, watchResult, type Change, type RawEvent, type Watch } from "../src/index";

const DAY = 864e5;
const NOW = Date.parse("2026-12-21T12:00:00Z");
const bsod = (t: number): RawEvent => ({ t, log: "System", source: "Microsoft-Windows-WER-SystemErrorReporting", id: 1001, level: "error", message: "The computer has rebooted from a bugcheck." });
const gameCrash = (t: number, app = "Cyberpunk2077.exe"): RawEvent => ({ t, log: "Application", source: "Application Error", id: 1000, level: "error", message: `Faulting application name: ${app}`, facts: { app } });
const rollback = { id: "c1", title: "Roll back the graphics driver", at: new Date(NOW - 7 * DAY).toISOString() } as Change;
const fill = (now = NOW) => ({ id: "w1", machineId: "pc", chatId: "q1", now, changes: [rollback], logs: ["c-temp"] });

describe("watches", () => {
  it("checks what a watch may hold, in words the model can act on", () => {
    expect(checkWatch({ what: "blueScreen", mode: "check", change_id: "c1" }, fill())).toMatchObject({ what: "blueScreen", mode: "check", label: "blue screens", since: NOW - 7 * DAY, endsAt: NOW + 7 * DAY, change: { id: "c1", title: "Roll back the graphics driver" } });
    expect(checkWatch({ what: "appCrash", mode: "tell", app: "Cyberpunk2077.exe" }, fill())).toMatchObject({ label: "crashes of Cyberpunk2077.exe" });
    expect(checkWatch({ what: "fire", mode: "tell" }, fill())).toMatch(/^what must be one of/);
    expect(checkWatch({ what: "log", mode: "tell", log: "nope" }, fill())).toBe("log must be a custom log's id: c-temp");
    expect(checkWatch({ what: "blueScreen", mode: "check", change_id: "zz" }, fill())).toMatch(/change_id/);
    expect(checkWatch({ what: "blueScreen", mode: "tell", days: 60 }, fill())).toBe("days must be 1 to 30");
  });

  it("counts since the change against as many days before, and says it in one line", () => {
    const w = checkWatch({ what: "blueScreen", mode: "check", change_id: "c1" }, fill(NOW - 7 * DAY)) as Watch;
    const events = cleanEvents([bsod(NOW - 9 * DAY), bsod(NOW - 10 * DAY), bsod(NOW - 12 * DAY), bsod(NOW - 13 * DAY)]);
    const r = watchResult(w, events, () => [], NOW);
    expect(r).toMatchObject({ after: 0, before: 4, days: 7, verdict: "better" });
    expect(watchLine(w, r)).toBe('Since "Roll back the graphics driver": 0 blue screens in 7 days (4 in the 7 days before).');
    const worse = watchResult(w, cleanEvents([bsod(NOW - DAY), bsod(NOW - 2 * DAY)]), () => [], NOW);
    expect(worse.verdict).toBe("worse");
    expect(watchLine(w, worse)).toBe('Since "Roll back the graphics driver": 2 blue screens in 7 days (0 in the 7 days before).');
  });

  it("tells once for each new time a watched app crashes, and only that app", () => {
    let list = [checkWatch({ what: "appCrash", mode: "tell", app: "Cyberpunk2077.exe", days: 3 }, fill()) as Watch];
    let step = stepWatches(list, cleanEvents([gameCrash(NOW - DAY)]), () => [], NOW + 1000);
    expect(step.notices).toEqual([]);
    const events = cleanEvents([gameCrash(NOW + 3_600_000), gameCrash(NOW + 3_700_000, "Discord.exe")]);
    step = stepWatches(list, events, () => [], NOW + 2 * 3_600_000);
    expect(step.notices).toHaveLength(1);
    expect(step.notices[0].title).toBe("Rig saw it: crashes of Cyberpunk2077.exe");
    expect(step.list[0]).toMatchObject({ hits: [NOW + 3_600_000], unseen: true });
    list = step.list;
    expect(stepWatches(list, events, () => [], NOW + 3 * 3_600_000).notices).toEqual([]);
    // Past its end it's done.
    expect(stepWatches(list, events, () => [], NOW + 4 * DAY).list[0].state).toBe("done");
  });

  it("checks back once on its day, with a notification that names the result", async () => {
    const notify = vi.fn();
    let kept: unknown = [];
    let now = NOW;
    const k = new WatchKeeper({ get: async () => kept, set: async (v) => { kept = v; }, notify, now: () => now });
    await k.add(checkWatch({ what: "blueScreen", mode: "check", change_id: "c1", days: 7 }, fill()) as Watch);
    await k.step([], () => []);
    expect(notify).not.toHaveBeenCalled();
    now = NOW + 7 * DAY;
    const [w] = await k.step(cleanEvents([bsod(NOW - 10 * DAY)]), () => []);
    expect(w).toMatchObject({ state: "done", unseen: true, result: { after: 0, before: 1, verdict: "better" } });
    expect(notify).toHaveBeenCalledWith({ title: "Rig checked back", body: 'Since "Roll back the graphics driver": 0 blue screens in 14 days (1 in the 14 days before). Open Rig to see more.' });
    await k.step([], () => []);
    expect(notify).toHaveBeenCalledTimes(1);
    expect((await k.seen("w1"))[0].unseen).toBeUndefined();
  });

  it("counts a custom log's events and the times its condition was met", () => {
    const log = new CustomLog();
    log.ingest([
      { t: NOW + 1000, id: "c-temp", k: "p", v: 91, when: true, cv: 91 },
      { t: NOW + 2000, id: "c-temp", k: "p", v: 80, when: false },
      { t: NOW + 3000, id: "c-temp", k: "p", e: { log: "System", source: "x", id: 1, level: "error", message: "m" } },
    ]);
    expect(logTimes(log, "c-temp").sort()).toEqual([NOW + 1000, NOW + 3000]);
  });
});
