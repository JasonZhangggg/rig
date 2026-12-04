import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { reducedMotion } from "../../appearance";
import { useActions, useMachineWord } from "../../state";
import {
  FoldedSection, SettingsSection, introOf, onFocusSection, onSectionInView, peekFocusSection, sectionAnchor, sectionInView, setSectionInView, settingsSections,
  takeFocusSection, type SettingsSectionDef,
} from "./sections";

/** The sections this app shows, in order: the desktop app has App and Updates, the website doesn't. */
export function useShownSections(): SettingsSectionDef[] {
  const ctx = useActions();
  return settingsSections.filter((s) => s.show?.(ctx) ?? true);
}

/** The section in view on Settings, for the Settings sidebar and the page's bar. */
export const useSectionInView = () => useSyncExternalStore(onSectionInView, sectionInView, () => null);

/**
 * How far under the window's top a section's title has to reach to count as the one being read: just under the page's
 * bar, with room for the title itself.
 */
const READ_LINE = 140;

/**
 * Settings is one page that scrolls, and the sidebar turns into its list of sections while it's open, marking the one
 * in view. Each section reads as a page of its own (its title, a line, its boxes), but they stay on one page so Ctrl K,
 * the browser's own find and a quick scroll reach every setting, and the address stays #settings.
 */
export function Settings() {
  const word = useMachineWord();
  const shown = useShownSections();
  const main = shown.filter((s) => !s.folded), folded = shown.filter((s) => s.folded);
  const [open, setOpen] = useState<string[]>(() => { const id = peekFocusSection(); return id ? [id] : []; });
  const toggle = (id: string) => setOpen((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));
  // A section jumped to stays marked until the person scrolls on their own, even when the page can't scroll it to the top.
  const held = useRef(false);
  const jump = (id: string) => {
    if (!open.includes(id) && folded.some((s) => s.id === id)) setOpen((o) => [...o, id]);
    held.current = true;
    setSectionInView(id);
    requestAnimationFrame(() => document.getElementById(sectionAnchor(id))?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" }));
  };
  const jumpTo = useRef(jump);
  jumpTo.current = jump;
  const ids = shown.map((s) => s.id).join();
  useEffect(() => {
    const id = takeFocusSection();
    if (id) { held.current = true; setSectionInView(id); requestAnimationFrame(() => document.getElementById(sectionAnchor(id))?.scrollIntoView({ block: "start" })); }
    // Picked from Ctrl K or the sidebar while Settings is already open: the address doesn't change, so jump here.
    return onFocusSection((id) => jumpTo.current(id));
  }, []);
  useEffect(() => {
    const list = ids.split(",");
    let frame = 0;
    const read = () => {
      frame = 0;
      if (held.current) return;
      let at = list[0];
      for (const id of list) {
        const el = document.getElementById(sectionAnchor(id));
        if (el && el.getBoundingClientRect().top <= READ_LINE) at = id;
      }
      setSectionInView(at);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(read); };
    // The person scrolling themselves lets go of a section that was jumped to.
    const letGo = () => { held.current = false; };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    for (const t of ["wheel", "touchmove", "keydown", "pointerdown"] as const) window.addEventListener(t, letGo, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      for (const t of ["wheel", "touchmove", "keydown", "pointerdown"] as const) window.removeEventListener(t, letGo);
      setSectionInView(null);
    };
  }, [ids]);
  const here = useSectionInView();
  const current = shown.find((s) => s.id === here);
  return (
    <div className="page set-page">
      <div className="page-head">
        <div><h1>Settings</h1>{current && <span className="sub set-crumb" aria-hidden="true">{current.title}</span>}</div>
      </div>
      <div className="set-list">
        {main.map((s) => <SettingsSection key={s.id} id={s.id} title={s.title} intro={introOf(s, word)}><s.Body /></SettingsSection>)}
        {folded.length > 0 && (
          <div className="set-folds-wrap">
            <h3 className="set-group-label">More</h3>
            <div className="set-folds">
              {folded.map((s) => (
                <FoldedSection key={s.id} id={s.id} title={s.title} intro={introOf(s, word)} open={open.includes(s.id)} onToggle={() => toggle(s.id)}><s.Body /></FoldedSection>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
