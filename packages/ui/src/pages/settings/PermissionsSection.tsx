import { NEVER_APPS } from "@rig/core";
import { MODES, grantWhat, useComputer } from "../../computer";
import { dateText } from "../../dateText";
import { SettingRow, SettingsGroup } from "./parts";

const DAY = 86_400_000;
/** "today", "yesterday" or the date. */
function dayWords(iso: string): string {
  const t = Date.parse(iso);
  const start = new Date().setHours(0, 0, 0, 0);
  return t >= start ? "today" : t >= start - DAY ? "yesterday" : dateText(t, { day: "numeric", month: "short" });
}

/** How Rig acts in apps: the mode the chat box starts on, the Always allows with Revoke, and the apps it never touches. */
export function PermissionsSection() {
  const { c, s } = useComputer();
  if (!c || !s) return null;
  return (
    <>
      <SettingsGroup label="Mode">
        {MODES.map((m) => (
          <label key={m.mode} className="set-row perm-mode">
            <span className="set-text"><b>{m.label}</b><span className="muted">{m.line}</span></span>
            <input type="radio" name="perm-mode" checked={s.mode === m.mode} onChange={() => void c.setMode(m.mode)} />
          </label>
        ))}
      </SettingsGroup>
      <SettingsGroup label="Always allows">
        {s.grants.length ? (
          <ul className="perm-grants" aria-label="Always allows">
            {s.grants.map((g) => {
              const { who, does } = grantWhat(g);
              return (
                <li key={JSON.stringify(g.scope)} className="set-row">
                  <div className="set-text"><b>{who}</b><p className="muted">{does} Given {dayWords(g.given)}, last used {dayWords(g.lastUsed)}.</p></div>
                  <div className="set-control"><button type="button" className="btn ghost sm" onClick={() => void c.revoke(g.scope)}>Revoke</button></div>
                </li>
              );
            })}
          </ul>
        ) : (
          <SettingRow title="No Always allows yet" body="When you pick Always allow on a card, it shows here. One lapses after 30 days unused." />
        )}
      </SettingsGroup>
      <SettingsGroup label="Apps Rig never touches">
        <ul className="perm-never" aria-label="Apps Rig never touches">
          {NEVER_APPS.map((r) => (
            <li key={r.says} className="set-row"><div className="set-text"><b>{r.says}.</b><p className="muted">{r.images.join(", ")}</p></div></li>
          ))}
        </ul>
      </SettingsGroup>
    </>
  );
}
