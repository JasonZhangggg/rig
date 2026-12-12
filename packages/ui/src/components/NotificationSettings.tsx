import type { ReactNode } from "react";
import { alertRules } from "@rig/core";
import { SettingRow, SettingsGroup } from "../pages/settings/parts";
import { setAlertKind, useAlertKindsOff } from "../state";

/** Where alerts show, the line under Notifications' title. The Rig app for Windows also sends them as notifications. */
export const notifyLine = (desktop: boolean) => desktop
  ? "Shown on Home, and as Windows notifications while Rig is in the background."
  : "Shown on Home, and sent by the Rig app on each PC as Windows notifications.";

/**
 * Which alerts Rig raises on this device: a Settings row with a switch for each kind. It keeps its own preferences, so
 * it can sit on any page; Settings shows it as its Notifications section, with notifyLine under the title. Rows passed
 * as children join the same box.
 */
export function NotificationSettings({ children }: { children?: ReactNode }) {
  const off = useAlertKindsOff();
  return (
    <SettingsGroup>
      {alertRules.map((r) => {
        const on = !off.includes(r.kind);
        const id = `alert-kind-${r.kind}`;
        return (
          // What sets it off is one short quiet line under its name, there on touch as well as with a mouse.
          <SettingRow key={r.kind} id={id} title={r.label} body={r.description}>
            <button type="button" className="switch set-toggle" role="switch" aria-checked={on} aria-labelledby={id} onClick={() => setAlertKind(r.kind, !on)}><i /></button>
          </SettingRow>
        );
      })}
      {children}
    </SettingsGroup>
  );
}
