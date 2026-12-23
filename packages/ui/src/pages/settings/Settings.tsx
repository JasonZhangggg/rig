import { useEffect, useId, useRef } from "react";
import { usePhone } from "../../components/Sidebar";
import { useActions, useMachineWord, useUI } from "../../state";
import { openSection, introOf, sectionAnchor, settingsSections, type SettingsSectionDef } from "./sections";

/** The sections this app shows, in order: the desktop app has App and Updates, the website doesn't. */
export function useShownSections(): SettingsSectionDef[] {
  const ctx = useActions();
  return settingsSections.filter((s) => s.show?.(ctx) ?? true);
}

/** The section open in Settings: the one in the address ("#settings/ai"), or the first. */
export function useOpenSection(): SettingsSectionDef {
  const shown = useShownSections();
  const ui = useUI();
  return shown.find((s) => ui.route === "settings" && s.id === ui.sub) ?? shown[0];
}

/**
 * Settings shows one section at a time, picked in the sidebar, which turns into the list of sections while Settings is
 * open. On a phone that list is behind the menu, so a picker over the section goes to the others. Going from
 * one section to another isn't a step, so Back leaves Settings in one go.
 */
export function Settings() {
  const word = useMachineWord();
  const ctx = useActions();
  const shown = useShownSections();
  const s = useOpenSection();
  const phone = usePhone();
  const pick = useId();
  const h = useRef<HTMLHeadingElement>(null);
  // Another section picked while Settings is open: the keyboard goes to its name.
  const was = useRef(s.id);
  useEffect(() => { if (was.current !== s.id) { was.current = s.id; h.current?.focus({ preventScroll: true }); } }, [s.id]);
  const a = sectionAnchor(s.id);
  const line = s.lineOnPage === true ? introOf(s, word) : s.lineOnPage?.(ctx);
  return (
    <div className="page set-page">
      {phone && (
        <div className="set-pick">
          <label className="sr-only" htmlFor={pick}>Section</label>
          <select id={pick} className="input" value={s.id} onChange={(e) => openSection(e.target.value)}>
            {shown.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
          </select>
        </div>
      )}
      <section key={s.id} className="set-section" id={a} aria-labelledby={`${a}-h`}>
        <div className="page-head"><div>
          <h1 id={`${a}-h`} tabIndex={-1} ref={h}>{s.title}</h1>
          {line && <p className="sub">{line}</p>}
        </div></div>
        <div className="set-body"><s.Body /></div>
      </section>
    </div>
  );
}
