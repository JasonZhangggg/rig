import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ClickEvent, type ReactNode, type RefObject } from "react";
import { coveredIssues, machineWord, shownAlerts, type Route } from "@rig/core";
import { useActions, useAlertKindsOff, useApp, useAppSelector, useMachineWord, useUI } from "../state";
import { Icon } from "./common";
import { useHint } from "./Tip";
import { openDetail } from "./DetailSheet";
import { homeOf, navIcon, navLabel } from "./Shell";
import { arrowKeys, focusFirstItem, lockPage, openedBy, useModal } from "./modal";
import { RecorderLine, RecordingChip } from "../pages/logs/Recorder";
import { SettingsNav } from "../pages/settings/SettingsNav";
import { alertRows, FINDING } from "../pages/shared";
import { isDone, useDone } from "../pages/overview/done";
import { pointerLed } from "../nav";
import { pageZoom, reducedMotion } from "../appearance";
import { useScrollFade } from "./scrollFade";
import { useWaitingCount } from "./Waiting";

// Settings isn't here: it opens from the account menu at the bottom.
/** What kind of PC it is, to follow its name after a comma: "Atlas, desktop", "Pebble, ASUS laptop". */
const kindWords = (nickname: string) => (/^[A-Z][a-z]/.test(nickname) ? nickname[0].toLowerCase() + nickname.slice(1) : nickname);
const groups = (word: string): [string, Route[]][] => [[`Your ${word}`, ["overview", "performance", "pc", "events"]], ["Fix and tune", ["chat", "tune", "windows", "changes"]]];

function useOutside(open: boolean, close: () => void) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const c = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) close(); };
    // Escape closes just this menu: it's heard first and used up, so the page under it keeps its open part.
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // Something open over the menu, like Ctrl K search, handles its own Escape.
      const over = e.target instanceof Element ? e.target.closest('[aria-modal="true"]') : null;
      if (over && box.current && !over.contains(box.current)) return;
      e.preventDefault();
      const menu = box.current?.querySelector(".sh-menu");
      if (menu && menu.contains(document.activeElement)) box.current?.querySelector<HTMLElement>(".fp-brand-btn, .fp-me")?.focus();
      close();
    };
    document.addEventListener("click", c);
    document.addEventListener("keydown", k, true);
    return () => { document.removeEventListener("click", c); document.removeEventListener("keydown", k, true); };
  }, [open, close]);
  return box;
}

const Search = () => <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round"><circle cx="9" cy="9" r="5.5" /><path d="M13.2 13.2 17 17" /></svg>;
const Check = () => <svg className="sh-check" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M5 10.5 8.5 14 15 6.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/** A menu item's 16px icon, a path on a 20px grid. */
const MenuIcon = ({ d }: { d: string }) => <span className="sh-ico"><Icon d={d} /></span>;
const ALL_PCS = "M3.5 3.5h5v5h-5zM11.5 3.5h5v5h-5zM3.5 11.5h5v5h-5zM11.5 11.5h5v5h-5z";
const SIGN_IN = "M11 4h4.5v12H11M3.5 10h8M8.5 7l3 3-3 3";
const SHARE = "M10 3.5v9M6.5 7 10 3.5 13.5 7M5 10.5v5h10v-5";
const SIGN_OUT = "M9 4H4.5v12H9M8 10h8.5M13.5 7l3 3-3 3";

function PCMenu({ onPick, how }: { onPick: () => void; how: string }) {
  const { data, pc, pickPC, toast, client, set } = useApp();
  const word = useMachineWord();
  const mine = data.pcs.filter((x) => x.parts);
  return (
    <div className={`sh-menu${how}`} role="menu" aria-label={`Switch ${word}`} ref={focusFirstItem} onKeyDown={arrowKeys("menuitem")}>
      <div className="sh-menu-label" role="presentation">Switch to</div>
      {mine.map((x) => (
        <button key={x.id} type="button" role="menuitem" aria-current={x.id === pc.id ? "true" : undefined} onClick={() => { pickPC(x.id); onPick(); }}>
          <MenuIcon d={navIcon("pc", machineWord(x.kind))} />
          <span className="sh-text">{x.name}<small>{x.nickname}</small></span>
          {x.id === pc.id && <Check />}
        </button>
      ))}
      <hr />
      <button type="button" role="menuitem" onClick={() => { onPick(); set({ shareReport: true }); }}><MenuIcon d={SHARE} /><span className="sh-text">Share a report…<small>Specs, health and crashes, for a forum post</small></span></button>
      <a href="#web" role="menuitem" onClick={onPick}><MenuIcon d={ALL_PCS} /><span className="sh-text">All your PCs</span></a>
      <button type="button" role="menuitem" onClick={() => { onPick(); toast(client.kind === "web" ? "Install Rig on the PC and sign in with this account. It shows up here on its own." : "Install Rig on the other PC and sign in with the same account."); }}><MenuIcon d="M10 4.5v11M4.5 10h11" /><span className="sh-text">Add a PC</span></button>
    </div>
  );
}

/** Setup steps that are still open, worked out from the PC itself. */
function useSetup() {
  const { client, go, set } = useActions();
  const { issues, name, account } = useAppSelector((c) => ({ issues: c.pc.issues, name: c.pc.name, account: c.data.account }));
  const word = useMachineWord();
  const [skipped, setSkipped] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem("rig.setupSkipped") ?? "[]"); } catch { return []; } });
  const steps: { id: string; title: string; body: string; cta: string; run: () => void; done: boolean }[] = [
    { id: "sensors", title: "Allow temperature readings", body: issues?.some((i) => i.id === "needs-driver") ? "Processor temperatures come through PawnIO, a small driver that installs with Rig." : "Windows only shares processor and board temperatures with apps that have admin permission.", cta: "See how", run: () => openDetail(FINDING, issues!.find((i) => i.id === "needs-admin" || i.id === "needs-driver")!.id), done: !issues?.some((i) => i.id === "needs-admin" || i.id === "needs-driver") },
    { id: "name", title: `Name your ${word}`, body: `Pick a name and a color. It marks this ${word} everywhere you see it.`, cta: "Name it", run: () => { set({ selected: null }); go("pc"); }, done: name !== `My ${word}` },
    { id: "account", title: "Sign in to sync", body: `See this ${word} from any browser and keep its history if you reinstall.`, cta: "Sign in", run: () => go("signin"), done: !!account || client.kind === "demo" },
  ];
  const open = steps.filter((s) => !s.done && !skipped.includes(s.id));
  const skip = (id: string) => { const next = [...skipped, id]; setSkipped(next); try { localStorage.setItem("rig.setupSkipped", JSON.stringify(next)); } catch { /* storage unavailable */ } };
  return { step: open[0], done: steps.length - open.length, total: steps.length, skip };
}

function SetupCard() {
  const { step, done, total, skip } = useSetup();
  if (!step) return null;
  return (
    <div className="fp-setup">
      <b>{step.title}</b>
      <p>{step.body}</p>
      <div className="fp-setup-row">
        <svg className="fp-ring" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="5.25" /><circle cx="7" cy="7" r="5.25" pathLength="100" strokeDasharray={`${(done / total) * 100} 100`} transform="rotate(-90 7 7)" /></svg>
        <span>{done} of {total}</span>
        <button type="button" className="fp-skip" onClick={() => skip(step.id)}>Skip</button>
        <button type="button" className="fp-next" onClick={step.run}>{step.cta}</button>
      </div>
    </div>
  );
}

const Caret = () => <svg className="fp-me-caret" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 8 10 5l3 3M7 12l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/** Account pinned to the bottom of the sidebar. Its menu is the way to Settings. */
function AccountBlock({ pick }: { pick: (e: ClickEvent, r: Route) => void }) {
  const { client, go, toast } = useActions();
  const ui = useUI();
  const onSettings = ui.route === "settings";
  const a = useAppSelector((c) => c.data.account);
  const [open, setOpen] = useState(false);
  const [how, setHow] = useState("");
  const box = useOutside(open, () => setOpen(false));
  const hint = useHint("right");
  return (
    <div className="fp-foot" ref={box}>
      <button type="button" className="fp-me" onClick={(e) => { setHow(openedBy(e)); setOpen(!open); }} aria-expanded={open} aria-current={onSettings ? "page" : undefined} aria-haspopup="menu" aria-label={`${a ? a.name : "Not signed in"} ${!a ? "Sign in" : client.kind === "demo" ? "Demo" : "Synced"}, account menu`} {...(ui.sideMini ? hint.on(a?.name ?? "Not signed in") : {})}>
        <span data-letter={a ? a.name[0]?.toUpperCase() : "?"} aria-hidden="true" />
        <b>{a ? a.name : "Not signed in"}</b>{" "}
        <small>{!a ? "Sign in" : client.kind === "demo" ? "Demo" : "Synced"}</small>
        <Caret />
      </button>
      {hint.node}
      {open && (
        <div className={`sh-menu up${how}`} role="menu" ref={focusFirstItem} onKeyDown={arrowKeys("menuitem")}>
          {a && <><div className="sh-menu-head" role="presentation"><b>{a.name}</b><span>{a.email}</span></div><hr /></>}
          {!a && <a href="#signin" role="menuitem" onClick={() => setOpen(false)}><MenuIcon d={SIGN_IN} /><span className="sh-text">Sign in</span></a>}
          {a && <a href="#web" role="menuitem" onClick={() => setOpen(false)}><MenuIcon d={ALL_PCS} /><span className="sh-text">All your PCs</span></a>}
          <a href="#settings" role="menuitem" aria-current={onSettings ? "page" : undefined} aria-keyshortcuts="Control+Comma" onClick={(e) => { setOpen(false); pick(e, "settings"); }}>
            <MenuIcon d={navIcon("settings", "PC")} /><span className="sh-text">Settings</span>
            {onSettings ? <Check /> : <kbd className="sh-keys" aria-hidden="true">Ctrl ,</kbd>}
          </a>
          {a && client.kind !== "demo" && <><hr /><button type="button" role="menuitem" onClick={() => { setOpen(false); client.signOut().then(() => { go("signin"); location.reload(); }, () => toast("Couldn't sign out just now. Check your internet connection and try again.")); }}><MenuIcon d={SIGN_OUT} /><span className="sh-text">Sign out</span></button></>}
        </div>
      )}
    </div>
  );
}

/** The longest Rig's first fade-in, or a switch to another PC, is marked, when its motion never runs: reduced motion. */
const REVEAL_MS = 1000;

const phoneQuery = "(max-width: 760px)";
/** Whether the window is phone sized (760px and under), kept up to date as it's resized. */
export function usePhone() {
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

/**
 * On a phone the menu hides behind a button and opens over the whole screen. Opening it adds a step to the
 * browser's history, so Back closes it; picking a page replaces that step, so Back then goes to the page before.
 */
function usePhoneMenu() {
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const side = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const picked = useRef(false);
  const shown = phone && open;
  useModal(side, shown);
  useEffect(() => { if (!phone) setOpen(false); }, [phone]);
  useEffect(() => {
    if (!shown) return;
    side.current?.querySelector<HTMLElement>(".fp-close")?.focus();
    const back = () => setOpen(false);
    // Escape closes an open PC or account menu first, then the whole menu. It's heard first and used up, so the page
    // under the menu (Home while it's being customized) doesn't take it too. Ctrl K search over the menu has its own.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || side.current?.querySelector(".sh-menu")) return;
      const over = e.target instanceof Element ? e.target.closest('[aria-modal="true"]') : null;
      if (over && side.current && !over.contains(side.current) && !side.current.contains(over)) return;
      e.preventDefault();
      close();
    };
    const unlock = lockPage();
    window.addEventListener("popstate", back);
    window.addEventListener("hashchange", back);
    document.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("popstate", back); window.removeEventListener("hashchange", back); document.removeEventListener("keydown", key, true); unlock();
      // Closing without picking a page puts focus back on the menu button; a new page takes focus itself.
      if (!picked.current) button.current?.focus({ preventScroll: true });
    };
  }, [shown]);
  const show = () => { picked.current = false; history.pushState({ rigMenu: true }, ""); setOpen(true); };
  function close() { if (history.state?.rigMenu) history.back(); else setOpen(false); }
  /** A page picked from the open menu takes the menu's place in history. */
  const pick = (e: ClickEvent, r: Route) => {
    if (!shown) return;
    e.preventDefault();
    picked.current = true;
    setOpen(false);
    location.replace(`#${r}`);
  };
  /** Runs `go` once the open menu has closed, so Back restoring the scroll doesn't undo a jump on the page. */
  const closeThen = (go: () => void) => {
    if (!shown) return go();
    if (history.state?.rigMenu) { window.addEventListener("popstate", () => requestAnimationFrame(go), { once: true }); history.back(); }
    else { setOpen(false); requestAnimationFrame(go); }
  };
  return { shown, side, button, show, close, pick, closeThen };
}

/** How long the page takes to slide to its new place when the sidebar collapses or widens. */
const SLIDE_MS = 220;

/**
 * Collapsing or widening the sidebar slides the page from where it was to its new place, instead of jumping 184px in
 * one frame. The new width is read once it's laid out and before it's painted, so the page never shows at its new
 * place first. Only the page moves, never its width, so nothing on it (the 3D view) lays out again as it goes. Not
 * for the keyboard, and not with reduced motion.
 */
function useSlide(mini: boolean, side: RefObject<HTMLElement>) {
  const shell = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLElement>(null);
  const miniNow = useRef(mini);
  miniNow.current = mini;
  useEffect(() => {
    const s = side.current, m = main.current, box = shell.current;
    if (!s || !m || !box || typeof ResizeObserver !== "function") return;
    let width = s.getBoundingClientRect().width, was = miniNow.current;
    let run: Animation | null = null;
    const watch = new ResizeObserver(() => {
      const now = s.getBoundingClientRect().width, moved = was !== miniNow.current;
      // A slide still going starts the next one from where the page is.
      const at = run?.playState === "running" ? new DOMMatrix(getComputedStyle(m).transform).m41 : 0;
      const dx = width - now + at;
      width = now;
      was = miniNow.current;
      if (!moved || !dx || !m.animate || !pointerLed() || reducedMotion()) return;
      run?.cancel();
      box.dataset.slide = miniNow.current ? "narrow" : "wide";
      const a = m.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], { duration: SLIDE_MS, easing: "cubic-bezier(0.32, 0.72, 0, 1)" });
      a.onfinish = a.oncancel = () => { if (run === a) { run = null; delete box.dataset.slide; } };
      run = a;
    });
    watch.observe(s);
    return () => { watch.disconnect(); run?.cancel(); };
  }, [side]);
  return { shell, main };
}

/** Puts the sidebar's grey fill under the page you're on, gliding there or at once. */
function placeInk(list: HTMLElement, ink: HTMLElement, glide: boolean) {
  const row = list.querySelector<HTMLElement>('.fp-group .fp-item[aria-current="page"]');
  if (!row) { delete list.dataset.ink; return; }
  // Read to the fraction of a pixel, so the fill sits exactly under the row at any text size.
  const r = row.getBoundingClientRect(), box = list.getBoundingClientRect(), z = pageZoom();
  list.dataset.ink = "";
  ink.style.transition = glide ? "" : "none";
  ink.style.transform = `translate(${(r.left - box.left) / z + list.scrollLeft}px, ${(r.top - box.top) / z + list.scrollTop}px)`;
  ink.style.width = `${r.width / z}px`;
  ink.style.height = `${r.height / z}px`;
}

/**
 * The grey fill under the page you're on, one mark for the whole list: picking another page with the pointer slides it
 * there, so the eye follows it from the old row to the new. It's placed again at once when the rows change size under
 * it (the text size, the font arriving) or the sidebar collapses, and the keyboard and reduced motion move it at once.
 * Settings has its own list, marked by the section in view as the page scrolls, so it keeps each row's own fill.
 */
function useInk(at: Route, mini: boolean, on: boolean) {
  const nav = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLElement>(null);
  const last = useRef<{ at: Route; mini: boolean } | null>(null);
  useLayoutEffect(() => {
    const list = nav.current, ink = mark.current;
    if (!on || !list || !ink) { last.current = null; return; }
    const was = last.current;
    placeInk(list, ink, !!was && was.at !== at && was.mini === mini && pointerLed() && !reducedMotion());
    last.current = { at, mini };
  }, [at, mini, on]);
  useEffect(() => {
    const list = nav.current, ink = mark.current;
    if (!on || !list || !ink || typeof ResizeObserver !== "function") return;
    const resized = new ResizeObserver(() => placeInk(list, ink, false));
    list.querySelectorAll(".fp-group").forEach((g) => resized.observe(g));
    return () => resized.disconnect();
  }, [on]);
  return { nav, mark };
}

/** The app's frame: the sidebar, the page (`children`) and, beside it, what opens there (`aside`, the Ask panel). */
export function Sidebar({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  const { set } = useActions();
  const ui = useUI();
  // Only what the sidebar shows, so a new reading doesn't draw it (or the page inside it) again.
  const { id, name, nickname, changes, ready } = useAppSelector((c) => ({
    id: c.pc.id, name: c.pc.name, nickname: c.pc.nickname, changes: c.data.unseenChanges, ready: !!c.data.answered && !c.data.answered.failed,
  }));
  const [open, setOpen] = useState(false);
  const [how, setHow] = useState("");
  const box = useOutside(open, () => setOpen(false));
  const phone = usePhoneMenu();
  const word = useMachineWord();
  const label = (r: Route) => navLabel(r, word);
  // Settings swaps the sidebar for its own list of sections (the way Linear does), always at full width.
  const onSettings = ui.route === "settings";
  const mini = ui.sideMini && !onSettings;
  // Collapsed to icons, each row's name shows on the hover card beside it, and is its name for a screen reader.
  const hint = useHint("right");
  const named = (name: string, spoken = name) => (mini ? { "aria-label": spoken, ...hint.on(name) } : {});
  const unseen = changes === 1 ? "1 change you haven't seen" : `${changes} changes you haven't seen`;
  const slide = useSlide(mini, phone.side);
  const ink = useInk(homeOf(ui.route), mini, !onSettings);
  const navFade = useScrollFade(ink.nav);
  // Back to app goes to the page that was open before Settings.
  const lastPage = useRef<Route>("overview");
  if (!onSettings && ui.route !== "signin") lastPage.current = ui.route;
  const back = lastPage.current;
  const closeButton = (
    <button type="button" className="fp-close" onClick={phone.close} aria-label="Close menu">
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
    </button>
  );
  // How many Problems lists under Needs a look, as Home counts them: alerts that are switched on, then findings they don't already cover, that need a look.
  const off = useAlertKindsOff();
  const done = useDone(useAppSelector((c) => c.pc.id, Object.is));
  const warn = useAppSelector((c) => {
    const alerts = shownAlerts(c.pc.alerts, off), covered = coveredIssues(alerts);
    return [...alertRows(alerts, c.pc.issues), ...(c.pc.issues ?? []).filter((i) => !covered.has(i.id))].filter((i) => (i.severity === "warn" || i.severity === "bad") && !isDone(done, i)).length;
  }, Object.is);
  // The first time Rig opens, its sidebar and page fade in over the window (styles/shell.css), once.
  const [reveal, setReveal] = useState(true);
  useEffect(() => { const t = window.setTimeout(() => setReveal(false), REVEAL_MS); return () => clearTimeout(t); }, []);
  // Switching to another PC dims the page for a moment and brings the new name in, so the swap reads as one. Marked
  // before the new PC is painted, so its page never shows a frame undimmed first.
  const [swap, setSwap] = useState(false);
  const shownId = useRef(id);
  useLayoutEffect(() => {
    if (shownId.current === id) return;
    shownId.current = id;
    setSwap(true);
    const t = window.setTimeout(() => setSwap(false), REVEAL_MS);
    return () => clearTimeout(t);
  }, [id]);
  const waiting = useWaitingCount();
  const waits = waiting === 1 ? "1 question waiting for you" : `${waiting} questions waiting for you`;
  const count = (r: Route) => r === "events" && warn > 0 ? <em className="fp-count">{warn}</em>
    : r === "changes" && changes > 0 ? <em className="fp-count" {...(mini ? {} : hint.on(unseen))}>{changes}</em>
    : r === "chat" && waiting > 0 ? <em className="fp-count" {...(mini ? {} : hint.on(waits))}>{waiting}</em>
    : r === "chat" && ready ? <em className="fp-ready"><span className="sr-only">Rig answered</span></em> : null;
  return (
    <div ref={slide.shell} className={`shell-fpanel${mini ? " mini" : ""}`} data-reveal={reveal ? "" : undefined} data-swap={swap ? "" : undefined}
      onAnimationEnd={(e) => { if (e.animationName === "shell-in") setReveal(false); if (e.animationName === "pc-swap") setSwap(false); }}>
      {/* The page is a route in the hash, so the link moves focus itself rather than change the hash. */}
      <a href="#main" className="skip-link" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }}>Skip to the page</a>
      <div className="fp-frame">
        <header className="fp-top">
          <span className="fp-logo" aria-hidden="true" />
          <span className="fp-brand-txt"><b>{label(homeOf(ui.route))}</b><small>{name}, {kindWords(nickname)}</small></span>
          <RecordingChip />
          <button type="button" className="fp-menu-btn" ref={phone.button} onClick={phone.show} aria-label="Open menu" aria-expanded={phone.shown}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 6h13M3.5 10h13M3.5 14h13" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
            {warn + changes > 0 && <i className="fp-menu-dot" />}
          </button>
        </header>
        <nav className={`fp-side${phone.shown ? " open" : ""}`} aria-label="Main" ref={phone.side} {...(phone.shown ? { role: "dialog", "aria-modal": true } : {})}>
          <div className="fp-nav" ref={navFade}>
            {!onSettings && <i className="fp-ink" ref={ink.mark} aria-hidden="true" />}
            {onSettings ? (
              <div className="fp-brand fp-set-top">
                <a href={`#${back}`} className="fp-item fp-back" onClick={(e) => phone.pick(e, back)}>
                  <Icon d="M11.5 5 6.5 10l5 5" /><span>Back to app</span>
                </a>
                {closeButton}
              </div>
            ) : (
              <div className="fp-brand" ref={box}>
                <button type="button" className="fp-brand-btn" onClick={(e) => { setHow(openedBy(e)); setOpen(!open); }} aria-haspopup="menu" aria-expanded={open} aria-current={ui.route === "web" ? "page" : undefined} aria-label={`Rig ${name}, ${kindWords(nickname)}, switch ${word}`}>
                  <span className="fp-logo" aria-hidden="true" />
                  <span className="fp-brand-txt"><b>Rig</b>{" "}<small>{name}, {kindWords(nickname)}</small></span>
                </button>
                <button type="button" className="fp-collapse" onClick={() => set({ sideMini: !mini })} aria-label={mini ? "Expand sidebar" : "Collapse sidebar"} {...hint.on(mini ? "Expand sidebar" : "Collapse sidebar")}>
                  <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="3.5" width="15" height="13" rx="3.5" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M8 4v12" stroke="currentColor" strokeWidth="1.5" /><path d={mini ? "M11.5 8.5 13 10l-1.5 1.5" : "M13 8.5 11.5 10l1.5 1.5"} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
                {closeButton}
                {open && <PCMenu how={how} onPick={() => setOpen(false)} />}
              </div>
            )}
            {/* Search sits right under the PC's name, where the hand goes first, as one more row of the list. */}
            <button type="button" className="fp-item fp-search" onClick={() => { if (phone.shown) phone.close(); set({ palette: true }); }} {...named("Search or ask")}>
              <Search /><span>Search or ask</span><kbd>Ctrl K</kbd>
            </button>
            {onSettings ? <SettingsNav pick={phone.closeThen} /> : (
              <>
                {groups(word).map(([g, ids]) => (
                  <div key={g || ids[0]} className="fp-group">
                    {g && <div className="fp-label">{g}</div>}
                    {ids.map((r) => (
                      <a key={r} href={`#${r}`} className="fp-item" {...named(label(r), r === "changes" && changes > 0 ? `${label(r)}, ${unseen}` : label(r))} {...(r === "chat" && (waiting > 0 || ready) ? { "aria-label": `${label(r)}, ${waiting > 0 ? waits : "Rig answered"}` } : {})} aria-current={homeOf(ui.route) === r ? "page" : undefined} onClick={(e) => phone.pick(e, r)}>
                        <Icon d={navIcon(r, word)} /><span>{label(r)}</span>{count(r)}
                      </a>
                    ))}
                  </div>
                ))}
                <SetupCard />
              </>
            )}
            <RecorderLine />
          </div>
          <AccountBlock pick={phone.pick} />
        </nav>
        {hint.node}
        {/* Every page is the one white panel: Home's tiles sit on it like any other page's sections. */}
        <main ref={slide.main} className="fp-main" id="main" tabIndex={-1}>{children}</main>
        {aside}
      </div>
    </div>
  );
}
