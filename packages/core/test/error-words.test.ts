// The one line a person reads for why a change failed, from what PowerShell printed.
import { expect, it } from "vitest";
import { MANAGED_WORDS, errorReason } from "../src";

const MANAGED = "This PC is managed by a work or school (it is joined to a domain or enrolled in device management), so Rig won't \nchange its policies. Ask whoever manages it.\nAt C:\\ProgramData\\Rig\\Commands\\records\\7aa113c247e26284907105eb13047efb\\7aa113c247e26284907105eb13047efb-run.ps1:3 \nchar:231\n+ ... alue '.') { throw 'This PC is managed by a work or school (it is join ...\n+                 ~~~~~\n    + CategoryInfo          : OperationStopped: (This PC is mana...ver manages it.:String) [], RuntimeException\n    + FullyQualifiedErrorId : This PC is managed by a work or school (it is joined to a domain or enrolled ...";
const DENIED = "Set-ItemProperty : Requested registry access is not allowed.\nAt C:\\ProgramData\\Rig\\x-run.ps1:2 char:1\n+ Set-ItemProperty -LiteralPath 'HKLM:\\SOFTWARE\\X'\n+ ~~~~~";

it("knows Rig's own words about a managed PC, wherever the console wrapped them", () => {
  const mine = { words: MANAGED_WORDS, own: true, blocked: true };
  expect(errorReason(MANAGED)).toEqual(mine);
  expect(errorReason(MANAGED.replaceAll("\n", "\r\n"))).toEqual(mine);
  expect(errorReason(MANAGED.replace("won't \nchange", "won't cha\nnge"))).toEqual(mine);
});

it("leaves out the command's name and where it happened", () => {
  expect(errorReason(DENIED)).toEqual({ words: "Requested registry access is not allowed.", own: false, blocked: false });
});

it("gives the error, not what the script printed before it", () => {
  expect(errorReason(`Working on it\n${DENIED}`).words).toBe("Requested registry access is not allowed.");
  expect(errorReason(`Working on it\n\nThe disk is full.\nAt line:1 char:1\n+ x`).words).toBe("The disk is full.");
});

it("keeps to the last lines of plain output, cut to a line", () => {
  expect(errorReason("one\ntwo\nthree\nError 5: Access is denied.\n").words).toBe("two three Error 5: Access is denied.");
  expect(errorReason("x".repeat(900)).words).toHaveLength(300);
  expect(errorReason("").words).toBe("");
});

it("isn't Rig's own words when a program says more than them", () => {
  expect(errorReason(`${MANAGED_WORDS} Turn off Defender.`)).toMatchObject({ own: false, blocked: false });
});
