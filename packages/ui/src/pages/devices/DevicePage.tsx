// A screen's, network adapter's or sound device's own page, built as a part's page is: what it is, its one verdict, a
// sentence that carries its readings, then every fact Rig has of it. Its settings stay on the Devices tab's side sheet.
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { screenNow, type Part, type UnitFacts } from "@rig/core";
import { UnitSwitch, unitSheet } from "../../components/sheet";
import { Lede, LedeBlock } from "../../components/Lede";
import { openDetail } from "../../components/DetailSheet";
import { goBack, replaceHash } from "../../nav";
import { useApp } from "../../state";
import { useHere } from "../logs/Recorder";
import { sheetPages, useUnits } from "../sheets";
import { screenHead } from "../screen/ScreenSheet";
import { networkHead } from "../network/NetworkSheet";
import { soundHead } from "../sound/SoundSheet";
import { useHomeIssues, useOpenIssue } from "../overview/widgets";
import { issueAction } from "../shared";
import { deviceKinds, unitSlugs, type DeviceKind } from "./deviceKinds";

/** What a device's page leads with, from its own facts. */
export interface DeviceHead {
  /** The one verdict under its name. `look` when something could be better and the person can do something about it. */
  verdict: string | null;
  look?: boolean;
  /** Under the verdict, what to try. */
  next?: string;
  say: ReactNode | null;
}
/** A device's facts by id: their words, or undefined. */
export type Says = (id: string) => string | undefined;

const heads: Record<DeviceKind, (says: Says, unit: UnitFacts) => DeviceHead> = { screen: screenHead, network: networkHead, sound: soundHead };
export const headOf = (kind: DeviceKind, unit: UnitFacts): DeviceHead => { const { rows } = unitSheet(unit); return heads[kind]((id) => rows.get(id)?.text, unit); };

export function DevicePage({ kind, slug }: { kind: DeviceKind; slug: string }) {
  const { pc, set, go } = useApp();
  const here = useHere();
  const { units: read } = useUnits(kind);
  // What Windows says of a screen now goes over what its sheet said when it was last read.
  const units = useMemo(() => (kind !== "screen" ? read : read.map((u) => { const now = (pc.displays ?? []).filter((d) => d.name === u.name); return now.length === 1 ? screenNow(u, now[0]) : u; })), [kind, read, pc.displays]);
  const slugs = useMemo(() => unitSlugs(units), [units]);
  const unit = units.find((u) => slugs.get(u.id) === slug) ?? units[0];
  const def = sheetPages[kind], word = deviceKinds[kind];
  // An address this PC has nothing for (a link from another PC, a device it can't read) opens the tab in its place.
  const none = !unit && !pc.unitsReading;
  useEffect(() => { if (none && pc.units) { replaceHash("devices"); set({ sub: null }); } }, [none, pc.units, set]);
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (!document.activeElement || document.activeElement === document.body) h.current?.focus({ preventScroll: true }); }, []);

  const shown = unit ?? { part: def.sheet, id: "", name: word, main: true, facts: {} };
  const pick = (id: string) => { const sub = `${kind}/${slugs.get(id)}`; replaceHash(`devices/${sub}`); set({ sub }); };
  const head = useMemo(() => headOf(kind, shown), [kind, shown]);
  const part: Part = { type: word, name: shown.name, modelSource: "generic", specs: [], manual: [] };
  const { issues } = useHomeIssues(), openIssue = useOpenIssue();
  const issue = kind === "screen" ? issues.find((i) => i.id === `hz-${shown.name}`) : undefined;
  const settings = here && (kind === "screen" ? `screen:${shown.name}` : kind === "sound" ? `sound:${shown.id}` : null);
  return (
    <div className="page pc-page is-part part-page" data-device={kind}>
      <div className="page-head part-head">
        <div className="part-head-text">
          <button type="button" className="f-link part-back" onClick={() => goBack("devices")}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 4l-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
            All devices
          </button>
          <div className="ps-kind">
            <p className="part-kind">{word}</p>
            <UnitSwitch units={units} at={shown.id} onPick={pick} label={`Which ${kind === "network" ? "network adapter" : kind === "sound" ? "sound device" : "screen"}`} />
          </div>
          <h1 ref={h} tabIndex={-1}>{shown.name}</h1>
          <div className={`part-status${head.look ? " is-look" : ""}`} role="status">
            {head.verdict && <p>{head.verdict}</p>}
            {issue && head.look && <button type="button" className="btn primary sm" onClick={() => openIssue(issue)}>{issueAction(issue)}</button>}
            {kind === "network" && head.look && <button type="button" className="btn primary sm" onClick={() => set({ netCheck: true })}>Check the connection</button>}
            {settings && unit && <button type="button" className="btn sm" onClick={() => { openDetail("devices", settings); go("devices"); }}>Change its settings</button>}
          </div>
          {head.next && <p className="ps-sub dvp-next">{head.next}</p>}
        </div>
      </div>
      {head.say && <LedeBlock className="part-lede"><div className="lede-main"><Lede>{head.say}</Lede></div></LedeBlock>}
      <div className="part-body">
        {none && !pc.units ? <p className="ps-card ps-strip-note">Update Rig on {pc.name} to see everything about this device.</p>
          : <def.Page key={shown.id} id={kind} part={part} sheet={def.sheet} what={def.what} unit={shown} units={[shown]} />}
      </div>
    </div>
  );
}
