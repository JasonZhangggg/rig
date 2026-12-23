// Backup, in its sheet on the Safety tab: whether anything keeps a copy of this PC, what each part has (packages/core/
// src/backups.ts) and Rig's two offers, each on its usual card: File History to another drive, and Windows Backup. The
// list shows wherever the safety facts do; the buttons only in the Rig app on the PC itself.

import { useState } from "react";
import { agoText, backupDrives, backupView, driveOf, FILE_HISTORY_WORDS, OPEN_BACKUP_WORDS, spaceText, type BackupDrive, type CoverState, type DriveMap, type SecurityFacts } from "@rig/core";
import { OpenButton, OpenCard } from "../../components/InPlace";
import { useActions, useAppSelector } from "../../state";
import { useHere } from "../logs/Recorder";
import { SafetyStep, useOpenJob } from "./run";
import { useBackedUpElsewhere } from "./useSafety";

const same = <T,>(a: T, b: T) => JSON.stringify(a) === JSON.stringify(b);
const STATE_WORD: Record<CoverState, string> = { yes: "Backed up", part: "Partly", no: "Not backed up", unknown: "Not read" };

export function Backups({ atStake }: { /** What the drives hold: "512 GB of your files on C:". Empty when it isn't known. */ atStake: string }) {
  const sec = useAppSelector((c): SecurityFacts | undefined => c.pc.security, same);
  const drives = useAppSelector((c): DriveMap[] | undefined => c.pc.drives, same);
  const pc = useAppSelector((c) => ({ id: c.pc.id, name: c.pc.name }));
  const { client } = useActions();
  const here = useHere();
  const [open, setOpen, job] = useOpenJob("backup");
  const [drive, setDrive] = useState<string | null>(() => (job?.step.kind === "native" && job.step.op.name === "fileHistory" ? job.step.op.drive : null));
  const [elsewhere, setElsewhere] = useBackedUpElsewhere(pc.id);
  const v = backupView(sec);
  const can = here && !!client.previewStep && !!client.applyStep;
  const fh = v.fileHistory;
  const fhOn = fh?.state === "on";
  const choices = backupDrives(drives);
  return (
    <div className="bk">
      <p className="sf-say">{v.line}{atStake && v.verdict !== "backedUp" && ` You have ${atStake}.`}</p>
      <ul className="bk-list" aria-label="What's backed up">
        {v.rows.map((r) => (
          <li key={r.what} data-state={r.state}><span>{r.what}</span><span className="sr-only">: {STATE_WORD[r.state]}.</span><span className="bk-by">{r.by}</span></li>
        ))}
      </ul>

      {can && (
        <>
          <h3 className="safety-sub">Ways to back up</h3>
          <div className="bk-offer">
            <b>File History</b>
            <span className="faint">
              {fhOn ? `On, copying to ${driveOf(fh?.target ?? "")}. ${fh?.lastAt != null ? `Last copy ${agoText(fh.lastAt)}.` : "First copy within the hour."}`
                : fh?.state === "policy" ? "Your organization turned it off on this PC."
                  : "Copies the folders in your user folder to another drive every hour, and keeps older versions."}
            </span>
            {!fhOn && fh?.state !== "policy" && (choices.length
              ? <span className="bk-drives" role="group" aria-label="Turn on File History to">{choices.map((d) => <DriveButton key={d.letter} d={d} on={open === "fileHistory" && drive === d.letter} onPick={() => { setOpen(open === "fileHistory" && drive === d.letter ? null : "fileHistory"); setDrive(d.letter); }} />)}</span>
              : <span className="faint">Plug in an external drive, and it shows here to pick.</span>)}
          </div>
          {open === "fileHistory" && drive && (
            <OpenCard id="bk-card" className="bk-card">
              <SafetyStep key={drive} id="fileHistory" topic="backup" step={{ kind: "native", op: { name: "fileHistory", drive } }} title={FILE_HISTORY_WORDS.done(drive)} doing="Turning on File History"
                why="You chose to turn on File History from the Safety tab."
                own={`To do it yourself: open Start, type File History, open it, choose Select drive and pick ${drive}:, then Turn on.`}
                onClose={() => setOpen(null)} />
            </OpenCard>
          )}
          <div className="bk-offer">
            <b>Windows Backup</b>
            <span className="faint">Copies Desktop, Documents and Pictures to OneDrive, with your settings and apps list. Needs a Microsoft account.</span>
            <OpenButton id="bk-card" open={open === "windowsBackup"} onToggle={() => setOpen(open === "windowsBackup" ? null : "windowsBackup")}>Open Windows Backup…</OpenButton>
          </div>
          {open === "windowsBackup" && (
            <OpenCard id="bk-card" className="bk-card">
              <SafetyStep id="windowsBackup" topic="backup" step={{ kind: "native", op: { name: "openWindowsBackup" } }} title={OPEN_BACKUP_WORDS.done} doing="Opening Windows Backup"
                why="You chose to open Windows Backup from the Safety tab."
                own="To do it yourself: open Start, type Windows Backup and open it."
                onClose={() => setOpen(null)} />
            </OpenCard>
          )}
        </>
      )}
      {/* Rig sees only Windows' own backups, so the person can say another app has it, and it stops asking. */}
      {v.verdict !== "backedUp" && v.verdict !== "unknown" && (
        <div className="bk-offer">
          <b>Another app or drive</b>
          <span className="faint">{elsewhere ? "You said your files are backed up another way, so Rig doesn't ask for a backup." : "Rig can't see other backup apps or a copy you make yourself."}</span>
          <button type="button" className="btn sm" onClick={() => setElsewhere(!elsewhere)}>{elsewhere ? "Ask me again" : "I back up another way"}</button>
        </div>
      )}
      {!can && sec && <p className="faint bk-note">Turning on a backup works from the Rig app on {pc.name}.</p>}
    </div>
  );
}

/** One drive File History could copy to: its letter and name, free space, and whether it lives inside the PC. */
function DriveButton({ d, on, onPick }: { d: BackupDrive; on: boolean; onPick: () => void }) {
  const free = d.freeGb != null ? `${spaceText(d.freeGb)} free` : spaceText(d.sizeGb);
  return (
    <button type="button" className={on ? "bk-drive is-on" : "bk-drive"} aria-expanded={on} aria-controls={on ? "bk-card" : undefined} onClick={onPick} aria-label={`Turn on File History to ${d.letter}: ${d.label}, ${free}`}>
      <b>Copy to {d.letter}: {d.label}…</b> <span className="faint">{free}{d.external ? ", external" : ", inside this PC"}</span>
    </button>
  );
}
