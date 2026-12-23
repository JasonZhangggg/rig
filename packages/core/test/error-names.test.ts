// An error pasted by its name, as a game or a blue screen shows it, gets plain words and what to do.
import { describe, expect, it } from "vitest";
import { codeHelp, codeIn } from "../src";

const pc = { kind: "desktop" } as never;

describe("an error's name", () => {
  it("is known for a game's graphics errors and Windows' most common blue screen", () => {
    for (const [said, title] of [
      ["DXGI_ERROR_DEVICE_REMOVED", "0x887A0005: the graphics card stopped answering, or its driver restarted"],
      ["Unreal Engine is exiting: DXGI_ERROR_DEVICE_HUNG", "0x887A0006: the graphics card froze on what the app sent it"],
      ["critical process died", "0xEF: a part of Windows it can't run without stopped, so it crashed"],
      ["0x887A0005", "0x887A0005: the graphics card stopped answering, or its driver restarted"],
    ]) {
      const help = codeHelp(codeIn(said)!, pc)!;
      expect(help.title).toBe(title);
      expect(help.steps.length).toBeGreaterThan(1);
    }
    // As a blue screen writes it, and a name that holds another one.
    expect(codeIn("Stop code: VIDEO_TDR_FAILURE")).toBe("stop:0x116");
    expect(codeIn("Stop code: DRIVER_IRQL_NOT_LESS_OR_EQUAL (0xD1)")).toBe("stop:0xD1");
    // The blue screens Rig already knew still read as blue screens.
    expect(codeIn("VIDEO_TDR_FAILURE")).toBe("stop:0x116");
    expect(codeIn("my pc is slow")).toBeNull();
  });
});
