import { NEVER_APPS } from "@rig/core";
import { useState } from "react";
import { DetailSheet } from "../../components/DetailSheet";
import { MODES, grantWhat, useComputer } from "../../computer";
import { dateText } from "../../dateText";
import { chevron, SettingRow, SettingsGroup } from "./parts";

const DAY = 86_400_000;
/** "today", "yesterday" or the date. */
function dayWords(iso: string): string {
  const t = Date.parse(iso);
  const start = new Date().setHours(0, 0, 0, 0);
  return t >= start ? "today" : t >= start - DAY ? "yesterday" : dateText(t, { day: "numeric", month: "short" });
}

/** "Rig doesn't drive web browsers" as the kind it names: "Web browsers". */
const kindOf = (says: string) => { const k = says.replace(/^Rig doesn't drive /, ""); return k === "itself" ? "Rig itself" : k.charAt(0).toUpperCase() + k.slice(1); };
const NEVER_KINDS = NEVER_APPS.map((r) => kindOf(r.says)).filter((k) => k !== "Rig itself").map((k, i) => (i && !k.startsWith("Windows") ? k.charAt(0).toLowerCase() + k.slice(1) : k)).join(", ");

/** How Rig acts in apps: the mode the chat box starts on, the Always allows with Revoke, and the apps it never touches. */
export function PermissionsSection() {
  const { c, s } = useComputer();
  const [never, setNever] = useState(false);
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
      <SettingsGroup>
        <button type="button" className="set-more-btn" aria-haspopup="dialog" onClick={() => setNever(true)}>
          <span className="set-text"><b>Apps Rig never touches</b><span className="muted">{NEVER_KINDS}.</span></span>
          {chevron}
        </button>
      </SettingsGroup>
      {never && (
        <DetailSheet title="Apps Rig never touches" line="In any mode, and even if you ask" onClose={() => setNever(false)}>
          <dl className="perm-never">
            {NEVER_APPS.map((r) => <div key={r.says}><dt>{kindOf(r.says)}</dt><dd>{r.images.join(", ")}</dd></div>)}
          </dl>
        </DetailSheet>
      )}
    </>
  );
}
