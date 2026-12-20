// The app's own button under steps that roll back with Windows' System Restore. It takes nothing from the chat: the
// person presses it, Rig's card reads first, and Windows' prompt asks before System Restore opens. Only in the Rig app on
// the PC itself; Rig never rolls back by itself.

import { useState } from "react";
import { useActions, useStillPC } from "../../state";
import { useHere } from "../logs/Recorder";
import { OpenCard } from "../safety/RestorePoints";

export function SystemRestoreOpen() {
  const { client } = useActions();
  const pc = useStillPC();
  const here = useHere();
  const [open, setOpen] = useState(false);
  if (!here || !client.caps.applyChanges || !client.previewOpenSystemRestore || !client.applyStep) return null;
  if (open) return <OpenCard onClose={() => setOpen(false)} />;
  return (
    <div className="proposal-foot restart-offer">
      <span className="faint">Rig can open System Restore on {pc.name} for you. You pick the restore point there.</span>
      <button className="btn sm" type="button" onClick={() => setOpen(true)}>Open System Restore</button>
    </div>
  );
}
