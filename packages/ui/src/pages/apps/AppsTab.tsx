// My PC, Apps and setup: what a Claude Code session on Windows does for apps and developer setup, on Rig's cards.
//
//   App updates        the tab's headline and its one card: every app winget lists with a newer version, a tick each, now →
//                      newest, and Update N apps on one red card with one typed word. A big jump starts unticked. While it
//                      runs, each app's own line says waiting, updating or done.
// and under it four tiles, each opening its sheet (openDetail("apps", id)):
//   wsl       the Linux distributions installed, the default one, add one from Microsoft's list, update or shut down WSL,
//             and remove one (red: its files go). With no WSL yet, the steps to set it up, each with its state.
//   features  WSL, Virtual Machine Platform, Hyper-V, Windows Sandbox and .NET 3.5, each with Turn on or Turn off on an
//             amber card with Undo. A change that needs a restart also says so on the tab, with Restart now.
//   path      your own folders in order with whether each is there, the PC's (searched first), and Add a folder to the
//             end, on a green card with Undo.
//   access    a folder you can't open: Rig reads its owner and your access, and gives your account Full control on an
//             amber card, with Undo that puts the permissions back exactly.
// Every change reads first and runs only once approved, through the helper's native ops (packages/core/src/appUpdates.ts
// and devSetup.ts). Only the Rig app on the PC itself shows the buttons.

import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import {
  APP_UPDATE_WORDS, appUpdateOp, bigJump, canUpdate, FEATURES, FEATURE_IDS, FEATURE_STATE_WORDS, featureRestarts, inPath, MAX_APP_UPDATES, missingPath, plainFolder,
  folderRefusal, RESTART_COMMAND, stepsTitle, whyNotUpdate,
  type AppUpdate, type AppUpdatesRead, type AppUpdatesReply, type Command, type DevSetupRead, type DevSetupReply, type FeatureId, type HelperStep, type NativeOp, type PreviewReply, type StepOutcome, type StepProgress,
} from "@rig/core";
import { StepCard } from "../../components/change";
import { CheckAgain, keepAppNames, ReadFailed, readValue, useHoldBack, useRead, type Read } from "../../reads";
import { useActions, useAppSelector, useMachineWord } from "../../state";
import { useHere } from "../logs/Recorder";
import { useKept } from "../../nav";
import { OpenButton, OpenCard } from "../../components/InPlace";
import { DetailSheet, useDetail } from "../../components/DetailSheet";
import { PageSection, PageTiles, type PageTile } from "../../components/PageList";

const POLL_MS = 700;

/** The apps with updates. winget takes a while, so only this tab's own updates read them again, not every change. */
function useApps(): Read<AppUpdatesReply> {
  const { client } = useActions();
  return useRead<AppUpdatesReply>("appUpdates", client.appUpdates && (async (id) => {
    const r = await client.appUpdates!(id);
    if (r.kind === "failed") throw new Error(r.message);
    if (r.kind === "done") keepAppNames(client, r.read.apps);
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
  const [open, setOpen] = useDetail("apps");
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
        {!hold && <More said dev={dev} read={null} can={can} onOpen={setOpen} />}
        {open === "access" && <DevSheet id="access" read={null} can={can} onClose={() => setOpen(null)} />}
      </div>
    );
  }
  const appRead = appReply?.kind === "done" ? appReply.read : null;
  const devRead = devReply?.kind === "done" ? devReply.read : null;
  return (
    <div className="mt apps">
      <AppUpdates from={apps} read={appRead} can={can} />
      {devRead && <RestartToFinish read={devRead} can={can} />}
      <More dev={dev} read={devRead} can={can} onOpen={setOpen} />
      {devReply?.kind === "unsupported" ? <p className="muted ap-line">Update Rig to see WSL, Windows features and your PATH. Settings, Updates has the newest version.</p>
        : null}
      {isDev(open) && <DevSheet key={open} id={open} read={devRead} can={can} onClose={() => setOpen(null)} />}
    </div>
  );
});

// ----- The tiles and their sheets -----

const DEV = { wsl: "Linux (WSL)", features: "Windows features", path: "Your PATH", access: "\"Access denied\" on a folder" } as const;
type DevId = keyof typeof DEV;
const isDev = (id: string | null): id is DevId => !!id && Object.hasOwn(DEV, id);

function More({ said, dev, read, can, onOpen }: { /** That it couldn't be read is said over it already. */ said?: boolean; dev: Read<DevSetupReply>; read: DevSetupRead | null; can: boolean; onOpen: (id: DevId) => void }) {
  const none = dev.state === "reading" ? "Reading…" : "Not read";
  const on = read?.features?.filter((f) => f.state === "on" || f.state === "onAfterRestart").length ?? 0;
  const restart = read?.features?.some((f) => featureRestarts(f.state)) ?? false;
  const missing = missingPath(read?.path).length, folders = read?.path?.user.length ?? 0, linux = read?.wsl?.distros.length ?? 0;
  const tile = (id: DevId, value: string, look?: boolean): PageTile => ({ id, label: DEV[id], value, look, onOpen: () => onOpen(id) });
  return (
    <PageSection id="ap-more" title="For setting up Windows">
      <PageTiles label="For setting up Windows" tiles={[
        tile("wsl", !read?.wsl ? none : !read.wsl.installed ? "Not installed" : linux ? `${linux} installed` : "On, with no Linux yet"),
        tile("features", !read?.features ? none : restart ? "Restart to finish" : `${on} of ${FEATURE_IDS.length} on`, restart),
        tile("path", !read?.path ? none : `${folders} folder${folders === 1 ? "" : "s"}${missing ? `, ${missing} not there` : ""}`),
        ...(can ? [tile("access", "Get back into it")] : []),
      ]} />
      {!said && <ReadFailed read={dev} what="WSL, Windows features and your PATH" className="ap-dev-failed" />}
    </PageSection>
  );
}

const DEV_LINE: Record<DevId, string> = {
  wsl: "Linux tools and apps inside Windows. Rig installs, updates and removes them, and never runs a command inside.",
  features: "The same switches as Windows' own Turn Windows features on or off.",
  path: "Where Windows looks for a program you run by its name.",
  access: "A drive from an old PC keeps the old Windows' accounts, so yours can't open it. Rig gives your account access, and nobody else.",
};

function DevSheet({ id, read, can, onClose }: { id: DevId; read: DevSetupRead | null; can: boolean; onClose: () => void }) {
  return (
    <DetailSheet title={DEV[id]} line={DEV_LINE[id]} onClose={onClose}>
      <div className="ap-sheet">
        {id === "access" ? can && <FolderAccess />
          : !read ? <p className="muted ap-line">Rig hasn't read this yet.</p>
            : id === "wsl" ? <Wsl read={read} can={can} /> : id === "features" ? <Features read={read} can={can} /> : <PathPart read={read} can={can} />}
      </div>
    </DetailSheet>
  );
}

/** A feature that waits for a restart: said on the tab, as it's something to do. */
function RestartToFinish({ read, can }: { read: DevSetupRead; can: boolean }) {
  const { open, toggle, close } = useOpen();
  const restart = read.features?.filter((f) => featureRestarts(f.state)) ?? [];
  if (!restart.length && !open) return null;
  return (
    <section className="ap-restart" aria-label="Restart to finish">
      {restart.length > 0 && (
        <div className="ap-restart-row" role="status">
          <span className="lr-what"><b>Restart to finish</b><span>{restart.map((f) => `${FEATURES[f.id].name} turns ${f.state === "onAfterRestart" ? "on" : "off"}`).join(", ")}. Rig never restarts your PC by itself.</span></span>
          {can && <OpenButton id="ap-restart-card" open={!!open} onToggle={() => toggle("restart", { kind: "command", cmd: RESTART }, { title: "Restart this PC" })}>Restart now…</OpenButton>}
        </div>
      )}
      {open && can && <OpCard id="ap-restart-card" step={open.step} rigBuilt={open.rigBuilt} why={WHY} onClose={close} onDone={close} />}
    </section>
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
const WHY = "You chose this on Windows, Apps and setup.";

/** Which card is open on the tab, by a key of its own. */
function useOpen() {
  const [open, setOpen] = useState<{ key: string; step: HelperStep; rigBuilt?: { title: string } } | null>(null);
  const toggle = (key: string, step: HelperStep, rigBuilt?: { title: string }) => setOpen(open?.key === key ? null : { key, step, ...(rigBuilt ? { rigBuilt } : {}) });
  return { open, toggle, close: () => setOpen(null) };
}

// ----- App updates -----

/** How many apps show before "Show all". */
const FIRST = 6;

function AppUpdates({ from, read, can }: { from: Read<AppUpdatesReply>; read: AppUpdatesRead | null; can: boolean }) {
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [all, setAll] = useKept("apps.all", false);
  const { open, toggle, close } = useOpen();
  const apps = read?.apps ?? [];
  const ready = apps.filter(canUpdate);
  // The names on the progress list stay those of the list the card was made from.
  const names = useRef<AppUpdate[]>([]);
  if (apps.length && !open) names.current = apps;
  const big = ready.filter(bigJump);
  // A big jump can change how an app works, so it waits for the person's own tick.
  const chosen = picked ?? new Set(ready.filter((a) => !bigJump(a)).map((a) => a.id));
  const ticked = ready.filter((a) => chosen.has(a.id)).slice(0, MAX_APP_UPDATES);
  const shownApps = all ? apps : apps.slice(0, FIRST);
  const tick = (id: string) => setPicked(new Set(chosen.has(id) ? [...chosen].filter((x) => x !== id) : [...chosen, id]));
  const op = appUpdateOp(ticked);
  // Drawn while winget was still answering: the list keeps the room it held, so what's under it stays where it was.
  const waited = useRef(false);
  if (from.state === "reading") waited.current = true;
  const others = apps.length - ready.length;
  return (
    <section className="ap-updates" data-waited={waited.current || undefined} aria-labelledby="ap-updates-h">
      <div className="lr-top">
        <h2 id="ap-updates-h" className="mt-h">{from.state === "reading" ? "Checking your apps for updates…" : from.state === "failed" ? "Rig couldn't check your apps for updates" : !read ? "App updates" : ready.length ? `${ready.length} app${ready.length === 1 ? "" : "s"} to update` : others ? "Nothing Rig can update" : "Your apps are up to date"}</h2>
        {read && <CheckAgain read={from} onPress={() => { setPicked(null); close(); }} />}
      </div>
      {(from.state === "reading" || big.length > 0) && <p className="lr-line" role={from.state === "reading" ? "status" : undefined}>{big.length > 0 ? `${big.length === 1 ? "1 is a big jump, so it isn't" : `${big.length} are big jumps, so they aren't`} ticked. The app may look or work differently after.` : "Windows' App Installer is asking each app's maker. It can take a minute."}</p>}
      {from.state === "reading" && <div className="ap-list ap-room" aria-hidden="true">{Array.from({ length: FIRST }, (_, i) => <i key={i}><span /></i>)}</div>}
      <ReadFailed read={from} what="the app updates" said />
      {from.state === "read" && from.value.kind === "unsupported" && <p className="muted ap-line">Update Rig to see app updates here. Settings, Updates has the newest version.</p>}
      {apps.length > 0 && (
        <div className="ap-list">
          <ul className="ap-apps" aria-label="Apps with updates">
            {shownApps.map((a) => <AppRow key={a.id} a={a} can={can} checked={chosen.has(a.id)} onTick={() => tick(a.id)} />)}
          </ul>
          <div className="ap-acts">
            {apps.length > FIRST && <button type="button" className="f-link" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${apps.length - FIRST} more`}</button>}
            {can && ready.length > 1 && <button type="button" className="f-link" onClick={() => setPicked(new Set(ticked.length === ready.length ? [] : ready.map((a) => a.id)))}>{ticked.length === ready.length ? "Untick all" : "Tick all"}</button>}
            {can && ready.length > 0 && (
              <OpenButton id="ap-updates-card" className="btn primary sm" disabled={ticked.length === 0} open={!!open} onToggle={() => toggle("update", native(op))}>
                {ticked.length === 0 ? "Tick an app to update" : ticked.length === ready.length && ticked.length > 1 ? `Update all ${ticked.length}…` : `${APP_UPDATE_WORDS.ask(ticked.length)}…`}
              </OpenButton>
            )}
          </div>
          {read?.skipped?.length ? <p className="faint ap-note">Windows also lists {read.skipped.join(", ")}, without a version Rig can read, so update {read.skipped.length === 1 ? "it" : "them"} from the app itself.</p> : null}
        </div>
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
  return (
    <li className="ap-app" title={a.id} data-off={no ? true : undefined}>
      {can && !no ? <input type="checkbox" className="ap-tick" checked={checked} onChange={onTick} aria-label={`Update ${a.name}`} /> : <span className="ap-tick-gap" aria-hidden="true" />}
      <span className="ap-app-main">
        <span className="ap-app-name">{a.name}</span>
        {a.source === "msstore" && <span className="ap-app-id">Microsoft Store</span>}
      </span>
      {no ? <span className="ap-app-no">{no}</span> : (
        <span className="ap-ver" aria-label={`${a.version} to ${a.available}`}>
          <span className="ap-ver-now">{a.version}</span>
          <span className="ap-ver-arrow" aria-hidden="true">→</span>
          <span className="ap-ver-new">{a.available}</span>
          {bigJump(a) && <span className="ap-jump">Big jump</span>}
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

const RESTART: Command = RESTART_COMMAND;

function Features({ read, can }: { read: DevSetupRead; can: boolean }) {
  const { open, toggle, close } = useOpen();
  const feats = read.features;
  const virtOff = read.virtualization === false;
  return (
    <>
      {!feats && <p className="muted ap-line">Rig needs its admin rights to read Windows features. Restart Rig and choose Yes when Windows asks.</p>}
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
                <span className="lr-what">
                  <b>{info.name}</b>
                  <span>{info.does}{info.caution && !on ? ` ${info.caution}` : ""}</span>
                  {info.virtualization && virtOff && !on && <span className="ap-feat-note">Needs virtualization, which is off in the BIOS. The BIOS tab shows where it is.</span>}
                </span>
                <span className={on ? "ap-feat-state" : "ap-feat-state is-quiet"}>{FEATURE_STATE_WORDS[state]}</span>
                {can && state !== "absent" && (
                  <OpenButton id="ap-features-card" label={`${on ? "Turn off" : "Turn on"} ${info.name}`} open={open?.key === key} onToggle={() => toggle(key, native({ name: "windowsFeature", feature: id as FeatureId, on: !on }))}>{on ? "Turn off…" : "Turn on…"}</OpenButton>
                )}
                {open?.key === key && can && <OpCard key={open.key} id="ap-features-card" step={open.step} why={WHY} onClose={close} onDone={() => undefined} />}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

// ----- Linux (WSL) -----

function Wsl({ read, can }: { read: DevSetupRead; can: boolean }) {
  const { open, toggle, close } = useOpen();
  const [pick, setPick] = useState("");
  const w = read.wsl;
  const featOn = (id: FeatureId) => { const s = read.features?.find((f) => f.id === id)?.state; return s === "on" ? "on" : s === "onAfterRestart" ? "restart" : "off"; };
  const offered = (w?.online ?? []).filter((o) => !w?.distros.some((d) => d.name.toLowerCase() === o.name.toLowerCase()));
  const chosen = pick && offered.some((o) => o.name === pick) ? pick : offered.find((o) => /^Ubuntu-\d/.test(o.name))?.name ?? offered[0]?.name ?? "";
  const card = (key: string) => open?.key === key && can && <OpCard key={key} id="ap-wsl-card" step={open.step} why={WHY} onClose={close} onDone={() => undefined} />;
  return (
    <>
      {w && !w.installed && (
        <ol className="ap-plan" aria-label="Set up WSL">
          <PlanStep state={read.virtualization === false ? "todo" : read.virtualization ? "done" : "unknown"} text="Virtualization on in the BIOS" note={read.virtualization === false ? "Off now: the BIOS tab shows where it is." : read.virtualization ? "On" : "Windows doesn't say"} />
          <PlanStep state={featOn("wsl") === "on" && featOn("vmp") === "on" ? "done" : featOn("wsl") !== "off" && featOn("vmp") !== "off" ? "now" : "todo"} text="Windows Subsystem for Linux and Virtual Machine Platform on" note="Turn both on under Windows features." />
          <PlanStep state={featOn("wsl") === "restart" || featOn("vmp") === "restart" ? "now" : featOn("wsl") === "on" && featOn("vmp") === "on" ? "done" : "todo"} text="Restart" note="Windows finishes turning them on." />
          <PlanStep state="todo" text="Add a Linux" note="Ubuntu, Debian and others from Microsoft's own list, here." />
        </ol>
      )}
      {w?.installed && (
        <>
          {w.distros.length === 0 ? <p className="ap-line">No Linux installed yet.</p> : (
            <ul className="ap-distros" aria-label="Linux distributions">
              {w.distros.map((d) => {
                return (
                  <li key={d.name} className="ap-distro">
                    <span className="lr-what">
                      <b>{d.name}</b><span>{d.default ? "The default. " : ""}{d.state}, WSL {d.version}</span>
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
      {!w && <p className="muted ap-line">Rig couldn't read WSL this time.</p>}
    </>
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

function PathPart({ read, can }: { read: DevSetupRead; can: boolean }) {
  const { open, toggle, close } = useOpen();
  const [typed, setTyped] = useState("");
  const [pcOpen, setPcOpen] = useState(false);
  const p = read.path;
  const folder = plainFolder(typed);
  const dup = folder ? inPath(p, folder) : null;
  const problem = !typed.trim() ? null : !folder ? "Write the folder's full path, like C:\\Tools\\bin, with no ; or %." : dup ? `It's already in ${dup === "user" ? "your" : "the PC's"} PATH.` : null;
  return (
    <>
      {p && (
        <>
          <ol className="ap-path-list" aria-label="Your PATH">
            {p.user.map((e, i) => (
              <li key={`${i}:${e.folder}`} data-missing={!e.exists || undefined}>
                <span className="ap-path-n">{i + 1}</span>
                <span className="ap-path-folder">{e.folder}</span>
                {!e.exists && <span className="ap-path-no">Not there</span>}
              </li>
            ))}
          </ol>
          <button type="button" className="f-link ap-pc-path" aria-expanded={pcOpen} onClick={() => setPcOpen(!pcOpen)}>{pcOpen ? "Hide the PC's own folders" : `Show the PC's own ${p.machine.length} folders, searched before yours`}</button>
          {pcOpen && (
            <ol className="ap-path-list is-pc" aria-label="The PC's PATH">
              {p.machine.map((e, i) => <li key={`${i}:${e.folder}`}><span className="ap-path-n">{i + 1}</span><span className="ap-path-folder">{e.folder}</span>{!e.exists && <span className="ap-path-no">Not there</span>}</li>)}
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
      {!p && <p className="muted ap-line">Rig couldn't read your PATH this time.</p>}
    </>
  );
}

// ----- Access denied -----

function FolderAccess() {
  const { open, toggle, close } = useOpen();
  const [typed, setTyped] = useState("");
  const folder = plainFolder(typed);
  const no = folder ? folderRefusal(folder) : null;
  const problem = !typed.trim() ? null : !folder ? "Write the folder's full path, like D:\\Photos." : no ? `${no}.` : null;
  return (
    <>
      <form className="ap-path-add" onSubmit={(e) => { e.preventDefault(); if (folder && !no) toggle(`access:${folder}`, native({ name: "folderAccess", path: folder })); }}>
        <label htmlFor="ap-access-in" className="ap-path-label">Folder</label>
        <input id="ap-access-in" className="input" value={typed} placeholder="D:\Photos" spellCheck={false} aria-invalid={!!problem} aria-describedby="ap-access-why" onChange={(e) => { setTyped(e.target.value); close(); }} />
        <OpenButton id="ap-access-card" type="submit" disabled={!folder || !!no} open={!!open}>Check it…</OpenButton>
        <span id="ap-access-why" className={problem ? "ap-why is-look" : "ap-why faint"}>{problem ?? "Never Windows, Program Files or another account's folders."}</span>
      </form>
      {open && <OpCard key={open.key} id="ap-access-card" step={open.step} why={WHY} onClose={close} onDone={() => undefined} />}
    </>
  );
}
