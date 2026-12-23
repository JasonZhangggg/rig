// Hibernation, which Windows turns on and off itself: `powercfg /hibernate` tells the running Windows, makes or deletes
// hiberfil.sys and writes HibernateEnabled. Writing the registry value alone leaves the file and Windows as they were, so
// the recipe runs powercfg and then reads the value back: if it didn't change, the step fails and says so, and Rig never
// claims a change Windows didn't make. It stops first when it's already set that way, so undo always goes the other way.

import type { Command } from "../change";
import { quote } from "./text";

/** Where Windows keeps whether hibernation is on. Not `Session Manager\Power`, which holds fast startup's switch. */
export const HIBERNATE_KEY = "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Power";
const NAME = "HibernateEnabled";
const at = quote(`HKLM:${HIBERNATE_KEY.slice(4)}`);
const valueNow = (as: string) => `$${as} = Get-ItemProperty -LiteralPath ${at} -Name ${quote(NAME)} -ErrorAction SilentlyContinue | Select-Object -ExpandProperty ${quote(NAME)}`;
const turn = (to: "on" | "off") => [`powercfg /hibernate ${to}`, `if ($LASTEXITCODE -ne 0) { throw 'Windows didn''t turn hibernation ${to}. What it printed is above.' }`];

export function hibernateCommand(to: "on" | "off"): Omit<Command, "does"> {
  const value = to === "on" ? 1 : 0, back = to === "on" ? "off" : "on";
  return {
    read: `Get-ItemPropertyValue -LiteralPath ${at} -Name ${quote(NAME)}`,
    run: [
      valueNow("was"),
      `if ($was -eq ${value}) { throw 'Hibernation is already ${to}, so there was nothing to change.' }`,
      ...turn(to),
      valueNow("now"),
      `if ($now -ne ${value}) { throw 'Windows still says hibernation is ${back}, so this didn''t work.' }`,
    ].join("\n"),
    undo: turn(back).join("\n"),
    // The file isn't something Rig can copy: naming it makes a failed undo say so.
    touches: [{ kind: "registry", key: HIBERNATE_KEY, value: NAME }, { kind: "other", name: "Hibernation file (hiberfil.sys)" }],
  };
}
