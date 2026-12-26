import type { ReactNode } from "react";
import { pausedLabel, seenLabel } from "@rig/core";
import { useApp } from "../../state";
import { partOfPlace, type Place } from "./places";

/** A part's name, the way to what it is on My PC, and when its readings are from once they've stopped. */
export function PartHead({ place, name, right, now = true, children }: { place: Place; /** Another of its chips, picked beside it. */ name?: string; right?: ReactNode; /** It shows readings as they come in. */ now?: boolean; children?: ReactNode }) {
  const { pc } = useApp(), part = partOfPlace(pc, place), stopped = now ? pausedLabel(pc) ?? (pc.online ? null : seenLabel(pc)) : null;
  return (
    <div className="pf-title">
      <div>
        <h2>{name ?? place.model ?? (place.id === "ssd" ? place.name : part.name)}</h2>
        <a className="f-link" href={`#pc/${place.part}`}>See {place.part === "fans" ? "their" : "its"} specs</a>
        {children}
        {stopped && <p className="pf-stopped">{stopped}</p>}
      </div>
      {right}
    </div>
  );
}
