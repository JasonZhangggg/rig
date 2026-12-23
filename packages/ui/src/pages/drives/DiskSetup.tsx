// A new drive on the storage map: one Windows sees but that isn't set up yet, so it has no letter and File Explorer
// doesn't show it. Its box says so, with a dashed empty bar where the space would be, and Set up this drive opens a dialog:
// first the choices (letter, name, file system), with the drive as File Explorer will show it, then Rig's own red card
// (packages/core/src/diskSetup.ts), read first, approved, made by the helper and read back. After it runs the drive shows
// as any other, with its letter and free space. Only in the Rig app on the PC itself.

import { useId, useState } from "react";
import { bytesGb, DISK_SETUP_WORDS, diskSetupOp, freeLetters, FS_NAME, FS_WHY, LABEL_MAX, spaceText, type DiskFs, type DriveMap } from "@rig/core";
import { RecipeCard } from "../../components/change";
import { useActions, useAppSelector } from "../../state";
import { useHere } from "../logs/Recorder";
import { ChangeDialog } from "../../components/ChangeDialog";

const WHY = "You chose to set up a new drive from the storage map.";
const DEFAULT_LABEL = "Data";

/** The middle of a new drive's box: what's wrong in a line, the empty bar, and the way to set it up. */
export function NewDrive({ d, onSetup }: { d: DriveMap; onSetup: () => void }) {
  const { client } = useActions();
  const pcName = useAppSelector((c) => c.pc.name, Object.is);
  const here = useHere();
  const blank = d.blank!;
  const can = here && client.caps.applyChanges && !!client.previewStep && !!client.applyStep;
  const pinned = blank.serial.trim().length > 0;
  const size = spaceText(bytesGb(blank.bytes));
  return (
    <div className="ds-new" role="group" aria-label={`${d.model}: new drive, not set up yet`}>
      <p className="ds-head"><span className="ds-dot" aria-hidden="true" />New drive, not set up yet</p>
      <div className="ds-bar" role="img" aria-label={`${size}, not set up`}><span>{size} · no letter yet</span></div>
      <p className="ds-line">Windows sees it, but it has no drive letter, so File Explorer doesn't show it. Setting it up takes a minute.</p>
      {!pinned ? (
        <p className="ds-line faint">{DISK_SETUP_WORDS.noSerial} Set it up in Windows' Disk Management instead.</p>
      ) : can ? (
        <div className="ds-acts">
          <button type="button" className="btn primary sm" aria-haspopup="dialog" onClick={(e) => { e.stopPropagation(); onSetup(); }}>Set up this drive…</button>
        </div>
      ) : (
        <p className="ds-line faint">Set it up in the Rig app on {pcName}.</p>
      )}
    </div>
  );
}

/** The drive as File Explorer will show it: its name and letter over an empty bar. */
function ExplorerTile({ label, letter, gb }: { label: string; letter: string | null; gb: number }) {
  const name = `${label || "Local Disk"} (${letter ? `${letter}:` : "next free letter"})`;
  return (
    <div className="ds-tile" role="img" aria-label={`In File Explorer: ${name}, ${spaceText(gb)} free`}>
      <svg className="ds-tile-icon" viewBox="0 0 32 24" width="32" height="24" aria-hidden="true">
        <rect x="1" y="5" width="30" height="14" rx="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="25" cy="12" r="1.6" fill="currentColor" />
        <path d="M5 12h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      <div className="ds-tile-text">
        <b>{name}</b>
        <span className="ds-tile-bar" aria-hidden="true"><i /></span>
        <span className="faint">{spaceText(gb)} free of {spaceText(gb)}</span>
      </div>
    </div>
  );
}

/**
 * The dialog: the person's choices first, then the card for exactly those. The storage map holds it outside the drive's
 * box, with the drive as it was when it opened, so it stays up with its result once the drive shows as set up.
 */
export function SetupDialog({ d, onClose }: { d: DriveMap; onClose: () => void }) {
  const drives = useAppSelector((c) => c.pc.drives, Object.is) ?? [];
  const letters = freeLetters(drives);
  const [letter, setLetter] = useState(letters[0] ?? "");
  const [label, setLabel] = useState(DEFAULT_LABEL);
  const [fs, setFs] = useState<DiskFs>("ntfs");
  const [review, setReview] = useState(false);
  const [done, setDone] = useState(false);
  const id = useId();
  const op = diskSetupOp(d, { fs, label, ...(letter ? { letter } : {}) });
  const gb = bytesGb(d.blank!.bytes);
  const title = `Set up ${d.model}`;
  return (
    <ChangeDialog label="New drive" title={title} sub={`Disk ${d.blank!.disk} · ${spaceText(gb)} · ${done ? "set up" : "not set up yet"}`} onClose={onClose}>
      {!review ? (
        <form className="ds-form" onSubmit={(e) => { e.preventDefault(); if (typeof op !== "string") setReview(true); }}>
          <div className="ds-fields">
            <label className="ds-field" htmlFor={`${id}l`}>
              <span className="ds-field-name">Drive letter</span>
              <select id={`${id}l`} className="input" value={letter} onChange={(e) => setLetter(e.target.value)}>
                {letters.map((l) => <option key={l} value={l}>{l}:</option>)}
                <option value="">Next free letter</option>
              </select>
            </label>
            <label className="ds-field" htmlFor={`${id}n`}>
              <span className="ds-field-name">Name</span>
              <input id={`${id}n`} className="input" value={label} maxLength={LABEL_MAX[fs]} onChange={(e) => setLabel(e.target.value)} autoComplete="off" spellCheck={false} />
            </label>
          </div>
          <fieldset className="ds-fs">
            <legend className="ds-field-name">File system</legend>
            {(["ntfs", "exfat"] as const).map((f) => (
              <label key={f} className={`ds-fs-opt${fs === f ? " is-on" : ""}`}>
                <input type="radio" name={`${id}fs`} value={f} checked={fs === f} onChange={() => { setFs(f); setLabel((l) => l.slice(0, LABEL_MAX[f])); }} />
                <span className="ds-fs-text">
                  <b>{FS_NAME[f]}</b>{f === "ntfs" && <span className="chip ok">Usual</span>}
                  <span className="faint">{FS_WHY[f]}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <ExplorerTile label={label.trim()} letter={letter || null} gb={gb} />
          {typeof op === "string" && <p className="callout warn" role="alert">{op}</p>}
          <div className="ds-foot">
            <button type="button" className="btn ghost sm" onClick={onClose}>Not now</button>
            <button type="submit" className="btn primary sm" disabled={typeof op === "string"}>Review</button>
          </div>
        </form>
      ) : typeof op !== "string" && (
        <div className="ds-review">
          {!done && <button type="button" className="f-link ds-back" onClick={() => setReview(false)}><span aria-hidden="true">‹ </span>Change choices</button>}
          <RecipeCard step={{ kind: "native", op }} title={title} why={WHY} tidy onClose={onClose} onChanged={() => setDone(true)} />
        </div>
      )}
    </ChangeDialog>
  );
}
