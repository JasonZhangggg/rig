// The model of a part Windows can't see, a case or a power supply: named by the person, in one place for all of Rig.
import { useRef, useState } from "react";
import type { Part } from "@rig/core";
import { PartsEditor } from "./PartsEditor";

/** Its model hasn't been named yet. */
export const modelUnset = (part: Part) => part.specs.some(([k, v]) => k === "Model" && v.startsWith("Not set"));

/** Opens the Manual tab's form with the keyboard in it, so the next key goes on from the field to fill in. */
export function addModel(id: "case" | "psu", openManual: () => void) {
  openManual();
  requestAnimationFrame(() => document.getElementById(`am-${id}-maker`)?.focus());
}

/** Changed where every name is changed, so it is the same name everywhere. */
export function RenamePart() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={button} type="button" className="f-link" onClick={() => setOpen(true)}>Change…</button>
      {open && <PartsEditor onClose={() => { setOpen(false); requestAnimationFrame(() => button.current?.focus({ preventScroll: true })); }} />}
    </>
  );
}
