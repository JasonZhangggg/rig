// Every app that starts with Windows, with a switch each, in three groups: the ones Rig suggests turning off (drafted
// off when the list opens), the ones up to the person, and the ones best left on (folded). Flipping switches only
// drafts: the primary button opens the review sheet with those changes, and nothing on the PC changes until the person
// approves it there.
import { useEffect, useRef, useState } from "react";
import { bootLine, fixSteps, startupGuide, suggestedOff, type ActionCall, type StartupAppView } from "@rig/core";
import { useActions, useAppSelector, useMachineWord, useUI } from "../state";
import { Fold } from "./Fold";
import { Row, Rows } from "./Rows";
import { useModal } from "./modal";
import { handOn } from "../nav";

export const STARTUP_QUESTION = "Which of my startup apps can I safely turn off?";

/** Only there while it's open, so it isn't drawn again on every reading while it's closed. */
export function StartupApps() {
  const open = useUI().startupApps;
  const id = useAppSelector((c) => c.pc.id, Object.is);
  return open ? <OpenStartupApps key={id} /> : null;
}

/** The one grey line: what the app is, and whether Rig suggests it, or what will happen once approved. */
function metaFor(a: StartupAppView, on: boolean, word: string) {
  const g = startupGuide(a.name);
  const state = on !== a.enabled ? (on ? "On after review" : "Off after review")
    : !a.enabled ? "Turned off"
    : g?.suggest === "off" ? "Fine to turn off"
    : g?.suggest === "keep" ? "Best left on"
    : null;
  const what = g?.what ?? (state ? null : a.scope === "machine" ? `Starts for everyone on this ${word}` : "Starts when you sign in");
  return what && state ? `${what}. ${state}` : what ?? state ?? "";
}

function OpenStartupApps() {
  const { set, review, ask, client, go } = useActions();
  const ui = useUI();
  const pc = useAppSelector((c) => ({ name: c.pc.name, apps: c.pc.settings?.startup, boot: c.pc.settings?.boot }));
  const word = useMachineWord();
  const apps = pc.apps ?? [];
  const canChange = client.caps.applyChanges;
  // The person's picks, by name. Rig's suggestions start drafted off, so the one filled button reviews them; nothing
  // changes until the review is approved. The list keeps the order it opened in, so a row doesn't jump when its switch flips.
  const [want, setWant] = useState<Record<string, boolean>>(() => (canChange ? Object.fromEntries(suggestedOff(apps).map((a) => [a.name, false])) : {}));
  const [order] = useState(() => [...apps].sort((a, b) => Number(b.enabled) - Number(a.enabled)).map((a) => a.name));
  const [showKeep, setShowKeep] = useState(false);
  const [reading, setReading] = useState(false);
  const place = (name: string) => { const i = order.indexOf(name); return i < 0 ? order.length : i; };
  const list = [...apps].sort((a, b) => place(a.name) - place(b.name));
  const onOf = (a: StartupAppView) => want[a.name] ?? a.enabled;
  const calls: ActionCall[] = list.filter((a) => onOf(a) !== a.enabled).map((a) => ({ kind: "startup.app", name: a.name, enabled: onOf(a) }));
  const startsNow = apps.filter((a) => a.enabled).length;
  const suggest = (a: StartupAppView) => startupGuide(a.name)?.suggest;
  const groups: [string, StartupAppView[]][] = [
    // What Rig suggests turning off and is still on; anything already off sits with the rest, up to the person.
    ["Rig suggests turning off", list.filter((a) => a.enabled && suggest(a) === "off")],
    ["Up to you", list.filter((a) => suggest(a) !== "keep" && !(a.enabled && suggest(a) === "off"))],
  ];
  const keep = list.filter((a) => suggest(a) === "keep");

  const close = () => set({ startupApps: false });
  const busy = reading || !!ui.review;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || ui.review || ui.palette) return;
      e.preventDefault();
      close();
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const box = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  useModal(box, true);
  // Focus starts on the dialog itself, so a screen reader reads its heading first and no button looks picked.
  useEffect(() => { sheet.current?.focus({ preventScroll: true }); }, []);

  const send = async () => {
    if (!calls.length || busy) return;
    setReading(true);
    try { await review(fixSteps(calls), { by: "you", why: "Picked in the startup apps list." }); } finally { setReading(false); }
  };
  // Performance has the same apps with what each cost, on the PC itself.
  const costs = () => { close(); handOn("apps.view", "startup"); go("running"); };
  const askRig = () => { close(); ask(STARTUP_QUESTION); };
  const n = calls.length;

  const appRow = (a: StartupAppView) => {
    const on = onOf(a);
    return (
      <Row key={a.name} name={a.name} title={a.name} meta={metaFor(a, on, word)}
        action={<button type="button" className="switch set-toggle" role="switch" aria-checked={on} aria-label={a.name} disabled={!canChange || busy}
          onClick={() => setWant((w) => ({ ...w, [a.name]: !on }))}><i /></button>} />
    );
  };

  return (
    // Hidden while the review sheet is over it, and back as it was when the sheet closes.
    <div className={`scrim${ui.review ? " su-behind" : ""}`} ref={box} onClick={(e) => { if (e.target === e.currentTarget && !busy) close(); }}>
      <div ref={sheet} tabIndex={-1} className="sheet su-sheet" role="dialog" aria-modal="true" aria-labelledby="su-title">
        <div className="sheet-head">
          <span className="label">{pc.name}</span>
          <h2 id="su-title" className="plain-h">Startup apps</h2>
          <p className="muted">
            {pc.apps
              ? `${startsNow} of ${apps.length} start with Windows. Turning one off doesn't remove it.`
              : `Rig hasn't read which apps start with Windows on ${pc.name} yet.`}
            {pc.boot && ` ${bootLine(pc.boot)}.`}
          </p>
        </div>
        {list.length > 0 && (
          <div className="su-list">
            {groups.map(([label, rows]) => rows.length > 0 && (
              <section key={label} className="su-group" aria-label={label}>
                <h3 className="su-group-h"><span>{label}</span><span className="num">{rows.length}</span></h3>
                <Rows label={label}>{rows.map(appRow)}</Rows>
              </section>
            ))}
            {keep.length > 0 && (
              <section className="su-group" aria-label="Best left on">
                <h3 className="su-group-h">
                  <button type="button" className="su-fold" aria-expanded={showKeep} onClick={() => setShowKeep(!showKeep)}>
                    <span>Best left on</span><span className="num">{keep.length}</span>
                    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 8l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </button>
                </h3>
                <Fold open={showKeep}><Rows label="Best left on">{keep.map(appRow)}</Rows></Fold>
              </section>
            )}
          </div>
        )}
        {/* Asking Rig is a quiet link under the list, so the foot keeps to Cancel and Review on one line, even on a phone. */}
        <p className="note faint su-note">
          {!canChange && <>Startup apps are changed from the Rig app on {pc.name}. </>}<button className="linkish su-ask" type="button" onClick={askRig}>Ask Rig about these</button>
          {canChange && client.startupEntries && <button className="linkish su-ask" type="button" onClick={costs}>What each one costs</button>}
        </p>
        <div className="sheet-foot">
          <button className="btn ghost" type="button" onClick={close}>{canChange && n ? "Cancel" : "Close"}</button>
          {canChange && (
            <button className="btn primary" type="button" disabled={!n || busy} onClick={() => void send()}>
              {reading ? "Reading settings…" : n === 0 ? "Review changes" : n === 1 ? "Review 1 change" : `Review ${n} changes`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
