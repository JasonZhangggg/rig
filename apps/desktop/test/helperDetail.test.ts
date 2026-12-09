// The words under "Rig couldn't start its helper" on the window Rig shows when its helper won't start.
import { describe, expect, it } from "vitest";
import { helperDetail } from "../src/helperDetail";

describe("the helper problem's line", () => {
  it("says what went wrong, then to try again or reinstall", () => {
    expect(helperDetail(new Error("Rig couldn't start its helper. Access is denied."))).toBe("Access is denied. Try again, and if it keeps happening, reinstall Rig.");
    expect(helperDetail("Rig's helper didn't start in time.")).toBe("Rig's helper didn't start in time. Try again, and if it keeps happening, reinstall Rig.");
  });

  it("says Reinstall only once when the problem already says it", () => {
    expect(helperDetail(`Rig's helper is missing (C:\\Program Files\\Rig\\RigHelper.exe). Reinstall Rig.`)).toBe(`Rig's helper is missing (C:\\Program Files\\Rig\\RigHelper.exe). Reinstall Rig.`);
  });
});
