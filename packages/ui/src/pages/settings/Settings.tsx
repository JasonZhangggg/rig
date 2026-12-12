import { useEffect, useRef, useSyncExternalStore } from "react";
import { useActions, useMachineWord, useUI } from "../../state";
import { reducedMotion } from "../../appearance";
import {
  introOf, onFocusSection, onSectionInView, sectionAnchor, sectionInView, setSectionInView, settingsSections,
  takeFocusSection, type SettingsSectionDef,
} from "./sections";

/** The sections this app shows, in order: the desktop app has App and Updates, the website doesn't. */
export function useShownSections(): SettingsSectionDef[] {
  const ctx = useActions();
  return settingsSections.filter((s) => s.show?.(ctx) ?? true);
}

/** The section on screen in Settings, for the Settings sidebar to mark. */
export const useSectionInView = () => useSyncExternalStore(onSectionInView, sectionInView, () => null);

/** How far under the window's top a section's title has to reach to count as the one being read. */
const READ_LINE = 140;

/**
 * Settings is one page that scrolls, every section on it in order. The sidebar turns into the list of sections while
 * Settings is open and marks the one in view; picking one takes the page to it, with the keyboard on its title. A
 * section's address ("#settings/ai", from Ctrl K or a link) opens Settings there.
 */
export function Settings() {
  const word = useMachineWord();
  const ctx = useActions();
  const shown = useShownSections();
  const ui = useUI();
  const sub = ui.route === "settings" ? ui.sub : null;
  // A section jumped to stays marked until the person scrolls on their own, even when the page can't bring it to the top.
  const held = useRef(false);
  // A click in the sidebar scrolls there, so the long way down reads as the way down; the keyboard, Ctrl K, a link and
  // opening on a section jump straight there.
  const jump = (id: string, glide = false) => {
    const el = document.getElementById(sectionAnchor(id));
    if (!el) return;
    held.current = true;
    setSectionInView(id);
    el.scrollIntoView(glide && !reducedMotion() ? { block: "start", behavior: "smooth" } : { block: "start" });
    el.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  };
  const jumpTo = useRef(jump);
  jumpTo.current = jump;
  useEffect(() => {
    // Picked from Ctrl K or the sidebar while Settings is open: jump here.
    return onFocusSection((id, glide) => jumpTo.current(id, glide));
  }, []);
  // Opened on a section, or sent to one by a link: once the shell has put the page at its top, jump to it.
  useEffect(() => {
    const id = takeFocusSection() ?? sub;
    if (!id) return;
    const frame = requestAnimationFrame(() => jumpTo.current(id));
    return () => cancelAnimationFrame(frame);
  }, [sub]);
  const ids = shown.map((s) => s.id).join();
  useEffect(() => {
    const list = ids.split(",");
    let frame = 0;
    const read = () => {
      frame = 0;
      if (held.current) return;
      let at = list[0];
      // Scrolled to the end: the last section, though its title can't reach the read line.
      if (window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) at = list[list.length - 1];
      else for (const id of list) {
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
    };
  }, [ids]);
  useEffect(() => () => setSectionInView(null), []);
  return (
    <div className="page set-page">
      <div className="page-head"><div><h1>Settings</h1></div></div>
      <div className="set-list">
        {shown.map((s) => {
          const a = sectionAnchor(s.id);
          const line = s.lineOnPage === true ? introOf(s, word) : s.lineOnPage?.(ctx);
          return (
            <section key={s.id} className="set-section" id={a} aria-labelledby={`${a}-h`}>
              <div className="set-top">
                <h2 id={`${a}-h`} tabIndex={-1}>{s.title}</h2>
                {line && <p className="set-intro">{line}</p>}
              </div>
              <div className="set-body"><s.Body /></div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
