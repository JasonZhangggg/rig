// My PC, Apps and setup: what a Claude Code session on Windows does for apps and developer setup, on Rig's cards.
//
//   Verdict and tiles  how many apps have updates, WSL, the five Windows features and your PATH, at a glance.
//   App updates        every app winget lists with a newer version: a tick each, now → newest, and Update N apps on one
//                      red card with one typed word. While it runs, each app's own line says waiting, updating or done.
//   Windows features   WSL, Virtual Machine Platform, Hyper-V, Windows Sandbox and .NET 3.5 as tiles, each with Turn on or
//                      Turn off on an amber card with Undo. A change that needs a restart says so, with Restart now.
//   Linux (WSL)        the Linux distributions installed, the default one, add one from Microsoft's list, update or shut
//                      down WSL, and remove one (red: its files go). With no WSL yet, the steps to set it up, each with
//                      its state.
//   Your PATH          your own folders in order with whether each is there, the PC's below (searched first), and Add a
//                      folder to the end, on a green card with Undo.
//   Access denied      a folder you can't open: Rig reads its owner and your access, and gives your account Full control
//                      on an amber card, with Undo that puts the permissions back exactly.
// Every change reads first and runs only once approved, through the helper's native ops (packages/core/src/appUpdates.ts
// and devSetup.ts). Only the Rig app on the PC itself shows the buttons.

import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import {
  APP_UPDATE_WORDS, appUpdateOp, appsHead, canUpdate, devHead, FEATURES, FEATURE_IDS, FEATURE_STATE_WORDS, featureRestarts, inPath, jumpOf, MAX_APP_UPDATES, missingPath, plainFolder,
  folderRefusal, RESTART_COMMAND, stepsTitle, whyNotUpdate,
  type AppUpdate, type AppUpdatesRead, type AppUpdatesReply, type Command, type DevSetupRead, type DevSetupReply, type FeatureId, type FeatureState, type HelperStep, type NativeOp, type PreviewReply, type StepOutcome, type StepProgress,
} from "@rig/core";
import { StepCard } from "../../components/change";
import { CheckAgain, ReadFailed, readValue, useHoldBack, useRead, type Read } from "../../reads";
import { useActions, useAppSelector, useMachineWord } from "../../state";
import { useHere } from "../logs/Recorder";
import { useKept } from "../../nav";
import { OpenButton, OpenCard } from "../../components/InPlace";
import { Loading } from "../../components/Loading";

const POLL_MS = 700;

/** The apps with updates. winget takes a while, so only this tab's own updates read them again, not every change. */
function useApps(): Read<AppUpdatesReply> {
  const { client } = useActions();
  return useRead<AppUpdatesReply>("appUpdates", client.appUpdates && (async (id) => {
    const r = await client.appUpdates!(id);
    if (r.kind === "failed") throw new Error(r.message);
    return r;
  }), { onChange: false });
}

/** WSL, the features and the PATH, read again whenever a change is made or undone. */
function useDev(): Read<DevSetupReply> {
  const { client } = useActions();
  return useRead<DevSetupReply>("devSetup", client.devSetup && ((id) => client.devSetup!(id)));
}

export const AppsTab = memo(function AppsTab() {
  const pc = useAppSelector((c) => ({ id: c.pc.id, name: c.pc.name }), (a, b) => a.id === b.id && a.name === b.name);
  const word = useMachineWord();
  const apps = useApps();
  const dev = useDev(), hold = useHoldBack(dev);
  const here = useHere();
  const { client } = useActions();
  const can = here && !!client.previewStep && !!client.applyStep && !!client.undoStep;
  const appReply = readValue(apps), devReply = readValue(dev);
  const elsewhere = apps.state === "off" || dev.state === "off" || [appReply, devReply].some((r) => r?.kind === "unsupported" && r.reason === "elsewhere");
  if (elsewhere) {
    return (
      <div className="mt apps">
        <section aria-labelledby="ap-h">
          <h2 id="ap-h" className="mt-h">See apps and setup in the Rig app on {pc.name}</h2>
          <p className="muted">Rig reads them from Windows on the {word} itself, and makes changes only there.</p>
        </section>
      </div>
    );
  }
  // Neither could be read, most often for the same reason, so it's said once for the whole tab.
  if (apps.state === "failed" && dev.state === "failed") {
    return (
      <div className="mt apps">
        <section aria-labelledby="ap-h">
          <h2 id="ap-h" className="mt-h">Rig couldn't read your apps and setup</h2>
          <ReadFailed read={{ ...apps, checking: apps.checking || dev.checking, again: () => { apps.again(); dev.again(); } }} what="them" said />
        </section>
        {!hold && <FolderAccess can={can} />}
      </div>
    );
  }
  const appRead = appReply?.kind === "done" ? appReply.read : null;
  const devRead = devReply?.kind === "done" ? devReply.read : null;
  return (
    <div className="mt apps">
      <Verdict apps={appRead} appsState={apps.state} dev={devRead} devState={dev.state} />
      <AppUpdates from={apps} read={appRead} can={can} />
      {devReply?.kind === "unsupported"
        ? <section><h2 className="mt-h">Update Rig to see WSL, Windows features and your PATH</h2><p className="muted">This version of Rig's helper can't read them yet. Settings, Updates has the newest version.</p></section>
        : dev.state === "failed" ? <section aria-labelledby="ap-features-h"><h2 id="ap-features-h" className="mt-h">Rig couldn't read WSL, features and your PATH</h2><ReadFailed read={dev} what="them" said /></section>
        : (
          <>
            <ReadFailed read={dev} what="WSL, Windows features and your PATH" />
            <Features read={devRead} can={can} />
            <Wsl read={devRead} can={can} />
            <PathPart read={devRead} can={can} />
          </>
        )}
      {/* It waits for the parts above it the first time, so it isn't pushed down as they come. */}
      {!hold && <FolderAccess can={can} />}
    </div>
  );
});

// ----- Verdict and tiles -----

/** What a tile says in place of its figure: still on its way, or not to be had. */
const NO_FIGURE = { reading: { figure: "…", note: "reading" }, failed: { figure: "–", note: "couldn't be read" }, read: { figure: "–", note: "not read" }, off: { figure: "–", note: "not read" } } as const;
type State = Read<unknown>["state"];

function Verdict({ apps, appsState, dev, devState }: { apps: AppUpdatesRead | null; appsState: State; dev: DevSetupRead | null; devState: State }) {
  const head = appsHead(apps);
  const updatable = apps?.apps.filter(canUpdate).length ?? 0;
  const on = dev?.features?.filter((f) => f.state === "on" || f.state === "onAfterRestart").length ?? 0;
  const restart = dev?.features?.some((f) => featureRestarts(f.state)) ?? false;
  const missing = missingPath(dev?.path).length;
  const linux = dev?.wsl?.distros.length ?? 0;
  // Green only once both are read: "couldn't be read" isn't fine.
  const tone = (apps && updatable > 0) || restart || missing ? " is-look" : apps && dev ? " is-fine" : "";
  const none = NO_FIGURE[appsState], noDev = NO_FIGURE[devState];
  const quiet = "quiet" as const;
  return (
    <section className="ap-verdict" aria-labelledby="ap-h">
      <h2 id="ap-h" className={`mt-h ap-verdict-h${tone}`}>{appsState === "reading" ? "Checking your apps for updates…" : appsState === "failed" ? "Rig couldn't check your apps for updates" : head.text}</h2>
      {/* Couldn't be read, or not by this version: their own part below says so, with what to do. */}
      {(dev || devState === "reading") && <p className="muted ap-verdict-sub">{dev ? devHead(dev) : "Reading WSL, Windows features and your PATH…"}</p>}
      <ul className="ap-tiles" aria-label="At a glance">
        <Tile label="App updates" {...(apps ? { figure: String(updatable), note: updatable ? "ready to update" : "all up to date", tone: updatable ? "look" : "ok" } : { ...none, tone: quiet })} href="#ap-updates" />
        <Tile label="Linux (WSL)" {...(dev?.wsl ? { figure: dev.wsl.installed ? String(linux) : "Off", note: dev.wsl.installed ? `${linux === 1 ? "Linux" : "Linux distributions"}${dev.wsl.version ? ` · WSL ${dev.wsl.version.split(".").slice(0, 2).join(".")}` : ""}` : "not installed", tone: dev.wsl.installed ? "ok" : quiet } : { ...noDev, tone: quiet })} href="#ap-wsl" />
        <Tile label="Windows features" {...(dev?.features ? { figure: `${on}/${FEATURE_IDS.length}`, note: restart ? "restart to finish" : "turned on", tone: restart ? "look" : quiet } : { ...noDev, tone: quiet })} href="#ap-features" />
        <Tile label="Your PATH" {...(dev?.path ? { figure: String(dev.path.user.length), note: missing ? `${missing} not there` : dev.path.user.length === 1 ? "folder, there" : "folders, all there", tone: missing ? "look" : "ok" } : { ...noDev, tone: quiet })} href="#ap-path" />
      </ul>
    </section>
  );
}

function Tile({ label, figure, note, tone, href }: { label: string; figure: string; note: string; tone: "ok" | "look" | "quiet"; href: string }) {
  return (
    <li className="ap-tile" data-tone={tone}>
      <a href={href} onClick={(e) => { e.preventDefault(); document.querySelector(href)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>
        <span className="ap-tile-label">{label}</span>
        <span className="ap-tile-fig">{figure}</span>
        <span className="ap-tile-note"><i className="ap-dot" aria-hidden="true" />{note}</span>
      </a>
    </li>
  );
}

// ----- One change, on Rig's card -----

/** Rig's card for one step: it reads as it opens, then waits for the person. `working` shows while it runs. */
function OpCard({ id, step, why, rigBuilt, onClose, onDone, working }: { /** The same as its button's. */ id: string; step: HelperStep; why: string; rigBuilt?: { title: string }; onClose: () => void; onDone: () => void; working?: (since: number, progress: StepProgress | null) => ReactNode }) {
  const { client, toast, refreshChanges } = useActions();
  const pc = useAppSelector((s) => ({ id: s.pc.id, name: s.pc.name }));
  const word = useMachineWord();
  const [preview, setPreview] = useState<PreviewReply | null>(null);
  const [outcome, setOutcome] = useState<StepOutcome | null>(null);
  const [since, setSince] = useState<number | null>(null);
  const [progress, setProgress] = useState<StepProgress | null>(null);
  const run = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't ${what}, so nothing changed. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  const look = () => run("read it", async () => {
    setOutcome(null);
    setPreview(await client.previewStep!(pc.id, step, false));
  });
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; void look(); } });
  // While it runs, how far it has come, from the progress the helper writes.
  useEffect(() => {
    if (since == null || !client.stepProgress) return;
    let live = true;
    const tick = async () => {
      while (live) {
        const p = await client.stepProgress!(pc.id).catch(() => null);
        if (!live) return;
        setProgress(p);
        await new Promise((r) => setTimeout(r, POLL_MS));
      }
    };
    void tick();
    return () => { live = false; };
  }, [since]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <OpenCard id={id} className="ap-card">
      <StepCard step={step} byPerson preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges} rigBuilt={rigBuilt}
        onRead={look}
        onApply={() => run("do it", async () => {
          if (preview?.outcome !== "ready" || !client.applyStep) return;
          setSince(Date.now());
          try {
            setOutcome({ apply: await client.applyStep(pc.id, preview.nonce, { title: stepsTitle([step]), by: "you", why }) });
          } finally { setSince(null); setProgress(null); }
          await refreshChanges();
          onDone();
        })}
        onUndo={(force) => run("undo this", async () => {
          if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
          setOutcome({ ...outcome, undo: await client.undoStep(pc.id, outcome.apply.undo.id, force) });
          await refreshChanges();
          onDone();
        })}
        onDecline={onClose} onSteps={onClose} />
      {since != null && working?.(since, progress)}
    </OpenCard>
  );
}

const native = (op: NativeOp): HelperStep => ({ kind: "native", op });
const WHY = "You chose this on My PC, Apps and setup.";

/** Which card is open on the tab, by a key of its own. */
function useOpen() {
  const [open, setOpen] = useState<{ key: string; step: HelperStep; rigBuilt?: { title: string } } | null>(null);
  const toggle = (key: string, step: HelperStep, rigBuilt?: { title: string }) => setOpen(open?.key === key ? null : { key, step, ...(rigBuilt ? { rigBuilt } : {}) });
  return { open, toggle, close: () => setOpen(null) };
}

// ----- App updates -----

function AppUpdates({ from, read, can }: { from: Read<AppUpdatesReply>; read: AppUpdatesRead | null; can: boolean }) {
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [all, setAll] = useKept("apps.all", false);
  const { open, toggle, close } = useOpen();
  const apps = read?.apps ?? [];
  const ready = apps.filter(canUpdate);
  // The names on the progress list stay those of the list the card was made from.
  const names = useRef<AppUpdate[]>([]);
  if (apps.length && !open) names.current = apps;
  const chosen = picked ?? new Set(ready.map((a) => a.id));
  const ticked = ready.filter((a) => chosen.has(a.id)).slice(0, MAX_APP_UPDATES);
  const shownApps = all ? apps : apps.slice(0, 8);
  const tick = (id: string) => setPicked(new Set(chosen.has(id) ? [...chosen].filter((x) => x !== id) : [...chosen, id]));
  const op = appUpdateOp(ticked);
  return (
    <section className="ap-sec" id="ap-updates" aria-labelledby="ap-updates-h">
      <div className="ap-sec-top">
        <h2 id="ap-updates-h" className="mt-h">App updates</h2>
        {read && <span className={apps.length ? "chip warn" : "chip ok"}>{apps.length ? `${apps.length} with updates` : "Up to date"}</span>}
        {read && <CheckAgain read={from} className="f-link ap-again" onPress={() => { setPicked(null); close(); }} />}
      </div>
      <p className="muted ap-sec-sub">From winget, Windows' App Installer. Each update runs the app's own installer.</p>
      {from.state === "reading" && (
        <>
          <Loading className="ap-reading">Asking winget which apps have newer versions…</Loading>
          {/* Room for the list, so what's under it doesn't move once winget has answered. */}
          <div className="ap-room" aria-hidden="true" />
        </>
      )}
      <ReadFailed read={from} what="the app updates" said />
      {from.state === "read" && from.value.kind === "unsupported" && <p className="muted">Update Rig to see app updates here. Settings, Updates has the newest version.</p>}
      {read && apps.length === 0 && <p className="ap-line">{APP_UPDATE_WORDS.none}</p>}
      {apps.length > 0 && (
        <>
          <ul className="ap-apps" aria-label="Apps with updates">
            {shownApps.map((a) => <AppRow key={a.id} a={a} can={can} checked={chosen.has(a.id)} onTick={() => tick(a.id)} />)}
          </ul>
          <div className="ap-acts">
            {apps.length > 8 && <button type="button" className="f-link" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${apps.length}`}</button>}
            {can && ready.length > 1 && <button type="button" className="f-link" onClick={() => setPicked(new Set(ticked.length === ready.length ? [] : ready.map((a) => a.id)))}>{ticked.length === ready.length ? "Untick all" : "Tick all"}</button>}
            {can && ready.length > 0 && (
              <OpenButton id="ap-updates-card" className="btn primary sm" disabled={ticked.length === 0} open={!!open} onToggle={() => toggle("update", native(op))}>
                {ticked.length === 0 ? "Tick an app to update" : ticked.length === ready.length && ticked.length > 1 ? `Update all ${ticked.length}…` : `${APP_UPDATE_WORDS.ask(ticked.length)}…`}
              </OpenButton>
            )}
          </div>
          {read?.skipped?.length ? <p className="faint ap-note">winget also lists {read.skipped.join(", ")}, without a version Rig can read, so update {read.skipped.length === 1 ? "it" : "them"} from the app itself.</p> : null}
        </>
      )}
      {open && can && (
        <OpCard id="ap-updates-card" step={open.step} why={WHY} onClose={close} onDone={() => { setPicked(null); from.again(); }}
          working={(since, p) => <Updating op={(open.step as { op: ReturnType<typeof appUpdateOp> }).op} apps={names.current} since={since} progress={p} />} />
      )}
      {!can && apps.length > 0 && <p className="faint ap-note">Updating works from the Rig app on this PC.</p>}
    </section>
  );
}

function AppRow({ a, can, checked, onTick }: { a: AppUpdate; can: boolean; checked: boolean; onTick: () => void }) {
  const no = whyNotUpdate(a);
  const jump = jumpOf(a.version, a.available);
  return (
    <li className="ap-app" data-off={no ? true : undefined}>
      {can && !no ? <input type="checkbox" className="ap-tick" checked={checked} onChange={onTick} aria-label={`Update ${a.name}`} /> : <span className="ap-tick-gap" aria-hidden="true" />}
      <span className="ap-app-main">
        <span className="ap-app-name">{a.name}</span>
        <span className="ap-app-id">{a.id}{a.source === "msstore" ? " · Microsoft Store" : ""}</span>
      </span>
      {no ? <span className="ap-app-no">{no}</span> : (
        <span className="ap-ver" aria-label={`${a.version} to ${a.available}`}>
          <span className="ap-ver-now">{a.version}</span>
          <span className="ap-ver-arrow" aria-hidden="true">→</span>
          <span className="ap-ver-new">{a.available}</span>
          {jump === "major" && <span className="ap-jump">Major</span>}
        </span>
      )}
    </li>
  );
}

/** While the apps update: a bar, and each app's line waiting, updating or done, from how many the helper has finished. */
function Updating({ op, apps, since, progress }: { op: ReturnType<typeof appUpdateOp>; apps: AppUpdate[]; since: number; progress: StepProgress | null }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const total = op.apps.length;
  const done = Math.min(total, progress?.done ?? 0);
  const name = (id: string) => apps.find((a) => a.id === id)?.name ?? id;
  const sec = Math.floor((now - since) / 1000);
  return (
    <div className="ap-working" role="status" aria-live="polite">
      <div className="ap-working-bar" aria-hidden="true"><i style={{ width: `${Math.max(4, (done / total) * 100)}%` }} /></div>
      <p className="ap-line"><b>{done >= total ? "Reading the apps back…" : `Updating ${name(op.apps[done].id)}, ${done + 1} of ${total}`}</b> <span className="faint">{sec < 60 ? `${sec} s so far` : `${Math.floor(sec / 60)} min so far`}. Keep Rig open; you can keep working.</span></p>
      <ol className="ap-going" aria-label="Apps being updated">
        {op.apps.map((a, i) => (
          <li key={a.id} data-state={i < done ? "done" : i === done ? "now" : "wait"}>
            <i className="ap-going-dot" aria-hidden="true" />
            <span>{name(a.id)}</span>
            <span className="faint">{i < done ? "done" : i === done ? "updating" : "waiting"}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

// ----- Windows features -----

const stateTone = (s: FeatureState) => (s === "on" ? "ok" : featureRestarts(s) ? "warn" : "quiet");

const RESTART: Command = RESTART_COMMAND;

function Features({ read, can }: { read: DevSetupRead | null; can: boolean }) {
  const { open, toggle, close } = useOpen();
  const feats = read?.features;
  const restart = feats?.filter((f) => featureRestarts(f.state)) ?? [];
  const virtOff = read?.virtualization === false;
  return (
    <section className="ap-sec" id="ap-features" aria-labelledby="ap-features-h">
      <div className="ap-sec-top">
        <h2 id="ap-features-h" className="mt-h">Windows features</h2>
        {feats && <span className="chip quiet">{feats.filter((f) => f.state === "on").length} of {FEATURE_IDS.length} on</span>}
      </div>
      <p className="muted ap-sec-sub">The same switches as Turn Windows features on or off.</p>
      {!read && <Loading className="ap-reading">Reading Windows features…</Loading>}
      {read && !feats && <p className="muted">Rig needs its admin rights to read Windows features. Restart Rig and choose Yes when Windows asks.</p>}
      {restart.length > 0 && (
        <div className="ap-restart" role="status">
          <span><b>Restart to finish</b> {restart.map((f) => `${FEATURES[f.id].name} ${f.state === "onAfterRestart" ? "on" : "off"}`).join(", ")}. Rig never restarts your PC by itself.</span>
          {can && <OpenButton id="ap-features-card" open={open?.key === "restart"} onToggle={() => toggle("restart", { kind: "command", cmd: RESTART }, { title: "Restart this PC" })}>Restart now…</OpenButton>}
        </div>
      )}
      {open?.key === "restart" && can && <OpCard id="ap-features-card" step={open.step} rigBuilt={open.rigBuilt} why={WHY} onClose={close} onDone={close} />}
      {feats && (
        <ul className="ap-feats" aria-label="Windows features">
          {FEATURE_IDS.map((id) => {
            const f = feats.find((x) => x.id === id);
            const state = f?.state ?? "absent";
            const info = FEATURES[id];
            const on = state === "on" || state === "onAfterRestart";
            const key = `feature:${id}`;
            return (
              <li key={id} className="ap-feat" data-state={state}>
                <div className="ap-feat-top">
                  <b className="ap-feat-name">{info.name}</b>
                  <span className={`chip ${stateTone(state)}`}>{FEATURE_STATE_WORDS[state]}</span>
                </div>
                <p className="ap-feat-does">{info.does}</p>
                {info.caution && !on && <p className="ap-feat-note">{info.caution}</p>}
                {info.virtualization && virtOff && !on && <p className="ap-feat-note is-look">Needs virtualization, which is off in the BIOS. The BIOS tab shows where it is.</p>}
                {can && state !== "absent" && (
                  <OpenButton id="ap-features-card" className="btn sm ap-feat-btn" open={open?.key === key} onToggle={() => toggle(key, native({ name: "windowsFeature", feature: id as FeatureId, on: !on }))}>{on ? "Turn off…" : "Turn on…"}</OpenButton>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {open?.key.startsWith("feature:") && can && <OpCard key={open.key} id="ap-features-card" step={open.step} why={WHY} onClose={close} onDone={() => undefined} />}
    </section>
  );
}

// ----- Linux (WSL) -----

function Wsl({ read, can }: { read: DevSetupRead | null; can: boolean }) {
  const { open, toggle, close } = useOpen();
  const [pick, setPick] = useState("");
  const w = read?.wsl;
  if (!read) return null;
  const featOn = (id: FeatureId) => { const s = read.features?.find((f) => f.id === id)?.state; return s === "on" ? "on" : s === "onAfterRestart" ? "restart" : "off"; };
  const offered = (w?.online ?? []).filter((o) => !w?.distros.some((d) => d.name.toLowerCase() === o.name.toLowerCase()));
  const chosen = pick && offered.some((o) => o.name === pick) ? pick : offered.find((o) => /^Ubuntu-\d/.test(o.name))?.name ?? offered[0]?.name ?? "";
  const card = (key: string) => open?.key === key && can && <OpCard key={key} id="ap-wsl-card" step={open.step} why={WHY} onClose={close} onDone={() => undefined} />;
  return (
    <section className="ap-sec" id="ap-wsl" aria-labelledby="ap-wsl-h">
      <div className="ap-sec-top">
        <h2 id="ap-wsl-h" className="mt-h">Linux (WSL)</h2>
        {w && <span className={w.installed ? "chip ok" : "chip quiet"}>{w.installed ? `WSL ${w.version ?? ""}`.trim() : "Not installed"}</span>}
      </div>
      <p className="muted ap-sec-sub">Linux tools and apps inside Windows. Rig never runs a command inside Linux; it installs, updates and removes.</p>
      {w && !w.installed && (
        <ol className="ap-plan" aria-label="Set up WSL">
          <PlanStep state={read.virtualization === false ? "todo" : read.virtualization ? "done" : "unknown"} text="Virtualization on in the BIOS" note={read.virtualization === false ? "Off now: the BIOS tab shows where it is." : read.virtualization ? "On" : "Windows doesn't say"} />
          <PlanStep state={featOn("wsl") === "on" && featOn("vmp") === "on" ? "done" : featOn("wsl") !== "off" && featOn("vmp") !== "off" ? "now" : "todo"} text="Windows Subsystem for Linux and Virtual Machine Platform on" note="Turn both on under Windows features above." />
          <PlanStep state={featOn("wsl") === "restart" || featOn("vmp") === "restart" ? "now" : featOn("wsl") === "on" && featOn("vmp") === "on" ? "done" : "todo"} text="Restart" note="Windows finishes turning them on." />
          <PlanStep state="todo" text="Add a Linux" note="Ubuntu, Debian and others from Microsoft's own list, here." />
        </ol>
      )}
      {w?.installed && (
        <>
          {w.distros.length === 0 ? <p className="ap-line">No Linux installed yet.</p> : (
            <ul className="ap-distros" aria-label="Linux distributions">
              {w.distros.map((d) => {
                const running = /^running$/i.test(d.state);
                return (
                  <li key={d.name} className="ap-distro">
                    <i className={`ap-dot is-${running ? "ok" : "quiet"}`} aria-hidden="true" />
                    <span className="ap-distro-main">
                      <b>{d.name}</b>{d.default && <span className="ap-default">★ Default</span>}
                      <span className="faint"> · {d.state} · WSL {d.version}</span>
                    </span>
                    {can && (
                      <span className="ap-distro-acts">
                        {(!d.default || open?.key === `default:${d.name}`) && <OpenButton id="ap-wsl-card" open={open?.key === `default:${d.name}`} onToggle={() => toggle(`default:${d.name}`, native({ name: "wsl", action: "setDefault", distro: d.name }))}>Make default…</OpenButton>}
                        <OpenButton id="ap-wsl-card" className="btn ghost sm" open={open?.key === `remove:${d.name}`} label={`Remove ${d.name}`} onToggle={() => toggle(`remove:${d.name}`, native({ name: "wsl", action: "unregister", distro: d.name }))}>Remove…</OpenButton>
                      </span>
                    )}
                    {card(`default:${d.name}`)}
                    {card(`remove:${d.name}`)}
                  </li>
                );
              })}
            </ul>
          )}
          {can && (
            <div className="ap-acts ap-wsl-acts">
              {offered.length > 0 && (
                <span className="ap-add">
                  <label className="faint" htmlFor="ap-distro">Add</label>
                  <select id="ap-distro" value={chosen} onChange={(e) => setPick(e.target.value)}>
                    {offered.map((o) => <option key={o.name} value={o.name}>{o.friendly}</option>)}
                  </select>
                  <OpenButton id="ap-wsl-card" disabled={!chosen} open={open?.key === "install"} onToggle={() => toggle("install", native({ name: "wsl", action: "install", distro: chosen }))}>Install…</OpenButton>
                </span>
              )}
              <OpenButton id="ap-wsl-card" className="btn ghost sm" open={open?.key === "update"} onToggle={() => toggle("update", native({ name: "wsl", action: "update" }))}>Update WSL…</OpenButton>
              {(w.distros.some((d) => /^running$/i.test(d.state)) || open?.key === "shutdown") && <OpenButton id="ap-wsl-card" className="btn ghost sm" open={open?.key === "shutdown"} onToggle={() => toggle("shutdown", native({ name: "wsl", action: "shutdown" }))}>Shut down…</OpenButton>}
            </div>
          )}
          {card("install")}
          {card("update")}
          {card("shutdown")}
        </>
      )}
    </section>
  );
}

function PlanStep({ state, text, note }: { state: "done" | "now" | "todo" | "unknown"; text: string; note: string }) {
  return (
    <li className="ap-plan-step" data-state={state}>
      <i className="ap-plan-dot" aria-hidden="true">{state === "done" ? "✓" : ""}</i>
      <span><b>{text}</b> <span className="faint">{note}</span></span>
    </li>
  );
}

// ----- PATH -----

function PathPart({ read, can }: { read: DevSetupRead | null; can: boolean }) {
  const { open, toggle, close } = useOpen();
  const [typed, setTyped] = useState("");
  const [pcOpen, setPcOpen] = useState(false);
  const p = read?.path;
  if (!read) return null;
  const folder = plainFolder(typed);
  const dup = folder ? inPath(p, folder) : null;
  const problem = !typed.trim() ? null : !folder ? "Write the folder's full path, like C:\\Tools\\bin, with no ; or %." : dup ? `It's already in ${dup === "user" ? "your" : "the PC's"} PATH.` : null;
  return (
    <section className="ap-sec" id="ap-path" aria-labelledby="ap-path-h">
      <div className="ap-sec-top">
        <h2 id="ap-path-h" className="mt-h">Your PATH</h2>
        {p && <span className={missingPath(p).length ? "chip warn" : "chip quiet"}>{p.user.length} folder{p.user.length === 1 ? "" : "s"}{missingPath(p).length ? `, ${missingPath(p).length} not there` : ""}</span>}
      </div>
      <p className="muted ap-sec-sub">Where Windows looks for a program you run by name. The PC's folders come first, then yours, in this order.</p>
      {p && (
        <>
          <ol className="ap-path-list" aria-label="Your PATH">
            {p.user.map((e, i) => (
              <li key={`${i}:${e.folder}`} data-missing={!e.exists || undefined}>
                <span className="ap-path-n">{p.machine.length + i + 1}</span>
                <span className="ap-path-folder">{e.folder}</span>
                {!e.exists && <span className="chip warn">Not there</span>}
              </li>
            ))}
          </ol>
          <button type="button" className="f-link ap-pc-path" aria-expanded={pcOpen} onClick={() => setPcOpen(!pcOpen)}>{pcOpen ? "Hide the PC's PATH" : `The PC's PATH, searched first: ${p.machine.length} folders`}</button>
          {pcOpen && (
            <ol className="ap-path-list is-pc" aria-label="The PC's PATH">
              {p.machine.map((e, i) => <li key={`${i}:${e.folder}`}><span className="ap-path-n">{i + 1}</span><span className="ap-path-folder">{e.folder}</span>{!e.exists && <span className="chip quiet">Not there</span>}</li>)}
            </ol>
          )}
          {can && (
            <form className="ap-path-add" onSubmit={(e) => { e.preventDefault(); if (folder && !dup) toggle(`path:${folder}`, native({ name: "userPath", folder })); }}>
              <label htmlFor="ap-path-in" className="ap-path-label">Add a folder to the end</label>
              <input id="ap-path-in" className="input" value={typed} placeholder="C:\Tools\bin" spellCheck={false} aria-invalid={!!problem} aria-describedby="ap-path-why" onChange={(e) => { setTyped(e.target.value); close(); }} />
              <OpenButton id="ap-path-card" type="submit" disabled={!folder || !!dup} open={!!open}>Add to PATH…</OpenButton>
              <span id="ap-path-why" className={problem ? "ap-why is-look" : "ap-why faint"}>{problem ?? "Only ever at the end of your own PATH, so no program you have now changes."}</span>
            </form>
          )}
          {open && can && <OpCard key={open.key} id="ap-path-card" step={open.step} why={WHY} onClose={close} onDone={() => setTyped("")} />}
        </>
      )}
    </section>
  );
}

// ----- Access denied -----

function FolderAccess({ can }: { can: boolean }) {
  const { open, toggle, close } = useOpen();
  const [typed, setTyped] = useState("");
  const folder = plainFolder(typed);
  const no = folder ? folderRefusal(folder) : null;
  const problem = !typed.trim() ? null : !folder ? "Write the folder's full path, like D:\\Photos." : no ? `${no}.` : null;
  if (!can) return null;
  return (
    <section className="ap-sec" id="ap-access" aria-labelledby="ap-access-h">
      <div className="ap-sec-top"><h2 id="ap-access-h" className="mt-h">"Access denied" on a folder?</h2></div>
      <p className="muted ap-sec-sub">A drive from an old PC keeps the old Windows' accounts, so yours can't open it. Rig reads who owns the folder and gives your own account access, and nobody else.</p>
      <form className="ap-path-add" onSubmit={(e) => { e.preventDefault(); if (folder && !no) toggle(`access:${folder}`, native({ name: "folderAccess", path: folder })); }}>
        <label htmlFor="ap-access-in" className="ap-path-label">Folder</label>
        <input id="ap-access-in" className="input" value={typed} placeholder="D:\Photos" spellCheck={false} aria-invalid={!!problem} aria-describedby="ap-access-why" onChange={(e) => { setTyped(e.target.value); close(); }} />
        <OpenButton id="ap-access-card" type="submit" disabled={!folder || !!no} open={!!open}>Check it…</OpenButton>
        <span id="ap-access-why" className={problem ? "ap-why is-look" : "ap-why faint"}>{problem ?? "Never Windows, Program Files or another account's folders."}</span>
      </form>
      {open && <OpCard key={open.key} id="ap-access-card" step={open.step} why={WHY} onClose={close} onDone={() => undefined} />}
    </section>
  );
}
