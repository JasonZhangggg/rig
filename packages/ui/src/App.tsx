import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Account, RigClient } from "@rig/core";
import { pcBuild, pcBuildInput } from "@rig/core";
import { AppProvider, useApp, useAppearance, useMachineWord, useUI, type AppHost } from "./state";
import { applyAppearance, reducedMotion } from "./appearance";
import { BOX, FINISH, fanOutline, stopAt, type Pt } from "./fanSpin";
import { getStage } from "./components/Stage";
import { ReviewSheet, Toast, UpdateNotice, homeOf, navItems, navLabel } from "./components/Shell";
import { CardAsk } from "./pages/gpu/CardPick";
import { PartsAsk } from "./pages/PartsEditor";
import { Sidebar } from "./components/Sidebar";
import { AskPanel } from "./components/AskPanel";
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
import { CloseGuard } from "./components/CloseGuard";
import { Chat } from "./pages/Chat";
import { Changes } from "./pages/Changes";
import { Tune } from "./pages/Tune";
import { WindowsSettings } from "./pages/WindowsSettings";
import { Games } from "./pages/Games";
import { EventLog } from "./pages/logs/EventLog";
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
      <FanFinish />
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

// The start screen's fan (fanSpin.ts) keeps one clock from the first message Rig shows, so it carries on turning as one
// message replaces another, and the screen that follows the last one can finish it into the R.
/** When the fan started, in performance.now() time: as the first message shows, after its wait. */
const fanStart = () => startedAt + SPLASH_WAIT_MS;
/** The text under the fan when it last showed, so the finish keeps the mark where it was; and when it went away. */
let fanText: string | null = null;
let fanShowing = 0;
let fanGoneAt = -Infinity;

let canvasOk: boolean | undefined;
/** Whether this window can draw on a canvas; where it can't, the still mark shows. */
const canDraw = () => (canvasOk ??= (() => { try { return !!document.createElement("canvas").getContext("2d"); } catch { return false; } })());

/** Draws the mark's outline, in the R's units, filling the canvas the way the still mark fills its box. */
function drawMark(c: HTMLCanvasElement, ctx: CanvasRenderingContext2D, outline: Pt[]) {
  const d = Math.min(3, window.devicePixelRatio || 1), size = c.clientWidth || 40;
  if (c.width !== Math.round(size * d)) { c.width = Math.round(size * d); c.height = Math.round(size * d); }
  // The same 80% of the box the still mark's SVG takes.
  const s = (c.width * 0.8) / Math.max(BOX.w, BOX.h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, c.width, c.height);
  if (!outline.length) return;
  ctx.setTransform(s, 0, 0, s, c.width / 2 - (BOX.x + BOX.w / 2) * s, c.height / 2 - (BOX.y + BOX.h / 2) * s);
  ctx.fillStyle = getComputedStyle(c).color;
  ctx.beginPath();
  outline.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
}

/**
 * The moving mark: the fan, drawn every frame from the shared clock. `stop` is when it eases out of its spin (Infinity
 * while Rig loads); `onDone` runs once it has become the R.
 */
function FanCanvas({ stop = Infinity, onDone }: { stop?: number; onDone?: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const c = ref.current, ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    let frame = 0;
    const tick = () => {
      const t = Math.max(0, (performance.now() - fanStart()) / 1000);
      drawMark(c, ctx, fanOutline(t, stop));
      if (t >= stop + FINISH) { done.current?.(); return; }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [stop]);
  return <canvas ref={ref} className="splash-fan" />;
}

/**
 * Once Rig has loaded, the fan that turned while it loaded becomes the R over the app, then fades away. Only after a
 * moving fan was on screen: a quick start that never showed one, a problem, or motion turned down goes straight in.
 */
function FanFinish() {
  const [stop] = useState(() => {
    const now = performance.now();
    if (fanText == null || (!fanShowing && now - fanGoneAt > 400) || now < fanStart()) return null;
    return stopAt((now - fanStart()) / 1000);
  });
  const [text] = useState(fanText);
  const [phase, setPhase] = useState<"turning" | "fading" | "gone">(stop == null ? "gone" : "turning");
  useEffect(() => { fanText = null; }, []);
  useEffect(() => {
    if (phase !== "fading") return;
    const t = window.setTimeout(() => setPhase("gone"), 260);
    return () => clearTimeout(t);
  }, [phase]);
  if (stop == null || phase === "gone") return null;
  return (
    <div className={`splash splash-finish${phase === "fading" ? " splash-out" : ""}`} aria-hidden="true">
      <span className="fp-logo splash-logo splash-turning"><FanCanvas stop={stop} onDone={() => setPhase("fading")} /></span>
      {text && <p className="splash-keep">{text}</p>}
    </div>
  );
}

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
  // While the fan turns, the screen that follows can finish it into the R.
  useEffect(() => {
    if (!fan) return;
    fanText = text;
    fanShowing++;
    return () => { fanShowing--; fanGoneAt = performance.now(); };
  }, [fan, text]);
  return (
    <div className={`splash${wait ? " splash-wait" : ""}`} role={problem ? "alert" : "status"} style={wait ? ({ "--splash-wait": `${wait}ms` } as CSSProperties) : undefined}>
      {/* While Rig loads, a brushstroke draws a fan that turns until Rig is ready, then becomes the R (fanSpin.ts). With
          motion turned down, a problem, or no canvas, the still mark draws itself in and breathes softly (shell.css). */}
      <span className={`fp-logo splash-logo${fan ? " splash-turning" : ""}`} aria-hidden="true">
        {fan ? <FanCanvas /> : <svg viewBox={RIG_MARK.viewBox} focusable="false"><path d={RIG_MARK.d} pathLength={1} /></svg>}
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
  useLayoutEffect(() => {
    getStage().onSelect = (id) => {
      if (!id && /^#pc\/./.test(location.hash)) { goBack("pc"); return; }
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
  // A part this PC doesn't have (a link from another PC) isn't picked: the view would let go of it as if it were closed,
  // a step back that Back would return to. My PC opens the parts list in its place.
  useEffect(() => {
    if (ui.route === "pc" && ui.selected && pc.parts?.[ui.selected]) scene.select(ui.selected);
    else if (ui.route !== "pc") scene.select(null);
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

  const Page = { overview: Overview, pc: PCPage, chat: Chat, changes: Changes, tune: Tune, windows: WindowsSettings, upgrades: PCPage, games: Games, history: Readings, logs: Readings, recorded: RecordingsView, events: EventLog, manuals: PCPage, safety: PCPage, devices: PCPage, web: Web, signin: Overview, settings: Settings }[ui.route];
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
      <SlowLoudSheet />
      <CanItRunSheet />
      <Palette />
      <UpdateNotice />
      {/* Over the app on first open, until a way is picked or put off. */}
      <AiPicker />
      <CloseGuard />
      <Toast />
    </>
  );
}
