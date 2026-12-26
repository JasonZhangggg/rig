import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Account, RigClient } from "@rig/core";
import { pcBuild, pcBuildInput } from "@rig/core";
import { AppProvider, useApp, useAppearance, useMachineWord, useUI, type AppHost } from "./state";
import { applyAppearance, reducedMotion } from "./appearance";
import { fanSlotMounted, fanSlotUnmounted, stopFan } from "./fanOverlay";
import { getStage } from "./components/Stage";
import { ReviewSheet, Toast, UpdateNotice, homeOf, navItems, navLabel } from "./components/Shell";
import { SafeModeNotice } from "./pages/safety/SafeModeNotice";
import { WatchOpener } from "./pages/chat/WatchCard";
import { CardAsk } from "./pages/gpu/CardPick";
import { PartsAsk } from "./pages/PartsEditor";
import { Sidebar } from "./components/Sidebar";
import { AskPanel } from "./components/AskPanel";
import { useNoStrayDrops, Waiting } from "./components/Waiting";
import { Palette } from "./components/Palette";
import { SlowLoudSheet } from "./components/SlowLoud";
import { CanItRunSheet } from "./components/CanItRun";
import { StartupApps } from "./components/StartupApps";
import { sceneThemeFor } from "./themes";
import { whileShown } from "./whileShown";
import type { SceneTheme } from "./scene";
import { Overview } from "./pages/Overview";
import { PCPage } from "./pages/PCPage";
import { NetCheck } from "./components/NetCheck";
import { FindingSheet } from "./components/FindingDetail";
import { GuideBack, GuideSheet } from "./components/Guided";
import { ShareReport } from "./components/ShareReport";
import { CloseGuard } from "./components/CloseGuard";
import { Chat } from "./pages/Chat";
import { Changes } from "./pages/Changes";
import { Tune } from "./pages/Tune";
import { WindowsSettings } from "./pages/WindowsSettings";
import { Games } from "./pages/Games";
import { EventLog } from "./pages/logs/EventLog";
import { RightNow } from "./pages/logs/RightNow";
import { Readings } from "./pages/logs/Readings";
import { RecordingsView } from "./pages/logs/Recordings";
import { goBack, pageTop, pointerLed, restore, takeBack } from "./nav";
import { Web } from "./pages/Web";
import { SignIn } from "./pages/SignIn";
import { DeviceApprove } from "./pages/DeviceApprove";
import { Settings } from "./pages/settings/Settings";
import { LOGS_FAILED } from "./pages/settings/AboutSection";
import { ManualViewer } from "./manuals/Viewer";
import { useBoardLayout } from "./manuals/boardLayout";
import { AiPicker } from "./ai/AiPicker";
import { useEscapeFolds } from "./components/disclosure";

export interface RigAppProps {
  client: RigClient;
  /** Website: show the sign-in screen until there's an account. */
  requireAccount?: boolean;
  /** What the app around the screens can do, like starting with Windows. The website passes only `ai`. */
  host?: AppHost;
}

/** The whole Rig app. The desktop app and the website mount this with their own client. */
export function RigApp({ client, requireAccount, host }: RigAppProps) {
  const look = useAppearance();
  useLayoutEffect(() => applyAppearance(look), [look]);
  const [account, setAccount] = useState<Account | null | undefined>(requireAccount ? undefined : null);
  const [down, setDown] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [signin, setSignin] = useState(location.hash === "#signin");
  // The desktop app opens /app/?user_code=… so the person can approve its sign-in here.
  const [userCode, setUserCode] = useState(() => (client.approveDevice ? new URLSearchParams(location.search).get("user_code") : null));
  useEffect(() => {
    if (requireAccount) client.account().then((a) => { setDown(false); setAccount(a); }).catch(() => setDown(true));
  }, [client, requireAccount, attempt]);
  useEffect(() => {
    const on = () => setSignin(location.hash === "#signin");
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  if (requireAccount && down) return <Splash text="Rig can't reach its server right now. Check your internet connection, then try again." retry={() => { setDown(false); setAttempt((n) => n + 1); }} />;
  if (requireAccount && account === undefined) return <Splash text="Loading…" />;
  if (account && userCode) {
    return <DeviceApprove client={client} account={account} code={userCode} onClose={() => {
      const url = new URL(location.href);
      url.searchParams.delete("user_code");
      history.replaceState(null, "", url);
      setUserCode(null);
    }} />;
  }
  if ((requireAccount && !account) || signin) {
    return <SignIn client={client} note={userCode ? "Sign in to finish connecting Rig on your PC." : undefined}
      onDone={() => { location.hash = "overview"; location.reload(); }}
      onSkip={requireAccount ? undefined : () => { location.hash = "overview"; }} />;
  }
  const logs = host?.openLogs;
  return (
    <AppProvider client={client} host={host} fallback={(s, retry, reason, word) => s === "error"
      ? client.kind === "web"
        ? <Splash text="Rig can't reach your PCs right now. Check your internet connection, then try again." retry={retry} />
        : <Splash text={`Rig couldn't read this ${word}.`} detail={`${reason ?? ""} Try again, and if it keeps happening, restart your ${word}.`.trim()} retry={retry} logs={logs} />
      : s === "loading"
        ? <Splash text={`Reading your ${word}…`} />
        : client.kind === "web"
          ? <NoPCsYet client={client} account={account} found={retry} />
          : <Splash text={`Rig couldn't read this ${word}. Restart Rig, and if it keeps happening, reinstall it.`} logs={logs} />}>
      <Root />
    </AppProvider>
  );
}

/**
 * A website account with no PC on it yet. It links to the download and says which account to sign in with on the PC,
 * then looks again every few seconds while the page shows, so the PC really does show up here on its own.
 */
function NoPCsYet({ client, account, found }: { client: RigClient; account: Account | null | undefined; found: () => void }) {
  const onFound = useRef(found);
  onFound.current = found;
  useEffect(() => {
    let live = true;
    const look = () => client.machines().then((pcs) => { if (live && pcs.some((p) => p.parts)) onFound.current(); }, () => {});
    const stop = whileShown(look, LOOK_AGAIN_MS);
    return () => { live = false; stop(); };
  }, [client]);
  const signOut = () => client.signOut().then(() => { location.hash = "signin"; location.reload(); }, () => {});
  return (
    <div className="splash" role="status">
      <span className="fp-logo" aria-hidden="true" />
      <h1 className="splash-title">No PCs yet.</h1>
      <p className="splash-detail">Install Rig on your Windows PC and sign in there{account ? ` as ${account.email}` : " with this account"}. It shows up here on its own.</p>
      <div className="splash-actions">
        <a className="btn primary" href="/">Download Rig for Windows</a>
        {account && <button className="btn ghost" type="button" onClick={() => void signOut()}>Use another account</button>}
      </div>
    </div>
  );
}

/** How often the "No PCs yet" screen looks for a PC that has just signed in. */
const LOOK_AGAIN_MS = 10_000;

/** How long after Rig starts a "Loading…" message waits before it shows, so a quick start never flashes one. */
const SPLASH_WAIT_MS = 250;
let startedAt = 0;

let canvasOk: boolean | undefined;
/** Whether this window can draw on a canvas; where it can't, the still mark shows. */
const canDraw = () => (canvasOk ??= (() => { try { return !!document.createElement("canvas").getContext("2d"); } catch { return false; } })());

/** Rig's mark, the same path as --brand-mark in styles/tokens.css, drawn as an outline that fills while Rig starts. */
export const RIG_MARK = { viewBox: "195 205 635 613", d: "M195 760V495A317 287 0 0 1 830 490C830 575 800 640 745 680Q735 688 737 702C740 735 752 765 768 788Q778 803 766 812Q758 818 748 817C690 812 640 790 612 748Q606 742 596 742H556C487 742 440 692 440 627C440 562 487 513 556 513H592C672 513 725 470 725 395C725 315 660 272 578 272C450 272 372 360 370 500V700C370 765 320 818 262 818H252Q195 818 195 760Z" };

/** A whole-window message while Rig starts, or when it can't. With `logs`, a problem also offers Rig's log folder, which is what to send along when asking for help. */
export function Splash({ text, detail, retry, logs }: { text: string; detail?: string; retry?: () => void; logs?: () => Promise<void> }) {
  const problem = !!(retry || logs);
  const [noLogs, setNoLogs] = useState(false);
  // Counted from the first message, so one that follows another already on screen shows at once. A problem shows at once.
  const [wait] = useState(() => {
    const now = performance.now();
    if (!startedAt) startedAt = now;
    return problem ? 0 : Math.round(Math.max(0, SPLASH_WAIT_MS - (now - startedAt)));
  });
  const [fan] = useState(() => !problem && !reducedMotion() && canDraw());
  // The fan turns on one canvas over the window (fanOverlay.ts), placed on this screen's logo spot. When Rig moves on to
  // a screen without it, it finishes into the R there. A problem stops it, and the still mark shows.
  const slot = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = slot.current;
    if (!fan) { if (problem) stopFan(); return; }
    if (!el) return;
    fanSlotMounted(el, wait);
    return () => fanSlotUnmounted(el);
  }, [fan, problem, wait]);
  return (
    <div className={`splash${wait ? " splash-wait" : ""}`} role={problem ? "alert" : "status"} style={wait ? ({ "--splash-wait": `${wait}ms` } as CSSProperties) : undefined}>
      {/* While Rig loads, a brushstroke draws a fan that turns until Rig is ready, then becomes the R (fanOverlay.ts). With
          motion turned down, a problem, or no canvas, the still mark draws itself in and breathes softly (shell.css). */}
      <span ref={slot} className={`fp-logo splash-logo${fan ? " splash-turning" : ""}`} aria-hidden="true">
        {fan ? null : <svg viewBox={RIG_MARK.viewBox} focusable="false"><path d={RIG_MARK.d} pathLength={1} /></svg>}
      </span>
      {/* A message with something to do or read under it is the window's heading, in the ink; a bare "Loading…" stays quiet. */}
      {problem || detail ? <h1 className="splash-title">{text}</h1> : <p><span className="shimmer">{text}</span></p>}
      {detail && <p className="splash-detail">{detail}</p>}
      {noLogs && <p className="splash-detail">{LOGS_FAILED}</p>}
      {problem && (
        <div className="splash-actions">
          {/* The whole window is this message, so the keyboard starts on what to do next. */}
          {retry && <button className="btn primary" type="button" autoFocus onClick={retry}>Try again</button>}
          {logs && <button className="btn ghost" type="button" onClick={() => void logs().catch(() => setNoLogs(true))}>Open logs folder</button>}
        </div>
      )}
    </div>
  );
}

/** Feeds the 3D view each reading. Kept apart from the pages so a new reading draws only what shows it. */
function SceneFeed() {
  const { ui, pc, set, go } = useApp();
  const { scene } = getStage();
  // The board's layout is read from its manual once Rig knows the board, without the person asking, and drawn once read.
  const layout = useBoardLayout();

  // Picking a part in any 3D view opens its page, where it's shown alone. The view also reports the part a link
  // already opened (a finding that opens the battery's Upgrade tab), and that keeps the tab the link asked for.
  // Wired during the commit, so a part clicked the instant the page draws isn't lost before effects run.
  // Closing a part (All parts, Escape, a click on nothing) is a step back to the parts list, so it lands where the list
  // was; the address says so first, and the list follows it.
  const telling = useRef(false);
  useLayoutEffect(() => {
    getStage().onSelect = (id) => {
      // Rig told the view, not the person: the page already knows.
      if (telling.current) return;
      if (!id && /^#pc\/./.test(location.hash)) { goBack("pc"); return; }
      // Away from My PC only the page lets go of a part (below), never over one a link has just picked on its way there.
      if (!id && ui.route !== "pc") return;
      set((u) => (u.selected === id ? {} : { selected: id, tab: "live" }));
      if (id && ui.route !== "pc") go("pc");
    };
  }, [set, go, ui.route]);

  // Rebuild the 3D model only when its shape or colors change; otherwise just feed it new readings.
  const look = useAppearance();
  const themeKey = JSON.stringify(sceneThemeFor(look));
  const theme = useMemo(() => JSON.parse(themeKey) as SceneTheme, [themeKey]);
  const built = useRef(theme);
  // What the build is made from: the card, board, layout, memory and picks. A change to any of them redraws the PC.
  const buildKey = pc.build ? "" : JSON.stringify(pcBuildInput(pc, layout));
  const build = useMemo(() => pcBuild(pc, layout), [buildKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const drawn = useMemo(() => ({ ...pc, build }), [pc, build]);
  const shape = `${pc.id}|${pc.kind}|${Object.keys(pc.parts ?? {}).join()}|${buildKey}|${pc.parts?.case?.name ?? ""}`;
  useEffect(() => { built.current = theme; scene.setPC(drawn, theme); }, [shape]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (built.current !== theme) { built.current = theme; scene.setTheme(theme); } }, [theme, scene]);
  useEffect(() => { scene.update(drawn); }, [drawn, scene]);
  useEffect(() => { scene.setTempUnit(ui.tempUnit); }, [ui.tempUnit, scene]);
  useEffect(() => {
    const onPC = ui.route === "pc";
    scene.setExploded(onPC && ui.exploded);
  }, [ui.route, ui.exploded, scene]);
  // The view shows what the page is about: the part whose page is open, alone, and the whole PC on every other page,
  // however the person got there (the sidebar, Back, a link). Told again after the PC is drawn afresh, which forgets it.
  const alone = ui.route === "pc" && ui.selected && pc.parts?.[ui.selected] ? ui.selected : null;
  useEffect(() => {
    telling.current = true;
    try { scene.select(alone); } finally { telling.current = false; }
  }, [alone, shape, scene]);
  // Another page leaves no part picked behind it.
  useEffect(() => {
    if (ui.route !== "pc" && ui.selected) set((u) => (u.route !== "pc" && u.selected ? { selected: null } : {}));
  }, [ui.route, pc.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

const main = () => document.getElementById("main");

/** The longest a page stays marked as arriving when its fade never runs: reduced motion, or a page that has its own. */
const ENTER_MS = 1000;
let entered = () => {};
/**
 * Fades in the page just picked (styles/shell.css), once: the mark comes off when the fade ends, so nothing that
 * changes on the page afterwards can start it again.
 */
function enter() {
  const m = main();
  if (!m) return;
  entered();
  const end = (e: AnimationEvent) => { if (e.animationName === "route-in") entered(); };
  const timer = window.setTimeout(() => entered(), ENTER_MS);
  entered = () => {
    clearTimeout(timer);
    m.removeEventListener("animationend", end);
    m.removeEventListener("animationcancel", end);
    delete m.dataset.enter;
    entered = () => {};
  };
  m.dataset.enter = "";
  m.addEventListener("animationend", end);
  m.addEventListener("animationcancel", end);
}

function Root() {
  const ui = useUI();
  const word = useMachineWord();
  useEscapeFolds();
  useNoStrayDrops();

  // A new page gets its own tab title, and focus moves to it so a screen reader hears the change.
  const firstRoute = useRef(true);
  // A new page, or something opened on one (a part, a game, a recording, a Settings section), starts at its top,
  // scrolled once it's drawn so the old page doesn't jump first. Back lands where the person was, with the keyboard on
  // what they pressed to leave. Chat keeps its place.
  const where = `${ui.route}|${ui.sub ?? ""}|${ui.route === "pc" ? ui.selected ?? "" : ""}|${ui.recordingId ?? ""}`;
  const lastWhere = useRef(where);
  // A page picked from the sidebar or a link with the pointer fades in; a view or tab of the same page doesn't, and Back,
  // Forward and the keyboard land at once.
  const home = homeOf(ui.route);
  const lastHome = useRef(home);
  useLayoutEffect(() => {
    if (lastWhere.current === where) return;
    lastWhere.current = where;
    const moved = lastHome.current !== home;
    lastHome.current = home;
    const back = takeBack();
    if (back) {
      restore(back.y, back.from, () => { if (document.activeElement === document.body || !document.activeElement) document.getElementById("main")?.focus({ preventScroll: true }); });
      return;
    }
    if (moved && pointerLed()) enter();
    if (ui.route !== "chat") pageTop();
  }, [where]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    document.title = ui.route !== "overview" && navItems.some(([r]) => r === ui.route) ? `${navLabel(ui.route, word)} – Rig` : "Rig";
  }, [ui.route, word]);
  const lastRoute = useRef(ui.route);
  useEffect(() => {
    const newRoute = lastRoute.current !== ui.route;
    lastRoute.current = ui.route;
    if (firstRoute.current) { firstRoute.current = false; return; }
    // Back puts the keyboard on what was pressed to leave (above), and a page may put it on its own title; otherwise a
    // new page, or a game or recording opened on one, takes it, so it never drops to the body.
    const at = document.activeElement;
    if (at && at !== document.body && main()?.contains(at) && at !== main()) return;
    if (newRoute || !at || at === document.body) main()?.focus({ preventScroll: true });
  }, [where]); // eslint-disable-line react-hooks/exhaustive-deps

  const Page = { overview: Overview, pc: PCPage, chat: Chat, changes: Changes, tune: Tune, windows: WindowsSettings, upgrades: PCPage, games: Games, history: Readings, logs: Readings, recorded: RecordingsView, events: EventLog, running: RightNow, performance: RightNow, manuals: PCPage, safety: WindowsSettings, devices: PCPage, sleep: WindowsSettings, apps: WindowsSettings, test: Tune, web: Web, signin: Overview, settings: Settings }[ui.route];
  return (
    <>
      <SceneFeed />
      <Sidebar aside={<AskPanel />}><Page /></Sidebar>
      {/* Before the review sheet, which opens over it. */}
      <StartupApps />
      <ReviewSheet />
      <CardAsk />
      <PartsAsk />
      <ManualViewer />
      <NetCheck />
      <GuideSheet />
      <FindingSheet />
      <GuideBack />
      <ShareReport />
      <SlowLoudSheet />
      <CanItRunSheet />
      <Palette />
      <UpdateNotice />
      <SafeModeNotice />
      <WatchOpener />
      <Waiting />
      {/* Over the app on first open, until a way is picked or put off. */}
      <AiPicker />
      <CloseGuard />
      <Toast />
    </>
  );
}
