// What a finished download offers next, in the chat: where it is, and running it. The file's name and place come from
// Rig's own rule for the address (downloadPlace), what Rig checked from the helper's read, never from the chat's words.

import { useState } from "react";
import { downloadPlace, installerPlace, type DownloadOp, type HelperStep, type StepOutcome } from "@rig/core";
import { useActions, type Actions } from "../../state";
import { RecipeCard } from "./RecipeCard";
import { undoneLine } from "./words";
import { TechFold } from "./Result";
import { Claim } from "./parts";

export interface Kept { op: DownloadOp; file: string; place: string; after: string; undo?: NonNullable<StepOutcome["undo"]> }

/** The file a download step kept, once it ran, or null for any other step. */
export function keptBy(step: HelperStep, outcome: StepOutcome): Kept | null {
  if (step.kind !== "native" || step.op.name !== "download" || outcome.apply.outcome !== "applied") return null;
  const at = downloadPlace(step.op);
  return at && { op: step.op, file: at.file.slice(at.file.lastIndexOf("\\") + 1), place: at.file, after: outcome.apply.result.after.trim(), undo: outcome.undo };
}

/** The helper's line in short: "61.8 MB, signed by Advanced Micro Devices, Inc." Null when it reads some other way. */
function shortLine(after: string): string | null {
  const size = /^([\d.,]+ (?:bytes|KB|MB|GB))\./.exec(after)?.[1];
  const by = /(?:Signed by|inside, by) (.+?)\.? SHA-256/.exec(after)?.[1];
  return size && by ? `${size}, signed by ${by}` : null;
}

/** A BIOS or other firmware: Rig never installs those, so its card offers the steps. Told from the address, the name and what it's for. */
const isFirmware = (op: DownloadOp) => /bios|uefi|firmware|\/bos_exe\//i.test(`${op.url} ${op.what}`);
/** The helper found signed programs in the .zip, as in a driver's. */
const hasPrograms = (after: string) => /\d signed files? inside/.test(after);

export function DownloadDone({ kept, canApply, busy, onDelete }: { kept: Kept; canApply: boolean; busy: boolean; onDelete: () => void }) {
  const app = useActions() as Actions | null;
  const openFolder = app?.host.openDownload;
  const [running, setRunning] = useState(false);
  const { op, file, place, after, undo } = kept;
  // The file itself when it's an installer; one inside a .zip is Rig's AI to find, and it comes back as the same red card.
  const own = installerPlace(place);
  const gone = undo?.outcome === "undone";
  const next: { label: string; go: () => void; main?: boolean } = isFirmware(op) ? { label: "Show me the steps", main: true, go: () => app?.ask(`Show me the steps to install the BIOS or firmware in ${file}, which you downloaded.`) }
    : typeof own === "string" ? { label: "Run the installer…", main: true, go: () => setRunning(true) }
      : hasPrograms(after) ? { label: "Run the installer…", main: true, go: () => app?.ask(`Run the installer from ${file}, which you downloaded.`) }
        : { label: "Ask what's in it", go: () => app?.ask(`What's in ${file}, which you downloaded, and what do I do with it?`) };
  return (
    <>
      <p className="cc-does">{gone ? undoneLine(undo) : shortLine(after) ?? after}</p>
      {undo && !gone && <p className="cc-note" role="status">{undoneLine(undo)}</p>}
      {!gone && (
        <TechFold label="Details">
          <p className="cc-note">{after}</p>
          <p className="cc-note">Kept as <Claim text={place} max={120} /></p>
          <p className="cc-note">From <Claim text={op.url} max={160} /></p>
          <p className="cc-note">Rig hasn't run it.</p>
        </TechFold>
      )}
      {!gone && canApply && !running && (
        <div className="proposal-foot dl-foot">
          <button type="button" className="btn ghost sm" disabled={busy} onClick={onDelete}>{busy ? "Deleting…" : "Delete the download"}</button>
          {openFolder && <button type="button" className="btn sm" onClick={() => void openFolder(op.url).catch(() => app.toast("Rig couldn't open that folder. The file may have been moved."))}>Open folder</button>}
          <button type="button" className={next.main ? "btn primary sm" : "btn sm"} onClick={next.go}>{next.label}</button>
        </div>
      )}
      {running && typeof own === "string" && (
        <div className="dl-run">
          <RecipeCard step={{ kind: "native", op: { name: "runInstaller", place: own, what: op.what } }} title={`Run the installer ${file}`} why="You chose to run a file Rig downloaded." onClose={() => setRunning(false)} />
        </div>
      )}
    </>
  );
}
