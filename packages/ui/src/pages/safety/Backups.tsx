// Backups and recovery, on the Safety tab: whether anything keeps a copy of this PC, as a verdict and a small grid of
// what's covered (Documents, Desktop, Pictures, the rest of your user folder, and Windows itself) and by what: File
// History, OneDrive (Windows Backup's file backup), a system image or only a restore point (packages/core/src/backups.ts).
// Under it, Rig's offers, each on its usual card: turn on File History to another drive, open Windows Backup, and, for
// when Windows won't start right, restart into recovery options (the red restart card with a minute to Cancel). The grid
// shows wherever the safety facts do; the buttons only in the Rig app on the PC itself.

import { useState } from "react";
import { agoText, backupDrives, backupView, driveOf, FILE_HISTORY_WORDS, OPEN_BACKUP_WORDS, spaceText, type BackupDrive, type CoverState, type DriveMap, type SecurityFacts } from "@rig/core";
import { InlineStep } from "../../components/InlineStep";
import { useActions, useAppSelector, useMachineWord } from "../../state";
import { useHere } from "../logs/Recorder";
import { RecoveryRestart } from "../chat/FirmwareRestart";
import { OpenButton, OpenCard } from "../../components/InPlace";

const same = <T,>(a: T, b: T) => JSON.stringify(a) === JSON.stringify(b);

/** A small drawing for each cell's state, so the grid reads at a glance: a tick, a half, a cross, a question. */
const STATE_ICON: Record<CoverState, string> = {
  yes: "M5.5 10.5l3 3 6-7",
  part: "M10 4a6 6 0 0 1 0 12z",
  no: "M6.5 6.5l7 7M13.5 6.5l-7 7",
  unknown: "M8 8a2 2 0 1 1 3 1.7c-.7.4-1 .8-1 1.6M10 14h.01",
};
/** The verdict's look, written out in full so the stylesheet check sees each class. */
const VERDICT_CLASS = { backedUp: "mt-h bk-verdict is-backed", partly: "mt-h bk-verdict is-partly", not: "mt-h bk-verdict is-not", unknown: "mt-h bk-verdict is-unknown" } as const;
const STATE_WORD: Record<CoverState, string> = { yes: "Backed up", part: "Partly", no: "Not backed up", unknown: "Not read" };

export function Backups() {
  const sec = useAppSelector((c): SecurityFacts | undefined => c.pc.security, same);
  const drives = useAppSelector((c): DriveMap[] | undefined => c.pc.drives, same);
  const name = useAppSelector((c) => c.pc.name, Object.is);
  const { client } = useActions();
  const word = useMachineWord();
  const here = useHere();
  const [open, setOpen] = useState<"fileHistory" | "windowsBackup" | null>(null);
  const [drive, setDrive] = useState<string | null>(null);
  const v = backupView(sec);
  const can = here && !!client.previewStep && !!client.applyStep;
  const fh = v.fileHistory;
  const fhOn = fh?.state === "on";
  const choices = backupDrives(drives);
  return (
    <section className="bk" aria-labelledby="bk-h">
      <h2 id="bk-h" className={VERDICT_CLASS[v.verdict]}>{v.head}</h2>
      <p className="bk-line">{v.line}</p>
      <ul className="bk-grid" aria-label="What's backed up">
        {v.rows.map((r) => (
          <li key={r.what} className="bk-cell" data-state={r.state}>
            <svg className="bk-mark" viewBox="0 0 20 20" aria-hidden="true"><path d={STATE_ICON[r.state]} /></svg>
            <span className="bk-what"><b>{r.what}</b><span className="sr-only">: {STATE_WORD[r.state]}.</span><span className="faint">{r.by}</span></span>
          </li>
        ))}
      </ul>

      {can && (
        <div className="bk-offers">
          <div className="bk-offer">
            <span className="bk-offer-what">
              <b>File History</b>
              <span className="faint">
                {fhOn ? `On · copying to ${driveOf(fh?.target ?? "")} · ${fh?.lastAt != null ? `last copy ${agoText(fh.lastAt)}` : "first copy within the hour"}`
                  : fh?.state === "policy" ? "Your organization turned it off on this PC."
                    : "Copies the folders in your user folder to another drive every hour, and keeps older versions."}
              </span>
            </span>
            {!fhOn && fh?.state !== "policy" && (choices.length
              ? (
                <span className="bk-drives" role="group" aria-label="Turn on File History to">
                  <span className="faint bk-to" aria-hidden="true">Turn on, copying to</span>
                  {choices.map((d) => <DriveButton key={d.letter} d={d} on={open === "fileHistory" && drive === d.letter} onPick={() => { const same = open === "fileHistory" && drive === d.letter; setDrive(d.letter); setOpen(same ? null : "fileHistory"); }} />)}
                </span>
              )
              : <span className="faint bk-hint">Plug in an external drive, and it shows here to pick.</span>)}
          </div>
          {open === "fileHistory" && drive && (
            <OpenCard id="bk-card" className="bk-card">
              <InlineStep key={drive} step={{ kind: "native", op: { name: "fileHistory", drive } }} title={FILE_HISTORY_WORDS.done(drive)}
                why="You chose to turn on File History from the Safety tab."
                own={`To do it yourself: open Start, type File History, open it, choose Select drive and pick ${drive}:, then Turn on.`}
                onClose={() => setOpen(null)} />
            </OpenCard>
          )}
          <div className="bk-offer">
            <span className="bk-offer-what">
              <b>Windows Backup</b>
              <span className="faint">Copies Desktop, Documents and Pictures to OneDrive, with your settings and apps list. Needs a Microsoft account.</span>
            </span>
            <OpenButton id="bk-card" open={open === "windowsBackup"} onToggle={() => setOpen(open === "windowsBackup" ? null : "windowsBackup")}>Open Windows Backup…</OpenButton>
          </div>
          {open === "windowsBackup" && (
            <OpenCard id="bk-card" className="bk-card">
              <InlineStep step={{ kind: "native", op: { name: "openWindowsBackup" } }} title={OPEN_BACKUP_WORDS.done}
                why="You chose to open Windows Backup from the Safety tab."
                own="To do it yourself: open Start, type Windows Backup and open it."
                onClose={() => setOpen(null)} />
            </OpenCard>
          )}
        </div>
      )}
      {!can && sec && <p className="faint bk-note">Turning on a backup works from the Rig app on {name}.</p>}
      {can && (
        <div className="bk-recovery">
          <h3 className="safety-sub">If Windows won't start right</h3>
          <RecoveryRestart />
          <p className="faint bk-note">Recovery options has Startup Repair, System Restore and Safe Mode, from outside Windows. The {word} restarts into it once; the next restart starts Windows as usual.</p>
        </div>
      )}
    </section>
  );
}

/** One drive File History could copy to: its letter and name, free space, and whether it lives inside the PC. */
function DriveButton({ d, on, onPick }: { d: BackupDrive; on: boolean; onPick: () => void }) {
  const free = d.freeGb != null ? `${spaceText(d.freeGb)} free` : spaceText(d.sizeGb);
  return (
    <button type="button" className={on ? "bk-drive is-on" : "bk-drive"} aria-expanded={on} aria-controls={on ? "bk-card" : undefined} onClick={onPick} aria-label={`Turn on File History to ${d.letter}: ${d.label}, ${free}`}>
      <b>{d.letter}:</b> <span>{d.label}</span> <span className="faint">{free}{d.external ? " · external" : " · inside this PC"}</span>
    </button>
  );
}
