import type { ReactNode } from "react";
import { pausedLabel, seenLabel, tidyName } from "@rig/core";
import { useApp } from "../../state";
import { useDeviceUnits } from "../devices/deviceKinds";
import { partOfPlace, type Place } from "./places";

/** A part's name, the way to what it is on My PC, and when its readings are from once they've stopped. */
export function PartHead({ place, name, right, now = true, children }: { place: Place; /** Another of its chips, picked beside it. */ name?: string; right?: ReactNode; /** It shows readings as they come in. */ now?: boolean; children?: ReactNode }) {
  const { pc } = useApp(), part = partOfPlace(pc, place), stopped = now ? pausedLabel(pc) ?? (pc.online ? null : seenLabel(pc)) : null;
  const adapters = useDeviceUnits("network"), device = place.part === "network" ? adapters.find((a) => a.unit.name === (name ?? part.name))?.to ?? "devices" : undefined;
  return (
    <div className="pf-title">
      <div>
        <h2>{(name && place.part === "network" ? tidyName(name) : name) ?? place.model ?? (place.id === "ssd" ? place.name : part.name)}</h2>
        <a className="f-link" href={`#${device ?? `pc/${place.part}`}`}>See {place.part === "fans" ? "their" : "its"} specs</a>
        {children}
        {stopped && <p className="pf-stopped">{stopped}</p>}
      </div>
      {right}
    </div>
  );
}
