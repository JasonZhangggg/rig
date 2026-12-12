import { Icon } from "../../components/common";
import { useMachineWord } from "../../state";
import { useSectionInView, useShownSections } from "./Settings";
import { focusSection, groupLabel, type SettingsSectionDef } from "./sections";

/**
 * The sidebar while Settings is open: its sections under small labels, the one in view marked with the grey fill a
 * picked page has. Clicking one scrolls Settings to it; Enter or Space jumps straight there.
 */
export function SettingsNav({ pick = (go) => go() }: { pick?: (go: () => void) => void }) {
  const word = useMachineWord();
  const shown = useShownSections();
  const here = useSectionInView();
  const groups: [string | null, SettingsSectionDef[]][] = [];
  for (const s of shown) {
    const last = groups.at(-1);
    const label = groupLabel(s.group, word);
    if (last && last[1][0].group === s.group) last[1].push(s); else groups.push([label, [s]]);
  }
  return (
    <nav className="fp-setnav" aria-label="Settings sections">
      {groups.map(([label, list]) => (
        <div key={list[0].id} className={`fp-group${label ? "" : " bare"}`}>
          {label && <div className="fp-label">{label}</div>}
          {list.map((s) => (
            <button key={s.id} type="button" className="fp-item" aria-current={here === s.id ? "location" : undefined} onClick={(e) => { const glide = e.detail > 0; pick(() => focusSection(s.id, glide)); }}>
              <Icon d={s.icon} /><span>{s.title}</span>
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}
