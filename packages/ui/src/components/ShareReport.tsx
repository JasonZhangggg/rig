// "Share a report": one piece of text with what people ask for when someone posts for help on a forum, on Reddit or to
// a friend. The person picks what goes in, sees what Rig left out to keep them private (and can choose to share it),
// reads the report as it will paste, then copies it as Markdown or saves it as a file. Nothing leaves the PC from here:
// the person pastes it where they like. Opened from the PC menu, Logs, Ctrl K and under Ask's answer, through
// `ui.shareReport`. The report itself is built in packages/core/src/shareReport.ts.
import { useEffect, useMemo, useRef, useState } from "react";
import { HIDE_KINDS, REPORT_SECTIONS, reportFileName, shareReport, type Change, type DriversRead, type HideKind, type PCEvent, type ReportSection } from "@rig/core";
import { useActions, useAppSelector, useMachineWord, useUI } from "../state";
import { useModal } from "./modal";
import { CopyButton } from "./Copy";

export function ShareReport() {
  return useUI().shareReport ? <OpenShareReport /> : null;
}

/** Hands the browser a file to save, as Download my data does. */
function saveFile(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface Read { events: PCEvent[]; changes: Change[]; drivers: DriversRead | null }

function OpenShareReport() {
  const { client, set, toast } = useActions();
  const pc = useAppSelector((c) => c.pc);
  const account = useAppSelector((c) => c.data.account);
  const word = useMachineWord();
  const [read, setRead] = useState<Read | null>(null);
  const [include, setInclude] = useState<ReportSection[]>(REPORT_SECTIONS.map((s) => s.id));
  const [hide, setHide] = useState<HideKind[]>(HIDE_KINDS.map((k) => k.id));
  const box = useRef<HTMLDivElement>(null);
  useModal(box, true);
  const close = () => set({ shareReport: false });

  // Read once per PC: the events, Rig's changes and, from the Rig app on the PC, its drivers. Each part that can't be read is left empty.
  useEffect(() => {
    let live = true;
    setRead(null);
    const drivers = client.drivers ? client.drivers(pc.id).then((r) => (r.kind === "done" ? r.read : null), () => null) : Promise.resolve(null);
    Promise.all([client.events(pc.id).catch(() => []), client.changes(pc.id).catch(() => []), drivers]).then(([events, changes, d]) => {
      if (live) setRead({ events, changes, drivers: d });
    });
    return () => { live = false; };
  }, [pc.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); close(); } };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  });

  const report = useMemo(() => (read ? shareReport({ pc, ...read, now: Date.now(), names: account?.name ? [account.name] : [] }, include, hide) : null), [read, pc, include, hide, account?.name]);
  // How many of each kind a report with everything in it would leave out, so the list says what's there before it's chosen.
  const found = useMemo(() => (read ? shareReport({ pc, ...read, now: Date.now(), names: account?.name ? [account.name] : [] }, include).hidden : null), [read, pc, include, account?.name]);
  const flip = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const name = reportFileName(Date.now());

  return (
    <div className="scrim" ref={box} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="sheet share-report" role="dialog" aria-modal="true" aria-labelledby="sr-h" aria-describedby="sr-p" aria-busy={!report}>
        <div className="sheet-head">
          <span className="label">{pc.name}</span>
          <h2 id="sr-h" className="plain-h">Share a report</h2>
          <p id="sr-p" className="muted">For a forum post, Reddit or a friend: your {word}'s specs, health, crashes and drivers in one piece of text. Personal details stay out.</p>
        </div>
        <div className="sr-body">
          <div className="sr-pick">
            <fieldset className="sr-group">
              <legend>Include</legend>
              {REPORT_SECTIONS.map((s) => {
                const on = include.includes(s.id);
                const n = report?.counts[s.id];
                return (
                  <label key={s.id} className="sr-opt" data-on={on || undefined}>
                    <input type="checkbox" checked={on} onChange={() => setInclude(flip(include, s.id))} />
                    <span className="sr-opt-text"><b>{s.label}</b><span className="faint">{s.sub}</span></span>
                    {on && n != null && s.id !== "windows" && <span className="sr-count num" aria-label={`${n} in the report`}>{n}</span>}
                  </label>
                );
              })}
            </fieldset>
            <fieldset className="sr-group sr-private">
              <legend>Left out</legend>
              {HIDE_KINDS.map((k) => {
                const out = hide.includes(k.id);
                const n = found?.[k.id] ?? 0;
                return (
                  <label key={k.id} className="sr-opt sr-hide" data-out={out || undefined}>
                    <input type="checkbox" checked={out} onChange={() => setHide(flip(hide, k.id))} aria-describedby={`sr-n-${k.id}`} />
                    <span className="sr-opt-text"><b>{k.label}</b></span>
                    <span id={`sr-n-${k.id}`} className={`sr-found${n > 0 ? " some" : ""}`}>{!found ? "" : n === 0 ? "None found" : out ? `${n} left out` : `${n} shared`}</span>
                  </label>
                );
              })}
              <p className="faint sr-note">Untick one to share it, like a serial number for a warranty claim.</p>
            </fieldset>
          </div>
          <div className="sr-preview-wrap">
            <div className="sr-preview-head"><span className="label">Preview</span>{report && <span className="faint num">{report.markdown.length.toLocaleString("en-US")} characters, Markdown</span>}</div>
            {report
              ? <pre className="sr-preview" tabIndex={0} aria-label="Preview of the report">{report.markdown}</pre>
              : <p className="sr-preview sr-wait shimmer" role="status">Reading {pc.name}'s crashes, changes and drivers…</p>}
          </div>
        </div>
        <div className="sheet-foot">
          <button className="btn ghost" type="button" disabled={!report || include.length === 0} onClick={() => { if (!report) return; saveFile(name, report.markdown); toast(`Saved ${name}.`); }}>Save as file</button>
          {report && include.length > 0 ? <CopyButton text={report.markdown} label="Copy as text" className="btn primary" /> : <button className="btn primary" type="button" disabled>Copy as text</button>}
          <button className="btn ghost" type="button" autoFocus onClick={close}>Done</button>
        </div>
      </div>
    </div>
  );
}
