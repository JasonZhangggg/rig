import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useActions, useMachineWord, useUI } from "../../state";
import { replaceHash } from "../../nav";
import {
  introOf, onFocusSection, onSectionInView, peekFocusSection, sectionAnchor, sectionInView, setSectionInView, settingsSections,
  takeFocusSection, type SettingsSectionDef,
} from "./sections";

/** The sections this app shows, in order: the desktop app has App and Updates, the website doesn't. */
export function useShownSections(): SettingsSectionDef[] {
  const ctx = useActions();
  return settingsSections.filter((s) => s.show?.(ctx) ?? true);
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
  useEffect(() => { setSectionInView(sec.id); }, [sec.id]);
  // A section picked here starts at its top (the shell scrolls) with the keyboard on its title.
  useLayoutEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    head.current?.focus({ preventScroll: true });
  }, [sec.id]);
  const a = sectionAnchor(sec.id);
  return (
    <div className="page set-page">
      <section className="set-section" id={a} aria-labelledby={`${a}-h`}>
        <div className="set-top">
          {/* The page is Settings; the section is the big title under it. */}
          <h1 className="set-kicker">Settings</h1>
          <h2 id={`${a}-h`} ref={head} tabIndex={-1}>{sec.title}</h2>
          {sec.lineOnPage && <p className="set-intro">{introOf(sec, word)}</p>}
        </div>
        <div className="set-body"><sec.Body key={sec.id} /></div>
      </section>
    </div>
  );
}
