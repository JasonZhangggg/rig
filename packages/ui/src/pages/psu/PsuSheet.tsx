// The power supply's Specs tab. Windows sees one only when its USB cable is plugged into the board, so the page says
// so and shows the model the person named; a backup battery on USB has its own card.
import { PartSheet, SheetCard, Stack, Stacks, UnitScope, useSheet, type SheetProps } from "../../components/sheet";
import type { Part } from "@rig/core";

function Unseen({ part }: { part: Part }) {
  const { rows } = useSheet();
  if (rows.get("psu.model")?.value !== undefined) return null;
  const named = part.detected ? part.name : null;
  return (
    <p className="ps-sub">
      {named && <>You named it: <b>{named}</b>. </>}
      Windows sees a power supply only when a USB cable runs from it to the board, and none here does.{!named && " Its label has the model and the watts."}
    </p>
  );
}

export function PsuSheet(props: SheetProps) {
  return (
    <PartSheet {...props}>
      <Stacks>
        {props.units.map((u) => (
          <Stack key={u.id}>
            <UnitScope unit={u} what={u.kind === "ups" ? "this backup battery" : props.what}>
              <SheetCard title={u.kind === "ups" ? "Backup battery (UPS)" : "What it tells Windows"} of={[u.kind === "ups" ? "ups" : "unit"]} always={u.kind !== "ups"}>{u.kind !== "ups" && <Unseen part={props.part} />}</SheetCard>
            </UnitScope>
          </Stack>
        ))}
      </Stacks>
    </PartSheet>
  );
}
