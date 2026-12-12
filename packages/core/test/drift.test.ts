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
    const drifted = driftChanges(list, [{ id: "u2", back: ["SysMain"], changed: [] }, { id: "u1", back: [], changed: [] }, { id: "u3", back: ["x"], changed: [] }], "26100.1", 0);
    expect(drifted.map((c) => [c.id, c.drift?.steps])).toEqual([["b", [{ undoId: "u2", back: ["SysMain"], changed: [] }]]]);
    expect(drifted[0].drift?.build).toBe("26100.1");
  });

  it("tells the person once, naming what was put back", () => {
    expect(driftNotice([])).toBeNull();
    const two = driftChanges(list, [{ id: "u1", back: ["Widgets"], changed: [] }, { id: "u2", back: ["SysMain"], changed: [] }], "b", 0);
    expect(driftNotice(two)).toEqual({ title: "A Windows update put back 2 of your changes", body: "Turned off Widgets, Turned off SysMain. You can make them again from Changes." });
    const other = driftChanges(list, [{ id: "u1", back: [], changed: ["Widgets"] }], "b", 0);
    expect(driftNotice(other)?.title).toBe("Something changed one of your changes after a Windows update");
  });

  it("says on the change what happened", () => {
    expect(driftLine({ at: "", build: "", steps: [{ undoId: "u", back: ["x"], changed: [] }] })).toBe("After a Windows update, this is back to how it was before your change.");
    expect(driftLine({ at: "", build: "", steps: [{ undoId: "u", back: [], changed: ["x"] }] })).toBe("After a Windows update, something else changed what this set.");
  });
});
