import { describe, expect, it } from "vitest";
import { driftChanges, driftIds, driftLine, driftNotice, type Change } from "../src";

const change = (id: string, title: string, undoId: string, status: "applied" | "undone" = "applied") =>
  ({ id, title, status, applied: [{ step: { kind: "command", cmd: { touches: [] } }, undo: { kind: "command", id: undoId }, rows: [] }] }) as unknown as Change;

describe("after a Windows update", () => {
  const list = [change("a", "Turned off Widgets", "u1"), change("b", "Turned off SysMain", "u2"), change("c", "Turned off Edge startup boost", "u3", "undone")];

  it("asks only about changes still applied", () => {
    expect(driftIds(list)).toEqual(["u1", "u2"]);
  });

  it("notes only the changes that moved", () => {
    const { news: drifted } = driftChanges(list, ["u1", "u2"], [{ id: "u2", back: ["SysMain"], changed: [] }, { id: "u1", back: [], changed: [] }, { id: "u3", back: ["x"], changed: [] }], "26100.1", 0);
    expect(drifted.map((c) => [c.id, c.drift?.steps])).toEqual([["b", [{ undoId: "u2", back: ["SysMain"], changed: [] }]]]);
    expect(drifted[0].drift?.build).toBe("26100.1");
  });

  it("tells the person once, naming what was put back", () => {
    expect(driftNotice([])).toBeNull();
    const { news: two } = driftChanges(list, ["u1", "u2"], [{ id: "u1", back: ["Widgets"], changed: [] }, { id: "u2", back: ["SysMain"], changed: [] }], "b", 0);
    expect(driftNotice(two)).toEqual({ title: "A Windows update put back 2 of your changes", body: "Turned off Widgets, Turned off SysMain. You can make them again from Changes." });
    const { news: other } = driftChanges(list, ["u1", "u2"], [{ id: "u1", back: [], changed: ["Widgets"] }], "b", 0);
    expect(driftNotice(other)?.title).toBe("Something changed one of your changes after a Windows update");
  });

  it("says on the change what happened", () => {
    expect(driftLine({ at: "", build: "", steps: [{ undoId: "u", back: ["x"], changed: [] }] })).toBe("After a Windows update, this is back to how it was before your change.");
    expect(driftLine({ at: "", build: "", steps: [{ undoId: "u", back: [], changed: ["x"] }] })).toBe("After a Windows update, something else changed what this set.");
  });
  it("leaves out a step a later change writes the same place for, and drops its old note", () => {
    const at = (c: Change, when: string, touches: unknown[]) => ({ ...c, at: when, applied: [{ ...c.applied[0], step: { kind: "command", cmd: { touches } } }] }) as unknown as Change;
    const svc = [{ kind: "service", name: "SysMain" }];
    const old = { ...at(change("a", "Turned off SysMain", "u1"), "2026-11-01T00:00:00Z", svc), drift: { at: "x", build: "b", steps: [{ undoId: "u1", back: ["SysMain"], changed: [] }] } } as Change;
    const later = at(change("b", "Set SysMain to manual", "u2"), "2026-11-05T00:00:00Z", [{ kind: "service", name: "sysmain" }]);
    const other = at(change("c", "Turned off Widgets", "u3"), "2026-11-06T00:00:00Z", [{ kind: "registry", key: "HKLM\\X", value: "W" }]);
    expect(driftIds([old, later, other])).toEqual(["u2", "u3"]);
    const { put, news } = driftChanges([old, later, other], ["u2", "u3"], [{ id: "u1", back: ["SysMain"], changed: [] }], "c", 0);
    expect(put.map((c) => [c.id, c.drift])).toEqual([["a", undefined]]);
    expect(news).toEqual([]);
  });
});
