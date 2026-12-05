import type { ReactNode } from "react";
import { alertRules } from "@rig/core";
import { SettingRow, SettingsGroup } from "../pages/settings/parts";
import { setAlertKind, useAlertKindsOff } from "../state";

/**
 * Which alerts Rig raises on this device: a line on where they show and a
 * Settings row with a switch for each kind. It keeps its own preferences, so it can sit on any
 * page; Settings shows it as its Notifications section. Pass desktop in the
 * Rig app for Windows, where alerts also arrive as Windows notifications. Rows passed as children join the same box.
 */
export function NotificationSettings({ desktop = false, children }: { desktop?: boolean; children?: ReactNode }) {
  const off = useAlertKindsOff();
  return (
    <>
      <p className="muted notify-note">
        {desktop
          ? "On Home, and as a Windows notification while Rig is in the background."
          : "On Home, and from the Rig app on each PC."}
      </p>
      <SettingsGroup>
        {alertRules.map((r) => {
          const on = !off.includes(r.kind);
          const id = `alert-kind-${r.kind}`;
          return (
            // One line per row: the kind's name says it; what exactly sets it off is its tooltip.
            <SettingRow key={r.kind} id={id} title={r.label} hint={r.description}>
              <button type="button" className="switch set-toggle" role="switch" aria-checked={on} aria-labelledby={id} onClick={() => setAlertKind(r.kind, !on)}><i /></button>
            </SettingRow>
          );
        })}
        {children}
      </SettingsGroup>
    </>
  );
}
