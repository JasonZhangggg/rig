import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Icon } from "../../components/common";
import { useActions, useMachineWord, useUI } from "../../state";
import { replaceHash } from "../../nav";
import {
  groupLabel, introOf, onFocusSection, onSectionInView, peekFocusSection, sectionAnchor, sectionInView, setSectionInView, settingsSections,
  takeFocusSection, type SettingsSectionDef,
} from "./sections";

/** The sections this app shows, in order: the desktop app has App and Updates, the website doesn't. */
export function useShownSections(): SettingsSectionDef[] {
  const ctx = useActions();
  return settingsSections.filter((s) => s.show?.(ctx) ?? true);
}

/** A phone, where the sidebar and its list of sections hide behind the menu button. */
const phoneQuery = "(max-width: 760px)";
function usePhone() {
  const [phone, setPhone] = useState(() => typeof matchMedia === "function" && matchMedia(phoneQuery).matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const m = matchMedia(phoneQuery);
    const on = () => setPhone(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return phone;
}

/** The section on screen in Settings, for the Settings sidebar to mark. */
export const useSectionInView = () => useSyncExternalStore(onSectionInView, sectionInView, () => null);

/**
 * Settings shows one section at a time, each a screen of its own under 900px: the sidebar turns into the list of
 * sections while Settings is open, and picking one shows it from its top with the keyboard on its title. Ctrl K finds
 * every setting by its section. Settings opens on the first section, or the one asked for.
 */
export function Settings() {
  const word = useMachineWord();
  const shown = useShownSections();
  const ui = useUI();
  // Each section has its address ("#settings/ai"), so Back steps back through the sections picked. Opened without one,
  // Settings shows the section it was asked for, or the first.
  const [asked] = useState(() => peekFocusSection());
  const at = (ui.route === "settings" ? ui.sub : null) ?? asked;
  const sec = shown.find((s) => s.id === at) ?? shown[0];
  // On a phone the list of sections is behind the menu, so Settings opened without a section shows that list itself.
  const phone = usePhone();
  const index = phone && !at;
  const head = useRef<HTMLHeadingElement>(null);
  const shownId = useRef(sec.id);
  shownId.current = sec.id;
  // Set when a section is picked while Settings is on screen, so the new one starts at its top with the keyboard there.
  const moved = useRef(false);
  useEffect(() => {
    takeFocusSection();
    if (asked && location.hash === "#settings") replaceHash(`settings/${asked}`);
    const stop = onFocusSection((id) => {
      // The section already on screen: back to its top.
      if (id === shownId.current) { window.scrollTo(0, 0); head.current?.focus({ preventScroll: true }); return; }
      moved.current = true;
      location.hash = `settings/${id}`;
    });
    return () => { stop(); setSectionInView(null); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setSectionInView(index ? null : sec.id); }, [sec.id, index]);
  // A section picked here starts at its top (the shell scrolls) with the keyboard on its title.
  useLayoutEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    head.current?.focus({ preventScroll: true });
  }, [sec.id]);
  if (index) return <SettingsIndex sections={shown} word={word} />;
  const a = sectionAnchor(sec.id);
  return (
    <div className="page set-page">
      <section className="set-section" id={a} aria-labelledby={`${a}-h`}>
        <div className="set-top">
          {/* The page is Settings; the section is the big title under it. On a phone, the way back to every section is over it. */}
          {phone && <a className="set-all" href="#settings"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>All settings</a>}
          <h1 className="set-kicker">Settings</h1>
          <h2 id={`${a}-h`} ref={head} tabIndex={-1}>{sec.title}</h2>
          {sec.lineOnPage && <p className="set-intro">{introOf(sec, word)}</p>}
        </div>
        <div className="set-body"><sec.Body key={sec.id} /></div>
      </section>
    </div>
  );
}

/** Settings on a phone, opened without a section: every section as a row to open, grouped as the sidebar groups them. */
function SettingsIndex({ sections, word }: { sections: SettingsSectionDef[]; word: string }) {
  const groups: [string | null, SettingsSectionDef[]][] = [];
  for (const s of sections) {
    const last = groups.at(-1);
    if (last && last[1][0].group === s.group) last[1].push(s); else groups.push([groupLabel(s.group, word), [s]]);
  }
  return (
    <div className="page set-page">
      <section className="set-section set-index" aria-labelledby="set-index-h">
        <div className="set-top"><h1 id="set-index-h">Settings</h1></div>
        <nav className="set-body" aria-label="Settings sections">
          {groups.map(([label, list]) => (
            <div key={list[0].id} className="set-group-wrap">
              {label && <h2 className="set-group-label">{label}</h2>}
              <div className="set-group">
                {list.map((s) => (
                  <a key={s.id} className="set-link" href={`#settings/${s.id}`}>
                    <Icon d={s.icon} />
                    <span className="set-text"><b>{s.title}</b><span className="muted">{introOf(s, word)}</span></span>
                    <svg className="set-chev" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </a>
                ))}
              </div>
            </div>
          ))}
        </nav>
      </section>
    </div>
  );
}
