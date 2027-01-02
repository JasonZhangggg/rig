// The policy shorthand: one value under Software\Policies, written as the
// registry shorthand writes any value, so the snapshot is its undo. It is not
// local Group Policy and runs no gpupdate. A PC that a work or school manages
// gets its policies from them: the chat and the settings page know it from the
// helper's facts, and the helper refuses any policy write there.

import type { Command } from "../change";
import { registryCommand, type RegistryShorthand, type RegistryType } from "../shorthand";
import { ownWords } from "./text";

export interface PolicyShorthand {
  /** machine: HKLM, everyone on this PC. user: HKCU, this Windows account. */
  scope: "machine" | "user";
  /** The key under Software\Policies, like Microsoft\Windows\GameDVR. */
  key: string;
  name: string;
  type: RegistryType;
  value: RegistryShorthand["value"];
  does?: string;
}

/**
 * How a work or school manages a PC, as the helper reads it (helper/RigHelper/Managed.cs): in a domain, joined to Microsoft
 * Entra ID, or enrolled in device management.
 */
export type ManagedBy = "domain" | "entra" | "mdm";

/** What the chat is told when it proposes a policy for a PC a work or school manages. */
export const POLICY_HELD = "a work or school manages this PC, so Rig won't change its policies. Propose a setting in the person's own account instead if one does the same, or tell them to ask whoever manages it.";

/** Whether a change writes a policy, which Rig leaves alone on a PC a work or school manages. */
export const writesPolicy = (cmd: Command): boolean => cmd.touches.some((t) => t.kind === "registry" && /^(HKLM|HKCU)\\Software\\(WOW6432Node\\)?Policies(\\|$)/i.test(t.key));

/** A change script as it's written now. An older Rig began a policy's with two lines that looked for a work or school. */
export const withoutOldGuard = (run: string): string => run.replace(/^if \(Get-(CimInstance|ChildItem) [^\n]*This PC is managed by a work or school[^\n]*\n/gm, "");

/** A command an older Rig wrote, as it's shown and run now: the helper looks for a work or school instead of the script. */
export const currentCommand = (cmd: Command): Command => ({ ...cmd, run: withoutOldGuard(cmd.run) });

/** A command that sets one policy value. */
export function policyCommand(raw: unknown): Command | string {
  const p = (raw ?? {}) as Partial<PolicyShorthand>;
  if (p.scope !== "machine" && p.scope !== "user") return "scope must be machine (everyone on this PC) or user (this Windows account)";
  if (typeof p.key !== "string" || /^(registry::)?(hk|hkey_)/i.test(p.key.trim())) return "key must be the part under Software\\Policies, like Microsoft\\Windows\\GameDVR; scope picks HKLM or HKCU";
  const rest = p.key.trim().replace(/^\\+/, "").replace(/^software\\+policies(\\+|$)/i, "");
  if (!rest) return "key must name a key under Software\\Policies, like Microsoft\\Windows\\GameDVR";
  const hive = p.scope === "machine" ? "HKLM" : "HKCU";
  const reg = registryCommand({ key: `${hive}\\Software\\Policies\\${rest}`, name: p.name, type: p.type, value: p.value });
  if (typeof reg === "string") return reg;
  const who = p.scope === "machine" ? "everyone who uses this PC" : "your Windows account";
  return {
    ...reg,
    does: ownWords(p.does) ?? `${reg.does.replace(/^Sets /, "Sets the policy ")} It applies to ${who}, and some policies only take effect after a restart.`,
  };
}
