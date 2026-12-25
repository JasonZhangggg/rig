// The devices with a page of their own under Devices: each screen, network adapter and sound device, at "#devices/screen/lg-27gp850".
import { useMemo } from "react";
import type { UnitFacts } from "@rig/core";
import { gameSlug as slug } from "../Games";
import { useUnits } from "../sheets";

export const deviceKinds = { screen: "Screen", network: "Network", sound: "Sound" } as const;
export type DeviceKind = keyof typeof deviceKinds;

/** Each unit's end of the address: its name, with a number where two share one (two of the same screen). Never its id, which is unique to the PC. */
export function unitSlugs(units: readonly UnitFacts[]): Map<string, string> {
  const taken = new Map<string, number>();
  return new Map(units.map((u) => {
    const s = slug(u.name), n = (taken.get(s) ?? 0) + 1;
    taken.set(s, n);
    return [u.id, n > 1 ? `${s}-${n}` : s];
  }));
}

/** What `ui.sub` opens on the Devices tab, or null for the tab itself. */
export function deviceAt(sub: string | null): { kind: DeviceKind; slug: string } | null {
  const [kind, ...rest] = (sub ?? "").split("/");
  return Object.keys(deviceKinds).includes(kind) ? { kind: kind as DeviceKind, slug: rest.join("/") } : null;
}

/** A kind's units, each with the address of its page. */
export function useDeviceUnits(kind: DeviceKind): { unit: UnitFacts; to: string }[] {
  const { units } = useUnits(kind);
  return useMemo(() => { const slugs = unitSlugs(units); return units.map((unit) => ({ unit, to: `devices/${kind}/${slugs.get(unit.id)}` })); }, [units, kind]);
}
