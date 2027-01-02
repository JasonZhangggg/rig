// A registry value in the words a person knows, and what a command writes where Rig can prove it.
import { describe, expect, it } from "vitest";
import { policyCommand, recipeCommand, registryCommand, serviceCommand, settingName, settingValue, writtenValues, type Command, type Touch } from "../src";

const built = (c: Command | string): Command => { if (typeof c === "string") throw new Error(c); return c; };
const DVR: Touch = { kind: "registry", key: "HKCU\\System\\GameConfigStore", value: "GameDVR_Enabled" };
const dvr = { key: DVR.key, name: "GameDVR_Enabled", type: "dword", value: 0 };
const policy = { scope: "machine", key: "Microsoft\\Windows\\GameDVR", name: "AllowGameDVR", type: "dword", value: 0 };
const SAYS = "Stops Windows recording your games.";

it("names a setting and its value, whatever the letters' case", () => {
  expect(settingName(DVR)).toBe("Game recording");
  expect(settingName({ ...DVR, key: "hkcu\\system\\gameconfigstore" })).toBe("Game recording");
  expect([settingValue(DVR, "0"), settingValue(DVR, "1"), settingValue(DVR, null), settingValue(DVR, "7")]).toEqual(["Off", "On", "Not set", "7"]);
});

it("doesn't make up a name for one it doesn't know", () => {
  const other: Touch = { kind: "registry", key: "HKCU\\Software\\Some App", value: "x" };
  expect(settingName(other)).toBeNull();
  expect(settingValue(other, "1")).toBe("1");
  expect(settingValue({ kind: "file", path: "C:\\a.txt" }, null)).toBe("Not there");
});

describe("what a command writes", () => {
  it("is known for a value or a policy Rig wrote the script for, whoever wrote its sentence", () => {
    expect(writtenValues(built(registryCommand(dvr)))).toEqual([{ touch: DVR, to: "0" }]);
    expect(writtenValues(built(registryCommand({ ...dvr, does: SAYS })))).toEqual([{ touch: DVR, to: "0" }]);
    expect(writtenValues(built(policyCommand({ ...policy, does: SAYS })))).toMatchObject([{ touch: { value: "AllowGameDVR" }, to: "0" }]);
    expect(writtenValues(built(registryCommand({ ...dvr, name: "Other", type: "string", value: "it's" })))).toMatchObject([{ to: "it's" }]);
  });
  it("isn't once the script holds anything else", () => {
    const c = built(registryCommand(dvr));
    expect(writtenValues({ ...c, run: `${c.run}\nRemove-Item -Path 'C:\\x'` })).toBeNull();
    expect(writtenValues({ ...c, run: c.run.replace("-Value 0", "-Value (Get-Date)") })).toBeNull();
    expect(writtenValues({ ...c, run: "Get-Date" })).toBeNull();
  });
});

it("doesn't call it the setting it knows when it writes another kind of value there", () => {
  expect(writtenValues(built(registryCommand({ ...dvr, type: "string", value: "0" })))).toBeNull();
});

describe("a step's own sentence", () => {
  const makers: [string, (does?: unknown) => Command][] = [
    ["registry", (does) => built(registryCommand({ ...dvr, does }))],
    ["policy", (does) => built(policyCommand({ ...policy, does }))],
    ["service", (does) => built(serviceCommand({ name: "SysMain", startType: "manual", does }))],
  ];
  it.each(makers)("goes on a %s step's card and changes nothing that runs", (_, make) => {
    expect(make(`  ${SAYS} `)).toEqual({ ...make(), does: SAYS });
  });
  it.each(makers)("gives way to Rig's on a %s step when it's empty, too long or not one plain line", (_, make) => {
    for (const bad of ["", "  ", "x".repeat(301), "a\nb", "a\u202eb", 7, null]) expect(make(bad)).toEqual(make());
  });
  it("leaves a recipe's command as it was", () => {
    expect(built(recipeCommand({ id: "backgroundRecording", params: { state: "off" } })).does).not.toContain("HKCU");
  });
});
